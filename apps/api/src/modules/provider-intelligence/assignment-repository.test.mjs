import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import {
  initializeAssignmentRepository,
  createAssignment,
  getAssignment,
  transitionPersistentAssignment,
  listAssignmentEvents,
} from './assignment-repository.mjs';

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE middlemanship_cases (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL
    );
    INSERT INTO middlemanship_cases VALUES ('case-1', 'customer-1');
  `);
  initializeAssignmentRepository(db);
  return db;
}

function proposal(db) {
  return createAssignment(db, {
    caseId: 'case-1',
    customerId: 'customer-1',
    providerId: 'provider-1',
    serviceCategory: 'HOME_SERVICES',
    createdBy: 'admin-1',
  });
}

test('creates persistent proposed assignment', () => {
  const db = setup();
  const item = proposal(db);
  assert.equal(item.status, 'PROPOSED');
  assert.equal(getAssignment(db, item.id).provider_id, 'provider-1');
  db.close();
});

test('rejects invalid master case ownership', () => {
  const db = setup();
  assert.throws(() => createAssignment(db, {
    caseId: 'case-1',
    customerId: 'customer-2',
    providerId: 'provider-1',
    serviceCategory: 'HOME_SERVICES',
  }), { status: 404 });
  db.close();
});

test('provider acceptance persists with version increment', () => {
  const db = setup();
  const item = proposal(db);
  const updated = transitionPersistentAssignment(db, {
    assignmentId: item.id,
    actorId: 'provider-1',
    actorRole: 'worker',
    nextStatus: 'ACCEPTED',
    expectedVersion: 1,
  });
  assert.equal(updated.status, 'ACCEPTED');
  assert.equal(updated.version, 2);
  db.close();
});

test('unrelated provider cannot accept assignment', () => {
  const db = setup();
  const item = proposal(db);
  assert.throws(() => transitionPersistentAssignment(db, {
    assignmentId: item.id,
    actorId: 'provider-2',
    actorRole: 'worker',
    nextStatus: 'ACCEPTED',
    expectedVersion: 1,
  }), { status: 403 });
  db.close();
});

test('stale version is rejected', () => {
  const db = setup();
  const item = proposal(db);
  assert.throws(() => transitionPersistentAssignment(db, {
    assignmentId: item.id,
    actorId: 'provider-1',
    actorRole: 'worker',
    nextStatus: 'ACCEPTED',
    expectedVersion: 0,
  }), { status: 409 });
  db.close();
});

test('each transition records an audit event', () => {
  const db = setup();
  const item = proposal(db);
  transitionPersistentAssignment(db, {
    assignmentId: item.id,
    actorId: 'provider-1',
    actorRole: 'worker',
    nextStatus: 'ACCEPTED',
    expectedVersion: 1,
  });
  const events = listAssignmentEvents(db, item.id);
  assert.equal(events.length, 2);
  assert.equal(events[1].toStatus, 'ACCEPTED');
  db.close();
});

test('customer can dispute completed work', () => {
  const db = setup();
  const item = proposal(db);

  db.prepare(`
    UPDATE provider_assignment_lifecycle
    SET status = 'COMPLETED', version = 2 WHERE id = ?
  `).run(item.id);

  const result = transitionPersistentAssignment(db, {
    assignmentId: item.id,
    actorId: 'customer-1',
    actorRole: 'customer',
    nextStatus: 'DISPUTED',
    expectedVersion: 2,
    reason: 'The work was incomplete',
  });

  assert.equal(result.status, 'DISPUTED');
  db.close();
});
