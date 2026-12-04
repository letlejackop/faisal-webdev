/**
 * UI smoke test for the clinic dashboard: boots the real admin.html + ES
 * modules on the fake DOM and exercises the PIN gate, schedule, list,
 * status changes, walk-in booking and blocked ranges.
 */

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { buttonByText, choose, flush, installDom, keydown, typeInto } from './helpers/fake-dom.mjs';

// Sunday 6 Dec 2026, 10:00 clinic time.
mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T07:00:00Z') });

const env = installDom(fileURLToPath(new URL('../admin.html', import.meta.url)));
const { document } = env;
await import('../js/admin/main.js');
const { STORAGE_KEY } = await import('../js/core/storage.js');
const { overlaps } = await import('../js/core/scheduling.js');

const $ = (id) => document.getElementById(id);
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY));
const dialog = () => document.querySelector('dialog');
const schedule = $('view-schedule');
const list = $('view-list');
const TODAY = '2026-12-06';

test('PIN gate: wrong code is refused, the demo code unlocks the dashboard', () => {
  assert.equal($('pin-screen').hidden, false);
  assert.equal($('admin-app').hidden, true);
  assert.match($('pin-screen').textContent, /رمز الدخول التجريبي: 1234/, 'the demo PIN is stated on screen');

  typeInto($('pin-input'), '0000');
  buttonByText($('pin-form'), 'دخول').click();
  assert.match($('pin-error').textContent, /الرمز غير صحيح/);
  assert.equal($('admin-app').hidden, true);

  typeInto($('pin-input'), '1234');
  buttonByText($('pin-form'), 'دخول').click();
  assert.equal($('pin-screen').hidden, true);
  assert.equal($('admin-app').hidden, false);
  assert.equal(sessionStorage.getItem('naqaa-booking-demo:admin'), '1');
  assert.equal($('admin-today').textContent, 'الأحد 6 ديسمبر 2026');
});

test('stats: four headline figures are rendered from the stored data', () => {
  const cards = $('stats').querySelectorAll('.stat');
  assert.equal(cards.length, 4);
  const text = $('stats').textContent;
  assert.match(text, /حجوزات هذا الأسبوع/);
  assert.match(text, /نسبة الإشغال/);
  assert.match(text, /نسبة عدم الحضور/);
  assert.match(text, /مواعيد اليوم/);
  const week = stored().bookings.filter((b) => b.status !== 'cancelled' && b.date >= '2026-12-06' && b.date <= '2026-12-12').length;
  assert.equal(cards[0].querySelector('.stat__value').textContent, String(week));
  assert.match(cards[1].querySelector('.stat__value').textContent, /^\d+%$/);
  assert.match(cards[2].querySelector('.stat__value').textContent, /^(\d+%|—)$/);
});

test('schedule: day view per doctor, week view per day', () => {
  const columns = () => schedule.querySelectorAll('.sched__col');
  assert.equal(columns().length, 5, 'one column per doctor');
  assert.equal(schedule.querySelector('.toolbar__label').textContent, 'الأحد 6 ديسمبر 2026');
  assert.equal(schedule.querySelectorAll('.sched__hour').length, 12);
  assert.equal(schedule.querySelectorAll('.sched__now').length, 5, 'now-line on today');

  const todays = stored().bookings.filter((b) => b.date === TODAY && b.status !== 'cancelled');
  assert.ok(todays.length > 0);
  assert.equal(schedule.querySelectorAll('.blk').filter((b) => b.dataset.booking).length, todays.length);
  const sample = schedule.querySelector(`[data-booking="${todays[0].id}"]`);
  assert.equal(sample.style.getPropertyValue('--start'), String(todays[0].start - 540));
  assert.equal(sample.style.getPropertyValue('--len'), String(todays[0].duration));
  assert.match(sample.getAttribute('aria-label'), new RegExp(todays[0].patient.name));
  // Khalid starts at 13:00 → his morning is shaded as off-duty.
  const khalid = columns().find((col) => col.dataset.doctor === 'dr-khalid');
  assert.equal(khalid.querySelector('.sched__off').style.getPropertyValue('--len'), '240');

  // Next day / today navigation keeps the same toolbar buttons (focus is not lost).
  const nextDay = schedule.querySelectorAll('.toolbar__nav button')[2];
  nextDay.focus();
  nextDay.click();
  assert.equal(schedule.querySelector('.toolbar__label').textContent, 'الاثنين 7 ديسمبر 2026');
  assert.equal(document.activeElement, nextDay);
  assert.equal(schedule.querySelectorAll('.sched__now').length, 0);
  buttonByText(schedule.querySelector('.toolbar__nav'), 'اليوم').click();

  // Friday shows the closed notice.
  const dateInput = schedule.querySelectorAll('input').find((input) => input.type === 'date');
  choose(dateInput, '2026-12-11');
  assert.equal(schedule.querySelector('.notice').hidden, false);
  assert.equal(schedule.querySelectorAll('.blk').length, 0);
  choose(dateInput, TODAY);
  assert.equal(schedule.querySelector('.notice').hidden, true);

  // Week view: 7 day columns for one doctor; "all doctors" is not offered.
  schedule.querySelector('[data-mode="week"]').click();
  assert.equal(columns().length, 7);
  assert.deepEqual(columns().map((col) => col.dataset.date), ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
  assert.equal(new Set(columns().map((col) => col.dataset.doctor)).size, 1);
  const doctorSelect = schedule.querySelector('select');
  assert.ok(!doctorSelect.querySelectorAll('option').some((option) => option.value === 'all'));
  assert.equal(schedule.querySelector('[data-mode="week"]').getAttribute('aria-pressed'), 'true');
  assert.equal(schedule.querySelector('[data-mode="day"]').getAttribute('aria-pressed'), 'false');
  assert.match(schedule.querySelector('.toolbar__label').textContent, /6 ديسمبر – 12 ديسمبر 2026/);
  choose(doctorSelect, 'dr-reem');
  const reemWeek = stored().bookings.filter((b) => b.doctorId === 'dr-reem' && b.status !== 'cancelled' && b.date >= '2026-12-06' && b.date <= '2026-12-12');
  assert.equal(schedule.querySelectorAll('.blk').filter((b) => b.dataset.booking).length, reemWeek.length);
  assert.ok(schedule.querySelectorAll('.blk--blocked').length >= 1, 'the seeded blocked range for this doctor is visible');

  schedule.querySelector('[data-mode="day"]').click();
  choose(schedule.querySelector('select'), 'all');
  assert.equal(columns().length, 5);
});

test('booking dialog: attendance is locked until the visit time', async () => {
  const future = stored().bookings.find((b) => b.date === TODAY && b.status === 'confirmed' && b.start > 600);
  schedule.querySelector(`[data-booking="${future.id}"]`).click();
  const radios = dialog().querySelectorAll('input');
  assert.deepEqual(radios.filter((r) => r.disabled).map((r) => r.value), ['attended', 'no_show']);
  assert.match(dialog().textContent, /بعد حلول وقت الموعد/);
  buttonByText(dialog(), 'إغلاق').click();
  await flush();
  assert.equal(stored().bookings.find((b) => b.id === future.id).status, 'confirmed');
});

test('booking dialog: status change from the grid, with focus returned', async () => {
  const target = stored().bookings.find((b) => b.date === TODAY && b.status === 'attended' && b.start <= 600);
  const block = schedule.querySelector(`[data-booking="${target.id}"]`);
  block.focus();
  block.click();
  assert.ok(dialog().open);
  assert.match(dialog().textContent, new RegExp(target.patient.name));
  assert.match(dialog().textContent, new RegExp(target.ref));

  const radios = dialog().querySelectorAll('input');
  assert.deepEqual(radios.map((r) => r.value), ['confirmed', 'attended', 'no_show', 'cancelled']);
  assert.ok(radios.every((r) => !r.disabled), 'a visit that has started can take any status');
  radios.find((r) => r.value === 'no_show').click();
  assert.equal(stored().bookings.find((b) => b.id === target.id).status, 'no_show');
  assert.match(dialog().querySelector('.dialog__feedback').textContent, /لم يحضر/);
  assert.match(dialog().querySelector('.status').textContent, /لم يحضر/);

  buttonByText(dialog(), 'إغلاق').click();
  await flush();
  assert.equal(dialog(), null);
  const refreshed = schedule.querySelector(`[data-booking="${target.id}"]`);
  assert.ok(refreshed.classList.contains('blk--no_show'), 'grid re-rendered with the new status');
  assert.equal(document.activeElement, refreshed, 'focus returns to the same booking');
});

test('list: search, filters and inline status control', async () => {
  $('tab-schedule').focus();
  keydown($('tab-schedule'), 'ArrowLeft');
  assert.equal($('tab-list').getAttribute('aria-selected'), 'true');
  assert.equal(document.activeElement, $('tab-list'));
  assert.equal(list.hidden, false);
  assert.equal(schedule.hidden, true);

  const rows = () => list.querySelectorAll('tbody tr');
  const upcoming = stored().bookings.filter((b) => b.date >= TODAY).length;
  assert.equal(rows().length, upcoming, 'default range: from today onwards');
  assert.match(list.querySelector('.list__count').textContent, new RegExp(`عدد النتائج: ${upcoming}`));

  const [search] = list.querySelectorAll('input');
  const [doctorSelect, statusSelect, rangeSelect] = list.querySelectorAll('.filters select');
  const someone = stored().bookings.find((b) => b.date >= TODAY);
  typeInto(search, someone.ref.toLowerCase());
  assert.equal(rows().length, 1);
  assert.match(rows()[0].textContent, new RegExp(someone.patient.name));
  assert.equal(document.activeElement, search, 'typing keeps focus in the search box');
  typeInto(search, 'لا يوجد اسم كهذا');
  assert.equal(rows().length, 0);
  assert.match(list.textContent, /لا توجد حجوزات تطابق/);
  typeInto(search, '');

  choose(doctorSelect, 'dr-sara');
  assert.ok(rows().length > 0 && rows().every((row) => row.textContent.includes('د. سارة العتيبي')));
  choose(statusSelect, 'cancelled');
  assert.equal(rows().length, stored().bookings.filter((b) => b.date >= TODAY && b.doctorId === 'dr-sara' && b.status === 'cancelled').length);
  choose(statusSelect, 'all');
  choose(doctorSelect, 'all');
  choose(rangeSelect, 'past');
  assert.equal(rows().length, stored().bookings.filter((b) => b.date < TODAY).length);
  choose(rangeSelect, 'all');
  assert.equal(rows().length, stored().bookings.length);
  buttonByText(list, 'مسح الفلاتر').click();
  assert.equal(rows().length, upcoming);

  // Inline status select writes through to storage.
  const target = stored().bookings.find((b) => b.date > TODAY && b.status === 'confirmed');
  const row = rows().find((r) => r.dataset.booking === target.id);
  const select = row.querySelector('.status-select');
  assert.equal(select.value, 'confirmed');
  assert.deepEqual(select.querySelectorAll('option').filter((o) => o.disabled).map((o) => o.value), ['attended', 'no_show'], 'attendance locked for a future visit');
  choose(select, 'cancelled');
  assert.equal(stored().bookings.find((b) => b.id === target.id).status, 'cancelled');
  assert.equal(select.dataset.status, 'cancelled');

  // Details dialog opens from the row and returns focus to it.
  const detailsButton = row.querySelector('button');
  detailsButton.focus();
  detailsButton.click();
  assert.match(dialog().textContent, new RegExp(target.ref));
  dialog().querySelectorAll('input').find((r) => r.value === 'confirmed').click();
  assert.equal(stored().bookings.find((b) => b.id === target.id).status, 'confirmed', 're-activated: the slot was still free');
  buttonByText(dialog(), 'إغلاق').click();
  await flush();
  assert.equal(document.activeElement.dataset.open, target.id);

  $('tab-schedule').click();
  assert.equal(schedule.hidden, false);
});

test('walk-in: reception adds a booking that lands in the grid', async () => {
  $('btn-walkin').click();
  const form = dialog().querySelector('form');
  const [serviceSelect, doctorSelect, timeSelect] = form.querySelectorAll('select');
  assert.equal(form.querySelectorAll('select').length, 3);

  // Doctors follow the chosen service.
  choose(serviceSelect, 'deep-facial');
  assert.deepEqual(doctorSelect.querySelectorAll('option').map((o) => o.value), ['dr-reem']);
  choose(serviceSelect, 'dental-checkup');
  assert.deepEqual(doctorSelect.querySelectorAll('option').map((o) => o.value), ['dr-sara', 'dr-khalid']);
  assert.ok(timeSelect.querySelectorAll('option').length > 0);
  assert.ok(Number(timeSelect.value) >= 600 - 20, 'only current / future times today (with the walk-in grace)');

  // Name is required; the mobile is optional but validated when present.
  buttonByText(form, 'حفظ الحجز').click();
  assert.match($('wi-name-error').textContent, /الاسم/);
  typeInto($('wi-name'), 'سلطان المطيري');
  typeInto($('wi-mobile'), '123');
  buttonByText(form, 'حفظ الحجز').click();
  assert.match($('wi-mobile-error').textContent, /05/);
  typeInto($('wi-mobile'), '');

  const start = Number(timeSelect.value);
  const before = stored().bookings.length;
  buttonByText(form, 'حفظ الحجز').click();
  await flush();
  assert.equal(dialog(), null);
  const created = stored().bookings.find((b) => b.patient.name === 'سلطان المطيري');
  assert.equal(stored().bookings.length, before + 1);
  assert.equal(created.source, 'walkin');
  assert.equal(created.date, TODAY);
  assert.equal(created.start, start);
  assert.equal(created.doctorId, 'dr-sara');
  assert.ok(schedule.querySelector(`[data-booking="${created.id}"]`), 'new block is on the grid');
  assert.match($('toast-region').textContent, /سلطان المطيري/);

  // The same time is no longer offered for that doctor.
  $('btn-walkin').click();
  const again = dialog().querySelector('form');
  choose(again.querySelectorAll('select')[0], 'dental-checkup');
  assert.ok(!again.querySelectorAll('select')[2].querySelectorAll('option').some((o) => Number(o.value) === start));
  buttonByText(again, 'تراجع').click();
  await flush();
});

test('walk-in: opens on a doctor with free times and never on a closed day', async () => {
  const doctorFilter = schedule.querySelector('select');
  const dateFilter = schedule.querySelectorAll('input').find((input) => input.type === 'date');

  // Dr. Noura does not work on Sundays → the dialog falls back to a doctor who has free times today.
  choose(doctorFilter, 'dr-noura');
  $('btn-walkin').click();
  let form = dialog().querySelector('form');
  assert.notEqual($('wi-doctor').value, 'dr-noura');
  assert.equal($('wi-date').value, TODAY);
  assert.equal($('wi-time').disabled, false);
  assert.ok(form.querySelectorAll('select')[2].querySelectorAll('option').length > 0);
  buttonByText(form, 'تراجع').click();
  await flush();

  // Friday is closed → the dialog opens on Saturday.
  choose(doctorFilter, 'all');
  choose(dateFilter, '2026-12-11');
  $('btn-walkin').click();
  form = dialog().querySelector('form');
  assert.equal($('wi-date').value, '2026-12-12');
  assert.equal($('wi-time').disabled, false);
  buttonByText(form, 'تراجع').click();
  await flush();
  choose(dateFilter, TODAY);
});

test('blocked time: refused over bookings, saved otherwise, removable', async () => {
  const busy = stored().bookings.find((b) => b.date === TODAY && b.status !== 'cancelled' && b.doctorId === 'dr-sara');
  $('btn-block').click();
  let form = dialog().querySelector('form');
  let [doctorSelect, fromSelect, toSelect] = form.querySelectorAll('select');
  choose(doctorSelect, 'dr-sara');
  const from = busy.start - (busy.start % 30);
  choose(fromSelect, String(from));
  choose(toSelect, String(from + 60));
  buttonByText(form, 'حجب الوقت').click();
  assert.match(form.querySelector('.dialog__feedback').textContent, /قائمة/);
  assert.equal(stored().blocks.filter((k) => !k.seeded).length, 0);

  // Moving the start past the end pushes the end forward…
  choose(fromSelect, String(from + 120));
  assert.equal(toSelect.value, String(from + 180));
  // …and an explicitly reversed range is rejected.
  choose(toSelect, String(from + 60));
  buttonByText(form, 'حجب الوقت').click();
  assert.match(form.querySelector('.dialog__feedback').textContent, /بعد وقت البداية/);

  // A free hour for Dr. Noura tomorrow (she works Mon 16:00–19:00).
  choose(doctorSelect, 'dr-noura');
  typeInto($('bl-date'), '2026-12-07');
  const clash = (start) => stored().bookings.some((b) => b.doctorId === 'dr-noura' && b.date === '2026-12-07' && b.status !== 'cancelled' && overlaps(start, start + 30, b.start, b.start + b.duration));
  const free = [960, 990, 1020, 1050, 1080, 1110].find((start) => !clash(start));
  choose(fromSelect, String(free));
  choose(toSelect, String(free + 30));
  typeInto($('bl-reason'), 'استراحة');
  buttonByText(form, 'حجب الوقت').click();
  await flush();
  assert.equal(dialog(), null);
  const block = stored().blocks.find((k) => !k.seeded);
  assert.deepEqual({ doctorId: block.doctorId, date: block.date, start: block.start, end: block.end, reason: block.reason },
    { doctorId: 'dr-noura', date: '2026-12-07', start: free, end: free + 30, reason: 'استراحة' });

  // It shows on the grid; opening it allows removal.
  choose(schedule.querySelectorAll('input').find((input) => input.type === 'date'), '2026-12-07');
  const node = schedule.querySelector(`[data-block="${block.id}"]`);
  assert.ok(node);
  node.click();
  assert.match(dialog().textContent, /استراحة/);
  buttonByText(dialog(), 'إزالة الحجب').click();
  await flush();
  assert.equal(stored().blocks.some((k) => k.id === block.id), false);
  assert.equal(schedule.querySelector(`[data-block="${block.id}"]`), null);

  [form, doctorSelect, fromSelect, toSelect] = [null, null, null, null];
});

test('live update, reset and lock', async () => {
  // A booking made in another tab appears after the storage event.
  const state = stored();
  state.bookings.push({
    id: 'from-patient-tab', ref: 'NQ-LIVE1', serviceId: 'derma-consult', doctorId: 'dr-fahad', date: '2026-12-07', start: 19 * 60, duration: 30,
    status: 'confirmed', patient: { name: 'حجز من تبويب آخر', mobile: '0500000177' }, notes: '', reminder: 'sms', source: 'online',
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  env.fireStorage(STORAGE_KEY);
  assert.ok(schedule.querySelector('[data-booking="from-patient-tab"]'));

  // An update that arrives while a dialog is open is applied when the dialog closes.
  $('btn-block').click();
  const later = stored();
  later.bookings.push({
    id: 'while-dialog', ref: 'NQ-LIVE2', serviceId: 'derma-consult', doctorId: 'dr-fahad', date: '2026-12-07', start: 20 * 60 + 30, duration: 30,
    status: 'confirmed', patient: { name: 'حجز أثناء نافذة مفتوحة', mobile: '0500000178' }, notes: '', reminder: 'sms', source: 'online',
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(later));
  env.fireStorage(STORAGE_KEY);
  assert.equal(schedule.querySelector('[data-booking="while-dialog"]'), null, 'not applied under an open dialog');
  buttonByText(dialog(), 'تراجع').click();
  await flush();
  assert.ok(schedule.querySelector('[data-booking="while-dialog"]'), 'applied once the dialog closed');

  document.querySelectorAll('[data-action="reset-demo"]')[0].click();
  buttonByText(dialog(), 'إعادة الضبط').click();
  await flush();
  assert.ok(stored().bookings.every((b) => b.seeded));
  assert.equal(schedule.querySelector('.toolbar__label').textContent, 'الأحد 6 ديسمبر 2026');

  $('lock-btn').click();
  assert.equal($('admin-app').hidden, true);
  assert.equal($('pin-screen').hidden, false);
  assert.equal(sessionStorage.getItem('naqaa-booking-demo:admin'), null);
});
