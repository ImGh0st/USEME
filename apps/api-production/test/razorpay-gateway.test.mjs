import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { RazorpayGateway } from '../dist/payments/razorpay.gateway.js';

test('Razorpay order creation stays disabled without explicit server credentials', async () => {
  const gateway = new RazorpayGateway({ keyId: '', keySecret: '', webhookSecret: '' });
  assert.equal(gateway.isOrderCreationConfigured(), false);
  await assert.rejects(
    gateway.createOrder({ amount: 12500, currency: 'INR', receipt: 'payment-123', notes: {} }),
    /not configured/
  );
});

test('Razorpay order creation validates provider response and exposes only the public key ID', async () => {
  let requestSeen;
  const gateway = new RazorpayGateway(
    { keyId: 'rzp_test_public', keySecret: 'test_secret', webhookSecret: 'test_webhook_secret' },
    async (url, options) => {
      requestSeen = { url, options };
      return new Response(JSON.stringify({
        id: 'order_test_123', amount: 12500, currency: 'INR', status: 'created'
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
  );

  const order = await gateway.createOrder({
    amount: 12500, currency: 'INR', receipt: 'payment-123', notes: { useme_payment_id: 'payment-123' }
  });
  assert.equal(order.id, 'order_test_123');
  assert.equal(order.amount, 12500);
  assert.equal(gateway.publicKeyId(), 'rzp_test_public');
  assert.equal(requestSeen.url, 'https://api.razorpay.com/v1/orders');
  assert.equal(requestSeen.options.method, 'POST');
  assert.equal(requestSeen.options.redirect, 'error');
  assert.match(requestSeen.options.headers.Authorization, /^Basic /);
  assert.equal(requestSeen.options.headers.Authorization.includes('test_secret'), false);
});

test('Razorpay order creation rejects mismatched provider amounts and currency', async () => {
  const gateway = new RazorpayGateway(
    { keyId: 'rzp_test_public', keySecret: 'test_secret' },
    async () => new Response(JSON.stringify({
      id: 'order_test_123', amount: 125, currency: 'USD', status: 'created'
    }), { status: 200 })
  );
  await assert.rejects(
    gateway.createOrder({ amount: 12500, currency: 'INR', receipt: 'payment-123', notes: {} }),
    /valid order/
  );
});

test('Razorpay webhook HMAC verification accepts exact raw bytes and rejects tampering', () => {
  const secret = 'webhook_secret_for_tests';
  const gateway = new RazorpayGateway({ keyId: 'rzp_test_public', keySecret: 'test_secret', webhookSecret: secret });
  const rawBody = Buffer.from('{"event":"payment.captured","payload":{}}', 'utf8');
  const signature = createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(gateway.verifyWebhookSignature(rawBody, signature), true);
  assert.equal(gateway.verifyWebhookSignature(Buffer.from(rawBody.toString() + ' '), signature), false);
  assert.equal(gateway.verifyWebhookSignature(rawBody, 'invalid'), false);
  assert.equal(new RazorpayGateway({ webhookSecret: '' }).verifyWebhookSignature(rawBody, signature), false);
});


test('checkout signature is verified from the exact stored order ID and payment ID', () => {
  const secret = 'checkout_secret';
  const orderId = 'order_test_456';
  const paymentId = 'pay_test_456';
  const signature = createHmac('sha256', secret).update(orderId + '|' + paymentId).digest('hex');
  const gateway = new RazorpayGateway({ keyId: 'rzp_test', keySecret: secret });

  assert.equal(gateway.verifyCheckoutSignature(orderId, paymentId, signature), true);
  assert.equal(gateway.verifyCheckoutSignature('order_other', paymentId, signature), false);
  assert.equal(gateway.verifyCheckoutSignature(orderId, 'pay_other', signature), false);
  assert.equal(gateway.verifyCheckoutSignature(orderId, paymentId, 'invalid'), false);
  assert.equal(new RazorpayGateway({ keyId: 'rzp_test', keySecret: '' })
    .verifyCheckoutSignature(orderId, paymentId, signature), false);
});
