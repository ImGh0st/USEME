import { randomUUID } from 'node:crypto';

const now = () => new Date().toISOString();

const STATUSES = new Set([
  'DRAFT', 'REQUESTED', 'MATCHING', 'QUOTED',
  'ACCEPTED', 'CONFIRMED', 'IN_PROGRESS',
  'COMPLETED', 'SETTLED', 'CANCELLED',
  'EXPIRED', 'DISPUTED', 'REFUND_PENDING',
  'REFUNDED', 'FAILED', 'ON_HOLD'
]);

const TRANSITIONS = {
  DRAFT: ['REQUESTED', 'CANCELLED'],
  REQUESTED: ['MATCHING', 'CANCELLED', 'ON_HOLD'],
  MATCHING: ['QUOTED', 'CANCELLED', 'ON_HOLD'],
  QUOTED: ['ACCEPTED', 'MATCHING', 'CANCELLED'],
  ACCEPTED: ['CONFIRMED', 'CANCELLED', 'ON_HOLD'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED', 'ON_HOLD'],
  IN_PROGRESS: ['COMPLETED', 'DISPUTED', 'ON_HOLD', 'FAILED'],
  COMPLETED: ['SETTLED', 'DISPUTED', 'REFUND_PENDING'],
  SETTLED: ['DISPUTED'],
  REFUND_PENDING: ['REFUNDED', 'FAILED'],
  DISPUTED: ['REFUND_PENDING', 'SETTLED', 'ON_HOLD'],
  ON_HOLD: ['MATCHING', 'CONFIRMED', 'IN_PROGRESS', 'CANCELLED'],
  EXPIRED: [],
  CANCELLED: [],
  REFUNDED: [],
  FAILED: []
};

export function initializeUniversalRepository(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS universal_needs (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      location_json TEXT,
      budget_minor INTEGER,
      currency TEXT,
      urgency TEXT NOT NULL DEFAULT 'NORMAL',
      status TEXT NOT NULL DEFAULT 'REQUESTED',
      original_language TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_universal_needs_customer
      ON universal_needs(customer_id, created_at);

    CREATE INDEX IF NOT EXISTS idx_universal_needs_status
      ON universal_needs(status, created_at);

    CREATE TABLE IF NOT EXISTS middlemanship_cases (
      id TEXT PRIMARY KEY,
      case_number TEXT NOT NULL UNIQUE,
      need_id TEXT NOT NULL REFERENCES universal_needs(id),
      customer_id TEXT NOT NULL,
      status TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_middlemanship_customer
      ON middlemanship_cases(customer_id, created_at);

    CREATE INDEX IF NOT EXISTS idx_middlemanship_status
      ON middlemanship_cases(status, updated_at);

    CREATE TABLE IF NOT EXISTS provider_assignments (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL REFERENCES middlemanship_cases(id),
      service_category TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      contracting_model TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PROPOSED',
      quote_minor INTEGER,
      currency TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assignments_case
      ON provider_assignments(case_id, created_at);

    CREATE INDEX IF NOT EXISTS idx_assignments_provider
      ON provider_assignments(provider_id, status);

    CREATE TABLE IF NOT EXISTS universal_audit_events (
      id TEXT PRIMARY KEY,
      aggregate_type TEXT NOT NULL,
      aggregate_id TEXT NOT NULL,
      actor_id TEXT,
      event_type TEXT NOT NULL,
      event_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_universal_audit_aggregate
      ON universal_audit_events(aggregate_type, aggregate_id, created_at);
  `);
}

function audit(db, aggregateType, aggregateId, actorId, eventType, payload) {
  db.prepare(`
    INSERT INTO universal_audit_events
    (id, aggregate_type, aggregate_id, actor_id, event_type, event_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    aggregateType,
    aggregateId,
    actorId ?? null,
    eventType,
    JSON.stringify(payload ?? {}),
    now()
  );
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

export function createPersistentNeed(db, input) {
  if (!input?.customerId || !input?.description?.trim()) {
    throw new TypeError('Customer and description are required.');
  }

  if (input.description.length > 10000) {
    throw new TypeError('Description exceeds the maximum length.');
  }

  const id = randomUUID();
  const reference = `USEME-${randomUUID().slice(0, 8).toUpperCase()}`;
  const timestamp = now();

  const budget = input.budgetMinor ?? null;

  if (budget !== null &&
      (!Number.isSafeInteger(budget) || budget < 0)) {
    throw new TypeError('Budget must be a non-negative integer in minor units.');
  }

  if (budget !== null && !/^[A-Z]{3}$/.test(input.currency ?? '')) {
    throw new TypeError('A valid currency is required with a budget.');
  }

  const urgency = input.urgency ?? 'NORMAL';

  if (!['LOW', 'NORMAL', 'HIGH', 'URGENT', 'EMERGENCY'].includes(urgency)) {
    throw new TypeError('Invalid urgency.');
  }

  transaction(db, () => {
    db.prepare(`
      INSERT INTO universal_needs (
        id, reference, customer_id, description, category,
        location_json, budget_minor, currency, urgency, status,
        original_language, metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, reference, input.customerId,
      input.description.trim(),
      input.category ?? 'GENERAL',
      input.location ? JSON.stringify(input.location) : null,
      budget,
      input.currency ?? null,
      urgency,
      'REQUESTED',
      input.originalLanguage ?? null,
      JSON.stringify(input.metadata ?? {}),
      timestamp, timestamp
    );

    audit(db, 'NEED', id, input.customerId, 'NEED_CREATED', {
      reference,
      category: input.category ?? 'GENERAL'
    });
  });

  return getNeedById(db, id);
}

function mapNeed(row) {
  if (!row) return null;

  return {
    id: row.id,
    reference: row.reference,
    customerId: row.customer_id,
    description: row.description,
    category: row.category,
    location: row.location_json ? JSON.parse(row.location_json) : null,
    budgetMinor: row.budget_minor,
    currency: row.currency,
    urgency: row.urgency,
    status: row.status,
    originalLanguage: row.original_language,
    metadata: JSON.parse(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function getNeedById(db, id) {
  return mapNeed(
    db.prepare('SELECT * FROM universal_needs WHERE id = ?').get(id)
  );
}

export function listCustomerNeeds(db, customerId, limit = 50) {
  if (!customerId) throw new TypeError('Customer identity required.');

  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 100));

  return db.prepare(`
    SELECT * FROM universal_needs
    WHERE customer_id = ?
    ORDER BY created_at DESC
    LIMIT ?
  `).all(customerId, safeLimit).map(mapNeed);
}

export function createPersistentCase(db, input) {
  if (!input?.customerId || !input?.needId) {
    throw new TypeError('Customer and need are required.');
  }

  const need = getNeedById(db, input.needId);

  if (!need || need.customerId !== input.customerId) {
    throw new Error('Need not found or customer access denied.');
  }

  const id = randomUUID();
  const caseNumber = `UM-${randomUUID().slice(0, 10).toUpperCase()}`;
  const timestamp = now();

  transaction(db, () => {
    db.prepare(`
      INSERT INTO middlemanship_cases
      (id, case_number, need_id, customer_id, status, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'REQUESTED', 1, ?, ?)
    `).run(id, caseNumber, input.needId, input.customerId, timestamp, timestamp);

    audit(db, 'CASE', id, input.customerId, 'CASE_CREATED', {
      needId: input.needId,
      caseNumber
    });
  });

  return getCaseById(db, id);
}

export function getCaseById(db, id) {
  const row = db.prepare(`
    SELECT * FROM middlemanship_cases WHERE id = ?
  `).get(id);

  if (!row) return null;

  const assignments = db.prepare(`
    SELECT * FROM provider_assignments
    WHERE case_id = ?
    ORDER BY created_at
  `).all(id);

  return {
    id: row.id,
    caseNumber: row.case_number,
    needId: row.need_id,
    customerId: row.customer_id,
    status: row.status,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    assignments: assignments.map(item => ({
      id: item.id,
      serviceCategory: item.service_category,
      providerId: item.provider_id,
      contractingModel: item.contracting_model,
      status: item.status,
      quoteMinor: item.quote_minor,
      currency: item.currency,
      createdAt: item.created_at,
      updatedAt: item.updated_at
    }))
  };
}

export function addPersistentAssignment(db, input) {
  if (!input?.caseId || !input?.providerId || !input?.serviceCategory) {
    throw new TypeError('Case, provider and service category are required.');
  }

  const model = input.contractingModel ?? 'FACILITATOR';

  if (!['FACILITATOR', 'AUTHORIZED_AGENT', 'RESELLER_OPERATOR'].includes(model)) {
    throw new TypeError('Invalid contracting model.');
  }

  const id = randomUUID();
  const timestamp = now();

  transaction(db, () => {
    const master = db.prepare(`
      SELECT status FROM middlemanship_cases WHERE id = ?
    `).get(input.caseId);

    if (!master) throw new Error('Master case not found.');

    if (!['REQUESTED', 'MATCHING', 'QUOTED'].includes(master.status)) {
      throw new Error('Assignments cannot be added in this case status.');
    }

    db.prepare(`
      INSERT INTO provider_assignments
      (id, case_id, service_category, provider_id, contracting_model,
       status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'PROPOSED', ?, ?)
    `).run(
      id, input.caseId, input.serviceCategory,
      input.providerId, model, timestamp, timestamp
    );

    audit(db, 'CASE', input.caseId, input.actorId, 'ASSIGNMENT_CREATED', {
      assignmentId: id,
      providerId: input.providerId,
      serviceCategory: input.serviceCategory,
      contractingModel: model
    });
  });

  return getCaseById(db, input.caseId);
}

export function transitionPersistentCase(db, input) {
  if (!input?.caseId || !input?.nextStatus) {
    throw new TypeError('Case and next status are required.');
  }

  if (!STATUSES.has(input.nextStatus)) {
    throw new TypeError('Unknown case status.');
  }

  return transaction(db, () => {
    const current = db.prepare(`
      SELECT status, version FROM middlemanship_cases WHERE id = ?
    `).get(input.caseId);

    if (!current) throw new Error('Master case not found.');

    const permitted = TRANSITIONS[current.status] ?? [];

    if (!permitted.includes(input.nextStatus)) {
      throw new Error(`Invalid transition: ${current.status} -> ${input.nextStatus}`);
    }

    if (input.expectedVersion !== undefined &&
        input.expectedVersion !== current.version) {
      throw new Error('Version conflict. Reload the case before retrying.');
    }

    const timestamp = now();

    const result = db.prepare(`
      UPDATE middlemanship_cases
      SET status = ?, version = version + 1, updated_at = ?
      WHERE id = ? AND version = ?
    `).run(input.nextStatus, timestamp, input.caseId, current.version);

    if (result.changes !== 1) {
      throw new Error('Concurrent case update detected.');
    }

    audit(db, 'CASE', input.caseId, input.actorId, 'CASE_STATUS_CHANGED', {
      previousStatus: current.status,
      nextStatus: input.nextStatus,
      version: current.version + 1
    });

    return getCaseById(db, input.caseId);
  });
}

export function listAuditEvents(db, aggregateType, aggregateId) {
  return db.prepare(`
    SELECT id, aggregate_type, aggregate_id, actor_id,
           event_type, event_json, created_at
    FROM universal_audit_events
    WHERE aggregate_type = ? AND aggregate_id = ?
    ORDER BY rowid
  `).all(aggregateType, aggregateId).map(row => ({
    id: row.id,
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    actorId: row.actor_id,
    eventType: row.event_type,
    payload: JSON.parse(row.event_json),
    createdAt: row.created_at
  }));
}
