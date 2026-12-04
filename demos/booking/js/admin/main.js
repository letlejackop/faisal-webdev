/**
 * Clinic dashboard entry point: demo PIN gate, statistics, schedule / list
 * tabs and the dialogs that change bookings.
 *
 * There is deliberately no real authentication — this is a front-end demo and
 * the PIN is printed on the screen.
 */

import { CLINIC, DOCTORS } from '../core/catalog.js';
import { addDays, formatDateLong, formatDateShort, weekdayOf } from '../core/time.js';
import { formatPercent } from '../core/text.js';
import { computeStats } from '../core/stats.js';
import { STORAGE_KEY } from '../core/storage.js';
import { createStore } from '../core/store.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/components.js';
import { confirmDialog, toast } from '../ui/feedback.js';
import { openBlockDetailsDialog, openBlockDialog, openBookingDialog, openWalkInDialog } from './dialogs.js';
import { createList } from './list.js';
import { createSchedule } from './schedule.js';

const DEMO_PIN = '1234';
const SESSION_KEY = 'naqaa-booking-demo:admin';

const store = createStore();
const $ = (id) => document.getElementById(id);

/* ---------- demo PIN gate ---------- */

const session = {
  get unlocked() {
    try {
      return window.sessionStorage.getItem(SESSION_KEY) === '1';
    } catch {
      return false;
    }
  },
  set unlocked(value) {
    try {
      if (value) window.sessionStorage.setItem(SESSION_KEY, '1');
      else window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* sessionStorage unavailable: the gate simply shows again on reload */
    }
  },
};

const pinScreen = $('pin-screen');
const app = $('admin-app');
const pinInput = $('pin-input');
const pinError = $('pin-error');
let started = false;

function showApp() {
  pinScreen.hidden = true;
  app.hidden = false;
  if (!started) {
    started = true;
    startDashboard();
  } else {
    refresh();
  }
}

function showPin() {
  app.hidden = true;
  pinScreen.hidden = false;
  pinInput.value = '';
  pinError.textContent = '';
  pinInput.focus();
}

$('pin-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (pinInput.value.trim() === DEMO_PIN) {
    session.unlocked = true;
    showApp();
    $('admin-title').focus();
  } else {
    pinError.textContent = `الرمز غير صحيح. رمز الدخول التجريبي هو ${DEMO_PIN}.`;
    pinInput.setAttribute('aria-invalid', 'true');
    pinInput.select();
  }
});

$('lock-btn').addEventListener('click', () => {
  session.unlocked = false;
  showPin();
});

/* ---------- dashboard ---------- */

/** Today, or the next working day when the clinic is closed today (so the grid is never empty on arrival). */
function firstWorkingDay() {
  let date = store.now().date;
  for (let i = 0; i < 7 && CLINIC.closedWeekdays.includes(weekdayOf(date)); i++) date = addDays(date, 1);
  return date;
}

const ui = {
  view: 'schedule',
  mode: 'day',
  date: firstWorkingDay(),
  doctorId: 'all',
  filters: { query: '', doctorId: 'all', status: 'all', range: 'upcoming', date: '' },
};
// On narrow screens one doctor per day reads better than five squeezed columns.
if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches) ui.doctorId = DOCTORS[0].id;

let schedule;
let list;

function renderStats() {
  const snap = store.getSnapshot();
  const stats = computeStats({ bookings: snap.bookings, blocks: snap.blocks, doctors: DOCTORS, clinic: CLINIC, now: snap.now });
  const hours = (minutes) => Math.round(minutes / 60);

  const card = ({ iconName, label, value, sub, meter }) => h('article', { class: 'stat' },
    h('div', { class: 'stat__icon' }, icon(iconName)),
    h('div', { class: 'stat__body' },
      h('p', { class: 'stat__label' }, label),
      h('p', { class: 'stat__value' }, value),
      meter === undefined || meter === null
        ? null
        : h('div', { class: 'meter', 'aria-hidden': 'true' }, h('span', { class: 'meter__fill', style: { '--value': `${Math.round(meter * 100)}%` } })),
      h('p', { class: 'stat__sub' }, sub)));

  $('stats').replaceChildren(
    card({
      iconName: 'calendar',
      label: 'حجوزات هذا الأسبوع',
      value: String(stats.weekCount),
      sub: `${formatDateShort(stats.week.start)} – ${formatDateShort(stats.week.end)}`,
    }),
    card({
      iconName: 'gauge',
      label: 'نسبة الإشغال',
      value: stats.utilisation.ratio === null ? '—' : formatPercent(stats.utilisation.ratio),
      sub: `${hours(stats.utilisation.bookedMinutes)} من ${hours(stats.utilisation.capacityMinutes)} ساعة عمل هذا الأسبوع`,
      meter: stats.utilisation.ratio,
    }),
    card({
      iconName: 'userX',
      label: 'نسبة عدم الحضور',
      value: stats.noShow.ratio === null ? '—' : formatPercent(stats.noShow.ratio),
      sub: stats.noShow.total === 0 ? 'لا زيارات مكتملة بعد' : `${stats.noShow.missed} من ${stats.noShow.total} زيارة خلال 30 يومًا`,
    }),
    card({
      iconName: 'clock',
      label: 'مواعيد اليوم',
      value: String(stats.todayCount),
      sub: CLINIC.closedWeekdays.includes(weekdayOf(snap.now.date)) ? 'العيادة مغلقة اليوم' : `المتبقي منها: ${stats.todayRemaining}`,
    }),
  );
  $('admin-today').textContent = formatDateLong(snap.now.date);
}

/** Re-renders everything that depends on stored data. */
function refresh() {
  renderStats();
  if (ui.view === 'schedule') schedule.update();
  else list.update();
}

/** Returns focus to the booking that opened a dialog (or to the tab if it is no longer listed). */
function focusBooking(id) {
  const found = ui.view === 'schedule' ? schedule.focusBooking(id) : list.focusBooking(id);
  if (!found) $(`tab-${ui.view}`).focus();
}

const actions = {
  openBooking(id) {
    let changed = false;
    openBookingDialog({
      store,
      bookingId: id,
      onChanged: () => { changed = true; },
      onClose: () => {
        if (changed) refresh();
        focusBooking(id);
      },
    });
  },
  /** Inline status change from the list; the list keeps its own row in sync. */
  setStatus(id, status) {
    const outcome = store.setStatus(id, status);
    if (outcome.ok) {
      renderStats();
      toast('حُدّثت حالة الحجز.');
    } else {
      toast(outcome.reason === 'conflict'
        ? 'لا يمكن إعادة تفعيل الحجز: وقته حُجز لمراجع آخر.'
        : outcome.reason === 'patient_conflict'
          ? 'لهذا الرقم موعد آخر في الوقت نفسه.'
          : outcome.reason === 'not_started'
            ? 'لم يحن وقت الموعد بعد، لذا لا يمكن تسجيل الحضور أو الغياب.'
            : 'تعذّر تحديث الحالة.', { tone: 'error' });
    }
    return outcome;
  },
  openBlock(block) {
    openBlockDetailsDialog({
      store,
      block,
      onRemoved: () => {
        refresh();
        toast('أُزيل الحجب وأصبح الوقت متاحًا للحجز.');
      },
    });
  },
  createAt(preset) {
    openWalkIn(preset);
  },
};

function openWalkIn(preset = {}) {
  openWalkInDialog({
    store,
    preset,
    onSaved: (booking) => {
      refresh();
      toast(`سُجّل الحجز الحضوري باسم ${booking.patient.name}.`);
    },
  });
}

function setView(view, { focusTab = false } = {}) {
  ui.view = view;
  for (const name of ['schedule', 'list']) {
    const tab = $(`tab-${name}`);
    const selected = name === view;
    tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    tab.tabIndex = selected ? 0 : -1;
    $(`view-${name}`).hidden = !selected;
    if (selected && focusTab) tab.focus();
  }
  refresh();
}

function startDashboard() {
  schedule = createSchedule({ host: $('view-schedule'), store, ui, actions });
  list = createList({ host: $('view-list'), store, filters: ui.filters, actions });

  for (const name of ['schedule', 'list']) {
    $(`tab-${name}`).addEventListener('click', () => setView(name));
  }
  // Tabs follow the WAI-ARIA pattern: arrow keys move between them.
  $('view-tabs').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'schedule' : event.key === 'End' ? 'list' : ui.view === 'schedule' ? 'list' : 'schedule';
    setView(next, { focusTab: true });
  });

  $('btn-walkin').addEventListener('click', () => openWalkIn({
    date: ui.view === 'schedule' ? ui.date : undefined,
    doctorId: ui.view === 'schedule' && ui.doctorId !== 'all' ? ui.doctorId : undefined,
  }));
  $('btn-block').addEventListener('click', () => openBlockDialog({
    store,
    preset: {
      date: ui.view === 'schedule' ? ui.date : undefined,
      doctorId: ui.view === 'schedule' && ui.doctorId !== 'all' ? ui.doctorId : undefined,
    },
    onSaved: () => {
      refresh();
      toast('حُجب الوقت ولن يظهر للمرضى.');
    },
  }));

  for (const button of document.querySelectorAll('[data-action="reset-demo"]')) {
    button.addEventListener('click', async () => {
      const confirmed = await confirmDialog({
        title: 'إعادة ضبط بيانات العرض؟',
        message: 'ستُحذف كل الحجوزات والأوقات المحجوبة التي أُضيفت في هذا المتصفح وتعود البيانات التجريبية الأصلية.',
        confirmLabel: 'إعادة الضبط',
        cancelLabel: 'تراجع',
        danger: true,
      });
      if (!confirmed) return;
      store.reset();
      ui.date = firstWorkingDay();
      refresh();
      toast('أُعيد ضبط بيانات العرض.');
    });
  }

  // Live updates: a booking made on the patient page (another tab) appears here.
  // While a dialog is open the update waits, and is applied once that dialog closes.
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    if (app.hidden) return;
    const openDialogEl = document.querySelector('dialog[open]');
    if (openDialogEl) {
      if (openDialogEl.dataset.refreshOnClose) return;
      openDialogEl.dataset.refreshOnClose = '1';
      openDialogEl.addEventListener('close', () => {
        if (app.hidden) return;
        // Re-rendering replaces the grid / list nodes, so keep focus on the same booking.
        const focused = document.activeElement;
        const id = focused?.dataset?.booking ?? focused?.dataset?.open;
        refresh();
        if (id) focusBooking(id);
      }, { once: true });
      return;
    }
    refresh();
  });
  setInterval(() => {
    if (!app.hidden && ui.view === 'schedule') schedule.tick();
  }, 60_000);

  setView('schedule');

  if (!store.persistent) {
    toast('تعذّر استخدام تخزين المتصفح، لذلك ستبقى بيانات التجربة حتى إغلاق الصفحة فقط.', { tone: 'info', duration: 7000 });
  }
}

if (session.unlocked) showApp();
else showPin();
