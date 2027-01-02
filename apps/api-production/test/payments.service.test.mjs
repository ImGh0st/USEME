import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { PaymentsService } from '../dist/payments/payments.service.js';
import { RazorpayGateway } from '../dist/payments/razorpay.gateway.js';

function testBooking(overrides = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    customerUserId: 'customer-1',
    workerUserId: 'worker-1',
    status: 'CONFIRMED',
    agreedAmountMinor: 9000n,
    currency: 'INR',
    ...overrides
  };
}

test('payment order uses the database-approved booking amount and exposes only the public key', async () => {
  let createdData;
  let updatedData;
  const prisma = {
    booking: { findUnique: async () => testBooking() },
    payment: {
      findUnique: async () => null,
      findFirst: async () => null,
      create: async ({ data }) => {
        createdData = data;
        return { id: 'payment-1', ...data };
      },
      update: async ({ data }) => {
        updatedData = data;
        return {
          id: 'payment-1', bookingId: testBooking().id, payerUserId: 'customer-1',
          amountMinor: 9000n, currency: 'INR', ...createdData, ...data
        };
      }
    }
  };
  const gateway = new RazorpayGateway(
    { keyId: 'rzp_test_public', keySecret: 'private-test-secret' },
    async (_url, options) => {
      const payload = JSON.parse(options.body);
      assert.equal(payload.amount, 9000);
      assert.equal(payload.currency, 'INR');
      assert.equal(payload.receipt, 'payment-1');
      return new Response(JSON.stringify({
        id: 'order_test_1', amount: 9000, currency: 'INR', status: 'created'
      }), { status: 200 });
    }
  );

  const service = new PaymentsService(prisma, gateway);
  const result = await service.createRazorpayOrder('customer-1', testBooking().id, {
    idempotencyKey: 'customer:request:001'
  });

  assert.equal(createdData.status, 'ORDER_CREATING');
  assert.equal(createdData.amountMinor, 9000n);
  assert.equal(updatedData.providerOrderId, 'order_test_1');
  assert.equal(updatedData.status, 'ORDER_CREATED');
  assert.equal(result.orderId, 'order_test_1');
  assert.equal(result.keyId, 'rzp_test_public');
  assert.equal(result.amountMinor, '9000');
  assert.equal(JSON.stringify(result).includes('private-test-secret'), false);
});

test('payment order rejects a booking outside the customer account', async () => {
  let providerCalled = false;
  const prisma = {
    booking: { findUnique: async () => testBooking({ customerUserId: 'someone-else' }) }
  };
  const gateway = new RazorpayGateway(
    { keyId: 'rzp_test', keySecret: 'secret' },
    async () => { providerCalled = true; return new Response('{}'); }
  );
  const service = new PaymentsService(prisma, gateway);

  await assert.rejects(
    service.createRazorpayOrder('customer-1', testBooking().id, { idempotencyKey: 'customer:request:002' }),
    /Booking not found/
  );
  assert.equal(providerCalled, false);
});

test('payment order blocks unsupported currencies before contacting Razorpay', async () => {
  let providerCalled = false;
  const prisma = {
    booking: { findUnique: async () => testBooking({ currency: 'USD' }) }
  };
  const gateway = new RazorpayGateway(
    { keyId: 'rzp_test', keySecret: 'secret' },
    async () => { providerCalled = true; return new Response('{}'); }
  );
  const service = new PaymentsService(prisma, gateway);

  await assert.rejects(
    service.createRazorpayOrder('customer-1', testBooking().id, { idempotencyKey: 'customer:request:003' }),
    /INR bookings only/
  );
  assert.equal(providerCalled, false);
});

test('signed Razorpay captured webhook is idempotently recorded with an audit event', async () => {
  let paymentUpdate;
  let bookingEvent;
  const paymentRecord = {
    id: 'payment-1',
    bookingId: testBooking().id,
    amountMinor: 9000n,
    currency: 'INR',
    provider: 'RAZORPAY',
    providerOrderId: 'order_test_1',
    status: 'ORDER_CREATED'
  };
  const prisma = {
    payment: { findFirst: async () => paymentRecord },
    $transaction: async (callback) => callback({
      payment: {
        findUnique: async () => paymentRecord,
        update: async ({ data }) => { paymentUpdate = data; return { ...paymentRecord, ...data }; }
      },
      bookingEvent: {
        create: async ({ data }) => { bookingEvent = data; return data; }
      }
    })
  };
  const secret = 'razorpay-webhook-secret';
  const gateway = new RazorpayGateway({ keyId: 'rzp_test', keySecret: 'test-secret', webhookSecret: secret });
  const service = new PaymentsService(prisma, gateway);
  const rawBody = Buffer.from(JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: {
      id: 'pay_test_1', order_id: 'order_test_1', amount: 9000, currency: 'INR'
    } } }
  }));
  const signature = createHmac('sha256', secret).update(rawBody).digest('hex');

  const result = await service.handleRazorpayWebhook(rawBody, signature);
  assert.deepEqual(result, { received: true, matched: true, updated: true, status: 'CAPTURED' });
  assert.equal(paymentUpdate.status, 'CAPTURED');
  assert.equal(paymentUpdate.providerPaymentId, 'pay_test_1');
  assert.ok(paymentUpdate.webhookVerifiedAt instanceof Date);
  assert.equal(bookingEvent.eventType, 'PAYMENT_CAPTURED');
  assert.equal(bookingEvent.metadata.provider, 'RAZORPAY');
});

test('invalid Razorpay signatures never update payment state', async () => {
  let transactionCalled = false;
  const prisma = {
    payment: { findFirst: async () => { throw new Error('The lookup must not run.'); } },
    $transaction: async () => { transactionCalled = true; }
  };
  const gateway = new RazorpayGateway({ webhookSecret: 'valid-secret' });
  const service = new PaymentsService(prisma, gateway);

  await assert.rejects(
    service.handleRazorpayWebhook(Buffer.from('{"event":"payment.captured"}'), '00'.repeat(32)),
    (error) => error instanceof UnauthorizedException
  );
  assert.equal(transactionCalled, false);
});
