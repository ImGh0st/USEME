import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabase } from '../apps/api/src/db/database.mjs';

test('legacy SQLite revenue rules migrate without losing existing settings', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'useme-migration-'));
  const dbPath = path.join(root, 'legacy.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true }));

  let db = createDatabase(dbPath);
  db.exec(`DROP TABLE revenue_rules;
    CREATE TABLE revenue_rules (
      id TEXT PRIMARY KEY,
      division TEXT NOT NULL UNIQUE CHECK (division IN ('SERVICE','TRAVEL','BUSINESS_SUBSCRIPTION','FEATURED_LISTING')),
      provider_commission_bps INTEGER NOT NULL DEFAULT 0 CHECK (provider_commission_bps BETWEEN 0 AND 3000),
      customer_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (customer_fee_paise >= 0),
      enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
      disclosure TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    INSERT INTO revenue_rules (id,division,provider_commission_bps,customer_fee_paise,enabled,disclosure,updated_at)
      VALUES ('legacy-service','SERVICE',750,0,1,'Legacy disclosure remains intact.','2026-01-01T00:00:00.000Z');`);
  db.close();

  db = createDatabase(dbPath);
  t.after(() => db.close());
  const legacy = db.prepare("SELECT division,provider_commission_bps AS commission,enabled,disclosure,collection_mode AS collectionMode FROM revenue_rules WHERE division='SERVICE'").get();
  assert.deepEqual({ ...legacy }, {
    division: 'SERVICE', commission: 750, enabled: 1,
    disclosure: 'Legacy disclosure remains intact.', collectionMode: 'TRANSACTION_COMMISSION',
  });
  const divisions = db.prepare('SELECT division FROM revenue_rules ORDER BY division').all().map((row) => row.division);
  assert.equal(divisions.length, 8);
  assert.ok(divisions.includes('POOL_PASSENGER'));
  assert.ok(divisions.includes('POOL_GOODS'));
  assert.ok(divisions.includes('MEMBERSHIP'));
  assert.ok(divisions.includes('PAY_PER_USE'));
});
