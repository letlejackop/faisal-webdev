/**
 * Reception-desk statistics and list filtering — pure functions.
 */

import { addDays, startOfWeek } from './time.js';
import { normalizeArabic } from './text.js';
import { normalizeDigits, normalizeMobile } from './validation.js';
import { compareBookings, getShifts, occupiesSlot, overlaps } from './scheduling.js';

/** Sunday → Saturday range of the week containing `date`. */
export function weekRange(date) {
  const start = startOfWeek(date);
  return { start, end: addDays(start, 6) };
}

const inRange = (date, start, end) => date >= start && date <= end;

/** Minutes of [start, end) that fall inside any of the given [from, to) ranges. */
function minutesInside(start, end, ranges) {
  let total = 0;
  for (const [from, to] of ranges) {
    if (overlaps(start, end, from, to)) total += Math.min(end, to) - Math.max(start, from);
  }
  return total;
}

/**
 * Share of the doctors' working time that is booked in a date range.
 * Capacity = shift minutes minus blocked minutes; cancelled bookings don't count.
 * @returns {{ratio: number|null, bookedMinutes: number, capacityMinutes: number}}
 */
export function utilisation({ bookings, blocks, doctors, clinic, start, end }) {
  let capacity = 0;
  let booked = 0;
  for (let date = start; date <= end; date = addDays(date, 1)) {
    for (const doctor of doctors) {
      const shifts = getShifts(doctor, date, clinic);
      if (shifts.length === 0) continue;
      capacity += shifts.reduce((sum, [from, to]) => sum + (to - from), 0);
      for (const block of blocks) {
        if (block.doctorId === doctor.id && block.date === date) capacity -= minutesInside(block.start, block.end, shifts);
      }
      for (const booking of bookings) {
        if (booking.doctorId === doctor.id && booking.date === date && occupiesSlot(booking)) {
          booked += minutesInside(booking.start, booking.start + booking.duration, shifts);
        }
      }
    }
  }
  return {
    ratio: capacity > 0 ? Math.min(1, booked / capacity) : null,
    bookedMinutes: booked,
    capacityMinutes: Math.max(0, capacity),
  };
}

/**
 * No-show rate among visits whose outcome is known (attended or no-show)
 * within the last `days` days up to and including today.
 */
export function noShowRate({ bookings, today, days = 30 }) {
  const from = addDays(today, -days);
  let attended = 0;
  let missed = 0;
  for (const booking of bookings) {
    if (!inRange(booking.date, from, today)) continue;
    if (booking.status === 'attended') attended += 1;
    else if (booking.status === 'no_show') missed += 1;
  }
  const total = attended + missed;
  return { ratio: total > 0 ? missed / total : null, missed, attended, total };
}

/** The four headline figures shown on the reception dashboard. */
export function computeStats({ bookings, blocks, doctors, clinic, now }) {
  const week = weekRange(now.date);
  const active = bookings.filter(occupiesSlot);
  const today = active.filter((booking) => booking.date === now.date);
  const remainingToday = today.filter((booking) => booking.status === 'confirmed' && booking.start >= now.minutes);
  return {
    week,
    weekCount: active.filter((booking) => inRange(booking.date, week.start, week.end)).length,
    todayCount: today.length,
    todayRemaining: remainingToday.length,
    utilisation: utilisation({ bookings, blocks, doctors, clinic, start: week.start, end: week.end }),
    noShow: noShowRate({ bookings, today: now.date }),
  };
}

/**
 * Filters the booking list for the reception desk.
 * @param {object} filters
 * @param {string} [filters.query]     free text: patient name, mobile or reference
 * @param {string} [filters.doctorId]  doctor id or 'all'
 * @param {string} [filters.status]    status or 'all'
 * @param {'upcoming'|'today'|'week'|'past'|'all'} [filters.range]
 * @param {string} [filters.date]      exact day; overrides `range` when set
 */
export function filterBookings(bookings, filters, now) {
  const { query = '', doctorId = 'all', status = 'all', range = 'all', date = '' } = filters ?? {};
  const text = normalizeArabic(normalizeDigits(query));
  // A mobile typed with spaces, dashes or a +966 / 00966 prefix still matches the stored 05XXXXXXXX.
  const mobileQuery = normalizeMobile(query);
  const searchMobile = /^\d{3,}$/.test(mobileQuery);
  const week = weekRange(now.date);

  return bookings
    .filter((booking) => {
      if (doctorId !== 'all' && booking.doctorId !== doctorId) return false;
      if (status !== 'all' && booking.status !== status) return false;
      if (date) {
        if (booking.date !== date) return false;
      } else if (range === 'today') {
        if (booking.date !== now.date) return false;
      } else if (range === 'week') {
        if (!inRange(booking.date, week.start, week.end)) return false;
      } else if (range === 'upcoming') {
        if (booking.date < now.date) return false;
      } else if (range === 'past') {
        if (booking.date >= now.date) return false;
      }
      if (text) {
        const haystack = normalizeArabic(`${booking.patient?.name ?? ''} ${booking.patient?.mobile ?? ''} ${booking.ref}`);
        const compactRef = String(booking.ref).replace('-', '').toLowerCase();
        const mobileHit = searchMobile && String(booking.patient?.mobile ?? '').includes(mobileQuery);
        if (!mobileHit && !haystack.includes(text) && !compactRef.includes(text.replace(/[^a-z0-9]/g, '') || '\u0000')) return false;
      }
      return true;
    })
    .sort(compareBookings);
}
