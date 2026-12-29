import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createDatabase } from '../src/db/database.mjs';

import {
  createPersistentNeed,
  getNeedById,
  listCustomerNeeds,
  createPersistentCase,
  getCaseById,
  addPersistentAssignment,
  transitionPersistentCase,
  listAuditEvents
} from '../src/modules/universal-needs/repository.mjs';

function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'useme-v3-'));
  const db = createDatabase(path.join(directory, 'test.sqlite'));

  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });

  return db;
}

test('persistent needs can be created and retrieved', t => {
  const db = fixture(t);

  const need = createPersistentNeed(db, {
    customerId: 'customer-a',
    description: 'Need a plumber',
    category: 'HOME_SERVICES',
    originalLanguage: 'en'
  });

  assert.equal(getNeedById(db, need.id).description, 'Need a plumber');
  assert.equal(listCustomerNeeds(db, 'customer-a').length, 1);
});

test('invalid budget is rejected', t => {
  const db = fixture(t);

  assert.throws(() => createPersistentNeed(db, {
    customerId: 'customer-a',
    description: 'Need transport',
    budgetMinor: -1,
    currency: 'INR'
  }));
});

test('budget requires a valid currency', t => {
  const db = fixture(t);

  assert.throws(() => createPersistentNeed(db, {
    customerId: 'customer-a',
    description: 'Need transport',
    budgetMinor: 10000,
    currency: 'rupees'
  }));
});

test('customer cannot create a case for another customer need', t => {
  const db = fixture(t);

  const need = createPersistentNeed(db, {
    customerId: 'customer-a',
    description: 'Need packing'
  });

  assert.throws(() => createPersistentCase(db, {
    customerId: 'customer-b',
    needId: need.id
  }));
});

test('master case and independent provider assignments persist', t => {
  const db = fixture(t);

  const need = createPersistentNeed(db, {
    customerId: 'customer-a',
    description: 'Need relocation'
  });

  const master = createPersistentCase(db, {
    customerId: 'customer-a',
    needId: need.id
  });

  addPersistentAssignment(db, {
    caseId: master.id,
    providerId: 'provider-a',
    serviceCategory: 'PACKING'
  });

  const updated = addPersistentAssignment(db, {
    caseId: master.id,
    providerId: 'provider-b',
    serviceCategory: 'TRANSPORT',
    contractingModel: 'FACILITATOR'
  });

  assert.equal(updated.assignments.length, 2);
  assert.equal(getCaseById(db, master.id).assignments.length, 2);
});

test('case transitions enforce state and version checks', t => {
  const db = fixture(t);

  const need = createPersistentNeed(db, {
    customerId: 'customer-a',
    description: 'Need relocation'
  });

  const master = createPersistentCase(db, {
    customerId: 'customer-a',
    needId: need.id
  });

  const matching = transitionPersistentCase(db, {
    caseId: master.id,
    nextStatus: 'MATCHING',
    expectedVersion: 1
  });

  assert.equal(matching.status, 'MATCHING');
  assert.equal(matching.version, 2);

  assert.throws(() => transitionPersistentCase(db, {
    caseId: master.id,
    nextStatus: 'SETTLED'
  }));

  assert.throws(() => transitionPersistentCase(db, {
    caseId: master.id,
    nextStatus: 'QUOTED',
    expectedVersion: 1
  }));
});

test('audit events record case creation and assignment', t => {
  const db = fixture(t);

  const need = createPersistentNeed(db, {
    customerId: 'customer-a',
    description: 'Need cleaning'
  });

  const master = createPersistentCase(db, {
    customerId: 'customer-a',
    needId: need.id
  });

  addPersistentAssignment(db, {
    caseId: master.id,
    providerId: 'provider-a',
    serviceCategory: 'CLEANING'
  });

  const events = listAuditEvents(db, 'CASE', master.id);

  assert.equal(events.length, 2);
  assert.equal(events[0].eventType, 'CASE_CREATED');
  assert.equal(events[1].eventType, 'ASSIGNMENT_CREATED');
});
