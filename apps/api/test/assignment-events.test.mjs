import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  initializeAssignmentEvents,
  recordAssignmentEvent,
  getAssignmentEvents
} from '../src/modules/provider-intelligence/assignment-events.mjs';

function setup() {
  const db = new DatabaseSync(':memory:');

  db.exec(`
    CREATE TABLE provider_assignments (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    INSERT INTO provider_assignments
      (id, case_id, provider_id, status, created_at, updated_at)
    VALUES
      ('a1', 'c1', 'p1', 'PROPOSED', '2026-01-01', '2026-01-01');
  `);

  initializeAssignmentEvents(db);
  return db;
}

test('initializes versioning and event history', () => {
  const db = setup();
  const columns = db.prepare(
    'PRAGMA table_info(provider_assignments)'
  ).all();

  assert.ok(columns.some(column => column.name === 'version'));
  assert.equal(
    db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='provider_assignment_events'"
    ).get().name,
    'provider_assignment_events'
  );
  db.close();
});

test('records and retrieves assignment events', () => {
  const db = setup();

  recordAssignmentEvent(db, {
    eventId: 'e1',
    assignmentId: 'a1',
    actorId: 'p1',
    actorRole: 'PROVIDER',
    fromStatus: 'PROPOSED',
    toStatus: 'ACCEPTED'
  });

  const events = getAssignmentEvents(db, 'a1');
  assert.equal(events.length, 1);
  assert.equal(events[0].to_status, 'ACCEPTED');
  db.close();
});

test('rejects updates and deletions of event history', () => {
  const db = setup();

  recordAssignmentEvent(db, {
    eventId: 'e1',
    assignmentId: 'a1',
    actorRole: 'ADMIN',
    toStatus: 'PROPOSED'
  });

  assert.throws(() => {
    db.prepare(
      "UPDATE provider_assignment_events SET reason='changed' WHERE event_id='e1'"
    ).run();
  }, /append-only/);

  assert.throws(() => {
    db.prepare(
      "DELETE FROM provider_assignment_events WHERE event_id='e1'"
    ).run();
  }, /append-only/);

  db.close();
});

test('rejects events for unknown assignments', () => {
  const db = setup();

  assert.throws(() => recordAssignmentEvent(db, {
    eventId: 'e2',
    assignmentId: 'missing',
    actorRole: 'ADMIN',
    toStatus: 'ACCEPTED'
  }), /Assignment not found/);

  db.close();
});

test('rejects incompatible assignment schemas', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE provider_assignments (id TEXT PRIMARY KEY)');

  assert.throws(
    () => initializeAssignmentEvents(db),
    /Incompatible provider_assignments schema/
  );

  db.close();
});
