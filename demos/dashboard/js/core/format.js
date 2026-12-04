/**
 * Formatting helpers (pure — no DOM).
 *
 * House rules for this dashboard:
 *  - Western digits everywhere (1,234.50), which is what Saudi e-commerce
 *    back-offices and Excel exports use.
 *  - Amounts end with the store currency symbol ("ر.س" by default).
 *  - Dates are written out in Arabic with Gregorian month names: "4 ديسمبر 2026".
 *
 * Dates are formatted by hand instead of Intl.DateTimeFormat('ar') so the
 * output is identical in every browser (and in the Node test-suite).
 */

import { CURRENCIES } from './constants.js';

const DAY = 86_400_000;

const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fixed2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- Currency configuration (driven by Settings) ---------- */

const currency = { symbol: CURRENCIES.sar_ar.symbol, decimals: true };

/** Apply the store's currency preferences. Called on boot and when Settings change. */
export function configureFormat(settings = {}) {
  const option = CURRENCIES[settings.currency] || CURRENCIES.sar_ar;
  currency.symbol = option.symbol;
  currency.decimals = settings.decimals !== false;
}

export function currencySymbol() {
  return currency.symbol;
}

/* ---------- Numbers ---------- */

/** 12345.6 -> "12,346" (or with fraction digits when asked). */
export function fmtNumber(value, digits = 0) {
  const n = Number(value) || 0;
  if (digits === 0) return int.format(n);
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** Amount without the symbol: "1,234.50" (or "1,235" when decimals are off). */
export function fmtAmount(value) {
  const n = Number(value) || 0;
  return currency.decimals ? fixed2.format(n) : int.format(Math.round(n));
}

/** Plain-text money: "1,234.50 ر.س". Views use the HTML twin in ui/parts.js. */
export function fmtMoney(value) {
  return `${fmtAmount(value)} ${currency.symbol}`;
}

/** 12.345 -> "12.3%" */
export function fmtPercent(value, digits = 1) {
  return `${fmtNumber(Math.abs(value) < 0.05 ? 0 : value, digits)}%`;
}

/* ---------- Arabic plural agreement ---------- */

/**
 * Arabic nouns change with the number they follow:
 *   1 -> "طلب واحد" · 2 -> "طلبان/طلبين" · 3–10 -> "3 طلبات"
 *   11–99 -> "11 طلبًا" · 100, 101, 102… -> "100 طلب"
 * `twoObl` is the dual after a preposition or verbal noun ("من طلبين").
 */
export const NOUNS = {
  order: { one: 'طلب واحد', two: 'طلبان', twoObl: 'طلبين', few: 'طلبات', many: 'طلبًا', other: 'طلب' },
  product: { one: 'منتج واحد', two: 'منتجان', twoObl: 'منتجين', few: 'منتجات', many: 'منتجًا', other: 'منتج' },
  customer: { one: 'عميل واحد', two: 'عميلان', twoObl: 'عميلين', few: 'عملاء', many: 'عميلًا', other: 'عميل' },
  piece: { one: 'قطعة واحدة', two: 'قطعتان', twoObl: 'قطعتين', few: 'قطع', many: 'قطعة', other: 'قطعة' },
  result: { one: 'نتيجة واحدة', two: 'نتيجتان', twoObl: 'نتيجتين', few: 'نتائج', many: 'نتيجة', other: 'نتيجة' },
  minute: { one: 'دقيقة', two: 'دقيقتين', twoObl: 'دقيقتين', few: 'دقائق', many: 'دقيقة', other: 'دقيقة' },
  hour: { one: 'ساعة', two: 'ساعتين', twoObl: 'ساعتين', few: 'ساعات', many: 'ساعة', other: 'ساعة' },
  day: { one: 'يوم', two: 'يومين', twoObl: 'يومين', few: 'أيام', many: 'يومًا', other: 'يوم' },
  week: { one: 'أسبوع', two: 'أسبوعين', twoObl: 'أسبوعين', few: 'أسابيع', many: 'أسبوعًا', other: 'أسبوع' },
};

/**
 * Number + correctly inflected noun.
 * @param {number} n
 * @param {object} noun one of NOUNS
 * @param {{oblique?: boolean}} [opts] use the genitive/accusative dual
 */
export function fmtCount(n, noun, opts = {}) {
  const abs = Math.abs(Math.trunc(Number(n) || 0));
  if (abs === 1) return noun.one;
  if (abs === 2) return opts.oblique ? noun.twoObl : noun.two;
  const mod = abs % 100;
  const num = fmtNumber(abs);
  if (mod >= 3 && mod <= 10) return `${num} ${noun.few}`;
  if (mod >= 11) return `${num} ${noun.many}`;
  return `${num} ${noun.other}`;
}

/* ---------- Dates ---------- */

export function toDate(value) {
  return value instanceof Date ? value : new Date(value);
}

export function startOfDay(value) {
  const d = new Date(toDate(value).getTime());
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Calendar-day arithmetic (DST-safe because it goes through setDate). */
export function addDays(value, days) {
  const d = new Date(toDate(value).getTime());
  d.setDate(d.getDate() + days);
  return d;
}

/** "4 ديسمبر 2026" */
export function fmtDate(value) {
  const d = toDate(value);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "4 ديسمبر" */
export function fmtDayMonth(value) {
  const d = toDate(value);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "3:05 م" */
export function fmtTime(value) {
  const d = toDate(value);
  const h = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${minutes} ${h < 12 ? 'ص' : 'م'}`;
}

/** "4 ديسمبر 2026، 3:05 م" */
export function fmtDateTime(value) {
  return `${fmtDate(value)}، ${fmtTime(value)}`;
}

/** Compact form for table cells: "4 ديسمبر، 3:05 م" */
export function fmtShortDateTime(value) {
  return `${fmtDayMonth(value)}، ${fmtTime(value)}`;
}

/** "الآن" · "قبل 5 دقائق" · "قبل ساعتين" · "أمس" · "قبل 3 أيام" · full date */
export function fmtRelative(value, now = new Date()) {
  const d = toDate(value);
  const diff = toDate(now).getTime() - d.getTime();
  if (diff < 60_000) return 'الآن';

  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `قبل ${fmtCount(minutes, NOUNS.minute)}`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `قبل ${fmtCount(hours, NOUNS.hour)}`;

  const days = Math.round((startOfDay(now).getTime() - startOfDay(d).getTime()) / DAY);
  if (days <= 1) return 'أمس';
  if (days < 7) return `قبل ${fmtCount(days, NOUNS.day)}`;
  if (days < 30) return `قبل ${fmtCount(Math.floor(days / 7), NOUNS.week)}`;
  return fmtDate(d);
}

/** Date -> "YYYY-MM-DD" in local time (value of <input type="date">). */
export function toInputDate(value) {
  const d = toDate(value);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "YYYY-MM-DD" -> local midnight Date, or null when the string is not a date. */
export function parseInputDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/* ---------- Text ---------- */

/**
 * Fold the spelling variants Arabic users type interchangeably so that search
 * is forgiving: "احمد" finds "أحمد", "نوره" finds "نورة", "١٠٤" finds "104".
 */
export function normalizeArabic(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '') // tashkeel + tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse a number typed by a user: accepts Arabic-Indic digits, the Arabic
 * decimal separator (٫) and thousands separators. Returns NaN when invalid.
 */
export function parseNumber(value) {
  if (typeof value === 'number') return value;
  const text = String(value ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/[٬,\s]/g, '')
    .trim();
  if (text === '' || !/^-?\d*\.?\d+$/.test(text)) return NaN;
  return Number(text);
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
