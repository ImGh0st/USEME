BEGIN;

-- The registry entries are deliberately disabled. They are routing categories for
-- future authorized partner onboarding, not live ticketing integrations.
INSERT INTO travel_partners (code, name, travel_mode, integration_mode, status, status_note)
VALUES
  ('TRAIN_PARTNER_REQUIRED', 'Train booking partner required', 'TRAIN', 'AGENT_ASSISTED_EXTERNAL', 'PARTNER_REQUIRED', 'No train ticketing provider contract or live API is configured.'),
  ('BUS_PARTNER_REQUIRED', 'Bus booking partner required', 'BUS', 'AGENT_ASSISTED_EXTERNAL', 'PARTNER_REQUIRED', 'No bus ticketing provider contract or live API is configured.'),
  ('FLIGHT_PARTNER_REQUIRED', 'Flight booking partner required', 'FLIGHT', 'AGENT_ASSISTED_EXTERNAL', 'PARTNER_REQUIRED', 'No airline ticketing provider contract or live API is configured.')
ON CONFLICT (code) DO NOTHING;

COMMIT;
