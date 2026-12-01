import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';

export class PaymentProvider {
  async createTrialSubscription() {
    throw new Error('PaymentProvider.createTrialSubscription must be implemented');
  }
}

export class DummyPaymentProvider extends PaymentProvider {
  async createTrialSubscription() {
    return {
      status: 'trial',
      provider: 'dummy',
      providerCustomerId: null,
      providerSubscriptionId: null,
      providerPaymentId: null,
    };
  }
}

export class RazorpayPaymentProvider extends PaymentProvider {
  constructor({ client, keyId = process.env.RAZORPAY_KEY_ID, keySecret = process.env.RAZORPAY_KEY_SECRET, planId = process.env.RAZORPAY_PLAN_ID } = {}) {
    super();
    this.client = client;
    this.keyId = keyId?.trim();
    this.keySecret = keySecret?.trim();
    this.planId = planId?.trim();
  }

  getClient() {
    if (!this.keyId || !this.keySecret) {
      throw Object.assign(new Error('Razorpay API credentials are not configured.'), { code: 'PAYMENT_NOT_CONFIGURED' });
    }
    return this.client || new Razorpay({ key_id: this.keyId, key_secret: this.keySecret });
  }

  getPublicKeyId() {
    this.getClient();
    return this.keyId;
  }

  async createTrialSubscription({ signup, trialEnd }) {
    if (!this.planId) {
      throw Object.assign(new Error('Razorpay plan is not configured.'), { code: 'PAYMENT_NOT_CONFIGURED' });
    }
    const startAt = Math.floor(new Date(trialEnd).getTime() / 1000);
    if (!Number.isFinite(startAt) || startAt <= Math.floor(Date.now() / 1000)) {
      throw Object.assign(new Error('A future trial end date is required.'), { code: 'INVALID_TRIAL_END' });
    }

    const signupRef = createHash('sha256').update(signup.token).digest('hex').slice(0, 16);
    const created = await this.getClient().subscriptions.create({
      plan_id: this.planId,
      customer_notify: true,
      quantity: 1,
      total_count: 1000,
      start_at: startAt,
      notes: { signup_ref: signupRef },
    });
    if (!created?.id) {
      throw Object.assign(new Error('Razorpay did not return a subscription ID.'), { code: 'PAYMENT_PROVIDER_INVALID_RESPONSE' });
    }
    return {
      status: 'trial',
      provider: 'razorpay',
      providerCustomerId: created.customer_id || null,
      providerSubscriptionId: created.id,
      providerPaymentId: null,
    };
  }

  verifySubscriptionPayment({ paymentId, subscriptionId, signature }) {
    if (!this.keySecret) {
      throw Object.assign(new Error('Razorpay API credentials are not configured.'), { code: 'PAYMENT_NOT_CONFIGURED' });
    }
    if (typeof paymentId !== 'string' || typeof subscriptionId !== 'string'
      || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) {
      return false;
    }
    const expected = createHmac('sha256', this.keySecret)
      .update(`${paymentId}|${subscriptionId}`)
      .digest();
    const received = Buffer.from(signature, 'hex');
    return expected.length === received.length && timingSafeEqual(expected, received);
  }
}

export function getPaymentProvider(providerName) {
  if (providerName === 'dummy') return new DummyPaymentProvider();
  if (providerName === 'razorpay') return new RazorpayPaymentProvider();
  throw new Error(`Unsupported payment provider: ${providerName}`);
}
