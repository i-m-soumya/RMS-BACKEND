import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import test from 'node:test';
import db from '../db/connection.js';
import adminRoutes from '../api/routes/admin.js';
import authRoutes from '../api/routes/auth.js';
import onboardingRoutes from '../api/routes/onboarding.js';
import signupRoutes from '../api/routes/signup.js';
import { appConfig } from '../config/app.config.js';
import { connectRedis, redis } from '../services/redis.js';

const server = express();
server.use(express.json());
server.use('/api/admin', adminRoutes);
server.use('/api/auth', authRoutes);
server.use('/api/signup', signupRoutes);
server.use('/api/onboarding', onboardingRoutes);
const email = `trial-flow-${Date.now()}@example.test`;
const mobile = String(9000000000 + Math.floor(Math.random() * 99999999));
let signupToken;
let restaurantId;
const additionalSignupTokens = [];

function hashOtp(token, channel, code) {
  const secret = process.env.JWT_SECRET || 'rms-dev-secret-change-in-prod';
  return createHmac('sha256', secret).update(`${token}:${channel}:${code}`).digest('hex');
}

function otpRef(token) {
  return createHash('sha256').update(token).digest('hex').slice(0, 12);
}

function addThreeMonths(date) {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + 3);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

async function provisionOwner(suffix) {
  const ownerEmail = `trial-isolation-${suffix}-${Date.now()}@example.test`;
  const ownerMobile = String(7000000000 + Math.floor(Math.random() * 99999999));
  const started = await request(server).post('/api/signup/start').send({
    ownerName: `Isolation Owner ${suffix}`,
    restaurantName: `Isolation Cafe ${suffix} ${Date.now()}`,
    email: ownerEmail,
    mobile: ownerMobile,
    consent: true,
    policyVersion: appConfig.policyVersion,
    utm: {},
    referrer: '',
    hp: '',
  });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  const token = started.body.token;
  additionalSignupTokens.push(token);
  const ref = otpRef(token);
  await redis.set(`signup:otp:${ref}:email`, hashOtp(token, 'email', '654321'), { EX: 600 });
  const emailVerified = await request(server).post(`/api/signup/${token}/email-otp/verify`).send({ code: '654321' });
  assert.equal(emailVerified.status, 200, JSON.stringify(emailVerified.body));
  const sent = await request(server).post(`/api/signup/${token}/mobile-otp/send`).send({});
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const mobileVerified = await request(server).post(`/api/signup/${token}/mobile-otp/verify`).send({ code: '0000' });
  assert.equal(mobileVerified.status, 200, JSON.stringify(mobileVerified.body));
  const password = await request(server).post(`/api/signup/${token}/password`).send({ password: `isolation-pass-${suffix}-123` });
  assert.equal(password.status, 200, JSON.stringify(password.body));
  const trial = await request(server).post(`/api/signup/${token}/trial/confirm`).send({
    autopayConsent: true,
    idempotencyKey: `isolation-trial-${suffix}-key`,
  });
  assert.equal(trial.status, 200, JSON.stringify(trial.body));
  const login = await request(server).post('/api/auth/console-login').send({
    email: ownerEmail,
    password: `isolation-pass-${suffix}-123`,
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return {
    authorization: `Bearer ${login.body.token}`,
    restaurantId: login.body.user.restaurantId,
  };
}

test('signup completes verification and trial provisioning once', async () => {
  await connectRedis();

  const started = await request(server).post('/api/signup/start').send({
    ownerName: 'Trial Flow Owner',
    restaurantName: `Trial Flow Cafe ${Date.now()}`,
    email,
    mobile,
    consent: true,
    policyVersion: appConfig.policyVersion,
    utm: {},
    referrer: '',
    hp: '',
  });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  signupToken = started.body.token;
  assert.equal(started.body.step, 'email_otp');

  const statusBefore = await request(server).get(`/api/signup/${signupToken}/status`);
  assert.equal(statusBefore.status, 200);
  assert.equal(statusBefore.body.step, 'email_otp');

  const ref = otpRef(signupToken);
  const expiredCode = await request(server)
    .post(`/api/signup/${signupToken}/email-otp/verify`)
    .send({ code: '123456' });
  assert.equal(expiredCode.status, 410);
  assert.equal(expiredCode.body.error.code, 'OTP_EXPIRED');

  await redis.set(`signup:otp:${ref}:email`, hashOtp(signupToken, 'email', '123456'), { EX: 600 });
  const wrongCodes = [];
  for (let attempt = 0; attempt < appConfig.otp.maxAttempts; attempt += 1) {
    wrongCodes.push(await request(server)
      .post(`/api/signup/${signupToken}/email-otp/verify`)
      .send({ code: '000000' }));
  }
  assert.deepEqual(wrongCodes.map((response) => response.status), [400, 400, 429]);
  assert.equal(wrongCodes[2].body.error.code, 'OTP_ATTEMPTS_EXCEEDED');

  await redis.set(`signup:otp:${ref}:email`, hashOtp(signupToken, 'email', '123456'), { EX: 600 });
  const emailVerified = await request(server)
    .post(`/api/signup/${signupToken}/email-otp/verify`)
    .send({ code: '123456' });
  assert.equal(emailVerified.status, 200, JSON.stringify(emailVerified.body));
  assert.equal(emailVerified.body.step, 'mobile_otp');

  const mobileOtpSent = await request(server).post(`/api/signup/${signupToken}/mobile-otp/send`).send({});
  assert.equal(mobileOtpSent.status, 200, JSON.stringify(mobileOtpSent.body));
  const mobileOtpResend = await request(server).post(`/api/signup/${signupToken}/mobile-otp/send`).send({});
  assert.equal(mobileOtpResend.status, 429);

  const mobileVerified = await request(server)
    .post(`/api/signup/${signupToken}/mobile-otp/verify`)
    .send({ code: '0000' });
  assert.equal(mobileVerified.status, 200, JSON.stringify(mobileVerified.body));
  assert.equal(mobileVerified.body.step, 'password');

  const passwordSet = await request(server)
    .post(`/api/signup/${signupToken}/password`)
    .send({ password: 'trial-flow-password-123' });
  assert.equal(passwordSet.status, 200, JSON.stringify(passwordSet.body));
  assert.equal(passwordSet.body.step, 'trial');

  const requestTrial = () => request(server)
    .post(`/api/signup/${signupToken}/trial/confirm`)
    .send({ autopayConsent: true, idempotencyKey: 'trial-flow-idempotency-key' });
  const trialConfirmed = await requestTrial();
  assert.equal(trialConfirmed.status, 200, JSON.stringify(trialConfirmed.body));
  assert.equal(trialConfirmed.body.step, 'done');

  const subscription = await db('subscriptions').where({ signup_id: signupToken }).first();
  assert.ok(subscription);
  restaurantId = subscription.restaurant_id;
  assert.equal(subscription.status, 'trial');
  assert.equal(subscription.provider, 'dummy');
  assert.equal(Number(subscription.price_after_trial), 599);
  assert.ok(Math.abs(
    new Date(subscription.trial_end).getTime() - new Date(trialConfirmed.body.trialEnd).getTime(),
  ) < 1000);
  assert.equal(
    new Date(subscription.trial_end).toISOString(),
    addThreeMonths(new Date(subscription.trial_start)).toISOString(),
  );

  const paymentRows = await db('subscription_payments').where({ subscription_id: subscription.id });
  assert.equal(paymentRows.length, 1);
  assert.equal(paymentRows[0].status, 'trial');
  assert.equal(Number(paymentRows[0].amount), 0);
  assert.equal(paymentRows[0].provider_payment_id, null);

  const retry = await requestTrial();
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.ok(Math.abs(
    new Date(retry.body.trialEnd).getTime() - new Date(subscription.trial_end).getTime(),
  ) < 1000);
  const persistedAfterRetry = await db('subscriptions').where({ signup_id: signupToken }).first();
  assert.equal(new Date(persistedAfterRetry.trial_end).toISOString(), new Date(subscription.trial_end).toISOString());
  assert.equal(await db('subscriptions').where({ signup_id: signupToken }).count({ count: '*' }).first().then((row) => Number(row.count)), 1);
  assert.equal(await db('subscription_payments').where({ subscription_id: subscription.id }).count({ count: '*' }).first().then((row) => Number(row.count)), 1);

  const duplicateEmail = await request(server).post('/api/signup/start').send({
    ownerName: 'Another Owner',
    restaurantName: `Another Cafe ${Date.now()}`,
    email,
    mobile: String(8000000000 + Math.floor(Math.random() * 99999999)),
    consent: true,
    policyVersion: appConfig.policyVersion,
    utm: {},
    referrer: '',
    hp: '',
  });
  assert.equal(duplicateEmail.status, 409);
  assert.equal(duplicateEmail.body.error.code, 'ACCOUNT_EXISTS');

  const duplicateMobile = await request(server).post('/api/signup/start').send({
    ownerName: 'Another Owner',
    restaurantName: `Another Cafe ${Date.now()}`,
    email: `duplicate-mobile-${Date.now()}@example.test`,
    mobile,
    consent: true,
    policyVersion: appConfig.policyVersion,
    utm: {},
    referrer: '',
    hp: '',
  });
  assert.equal(duplicateMobile.status, 409);
  assert.equal(duplicateMobile.body.error.code, 'ACCOUNT_EXISTS');

  const login = await request(server)
    .post('/api/auth/console-login')
    .send({ email, password: 'trial-flow-password-123' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const authorization = `Bearer ${login.body.token}`;
  const initialProgress = await request(server)
    .get('/api/onboarding/progress')
    .set('Authorization', authorization);
  assert.equal(initialProgress.status, 200, JSON.stringify(initialProgress.body));
  assert.deepEqual(initialProgress.body.steps.map((step) => step.key), [
    'profile',
    'tables_qr',
    'menu_categories',
    'menu_items',
    'addons',
    'stock',
    'staff',
    'tax_billing',
  ]);
  assert.equal(initialProgress.body.state.wizardDismissed, false);
  assert.equal(initialProgress.body.state.wizardReplaying, false);

  const savedState = await request(server)
    .patch('/api/onboarding/state')
    .set('Authorization', authorization)
    .send({ currentStepKey: 'menu_items', wizardDismissed: true, wizardReplaying: true, checklistDismissed: true, tourCompleted: true });
  assert.equal(savedState.status, 200, JSON.stringify(savedState.body));
  assert.equal(savedState.body.state.currentStepKey, 'menu_items');
  assert.equal(savedState.body.state.wizardDismissed, true);
  assert.equal(savedState.body.state.wizardReplaying, true);
  assert.equal(savedState.body.state.checklistDismissed, true);
  assert.ok(savedState.body.state.tourCompletedAt);

  const skippedStaffStep = await request(server)
    .patch('/api/onboarding/steps/staff')
    .set('Authorization', authorization)
    .send({ status: 'skipped' });
  assert.equal(skippedStaffStep.status, 200, JSON.stringify(skippedStaffStep.body));
  const persistedProgress = await request(server)
    .get('/api/onboarding/progress')
    .set('Authorization', authorization);
  assert.equal(persistedProgress.status, 200);
  assert.equal(persistedProgress.body.steps.find((step) => step.key === 'staff').status, 'skipped');
  assert.equal(persistedProgress.body.state.currentStepKey, 'tax_billing');

  for (const stepKey of ['profile', 'tables_qr', 'menu_categories', 'menu_items', 'addons', 'stock', 'tax_billing']) {
    const skipped = await request(server)
      .patch(`/api/onboarding/steps/${stepKey}`)
      .set('Authorization', authorization)
      .send({ status: 'skipped' });
    assert.equal(skipped.status, 200, JSON.stringify(skipped.body));
  }
  const allSkippedProgress = await request(server)
    .get('/api/onboarding/progress')
    .set('Authorization', authorization);
  assert.equal(allSkippedProgress.status, 200);
  assert.equal(allSkippedProgress.body.completed, false);
  assert.equal(allSkippedProgress.body.state.completedAt, null);
  const resumedStep = await request(server)
    .patch('/api/onboarding/steps/profile')
    .set('Authorization', authorization)
    .send({ status: 'pending' });
  assert.equal(resumedStep.status, 200, JSON.stringify(resumedStep.body));
  assert.equal(resumedStep.body.steps.find((step) => step.key === 'profile').status, 'pending');
  await request(server)
    .patch('/api/onboarding/state')
    .set('Authorization', authorization)
    .send({ currentStepKey: 'tax_billing', wizardReplaying: false, tourCompleted: false });

  const nonOwnerEmail = `non-owner-${Date.now()}@example.test`;
  const nonOwnerPassword = 'non-owner-test-password';
  await db('staff').insert({
    id: randomUUID(),
    restaurant_id: restaurantId,
    name: 'Non-owner Admin',
    email: nonOwnerEmail,
    password_hash: await bcrypt.hash(nonOwnerPassword, 4),
    role: 'restaurant_admin',
    access: 'active',
    created_by_staff_id: login.body.user.id,
  });
  const nonOwnerLogin = await request(server).post('/api/auth/console-login').send({
    email: nonOwnerEmail,
    password: nonOwnerPassword,
  });
  assert.equal(nonOwnerLogin.status, 200, JSON.stringify(nonOwnerLogin.body));
  await request(server)
    .patch('/api/onboarding/state')
    .set('Authorization', authorization)
    .send({ wizardDismissed: false, wizardReplaying: false });
  const nonOwnerStateUpdate = await request(server)
    .patch('/api/onboarding/state')
    .set('Authorization', `Bearer ${nonOwnerLogin.body.token}`)
    .send({ checklistDismissed: true });
  assert.equal(nonOwnerStateUpdate.status, 403);
  assert.equal(nonOwnerStateUpdate.body.error.code, 'OWNER_REQUIRED');
  const nonOwnerSetupWrite = await request(server)
    .put('/api/admin/settings/profile')
    .set('Authorization', `Bearer ${nonOwnerLogin.body.token}`)
    .send({});
  assert.equal(nonOwnerSetupWrite.status, 403);
  assert.equal(nonOwnerSetupWrite.body.error.code, 'OWNER_REQUIRED');

  const secondOwner = await provisionOwner('other');
  assert.notEqual(secondOwner.restaurantId, restaurantId);
  const secondOwnerProgress = await request(server)
    .get('/api/onboarding/progress')
    .set('Authorization', secondOwner.authorization);
  assert.equal(secondOwnerProgress.status, 200, JSON.stringify(secondOwnerProgress.body));
  assert.equal(secondOwnerProgress.body.state.currentStepKey, 'profile');
  const secondOwnerStateUpdate = await request(server)
    .patch('/api/onboarding/state')
    .set('Authorization', secondOwner.authorization)
    .send({ currentStepKey: 'menu_items' });
  assert.equal(secondOwnerStateUpdate.status, 200, JSON.stringify(secondOwnerStateUpdate.body));
  const firstOwnerProgressAgain = await request(server)
    .get('/api/onboarding/progress')
    .set('Authorization', authorization);
  assert.equal(firstOwnerProgressAgain.body.state.currentStepKey, 'tax_billing');

  const savedProfile = await request(server)
    .put('/api/admin/settings/profile')
    .set('Authorization', authorization)
    .send({
      name: 'Derived Profile Cafe',
      managerName: 'Trial Flow Owner',
      address: '12 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
      country: 'India',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      contacts: [],
    });
  assert.equal(savedProfile.status, 200, JSON.stringify(savedProfile.body));
  const derivedProgress = await request(server)
    .get('/api/onboarding/progress')
    .set('Authorization', authorization);
  assert.equal(derivedProgress.body.steps.find((step) => step.key === 'profile').status, 'done');
  assert.equal(derivedProgress.body.setup.profileComplete, true);
});

test.after(async () => {
  try {
    for (const token of [signupToken, ...additionalSignupTokens].filter(Boolean)) {
      const subscription = await db('subscriptions').where({ signup_id: token }).first();
      if (subscription) {
        await db('subscription_payments').where({ subscription_id: subscription.id }).delete();
        await db('onboarding_state').where({ restaurant_id: subscription.restaurant_id }).delete();
        await db('onboarding_progress').where({ restaurant_id: subscription.restaurant_id }).delete();
        await db('floors').where({ restaurant_id: subscription.restaurant_id }).delete();
        const staffIds = await db('staff').where({ restaurant_id: subscription.restaurant_id }).pluck('id');
        await db('staff_sessions').whereIn('staff_id', staffIds).delete();
        await db('staff')
          .where({ restaurant_id: subscription.restaurant_id })
          .whereNotNull('created_by_staff_id')
          .update({ created_by_staff_id: null });
        await db('staff').where({ restaurant_id: subscription.restaurant_id }).delete();
        await db('restaurants').where({ id: subscription.restaurant_id }).delete();
      }
      await db('pending_signups').where({ token }).delete();
      const ref = otpRef(token);
      await redis.del(
        `signup:otp:${ref}:email`,
        `signup:otp:${ref}:mobile`,
        `signup:otp:attempts:${ref}:email`,
        `signup:otp:attempts:${ref}:mobile`,
        `signup:otp:cooldown:${ref}:email`,
        `signup:otp:cooldown:${ref}:mobile`,
      );
    }
  } finally {
    await Promise.all([db.destroy(), redis.quit()]);
  }
});
