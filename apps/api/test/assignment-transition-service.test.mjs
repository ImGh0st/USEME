import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initializeAssignmentEvents } from '../src/modules/provider-intelligence/assignment-events.mjs';
import { transitionPersistentAssignment } from '../src/modules/provider-intelligence/assignment-transition-service.mjs';

function setup() {
  const db = new DatabaseSync(':memory:');

  db.exec(`
    CREATE TABLE middlemanship_cases (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL
    );

    CREATE TABLE provider_assignments (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    INSERT INTO middlemanship_cases VALUES ('c1', 'customer1');

    INSERT INTO provider_assignments
      (id, case_id, provider_id, status, created_at, updated_at)
    VALUES
      ('a1', 'c1', 'provider1', 'PROPOSED', '2026-01-01', '2026-01-01');
  `);

  initializeAssignmentEvents(db);
  return db;
}

const base = {
  assignmentId: 'a1',
  actorId: 'provider1',
  actorRole: 'PROVIDER',
  toStatus: 'ACCEPTED',
  expectedVersion: 1
};

test('provider can accept own proposal atomically', () => {
  const db = setup();
  const result = transitionPersistentAssignment(db, base);

  assert.equal(result.status, 'ACCEPTED');
  assert.equal(result.version, 2);

  const events = db.prepare(
    'SELECT * FROM provider_assignment_events WHERE assignment_id=?'
  ).all('a1');

  assert.equal(events.length, 1);
  assert.equal(events[0].from_status, 'PROPOSED');
  assert.equal(events[0].to_status, 'ACCEPTED');
  db.close();
});

test('provider cannot modify another provider assignment', () => {
  const db = setup();

  assert.throws(
    () => transitionPersistentAssignment(db, {
      ...base, actorId: 'provider2'
    }),
    /another provider/
  );

  assert.equal(
    db.prepare('SELECT status FROM provider_assignments WHERE id=?')
      .get('a1').status,
    'PROPOSED'
  );
  db.close();
});

test('stale versions are rejected', () => {
  const db = setup();
  transitionPersistentAssignment(db, base);

  assert.throws(
    () => transitionPersistentAssignment(db, base),
    /version conflict/
  );
  db.close();
});

test('provider cannot schedule an assignment', () => {
  const db = setup();

  assert.throws(
    () => transitionPersistentAssignment(db, {
      ...base, toStatus: 'SCHEDULED'
    }),
    /not permitted/
  );
  db.close();
});

test('admin can schedule an accepted assignment', () => {
  const db = setup();

  db.prepare(`
    UPDATE provider_assignments
    SET status='ACCEPTED', version=2 WHERE id='a1'
  `).run();

  const result = transitionPersistentAssignment(db, {
    ...base,
    actorId: 'admin1',
    actorRole: 'ADMIN',
    toStatus: 'SCHEDULED',
    expectedVersion: 2
  });

  assert.equal(result.status, 'SCHEDULED');
  assert.equal(result.version, 3);
  db.close();
});

test('customer can dispute own completed assignment', () => {
  const db = setup();

  db.prepare(`
    UPDATE provider_assignments
    SET status='COMPLETED', version=2 WHERE id='a1'
  `).run();

  const result = transitionPersistentAssignment(db, {
    ...base,
    actorId: 'customer1',
    actorRole: 'CUSTOMER',
    toStatus: 'DISPUTED',
    reason: 'Work was incomplete',
    expectedVersion: 2
  });

  assert.equal(result.status, 'DISPUTED');
  db.close();
});

test('customer cannot dispute another customer assignment', () => {
  const db = setup();

  db.prepare(`
    UPDATE provider_assignments
    SET status='COMPLETED', version=2 WHERE id='a1'
  `).run();

  assert.throws(
    () => transitionPersistentAssignment(db, {
      ...base,
      actorId: 'customer2',
      actorRole: 'CUSTOMER',
      toStatus: 'DISPUTED',
      reason: 'Dispute',
      expectedVersion: 2
    }),
    /does not own/
  );
  db.close();
});

test('reason is mandatory for cancellation', () => {
  const db = setup();

  assert.throws(
    () => transitionPersistentAssignment(db, {
      ...base,
      actorId: 'admin1',
      actorRole: 'ADMIN',
      toStatus: 'CANCELLED',
      reason: ''
    }),
    /reason is required/
  );
  db.close();
});

test('failed transitions do not create audit events', () => {
  const db = setup();

  assert.throws(
    () => transitionPersistentAssignment(db, {
      ...base, toStatus: 'COMPLETED'
    }),
    /Invalid assignment transition/
  );

  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM provider_assignment_events')
      .get().n,
    0
  );
  db.close();
});
