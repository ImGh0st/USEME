import test from 'node:test';
import assert from 'node:assert/strict';
import { CatalogService } from '../dist/catalog/catalog.service.js';

const USER_ID = '2b6d0f65-18f2-46a8-8e7c-98c7ce2e78aa';
const CATEGORY_ID = '4d0c414d-a4b8-4f1e-9b47-a7b243d19b2a';

test('customer interest is rejected when the service is already bookable', async () => {
  const service = new CatalogService({
    serviceCategory: { findFirst: async () => ({ id: CATEGORY_ID, slug: 'available', name: 'Available', launchStatus: 'AVAILABLE' }) }
  });
  await assert.rejects(
    service.createCategoryInterest(USER_ID, { categoryId: CATEGORY_ID }),
    (error) => error.getStatus?.() === 409
  );
});

test('customer interest is rejected for a top-level division', async () => {
  const service = new CatalogService({
    serviceCategory: { findFirst: async () => ({ id: CATEGORY_ID, slug: 'division', name: 'Division', launchStatus: 'CATEGORY' }) }
  });
  await assert.rejects(
    service.createCategoryInterest(USER_ID, { categoryId: CATEGORY_ID }),
    (error) => error.getStatus?.() === 400
  );
});

test('customer interest is upserted with an append-only audit event', async () => {
  const audit = [];
  const service = new CatalogService({
    serviceCategory: {
      findFirst: async () => ({ id: CATEGORY_ID, slug: 'needs-review', name: 'Needs review', launchStatus: 'LICENSE_REQUIRED' })
    },
    $transaction: async (callback) => callback({
      categoryInterestRequest: {
        upsert: async ({ create, update }) => ({
          id: 'interest-id',
          categoryId: create.categoryId,
          status: update.status,
          createdAt: new Date('2027-01-01T00:00:00.000Z')
        })
      },
      universalAuditEvent: {
        create: async ({ data }) => { audit.push(data); return data; }
      }
    })
  });
  const result = await service.createCategoryInterest(USER_ID, {
    categoryId: CATEGORY_ID,
    note: 'Please let me know when the required provider checks are completed.'
  });
  assert.equal(result.id, 'interest-id');
  assert.equal(result.categoryName, 'Needs review');
  assert.equal(result.status, 'OPEN');
  assert.equal(audit[0].eventType, 'CATEGORY_INTEREST_REGISTERED');
  assert.equal(audit[0].aggregateId, CATEGORY_ID);
  assert.equal(audit[0].actorId, USER_ID);
});
