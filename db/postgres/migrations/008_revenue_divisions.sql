BEGIN;

-- Add optional user membership, pay-per-use, and vehicle-pooling revenue policies.
-- All new rules are seeded disabled by the application; this migration never activates charges.
ALTER TABLE revenue_rules DROP CONSTRAINT IF EXISTS revenue_rules_division_check;
ALTER TABLE revenue_rules ADD CONSTRAINT revenue_rules_division_check
  CHECK (division IN ('SERVICE','TRAVEL','BUSINESS_SUBSCRIPTION','FEATURED_LISTING','POOL_PASSENGER','POOL_GOODS','MEMBERSHIP','PAY_PER_USE'));
ALTER TABLE revenue_rules DROP CONSTRAINT IF EXISTS revenue_rules_collection_mode_check;
ALTER TABLE revenue_rules ADD CONSTRAINT revenue_rules_collection_mode_check
  CHECK (collection_mode IN ('TRANSACTION_COMMISSION','PARTNER_COMMISSION','SUBSCRIPTION','SPONSORED_LISTING','POOL_COMMISSION','PAY_PER_USE'));

DROP TRIGGER IF EXISTS trg_pool_trip_events_immutable ON pool_trip_events;
CREATE TRIGGER trg_pool_trip_events_immutable BEFORE UPDATE OR DELETE ON pool_trip_events
FOR EACH ROW EXECUTE FUNCTION useme_reject_audit_mutation();

COMMIT;
