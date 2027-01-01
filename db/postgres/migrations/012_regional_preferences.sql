BEGIN;

-- Account-level localization and regional display preferences.
-- BCP 47 and IANA time-zone values are validated by the application service.
CREATE TABLE IF NOT EXISTS regional_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  country_code char(2) NOT NULL DEFAULT 'IN',
  locale varchar(64) NOT NULL DEFAULT 'en-IN',
  currency char(3) NOT NULL DEFAULT 'INR',
  time_zone varchar(80) NOT NULL DEFAULT 'Asia/Kolkata',
  language_profile jsonb NOT NULL DEFAULT
    '{"display":"en","reading":"en","speaking":"en","translationTarget":"en","voiceAssistant":"en","search":"en","notifications":"en","subtitles":"en"}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT regional_preferences_country_code_check CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT regional_preferences_currency_check CHECK (currency ~ '^[A-Z]{3}$')
);

CREATE INDEX IF NOT EXISTS idx_regional_preferences_currency
  ON regional_preferences(currency);

COMMIT;
