BEGIN;

-- Seed every supported revenue policy as disabled. A configured rule is not a
-- payment, fee assessment, PSP authorization, or settlement.
INSERT INTO revenue_rules (division, provider_commission_bps, customer_fee_paise, collection_mode, enabled, disclosure)
VALUES
  ('SERVICE', 0, 0, 'TRANSACTION_COMMISSION', false, 'No service marketplace fee is enabled in this deployment.'),
  ('TRAVEL', 0, 0, 'PARTNER_COMMISSION', false, 'No travel partner fee is enabled in this deployment.'),
  ('BUSINESS_SUBSCRIPTION', 0, 0, 'SUBSCRIPTION', false, 'No business subscription fee is enabled in this deployment.'),
  ('FEATURED_LISTING', 0, 0, 'SPONSORED_LISTING', false, 'No featured listing fee is enabled in this deployment.'),
  ('POOL_PASSENGER', 0, 0, 'POOL_COMMISSION', false, 'Passenger pooling monetization is disabled pending legal and transport authorization.'),
  ('POOL_GOODS', 0, 0, 'POOL_COMMISSION', false, 'Goods pooling monetization is disabled pending legal and transport authorization.'),
  ('MEMBERSHIP', 0, 0, 'SUBSCRIPTION', false, 'No membership fee is enabled in this deployment.'),
  ('PAY_PER_USE', 0, 0, 'PAY_PER_USE', false, 'No pay-per-use fee is enabled in this deployment.')
ON CONFLICT (division) DO NOTHING;

COMMIT;
