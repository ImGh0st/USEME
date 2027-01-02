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

test('payment order remains disabled when webhook verification secret is missing', async () => {
  const gateway = new RazorpayGateway({ keyId: 'rzp_test_public', keySecret: 'private-test-secret', webhookSecret: '' });
  const service = new PaymentsService({}, gateway);
  await assert.rejects(
    service.createRazorpayOrder('customer-1', testBooking().id, { idempotencyKey: 'customer:request:missing-hook' }),
    /webhook verification secret are both required/
  );
});

test('payment order uses the database-approved booking amount and exposes only the public key', async () => {
  let createdData;
  let updatedData;
  const prisma = {
    booking: { findUnique: async () => testBooking() },
    payment: {
      aggregate: async () => ({ _sum: { amountMinor: 0n } }),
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
    { keyId: 'rzp_test_public', keySecret: 'private-test-secret', webhookSecret: 'webhook_test_secret' },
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
    { keyId: 'rzp_test', keySecret: 'secret', webhookSecret: 'webhook_test_secret' },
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
    { keyId: 'rzp_test', keySecret: 'secret', webhookSecret: 'webhook_test_secret' },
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


test('checkout signature verification uses the stored order ID and retains authorization until capture', async () => {
  const secret = 'razorpay-test-secret';
  const orderId = 'order_testauthorized';
  const paymentId = 'pay_testauthorized';
  const signature = createHmac('sha256', secret).update(orderId + '|' + paymentId).digest('hex');
  const currentPayment = {
    id: 'payment-2', bookingId: testBooking().id, payerUserId: 'customer-1',
    provider: 'RAZORPAY', providerOrderId: orderId, amountMinor: 9000n,
    currency: 'INR', status: 'ORDER_CREATED', checkoutVerifiedAt: null,
    providerPaymentId: null
  };
  let updateData;
  const prisma = {
    booking: { findUnique: async () => ({ id: currentPayment.bookingId, customerUserId: 'customer-1' }) },
    payment: { findFirst: async () => currentPayment },
    $transaction: async (callback) => callback({
      payment: {
        findUnique: async () => currentPayment,
        update: async ({ data }) => { updateData = data; return { ...currentPayment, ...data }; }
      }
    })
  };
  const gateway = new RazorpayGateway({
    keyId: 'rzp_test', keySecret: secret, webhookSecret: 'webhook-secret'
  });
  const service = new PaymentsService(prisma, gateway);

  const result = await service.verifyRazorpayCheckout('customer-1', currentPayment.bookingId, {
    paymentId, signature
  });

  assert.equal(result.verified, true);
  assert.equal(result.status, 'AUTHORIZED');
  assert.equal(result.captured, false);
  assert.equal(updateData.providerPaymentId, paymentId);
  assert.equal(updateData.status, 'AUTHORIZED');
  assert.ok(updateData.checkoutVerifiedAt instanceof Date);
});

test('checkout signature verification refuses a client-supplied different or invalid signature', async () => {
  const orderId = 'order_testauthorized';
  const currentPayment = {
    id: 'payment-3', bookingId: testBooking().id, payerUserId: 'customer-1',
    provider: 'RAZORPAY', providerOrderId: orderId, amountMinor: 9000n,
    currency: 'INR', status: 'ORDER_CREATED', checkoutVerifiedAt: null,
    providerPaymentId: null
  };
  let transactionCalled = false;
  const prisma = {
    booking: { findUnique: async () => ({ id: currentPayment.bookingId, customerUserId: 'customer-1' }) },
    payment: { findFirst: async () => currentPayment },
    $transaction: async () => { transactionCalled = true; }
  };
  const gateway = new RazorpayGateway({ keyId: 'rzp_test', keySecret: 'secret' });
  const service = new PaymentsService(prisma, gateway);

  await assert.rejects(
    service.verifyRazorpayCheckout('customer-1', currentPayment.bookingId, {
      paymentId: 'pay_testinvalid', signature: 'ab'.repeat(32)
    }),
    /checkout signature is invalid/
  );
  assert.equal(transactionCalled, false);
});


test('subsequent payment orders charge only the unpaid balance after a captured payment', async () => {
  let orderAmount;
  let insertedAmount;
  const prisma = {
    booking: { findUnique: async () => testBooking() },
    payment: {
      aggregate: async () => ({ _sum: { amountMinor: 2500n } }),
      findUnique: async () => null,
      findFirst: async () => null,
      create: async ({ data }) => {
        insertedAmount = data.amountMinor;
        return { id: 'payment-balance', ...data };
      },
      update: async ({ data }) => ({
        id: 'payment-balance', amountMinor: insertedAmount, currency: 'INR', ...data
      })
    }
  };
  const gateway = new RazorpayGateway(
    { keyId: 'rzp_test_public', keySecret: 'private-test-secret', webhookSecret: 'webhook_test_secret' },
    async (_url, options) => {
      orderAmount = JSON.parse(options.body).amount;
      return new Response(JSON.stringify({
        id: 'order_balance_1', amount: 6500, currency: 'INR', status: 'created'
      }), { status: 200 });
    }
  );
  const service = new PaymentsService(prisma, gateway);
  const result = await service.createRazorpayOrder('customer-1', testBooking().id, {
    idempotencyKey: 'customer:request:balance-001'
  });
  assert.equal(insertedAmount, 6500n);
  assert.equal(orderAmount, 6500);
  assert.equal(result.amountMinor, '6500');
});


test('Razorpay payment.failed does not close the order or block retrying that order', async () => {
  const secret = 'razorpay-webhook-secret';
  const rawBody = Buffer.from(JSON.stringify({
    event: 'payment.failed',
    payload: { payment: { entity: { id: 'pay_failed_1', order_id: 'order_test_1' } } }
  }));
  const signature = createHmac('sha256', secret).update(rawBody).digest('hex');
  let paymentLookupCalled = false;
  const prisma = {
    payment: { findFirst: async () => { paymentLookupCalled = true; throw new Error('Failed attempts are not terminal order state.'); } }
  };
  const gateway = new RazorpayGateway({ webhookSecret: secret });
  const service = new PaymentsService(prisma, gateway);

  const result = await service.handleRazorpayWebhook(rawBody, signature);
  assert.deepEqual(result, { received: true, ignored: true, retrySameOrder: true });
  assert.equal(paymentLookupCalled, false);
});

test('duplicate capture webhook does not post a second booking event', async () => {
  const rawBody = Buffer.from(JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: {
      id: 'pay_test_1', order_id: 'order_test_1', amount: 9000, currency: 'INR'
    } } }
  }));
  const secret = 'razorpay-webhook-secret';
  const signature = createHmac('sha256', secret).update(rawBody).digest('hex');
  const prisma = {
    payment: {
      findFirst: async () => ({
        id: 'payment-1', bookingId: testBooking().id, amountMinor: 9000n,
        currency: 'INR', providerPaymentId: 'pay_test_1'
      })
    },
    $transaction: async (callback) => callback({
      payment: {
        findUnique: async () => ({ id: 'payment-1', status: 'CAPTURED', providerPaymentId: 'pay_test_1' }),
        update: async () => { throw new Error('Duplicate capture must not update a settled payment.'); }
      },
      bookingEvent: { create: async () => { throw new Error('Duplicate capture must not create a second event.'); } }
    })
  };
  const gateway = new RazorpayGateway({ webhookSecret: secret });
  const service = new PaymentsService(prisma, gateway);
  const result = await service.handleRazorpayWebhook(rawBody, signature);
  assert.deepEqual(result, { received: true, matched: true, updated: false, status: 'CAPTURED' });
});
