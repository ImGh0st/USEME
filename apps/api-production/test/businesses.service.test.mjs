import test from 'node:test';
import assert from 'node:assert/strict';
import { BusinessesService } from '../dist/businesses/businesses.service.js';

const USER_ID = '2b6d0f65-18f2-46a8-8e7c-98c7ce2e78aa';
const BUSINESS_ID = '4d0c414d-a4b8-4f1e-9b47-a7b243d19b2a';

test('business creation requires business capability', async () => {
  const service = new BusinessesService({
    $transaction: async (callback) => callback({
      userRole: { findUnique: async () => null }
    })
  });
  await assert.rejects(
    service.create(USER_ID, { name: 'USEME Services' }),
    (error) => error.getStatus?.() === 403
  );
});

test('business creation atomically creates an owner membership', async () => {
  let captured;
  const service = new BusinessesService({
    $transaction: async (callback) => callback({
      userRole: { findUnique: async () => ({ role: 'business' }) },
      business: {
        create: async (args) => {
          captured = args;
          return { id: BUSINESS_ID, name: 'USEME Services', status: 'PENDING' };
        }
      }
    })
  });
  const result = await service.create(USER_ID, {
    name: ' USEME Services ',
    legalName: 'USEME Services Private Limited',
    registrationCountry: 'IN'
  });
  assert.equal(captured.data.name, 'USEME Services');
  assert.equal(captured.data.creator.connect.id, USER_ID);
  assert.equal(captured.data.memberships.create.role, 'OWNER');
  assert.equal(captured.data.memberships.create.user.connect.id, USER_ID);
  assert.equal(result.membershipRole, 'OWNER');
  assert.equal(result.business.id, BUSINESS_ID);
});

test('a user cannot read a business without membership', async () => {
  const service = new BusinessesService({ businessMembership: { findUnique: async () => null } });
  await assert.rejects(
    service.detail(USER_ID, BUSINESS_ID),
    (error) => error.getStatus?.() === 404
  );
});

test('a regular member cannot edit business identity or registration details', async () => {
  let writes = 0;
  const service = new BusinessesService({
    $transaction: async (callback) => callback({
      businessMembership: { findUnique: async () => ({ role: 'MEMBER' }) },
      business: { updateMany: async () => { writes += 1; return { count: 1 }; } }
    })
  });
  await assert.rejects(
    service.update(USER_ID, BUSINESS_ID, { name: 'Different Name' }),
    (error) => error.getStatus?.() === 403
  );
  assert.equal(writes, 0);
});

test('business owner can update company details after membership verification', async () => {
  const queries = [];
  const service = new BusinessesService({
    $transaction: async (callback) => callback({
      businessMembership: {
        findUnique: async (args) => {
          queries.push(args);
          return { role: 'OWNER', permissions: {} };
        }
      },
      business: {
        updateMany: async (args) => {
          assert.equal(args.where.id, BUSINESS_ID);
          assert.equal(args.data.name, 'Renamed USEME Services');
          return { count: 1 };
        },
        findUnique: async () => ({
          id: BUSINESS_ID,
          name: 'Renamed USEME Services',
          legalName: null,
          registrationCountry: 'IN',
          email: null,
          phoneE164: null,
          status: 'PENDING',
          verificationStatus: 'PENDING',
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { memberships: 1, bookings: 0 }
        })
      }
    })
  });
  const updated = await service.update(USER_ID, BUSINESS_ID, { name: 'Renamed USEME Services' });
  assert.equal(updated.name, 'Renamed USEME Services');
  assert.equal(updated.membershipRole, 'OWNER');
  assert.equal(queries.length, 2);
});

test('business update requires at least one editable field', async () => {
  const service = new BusinessesService({
    $transaction: async (callback) => callback({
      businessMembership: { findUnique: async () => ({ role: 'OWNER', permissions: {} }) },
      business: {}
    })
  });
  await assert.rejects(
    service.update(USER_ID, BUSINESS_ID, {}),
    (error) => error.getStatus?.() === 400
  );
});
