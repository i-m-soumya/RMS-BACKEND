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
  async createTrialSubscription() {
    throw new Error('not implemented');
  }
}

export function getPaymentProvider(providerName) {
  if (providerName === 'dummy') return new DummyPaymentProvider();
  if (providerName === 'razorpay') return new RazorpayPaymentProvider();
  throw new Error(`Unsupported payment provider: ${providerName}`);
}
