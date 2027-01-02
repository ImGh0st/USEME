import test from 'node:test';
import assert from 'node:assert/strict';
import { AdminService } from '../dist/admin/admin.service.js';

const ADMIN_ID = '2b6d0f65-18f2-46a8-8e7c-98c7ce2e78aa';
const CATEGORY_ID = '4d0c414d-a4b8-4f1e-9b47-a7b243d19b2a';
const REVIEW_ID = 'b6c9b3db-885e-4b77-9b49-3f9c5a73d0d1';

function txClient(overrides = {}) {
  const auditRows = [];
  return {
    auditRows,
    $transaction: async (callback) => callback({
      adminAuditLog: {
        create: async ({ data }) => {
          auditRows.push(data);
          return data;
        }
      },
      ...overrides
    })
  };
}

test('admin overview returns real database metrics and recent bookings', async () => {
  const prisma = {
    user: { count: async () => 12 },
    workerProfile: { count: async () => 4 },
    business: { count: async () => 2 },
    booking: {
      count: async ({ where }) => where.status === 'COMPLETED' ? 7 : 3,
      findMany: async () => [{
        id: 'booking-1',
        title: 'Repair request',
        status: 'REQUESTED',
        urgency: 'NORMAL',
        createdAt: new Date('2027-01-01T00:00:00.000Z'),
        customer: { displayName: 'Customer One' },
        category: { name: 'Home services' }
      }]
    },
    serviceCategory: { count: async () => 9 }
  };
  const service = new AdminService(prisma);
  const result = await service.overview();
  assert.equal(result.users, 12);
  assert.equal(result.workers, 4);
  assert.equal(result.businesses, 2);
  assert.equal(result.openBookings, 3);
  assert.equal(result.completedBookings, 7);
  assert.equal(result.pendingVerifications, 4);
  assert.equal(result.categories, 9);
  assert.equal(result.recentBookings[0].customerName, 'Customer One');
});

test('admin user listing returns role names without credential fields', async () => {
  const service = new AdminService({
    user: {
      findMany: async () => [{
        id: ADMIN_ID,
        displayName: 'Administrator',
        email: 'admin@example.test',
        status: 'ACTIVE',
        createdAt: new Date(),
        roles: [{ role: 'admin' }, { role: 'customer' }]
      }]
    }
  });
  const [row] = await service.listUsers();
  assert.deepEqual(row.roles, ['admin', 'customer']);
  assert.equal('passwordHash' in row, false);
});

test('category launch status enforces group-vs-service rules and writes an audit event', async () => {
  const prisma = txClient({
    serviceCategory: {
      findUnique: async () => ({ id: CATEGORY_ID, parentId: 'parent-id' }),
      update: async ({ data }) => ({ id: CATEGORY_ID, ...data })
    }
  });
  const service = new AdminService(prisma);
  const result = await service.setCategoryLaunchStatus(ADMIN_ID, CATEGORY_ID, {
    launchStatus: 'VERIFICATION_REQUIRED',
    reviewNote: 'Worker identity verification must be reviewed before this service is enabled.'
  });
  assert.equal(result.launchStatus, 'VERIFICATION_REQUIRED');
  assert.equal(prisma.auditRows[0].action, 'CATEGORY_LAUNCH_STATUS_CHANGED');
});

test('top-level divisions cannot be directly bookable', async () => {
  const prisma = txClient({
    serviceCategory: { findUnique: async () => ({ id: CATEGORY_ID, parentId: null }) }
  });
  const service = new AdminService(prisma);
  await assert.rejects(
    service.setCategoryLaunchStatus(ADMIN_ID, CATEGORY_ID, {
      launchStatus: 'AVAILABLE',
      reviewNote: 'This note is sufficiently long for the administrator review.'
    }),
    (error) => error.getStatus?.() === 400
  );
});

test('service-interest queue prioritizes open requests before contacted and resolved requests', async () => {
  const createdAt = (day) => new Date(`2027-01-${String(day).padStart(2, '0')}T00:00:00.000Z`);
  const service = new AdminService({
    categoryInterestRequest: {
      findMany: async () => [
        {
          id: 'resolved-new',
          status: 'RESOLVED',
          note: '',
          createdAt: createdAt(3),
          updatedAt: createdAt(3),
          user: { displayName: 'User 3', email: 'user3@example.test' },
          category: { name: 'Service 3', slug: 'service-3', launchStatus: 'DISABLED', parent: null }
        },
        {
          id: 'contacted-new',
          status: 'CONTACTED',
          note: '',
          createdAt: createdAt(5),
          updatedAt: createdAt(5),
          user: { displayName: 'User 2', email: 'user2@example.test' },
          category: { name: 'Service 2', slug: 'service-2', launchStatus: 'LICENSE_REQUIRED', parent: null }
        },
        {
          id: 'open-old',
          status: 'OPEN',
          note: '',
          createdAt: createdAt(1),
          updatedAt: createdAt(1),
          user: { displayName: 'User 1', email: 'user1@example.test' },
          category: { name: 'Service 1', slug: 'service-1', launchStatus: 'PARTNER_REQUIRED', parent: null }
        },
        {
          id: 'open-new',
          status: 'OPEN',
          note: '',
          createdAt: createdAt(6),
          updatedAt: createdAt(6),
          user: { displayName: 'User 0', email: 'user0@example.test' },
          category: { name: 'Service 0', slug: 'service-0', launchStatus: 'REGION_REVIEW_REQUIRED', parent: null }
        }
      ]
    }
  });
  const rows = await service.listCategoryInterests();
  assert.deepEqual(rows.map((row) => row.id), ['open-new', 'open-old', 'contacted-new', 'resolved-new']);
});

test('review moderation uses moderationStatus and writes an audit event', async () => {
  const prisma = txClient({
    review: {
      update: async ({ data }) => ({ id: REVIEW_ID, moderationStatus: data.moderationStatus })
    }
  });
  const service = new AdminService(prisma);
  const result = await service.setReviewStatus(ADMIN_ID, REVIEW_ID, 'HIDDEN');
  assert.deepEqual(result, { id: REVIEW_ID, status: 'HIDDEN' });
  assert.equal(prisma.auditRows[0].action, 'REVIEW_MODERATED');
});

test('category interest update validates a review note and writes an audit event', async () => {
  const prisma = txClient({
    categoryInterestRequest: {
      update: async ({ data }) => ({ id: 'interest-id', status: data.status, updatedAt: new Date() })
    }
  });
  const service = new AdminService(prisma);
  const result = await service.updateCategoryInterest(ADMIN_ID, 'interest-id', {
    status: 'CONTACTED',
    note: 'The category request has been reviewed by the service operations team.'
  });
  assert.equal(result.status, 'CONTACTED');
  assert.equal(prisma.auditRows[0].action, 'CATEGORY_INTEREST_REVIEWED');
});

test('category creation validates a top-level parent and creates an audit event', async () => {
  let created = 0;
  const prisma = txClient({
    serviceCategory: {
      create: async ({ data }) => {
        created += 1;
        return { id: CATEGORY_ID, ...data };
      }
    }
  });
  prisma.serviceCategory = {
    findUnique: async () => ({ id: 'parent-id', parentId: null })
  };
  const service = new AdminService(prisma);
  const result = await service.createCategory(ADMIN_ID, {
    name: 'New service',
    parentId: 'parent-id'
  });
  assert.equal(result.launchStatus, 'AVAILABLE');
  assert.equal(created, 1);
  assert.equal(prisma.auditRows[0].action, 'CATEGORY_CREATED');
});

test('category creation rejects nested parents without writing a category or audit event', async () => {
  let created = 0;
  const prisma = txClient({
    serviceCategory: {
      create: async () => {
        created += 1;
        return { id: CATEGORY_ID };
      }
    }
  });
  prisma.serviceCategory = {
    findUnique: async () => ({ id: 'nested-parent-id', parentId: 'root-parent-id' })
  };
  const service = new AdminService(prisma);
  await assert.rejects(
    service.createCategory(ADMIN_ID, {
      name: 'Invalid nested service',
      parentId: 'nested-parent-id'
    }),
    (error) => error.getStatus?.() === 400
  );
  assert.equal(created, 0);
  assert.equal(prisma.auditRows.length, 0);
});
