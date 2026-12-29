import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ASSIGNMENT_STATUSES,
  getAssignmentTransitions,
  transitionAssignment,
} from './assignment-lifecycle.mjs';

const base = {
  id: 'assignment-1',
  customerId: 'customer-1',
  providerId: 'provider-1',
  status: 'PROPOSED',
  version: 1,
};

function move(assignment, role, id, nextStatus, extra = {}) {
  return transitionAssignment(assignment, {
    actorId: id,
    actorRole: role,
    nextStatus,
    expectedVersion: assignment.version,
    ...extra,
  });
}

test('all assignment statuses are defined', () => {
  assert.deepEqual(ASSIGNMENT_STATUSES, [
    'PROPOSED', 'ACCEPTED', 'DECLINED', 'SCHEDULED',
    'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'DISPUTED',
  ]);
});

test('provider can accept own proposal', () => {
  const result = move(base, 'worker', 'provider-1', 'ACCEPTED');
  assert.equal(result.status, 'ACCEPTED');
  assert.equal(result.version, 2);
});

test('provider can decline own proposal with reason', () => {
  const result = move(base, 'worker', 'provider-1', 'DECLINED', {
    reason: 'Unavailable for this date',
  });
  assert.equal(result.status, 'DECLINED');
});

test('unrelated provider cannot accept assignment', () => {
  assert.throws(
    () => move(base, 'worker', 'provider-2', 'ACCEPTED'),
    { status: 403 },
  );
});

test('customer cannot accept provider proposal', () => {
  assert.throws(
    () => move(base, 'customer', 'customer-1', 'ACCEPTED'),
    { status: 403 },
  );
});

test('admin can schedule accepted assignment', () => {
  const accepted = { ...base, status: 'ACCEPTED', version: 2 };
  const result = move(accepted, 'admin', 'admin-1', 'SCHEDULED');
  assert.equal(result.status, 'SCHEDULED');
});

test('provider can start scheduled assignment', () => {
  const scheduled = { ...base, status: 'SCHEDULED', version: 3 };
  const result = move(scheduled, 'worker', 'provider-1', 'IN_PROGRESS');
  assert.equal(result.status, 'IN_PROGRESS');
});

test('provider can complete work in progress', () => {
  const running = { ...base, status: 'IN_PROGRESS', version: 4 };
  const result = move(running, 'worker', 'provider-1', 'COMPLETED');
  assert.equal(result.status, 'COMPLETED');
});

test('customer can dispute completed assignment', () => {
  const completed = { ...base, status: 'COMPLETED', version: 5 };
  const result = move(completed, 'customer', 'customer-1', 'DISPUTED', {
    reason: 'Work was incomplete',
  });
  assert.equal(result.status, 'DISPUTED');
});

test('provider cannot dispute their own completed assignment', () => {
  const completed = { ...base, status: 'COMPLETED', version: 5 };
  assert.throws(
    () => move(completed, 'worker', 'provider-1', 'DISPUTED', {
      reason: 'I disagree',
    }),
    { status: 403 },
  );
});

test('stale version is rejected', () => {
  assert.throws(
    () => transitionAssignment(base, {
      actorId: 'provider-1',
      actorRole: 'worker',
      nextStatus: 'ACCEPTED',
      expectedVersion: 0,
    }),
    { status: 409 },
  );
});

test('reason is mandatory for decline', () => {
  assert.throws(
    () => move(base, 'worker', 'provider-1', 'DECLINED'),
    { status: 400 },
  );
});

test('invalid transition is rejected', () => {
  assert.throws(
    () => move(base, 'worker', 'provider-1', 'COMPLETED'),
    { status: 409 },
  );
});

test('admin cancellation requires a reason', () => {
  assert.throws(
    () => move(base, 'admin', 'admin-1', 'CANCELLED'),
    { status: 400 },
  );
});

test('transition records actor and audit metadata', () => {
  const result = move(base, 'worker', 'provider-1', 'ACCEPTED');
  assert.equal(result.lastTransition.actorId, 'provider-1');
  assert.equal(result.lastTransition.from, 'PROPOSED');
  assert.equal(result.lastTransition.to, 'ACCEPTED');
  assert.ok(result.updatedAt);
});

test('terminal declined state cannot be reopened', () => {
  const declined = { ...base, status: 'DECLINED', version: 2 };
  assert.deepEqual(getAssignmentTransitions('DECLINED'), []);
  assert.throws(
    () => move(declined, 'admin', 'admin-1', 'ACCEPTED'),
    { status: 409 },
  );
});
