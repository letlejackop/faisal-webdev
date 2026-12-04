/**
 * Unit tests for the pure business logic (no DOM, no dependencies).
 * Run all suites from the booking folder with:  node --test "_tests/*.test.mjs"   (Node 22+)
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addDays, addMonthsClamped, clinicNow, clinicToInstant, diffDays, formatDateLong, formatDateRelative,
  formatDuration, formatTime12, hhmmToMinutes, monthMatrix, parseDateStr, shiftMonth, startOfWeek,
  weekDates, weekdayOf,
} from '../js/core/time.js';
import { arPlural, normalizeArabic, SLOT_FORMS } from '../js/core/text.js';
import { CLINIC, DOCTORS, SERVICES, doctorsForService, getDoctor, getService } from '../js/core/catalog.js';
import {
  availabilityByDate, canPatientModify, checkBlock, checkSlot, dateStatus, findNextAvailable, generateSlots,
  generateSlotsForDoctors, getShifts, offRanges, overlaps, pickDoctorForSlot,
} from '../js/core/scheduling.js';
import {
  normalizeDigits, normalizeMobile, normalizeReference, validateMobile, validateName, validateNotes,
  validatePatientForm, validateReference,
} from '../js/core/validation.js';
import { buildICS, escapeICSText, foldICSLine } from '../js/core/ics.js';
import { computeStats, filterBookings, noShowRate, utilisation, weekRange } from '../js/core/stats.js';
import { DEMO_LOOKUP, generateRef, generateSeed, mulberry32 } from '../js/core/seed.js';
import { SCHEMA_VERSION, STORAGE_KEY, createMemoryBackend, createStorage, resolveBackend } from '../js/core/storage.js';
import { createStore } from '../js/core/store.js';

/* ---------- fixtures ---------- */

const SUNDAY = '2026-12-06';
const FRIDAY = '2026-12-04';
const SATURDAY = '2026-12-05';
const sara = getDoctor('dr-sara');     // Sun–Thu 09:00–13:00, 16:00–20:00
const khalid = getDoctor('dr-khalid'); // Sat–Wed 13:00–21:00
const reem = getDoctor('dr-reem');
const earlier = { date: '2026-12-01', minutes: 8 * 60 };

let nextId = 0;
const booking = (overrides = {}) => ({
  id: `t${++nextId}`,
  ref: `NQ-T${String(nextId).padStart(4, '0')}`,
  serviceId: 'dental-checkup',
  doctorId: 'dr-sara',
  date: SUNDAY,
  start: 9 * 60,
  duration: 30,
  status: 'confirmed',
  patient: { name: 'مريض تجريبي', mobile: '0500000001' },
  ...overrides,
});

/** A store on an isolated in-memory backend with a controllable clock. */
function makeStore({ at = '2026-12-01T05:00:00Z', backend = createMemoryBackend() } = {}) {
  const clock = { instant: new Date(at) };
  const store = createStore({ backend, clock: () => clock.instant });
  return { store, backend, clock };
}

const patient = (n = 1) => ({ name: 'نورة التجربة', mobile: `05000000${String(n).padStart(2, '0')}` });

/** First free start for a doctor/date according to the store's own data. */
function firstFree(store, doctor, date, duration = 30) {
  const snap = store.getSnapshot();
  return generateSlots({ doctor, date, duration, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC })[0];
}

/* ---------- time ---------- */

test('time: date arithmetic is calendar-correct', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(diffDays('2026-12-04', '2027-01-03'), 30);
  assert.equal(weekdayOf(FRIDAY), 5);
  assert.equal(weekdayOf(SUNDAY), 0);
  assert.equal(startOfWeek('2026-12-09'), SUNDAY);
  assert.deepEqual(weekDates(FRIDAY), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
});

test('time: parseDateStr rejects malformed and impossible dates', () => {
  assert.deepEqual(parseDateStr('2026-12-06'), { y: 2026, m: 12, d: 6 });
  assert.equal(parseDateStr('2026-02-30'), null);
  assert.equal(parseDateStr('2026-13-01'), null);
  assert.equal(parseDateStr('6/12/2026'), null);
  assert.equal(parseDateStr(undefined), null);
});

test('time: month matrix starts weeks on Sunday', () => {
  const weeks = monthMatrix(2026, 12); // 1 Dec 2026 is a Tuesday
  assert.equal(weeks[0].indexOf('2026-12-01'), 2);
  assert.equal(weeks[0][0], null);
  assert.ok(weeks.every((week) => week.length === 7));
  assert.equal(weeks.flat().filter(Boolean).length, 31);
  assert.equal(monthMatrix(2026, 2).length, 4); // Feb 2026 starts on Sunday: exactly 4 rows
});

test('time: month shifting and clamping', () => {
  assert.deepEqual(shiftMonth(2026, 12, 1), { y: 2027, m: 1 });
  assert.deepEqual(shiftMonth(2027, 1, -1), { y: 2026, m: 12 });
  assert.equal(addMonthsClamped('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonthsClamped('2026-12-15', -1), '2026-11-15');
});

test('time: 12-hour Arabic clock with Western digits', () => {
  assert.equal(formatTime12(0), '12:00 ص');
  assert.equal(formatTime12(9 * 60 + 5), '9:05 ص');
  assert.equal(formatTime12(12 * 60), '12:00 م');
  assert.equal(formatTime12(16 * 60 + 30), '4:30 م');
  assert.equal(formatTime12(23 * 60 + 59), '11:59 م');
  assert.ok(!/[٠-٩]/.test(formatDateLong(SUNDAY)), 'no Arabic-Indic digits');
  assert.equal(formatDateLong(SUNDAY), 'الأحد 6 ديسمبر 2026');
});

test('time: durations, relative days and HH:MM parsing', () => {
  assert.equal(formatDuration(30), '30 دقيقة');
  assert.equal(formatDuration(60), 'ساعة');
  assert.equal(formatDuration(90), 'ساعة ونصف');
  assert.equal(formatDuration(120), 'ساعتان');
  assert.equal(formatDateRelative(SUNDAY, SUNDAY), 'اليوم');
  assert.equal(formatDateRelative('2026-12-07', SUNDAY), 'غدًا');
  assert.equal(hhmmToMinutes('09:30'), 570);
  assert.equal(hhmmToMinutes('24:00'), null);
  assert.equal(hhmmToMinutes('abc'), null);
});

test('time: clinic clock is fixed to UTC+3 whatever the device zone is', () => {
  assert.deepEqual(clinicNow(new Date('2026-12-05T21:30:00Z')), { date: '2026-12-06', minutes: 30 });
  assert.deepEqual(clinicNow(new Date('2026-12-06T06:00:00Z')), { date: '2026-12-06', minutes: 9 * 60 });
  assert.equal(clinicToInstant('2026-12-06', 9 * 60).toISOString(), '2026-12-06T06:00:00.000Z');
});

/* ---------- text ---------- */

test('text: Arabic plural agreement and search normalisation', () => {
  assert.equal(arPlural(1, SLOT_FORMS), 'وقت واحد');
  assert.equal(arPlural(2, SLOT_FORMS), 'وقتان');
  assert.equal(arPlural(7, SLOT_FORMS), '7 أوقات');
  assert.equal(arPlural(14, SLOT_FORMS), '14 وقتًا');
  assert.equal(normalizeArabic('سارة'), normalizeArabic('ساره'));
  assert.equal(normalizeArabic('أحمد'), normalizeArabic('احمد'));
  assert.equal(normalizeArabic('نَقاء'), 'نقاء');
});

/* ---------- catalogue ---------- */

test('catalogue: 6 services, each with at least one doctor inside clinic hours', () => {
  assert.equal(SERVICES.length, 6);
  for (const service of SERVICES) {
    assert.ok(doctorsForService(service.id).length >= 1, service.id);
    assert.ok(service.duration > 0 && service.price > 0);
  }
  for (const doctor of DOCTORS) {
    assert.equal(doctor.hours[5], undefined, `${doctor.id} must not work on Friday`);
    for (const shifts of Object.values(doctor.hours)) {
      for (const [from, to] of shifts) {
        assert.ok(from >= CLINIC.dayStart && to <= CLINIC.dayEnd && from < to);
      }
    }
    assert.ok(doctor.serviceIds.every((id) => getService(id)));
  }
});

/* ---------- working hours ---------- */

test('hours: Friday is closed and days off have no shifts', () => {
  assert.deepEqual(getShifts(sara, FRIDAY, CLINIC), []);
  assert.deepEqual(getShifts(sara, SATURDAY, CLINIC), []); // Sara is off on Saturday
  assert.deepEqual(getShifts(sara, SUNDAY, CLINIC), [[540, 780], [960, 1200]]);
  assert.deepEqual(offRanges(sara, SUNDAY, CLINIC), [[780, 960], [1200, 1260]]);
  assert.deepEqual(offRanges(sara, FRIDAY, CLINIC), [[540, 1260]]);
});

test('hours: date status covers past, closed and the 30-day horizon', () => {
  const today = '2026-12-06';
  assert.equal(dateStatus('2026-12-05', today, CLINIC), 'past');
  assert.equal(dateStatus(today, today, CLINIC), 'open');
  assert.equal(dateStatus('2026-12-11', today, CLINIC), 'closed');
  assert.equal(dateStatus(addDays(today, 30), today, CLINIC), 'open');
  assert.equal(dateStatus(addDays(today, 31), today, CLINIC), 'too_far');
  assert.equal(dateStatus('nope', today, CLINIC), 'invalid');
});

/* ---------- slot generation ---------- */

test('slots: generated from shifts on the step grid and fitting the duration', () => {
  const slots = generateSlots({ doctor: sara, date: SUNDAY, duration: 30, now: earlier, clinic: CLINIC });
  assert.equal(slots.length, 16); // 8 in each 4-hour shift
  assert.equal(slots[0].start, 540);
  assert.equal(slots.at(-1).start, 1170);
  assert.ok(slots.every((slot) => slot.end - slot.start === 30));

  const hour = generateSlots({ doctor: sara, date: SUNDAY, duration: 60, now: earlier, clinic: CLINIC });
  assert.equal(hour.at(-1).start, 1140, 'a 60-minute visit cannot start at 19:30');
  assert.ok(hour.every((slot) => slot.start !== 750), 'nor at 12:30 before the 13:00 break');
  assert.equal(hour.length, 14);
});

test('slots: booked time is excluded, including partial overlaps', () => {
  const bookings = [booking({ start: 600, duration: 45 })]; // 10:00–10:45
  const starts = generateSlots({ doctor: sara, date: SUNDAY, duration: 30, bookings, now: earlier, clinic: CLINIC }).map((s) => s.start);
  assert.ok(starts.includes(570));
  assert.ok(!starts.includes(600));
  assert.ok(!starts.includes(630), '10:30 overlaps the 10:00–10:45 visit');
  assert.ok(starts.includes(660));

  const longStarts = generateSlots({ doctor: sara, date: SUNDAY, duration: 60, bookings, now: earlier, clinic: CLINIC }).map((s) => s.start);
  assert.ok(!longStarts.includes(570), 'a 60-minute visit at 09:30 would run into 10:00');
  assert.ok(longStarts.includes(540));
});

test('slots: cancelled bookings and other doctors do not block; blocks do', () => {
  const base = { doctor: sara, date: SUNDAY, duration: 30, now: earlier, clinic: CLINIC };
  const cancelled = [booking({ start: 600, status: 'cancelled' })];
  assert.ok(generateSlots({ ...base, bookings: cancelled }).some((s) => s.start === 600));
  const otherDoctor = [booking({ start: 600, doctorId: 'dr-khalid' })];
  assert.ok(generateSlots({ ...base, bookings: otherDoctor }).some((s) => s.start === 600));
  const otherDay = [booking({ start: 600, date: '2026-12-07' })];
  assert.ok(generateSlots({ ...base, bookings: otherDay }).some((s) => s.start === 600));
  for (const status of ['confirmed', 'attended', 'no_show']) {
    assert.ok(!generateSlots({ ...base, bookings: [booking({ start: 600, status })] }).some((s) => s.start === 600), status);
  }
  const blocks = [{ id: 'k1', doctorId: 'dr-sara', date: SUNDAY, start: 540, end: 660, reason: '' }];
  const starts = generateSlots({ ...base, blocks }).map((s) => s.start);
  assert.equal(starts[0], 660);
});

test('slots: today hides past times; past, closed and far dates give nothing', () => {
  const now = { date: SUNDAY, minutes: 10 * 60 + 10 };
  const starts = generateSlots({ doctor: sara, date: SUNDAY, duration: 30, now, clinic: CLINIC }).map((s) => s.start);
  assert.equal(starts[0], 630, 'next half-hour after 10:10');
  assert.equal(generateSlots({ doctor: sara, date: '2026-12-03', duration: 30, now, clinic: CLINIC }).length, 0);
  assert.equal(generateSlots({ doctor: sara, date: '2026-12-11', duration: 30, now, clinic: CLINIC }).length, 0);
  assert.equal(generateSlots({ doctor: sara, date: addDays(SUNDAY, 31), duration: 30, now, clinic: CLINIC }).length, 0);
  assert.equal(generateSlots({ doctor: sara, date: addDays(SUNDAY, 1), duration: 30, now, clinic: CLINIC }).length, 16);
  const lateNow = { date: SUNDAY, minutes: 20 * 60 + 30 };
  assert.equal(generateSlots({ doctor: sara, date: SUNDAY, duration: 30, now: lateNow, clinic: CLINIC }).length, 0);
});

test('slots: "any doctor" merges availability and assigns the lighter day', () => {
  const doctors = doctorsForService('dental-checkup'); // Sara + Khalid
  const merged = generateSlotsForDoctors({ doctors, date: SUNDAY, duration: 30, now: earlier, clinic: CLINIC });
  const at = (start) => merged.find((slot) => slot.start === start);
  assert.deepEqual(at(540).doctorIds, ['dr-sara']);
  assert.deepEqual(at(840).doctorIds, ['dr-khalid']); // 14:00 — Sara is on break
  assert.deepEqual(at(960).doctorIds.sort(), ['dr-khalid', 'dr-sara']);
  assert.ok(merged.every((slot, i) => i === 0 || slot.start > merged[i - 1].start), 'sorted and unique');

  const bookings = [booking({ start: 600, duration: 60 })];
  assert.equal(pickDoctorForSlot({ doctorIds: ['dr-sara', 'dr-khalid'], date: SUNDAY, bookings }), 'dr-khalid');
  assert.equal(pickDoctorForSlot({ doctorIds: ['dr-sara', 'dr-khalid'], date: SUNDAY, bookings: [] }), 'dr-sara');
});

test('slots: rescheduling ignores the booking being moved', () => {
  const own = booking({ start: 600 });
  const base = { doctor: sara, date: SUNDAY, duration: 30, bookings: [own], now: earlier, clinic: CLINIC };
  assert.ok(!generateSlots(base).some((s) => s.start === 600));
  assert.ok(generateSlots({ ...base, excludeBookingId: own.id }).some((s) => s.start === 600));
});

/* ---------- conflict detection ---------- */

test('conflicts: interval overlap is half-open', () => {
  assert.equal(overlaps(540, 570, 570, 600), false, 'back-to-back visits do not overlap');
  assert.equal(overlaps(540, 571, 570, 600), true);
  assert.equal(overlaps(540, 600, 550, 560), true);
  assert.equal(overlaps(600, 630, 540, 600), false);
});

test('conflicts: checkSlot explains why a slot is unavailable', () => {
  const now = { date: SUNDAY, minutes: 11 * 60 };
  const base = { doctor: sara, date: SUNDAY, start: 16 * 60, duration: 30, now, clinic: CLINIC };
  assert.deepEqual(checkSlot(base), { ok: true });
  assert.equal(checkSlot({ ...base, start: 10 * 60 }).reason, 'past_time');
  assert.equal(checkSlot({ ...base, start: 13 * 60 }).reason, 'outside_hours');
  assert.equal(checkSlot({ ...base, start: 19 * 60 + 45 }).reason, 'outside_hours');
  assert.equal(checkSlot({ ...base, date: '2026-12-11' }).reason, 'closed');
  assert.equal(checkSlot({ ...base, date: '2026-12-05' }).reason, 'past');
  assert.equal(checkSlot({ ...base, date: addDays(SUNDAY, 31) }).reason, 'too_far');
  assert.equal(checkSlot({ ...base, start: 16.5 }).reason, 'invalid');
  assert.equal(checkSlot({ ...base, doctor: null }).reason, 'invalid');
  const taken = [booking({ start: 16 * 60 + 15, duration: 30 })];
  assert.equal(checkSlot({ ...base, bookings: taken }).reason, 'conflict');
  assert.deepEqual(checkSlot({ ...base, bookings: taken, excludeBookingId: taken[0].id }), { ok: true });
  const blocks = [{ id: 'k', doctorId: 'dr-sara', date: SUNDAY, start: 960, end: 1020 }];
  assert.equal(checkSlot({ ...base, blocks }).reason, 'blocked');
  assert.equal(checkSlot({ ...base, start: 10 * 60 + 45, leadMinutes: -20 }).reason, undefined, 'walk-in grace period');
});

test('conflicts: blocking a range is refused while it still holds bookings', () => {
  const now = { date: SUNDAY, minutes: 8 * 60 };
  const base = { doctor: sara, date: SUNDAY, start: 600, end: 660, now, clinic: CLINIC };
  assert.deepEqual(checkBlock(base), { ok: true });
  assert.equal(checkBlock({ ...base, end: 600 }).reason, 'invalid_range');
  assert.equal(checkBlock({ ...base, start: 480 }).reason, 'outside_hours');
  assert.equal(checkBlock({ ...base, date: '2026-12-11' }).reason, 'closed');
  assert.equal(checkBlock({ ...base, date: '2026-12-01' }).reason, 'past');
  const result = checkBlock({ ...base, bookings: [booking({ start: 630 }), booking({ start: 630, status: 'cancelled' })] });
  assert.equal(result.reason, 'has_bookings');
  assert.equal(result.conflicts.length, 1);
  const blocks = [{ id: 'k', doctorId: 'dr-sara', date: SUNDAY, start: 630, end: 700 }];
  assert.equal(checkBlock({ ...base, blocks }).reason, 'overlaps_block');
});

test('availability: calendar statuses and next free slot', () => {
  const now = { date: FRIDAY, minutes: 10 * 60 };
  const dates = [FRIDAY, SATURDAY, SUNDAY, '2026-12-03', addDays(FRIDAY, 31)];
  const map = availabilityByDate({ doctors: [sara], dates, duration: 30, now, clinic: CLINIC });
  assert.equal(map[FRIDAY].status, 'closed');
  assert.equal(map[SATURDAY].status, 'off');
  assert.deepEqual(map[SUNDAY], { status: 'open', count: 16 });
  assert.equal(map['2026-12-03'].status, 'past');
  assert.equal(map[addDays(FRIDAY, 31)].status, 'too_far');

  const fullDay = [{ id: 'k', doctorId: 'dr-sara', date: SUNDAY, start: 540, end: 1200 }];
  assert.equal(availabilityByDate({ doctors: [sara], dates: [SUNDAY], duration: 30, blocks: fullDay, now, clinic: CLINIC })[SUNDAY].status, 'full');

  const next = findNextAvailable({ doctors: [sara, khalid], duration: 30, now, clinic: CLINIC });
  assert.deepEqual(next, { date: SATURDAY, start: 780, end: 810, doctorId: 'dr-khalid' });
});

test('availability: patients can only modify confirmed, future bookings', () => {
  const now = { date: SUNDAY, minutes: 10 * 60 };
  assert.equal(canPatientModify(booking({ start: 11 * 60 }), now), true);
  assert.equal(canPatientModify(booking({ start: 10 * 60 }), now), false);
  assert.equal(canPatientModify(booking({ date: '2026-12-05' }), now), false);
  assert.equal(canPatientModify(booking({ date: '2026-12-07', status: 'cancelled' }), now), false);
  assert.equal(canPatientModify(null, now), false);
});

/* ---------- validation ---------- */

test('validation: Saudi mobile numbers', () => {
  assert.equal(validateMobile('0500000012').ok, true);
  assert.equal(validateMobile('050 000 0012').value, '0500000012');
  assert.equal(validateMobile('٠٥٠٠٠٠٠٠١٢').value, '0500000012');
  assert.equal(validateMobile('+966500000012').value, '0500000012');
  assert.equal(validateMobile('00966 50 000 0012').value, '0500000012');
  assert.equal(validateMobile('500000012').value, '0500000012');
  for (const bad of ['', '050000001', '05000000123', '0400000012', '1500000012', 'abcdefghij', '05x0000012']) {
    assert.equal(validateMobile(bad).ok, false, bad);
  }
  assert.equal(validateMobile('', { required: false }).ok, true);
  assert.equal(validateMobile('123', { required: false }).ok, false);
  assert.equal(normalizeDigits('۱۲۳٤٥'), '12345');
  assert.equal(normalizeMobile(' 05-0000-0012 '), '0500000012');
});

test('validation: names, notes, references and the whole form', () => {
  assert.equal(validateName('  منى   الزهراني ').value, 'منى الزهراني');
  assert.equal(validateName('Sara Al-Otaibi').ok, true);
  assert.equal(validateName('عبدالله').ok, true);
  for (const bad of ['', '  ', 'من', 'منى 123', 'منى٣', 'منى@الزهراني', 'x'.repeat(61)]) {
    assert.equal(validateName(bad).ok, false, bad);
  }
  assert.equal(validateNotes('ملاحظة').ok, true);
  assert.equal(validateNotes('ن'.repeat(301)).ok, false);
  assert.equal(validateNotes(undefined).value, '');

  assert.equal(normalizeReference(' nq-ab123 '), 'NQ-AB123');
  assert.equal(normalizeReference('NQAB123'), 'NQ-AB123');
  assert.equal(normalizeReference('ab123'), 'NQ-AB123');
  assert.equal(validateReference('NQ-DEMO1').ok, true);
  assert.equal(validateReference('').ok, false);
  assert.equal(validateReference('NQ-12').ok, false);
  assert.match(validateReference('').error, /أدخل رقم المرجع/);
  assert.match(validateReference('###').error, /NQ-AB123/, 'symbols only → the format message, not "enter a reference"');

  const good = validatePatientForm({ name: 'منى الزهراني', mobile: '0500000012', notes: '', reminder: 'whatsapp' });
  assert.equal(good.ok, true);
  assert.deepEqual(good.values, { name: 'منى الزهراني', mobile: '0500000012', notes: '', reminder: 'whatsapp' });
  const bad = validatePatientForm({ name: '', mobile: '123', notes: 'x'.repeat(400), reminder: 'pigeon' });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['mobile', 'name', 'notes', 'reminder']);
  assert.equal(validatePatientForm({ name: 'منى الزهراني', mobile: '' }, { mobileRequired: false }).ok, true);
});

/* ---------- iCalendar ---------- */

test('ics: a valid, folded, CRLF-terminated calendar file', () => {
  const item = booking({ ref: 'NQ-AB123', date: SUNDAY, start: 630, duration: 45, reminder: 'sms', revision: 2 });
  const ics = buildICS({
    booking: item,
    service: getService('dental-cleaning'),
    doctor: sara,
    clinic: CLINIC,
    now: new Date('2026-12-04T10:15:00Z'),
  });
  const lines = ics.split('\r\n');
  assert.equal(lines.at(-1), '', 'file ends with CRLF');
  assert.ok(!/[^\r]\n/.test(ics), 'no bare LF');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-2), 'END:VCALENDAR');
  for (const required of [
    'VERSION:2.0', 'CALSCALE:GREGORIAN', 'BEGIN:VTIMEZONE', 'TZID:Asia/Riyadh', 'TZOFFSETTO:+0300',
    'BEGIN:VEVENT', 'UID:NQ-AB123@naqaa-demo.example', 'DTSTAMP:20261204T101500Z', 'SEQUENCE:2',
    'DTSTART;TZID=Asia/Riyadh:20261206T103000', 'DTEND;TZID=Asia/Riyadh:20261206T111500',
    'STATUS:CONFIRMED', 'BEGIN:VALARM', 'TRIGGER:-PT2H', 'END:VEVENT',
  ]) {
    assert.ok(lines.includes(required), `missing line: ${required}`);
  }
  assert.ok(lines.some((line) => line.startsWith('PRODID:')));
  const bytes = (text) => Buffer.byteLength(text, 'utf8');
  assert.ok(lines.every((line) => bytes(line) <= 75), 'every physical line is at most 75 octets');
  for (const pair of [['BEGIN:VCALENDAR', 'END:VCALENDAR'], ['BEGIN:VEVENT', 'END:VEVENT'], ['BEGIN:VALARM', 'END:VALARM']]) {
    assert.equal(lines.filter((l) => l === pair[0]).length, 1);
    assert.equal(lines.filter((l) => l === pair[1]).length, 1);
  }
  // Unfolding restores the original content, with Arabic text intact.
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('SUMMARY:تنظيف وتلميع الأسنان — عيادات نَقاء'));
  assert.ok(unfolded.includes('رقم المرجع: NQ-AB123'));
  assert.ok(unfolded.includes('\\n'), 'line breaks in the description are escaped');

  const silent = buildICS({ booking: { ...item, reminder: 'none' }, service: getService('dental-cleaning'), doctor: sara, clinic: CLINIC });
  assert.ok(!silent.includes('VALARM'));
});

test('ics: escaping and octet-aware folding', () => {
  assert.equal(escapeICSText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  const folded = foldICSLine(`DESCRIPTION:${'ع'.repeat(100)}`);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 1);
  assert.ok(parts.every((part) => Buffer.byteLength(part, 'utf8') <= 75));
  assert.ok(parts.slice(1).every((part) => part.startsWith(' ')));
  assert.equal(parts.map((part, i) => (i ? part.slice(1) : part)).join(''), `DESCRIPTION:${'ع'.repeat(100)}`);
  assert.equal(foldICSLine('SHORT:line'), 'SHORT:line');
});

/* ---------- seed data ---------- */

test('seed: ~35 upcoming bookings over 10 days, inside hours, never overlapping', () => {
  for (const [date, minutes] of [[FRIDAY, 600], [SUNDAY, 15 * 60], ['2026-12-09', 9 * 60], ['2027-01-30', 20 * 60]]) {
    const now = { date, minutes };
    const { bookings, blocks } = generateSeed({ now, clinic: CLINIC, doctors: DOCTORS, services: SERVICES });
    const upcoming = bookings.filter((b) => b.date >= date);
    assert.ok(upcoming.length >= 32 && upcoming.length <= 38, `${date}: ${upcoming.length} upcoming`);
    assert.ok(bookings.length - upcoming.length >= 6, 'some past visits for the statistics');
    assert.ok(upcoming.every((b) => diffDays(date, b.date) <= 9), 'within the coming 10 days');
    assert.ok(new Set(upcoming.map((b) => b.date)).size >= 6, 'spread over many days');
    assert.equal(new Set(bookings.map((b) => b.ref)).size, bookings.length, 'unique references');
    assert.equal(new Set(bookings.map((b) => b.id)).size, bookings.length, 'unique ids');

    for (const b of bookings) {
      const doctor = getDoctor(b.doctorId);
      const service = getService(b.serviceId);
      assert.notEqual(weekdayOf(b.date), 5, 'never on Friday');
      assert.ok(doctor.serviceIds.includes(service.id), 'doctor offers the service');
      assert.equal(b.duration, service.duration);
      assert.ok(getShifts(doctor, b.date, CLINIC).some(([from, to]) => b.start >= from && b.start + b.duration <= to), 'inside a shift');
      assert.match(b.patient.mobile, b.ref === DEMO_LOOKUP.ref ? /^0500000000$/ : /^05X{6}\d{2}$/, 'placeholder mobile numbers only');
      assert.match(b.ref, /^NQ-[A-Z0-9]{5}$/);
    }
    const active = bookings.filter((b) => b.status !== 'cancelled');
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const c = active[j];
        if (a.doctorId !== c.doctorId || a.date !== c.date) continue;
        assert.ok(!overlaps(a.start, a.start + a.duration, c.start, c.start + c.duration), `overlap ${a.ref}/${c.ref}`);
      }
      for (const block of blocks) {
        const a = active[i];
        if (a.doctorId !== block.doctorId || a.date !== block.date) continue;
        assert.ok(!overlaps(a.start, a.start + a.duration, block.start, block.end), 'booking inside a block');
      }
    }
    assert.ok(blocks.length >= 1);
    // Nothing in the future is already marked as attended, and vice versa.
    assert.ok(bookings.filter((b) => b.date > date).every((b) => ['confirmed', 'cancelled'].includes(b.status)));
    assert.ok(bookings.filter((b) => b.date < date).every((b) => b.status !== 'confirmed'));

    const demo = bookings.find((b) => b.ref === DEMO_LOOKUP.ref);
    assert.ok(demo && demo.patient.mobile === DEMO_LOOKUP.mobile && demo.status === 'confirmed' && demo.date > date);
  }
});

test('seed: deterministic per day, different across days', () => {
  const args = { clinic: CLINIC, doctors: DOCTORS, services: SERVICES };
  const a = generateSeed({ now: { date: SUNDAY, minutes: 600 }, ...args });
  const b = generateSeed({ now: { date: SUNDAY, minutes: 600 }, ...args });
  const c = generateSeed({ now: { date: '2026-12-07', minutes: 600 }, ...args });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.bookings.map((x) => x.ref), c.bookings.map((x) => x.ref));
  const random = mulberry32(42);
  const values = [random(), random(), random()];
  assert.ok(values.every((v) => v >= 0 && v < 1));
  assert.match(generateRef(new Set(), mulberry32(1)), /^NQ-[A-HJ-NP-Z2-9]{5}$/);
});

/* ---------- storage ---------- */

test('storage: round-trips, and reports corrupt or foreign data as invalid', () => {
  const backend = createMemoryBackend();
  const storage = createStorage(backend);
  assert.equal(storage.read().status, 'empty');
  const state = { version: SCHEMA_VERSION, seedDate: SUNDAY, bookings: [booking()], blocks: [] };
  assert.equal(storage.write(state), true);
  assert.deepEqual(storage.read(), { status: 'ok', data: state });

  backend.setItem(STORAGE_KEY, '{not json');
  assert.equal(storage.read().status, 'invalid');
  backend.setItem(STORAGE_KEY, JSON.stringify({ ...state, version: 99 }));
  assert.equal(storage.read().status, 'invalid');
  backend.setItem(STORAGE_KEY, JSON.stringify({ ...state, bookings: [{ id: 'x' }] }));
  assert.equal(storage.read().status, 'invalid');
  backend.setItem(STORAGE_KEY, JSON.stringify([1, 2, 3]));
  assert.equal(storage.read().status, 'invalid');
  assert.equal(storage.clear(), true);
  assert.equal(storage.read().status, 'empty');
});

test('storage: a throwing backend never crashes the app', () => {
  const broken = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { throw new Error('SecurityError'); },
  };
  const storage = createStorage(broken);
  assert.equal(storage.read().status, 'error');
  assert.equal(storage.write({}), false);
  assert.equal(storage.clear(), false);
  const resolved = resolveBackend(broken);
  assert.equal(resolved.persistent, false);
  resolved.backend.setItem('k', 'v');
  assert.equal(resolved.backend.getItem('k'), 'v');

  // The store keeps working in memory on top of a broken backend.
  const store = createStore({ backend: broken, clock: () => new Date('2026-12-01T05:00:00Z') });
  const snap = store.getSnapshot();
  assert.ok(snap.bookings.length > 30);
  const slot = firstFree(store, sara, '2026-12-08');
  const created = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date: '2026-12-08', start: slot.start, patient: patient(1) });
  assert.equal(created.ok, true);
  assert.equal(store.persistent, false);
  assert.ok(store.getSnapshot().bookings.some((b) => b.id === created.booking.id), 'still visible from memory');
});

/* ---------- store: the booking rules end to end ---------- */

test('store: first run seeds demo data and persists it', () => {
  const { store, backend } = makeStore();
  const snap = store.getSnapshot();
  assert.deepEqual(snap.now, { date: '2026-12-01', minutes: 8 * 60 });
  assert.ok(snap.bookings.filter((b) => b.date >= snap.now.date).length >= 32);
  const saved = JSON.parse(backend.getItem(STORAGE_KEY));
  assert.equal(saved.version, SCHEMA_VERSION);
  assert.equal(saved.seedDate, '2026-12-01');
  assert.equal(saved.bookings.length, snap.bookings.length);
  assert.ok(store.findBooking(DEMO_LOOKUP.mobile, DEMO_LOOKUP.ref));
  assert.ok(store.findBooking('+966 50 000 0000', 'nq demo1'), 'lookup tolerates formatting');
  assert.equal(store.findBooking(DEMO_LOOKUP.mobile, 'NQ-XXXXX'), null);
  assert.equal(store.findBooking('0500000999', DEMO_LOOKUP.ref), null, 'mobile must match too');
});

test('store: corrupt or outdated storage falls back to a fresh seed', () => {
  for (const raw of ['{broken', JSON.stringify({ version: 0, bookings: [] }), JSON.stringify({ version: SCHEMA_VERSION, seedDate: 'x', bookings: 'nope', blocks: [] })]) {
    const backend = createMemoryBackend({ [STORAGE_KEY]: raw });
    const { store } = makeStore({ backend });
    assert.ok(store.getSnapshot().bookings.length > 30);
    assert.equal(JSON.parse(backend.getItem(STORAGE_KEY)).version, SCHEMA_VERSION);
  }
});

test('store: double-booking is impossible', () => {
  const { store } = makeStore();
  const date = '2026-12-08';
  const slot = firstFree(store, sara, date);
  const request = { serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: slot.start, notes: '', reminder: 'sms' };

  const first = store.createBooking({ ...request, patient: patient(1) });
  assert.equal(first.ok, true);
  assert.match(first.booking.ref, /^NQ-[A-Z0-9]{5}$/);
  assert.equal(first.booking.status, 'confirmed');
  assert.equal(first.booking.duration, 30);

  const second = store.createBooking({ ...request, patient: patient(2) });
  assert.deepEqual(second, { ok: false, reason: 'conflict' });

  // An overlapping longer service on the same doctor is refused as well.
  const before = store.createBooking({ serviceId: 'teeth-whitening', doctorId: 'dr-sara', date, start: slot.start - 30, patient: patient(3) });
  if (slot.start - 30 >= 540) assert.equal(before.ok, false);

  const active = store.getSnapshot().bookings.filter((b) => b.doctorId === 'dr-sara' && b.date === date && b.status !== 'cancelled');
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      assert.ok(!overlaps(active[i].start, active[i].start + active[i].duration, active[j].start, active[j].start + active[j].duration));
    }
  }
});

test('store: two tabs sharing storage cannot take the same slot', () => {
  const backend = createMemoryBackend();
  const tabA = makeStore({ backend }).store;
  const tabB = makeStore({ backend }).store;
  const date = '2026-12-08';
  // Both tabs render the same free slot…
  const slotA = firstFree(tabA, sara, date);
  const slotB = firstFree(tabB, sara, date);
  assert.equal(slotA.start, slotB.start);
  // …tab A confirms first; tab B's confirmation re-checks and is refused.
  const request = { serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: slotA.start };
  assert.equal(tabA.createBooking({ ...request, patient: patient(1) }).ok, true);
  assert.equal(tabB.createBooking({ ...request, patient: patient(2) }).reason, 'conflict');
  assert.notEqual(firstFree(tabB, sara, date).start, slotA.start, 'tab B now sees the slot as taken');
});

test('store: "any doctor" falls back to another doctor, then refuses when all are busy', () => {
  const { store } = makeStore();
  const date = '2026-12-08'; // Tuesday — Sara and Khalid both work
  const snap = store.getSnapshot();
  const shared = generateSlotsForDoctors({
    doctors: [sara, khalid], date, duration: 30, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC,
  }).find((slot) => slot.doctorIds.length === 2);
  assert.ok(shared, 'a time when both doctors are free');
  const request = { serviceId: 'dental-checkup', doctorId: 'dr-sara', anyDoctor: true, date, start: shared.start };

  const a = store.createBooking({ ...request, patient: patient(1) });
  const b = store.createBooking({ ...request, patient: patient(2) });
  const c = store.createBooking({ ...request, patient: patient(3) });
  assert.equal(a.booking.doctorId, 'dr-sara');
  assert.equal(b.booking.doctorId, 'dr-khalid', 'preferred doctor taken → next eligible doctor');
  assert.equal(c.ok, false);

  // Without the fallback flag the specific doctor is the only candidate.
  assert.equal(store.createBooking({ ...request, anyDoctor: false, patient: patient(4) }).reason, 'conflict');
});

test('store: input is validated at the boundary', () => {
  const { store } = makeStore();
  const date = '2026-12-08';
  const slot = firstFree(store, sara, date);
  const ok = { serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: slot.start, patient: patient(1) };
  assert.equal(store.createBooking({ ...ok, serviceId: 'nope' }).reason, 'invalid_service');
  assert.equal(store.createBooking({ ...ok, doctorId: 'dr-reem' }).reason, 'invalid_doctor', 'doctor does not offer the service');
  assert.equal(store.createBooking({ ...ok, patient: { name: '', mobile: '12' } }).reason, 'invalid_patient');
  assert.equal(store.createBooking({ ...ok, date: '2026-12-11' }).reason, 'closed');
  assert.equal(store.createBooking({ ...ok, date: '2026-11-30' }).reason, 'past');
  assert.equal(store.createBooking({ ...ok, date: '2027-02-01' }).reason, 'too_far');
  assert.equal(store.createBooking({ ...ok, start: 13 * 60 + 30 }).reason, 'outside_hours');
  assert.equal(store.createBooking({ ...ok, start: slot.start + 7.5 }).reason, 'invalid');
  // Arabic-Indic digits and spacing are normalised before saving.
  const saved = store.createBooking({ ...ok, patient: { name: ' منى  الزهراني ', mobile: '٠٥٠ ٠٠٠ ٠٠٧٧' } });
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.booking.patient, { name: 'منى الزهراني', mobile: '0500000077' });
});

test('store: the same patient cannot hold two overlapping visits', () => {
  const { store } = makeStore();
  const date = '2026-12-08';
  const snap = store.getSnapshot();
  const both = generateSlotsForDoctors({
    doctors: [sara, reem], date, duration: 30, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC,
  }).find((slot) => slot.doctorIds.length === 2);
  assert.ok(both);
  assert.equal(store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: both.start, patient: patient(1) }).ok, true);
  assert.equal(store.createBooking({ serviceId: 'derma-consult', doctorId: 'dr-reem', date, start: both.start, patient: patient(1) }).reason, 'patient_conflict');
  assert.equal(store.createBooking({ serviceId: 'derma-consult', doctorId: 'dr-reem', date, start: both.start, patient: patient(2) }).ok, true);
});

test('store: rescheduling or re-activating cannot give one patient two overlapping visits', () => {
  const { store } = makeStore();
  const date = '2026-12-08';
  const snap = store.getSnapshot();
  const shared = generateSlotsForDoctors({
    doctors: [sara, reem], date, duration: 30, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC,
  }).filter((slot) => slot.doctorIds.length === 2);
  const at = shared[0];
  const later = shared.find((slot) => slot.start >= at.start + 30);
  assert.ok(at && later, 'two times when both doctors are free');

  // Reschedule: the patient's second visit cannot be moved onto the first one's time.
  const first = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: at.start, patient: patient(1) }).booking;
  const second = store.createBooking({ serviceId: 'derma-consult', doctorId: 'dr-reem', date, start: later.start, patient: patient(1) }).booking;
  assert.ok(first && second);
  const moved = store.rescheduleBooking({ ref: second.ref, mobile: patient(1).mobile, date, start: at.start });
  assert.equal(moved.reason, 'patient_conflict');
  assert.equal(store.getBooking(second.id).start, later.start, 'the refused move leaves the booking untouched');

  // Re-activation: a cancelled visit cannot come back while the same patient holds that time elsewhere.
  assert.equal(store.setStatus(first.id, 'cancelled').ok, true);
  assert.equal(store.rescheduleBooking({ ref: second.ref, mobile: patient(1).mobile, date, start: at.start }).ok, true);
  assert.equal(store.setStatus(first.id, 'confirmed').reason, 'patient_conflict');
  assert.equal(store.getBooking(first.id).status, 'cancelled');
});

test('store: attendance cannot be recorded before the visit starts', () => {
  const { store, clock } = makeStore();
  const date = '2026-12-08';
  const slot = firstFree(store, sara, date);
  const made = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: slot.start, patient: patient(1) }).booking;

  assert.equal(store.setStatus(made.id, 'attended').reason, 'not_started');
  assert.equal(store.setStatus(made.id, 'no_show').reason, 'not_started');
  assert.equal(store.getBooking(made.id).status, 'confirmed');

  // Clinic clock exactly at the start time (UTC+3): attendance may now be recorded.
  const hh = String(Math.floor(slot.start / 60) - 3).padStart(2, '0');
  const mm = String(slot.start % 60).padStart(2, '0');
  clock.instant = new Date(`${date}T${hh}:${mm}:00Z`);
  assert.equal(store.setStatus(made.id, 'attended').booking.status, 'attended');
});

test('store: cancelling frees the slot; cancelled or past bookings cannot be modified', () => {
  const { store, clock } = makeStore();
  const date = '2026-12-08';
  const slot = firstFree(store, sara, date);
  const { booking: made } = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: slot.start, patient: patient(1) });

  assert.equal(store.cancelBooking({ ref: made.ref, mobile: '0500000099' }).reason, 'not_found');
  const cancelled = store.cancelBooking({ ref: made.ref, mobile: patient(1).mobile });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.booking.status, 'cancelled');
  assert.equal(firstFree(store, sara, date).start, slot.start, 'slot is bookable again');
  assert.equal(store.cancelBooking({ ref: made.ref, mobile: patient(1).mobile }).reason, 'not_modifiable');
  assert.equal(store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: slot.start, patient: patient(2) }).ok, true);

  // Once the visit time has passed, the patient can no longer cancel it.
  const later = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: firstFree(store, sara, date).start, patient: patient(3) });
  clock.instant = new Date('2026-12-08T18:00:00Z');
  assert.equal(store.cancelBooking({ ref: later.booking.ref, mobile: patient(3).mobile }).reason, 'not_modifiable');
});

test('store: rescheduling moves the booking atomically', () => {
  const { store } = makeStore();
  const date = '2026-12-08';
  const snap = store.getSnapshot();
  const free = generateSlots({ doctor: sara, date, duration: 30, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC });
  const [first, second, third] = free;
  const mine = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: first.start, patient: patient(1) }).booking;
  const other = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: second.start, patient: patient(2) }).booking;
  const lookup = { ref: mine.ref, mobile: patient(1).mobile };

  assert.equal(store.rescheduleBooking({ ...lookup, date, start: other.start }).reason, 'conflict');
  assert.equal(store.rescheduleBooking({ ...lookup, date, start: first.start }).reason, 'same_slot');
  assert.equal(store.rescheduleBooking({ ...lookup, date: '2026-12-11', start: first.start }).reason, 'closed');
  assert.equal(store.rescheduleBooking({ ...lookup, date, start: 14 * 60 }).reason, 'outside_hours');
  assert.equal(store.getBooking(mine.id).start, first.start, 'failed attempts leave the booking untouched');

  const moved = store.rescheduleBooking({ ...lookup, date, start: third.start });
  assert.equal(moved.ok, true);
  assert.equal(moved.booking.start, third.start);
  assert.equal(moved.booking.ref, mine.ref, 'reference is kept');
  assert.equal(moved.booking.revision, 1);
  assert.deepEqual(moved.previous, { date, start: first.start });
  assert.equal(firstFree(store, sara, date).start, first.start, 'old slot is released');
  assert.equal(store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: third.start, patient: patient(3) }).reason, 'conflict');
});

test('store: reception status changes, including safe re-activation', () => {
  const { store, clock } = makeStore();
  const date = '2026-12-08';
  const slot = firstFree(store, sara, date);
  const request = { serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: slot.start };
  const a = store.createBooking({ ...request, patient: patient(1) }).booking;

  assert.equal(store.setStatus(a.id, 'teleported').reason, 'invalid_status');
  assert.equal(store.setStatus('missing', 'attended').reason, 'not_found');

  assert.equal(store.setStatus(a.id, 'cancelled').ok, true);
  const b = store.createBooking({ ...request, patient: patient(2) }).booking;
  assert.equal(store.setStatus(a.id, 'confirmed').reason, 'conflict', 'slot was re-booked meanwhile');
  assert.equal(store.setStatus(b.id, 'cancelled').ok, true);
  assert.equal(store.setStatus(a.id, 'confirmed').ok, true);

  // After the visit time, reception records the outcome.
  clock.instant = new Date('2026-12-08T18:00:00Z');
  assert.equal(store.setStatus(a.id, 'attended').booking.status, 'attended');
  assert.equal(store.setStatus(a.id, 'no_show').booking.status, 'no_show');
});

test('store: blocked ranges', () => {
  const { store } = makeStore();
  const date = '2026-12-13'; // a Sunday beyond the seeded 10 days → empty day
  const made = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: 600, patient: patient(1) }).booking;

  const refused = store.addBlock({ doctorId: 'dr-sara', date, start: 540, end: 660, reason: 'اجتماع' });
  assert.equal(refused.reason, 'has_bookings');
  assert.equal(refused.conflicts[0].id, made.id);

  const added = store.addBlock({ doctorId: 'dr-sara', date, start: 660, end: 780, reason: '  اجتماع  ' });
  assert.equal(added.ok, true);
  assert.equal(added.block.reason, 'اجتماع');
  assert.equal(store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: 690, patient: patient(2) }).reason, 'blocked');
  assert.equal(store.addBlock({ doctorId: 'dr-sara', date, start: 700, end: 720 }).reason, 'overlaps_block');
  assert.equal(store.addBlock({ doctorId: 'nobody', date, start: 700, end: 720 }).reason, 'invalid');

  assert.equal(store.removeBlock(added.block.id).ok, true);
  assert.equal(store.removeBlock(added.block.id).reason, 'not_found');
  assert.equal(store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: 690, patient: patient(2) }).ok, true);
});

test('store: walk-ins may omit the mobile and use the grace period', () => {
  const { store } = makeStore({ at: '2026-12-13T07:10:00Z' }); // Sunday 10:10 clinic time
  const date = '2026-12-13';
  const snap = store.getSnapshot();
  const isFree = (start) => checkSlot({ doctor: sara, date, start, duration: 30, bookings: snap.bookings, blocks: snap.blocks, now: { date, minutes: 0 }, clinic: CLINIC }).ok;
  if (isFree(600)) {
    const online = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: 600, patient: patient(1) });
    assert.equal(online.reason, 'past_time', 'patients cannot book a slot that already started');
    const walkIn = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: 600, patient: { name: 'مراجع حضوري', mobile: '' }, source: 'walkin' });
    assert.equal(walkIn.ok, true);
    assert.equal(walkIn.booking.source, 'walkin');
    assert.equal(walkIn.booking.reminder, 'none');
  }
  assert.equal(store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: 540, patient: { name: 'مراجع حضوري', mobile: '' }, source: 'walkin' }).reason, 'past_time');
});

test('store: reset restores the sample data; a new day refreshes untouched samples only', () => {
  const { store, clock } = makeStore();
  const date = '2026-12-08';
  const original = store.getSnapshot().bookings.map((b) => b.id);
  const mine = store.createBooking({ serviceId: 'dental-checkup', doctorId: 'dr-sara', date, start: firstFree(store, sara, date).start, patient: patient(1) }).booking;
  const touchedSeed = store.getSnapshot().bookings.find((b) => b.seeded && b.status === 'confirmed' && b.date > '2026-12-03' && b.ref !== DEMO_LOOKUP.ref);
  store.setStatus(touchedSeed.id, 'cancelled');
  assert.equal(store.cancelBooking(DEMO_LOOKUP).ok, true);

  // Next morning: visitor-made and visitor-edited bookings survive, samples move forward.
  clock.instant = new Date('2026-12-02T05:00:00Z');
  const nextDay = store.getSnapshot();
  assert.equal(nextDay.now.date, '2026-12-02');
  assert.ok(nextDay.bookings.some((b) => b.id === mine.id));
  assert.ok(nextDay.bookings.some((b) => b.id === touchedSeed.id && b.status === 'cancelled'));
  assert.equal(store.findBooking(DEMO_LOOKUP.mobile, DEMO_LOOKUP.ref).status, 'confirmed', 'look-up sample is fresh again');
  assert.ok(nextDay.bookings.filter((b) => b.date >= '2026-12-02').length >= 32);
  assert.equal(new Set(nextDay.bookings.map((b) => b.ref)).size, nextDay.bookings.length);
  assert.equal(new Set(nextDay.bookings.map((b) => b.id)).size, nextDay.bookings.length);
  const active = nextDay.bookings.filter((b) => b.status !== 'cancelled');
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      if (active[i].doctorId !== active[j].doctorId || active[i].date !== active[j].date) continue;
      assert.ok(!overlaps(active[i].start, active[i].start + active[i].duration, active[j].start, active[j].start + active[j].duration));
    }
  }

  clock.instant = new Date('2026-12-01T05:00:00Z');
  store.reset();
  const after = store.getSnapshot().bookings;
  assert.ok(!after.some((b) => b.id === mine.id));
  assert.deepEqual(after.map((b) => b.id), original);
});

/* ---------- statistics & filtering ---------- */

test('stats: week range, utilisation and no-show rate', () => {
  assert.deepEqual(weekRange('2026-12-09'), { start: SUNDAY, end: '2026-12-12' });

  // One doctor, one day: Sara works 480 minutes on Sunday.
  const bookings = [
    booking({ start: 540, duration: 60 }),
    booking({ start: 660, duration: 60 }),
    booking({ start: 960, duration: 60, status: 'cancelled' }),
  ];
  const day = utilisation({ bookings, blocks: [], doctors: [sara], clinic: CLINIC, start: SUNDAY, end: SUNDAY });
  assert.deepEqual(day, { ratio: 0.25, bookedMinutes: 120, capacityMinutes: 480 });
  const blocks = [{ id: 'k', doctorId: 'dr-sara', date: SUNDAY, start: 960, end: 1200 }];
  const blocked = utilisation({ bookings, blocks, doctors: [sara], clinic: CLINIC, start: SUNDAY, end: SUNDAY });
  assert.deepEqual(blocked, { ratio: 0.5, bookedMinutes: 120, capacityMinutes: 240 });
  assert.equal(utilisation({ bookings: [], blocks: [], doctors: [sara], clinic: CLINIC, start: FRIDAY, end: FRIDAY }).ratio, null);

  const history = [
    booking({ date: '2026-12-01', status: 'attended' }),
    booking({ date: '2026-12-02', status: 'attended' }),
    booking({ date: '2026-12-02', status: 'attended' }),
    booking({ date: '2026-12-03', status: 'no_show' }),
    booking({ date: '2026-12-03', status: 'cancelled' }),
    booking({ date: '2026-10-01', status: 'no_show' }), // older than 30 days
    booking({ date: '2026-12-07', status: 'confirmed' }),
  ];
  const rate = noShowRate({ bookings: history, today: SUNDAY });
  assert.deepEqual(rate, { ratio: 0.25, missed: 1, attended: 3, total: 4 });
  assert.equal(noShowRate({ bookings: [], today: SUNDAY }).ratio, null);

  const stats = computeStats({ bookings: [...bookings, ...history], blocks: [], doctors: DOCTORS, clinic: CLINIC, now: { date: SUNDAY, minutes: 600 } });
  assert.equal(stats.weekCount, 3, 'two active on Sunday + one on Monday');
  assert.equal(stats.todayCount, 2);
  assert.equal(stats.todayRemaining, 1);
  assert.ok(stats.utilisation.ratio > 0 && stats.utilisation.ratio < 1);
});

test('stats: list filtering by doctor, status, date range and free text', () => {
  const now = { date: SUNDAY, minutes: 600 };
  const list = [
    booking({ ref: 'NQ-AAAAA', date: '2026-12-05', doctorId: 'dr-khalid', status: 'attended', patient: { name: 'سارة الغامدي', mobile: '0500000111' } }),
    booking({ ref: 'NQ-BBBBB', date: SUNDAY, start: 700, patient: { name: 'أحمد العمري', mobile: '0500000122' } }),
    booking({ ref: 'NQ-CCCCC', date: SUNDAY, start: 560, status: 'cancelled', patient: { name: 'منى السلمي', mobile: '0500000133' } }),
    booking({ ref: 'NQ-DDDDD', date: '2026-12-15', doctorId: 'dr-reem', patient: { name: 'هند القرني', mobile: '0500000144' } }),
  ];
  const refs = (filters) => filterBookings(list, filters, now).map((b) => b.ref);
  assert.deepEqual(refs({}), ['NQ-AAAAA', 'NQ-CCCCC', 'NQ-BBBBB', 'NQ-DDDDD'], 'sorted by date then time');
  assert.deepEqual(refs({ range: 'today' }), ['NQ-CCCCC', 'NQ-BBBBB']);
  assert.deepEqual(refs({ range: 'upcoming' }), ['NQ-CCCCC', 'NQ-BBBBB', 'NQ-DDDDD']);
  assert.deepEqual(refs({ range: 'past' }), ['NQ-AAAAA']);
  assert.deepEqual(refs({ range: 'week' }), ['NQ-CCCCC', 'NQ-BBBBB']);
  assert.deepEqual(refs({ range: 'today', date: '2026-12-15' }), ['NQ-DDDDD'], 'exact date overrides the range');
  assert.deepEqual(refs({ doctorId: 'dr-reem' }), ['NQ-DDDDD']);
  assert.deepEqual(refs({ status: 'cancelled' }), ['NQ-CCCCC']);
  assert.deepEqual(refs({ query: 'ساره' }), ['NQ-AAAAA'], 'spelling variants match');
  assert.deepEqual(refs({ query: 'احمد' }), ['NQ-BBBBB']);
  assert.deepEqual(refs({ query: '0500000144' }), ['NQ-DDDDD']);
  assert.deepEqual(refs({ query: '٠٥٠٠٠٠٠١٤٤' }), ['NQ-DDDDD']);
  assert.deepEqual(refs({ query: '050 000 0144' }), ['NQ-DDDDD'], 'spaces in the mobile');
  assert.deepEqual(refs({ query: '+966500000144' }), ['NQ-DDDDD'], 'international form');
  assert.deepEqual(refs({ query: '00966 50 000 0144' }), ['NQ-DDDDD']);
  assert.deepEqual(refs({ query: 'nq-ccc' }), ['NQ-CCCCC']);
  assert.deepEqual(refs({ query: 'nqccc' }), ['NQ-CCCCC']);
  assert.deepEqual(refs({ query: 'لا أحد' }), []);
  assert.deepEqual(refs({ doctorId: 'dr-sara', status: 'confirmed', range: 'today', query: 'العمري' }), ['NQ-BBBBB']);
});
