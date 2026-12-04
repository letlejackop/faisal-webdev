/**
 * Reception schedule: a time grid with booking blocks.
 *   - Day view  → one column per doctor (or a single doctor)
 *   - Week view → one doctor, one column per day (Sunday → Saturday)
 *
 * The toolbar is built once and only its state is updated, so keyboard focus
 * survives navigation; the grid itself is re-rendered from a fresh snapshot.
 */

import { CLINIC, DOCTORS, STATUS_LABELS, getDoctor, getService } from '../core/catalog.js';
import {
  WEEKDAYS, addDays, formatDateLong, formatDateShort, formatTime12, formatTimeRange, isValidDateStr,
  parseDateStr, weekDates, weekdayOf,
} from '../core/time.js';
import { APPOINTMENT_FORMS, arPlural } from '../core/text.js';
import { dateStatus, occupiesSlot, offRanges } from '../core/scheduling.js';
import { h } from '../ui/dom.js';
import { avatar, icon } from '../ui/components.js';

const PX_PER_MINUTE = 1.2; // 72px per hour
const CLICK_STEP = 15;

/**
 * @param {object} options
 * @param {HTMLElement} options.host
 * @param {object} options.store
 * @param {{mode: 'day'|'week', date: string, doctorId: string}} options.ui   shared, mutable view state
 * @param {object} options.actions  { openBooking(id), openBlock(block), createAt({doctorId, date, start}) }
 */
export function createSchedule({ host, store, ui, actions }) {
  const dayLength = CLINIC.dayEnd - CLINIC.dayStart;

  /* ----- toolbar (persistent) ----- */

  const label = h('h2', { class: 'toolbar__label', 'aria-live': 'polite' });
  const todayTag = h('span', { class: 'tag tag--accent', hidden: true }, 'اليوم');
  const prevButton = h('button', { type: 'button', class: 'icon-btn icon-btn--bordered', onClick: () => step(-1) }, icon('chevronRight'));
  const nextButton = h('button', { type: 'button', class: 'icon-btn icon-btn--bordered', onClick: () => step(1) }, icon('chevronLeft'));
  const todayButton = h('button', {
    type: 'button',
    class: 'btn btn--secondary btn--sm',
    onClick: () => {
      ui.date = store.now().date;
      update();
    },
  }, 'اليوم');
  const dateInput = h('input', {
    class: 'input input--sm',
    type: 'date',
    'aria-label': 'الانتقال إلى تاريخ',
    onChange: () => {
      if (isValidDateStr(dateInput.value)) {
        ui.date = dateInput.value;
        update();
      }
    },
  });

  const modeButton = (mode, text, iconName) => h('button', {
    type: 'button',
    class: 'segmented__btn',
    dataset: { mode },
    onClick: () => {
      ui.mode = mode;
      if (mode === 'week' && ui.doctorId === 'all') ui.doctorId = DOCTORS[0].id;
      update();
    },
  }, icon(iconName), h('span', null, text));
  const modeButtons = [modeButton('day', 'يوم', 'columns'), modeButton('week', 'أسبوع', 'calendar')];

  const doctorSelect = h('select', {
    class: 'input input--sm',
    'aria-label': 'الطبيب',
    onChange: () => {
      ui.doctorId = doctorSelect.value;
      update();
    },
  });

  const closedNote = h('p', { class: 'notice notice--info', hidden: true }, icon('info'), h('span', null, 'العيادة مغلقة يوم الجمعة.'));
  const gridHost = h('div', { class: 'sched-host' });

  host.replaceChildren(
    h('div', { class: 'toolbar' },
      h('div', { class: 'toolbar__nav' }, prevButton, todayButton, nextButton),
      h('div', { class: 'toolbar__title' }, label, todayTag),
      h('div', { class: 'toolbar__filters' },
        dateInput,
        h('div', { class: 'segmented', role: 'group', 'aria-label': 'نطاق العرض' }, modeButtons),
        doctorSelect)),
    closedNote,
    gridHost,
    h('ul', { class: 'sched-legend', 'aria-label': 'دليل الألوان' },
      h('li', null, h('span', { class: 'sched-legend__swatch blk--confirmed' }), STATUS_LABELS.confirmed),
      h('li', null, h('span', { class: 'sched-legend__swatch blk--attended' }), STATUS_LABELS.attended),
      h('li', null, h('span', { class: 'sched-legend__swatch blk--no_show' }), STATUS_LABELS.no_show),
      h('li', null, h('span', { class: 'sched-legend__swatch blk--blocked' }), 'وقت محجوب'),
      h('li', null, h('span', { class: 'sched-legend__swatch sched-legend__swatch--off' }), 'خارج الدوام')),
  );

  function step(direction) {
    ui.date = addDays(ui.date, direction * (ui.mode === 'week' ? 7 : 1));
    update();
  }

  /* ----- grid ----- */

  const blockStyle = (start, length) => ({ '--start': start - CLINIC.dayStart, '--len': length });

  function bookingBlock(booking) {
    const service = getService(booking.serviceId);
    const serviceName = service ? service.name : '';
    return h('button', {
      type: 'button',
      class: `blk blk--${booking.status}${booking.duration < 45 ? ' blk--compact' : ''}`,
      style: blockStyle(booking.start, booking.duration),
      dataset: { booking: booking.id },
      'aria-label': `${formatTime12(booking.start)}، ${booking.patient.name}، ${serviceName}، ${STATUS_LABELS[booking.status]}`,
      onClick: () => actions.openBooking(booking.id),
    },
    h('span', { class: 'blk__title' }, booking.patient.name),
    h('span', { class: 'blk__meta' }, `${formatTime12(booking.start)} · ${serviceName}`));
  }

  function blockedBlock(block) {
    return h('button', {
      type: 'button',
      class: `blk blk--blocked${block.end - block.start < 45 ? ' blk--compact' : ''}`,
      style: blockStyle(block.start, block.end - block.start),
      dataset: { block: block.id },
      'aria-label': `وقت محجوب، ${formatTimeRange(block.start, block.end)}، ${block.reason}`,
      onClick: () => actions.openBlock(block),
    },
    h('span', { class: 'blk__title' }, block.reason),
    h('span', { class: 'blk__meta' }, formatTimeRange(block.start, block.end)));
  }

  function column({ doctor, date }, snap) {
    const bookings = snap.bookings.filter((b) => b.doctorId === doctor.id && b.date === date && occupiesSlot(b));
    const blocks = snap.blocks.filter((b) => b.doctorId === doctor.id && b.date === date);
    const showNow = date === snap.now.date && snap.now.minutes >= CLINIC.dayStart && snap.now.minutes <= CLINIC.dayEnd;

    // Past, closed and out-of-window days are read-only: no click-to-book there.
    const bookable = dateStatus(date, snap.now.date, CLINIC) === 'open';

    const col = h('div', { class: `sched__col${bookable ? '' : ' sched__col--locked'}`, dataset: { doctor: doctor.id, date } },
      offRanges(doctor, date, CLINIC).map(([from, to]) => h('div', { class: 'sched__off', style: blockStyle(from, to - from) })),
      blocks.map(blockedBlock),
      bookings.map(bookingBlock),
      showNow ? h('div', { class: 'sched__now', style: { '--at': snap.now.minutes - CLINIC.dayStart } }) : null);

    // Pointer shortcut: clicking an empty spot starts a walk-in booking at that time.
    col.addEventListener('click', (event) => {
      if (!bookable || event.target !== col) return;
      const minutes = Math.floor(event.offsetY / PX_PER_MINUTE / CLICK_STEP) * CLICK_STEP;
      actions.createAt({ doctorId: doctor.id, date, start: CLINIC.dayStart + Math.max(0, Math.min(minutes, dayLength - CLICK_STEP)) });
    });
    return col;
  }

  function columnHead(item, snap) {
    const count = snap.bookings.filter((b) => b.doctorId === item.doctor.id && b.date === item.date && occupiesSlot(b)).length;
    const countText = count === 0 ? 'لا مواعيد' : arPlural(count, APPOINTMENT_FORMS);
    if (ui.mode === 'day') {
      return h('div', { class: 'sched__colhead' },
        avatar(item.doctor, 'avatar--sm'),
        h('div', { class: 'sched__colhead-text' }, h('strong', null, item.doctor.name), h('span', null, countText)));
    }
    const isClosed = CLINIC.closedWeekdays.includes(weekdayOf(item.date));
    return h('div', { class: `sched__colhead sched__colhead--day${item.date === snap.now.date ? ' is-today' : ''}` },
      h('div', { class: 'sched__colhead-text' },
        h('strong', null, `${WEEKDAYS[weekdayOf(item.date)]} ${parseDateStr(item.date).d}`),
        h('span', null, isClosed ? 'مغلق' : countText)));
  }

  function renderGrid(snap) {
    let columns;
    if (ui.mode === 'day') {
      const doctors = ui.doctorId === 'all' ? DOCTORS : [getDoctor(ui.doctorId)].filter(Boolean);
      columns = doctors.map((doctor) => ({ doctor, date: ui.date }));
    } else {
      const doctor = getDoctor(ui.doctorId) ?? DOCTORS[0];
      columns = weekDates(ui.date).map((date) => ({ doctor, date }));
    }

    const hours = [];
    for (let minutes = CLINIC.dayStart; minutes < CLINIC.dayEnd; minutes += 60) {
      hours.push(h('span', { class: 'sched__hour', style: { '--at': minutes - CLINIC.dayStart } }, formatTime12(minutes)));
    }

    gridHost.replaceChildren(h('div', {
      class: `sched sched--${ui.mode}`,
      style: { '--cols': columns.length, '--minutes': dayLength, '--ppm': `${PX_PER_MINUTE}px` },
    },
    h('div', { class: 'sched__scroll', tabIndex: 0, role: 'group', 'aria-label': 'شبكة المواعيد — مرّر لعرض بقية اليوم' },
      h('div', { class: 'sched__head' },
        h('div', { class: 'sched__corner', 'aria-hidden': 'true' }, icon('clock')),
        columns.map((item) => columnHead(item, snap))),
      h('div', { class: 'sched__body' },
        h('div', { class: 'sched__axis', 'aria-hidden': 'true' }, hours),
        columns.map((item) => column(item, snap))))));
  }

  function update() {
    const snap = store.getSnapshot();
    const week = weekDates(ui.date);

    // toolbar state
    if (ui.mode === 'day') {
      label.textContent = formatDateLong(ui.date);
      todayTag.hidden = ui.date !== snap.now.date;
    } else {
      label.textContent = `${formatDateShort(week[0])} – ${formatDateShort(week[6])} ${parseDateStr(week[6]).y}`;
      todayTag.hidden = true;
    }
    prevButton.setAttribute('aria-label', ui.mode === 'week' ? 'الأسبوع السابق' : 'اليوم السابق');
    nextButton.setAttribute('aria-label', ui.mode === 'week' ? 'الأسبوع التالي' : 'اليوم التالي');
    dateInput.value = ui.date;
    for (const button of modeButtons) {
      button.setAttribute('aria-pressed', button.dataset.mode === ui.mode ? 'true' : 'false');
    }
    const options = [
      ...(ui.mode === 'day' ? [{ value: 'all', label: 'كل الأطباء' }] : []),
      ...DOCTORS.map((doctor) => ({ value: doctor.id, label: doctor.name })),
    ];
    doctorSelect.replaceChildren(...options.map((option) => h('option', { value: option.value }, option.label)));
    doctorSelect.value = ui.doctorId;

    closedNote.hidden = !(ui.mode === 'day' && CLINIC.closedWeekdays.includes(weekdayOf(ui.date)));
    renderGrid(snap);
  }

  return {
    update,
    /** Moves the "now" line without re-rendering (keeps focus where it is). */
    tick() {
      const now = store.now();
      for (const line of gridHost.querySelectorAll('.sched__now')) {
        line.style.setProperty('--at', String(now.minutes - CLINIC.dayStart));
      }
    },
    focusBooking(id) {
      const node = gridHost.querySelector(`[data-booking="${id}"]`);
      if (node) node.focus();
      return Boolean(node);
    },
  };
}
