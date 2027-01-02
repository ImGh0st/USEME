import { createHmac, timingSafeEqual } from 'node:crypto';

export type RazorpayGatewayConfig = {
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
};

export type RazorpayOrderInput = {
  amount: number;
  currency: 'INR';
  receipt: string;
  notes: Record<string, string>;
};

export type RazorpayOrder = {
  id: string;
  amount: number;
  currency: string;
  status: string;
};

export class RazorpayGateway {
  private readonly keyId: string;
  private readonly keySecret: string;
  private readonly webhookSecret: string;

  constructor(
    config: RazorpayGatewayConfig = {},
    private readonly fetchImpl: typeof fetch = globalThis.fetch
  ) {
    this.keyId = String(config.keyId ?? process.env.RAZORPAY_KEY_ID ?? '').trim();
    this.keySecret = String(config.keySecret ?? process.env.RAZORPAY_KEY_SECRET ?? '').trim();
    this.webhookSecret = String(config.webhookSecret ?? process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim();
  }

  isOrderCreationConfigured(): boolean {
    return Boolean(this.keyId && this.keySecret);
  }

  isWebhookConfigured(): boolean {
    return Boolean(this.webhookSecret);
  }

  publicKeyId(): string {
    return this.keyId;
  }

  async createOrder(input: RazorpayOrderInput): Promise<RazorpayOrder> {
    if (!this.isOrderCreationConfigured()) {
      throw new Error('Razorpay order creation is not configured.');
    }
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || input.currency !== 'INR') {
      throw new TypeError('Razorpay order amount and currency are invalid.');
    }
    if (!/^[A-Za-z0-9._:-]{1,40}$/.test(input.receipt)) {
      throw new TypeError('Razorpay receipt must contain 1 to 40 safe characters.');
    }

    let response: Response;
    try {
      response = await this.fetchImpl('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(this.keyId + ':' + this.keySecret).toString('base64'),
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(input),
        redirect: 'error',
        signal: AbortSignal.timeout(15000)
      });
    } catch {
      throw new Error('Razorpay could not be reached. No checkout order was confirmed.');
    }

    const data = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!response.ok || !data || typeof data.id !== 'string'
      || data.amount !== input.amount || data.currency !== input.currency) {
      throw new Error('Razorpay did not return a valid order. No checkout order was confirmed.');
    }
    return {
      id: data.id,
      amount: Number(data.amount),
      currency: String(data.currency),
      status: typeof data.status === 'string' ? data.status : 'created'
    };
  }

  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string | undefined): boolean {
    if (!this.keySecret || !/^order_[A-Za-z0-9]+$/.test(orderId)
      || !/^pay_[A-Za-z0-9]+$/.test(paymentId)
      || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
    const expected = createHmac('sha256', this.keySecret).update(orderId + '|' + paymentId).digest();
    const supplied = Buffer.from(signature, 'hex');
    return supplied.length === expected.length && timingSafeEqual(expected, supplied);
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!this.isWebhookConfigured() || !rawBody || typeof signature !== 'string'
      || !/^[a-f0-9]{64}$/i.test(signature)) return false;
    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest();
    const supplied = Buffer.from(signature, 'hex');
    return supplied.length === expected.length && timingSafeEqual(expected, supplied);
  }
}
