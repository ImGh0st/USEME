import { normalizeCurrencyCode } from './regional-preferences.mjs';

const MAX_SAFE_MINOR_UNITS = BigInt(Number.MAX_SAFE_INTEGER);

export function getCurrencyMinorUnits(currencyCode) {
  const currency = normalizeCurrencyCode(currencyCode);
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency
  }).resolvedOptions().maximumFractionDigits;
}

/**
 * Parse a canonical, ungrouped decimal string into ISO 4217 integer minor units.
 * The caller should supply the user's decimal separator-normalized value; commas
 * and grouping characters are deliberately rejected to avoid ambiguous parsing.
 */
export function parseAmountToMinorUnits(input, currencyCode) {
  const currency = normalizeCurrencyCode(currencyCode);
  const precision = getCurrencyMinorUnits(currency);
  const value = typeof input === 'number' && Number.isFinite(input) ? String(input) : String(input ?? '').trim();
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value)) {
    throw new TypeError('Enter a non-negative decimal amount without grouping separators.');
  }
  const [wholeText, fractionText = ''] = value.split('.');
  if (fractionText.length > precision) {
    throw new TypeError(currency + ' supports at most ' + precision + ' decimal places.');
  }
  const scale = 10n ** BigInt(precision);
  const whole = BigInt(wholeText);
  const fraction = precision ? BigInt((fractionText + '0'.repeat(precision)).slice(0, precision) || '0') : 0n;
  const amount = whole * scale + fraction;
  if (amount > MAX_SAFE_MINOR_UNITS) throw new RangeError('Amount exceeds the safe integer minor-unit limit.');
  return Number(amount);
}

/**
 * Format integer minor units without converting the amount through a floating
 * point major-unit calculation. This preserves every minor unit at large values.
 */
export function formatMinorUnits(minorUnits, { currency = 'INR', locale = 'en-IN' } = {}) {
  const normalizedCurrency = normalizeCurrencyCode(currency);
  let amount;
  if (typeof minorUnits === 'bigint') amount = minorUnits;
  else if (Number.isSafeInteger(minorUnits)) amount = BigInt(minorUnits);
  else throw new TypeError('A safe integer or bigint minor-unit amount is required.');
  if (amount < 0n) throw new RangeError('Minor-unit amount cannot be negative.');
  const precision = getCurrencyMinorUnits(normalizedCurrency);
  const scale = 10n ** BigInt(precision);
  const whole = amount / scale;
  const fraction = amount % scale;
  const currencyParts = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: normalizedCurrency,
    minimumFractionDigits: precision,
    maximumFractionDigits: precision
  }).formatToParts(0);
  const integerText = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0
  }).format(whole);
  const fractionText = precision
    ? new Intl.NumberFormat(locale, {
      useGrouping: false,
      minimumIntegerDigits: precision,
      maximumFractionDigits: 0
    }).format(fraction)
    : '';
  const output = [];
  let integerInserted = false;
  for (const part of currencyParts) {
    if (part.type === 'integer') {
      if (!integerInserted) output.push(integerText);
      integerInserted = true;
    } else if (part.type === 'group') {
      // Group separators are already included in integerText.
    } else if (part.type === 'fraction') {
      output.push(fractionText);
    } else {
      output.push(part.value);
    }
  }
  return output.join('');
}

export function createMoneySnapshot(minorUnits, currencyCode) {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new TypeError('Money must be a non-negative safe integer number of minor units.');
  }
  const currency = normalizeCurrencyCode(currencyCode);
  return Object.freeze({
    amountMinor: minorUnits,
    currency,
    minorUnits: getCurrencyMinorUnits(currency)
  });
}
