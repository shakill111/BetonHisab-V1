import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countInclusiveDays,
  formatCurrencyBDT,
  formatDateLocalized,
  formatMonthYearLocalized,
  getMonthCalendarDays,
  isFridayIsoDate,
  toBengaliDigits,
} from './dateHelpers';

test('toBengaliDigits converts ASCII digits into Bengali numerals', () => {
  assert.equal(toBengaliDigits('2026-12-04'), '২০২৬-১২-০৪');
  assert.equal(toBengaliDigits(12500), '১২৫০০');
});

test('formatCurrencyBDT formats commas and Bengali digits cleanly', () => {
  assert.equal(formatCurrencyBDT(12500, 'en'), '৳12,500');
  assert.equal(formatCurrencyBDT(12500, 'bn'), '৳১২,৫০০');
  assert.equal(formatCurrencyBDT(64.42, 'bn', 2), '৳৬৪.৪২');
});

test('formatDateLocalized and formatMonthYearLocalized switch cleanly between bn and en', () => {
  assert.equal(formatDateLocalized('2026-12-04', 'en'), '4 Dec 2026');
  assert.equal(formatDateLocalized('2026-12-04', 'bn'), '৪ ডিসেম্বর, ২০২৬');
  assert.equal(formatMonthYearLocalized('2026-12', 'bn'), 'ডিসেম্বর ২০২৬');
  assert.equal(formatMonthYearLocalized('2026-12', 'en'), 'December 2026');
});

test('countInclusiveDays, isFridayIsoDate, and calendar generation work accurately', () => {
  assert.equal(countInclusiveDays('2026-12-01', '2026-12-03'), 3);
  assert.equal(countInclusiveDays('2026-12-05', '2026-12-01'), 0);
  assert.equal(isFridayIsoDate('2026-12-04'), true); // Dec 4, 2026 is Friday
  assert.equal(getMonthCalendarDays('2026-12').length, 31);
  assert.equal(getMonthCalendarDays('2024-02').length, 29);
});

import {
  calculateServiceTenure,
  formatServiceTenure,
  getRelativeDayLabel,
  getTimeOfDayGreetingKey,
} from './dateHelpers';

test('getTimeOfDayGreetingKey and getRelativeDayLabel return accurate localized keys', () => {
  assert.equal(getTimeOfDayGreetingKey(8), 'morning');
  assert.equal(getTimeOfDayGreetingKey(14), 'afternoon');
  assert.equal(getTimeOfDayGreetingKey(20), 'evening');
  assert.equal(getRelativeDayLabel('2026-12-04', 'en', '2026-12-04'), 'Today');
  assert.equal(getRelativeDayLabel('2026-12-03', 'en', '2026-12-04'), 'Yesterday');
  assert.equal(getRelativeDayLabel('2026-12-03', 'bn', '2026-12-04'), 'গতকাল');
});

test('calculateServiceTenure and formatServiceTenure compute exact tenure cleanly', () => {
  const t1 = calculateServiceTenure('2024-02-01', '2026-12-10');
  assert.deepEqual({ years: t1.years, months: t1.months, days: t1.days, isValid: t1.isValid }, {
    years: 2,
    months: 10,
    days: 9,
    isValid: true,
  });
  assert.equal(formatServiceTenure('2024-02-01', 'en', '2026-12-10'), '2 yrs 10 mos');
  assert.equal(formatServiceTenure('2024-02-01', 'bn', '2026-12-10'), '২ বছর ১০ মাস');

  const leap = calculateServiceTenure('2024-01-31', '2024-03-01');
  assert.equal(leap.years, 0);
  assert.equal(leap.months, 1);
  assert.equal(leap.days, 1);

  const future = calculateServiceTenure('2027-01-01', '2026-12-10');
  assert.equal(future.isValid, false);
  assert.equal(formatServiceTenure('2027-01-01', 'en', '2026-12-10'), '');
});

import {
  clampIsoDate,
  compareIsoDates,
  composeIsoDateClamped,
  getDaysInMonth,
  getMonthLabelLocalized,
} from './dateHelpers';

test('composeIsoDateClamped and clampIsoDate handle leap years, month lengths, and min/max bounds cleanly', () => {
  assert.equal(getDaysInMonth(2024, 2), 29);
  assert.equal(getDaysInMonth(2023, 2), 28);
  assert.equal(
    composeIsoDateClamped({ year: 2024, month: 2, day: 31 }),
    '2024-02-29'
  );
  assert.equal(
    composeIsoDateClamped({ year: 2023, month: 2, day: 31 }),
    '2023-02-28'
  );
  assert.equal(
    composeIsoDateClamped({
      year: 2026,
      month: 12,
      day: 25,
      minIso: '1975-01-01',
      maxIso: '2026-12-11',
    }),
    '2026-12-11'
  );
  assert.equal(
    composeIsoDateClamped({
      year: 2024,
      month: 12,
      day: 25,
      minIso: '1975-01-01',
      maxIso: '2026-12-11',
    }),
    '2024-12-25'
  );
  assert.equal(compareIsoDates('2024-05-10', '2026-12-11'), -1);
  assert.equal(clampIsoDate('1970-01-01', '1975-01-01', '2026-12-11'), '1975-01-01');
  assert.equal(getMonthLabelLocalized(2, 'en'), 'Feb');
  assert.equal(getMonthLabelLocalized(2, 'bn'), 'ফেব্রুয়ারি');
});
