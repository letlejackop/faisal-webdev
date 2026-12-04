/**
 * Booking repository — the only module that reads or writes persisted state.
 *
 * Every mutation follows the same sequence inside one synchronous call:
 *   1. re-read the latest state from storage (another tab may have changed it),
 *   2. re-validate the request against that state with the pure rules,
 *   3. write the new state back.
 * Because step 2 always runs on fresh data, a stale screen cannot double-book.
 *
 * The store has no DOM dependency: the storage backend, the clock and the
 * random source are injected, which is how the Node tests drive it.
 */

import { CLINIC, DOCTORS, SERVICES } from './catalog.js';
import { clinicNow } from './time.js';
import {
  STATUSES,
  bookedMinutes,
  busyIntervals,
  canPatientModify,
  checkBlock,
  checkSlot,
  hasStarted,
  occupiesSlot,
  overlaps,
  sortBookings,
} from './scheduling.js';
import { normalizeMobile, normalizeReference, validatePatientForm } from './validation.js';
import { DEMO_LOOKUP, generateId, generateRef, generateSeed } from './seed.js';
import { SCHEMA_VERSION, createStorage, resolveBackend } from './storage.js';

/** Reception may book a walk-in into a slot that started up to this many minutes ago. */
export const WALKIN_GRACE_MINUTES = 20;

const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

export function createStore({
  backend,
  clock = () => new Date(),
  random = Math.random,
  clinic = CLINIC,
  doctors = DOCTORS,
  services = SERVICES,
} = {}) {
  const resolved = backend ? { backend, persistent: true } : resolveBackend();
  const storage = createStorage(resolved.backend);
  let persistent = resolved.persistent;
  let memory = null; // last known good state, used if storage stops responding mid-session

  const now = () => clinicNow(clock(), clinic.utcOffsetMinutes);
  const findDoctor = (id) => doctors.find((doctor) => doctor.id === id) ?? null;
  const findService = (id) => services.find((service) => service.id === id) ?? null;

  function seedState(keepBookings = [], keepBlocks = []) {
    const current = now();
    const seed = generateSeed({
      now: current,
      clinic,
      doctors,
      services,
      existingBookings: keepBookings,
      existingBlocks: keepBlocks,
    });
    return {
      version: SCHEMA_VERSION,
      seedDate: current.date,
      bookings: sortBookings([...keepBookings, ...seed.bookings]),
      blocks: [...keepBlocks, ...seed.blocks],
    };
  }

  function write(state) {
    memory = state;
    if (!storage.write(state)) persistent = false;
  }

  /** Latest state; seeds on first run and re-anchors untouched demo data on a new day. */
  function read() {
    const result = storage.read();
    let state = result.status === 'ok' ? result.data : null;
    if (!state && result.status === 'error' && memory) state = memory;

    if (!state) {
      state = seedState();
      write(state);
    } else if (state.seedDate !== now().date) {
      // Keep whatever a visitor created, and sample bookings they edited that are still ahead;
      // refresh the rest. The ready-made look-up booking is always regenerated.
      const today = now().date;
      const keptBookings = state.bookings.filter((booking) =>
        !booking.seeded || (booking.touched && booking.date >= today && booking.ref !== DEMO_LOOKUP.ref));
      const keptBlocks = state.blocks.filter((block) => !block.seeded);
      state = seedState(keptBookings, keptBlocks);
      write(state);
    }
    memory = state;
    return state;
  }

  function findByLookup(state, mobile, ref) {
    const wantedRef = normalizeReference(ref);
    const wantedMobile = normalizeMobile(mobile);
    if (!wantedRef || !wantedMobile) return null;
    return state.bookings.find((booking) => booking.ref === wantedRef && booking.patient.mobile === wantedMobile) ?? null;
  }

  /** One person cannot be in two chairs at once. */
  function patientClash(state, mobile, date, start, duration, ignoreId = null) {
    if (!mobile) return false;
    return state.bookings.some((b) =>
      b.id !== ignoreId
      && b.patient.mobile === mobile
      && b.date === date
      && occupiesSlot(b)
      && overlaps(start, start + duration, b.start, b.start + b.duration));
  }

  /** Doctors to try, in order, for a booking request. */
  function candidateDoctors(input, service, state) {
    const eligible = doctors.filter((doctor) => doctor.serviceIds.includes(service.id));
    const preferred = eligible.find((doctor) => doctor.id === input.doctorId) ?? null;
    if (!input.anyDoctor) return preferred ? [preferred] : [];
    const others = eligible
      .filter((doctor) => doctor !== preferred)
      .sort((a, b) => bookedMinutes(a.id, input.date, state.bookings) - bookedMinutes(b.id, input.date, state.bookings));
    return preferred ? [preferred, ...others] : others;
  }

  /**
   * @param {object} input
   * @param {string} input.serviceId
   * @param {string} [input.doctorId]   preferred doctor
   * @param {boolean} [input.anyDoctor] allow falling back to another eligible doctor
   * @param {string} input.date
   * @param {number} input.start
   * @param {{name: string, mobile: string}} input.patient
   * @param {string} [input.notes]
   * @param {string} [input.reminder]
   * @param {'online'|'walkin'} [input.source]
   */
  function createBooking(input) {
    const state = read();
    const current = now();
    const service = findService(input?.serviceId);
    if (!service) return fail('invalid_service');

    const isWalkIn = input.source === 'walkin';
    const form = validatePatientForm(
      { name: input.patient?.name, mobile: input.patient?.mobile, notes: input.notes, reminder: input.reminder ?? (isWalkIn ? 'none' : 'sms') },
      { mobileRequired: !isWalkIn },
    );
    if (!form.ok) return fail('invalid_patient', { errors: form.errors });

    const candidates = candidateDoctors(input, service, state);
    if (candidates.length === 0) return fail('invalid_doctor');

    if (patientClash(state, form.values.mobile, input.date, input.start, service.duration)) return fail('patient_conflict');

    let reason = 'conflict';
    for (const doctor of candidates) {
      const check = checkSlot({
        doctor,
        date: input.date,
        start: input.start,
        duration: service.duration,
        bookings: state.bookings,
        blocks: state.blocks,
        now: current,
        clinic,
        leadMinutes: isWalkIn ? -WALKIN_GRACE_MINUTES : 0,
      });
      if (!check.ok) {
        reason = check.reason;
        continue;
      }
      const stamp = clock().toISOString();
      const booking = {
        id: generateId('bk', random),
        ref: generateRef(new Set(state.bookings.map((item) => item.ref)), random),
        serviceId: service.id,
        doctorId: doctor.id,
        date: input.date,
        start: input.start,
        duration: service.duration,
        price: service.price,
        patient: { name: form.values.name, mobile: form.values.mobile },
        notes: form.values.notes,
        reminder: form.values.reminder,
        status: 'confirmed',
        source: isWalkIn ? 'walkin' : 'online',
        createdAt: stamp,
        updatedAt: stamp,
        revision: 0,
      };
      write({ ...state, bookings: sortBookings([...state.bookings, booking]) });
      return { ok: true, booking };
    }
    return fail(reason);
  }

  function updateBooking(state, id, changes) {
    const updatedAt = clock().toISOString();
    let updated = null;
    const bookings = state.bookings.map((booking) => {
      if (booking.id !== id) return booking;
      updated = { ...booking, ...changes, updatedAt, touched: true };
      return updated;
    });
    write({ ...state, bookings: sortBookings(bookings) });
    return updated;
  }

  function cancelBooking({ ref, mobile }) {
    const state = read();
    const booking = findByLookup(state, mobile, ref);
    if (!booking) return fail('not_found');
    if (!canPatientModify(booking, now())) return fail('not_modifiable');
    return { ok: true, booking: updateBooking(state, booking.id, { status: 'cancelled' }) };
  }

  function rescheduleBooking({ ref, mobile, date, start }) {
    const state = read();
    const current = now();
    const booking = findByLookup(state, mobile, ref);
    if (!booking) return fail('not_found');
    if (!canPatientModify(booking, current)) return fail('not_modifiable');
    if (booking.date === date && booking.start === start) return fail('same_slot');

    const check = checkSlot({
      doctor: findDoctor(booking.doctorId),
      date,
      start,
      duration: booking.duration,
      bookings: state.bookings,
      blocks: state.blocks,
      now: current,
      clinic,
      excludeBookingId: booking.id,
    });
    if (!check.ok) return fail(check.reason);
    if (patientClash(state, booking.patient.mobile, date, start, booking.duration, booking.id)) return fail('patient_conflict');

    const updated = updateBooking(state, booking.id, { date, start, revision: (booking.revision ?? 0) + 1 });
    return { ok: true, booking: updated, previous: { date: booking.date, start: booking.start } };
  }

  /** Reception changes a booking's status. Re-activating a cancelled booking re-checks its slot. */
  function setStatus(id, status) {
    if (!STATUSES.includes(status)) return fail('invalid_status');
    const state = read();
    const booking = state.bookings.find((item) => item.id === id);
    if (!booking) return fail('not_found');
    if (booking.status === status) return { ok: true, booking };
    // Attendance can only be recorded once the visit's start time has arrived.
    if ((status === 'attended' || status === 'no_show') && !hasStarted(booking, now())) return fail('not_started');

    if (booking.status === 'cancelled') {
      const end = booking.start + booking.duration;
      const clash = busyIntervals({ doctorId: booking.doctorId, date: booking.date, bookings: state.bookings, blocks: state.blocks, excludeBookingId: booking.id })
        .some((interval) => overlaps(booking.start, end, interval.start, interval.end));
      if (clash) return fail('conflict');
      if (patientClash(state, booking.patient.mobile, booking.date, booking.start, booking.duration, booking.id)) return fail('patient_conflict');
    }
    return { ok: true, booking: updateBooking(state, id, { status }) };
  }

  function addBlock({ doctorId, date, start, end, reason = '' }) {
    const state = read();
    const doctor = findDoctor(doctorId);
    const check = checkBlock({ doctor, date, start, end, bookings: state.bookings, blocks: state.blocks, now: now(), clinic });
    if (!check.ok) return check;
    const block = {
      id: generateId('blk', random),
      doctorId,
      date,
      start,
      end,
      reason: String(reason).trim().slice(0, 80) || 'وقت محجوب',
    };
    write({ ...state, blocks: [...state.blocks, block] });
    return { ok: true, block };
  }

  function removeBlock(id) {
    const state = read();
    if (!state.blocks.some((block) => block.id === id)) return fail('not_found');
    write({ ...state, blocks: state.blocks.filter((block) => block.id !== id) });
    return { ok: true };
  }

  /** Wipes everything and restores the sample data ("إعادة ضبط بيانات العرض"). */
  function reset() {
    storage.clear();
    memory = null;
    const state = seedState();
    write(state);
    return state;
  }

  return {
    /** A fresh, consistent view: bookings, blocks and the clinic clock. */
    getSnapshot() {
      const state = read();
      return { bookings: state.bookings, blocks: state.blocks, now: now() };
    },
    now,
    findBooking: (mobile, ref) => findByLookup(read(), mobile, ref),
    getBooking: (id) => read().bookings.find((booking) => booking.id === id) ?? null,
    createBooking,
    cancelBooking,
    rescheduleBooking,
    setStatus,
    addBlock,
    removeBlock,
    reset,
    get persistent() { return persistent; },
  };
}
