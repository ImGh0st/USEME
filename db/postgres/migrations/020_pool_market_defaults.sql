BEGIN;

-- Seed a local-market rule matrix in a non-operational state. No region/vehicle
-- combination is publishable until a human reviewer records genuine local
-- transport, licensing, legal and insurance evidence.
INSERT INTO pool_market_rules (region_code, pool_kind, vehicle_class, status)
VALUES
  ('IN-AP','PASSENGER','MOTORCYCLE','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','SCOOTER','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','AUTO_RICKSHAW','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','CAR','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','SUV','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','ELECTRIC_CAR','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','VAN','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','MINIBUS','PENDING_LEGAL_REVIEW'),
  ('IN-AP','PASSENGER','BUS','PENDING_LEGAL_REVIEW'),
  ('IN-AP','GOODS','VAN','PENDING_LEGAL_REVIEW'),
  ('IN-AP','GOODS','PICKUP','PENDING_LEGAL_REVIEW'),
  ('IN-AP','GOODS','TRUCK','PENDING_LEGAL_REVIEW'),
  ('IN-AP','GOODS','TRACTOR','PENDING_LEGAL_REVIEW'),
  ('IN-AP','GOODS','AGRICULTURAL_MACHINE','PENDING_LEGAL_REVIEW'),
  ('IN-AP','GOODS','CONSTRUCTION_MACHINE','PENDING_LEGAL_REVIEW'),
  ('IN-AP','GOODS','OTHER','PENDING_LEGAL_REVIEW')
ON CONFLICT (region_code, pool_kind, vehicle_class) DO NOTHING;

COMMIT;
