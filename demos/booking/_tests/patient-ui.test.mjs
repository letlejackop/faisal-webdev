/**
 * UI smoke test for the patient page: boots the real index.html + ES modules
 * on the fake DOM and walks through booking, look-up, reschedule and cancel.
 * (Layout and visuals are out of scope — see _tests/helpers/fake-dom.mjs.)
 */

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { buttonByText, flush, installDom, keydown, typeInto } from './helpers/fake-dom.mjs';

// Sunday 6 Dec 2026, 10:00 clinic time.
mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T07:00:00Z') });

const env = installDom(fileURLToPath(new URL('../index.html', import.meta.url)));
const { document } = env;
await import('../js/patient/main.js');
const { STORAGE_KEY } = await import('../js/core/storage.js');
const { DEMO_LOOKUP } = await import('../js/core/seed.js');

const wizard = document.getElementById('wizard-root');
const lookup = document.getElementById('lookup-root');
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY));
const title = () => wizard.querySelector('.panel__title').textContent;
const next = () => wizard.querySelector('.panel__next').click();
const errorText = () => wizard.querySelector('.panel__error').textContent;
const radio = (name, value) => wizard.querySelectorAll('input').find((input) => input.name === name && input.value === value);
const slots = () => wizard.querySelectorAll('input').filter((input) => input.name === 'wz-slot');

/** Service → doctor → first free slot, leaving the wizard on step 3 with a time chosen. */
function chooseUpToSlot({ service = 'dental-checkup', doctor = 'any', slotIndex = 0 } = {}) {
  radio('wz-service', service).click();
  next();
  radio('wz-doctor', doctor).click();
  next();
  slots()[slotIndex].click();
}

function fillDetails(name, mobile) {
  typeInto(document.getElementById('pt-name'), name);
  typeInto(document.getElementById('pt-mobile'), mobile);
}

test('boot: static shell is replaced by the live wizard, hero and look-up', () => {
  assert.equal(wizard.querySelectorAll('.boot-note').length, 0);
  assert.equal(wizard.querySelectorAll('.stepper__item').length, 4);
  assert.equal(wizard.querySelectorAll('input').filter((input) => input.name === 'wz-service').length, 6);
  assert.match(title(), /الخطوة 1 من 4/);
  assert.ok(document.getElementById('hero-next-time').textContent.match(/^\d{1,2}:\d{2} [صم]$/));
  assert.equal(document.getElementById('hero-next-day').textContent, 'اليوم');
  assert.equal(document.getElementById('hero-days').children.length, 5);
  assert.ok(lookup.querySelector('#lk-mobile') && lookup.querySelector('#lk-ref'));
  assert.ok(stored().bookings.length > 30, 'demo data was seeded into localStorage');
  assert.equal(document.querySelector('.demo-badge').getAttribute('href'), '../../index.html');
  for (const el of document.querySelectorAll('a, link, script')) {
    const url = el.getAttribute('href') ?? el.getAttribute('src');
    if (url) assert.ok(!url.startsWith('/'), `relative URL expected: ${url}`);
  }
});

test('wizard: each step validates before moving on, then a booking is confirmed', async () => {
  next();
  assert.match(errorText(), /اختر الخدمة/);
  assert.match(title(), /اختر الخدمة/);

  radio('wz-service', 'dental-checkup').click();
  assert.equal(errorText(), '');
  assert.match(wizard.querySelector('.wizard__summary').textContent, /فحص واستشارة الأسنان/);
  next();
  assert.match(title(), /اختر الطبيب/);
  assert.equal(document.activeElement, wizard.querySelector('.panel__title'), 'focus moves to the new step heading');
  assert.deepEqual(wizard.querySelectorAll('input').filter((i) => i.name === 'wz-doctor').map((i) => i.value), ['any', 'dr-sara', 'dr-khalid']);
  assert.equal(wizard.querySelectorAll('.stepper__item')[0].querySelectorAll('button').length, 1, 'completed step becomes a link back');

  next();
  assert.match(errorText(), /اختر طبيبًا/);
  radio('wz-doctor', 'any').click();
  next();
  assert.match(title(), /اختر اليوم والوقت/);

  // Today (Sunday) is preselected; only future times are offered.
  const selected = wizard.querySelector('.is-selected');
  assert.equal(selected.dataset.date, '2026-12-06');
  assert.equal(selected.getAttribute('aria-selected'), 'true');
  assert.ok(slots().length > 0);
  assert.ok(slots().every((input) => Number(input.value) >= 600), 'no past times today');
  assert.match(wizard.querySelector('.slots__status').textContent, /الأوقات المتاحة: \d+/);
  next();
  assert.match(errorText(), /اختر اليوم ثم الوقت/);

  const firstSlot = slots()[0];
  firstSlot.click();
  assert.match(wizard.querySelector('.slots__assigned').textContent, /سيكون موعدك مع د\./);
  next();
  assert.match(title(), /بياناتك/);

  // Empty submit → inline errors, focus on the first invalid field.
  next();
  assert.equal(document.getElementById('pt-name').getAttribute('aria-invalid'), 'true');
  assert.match(document.getElementById('pt-name-error').textContent, /الاسم الكامل/);
  assert.match(document.getElementById('pt-mobile-error').textContent, /رقم الجوال/);
  assert.equal(document.activeElement, document.getElementById('pt-name'));

  // Errors clear while typing; blur normalises Arabic-Indic digits.
  typeInto(document.getElementById('pt-name'), 'منى الزهراني');
  assert.equal(document.getElementById('pt-name-error').textContent, '');
  typeInto(document.getElementById('pt-mobile'), '0500');
  assert.match(document.getElementById('pt-mobile-error').textContent, /10 أرقام/);
  typeInto(document.getElementById('pt-mobile'), '٠٥٠ ٠٠٠ ٠٠١٢');
  document.getElementById('pt-notes').focus(); // blur the mobile field
  assert.equal(document.getElementById('pt-mobile').value, '0500000012');
  assert.equal(document.getElementById('pt-mobile').getAttribute('aria-invalid'), 'false');
  radio('pt-reminder', 'whatsapp').click();
  next();

  assert.match(title(), /راجِع حجزك/);
  const review = wizard.querySelector('.review').textContent;
  assert.match(review, /فحص واستشارة الأسنان/);
  assert.match(review, /منى الزهراني/);
  assert.match(review, /0500000012/);
  assert.match(review, /واتساب/);
  assert.match(review, /الأحد 6 ديسمبر 2026/);

  const before = stored().bookings.length;
  next(); // confirm
  assert.match(title(), /تم تأكيد حجزك/);
  const ref = wizard.querySelector('.ref-card__code').textContent;
  assert.match(ref, /^NQ-[A-Z0-9]{5}$/);
  const saved = stored().bookings.find((b) => b.ref === ref);
  assert.equal(stored().bookings.length, before + 1);
  assert.equal(saved.patient.mobile, '0500000012');
  assert.equal(saved.start, Number(firstSlot.value));
  assert.equal(saved.reminder, 'whatsapp');
  assert.equal(saved.status, 'confirmed');
  assert.equal(saved.source, 'online');

  // The new booking is ready in "مواعيدي".
  assert.equal(document.getElementById('lk-ref').value, ref);
  assert.match(lookup.querySelector('.booking-card').textContent, /منى الزهراني/);

  // .ics download
  buttonByText(wizard, 'أضف إلى التقويم').click();
  assert.equal(env.downloads.length, 1);
  const ics = await env.downloads[0].text();
  assert.match(env.downloads[0].type, /^text\/calendar/);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes(`UID:${ref}@naqaa-demo.example`));

  // "Book another": back to step 1, the taken slot is no longer offered.
  buttonByText(wizard, 'حجز موعد آخر').click();
  assert.match(title(), /اختر الخدمة/);
  radio('wz-service', 'dental-checkup').click();
  next();
  radio('wz-doctor', saved.doctorId).click();
  next();
  assert.ok(!slots().some((input) => Number(input.value) === saved.start), 'booked slot disappeared for that doctor');
  wizard.querySelectorAll('.stepper__item')[0].querySelector('button').click(); // jump back via the progress indicator
  assert.match(title(), /اختر الخدمة/);
});

test('calendar: arrow keys, month paging and unavailable days', () => {
  radio('wz-service', 'derma-consult').click();
  next();
  radio('wz-doctor', 'dr-reem').click();
  next();
  const grid = wizard.querySelector('.cal__grid');
  const cell = (date) => grid.querySelector(`[data-date="${date}"]`);
  assert.equal(grid.getAttribute('role'), 'grid');
  assert.equal(grid.querySelectorAll('th').length, 7);
  assert.equal(grid.querySelectorAll('th')[0].textContent, 'أحد', 'week starts on Sunday');
  assert.equal(grid.querySelectorAll('[tabindex="0"]').length, 1, 'roving tabindex: exactly one tab stop');
  assert.equal(cell('2026-12-05').getAttribute('aria-disabled'), 'true', 'yesterday is disabled');
  assert.equal(cell('2026-12-11').getAttribute('aria-disabled'), 'true', 'Friday is closed');
  assert.match(cell('2026-12-11').getAttribute('aria-label'), /العيادة مغلقة/);
  assert.match(cell('2026-12-12').getAttribute('aria-label'), /لا يوجد دوام للطبيب/); // Reem is off on Saturdays
  assert.match(cell('2026-12-07').getAttribute('aria-label'), /الاثنين 7 ديسمبر 2026، متاح/);

  cell('2026-12-06').focus();
  keydown(document.activeElement, 'ArrowLeft'); // RTL: left = next day
  assert.equal(document.activeElement.dataset.date, '2026-12-07');
  keydown(document.activeElement, 'ArrowDown');
  assert.equal(document.activeElement.dataset.date, '2026-12-14');
  keydown(document.activeElement, 'ArrowRight');
  assert.equal(document.activeElement.dataset.date, '2026-12-13');
  keydown(document.activeElement, 'End');
  assert.equal(document.activeElement.dataset.date, '2026-12-19');
  keydown(document.activeElement, 'Home');
  assert.equal(document.activeElement.dataset.date, '2026-12-13');
  keydown(document.activeElement, 'ArrowUp');
  keydown(document.activeElement, 'ArrowUp');
  assert.equal(document.activeElement.dataset.date, '2026-12-06', 'cannot move before today');
  assert.equal(grid.querySelectorAll('[tabindex="0"]').length, 1);

  // Enter selects an open day and refreshes the slot list.
  keydown(document.activeElement, 'ArrowLeft');
  keydown(document.activeElement, 'Enter');
  assert.equal(wizard.querySelector('.is-selected').dataset.date, '2026-12-07');
  assert.equal(wizard.querySelector('.slots__title').textContent, 'الاثنين 7 ديسمبر');
  assert.ok(slots().length > 0);

  // A closed day cannot be selected and explains why.
  cell('2026-12-11').click();
  assert.equal(wizard.querySelector('.is-selected').dataset.date, '2026-12-07');
  assert.match(wizard.querySelector('.cal__note').textContent, /العيادة مغلقة/);

  // Paging: PageDown → January, clamped to the 30-day horizon (5 Jan 2027).
  cell('2026-12-07').focus();
  keydown(document.activeElement, 'PageDown');
  assert.equal(wizard.querySelector('.cal__title').textContent, 'يناير 2027');
  assert.equal(document.activeElement.dataset.date, '2027-01-05');
  assert.equal(grid.querySelector('[data-date="2027-01-06"]').getAttribute('aria-disabled'), 'true');
  const [prevMonth, nextMonth] = wizard.querySelectorAll('.cal__head button');
  assert.equal(nextMonth.getAttribute('aria-disabled'), 'true');
  nextMonth.click();
  assert.equal(wizard.querySelector('.cal__title').textContent, 'يناير 2027', 'cannot page past the booking horizon');
  prevMonth.click();
  assert.equal(wizard.querySelector('.cal__title').textContent, 'ديسمبر 2026');
  assert.equal(prevMonth.getAttribute('aria-disabled'), 'true');

  wizard.querySelectorAll('.stepper__item')[0].querySelector('button').click();
});

test('wizard: a slot taken in another tab is caught at confirmation', () => {
  chooseUpToSlot({ service: 'deep-facial', doctor: 'dr-reem' });
  const start = Number(slots().find((input) => input.checked).value);
  const date = wizard.querySelector('.is-selected').dataset.date;
  next();
  fillDetails('هند القرني', '0500000023');
  next();
  assert.match(title(), /راجِع حجزك/);

  // Meanwhile "another tab" books the same doctor and time.
  const state = stored();
  state.bookings.push({
    id: 'other-tab', ref: 'NQ-OTHER', serviceId: 'deep-facial', doctorId: 'dr-reem', date, start, duration: 60,
    status: 'confirmed', patient: { name: 'مراجع آخر', mobile: '0500000199' }, notes: '', reminder: 'none', source: 'online',
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

  next(); // confirm
  assert.match(title(), /اختر اليوم والوقت/, 'sent back to pick another time');
  assert.match(wizard.querySelector('.notice--warn').textContent, /حُجز هذا الوقت/);
  assert.ok(!slots().some((input) => Number(input.value) === start && wizard.querySelector('.is-selected').dataset.date === date));
  assert.equal(stored().bookings.filter((b) => b.doctorId === 'dr-reem' && b.date === date && b.start === start && b.status !== 'cancelled').length, 1);

  // Live refresh: a storage event from another tab updates the open step.
  const count = slots().length;
  const again = stored();
  const victim = Number(slots()[0].value);
  slots()[0].click();
  again.bookings.push({
    id: 'other-tab-2', ref: 'NQ-OTHR2', serviceId: 'deep-facial', doctorId: 'dr-reem', date: wizard.querySelector('.is-selected').dataset.date,
    start: victim, duration: 60, status: 'confirmed', patient: { name: 'مراجع آخر', mobile: '0500000198' }, notes: '', reminder: 'none', source: 'online',
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(again));
  env.fireStorage(STORAGE_KEY);
  assert.ok(slots().length < count);
  assert.match(errorText(), /حُجز للتو/);

  wizard.querySelectorAll('.stepper__item')[0].querySelector('button').click();
});

test('مواعيدي: validation, demo look-up, reschedule and cancel', async () => {
  const submit = () => lookup.querySelector('.lookup__submit').click();
  typeInto(document.getElementById('lk-mobile'), ''); // the form was pre-filled by the booking made above
  typeInto(document.getElementById('lk-ref'), '');
  submit();
  assert.match(document.getElementById('lk-mobile-error').textContent, /رقم الجوال/);
  typeInto(document.getElementById('lk-mobile'), '0500000000');
  typeInto(document.getElementById('lk-ref'), 'zz');
  submit();
  assert.match(document.getElementById('lk-ref-error').textContent, /NQ/);
  typeInto(document.getElementById('lk-ref'), 'nq-zzzzz');
  submit();
  assert.match(lookup.querySelector('.lookup__result').textContent, /لم نجد حجزًا/);

  buttonByText(lookup, 'الحجز التجريبي').click();
  const card = () => lookup.querySelector('.booking-card');
  assert.match(card().textContent, new RegExp(DEMO_LOOKUP.ref));
  assert.match(card().textContent, /مؤكد/);
  const original = stored().bookings.find((b) => b.ref === DEMO_LOOKUP.ref);

  // Reschedule → wizard re-enters step 3 for the same service and doctor.
  buttonByText(card(), 'تعديل الموعد').click();
  assert.match(title(), /اختر الموعد الجديد/);
  assert.equal(wizard.querySelector('.wizard__banner').hidden, false);
  assert.match(wizard.querySelector('.wizard__banner').textContent, /NQ-DEMO1/);
  assert.equal(wizard.querySelectorAll('.stepper__item button').length, 0, 'other steps are locked while rescheduling');
  if (wizard.querySelector('.is-selected').dataset.date === original.date) {
    assert.ok(!slots().some((input) => Number(input.value) === original.start), 'current time is not offered as a new time');
  }
  const target = slots()[1];
  target.click();
  next();
  assert.match(title(), /راجِع الموعد الجديد/);
  assert.match(wizard.querySelector('.review__row--old').textContent, /الموعد الحالي/);
  next();
  assert.match(title(), /تم تعديل موعدك/);
  const moved = stored().bookings.find((b) => b.ref === DEMO_LOOKUP.ref);
  assert.equal(moved.start, Number(target.value));
  assert.equal(moved.id, original.id);
  assert.equal(moved.revision, 1);
  assert.equal(wizard.querySelector('.wizard__banner').hidden, true);
  assert.equal(stored().bookings.filter((b) => b.ref === DEMO_LOOKUP.ref).length, 1);

  // Cancel, with a confirmation dialog (declined first, then accepted).
  buttonByText(card(), 'إلغاء الموعد').click();
  let dialog = document.querySelector('dialog');
  assert.ok(dialog.open);
  assert.match(dialog.textContent, /إلغاء الموعد؟/);
  assert.equal(document.activeElement.textContent, 'تراجع', 'the safe choice has focus');
  buttonByText(dialog, 'تراجع').click();
  await flush();
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(stored().bookings.find((b) => b.ref === DEMO_LOOKUP.ref).status, 'confirmed');

  buttonByText(card(), 'إلغاء الموعد').click();
  dialog = document.querySelector('dialog');
  buttonByText(dialog, 'نعم').click();
  await flush();
  assert.equal(stored().bookings.find((b) => b.ref === DEMO_LOOKUP.ref).status, 'cancelled');
  assert.match(card().textContent, /ملغي/);
  assert.equal(buttonByText(card(), 'تعديل الموعد'), null, 'a cancelled booking has no actions');
  assert.match(document.getElementById('toast-region').textContent, /أُلغي الموعد/);
});

test('reset: demo data is restored after confirmation', async () => {
  assert.ok(stored().bookings.some((b) => !b.seeded));
  document.querySelector('[data-action="reset-demo"]').click();
  buttonByText(document.querySelector('dialog'), 'إعادة الضبط').click();
  await flush();
  assert.ok(stored().bookings.every((b) => b.seeded));
  assert.equal(stored().bookings.find((b) => b.ref === DEMO_LOOKUP.ref).status, 'confirmed');
  assert.match(title(), /اختر الخدمة/);
  assert.equal(lookup.querySelector('.booking-card'), null);
});
