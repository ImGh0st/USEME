import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabase } from '../apps/api/src/db/database.mjs';
import { SQLITE_SCHEMA } from '../apps/api/src/db/schema.mjs';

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


test('legacy booking money migration backfills quote values and restores quote immutability', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'useme-booking-money-migration-'));
  const dbPath = path.join(root, 'legacy-booking.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const obsoleteCurrencyTriggers = [
    `CREATE TRIGGER IF NOT EXISTS trg_booking_currency_immutable BEFORE UPDATE OF currency ON bookings
WHEN NEW.currency <> OLD.currency
BEGIN SELECT RAISE(ABORT, 'Booking currency is immutable'); END;
`,
    `CREATE TRIGGER IF NOT EXISTS trg_booking_offer_currency_matches_booking BEFORE INSERT ON booking_offers
WHEN NOT EXISTS (SELECT 1 FROM bookings WHERE id = NEW.booking_id AND currency = NEW.currency)
BEGIN SELECT RAISE(ABORT, 'Booking offer currency must match parent booking currency'); END;
`,
    `CREATE TRIGGER IF NOT EXISTS trg_booking_offer_currency_update_matches_booking BEFORE UPDATE OF booking_id, currency ON booking_offers
WHEN NOT EXISTS (SELECT 1 FROM bookings WHERE id = NEW.booking_id AND currency = NEW.currency)
BEGIN SELECT RAISE(ABORT, 'Booking offer currency must match parent booking currency'); END;
`
  ];
  let oldSchema = obsoleteCurrencyTriggers.reduce((schema, trigger) => schema.replace(trigger, ''), SQLITE_SCHEMA);
  oldSchema = oldSchema
    .replace('  agreed_amount_minor INTEGER CHECK (agreed_amount_minor IS NULL OR agreed_amount_minor >= 0),\n', '')
    .replace('  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),\n', '')
    .replace('  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),\n  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),\n  sort_order', '  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),\n  sort_order')
    .replace('  additional_amount_paise INTEGER NOT NULL CHECK (additional_amount_paise >= 0),\n  additional_amount_minor INTEGER NOT NULL CHECK (additional_amount_minor > 0),\n  resume_status', '  additional_amount_paise INTEGER NOT NULL CHECK (additional_amount_paise > 0),\n  resume_status')
    .replace('  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),\n', '')
    .replace('  additional_amount_minor INTEGER NOT NULL CHECK (additional_amount_minor > 0),\n', '');

  const oldDb = new DatabaseSync(dbPath);
  oldDb.exec(oldSchema);
  oldDb.prepare(`INSERT INTO users (id,email,display_name,password_hash,created_at,updated_at)
    VALUES ('legacy-customer','legacy-customer@example.test','Legacy Customer','unused-test-hash','2026-01-01','2026-01-01')`).run();
  oldDb.prepare(`INSERT INTO users (id,email,display_name,password_hash,created_at,updated_at)
    VALUES ('legacy-worker','legacy-worker@example.test','Legacy Worker','unused-test-hash','2026-01-01','2026-01-01')`).run();
  oldDb.prepare(`INSERT INTO service_categories (id,slug,name,created_at,updated_at)
    VALUES ('legacy-category','legacy-category','Legacy Category','2026-01-01','2026-01-01')`).run();
  oldDb.prepare(`INSERT INTO bookings (
    id, customer_user_id, category_id, title, description, service_address, status, currency, created_at, updated_at
  ) VALUES ('legacy-booking','legacy-customer','legacy-category','Legacy booking','Legacy description','Legacy address','REQUESTED','USD','2026-01-01','2026-01-01')`).run();
  oldDb.prepare(`INSERT INTO booking_offers (id, booking_id, worker_user_id, message, amount_paise, created_at)
    VALUES ('legacy-offer','legacy-booking','legacy-worker','Legacy offer',1250,'2026-01-01')`).run();
  oldDb.prepare(`INSERT INTO booking_offer_line_items (
    id, offer_id, item_type, description, amount_paise, sort_order, created_at
  ) VALUES ('legacy-line','legacy-offer','LABOUR','Legacy labour',1250,0,'2026-01-01')`).run();
  oldDb.prepare(`INSERT INTO booking_change_requests (
    id,booking_id,worker_user_id,description,additional_amount_paise,resume_status,status,created_at
  ) VALUES ('legacy-change','legacy-booking','legacy-worker','Legacy approved extra work',300,'EN_ROUTE','PENDING','2026-01-01')`).run();
  oldDb.close();

  const db = createDatabase(dbPath);
  t.after(() => db.close());

  const offer = db.prepare('SELECT amount_minor AS amountMinor, currency FROM booking_offers WHERE id = ?').get('legacy-offer');
  assert.deepEqual({ ...offer }, { amountMinor: 1250, currency: 'USD' });
  const line = db.prepare('SELECT amount_paise AS legacyPaise, amount_minor AS amountMinor FROM booking_offer_line_items WHERE id = ?').get('legacy-line');
  assert.deepEqual({ ...line }, { legacyPaise: 0, amountMinor: 1250 });
  const change = db.prepare(`SELECT additional_amount_paise AS legacyPaise,
    additional_amount_minor AS amountMinor FROM booking_change_requests WHERE id = ?`).get('legacy-change');
  assert.deepEqual({ ...change }, { legacyPaise: 0, amountMinor: 300 });
  assert.throws(
    () => db.prepare('UPDATE booking_offer_line_items SET amount_minor = amount_minor WHERE id = ?').run('legacy-line'),
    /Quote line items are immutable/
  );
  assert.throws(
    () => db.prepare('DELETE FROM booking_offer_line_items WHERE id = ?').run('legacy-line'),
    /Quote line items are immutable/
  );
  assert.throws(
    () => db.prepare("UPDATE bookings SET currency = 'EUR' WHERE id = ?").run('legacy-booking'),
    /Booking currency is immutable/
  );
  assert.throws(
    () => db.prepare("UPDATE booking_offers SET currency = 'EUR' WHERE id = ?").run('legacy-offer'),
    /Booking offer currency must match parent booking currency/
  );
  assert.throws(
    () => db.prepare(`INSERT INTO booking_offers (id,booking_id,worker_user_id,message,amount_paise,amount_minor,currency,created_at)
      VALUES ('mismatched-offer','legacy-booking','legacy-customer','Wrong currency',0,100,'EUR','2026-01-02')`).run(),
    /Booking offer currency must match parent booking currency/
  );
});
