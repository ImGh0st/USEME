import { randomUUID } from 'node:crypto';

const TRANSITIONS = {
  PROPOSED: ['ACCEPTED', 'DECLINED', 'CANCELLED'],
  ACCEPTED: ['SCHEDULED', 'CANCELLED', 'DISPUTED'],
  SCHEDULED: ['IN_PROGRESS', 'CANCELLED', 'DISPUTED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED', 'DISPUTED'],
  COMPLETED: ['DISPUTED'],
  DECLINED: [],
  CANCELLED: [],
  DISPUTED: []
};

const REASON_REQUIRED = new Set([
  'DECLINED', 'CANCELLED', 'DISPUTED'
]);

function authorize(db, assignment, input) {
  const { actorId, actorRole, toStatus } = input;

  if (!actorId || !actorRole) {
    throw new Error('Actor identity and role are required.');
  }

  if (actorRole === 'ADMIN') return;

  if (actorRole === 'PROVIDER') {
    if (assignment.provider_id !== actorId) {
      throw new Error('Provider cannot modify another provider assignment.');
    }

    if (!['ACCEPTED', 'DECLINED', 'IN_PROGRESS', 'COMPLETED']
      .includes(toStatus)) {
      throw new Error('Provider is not permitted to perform this transition.');
    }
    return;
  }

  if (actorRole === 'CUSTOMER') {
    if (toStatus !== 'DISPUTED') {
      throw new Error('Customer may only dispute an assignment.');
    }

    const owner = db.prepare(`
      SELECT customer_id
      FROM middlemanship_cases
      WHERE id = ?
    `).get(assignment.case_id);

    if (!owner || owner.customer_id !== actorId) {
      throw new Error('Customer does not own this assignment.');
    }
    return;
  }

  throw new Error('Unsupported actor role.');
}

export function transitionPersistentAssignment(db, input = {}) {
  const {
    assignmentId,
    actorId,
    actorRole,
    toStatus,
    reason = null,
    expectedVersion
  } = input;

  if (
    !assignmentId ||
    !toStatus ||
    !Number.isInteger(expectedVersion) ||
    expectedVersion < 1
  ) {
    throw new Error(
      'Assignment ID, target status and valid expected version are required.'
    );
  }

  if (
    REASON_REQUIRED.has(toStatus) &&
    !String(reason ?? '').trim()
  ) {
    throw new Error(`A reason is required for ${toStatus}.`);
  }

  db.exec('BEGIN IMMEDIATE');

  try {
    const assignment = db.prepare(`
      SELECT id, case_id, provider_id, status, version
      FROM provider_assignments
      WHERE id = ?
    `).get(assignmentId);

    if (!assignment) throw new Error('Assignment not found.');

    if (assignment.version !== expectedVersion) {
      throw new Error('Assignment version conflict.');
    }

    authorize(db, assignment, input);

    if (!(TRANSITIONS[assignment.status] ?? []).includes(toStatus)) {
      throw new Error(
        `Invalid assignment transition: ${assignment.status} -> ${toStatus}`
      );
    }

    const now = new Date().toISOString();
    const nextVersion = assignment.version + 1;

    const update = db.prepare(`
      UPDATE provider_assignments
      SET status = ?, version = ?, updated_at = ?
      WHERE id = ? AND version = ?
    `).run(
      toStatus,
      nextVersion,
      now,
      assignmentId,
      expectedVersion
    );

    if (Number(update.changes) !== 1) {
      throw new Error('Assignment version conflict.');
    }

    db.prepare(`
      INSERT INTO provider_assignment_events (
        event_id, assignment_id, actor_id, actor_role,
        from_status, to_status, reason, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      assignmentId,
      actorId,
      actorRole,
      assignment.status,
      toStatus,
      reason,
      JSON.stringify({ version: nextVersion }),
      now
    );

    const updated = db.prepare(`
      SELECT * FROM provider_assignments WHERE id = ?
    `).get(assignmentId);

    db.exec('COMMIT');
    return updated;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    throw error;
  }
}
