import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMoneySnapshot,
  formatMinorUnits,
  getCurrencyMinorUnits,
  parseAmountToMinorUnits
} from './money.mjs';

test('minor-unit precision follows the selected ISO currency', () => {
  assert.equal(getCurrencyMinorUnits('INR'), 2);
  assert.equal(getCurrencyMinorUnits('USD'), 2);
  assert.equal(getCurrencyMinorUnits('JPY'), 0);
  assert.equal(getCurrencyMinorUnits('KWD'), 3);
});

test('decimal parsing converts to integer minor units without floating-point arithmetic', () => {
  assert.equal(parseAmountToMinorUnits('1234.50', 'INR'), 123450);
  assert.equal(parseAmountToMinorUnits('1234.5', 'USD'), 123450);
  assert.equal(parseAmountToMinorUnits('1234', 'JPY'), 1234);
  assert.equal(parseAmountToMinorUnits('12.345', 'KWD'), 12345);
  assert.equal(parseAmountToMinorUnits('0.01', 'INR'), 1);
});

test('decimal parsing rejects ambiguous separators, negative amounts and excess precision', () => {
  assert.throws(() => parseAmountToMinorUnits('1,234.50', 'USD'), /without grouping separators/);
  assert.throws(() => parseAmountToMinorUnits('-1.00', 'USD'), /non-negative decimal/);
  assert.throws(() => parseAmountToMinorUnits('1.001', 'USD'), /at most 2 decimal places/);
  assert.throws(() => parseAmountToMinorUnits('1.0', 'JPY'), /at most 0 decimal places/);
  assert.throws(() => parseAmountToMinorUnits('90071992547410', 'USD'), /safe integer/);
  assert.throws(() => parseAmountToMinorUnits('100', 'ZZZ'), /Unsupported currency/);
});

test('minor-unit formatter supports currency-specific decimal precision and locale layout', () => {
  assert.equal(formatMinorUnits(123450, { currency: 'INR', locale: 'en-IN' }), '₹1,234.50');
  assert.equal(formatMinorUnits(1234, { currency: 'JPY', locale: 'ja-JP' }), '￥1,234');
  assert.match(formatMinorUnits(12345, { currency: 'KWD', locale: 'ar-KW' }), /KWD|د\.ك/);
  assert.match(formatMinorUnits(123450, { currency: 'EUR', locale: 'de-DE' }), /1\.234,50/);
  assert.throws(() => formatMinorUnits(-1, { currency: 'USD' }), /cannot be negative/);
  assert.throws(() => formatMinorUnits(1.1, { currency: 'USD' }), /safe integer or bigint/);
});

test('money snapshots expose explicit currency and exponent metadata', () => {
  assert.deepEqual(createMoneySnapshot(1234, 'JPY'), {
    amountMinor: 1234,
    currency: 'JPY',
    minorUnits: 0
  });
  assert.throws(() => createMoneySnapshot(-1, 'INR'), /non-negative safe integer/);
});
