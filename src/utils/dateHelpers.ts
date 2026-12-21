import type { LanguagePref } from '../types/rmg';

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

const BENGALI_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const ENGLISH_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const BENGALI_WEEKDAYS_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
const ENGLISH_WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function toBengaliDigits(input: string | number): string {
  return String(input).replace(/\d/g, (digit) => BENGALI_DIGITS[Number(digit)] ?? digit);
}

export function formatNumberLocalized(value: number, lang: LanguagePref, decimals = 0): string {
  const fixed = decimals > 0 ? value.toFixed(decimals) : Math.round(value).toString();
  const [intPart, decPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const combined = decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
  return lang === 'bn' ? toBengaliDigits(combined) : combined;
}

export function formatCurrencyBDT(value: number, lang: LanguagePref, decimals = 0): string {
  return `৳${formatNumberLocalized(value, lang, decimals)}`;
}

export function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function formatDateLocalized(isoDate: string, lang: LanguagePref): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const monthName =
    lang === 'bn' ? BENGALI_MONTHS[parts.month - 1] : ENGLISH_MONTHS[parts.month - 1].slice(0, 3);
  const dayStr = lang === 'bn' ? toBengaliDigits(parts.day) : String(parts.day);
  const yearStr = lang === 'bn' ? toBengaliDigits(parts.year) : String(parts.year);
  return lang === 'bn' ? `${dayStr} ${monthName}, ${yearStr}` : `${dayStr} ${monthName} ${yearStr}`;
}

export function formatMonthYearLocalized(monthYear: string, lang: LanguagePref): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthYear.trim());
  if (!match) return monthYear;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return monthYear;
  const monthName = lang === 'bn' ? BENGALI_MONTHS[month - 1] : ENGLISH_MONTHS[month - 1];
  const yearStr = lang === 'bn' ? toBengaliDigits(year) : String(year);
  return `${monthName} ${yearStr}`;
}

export function getWeekdayShort(isoDate: string, lang: LanguagePref): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return '';
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const idx = dt.getUTCDay();
  return lang === 'bn' ? BENGALI_WEEKDAYS_SHORT[idx] : ENGLISH_WEEKDAYS_SHORT[idx];
}

export function isFridayIsoDate(isoDate: string): boolean {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return false;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return dt.getUTCDay() === 5;
}

export function countInclusiveDays(startDate: string, endDate: string): number {
  const start = parseIsoDateParts(startDate);
  const end = parseIsoDateParts(endDate);
  if (!start || !end) return 0;
  const msStart = Date.UTC(start.year, start.month - 1, start.day);
  const msEnd = Date.UTC(end.year, end.month - 1, end.day);
  if (msEnd < msStart) return 0;
  return Math.floor((msEnd - msStart) / 86400000) + 1;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthYear(): string {
  return getTodayIsoDate().slice(0, 7);
}

export function getMonthCalendarDays(monthYear: string): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(monthYear);
  if (!match) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const result: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    result.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return result;
}

export function getTimeOfDayGreetingKey(hour = new Date().getHours()): 'morning' | 'afternoon' | 'evening' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  return 'evening';
}

export function getRelativeDayLabel(
  isoDate: string,
  lang: LanguagePref,
  todayIso = getTodayIsoDate()
): string {
  if (isoDate === todayIso) {
    return lang === 'bn' ? 'আজ' : 'Today';
  }
  const todayParts = parseIsoDateParts(todayIso);
  const targetParts = parseIsoDateParts(isoDate);
  if (todayParts && targetParts) {
    const msToday = Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day);
    const msTarget = Date.UTC(targetParts.year, targetParts.month - 1, targetParts.day);
    if (msToday - msTarget === 86400000) {
      return lang === 'bn' ? 'গতকাল' : 'Yesterday';
    }
  }
  return formatDateLocalized(isoDate, lang);
}

export interface ServiceTenure {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  isValid: boolean;
}

function addMonthsClamped(
  year: number,
  month: number,
  day: number,
  monthsToAdd: number
): { year: number; month: number; day: number } {
  const zeroBasedMonth = month - 1 + monthsToAdd;
  const targetYear = year + Math.floor(zeroBasedMonth / 12);
  const targetMonth = (((zeroBasedMonth % 12) + 12) % 12) + 1;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return {
    year: targetYear,
    month: targetMonth,
    day: Math.min(day, maxDay),
  };
}

export function calculateServiceTenure(
  joinDateIso: string,
  referenceIso = getTodayIsoDate()
): ServiceTenure {
  const start = parseIsoDateParts(joinDateIso);
  const end = parseIsoDateParts(referenceIso);
  if (!start || !end) {
    return { years: 0, months: 0, days: 0, totalDays: 0, isValid: false };
  }

  const msStart = Date.UTC(start.year, start.month - 1, start.day);
  const msEnd = Date.UTC(end.year, end.month - 1, end.day);
  if (msEnd < msStart) {
    return { years: 0, months: 0, days: 0, totalDays: 0, isValid: false };
  }

  const totalDays = Math.floor((msEnd - msStart) / 86400000);
  let totalMonths = (end.year - start.year) * 12 + (end.month - start.month);

  let anchor = addMonthsClamped(start.year, start.month, start.day, totalMonths);
  let msAnchor = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
  if (msAnchor > msEnd && totalMonths > 0) {
    totalMonths -= 1;
    anchor = addMonthsClamped(start.year, start.month, start.day, totalMonths);
    msAnchor = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
  }

  const days = Math.max(0, Math.round((msEnd - msAnchor) / 86400000));
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;

  return {
    years,
    months,
    days,
    totalDays,
    isValid: true,
  };
}

export function formatServiceTenure(
  joinDateIso: string,
  lang: LanguagePref,
  referenceIso = getTodayIsoDate()
): string {
  const tenure = calculateServiceTenure(joinDateIso, referenceIso);
  if (!tenure.isValid) return '';

  const parts: string[] = [];
  if (tenure.years > 0) {
    parts.push(
      lang === 'bn'
        ? `${toBengaliDigits(tenure.years)} বছর`
        : `${tenure.years} ${tenure.years === 1 ? 'yr' : 'yrs'}`
    );
  }
  if (tenure.months > 0) {
    parts.push(
      lang === 'bn'
        ? `${toBengaliDigits(tenure.months)} মাস`
        : `${tenure.months} ${tenure.months === 1 ? 'mo' : 'mos'}`
    );
  }
  if (parts.length === 0) {
    parts.push(
      lang === 'bn'
        ? `${toBengaliDigits(tenure.days)} দিন`
        : `${tenure.days} ${tenure.days === 1 ? 'day' : 'days'}`
    );
  }
  return parts.join(lang === 'bn' ? ' ' : ' ');
}

export function getDaysInMonth(year: number, month: number): number {
  const safeYear = Math.max(1900, Math.min(2100, Math.floor(year)));
  const safeMonth = Math.max(1, Math.min(12, Math.floor(month)));
  return new Date(Date.UTC(safeYear, safeMonth, 0)).getUTCDate();
}

export function compareIsoDates(a: string, b: string): number {
  const pa = parseIsoDateParts(a);
  const pb = parseIsoDateParts(b);
  if (!pa || !pb) return a.localeCompare(b);
  const msA = Date.UTC(pa.year, pa.month - 1, pa.day);
  const msB = Date.UTC(pb.year, pb.month - 1, pb.day);
  return msA === msB ? 0 : msA < msB ? -1 : 1;
}

export function clampIsoDate(isoDate: string, minIso?: string, maxIso?: string): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const maxDay = getDaysInMonth(parts.year, parts.month);
  let normalized = `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(Math.min(parts.day, maxDay)).padStart(2, '0')}`;
  if (minIso && parseIsoDateParts(minIso) && compareIsoDates(normalized, minIso) < 0) {
    normalized = minIso;
  }
  if (maxIso && parseIsoDateParts(maxIso) && compareIsoDates(normalized, maxIso) > 0) {
    normalized = maxIso;
  }
  return normalized;
}

export function composeIsoDateClamped(params: {
  year: number;
  month: number;
  day: number;
  minIso?: string;
  maxIso?: string;
}): string {
  const safeYear = Math.max(1900, Math.min(2100, Math.floor(params.year)));
  const safeMonth = Math.max(1, Math.min(12, Math.floor(params.month)));
  const maxDay = getDaysInMonth(safeYear, safeMonth);
  const safeDay = Math.max(1, Math.min(maxDay, Math.floor(params.day)));
  const iso = `${String(safeYear).padStart(4, '0')}-${String(safeMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
  return clampIsoDate(iso, params.minIso, params.maxIso);
}

export function getMonthLabelLocalized(month: number, lang: LanguagePref): string {
  const safeMonth = Math.max(1, Math.min(12, Math.floor(month)));
  return lang === 'bn' ? BENGALI_MONTHS[safeMonth - 1] : ENGLISH_MONTHS[safeMonth - 1].slice(0, 3);
}

export function formatShiftTimeLabel(totalMinutes24: number, lang: LanguagePref): string {
  const wrapped = ((Math.round(totalMinutes24) % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour24 = Math.floor(wrapped / 60);
  const minute = wrapped % 60;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  if (lang === 'bn') {
    let period = 'রাত';
    if (hour24 >= 5 && hour24 < 12) period = 'সকাল';
    else if (hour24 >= 12 && hour24 < 16) period = 'দুপুর';
    else if (hour24 >= 16 && hour24 < 18) period = 'বিকেল';
    else if (hour24 >= 18 && hour24 < 20) period = 'সন্ধ্যা';
    const hhBn = toBengaliDigits(hour12);
    const mmBn = toBengaliDigits(String(minute).padStart(2, '0'));
    return `${period} ${hhBn}:${mmBn}`;
  }

  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function formatClockTimeDisplay(
  timeStr: string | null | undefined,
  lang: LanguagePref,
  fallbackMinutes = 17 * 60
): string {
  if (!timeStr || typeof timeStr !== 'string') {
    return formatShiftTimeLabel(fallbackMinutes, lang);
  }
  const [hhRaw, mmRaw] = timeStr.split(':').map(Number);
  if (!Number.isFinite(hhRaw) || !Number.isFinite(mmRaw)) {
    return formatShiftTimeLabel(fallbackMinutes, lang);
  }
  return formatShiftTimeLabel(hhRaw * 60 + mmRaw, lang);
}
