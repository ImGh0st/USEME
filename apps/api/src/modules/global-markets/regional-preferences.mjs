import { LANGUAGE_SETTINGS, createLanguageProfile, validateLanguageTag } from '../language/service.mjs';

const FALLBACK_CURRENCIES = [
  'AED','AFN','ALL','AMD','ANG','AOA','ARS','AUD','AWG','AZN','BAM','BBD','BDT','BGN','BHD','BIF','BMD','BND','BOB','BRL',
  'BSD','BTN','BWP','BYN','BZD','CAD','CDF','CHF','CLP','CNY','COP','CRC','CUP','CVE','CZK','DJF','DKK','DOP','DZD','EGP',
  'ERN','ETB','EUR','FJD','FKP','GBP','GEL','GHS','GIP','GMD','GNF','GTQ','GYD','HKD','HNL','HTG','HUF','IDR','ILS','INR',
  'IQD','IRR','ISK','JMD','JOD','JPY','KES','KGS','KHR','KMF','KPW','KRW','KWD','KYD','KZT','LAK','LBP','LKR','LRD','LSL',
  'LYD','MAD','MDL','MGA','MKD','MMK','MNT','MOP','MRU','MUR','MVR','MWK','MXN','MYR','MZN','NAD','NGN','NIO','NOK','NPR',
  'NZD','OMR','PAB','PEN','PGK','PHP','PKR','PLN','PYG','QAR','RON','RSD','RUB','RWF','SAR','SBD','SCR','SDG','SEK','SGD',
  'SHP','SLE','SLL','SOS','SRD','SSP','STN','SYP','SZL','THB','TJS','TMT','TND','TOP','TRY','TTD','TWD','TZS','UAH','UGX',
  'USD','UYU','UZS','VES','VND','VUV','WST','XAF','XCD','XOF','XPF','YER','ZAR','ZMW','ZWL'
];

const runtimeCurrencies = typeof Intl.supportedValuesOf === 'function'
  ? Intl.supportedValuesOf('currency')
  : FALLBACK_CURRENCIES;
const CURRENCY_CODES = new Set(runtimeCurrencies);
const DEFAULT_LANGUAGE_PROFILE = Object.freeze(Object.fromEntries(LANGUAGE_SETTINGS.map((key) => [key, 'en'])));

export const DEFAULT_REGIONAL_PREFERENCES = Object.freeze({
  countryCode: 'IN',
  locale: 'en-IN',
  currency: 'INR',
  timeZone: 'Asia/Kolkata',
  languageProfile: DEFAULT_LANGUAGE_PROFILE
});

const ALLOWED_PREFERENCE_FIELDS = new Set([
  'countryCode', 'locale', 'currency', 'timeZone', 'languageProfile'
]);

function normalizeCountryCode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z]{2}$/.test(value)) {
    throw new TypeError('A two-letter ISO 3166-1 country code is required.');
  }
  const code = value.toUpperCase();
  const label = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
  if (!label || label === code || label === 'Unknown Region') {
    throw new TypeError('Unsupported country/region code.');
  }
  return code;
}

export function normalizeCurrencyCode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z]{3}$/.test(value)) {
    throw new TypeError('A three-letter ISO 4217 currency code is required.');
  }
  const code = value.toUpperCase();
  if (!CURRENCY_CODES.has(code)) throw new TypeError('Unsupported currency code.');
  return code;
}

function normalizeLocale(value) {
  if (typeof value !== 'string' || value.length > 64) {
    throw new TypeError('A valid BCP 47 locale tag is required.');
  }
  const canonical = validateLanguageTag(value);
  if (Intl.DateTimeFormat.supportedLocalesOf([canonical]).length === 0) {
    throw new TypeError('This runtime does not have locale data for the selected locale.');
  }
  return canonical;
}

function normalizeTimeZone(value) {
  if (typeof value !== 'string' || value.length > 80) {
    throw new TypeError('A valid IANA time-zone identifier is required.');
  }
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    throw new TypeError('Unsupported IANA time-zone identifier.');
  }
}

export function normalizeRegionalPreferences(input = {}, base = DEFAULT_REGIONAL_PREFERENCES) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Regional preferences must be an object.');
  }
  const unknownFields = Object.keys(input).filter((key) => !ALLOWED_PREFERENCE_FIELDS.has(key));
  if (unknownFields.length) throw new TypeError(`Unsupported preference field: ${unknownFields[0]}.`);

  const mergedLanguages = { ...base.languageProfile, ...(input.languageProfile ?? {}) };
  if (!input.languageProfile || typeof input.languageProfile !== 'object' || Array.isArray(input.languageProfile)) {
    if (Object.hasOwn(input, 'languageProfile')) throw new TypeError('Language preferences must be an object.');
  }
  const unknownLanguages = Object.keys(mergedLanguages).filter((key) => !LANGUAGE_SETTINGS.includes(key));
  if (unknownLanguages.length) throw new TypeError(`Unsupported language preference: ${unknownLanguages[0]}.`);

  return {
    countryCode: input.countryCode === undefined ? base.countryCode : normalizeCountryCode(input.countryCode),
    locale: input.locale === undefined ? base.locale : normalizeLocale(input.locale),
    currency: input.currency === undefined ? base.currency : normalizeCurrencyCode(input.currency),
    timeZone: input.timeZone === undefined ? base.timeZone : normalizeTimeZone(input.timeZone),
    languageProfile: createLanguageProfile(mergedLanguages)
  };
}

export function listSupportedCurrencies(locale = 'en') {
  const canonicalLocale = normalizeLocale(locale);
  const names = new Intl.DisplayNames([canonicalLocale], { type: 'currency' });
  return [...CURRENCY_CODES].sort().map((code) => {
    const formatter = new Intl.NumberFormat(canonicalLocale, { style: 'currency', currency: code });
    const parts = formatter.formatToParts(1);
    return {
      code,
      name: names.of(code) ?? code,
      symbol: parts.find((part) => part.type === 'currency')?.value ?? code,
      minorUnits: formatter.resolvedOptions().maximumFractionDigits
    };
  });
}

export function formatCurrency(amount, { currency = 'INR', locale = 'en-IN' } = {}) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    throw new TypeError('A finite numeric amount is required.');
  }
  return new Intl.NumberFormat(normalizeLocale(locale), {
    style: 'currency',
    currency: normalizeCurrencyCode(currency)
  }).format(amount);
}

export function getGlobalizationCapabilities() {
  return {
    languagePreferenceFormat: 'BCP 47',
    languageSettings: [...LANGUAGE_SETTINGS],
    arbitraryValidLanguageTagsAccepted: true,
    userInterfaceTranslationLocales: ['en','te-IN','hi-IN','ta-IN','bn-IN','kn-IN','ml-IN','mr-IN','gu-IN','pa-IN','ur-IN'],
    machineTranslation: { configured: false, provider: 'UNCONFIGURED' },
    voiceAssistant: { configured: false, provider: 'UNCONFIGURED' },
    currencyStandard: 'ISO 4217',
    currencyRegistrySource: typeof Intl.supportedValuesOf === 'function' ? 'runtime-icu' : 'bundled-fallback',
    liveExchangeRates: { configured: false, provider: 'UNCONFIGURED' },
    note: 'Locale-aware formatting and language preferences do not imply that every UI string or machine translation is already translated. No exchange rate is invented.'
  };
}

export function createRegionalPreferencesService(db) {
  function getForUser(userId) {
    const row = db.prepare('SELECT country_code, locale, currency, time_zone, language_profile_json FROM regional_preferences WHERE user_id = ?').get(userId);
    if (!row) return { ...DEFAULT_REGIONAL_PREFERENCES, languageProfile: { ...DEFAULT_LANGUAGE_PROFILE } };
    let languageProfile;
    try { languageProfile = JSON.parse(row.language_profile_json); }
    catch { languageProfile = DEFAULT_LANGUAGE_PROFILE; }
    return normalizeRegionalPreferences({
      countryCode: row.country_code,
      locale: row.locale,
      currency: row.currency,
      timeZone: row.time_zone,
      languageProfile
    });
  }

  function updateForUser(userId, input) {
    const current = getForUser(userId);
    const next = normalizeRegionalPreferences(input, current);
    const timestamp = new Date().toISOString();
    db.prepare(`
      INSERT INTO regional_preferences
        (user_id, country_code, locale, currency, time_zone, language_profile_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        country_code = excluded.country_code,
        locale = excluded.locale,
        currency = excluded.currency,
        time_zone = excluded.time_zone,
        language_profile_json = excluded.language_profile_json,
        updated_at = excluded.updated_at
    `).run(
      userId, next.countryCode, next.locale, next.currency, next.timeZone,
      JSON.stringify(next.languageProfile), timestamp, timestamp
    );
    return next;
  }

  return Object.freeze({ getForUser, updateForUser });
}
