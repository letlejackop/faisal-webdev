/**
 * Date & time helpers — pure functions, no DOM, no reliance on the device time zone.
 *
 * Conventions used across the app:
 *   - A calendar day is an ISO string  "YYYY-MM-DD".
 *   - A time of day is an integer number of minutes after midnight (630 = 10:30).
 *   - "Clinic time" is a fixed UTC offset (Riyadh, UTC+3, no daylight saving),
 *     so every visitor sees the same slots whatever their own time zone is.
 */

export const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const WEEKDAYS_SHORT = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
export const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

const DAY_MS = 86_400_000;

export const pad2 = (n) => String(n).padStart(2, '0');

/** @param {number} y @param {number} m 1-12 @param {number} d */
export function toDateStr(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** Parses "YYYY-MM-DD"; returns null for malformed or impossible dates (e.g. 2026-02-30). */
export function parseDateStr(str) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str ?? ''));
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

export const isValidDateStr = (str) => parseDateStr(str) !== null;

function toUTC(str) {
  const parts = parseDateStr(str);
  if (!parts) throw new RangeError(`Invalid date string: ${str}`);
  return Date.UTC(parts.y, parts.m - 1, parts.d);
}

function fromUTC(ms) {
  const t = new Date(ms);
  return toDateStr(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function addDays(str, days) {
  return fromUTC(toUTC(str) + days * DAY_MS);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function diffDays(from, to) {
  return Math.round((toUTC(to) - toUTC(from)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(str) {
  return new Date(toUTC(str)).getUTCDay();
}

/** The Sunday that starts the week containing `str`. */
export function startOfWeek(str) {
  return addDays(str, -weekdayOf(str));
}

/** The seven dates (Sunday → Saturday) of the week containing `str`. */
export function weekDates(str) {
  const start = startOfWeek(str);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Linear month counter — handy for comparing / clamping months. */
export const monthIndex = (y, m) => y * 12 + (m - 1);

export function shiftMonth(y, m, delta) {
  const index = monthIndex(y, m) + delta;
  return { y: Math.floor(index / 12), m: (((index % 12) + 12) % 12) + 1 };
}

/** Same day-of-month `delta` months away, clamped to the target month's length. */
export function addMonthsClamped(str, delta) {
  const parts = parseDateStr(str);
  if (!parts) throw new RangeError(`Invalid date string: ${str}`);
  const target = shiftMonth(parts.y, parts.m, delta);
  return toDateStr(target.y, target.m, Math.min(parts.d, daysInMonth(target.y, target.m)));
}

/**
 * Month laid out as weeks starting on Sunday.
 * @returns {(string|null)[][]} rows of 7 cells; null marks a cell outside the month.
 */
export function monthMatrix(y, m) {
  const cells = [];
  const lead = weekdayOf(toDateStr(y, m, 1));
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1, total = daysInMonth(y, m); d <= total; d++) cells.push(toDateStr(y, m, d));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Current date and minutes-of-day on the clinic's wall clock. */
export function clinicNow(instant = new Date(), utcOffsetMinutes = 180) {
  const shifted = new Date(instant.getTime() + utcOffsetMinutes * 60_000);
  return {
    date: toDateStr(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate()),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** Converts a clinic-local date + minutes into an absolute instant. */
export function clinicToInstant(dateStr, minutes, utcOffsetMinutes = 180) {
  return new Date(toUTC(dateStr) + (minutes - utcOffsetMinutes) * 60_000);
}

export function minutesToHHMM(minutes) {
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/** "09:30" → 570; returns null when the text is not a valid 24-hour time. */
export function hhmmToMinutes(text) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** 12-hour Arabic clock with Western digits: 630 → "10:30 ص", 990 → "4:30 م". */
export function formatTime12(minutes) {
  const total = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(total / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad2(total % 60)} ${h24 < 12 ? 'ص' : 'م'}`;
}

export function formatTimeRange(start, end) {
  return `${formatTime12(start)} – ${formatTime12(end)}`;
}

/** "الأحد 6 ديسمبر 2026" */
export function formatDateLong(str) {
  const { y, m, d } = parseDateStr(str);
  return `${WEEKDAYS[weekdayOf(str)]} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** "الأحد 6 ديسمبر" */
export function formatDateMedium(str) {
  const { m, d } = parseDateStr(str);
  return `${WEEKDAYS[weekdayOf(str)]} ${d} ${MONTHS[m - 1]}`;
}

/** "6 ديسمبر" */
export function formatDateShort(str) {
  const { m, d } = parseDateStr(str);
  return `${d} ${MONTHS[m - 1]}`;
}

export function formatMonthYear(y, m) {
  return `${MONTHS[m - 1]} ${y}`;
}

/** "اليوم" / "غدًا" for the nearest days, otherwise the medium date. */
export function formatDateRelative(str, today) {
  const delta = diffDays(today, str);
  if (delta === 0) return 'اليوم';
  if (delta === 1) return 'غدًا';
  return formatDateMedium(str);
}

/** Human duration in Arabic: 30 → "30 دقيقة", 60 → "ساعة", 90 → "ساعة ونصف". */
export function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} دقيقة`;
  let hoursText;
  if (hours === 1) hoursText = 'ساعة';
  else if (hours === 2) hoursText = 'ساعتان';
  else if (hours <= 10) hoursText = `${hours} ساعات`;
  else hoursText = `${hours} ساعة`;
  if (rest === 0) return hoursText;
  if (rest === 30) return `${hoursText} ونصف`;
  if (rest === 15) return `${hoursText} وربع`;
  return `${hoursText} و${rest} دقيقة`;
}

/** Part of the day a slot belongs to — used to group time chips. */
export function periodOf(minutes) {
  if (minutes < 12 * 60) return 'morning';
  if (minutes < 17 * 60) return 'afternoon';
  return 'evening';
}

export const PERIOD_LABELS = Object.freeze({
  morning: 'الصباح',
  afternoon: 'بعد الظهر',
  evening: 'المساء',
});
