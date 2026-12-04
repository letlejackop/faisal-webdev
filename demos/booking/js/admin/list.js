/**
 * Reception list view: searchable, filterable table of bookings with an
 * inline status control. Filters are built once (so typing keeps focus) and
 * only the rows are re-rendered.
 */

import { DOCTORS, SOURCE_LABELS, STATUS_LABELS, getDoctor, getService } from '../core/catalog.js';
import { formatDateMedium, formatTimeRange, isValidDateStr } from '../core/time.js';
import { STATUSES, hasStarted } from '../core/scheduling.js';
import { filterBookings } from '../core/stats.js';
import { h } from '../ui/dom.js';
import { icon, ltr } from '../ui/components.js';

const RANGE_OPTIONS = [
  { value: 'upcoming', label: 'القادمة (من اليوم)' },
  { value: 'today', label: 'اليوم' },
  { value: 'week', label: 'هذا الأسبوع' },
  { value: 'past', label: 'السابقة' },
  { value: 'all', label: 'كل الحجوزات' },
];

/**
 * @param {object} options
 * @param {HTMLElement} options.host
 * @param {object} options.store
 * @param {{query: string, doctorId: string, status: string, range: string, date: string}} options.filters  shared, mutable
 * @param {object} options.actions  { openBooking(id), setStatus(id, status) → {ok, reason} }
 */
export function createList({ host, store, filters, actions }) {
  const optionNodes = (options) => options.map((option) => h('option', { value: option.value }, option.label));
  const control = (labelText, input) => h('label', { class: 'filter' }, h('span', { class: 'filter__label' }, labelText), input);

  const searchInput = h('input', {
    class: 'input input--sm',
    type: 'search',
    placeholder: 'اسم المراجع، الجوال أو المرجع',
    autocomplete: 'off',
    value: filters.query,
    onInput: () => {
      filters.query = searchInput.value;
      update();
    },
  });
  const doctorSelect = h('select', {
    class: 'input input--sm',
    value: filters.doctorId,
    onChange: () => {
      filters.doctorId = doctorSelect.value;
      update();
    },
  }, optionNodes([{ value: 'all', label: 'كل الأطباء' }, ...DOCTORS.map((doctor) => ({ value: doctor.id, label: doctor.name }))]));
  const statusSelect = h('select', {
    class: 'input input--sm',
    value: filters.status,
    onChange: () => {
      filters.status = statusSelect.value;
      update();
    },
  }, optionNodes([{ value: 'all', label: 'كل الحالات' }, ...STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] }))]));
  const rangeSelect = h('select', {
    class: 'input input--sm',
    value: filters.range,
    onChange: () => {
      filters.range = rangeSelect.value;
      filters.date = '';
      dateInput.value = '';
      update();
    },
  }, optionNodes(RANGE_OPTIONS));
  const dateInput = h('input', {
    class: 'input input--sm',
    type: 'date',
    value: filters.date,
    onChange: () => {
      filters.date = isValidDateStr(dateInput.value) ? dateInput.value : '';
      update();
    },
  });
  const clearButton = h('button', {
    type: 'button',
    class: 'btn btn--ghost btn--sm',
    onClick: () => {
      Object.assign(filters, { query: '', doctorId: 'all', status: 'all', range: 'upcoming', date: '' });
      searchInput.value = '';
      doctorSelect.value = 'all';
      statusSelect.value = 'all';
      rangeSelect.value = 'upcoming';
      dateInput.value = '';
      update();
    },
  }, 'مسح الفلاتر');

  const count = h('p', { class: 'list__count', role: 'status' });
  const resultsHost = h('div', { class: 'list__results' });

  host.replaceChildren(
    h('div', { class: 'filters', role: 'search', 'aria-label': 'تصفية الحجوزات' },
      h('label', { class: 'filter filter--search' },
        h('span', { class: 'filter__label' }, 'بحث'),
        h('span', { class: 'search-box' }, icon('search'), searchInput)),
      control('الطبيب', doctorSelect),
      control('الحالة', statusSelect),
      control('الفترة', rangeSelect),
      control('يوم محدد', dateInput),
      clearButton),
    count,
    resultsHost,
  );

  function statusControl(booking, now) {
    // Attendance is recorded only once the visit's time has arrived.
    const locked = (status) => !hasStarted(booking, now) && (status === 'attended' || status === 'no_show') && status !== booking.status;
    const select = h('select', {
      class: 'status-select',
      dataset: { status: booking.status },
      'aria-label': `حالة حجز ${booking.patient.name}`,
      value: booking.status,
    }, STATUSES.map((status) => h('option', { value: status, disabled: locked(status) },
      locked(status) ? `${STATUS_LABELS[status]} (بعد حلول الموعد)` : STATUS_LABELS[status])));
    select.addEventListener('change', () => {
      const outcome = actions.setStatus(booking.id, select.value);
      if (outcome.ok) select.dataset.status = select.value;
      else select.value = booking.status; // revert; the caller explains why
    });
    return select;
  }

  function row(booking, now) {
    const service = getService(booking.serviceId);
    const doctor = getDoctor(booking.doctorId);
    return h('tr', { dataset: { booking: booking.id } },
      h('td', { dataset: { label: 'الموعد' } },
        h('strong', { class: 'list__primary' }, formatDateMedium(booking.date)),
        h('span', { class: 'list__secondary' }, formatTimeRange(booking.start, booking.start + booking.duration))),
      h('td', { dataset: { label: 'المراجع' } },
        h('strong', { class: 'list__primary' }, booking.patient.name),
        h('span', { class: 'list__secondary' },
          booking.patient.mobile ? ltr(booking.patient.mobile) : 'بدون رقم جوال',
          ' · ', SOURCE_LABELS[booking.source] ?? '')),
      h('td', { dataset: { label: 'الخدمة' } }, service ? service.name : '—'),
      h('td', { dataset: { label: 'الطبيب' } }, doctor ? doctor.name : '—'),
      h('td', { dataset: { label: 'المرجع' } }, ltr(booking.ref, 'list__ref')),
      h('td', { dataset: { label: 'الحالة' } }, statusControl(booking, now)),
      h('td', { class: 'list__actions' },
        h('button', {
          type: 'button',
          class: 'btn btn--ghost btn--sm',
          dataset: { open: booking.id },
          'aria-label': `تفاصيل حجز ${booking.patient.name}`,
          onClick: () => actions.openBooking(booking.id),
        }, 'تفاصيل')));
  }

  function update() {
    const snap = store.getSnapshot();
    const rows = filterBookings(snap.bookings, filters, snap.now);
    count.textContent = rows.length === 0 ? 'لا توجد نتائج مطابقة.' : `عدد النتائج: ${rows.length}`;

    if (rows.length === 0) {
      resultsHost.replaceChildren(h('div', { class: 'empty empty--card' }, icon('search'),
        h('p', null, 'لا توجد حجوزات تطابق البحث أو الفلاتر الحالية.')));
      return;
    }

    resultsHost.replaceChildren(h('div', { class: 'list__scroll' },
      h('table', { class: 'list' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, 'الموعد'),
          h('th', { scope: 'col' }, 'المراجع'),
          h('th', { scope: 'col' }, 'الخدمة'),
          h('th', { scope: 'col' }, 'الطبيب'),
          h('th', { scope: 'col' }, 'المرجع'),
          h('th', { scope: 'col' }, 'الحالة'),
          h('th', { scope: 'col' }, h('span', { class: 'visually-hidden' }, 'إجراءات')))),
        h('tbody', null, rows.map((booking) => row(booking, snap.now))))));
  }

  return {
    update,
    focusBooking(id) {
      const node = resultsHost.querySelector(`[data-open="${id}"]`);
      if (node) node.focus();
      return Boolean(node);
    },
  };
}
