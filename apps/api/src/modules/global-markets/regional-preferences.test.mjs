import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REGIONAL_PREFERENCES,
  formatCurrency,
  getGlobalizationCapabilities,
  listSupportedCurrencies,
  normalizeRegionalPreferences
} from './regional-preferences.mjs';

test('regional preferences canonicalize valid BCP 47 language and locale tags', () => {
  const value = normalizeRegionalPreferences({
    locale: 'te-in',
    languageProfile: { display: 'te-in', speaking: 'hi-IN' }
  });
  assert.equal(value.locale, 'te-IN');
  assert.equal(value.languageProfile.display, 'te-IN');
  assert.equal(value.languageProfile.speaking, 'hi-IN');
  assert.equal(value.currency, 'INR');
});

test('regional preferences reject invalid countries, locales, currencies, time zones and unknown fields', () => {
  assert.throws(() => normalizeRegionalPreferences({ countryCode: 'IND' }), /ISO 3166-1/);
  assert.throws(() => normalizeRegionalPreferences({ locale: 'not a locale' }), /BCP 47/);
  assert.throws(() => normalizeRegionalPreferences({ currency: 'ZZZ' }), /Unsupported currency/);
  assert.throws(() => normalizeRegionalPreferences({ timeZone: 'Mars/Olympus' }), /time-zone/);
  assert.throws(() => normalizeRegionalPreferences({ isAdmin: true }), /Unsupported preference field/);
});

test('currency catalogue includes common markets and runtime decimal precision', () => {
  const currencies = listSupportedCurrencies('en-IN');
  const byCode = new Map(currencies.map((item) => [item.code, item]));
  assert.ok(byCode.has('INR'));
  assert.ok(byCode.has('USD'));
  assert.ok(byCode.has('EUR'));
  assert.ok(byCode.has('JPY'));
  assert.equal(byCode.get('JPY').minorUnits, 0);
  assert.equal(byCode.get('INR').minorUnits, 2);
});

test('currency formatting respects locale without silently converting the amount', () => {
  assert.equal(formatCurrency(1234.5, { currency: 'INR', locale: 'en-IN' }), '₹1,234.50');
  assert.match(formatCurrency(1234.5, { currency: 'EUR', locale: 'de-DE' }), /1\.234,50/);
  assert.throws(() => formatCurrency(Number.NaN), /finite numeric amount/);
});

test('partial preferences update without resetting unrelated language settings', () => {
  const current = normalizeRegionalPreferences({
    ...DEFAULT_REGIONAL_PREFERENCES,
    languageProfile: { ...DEFAULT_REGIONAL_PREFERENCES.languageProfile, reading: 'te-IN' }
  });
  const updated = normalizeRegionalPreferences({ currency: 'USD' }, current);
  assert.equal(updated.currency, 'USD');
  assert.equal(updated.languageProfile.reading, 'te-IN');
});

test('globalization capability report does not claim unconfigured translations or FX', () => {
  const capabilities = getGlobalizationCapabilities();
  assert.equal(capabilities.arbitraryValidLanguageTagsAccepted, true);
  assert.deepEqual(capabilities.userInterfaceTranslationLocales, ['en']);
  assert.equal(capabilities.machineTranslation.configured, false);
  assert.equal(capabilities.liveExchangeRates.configured, false);
});
