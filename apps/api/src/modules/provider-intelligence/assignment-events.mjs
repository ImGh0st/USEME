const REQUIRED_COLUMNS = [
  'id',
  'case_id',
  'provider_id',
  'status',
  'created_at',
  'updated_at'
];

export function initializeAssignmentEvents(db) {
  const columns = db.prepare(
    'PRAGMA table_info(provider_assignments)'
  ).all();

  if (!columns.length) {
    throw new Error(
      'Cannot initialize assignment events: provider_assignments is missing.'
    );
  }

  const names = new Set(columns.map(column => column.name));
  const missing = REQUIRED_COLUMNS.filter(name => !names.has(name));

  if (missing.length) {
    throw new Error(
      `Incompatible provider_assignments schema. Missing: ${missing.join(', ')}`
    );
  }

  if (!names.has('version')) {
    db.exec(`
      ALTER TABLE provider_assignments
      ADD COLUMN version INTEGER NOT NULL DEFAULT 1
    `);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS provider_assignment_events (
      event_id TEXT PRIMARY KEY,
      assignment_id TEXT NOT NULL,
      actor_id TEXT,
      actor_role TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      reason TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assignment_events_assignment
      ON provider_assignment_events(assignment_id, created_at);

    CREATE TRIGGER IF NOT EXISTS assignment_events_no_update
    BEFORE UPDATE ON provider_assignment_events
    BEGIN
      SELECT RAISE(ABORT, 'Assignment events are append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS assignment_events_no_delete
    BEFORE DELETE ON provider_assignment_events
    BEGIN
      SELECT RAISE(ABORT, 'Assignment events are append-only');
    END;
  `);

  return {
    versionColumnAdded: !names.has('version'),
    eventTableReady: true
  };
}

export function recordAssignmentEvent(db, input) {
  const {
    eventId,
    assignmentId,
    actorId = null,
    actorRole,
    fromStatus = null,
    toStatus,
    reason = null,
    metadata = {},
    createdAt = new Date().toISOString()
  } = input ?? {};

  if (!eventId || !assignmentId || !actorRole || !toStatus) {
    throw new Error('Missing required assignment event fields.');
  }

  const assignment = db.prepare(
    'SELECT id FROM provider_assignments WHERE id = ?'
  ).get(assignmentId);

  if (!assignment) {
    throw new Error('Assignment not found.');
  }

  db.prepare(`
    INSERT INTO provider_assignment_events (
      event_id, assignment_id, actor_id, actor_role,
      from_status, to_status, reason, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    eventId,
    assignmentId,
    actorId,
    actorRole,
    fromStatus,
    toStatus,
    reason,
    JSON.stringify(metadata),
    createdAt
  );

  return getAssignmentEvents(db, assignmentId).at(-1);
}

export function getAssignmentEvents(db, assignmentId) {
  return db.prepare(`
    SELECT *
    FROM provider_assignment_events
    WHERE assignment_id = ?
    ORDER BY created_at ASC, event_id ASC
  `).all(assignmentId);
}
