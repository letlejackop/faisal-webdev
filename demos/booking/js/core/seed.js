/**
 * Demo data generator — deterministic for a given day, so the demo looks the
 * same on every reload but always sits around "today".
 *
 * The bookings are produced through the real slot generator, which guarantees
 * that the seed itself respects working hours and never double-books a doctor.
 */

import { addDays, clinicToInstant, pad2, weekdayOf } from './time.js';
import { compareBookings, generateSlots, getShifts, overlaps } from './scheduling.js';

/**
 * A booking every visitor can look up in "مواعيدي" without booking first.
 * Its mobile is the all-zero placeholder; every other sample patient gets a
 * masked number (05XXXXXXnn) so no real phone number ever appears in the demo.
 */
export const DEMO_LOOKUP = Object.freeze({ mobile: '0500000000', ref: 'NQ-DEMO1' });

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1 — easy to read aloud

const FIRST_NAMES = [
  'منى', 'هند', 'لمى', 'جود', 'دانة', 'العنود', 'شهد', 'رغد', 'نوف', 'أمل', 'هيفاء', 'لطيفة', 'غادة', 'أسيل',
  'عبدالله', 'سلطان', 'تركي', 'ماجد', 'يوسف', 'عمر', 'بندر', 'نواف', 'ريان', 'سعود', 'مشعل', 'أنس',
];
const FAMILY_NAMES = [
  'الزهراني', 'الغامدي', 'القرني', 'الشمري', 'المطيري', 'العنزي', 'السبيعي', 'البقمي',
  'الحازمي', 'العمري', 'الجهني', 'الرشيدي', 'اليامي', 'الخالدي', 'المالكي', 'السلمي',
];
const NOTES = [
  'أول زيارة للعيادة.',
  'أفضّل التواصل عبر واتساب.',
  'لديّ حساسية من البنسلين.',
  'متابعة بعد الزيارة السابقة.',
  'أرغب في معرفة خطة العلاج والتكلفة.',
];

/** FNV-1a hash → 32-bit seed. */
export function hashString(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Small, fast seeded PRNG (mulberry32) returning floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Allocates a unique booking reference such as "NQ-7K3F9". */
export function generateRef(taken, random = Math.random) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) code += REF_ALPHABET[Math.floor(random() * REF_ALPHABET.length)];
    const ref = `NQ-${code}`;
    if (!taken.has(ref)) {
      taken.add(ref);
      return ref;
    }
  }
  throw new Error('Could not allocate a unique booking reference');
}

export function generateId(prefix, random = Math.random) {
  return `${prefix}_${Math.floor(random() * 0xffffffff).toString(36)}${Date.now().toString(36)}`;
}

/**
 * @param {object} args
 * @param {{date: string, minutes: number}} args.now  clinic clock at seeding time
 * @param {object[]} [args.existingBookings]  bookings to keep clear of (user-made data)
 * @param {object[]} [args.existingBlocks]
 * @returns {{bookings: object[], blocks: object[]}}
 */
export function generateSeed({
  now,
  clinic,
  doctors,
  services,
  existingBookings = [],
  existingBlocks = [],
  upcomingCount = 36,
  pastCount = 16,
  horizonDays = 10,
}) {
  const random = mulberry32(hashString(`naqaa-seed:${now.date}`));
  const pick = (list) => list[Math.floor(random() * list.length)];
  const isOpen = (date) => !clinic.closedWeekdays.includes(weekdayOf(date));
  const seedStamp = now.date.replace(/-/g, '');

  const bookings = [];
  const blocks = [];
  const takenRefs = new Set(existingBookings.map((booking) => booking.ref));
  const allBookings = () => existingBookings.concat(bookings);
  const allBlocks = () => existingBlocks.concat(blocks);

  const upcomingDays = Array.from({ length: horizonDays }, (_, i) => addDays(now.date, i)).filter(isOpen);
  const pastDays = Array.from({ length: 7 }, (_, i) => addDays(now.date, -(i + 1))).filter(isOpen);

  // Pretend "now" is the day before the target date: the slot generator then
  // treats the date as open and applies no "already passed" rule, which lets
  // the same code seed past days and earlier-today appointments.
  const slotsFor = (doctor, date, duration) => generateSlots({
    doctor,
    date,
    duration,
    bookings: allBookings(),
    blocks: allBlocks(),
    now: { date: addDays(date, -1), minutes: 0 },
    clinic,
  });

  let patientCounter = 1;
  function makeBooking({ date, service, doctor, start, status, ref, patient, source, notes, reminder }) {
    patientCounter += 1;
    const createdDay = addDays(date < now.date ? date : now.date, -(1 + Math.floor(random() * 4)));
    const createdAt = clinicToInstant(createdDay, 9 * 60 + Math.floor(random() * 600), clinic.utcOffsetMinutes).toISOString();
    return {
      id: `seed_${seedStamp}_${pad2(bookings.length + 1)}`,
      ref: ref ?? generateRef(takenRefs, random),
      serviceId: service.id,
      doctorId: doctor.id,
      date,
      start,
      duration: service.duration,
      price: service.price,
      patient: patient ?? {
        name: `${pick(FIRST_NAMES)} ${pick(FAMILY_NAMES)}`,
        mobile: `05XXXXXX${pad2(patientCounter % 100)}`,
      },
      notes: notes ?? (random() < 0.22 ? pick(NOTES) : ''),
      reminder: reminder ?? (random() < 0.55 ? 'sms' : random() < 0.8 ? 'whatsapp' : 'none'),
      status,
      source: source ?? (random() < 0.78 ? 'online' : 'walkin'),
      createdAt,
      updatedAt: createdAt,
      revision: 0,
      seeded: true,
    };
  }

  function addRandomBooking(date, statusFor) {
    for (let attempt = 0; attempt < 14; attempt++) {
      const service = pick(services);
      const eligible = doctors.filter((doctor) =>
        doctor.serviceIds.includes(service.id) && getShifts(doctor, date, clinic).length > 0);
      if (eligible.length === 0) continue;
      const doctor = pick(eligible);
      const slots = slotsFor(doctor, date, service.duration);
      if (slots.length === 0) continue;
      const slot = pick(slots);
      bookings.push(makeBooking({ date, service, doctor, start: slot.start, status: statusFor(date, slot) }));
      return true;
    }
    return false;
  }

  // 1) Two blocked ranges so the admin grid shows the feature from the start.
  const blockPlans = [
    { doctorId: 'dr-reem', fromDay: 2, minutes: 60, reason: 'اجتماع الفريق الطبي' },
    { doctorId: 'dr-khalid', fromDay: 4, minutes: 90, reason: 'صيانة جهاز الأشعة' },
  ];
  for (const plan of blockPlans) {
    const doctor = doctors.find((item) => item.id === plan.doctorId);
    if (!doctor) continue;
    const date = upcomingDays.slice(plan.fromDay).find((day) => getShifts(doctor, day, clinic).length > 0);
    if (!date) continue;
    const [from, to] = getShifts(doctor, date, clinic)[0];
    const start = Math.max(from, to - plan.minutes);
    const clashes = allBookings().some((booking) =>
      booking.doctorId === doctor.id && booking.date === date && booking.status !== 'cancelled'
      && overlaps(start, to, booking.start, booking.start + booking.duration))
      || allBlocks().some((block) =>
        block.doctorId === doctor.id && block.date === date && overlaps(start, to, block.start, block.end));
    if (clashes) continue;
    blocks.push({
      id: `seed_block_${seedStamp}_${blocks.length + 1}`,
      doctorId: doctor.id,
      date,
      start,
      end: to,
      reason: plan.reason,
      seeded: true,
    });
  }

  // 2) The fixed look-up booking: first open day after today, mid-morning.
  if (!takenRefs.has(DEMO_LOOKUP.ref)) {
    const service = services.find((item) => item.id === 'dental-checkup') ?? services[0];
    const candidates = doctors.filter((doctor) => doctor.serviceIds.includes(service.id));
    outer: for (const date of upcomingDays.filter((day) => day > now.date)) {
      for (const doctor of candidates) {
        const slots = slotsFor(doctor, date, service.duration);
        if (slots.length === 0) continue;
        const slot = slots.find((item) => item.start >= 10 * 60 + 30) ?? slots[0];
        takenRefs.add(DEMO_LOOKUP.ref);
        bookings.push(makeBooking({
          date,
          service,
          doctor,
          start: slot.start,
          status: 'confirmed',
          ref: DEMO_LOOKUP.ref,
          patient: { name: 'ضيف العرض التجريبي', mobile: DEMO_LOOKUP.mobile },
          source: 'online',
          notes: 'حجز تجريبي جاهز لتجربة تعديل الموعد أو إلغائه.',
          reminder: 'sms',
        }));
        break outer;
      }
    }
  }

  // 3) Upcoming bookings, denser on the nearest days.
  const weights = upcomingDays.map((_, index) => Math.max(1.5, 6 - index));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const pickUpcomingDay = () => {
    let roll = random() * totalWeight;
    for (let i = 0; i < upcomingDays.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return upcomingDays[i];
    }
    return upcomingDays[upcomingDays.length - 1];
  };
  const upcomingStatus = (date, slot) => {
    if (date === now.date && slot.start <= now.minutes) return random() < 0.12 ? 'no_show' : 'attended';
    return random() < 0.06 ? 'cancelled' : 'confirmed';
  };
  const upcomingTarget = bookings.length + upcomingCount - 1; // the look-up booking counts as one
  for (let guard = 0; bookings.length < upcomingTarget && guard < upcomingCount * 6 && upcomingDays.length > 0; guard++) {
    addRandomBooking(pickUpcomingDay(), upcomingStatus);
  }

  // 4) A few past visits so that attendance statistics have something to show.
  const pastStatus = () => {
    const roll = random();
    if (roll < 0.15) return 'no_show';
    if (roll < 0.22) return 'cancelled';
    return 'attended';
  };
  const pastTarget = bookings.length + pastCount;
  for (let guard = 0; bookings.length < pastTarget && guard < pastCount * 6 && pastDays.length > 0; guard++) {
    addRandomBooking(pick(pastDays), pastStatus);
  }

  return { bookings: bookings.sort(compareBookings), blocks };
}
