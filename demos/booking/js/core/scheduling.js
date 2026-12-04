/**
 * Scheduling rules — pure functions only.
 *
 * Every function receives the data it needs (doctor, bookings, blocks, "now")
 * as arguments, so the same rules run in the browser and in the Node tests.
 *
 * Shapes:
 *   booking { id, doctorId, date, start, duration, status, ... }
 *   block   { id, doctorId, date, start, end, reason }
 *   now     { date: "YYYY-MM-DD", minutes: number }   (clinic wall clock)
 */

import { addDays, diffDays, parseDateStr, weekdayOf } from './time.js';

export const STATUSES = Object.freeze(['confirmed', 'attended', 'no_show', 'cancelled']);

/** A cancelled booking no longer holds its time; every other status does. */
export const occupiesSlot = (booking) => booking.status !== 'cancelled';

/** Half-open interval overlap: [aStart, aEnd) vs [bStart, bEnd). */
export const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

/** The doctor's shifts on a date; empty on the clinic's closed days and on days off. */
export function getShifts(doctor, date, clinic) {
  const weekday = weekdayOf(date);
  if (clinic.closedWeekdays.includes(weekday)) return [];
  return (doctor.hours[weekday] ?? []).map(([from, to]) => [from, to]);
}

export function workingMinutes(doctor, date, clinic) {
  return getShifts(doctor, date, clinic).reduce((sum, [from, to]) => sum + (to - from), 0);
}

/** Parts of the clinic day in which the doctor is not on shift (for shading the grid). */
export function offRanges(doctor, date, clinic) {
  const ranges = [];
  let cursor = clinic.dayStart;
  for (const [from, to] of getShifts(doctor, date, clinic)) {
    if (from > cursor) ranges.push([cursor, from]);
    cursor = Math.max(cursor, to);
  }
  if (cursor < clinic.dayEnd) ranges.push([cursor, clinic.dayEnd]);
  return ranges;
}

/**
 * Whether a calendar day can be booked online.
 * @returns {'open'|'past'|'too_far'|'closed'|'invalid'}
 */
export function dateStatus(date, today, clinic) {
  if (!parseDateStr(date)) return 'invalid';
  const ahead = diffDays(today, date);
  if (ahead < 0) return 'past';
  if (ahead > clinic.maxDaysAhead) return 'too_far';
  if (clinic.closedWeekdays.includes(weekdayOf(date))) return 'closed';
  return 'open';
}

/** Everything that already occupies a doctor's day, sorted by start time. */
export function busyIntervals({ doctorId, date, bookings = [], blocks = [], excludeBookingId = null }) {
  const busy = [];
  for (const booking of bookings) {
    if (booking.doctorId !== doctorId || booking.date !== date) continue;
    if (!occupiesSlot(booking) || booking.id === excludeBookingId) continue;
    busy.push({ start: booking.start, end: booking.start + booking.duration, type: 'booking', id: booking.id });
  }
  for (const block of blocks) {
    if (block.doctorId !== doctorId || block.date !== date) continue;
    busy.push({ start: block.start, end: block.end, type: 'block', id: block.id });
  }
  return busy.sort((a, b) => a.start - b.start);
}

/**
 * Free start times for one doctor on one date.
 *
 * A slot is offered when it sits entirely inside a shift, does not overlap a
 * booking or a blocked range, and — for today — has not started yet.
 * `leadMinutes` shifts the "not started yet" threshold (negative = grace period
 * used by the reception desk for walk-ins).
 */
export function generateSlots({
  doctor,
  date,
  duration,
  bookings = [],
  blocks = [],
  now,
  clinic,
  step = clinic.slotStep,
  excludeBookingId = null,
  leadMinutes = 0,
}) {
  if (!doctor || !(duration > 0) || !(step > 0)) return [];
  if (dateStatus(date, now.date, clinic) !== 'open') return [];

  const busy = busyIntervals({ doctorId: doctor.id, date, bookings, blocks, excludeBookingId });
  const earliest = date === now.date ? now.minutes + leadMinutes : -Infinity;
  const slots = [];

  for (const [from, to] of getShifts(doctor, date, clinic)) {
    for (let start = from; start + duration <= to; start += step) {
      if (start < earliest) continue;
      const end = start + duration;
      if (busy.some((interval) => overlaps(start, end, interval.start, interval.end))) continue;
      slots.push({ start, end, doctorId: doctor.id });
    }
  }
  return slots;
}

/** Union of free start times across several doctors ("any available doctor"). */
export function generateSlotsForDoctors({ doctors, ...options }) {
  const byStart = new Map();
  for (const doctor of doctors) {
    for (const slot of generateSlots({ doctor, ...options })) {
      const entry = byStart.get(slot.start) ?? { start: slot.start, end: slot.end, doctorIds: [] };
      entry.doctorIds.push(doctor.id);
      byStart.set(slot.start, entry);
    }
  }
  return [...byStart.values()].sort((a, b) => a.start - b.start);
}

export function bookedMinutes(doctorId, date, bookings) {
  let total = 0;
  for (const booking of bookings) {
    if (booking.doctorId === doctorId && booking.date === date && occupiesSlot(booking)) total += booking.duration;
  }
  return total;
}

/** Fair assignment for "any doctor": the candidate with the lightest day wins. */
export function pickDoctorForSlot({ doctorIds, date, bookings = [] }) {
  let best = null;
  let bestLoad = Infinity;
  for (const doctorId of doctorIds) {
    const load = bookedMinutes(doctorId, date, bookings);
    if (load < bestLoad) {
      best = doctorId;
      bestLoad = load;
    }
  }
  return best;
}

/**
 * Authoritative availability check for one exact slot. This is what the store
 * runs again at confirmation time, so a stale screen can never double-book.
 *
 * @returns {{ok: true} | {ok: false, reason: 'invalid'|'past'|'too_far'|'closed'|'outside_hours'|'past_time'|'conflict'|'blocked'}}
 */
export function checkSlot({
  doctor,
  date,
  start,
  duration,
  bookings = [],
  blocks = [],
  now,
  clinic,
  excludeBookingId = null,
  leadMinutes = 0,
}) {
  if (!doctor || !Number.isInteger(start) || !(duration > 0)) return { ok: false, reason: 'invalid' };

  const status = dateStatus(date, now.date, clinic);
  if (status !== 'open') return { ok: false, reason: status };

  const end = start + duration;
  const insideShift = getShifts(doctor, date, clinic).some(([from, to]) => start >= from && end <= to);
  if (!insideShift) return { ok: false, reason: 'outside_hours' };

  if (date === now.date && start < now.minutes + leadMinutes) return { ok: false, reason: 'past_time' };

  const clash = busyIntervals({ doctorId: doctor.id, date, bookings, blocks, excludeBookingId })
    .find((interval) => overlaps(start, end, interval.start, interval.end));
  if (clash) return { ok: false, reason: clash.type === 'block' ? 'blocked' : 'conflict' };

  return { ok: true };
}

/**
 * Per-day availability for the calendar.
 * status: 'open' (has free slots) | 'full' | 'off' (doctor not working) | 'closed' | 'past' | 'too_far'
 */
export function availabilityByDate({ doctors, dates, duration, bookings = [], blocks = [], now, clinic, step, excludeBookingId = null }) {
  const result = {};
  for (const date of dates) {
    const status = dateStatus(date, now.date, clinic);
    if (status !== 'open') {
      result[date] = { status, count: 0 };
      continue;
    }
    if (!doctors.some((doctor) => getShifts(doctor, date, clinic).length > 0)) {
      result[date] = { status: 'off', count: 0 };
      continue;
    }
    const count = generateSlotsForDoctors({ doctors, date, duration, bookings, blocks, now, clinic, step, excludeBookingId }).length;
    result[date] = { status: count > 0 ? 'open' : 'full', count };
  }
  return result;
}

/** Every bookable calendar day from today to the booking horizon (inclusive). */
export function bookingWindow(today, clinic) {
  return Array.from({ length: clinic.maxDaysAhead + 1 }, (_, i) => addDays(today, i));
}

/** Earliest free slot for the given doctors, or null if the whole window is full. */
export function findNextAvailable({ doctors, duration, bookings = [], blocks = [], now, clinic, step }) {
  for (const date of bookingWindow(now.date, clinic)) {
    const slots = generateSlotsForDoctors({ doctors, date, duration, bookings, blocks, now, clinic, step });
    if (slots.length === 0) continue;
    const first = slots[0];
    return {
      date,
      start: first.start,
      end: first.end,
      doctorId: pickDoctorForSlot({ doctorIds: first.doctorIds, date, bookings }),
    };
  }
  return null;
}

/**
 * Validates a "blocked time" request from the reception desk.
 * A range that still contains active bookings is refused, so staff must move
 * or cancel those bookings first.
 */
export function checkBlock({ doctor, date, start, end, bookings = [], blocks = [], now, clinic }) {
  if (!doctor || !parseDateStr(date) || !Number.isInteger(start) || !Number.isInteger(end)) {
    return { ok: false, reason: 'invalid' };
  }
  if (end <= start) return { ok: false, reason: 'invalid_range' };
  if (diffDays(now.date, date) < 0) return { ok: false, reason: 'past' };
  if (clinic.closedWeekdays.includes(weekdayOf(date))) return { ok: false, reason: 'closed' };
  if (start < clinic.dayStart || end > clinic.dayEnd) return { ok: false, reason: 'outside_hours' };

  const conflicts = bookings.filter((booking) =>
    booking.doctorId === doctor.id
    && booking.date === date
    && occupiesSlot(booking)
    && overlaps(start, end, booking.start, booking.start + booking.duration));
  if (conflicts.length > 0) return { ok: false, reason: 'has_bookings', conflicts };

  const overlapsBlock = blocks.some((block) =>
    block.doctorId === doctor.id && block.date === date && overlaps(start, end, block.start, block.end));
  if (overlapsBlock) return { ok: false, reason: 'overlaps_block' };

  return { ok: true };
}

/** Patients may cancel or reschedule only confirmed bookings that have not started. */
export function canPatientModify(booking, now) {
  if (!booking || booking.status !== 'confirmed') return false;
  if (booking.date > now.date) return true;
  return booking.date === now.date && booking.start > now.minutes;
}

/** True once the booking's start time has passed on the clinic clock. */
export function hasStarted(booking, now) {
  return booking.date < now.date || (booking.date === now.date && booking.start <= now.minutes);
}

export function compareBookings(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.start !== b.start) return a.start - b.start;
  return String(a.doctorId).localeCompare(String(b.doctorId));
}

export const sortBookings = (bookings) => [...bookings].sort(compareBookings);
