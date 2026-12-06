import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import request from 'supertest';
import signupRoutes from '../api/routes/signup.js';
import { appConfig } from '../config/app.config.js';
import { createContactNotificationEmail, createOtpEmail, createStaffCredentialsEmail, createWelcomeEmail } from '../mailer/templates.js';
import { formatBrandedFrom } from '../mailer/transport.js';
import { DummySmsProvider } from '../services/signupProviders.js';
import { DummyPaymentProvider, RazorpayPaymentProvider } from '../services/payments.js';

function app() {
  const server = express();
  server.use(express.json());
  server.use('/api/signup', signupRoutes);
  return server;
}

test('signup plan exposes the committed three-month trial and test-provider flags', async () => {
  const response = await request(app()).get('/api/signup/plan');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    trialMonths: 3,
    trialPriceInr: 0,
    standardPriceInr: 599,
    gst: 'as applicable',
    paymentProvider: 'dummy',
    testMode: { sms: true, payment: true },
  });
  assert.equal(appConfig.features.stock, true);
});

test('signup validation errors use the API error envelope without querying account data', async () => {
  const response = await request(app()).post('/api/signup/start').send({ email: 'invalid' });
  assert.equal(response.status, 422);
  assert.equal(response.body.error.code, 'VALIDATION_ERROR');
  assert.equal(typeof response.body.error.message, 'string');
});

test('the signup honeypot rejects filled values before persistence', async () => {
  const response = await request(app()).post('/api/signup/start').send({
    ownerName: 'Test Owner',
    restaurantName: 'Test Restaurant',
    email: 'signup-test@example.test',
    mobile: '9000000000',
    consent: true,
    policyVersion: appConfig.policyVersion,
    utm: {},
    referrer: '',
    hp: 'bot',
  });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'INVALID_REQUEST');
});

test('dummy mobile OTP accepts only 0000 and trial payment never reports a charge', async () => {
  const sms = new DummySmsProvider();
  assert.equal(await sms.verify({ code: '0000' }), true);
  assert.equal(await sms.verify({ code: '0001' }), false);
  const payment = new DummyPaymentProvider();
  assert.deepEqual(await payment.createTrialSubscription(), {
    status: 'trial',
    provider: 'dummy',
    providerCustomerId: null,
    providerSubscriptionId: null,
    providerPaymentId: null,
  });
  const requests = [];
  const razorpay = new RazorpayPaymentProvider({
    client: {
      subscriptions: {
        create: async (payload) => {
          requests.push(payload);
          return { id: 'sub_test_123' };
        },
      },
    },
    keyId: 'rzp_test_id',
    keySecret: 'test-secret',
    planId: 'plan_test_123',
  });
  const trialEnd = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const subscription = await razorpay.createTrialSubscription({
    signup: { token: 'a'.repeat(64) },
    trialEnd,
  });
  assert.equal(subscription.providerSubscriptionId, 'sub_test_123');
  assert.equal(requests[0].plan_id, 'plan_test_123');
  assert.equal(requests[0].total_count, 1000);
  assert.equal(requests[0].start_at, Math.floor(trialEnd.getTime() / 1000));

  const paymentId = 'pay_test_123';
  const subscriptionId = 'sub_test_123';
  const signature = createHmac('sha256', 'test-secret')
    .update(`${paymentId}|${subscriptionId}`)
    .digest('hex');
  assert.equal(razorpay.verifySubscriptionPayment({ paymentId, subscriptionId, signature }), true);
  assert.equal(razorpay.verifySubscriptionPayment({ paymentId, subscriptionId, signature: '0'.repeat(64) }), false);
  assert.equal(razorpay.verifySubscriptionPayment({ paymentId, subscriptionId, signature: 'not-a-signature' }), false);
});

test('verification and welcome templates include text and safe branded HTML', () => {
  const otp = createOtpEmail({ ownerName: '<Test>', code: '123456', expiresMinutes: 10 });
  assert.equal(otp.subject, 'Your Shyft verification code: 123456');
  assert.match(otp.text, /expires in 10 minutes/);
  assert.match(otp.html, /&lt;Test&gt;/);
  assert.match(otp.html, /support@restro360\.tech/);
  assert.match(otp.html, /#4F46E5/);
  assert.doesNotMatch(otp.html, /#a63d36|#f7f1e8/);

  const welcome = createWelcomeEmail({
    ownerName: 'Owner',
    restaurantName: 'Cafe',
    trialMonths: 3,
    trialPriceInr: 0,
    standardPriceInr: 599,
    gst: 'as applicable',
    trialEnd: '2027-03-06T10:00:00.000Z',
  });
  assert.equal(welcome.subject, 'Welcome to Shyft, Owner');
  assert.match(welcome.text, /Next steps/);
  assert.match(welcome.text, /₹0 for 3 months/);
  assert.match(welcome.text, /₹599 per month; GST as applicable/);
  assert.match(welcome.text, /No monthly subscription charge is due during your trial/);
  assert.match(welcome.text, /first recurring charge of ₹599 per month plus GST as applicable/);
  assert.match(welcome.html, /Your next steps/);
  assert.match(welcome.html, /Your plan and payment details/);
  assert.match(welcome.html, /Trial ends/);
  assert.match(welcome.html, /console\.restro360\.tech\/login/);
  assert.doesNotMatch(welcome.text, /password:/i);
  assert.doesNotMatch(welcome.text, /test payment|test mode/i);
  assert.doesNotMatch(welcome.text, /mandate verification/i);
});

test('staff credential email uses Shyft branding and escapes credentials', () => {
  const email = createStaffCredentialsEmail({
    to: 'staff@example.test',
    staffName: '<Staff>',
    restaurantName: 'Cafe',
    role: 'waiter',
    tempPassword: '<secret>',
  });
  assert.equal(email.subject, 'Your Shyft Waiter access for Cafe');
  assert.match(email.html, /&lt;Staff&gt;/);
  assert.match(email.html, /&lt;secret&gt;/);
  assert.match(email.html, /Sign in to Shyft/);
  assert.doesNotMatch(email.html, /<secret>/);
});

test('outgoing mail forces the Shyft sender name', () => {
  assert.equal(
    formatBrandedFrom('Restro360 <hello@noreply.restro360.tech>'),
    'Shyft <hello@noreply.restro360.tech>',
  );
});

test('contact notification email escapes submitted content for HTML', () => {
  const email = createContactNotificationEmail({
    name: '<Owner>',
    email: 'owner@example.test',
    restaurantName: '<Cafe>',
    message: '<script>alert(1)</script>',
  });
  assert.match(email.subject, /<Cafe>/);
  assert.match(email.text, /Shyft website/);
  assert.match(email.text, /<script>alert\(1\)<\/script>/);
  assert.match(email.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(email.html, /<script>/);
});
