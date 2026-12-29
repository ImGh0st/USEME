import { randomUUID } from 'node:crypto';
import { transitionAssignment } from './assignment-lifecycle.mjs';

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
}

function parse(row) {
  if (!row) return null;
  return {
    ...row,
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function initializeAssignmentRepository(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS provider_assignment_lifecycle (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      service_category TEXT NOT NULL,
      status TEXT NOT NULL CHECK (
        status IN (
          'PROPOSED','ACCEPTED','DECLINED','SCHEDULED',
          'IN_PROGRESS','COMPLETED','CANCELLED','DISPUTED'
        )
      ),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assignment_provider_status
      ON provider_assignment_lifecycle(provider_id, status);

    CREATE INDEX IF NOT EXISTS idx_assignment_case
      ON provider_assignment_lifecycle(case_id);

    CREATE TABLE IF NOT EXISTS provider_assignment_events (
      id TEXT PRIMARY KEY,
      assignment_id TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assignment_events
      ON provider_assignment_events(assignment_id, created_at);
  `);
}

export function createAssignment(db, input) {
  if (!input?.caseId || !input?.customerId ||
      !input?.providerId || !input?.serviceCategory) {
    fail('Case, customer, provider and service category are required.');
  }

  const masterCase = db.prepare(
    'SELECT id, customer_id FROM middlemanship_cases WHERE id = ?'
  ).get(input.caseId);

  if (!masterCase || masterCase.customer_id !== input.customerId) {
    fail('Master case not found.', 404);
  }

  const id = randomUUID();
  const timestamp = new Date().toISOString();

  transaction(db, () => {
    db.prepare(`
      INSERT INTO provider_assignment_lifecycle (
        id, case_id, customer_id, provider_id,
        service_category, status, version,
        metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'PROPOSED', 1, ?, ?, ?)
    `).run(
      id,
      input.caseId,
      input.customerId,
      input.providerId,
      String(input.serviceCategory).trim(),
      JSON.stringify(input.metadata ?? {}),
      timestamp,
      timestamp,
    );

    db.prepare(`
      INSERT INTO provider_assignment_events (
        id, assignment_id, from_status, to_status,
        actor_id, actor_role, reason, created_at
      ) VALUES (?, ?, NULL, 'PROPOSED', ?, 'admin', ?, ?)
    `).run(randomUUID(), id, String(input.createdBy ?? 'system'), 'Assignment proposed', timestamp);
  });

  return getAssignment(db, id);
}

export function getAssignment(db, id) {
  const row = db.prepare(`
    SELECT * FROM provider_assignment_lifecycle WHERE id = ?
  `).get(id);

  if (!row) return null;

  const result = parse(row);
  result.metadata = JSON.parse(result.metadata_json);
  delete result.metadata_json;
  return result;
}

export function listProviderAssignments(db, providerId, limit = 50) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  return db.prepare(`
    SELECT * FROM provider_assignment_lifecycle
    WHERE provider_id = ?
    ORDER BY created_at DESC
    LIMIT ?
  `).all(providerId, safeLimit).map(parse);
}

export function transitionPersistentAssignment(db, input) {
  if (!input?.assignmentId) fail('Assignment ID is required.');

  return transaction(db, () => {
    const row = db.prepare(`
      SELECT * FROM provider_assignment_lifecycle WHERE id = ?
    `).get(input.assignmentId);

    if (!row) fail('Assignment not found.', 404);

    const current = parse(row);

    const updated = transitionAssignment({
      id: current.id,
      customerId: current.customer_id,
      providerId: current.provider_id,
      status: current.status,
      version: current.version,
    }, input);

    const result = db.prepare(`
      UPDATE provider_assignment_lifecycle
      SET status = ?, version = ?, updated_at = ?
      WHERE id = ? AND version = ?
    `).run(
      updated.status,
      updated.version,
      updated.updatedAt,
      current.id,
      current.version,
    );

    if (Number(result.changes) !== 1) {
      fail('Assignment changed concurrently. Refresh and retry.', 409);
    }

    db.prepare(`
      INSERT INTO provider_assignment_events (
        id, assignment_id, from_status, to_status,
        actor_id, actor_role, reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      current.id,
      current.status,
      updated.status,
      String(input.actorId),
      String(input.actorRole).toLowerCase(),
      String(input.reason ?? '').trim() || null,
      updated.updatedAt,
    );

    return getAssignment(db, current.id);
  });
}

export function listAssignmentEvents(db, assignmentId) {
  return db.prepare(`
    SELECT id, assignment_id AS assignmentId,
      from_status AS fromStatus, to_status AS toStatus,
      actor_id AS actorId, actor_role AS actorRole,
      reason, created_at AS createdAt
    FROM provider_assignment_events
    WHERE assignment_id = ?
    ORDER BY rowid ASC
  `).all(assignmentId);
}
