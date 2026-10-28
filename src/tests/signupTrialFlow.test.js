import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import test from 'node:test';
import db from '../db/connection.js';
import signupRoutes from '../api/routes/signup.js';
import { appConfig } from '../config/app.config.js';
import { connectRedis, redis } from '../services/redis.js';

const server = express();
server.use(express.json());
server.use('/api/signup', signupRoutes);
const email = `trial-flow-${Date.now()}@example.test`;
const mobile = String(9000000000 + Math.floor(Math.random() * 99999999));
let signupToken;
let restaurantId;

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
});

test.after(async () => {
  if (signupToken) {
    const subscription = await db('subscriptions').where({ signup_id: signupToken }).first();
    if (subscription) {
      await db('subscription_payments').where({ subscription_id: subscription.id }).delete();
      await db('onboarding_progress').where({ restaurant_id: subscription.restaurant_id }).delete();
      await db('floors').where({ restaurant_id: subscription.restaurant_id }).delete();
      await db('staff').where({ restaurant_id: subscription.restaurant_id }).delete();
      await db('restaurants').where({ id: subscription.restaurant_id }).delete();
    }
    await db('pending_signups').where({ token: signupToken }).delete();
    const ref = otpRef(signupToken);
    await redis.del(
      `signup:otp:${ref}:email`,
      `signup:otp:${ref}:mobile`,
      `signup:otp:attempts:${ref}:email`,
      `signup:otp:attempts:${ref}:mobile`,
      `signup:otp:cooldown:${ref}:email`,
      `signup:otp:cooldown:${ref}:mobile`,
    );
  }
  await db.destroy();
  await redis.quit();
});
