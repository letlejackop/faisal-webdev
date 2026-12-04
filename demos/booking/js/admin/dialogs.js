/**
 * Reception dialogs: booking details / status, walk-in booking, block a time
 * range, blocked-range details. Each one talks to the store and reports back
 * through a callback so the dashboard can refresh.
 */

import {
  CLINIC, DOCTORS, SERVICES, SOURCE_LABELS, STATUS_LABELS, doctorsForService, getDoctor, getService, reminderLabel,
} from '../core/catalog.js';
import { addDays, formatDateLong, formatDuration, formatTime12, formatTimeRange, isValidDateStr, weekdayOf } from '../core/time.js';
import { formatPrice } from '../core/text.js';
import { STATUSES, generateSlots, hasStarted } from '../core/scheduling.js';
import { validateMobile, validateName } from '../core/validation.js';
import { WALKIN_GRACE_MINUTES } from '../core/store.js';
import { h } from '../ui/dom.js';
import { field, icon, ltr, statusChip } from '../ui/components.js';
import { openDialog } from '../ui/feedback.js';

const SLOT_ERRORS = {
  conflict: 'حُجز هذا الوقت قبل لحظات. اختر وقتًا آخر من القائمة.',
  blocked: 'هذا الوقت محجوب للطبيب. اختر وقتًا آخر.',
  past_time: 'انقضى هذا الوقت. اختر وقتًا لاحقًا.',
  outside_hours: 'الوقت خارج دوام الطبيب في هذا اليوم.',
  closed: 'العيادة مغلقة في هذا اليوم.',
  past: 'لا يمكن الحجز في يوم سابق.',
  too_far: 'الحجز متاح حتى 30 يومًا مقدّمًا فقط.',
  patient_conflict: 'لهذا الرقم موعد آخر في الوقت نفسه.',
};

const BLOCK_ERRORS = {
  invalid: 'أكمل بيانات الحجب.',
  invalid_range: 'وقت النهاية يجب أن يكون بعد وقت البداية.',
  past: 'لا يمكن حجب وقت في يوم سابق.',
  closed: 'العيادة مغلقة في هذا اليوم أصلًا.',
  outside_hours: 'الوقت خارج ساعات عمل العيادة.',
  overlaps_block: 'يتداخل هذا الوقت مع حجب آخر للطبيب نفسه.',
};

const optionNodes = (options) => options.map((option) => h('option', { value: option.value }, option.label));

function setOptions(select, options, value) {
  select.replaceChildren(...optionNodes(options));
  if (value !== undefined && value !== null) select.value = String(value);
}

/* ---------- booking details & status ---------- */

export function openBookingDialog({ store, bookingId, onChanged = () => {}, onClose = () => {} }) {
  const booking = store.getBooking(bookingId);
  if (!booking) return null;
  const service = getService(booking.serviceId);
  const doctor = getDoctor(booking.doctorId);
  let currentStatus = booking.status;
  // Attendance is recorded only once the visit's time has arrived.
  const started = hasStarted(booking, store.now());
  const OUTCOME_STATUSES = ['attended', 'no_show'];

  const chipHost = h('span', null, statusChip(currentStatus));
  const feedback = h('p', { class: 'dialog__feedback', role: 'status' });

  const item = (label, value) => h('div', { class: 'detail' }, h('dt', null, label), h('dd', null, value));

  const statusRadios = STATUSES.map((status) => {
    const input = h('input', {
      type: 'radio',
      name: 'bk-status',
      value: status,
      checked: status === currentStatus,
      disabled: !started && OUTCOME_STATUSES.includes(status) && status !== currentStatus,
    });
    input.addEventListener('change', () => {
      const outcome = store.setStatus(booking.id, status);
      if (!outcome.ok) {
        feedback.textContent = outcome.reason === 'conflict'
          ? 'لا يمكن إعادة تفعيل الحجز: وقته حُجز لمراجع آخر أو أصبح محجوبًا.'
          : outcome.reason === 'patient_conflict'
            ? SLOT_ERRORS.patient_conflict
            : outcome.reason === 'not_started'
              ? 'لم يحن وقت الموعد بعد، لذا لا يمكن تسجيل الحضور أو الغياب.'
              : 'تعذّر تحديث الحالة.';
        feedback.classList.add('is-error');
        for (const radio of statusRadios) radio.input.checked = radio.status === currentStatus;
        return;
      }
      currentStatus = status;
      chipHost.replaceChildren(statusChip(status));
      feedback.classList.remove('is-error');
      feedback.textContent = `حُدّثت الحالة إلى: ${STATUS_LABELS[status]}.`;
      onChanged();
    });
    return { status, input, el: h('label', { class: `choice choice--${status}` }, input, h('span', null, STATUS_LABELS[status])) };
  });

  const dialog = openDialog({
    title: 'تفاصيل الحجز',
    onClose,
    content: h('div', { class: 'booking-detail' },
      h('div', { class: 'booking-detail__head' },
        h('div', null,
          h('p', { class: 'booking-detail__name' }, booking.patient.name),
          h('p', { class: 'booking-detail__sub' }, 'المرجع ', ltr(booking.ref))),
        chipHost),
      h('dl', { class: 'details' },
        item('الخدمة', service ? `${service.name} · ${formatDuration(booking.duration)}` : '—'),
        item('الطبيب', doctor ? doctor.name : '—'),
        item('اليوم', formatDateLong(booking.date)),
        item('الوقت', formatTimeRange(booking.start, booking.start + booking.duration)),
        item('الجوال', booking.patient.mobile ? ltr(booking.patient.mobile) : 'غير مسجّل'),
        item('طريقة الحجز', SOURCE_LABELS[booking.source] ?? '—'),
        item('التذكير', reminderLabel(booking.reminder) || '—'),
        item('التكلفة', booking.price ? formatPrice(booking.price) : '—'),
        booking.notes ? h('div', { class: 'detail detail--wide' }, h('dt', null, 'ملاحظات'), h('dd', null, booking.notes)) : null),
      h('fieldset', { class: 'field field--group' },
        h('legend', { class: 'field__label' }, 'حالة الحجز'),
        h('div', { class: 'choice-row' }, statusRadios.map((radio) => radio.el)),
        started ? null : h('p', { class: 'field__hint' }, 'يُسجَّل الحضور أو الغياب بعد حلول وقت الموعد.')),
      feedback,
      h('div', { class: 'dialog__foot' },
        h('button', { type: 'button', class: 'btn btn--secondary', onClick: () => dialog.close() }, 'إغلاق'))),
  });
  return dialog;
}

/* ---------- walk-in booking ---------- */

export function openWalkInDialog({ store, preset = {}, onSaved = () => {} }) {
  const today = store.now().date;
  const presetDoctor = preset.doctorId ? getDoctor(preset.doctorId) : null;
  const form = {
    serviceId: presetDoctor ? presetDoctor.serviceIds[0] : SERVICES[0].id,
    doctorId: presetDoctor ? presetDoctor.id : doctorsForService(SERVICES[0].id)[0].id,
    date: preset.date && preset.date >= today ? preset.date : today,
    start: Number.isInteger(preset.start) ? preset.start : null,
  };

  /** Free walk-in start times for one doctor, service and day. */
  function slotsFor({ doctorId, serviceId, date }, snap = store.getSnapshot()) {
    if (!isValidDateStr(date)) return [];
    return generateSlots({
      doctor: getDoctor(doctorId),
      date,
      duration: getService(serviceId).duration,
      bookings: snap.bookings,
      blocks: snap.blocks,
      now: snap.now,
      clinic: CLINIC,
      step: 15,
      leadMinutes: -WALKIN_GRACE_MINUTES,
    });
  }

  // Never open on a closed day: move to the next day the clinic is open.
  for (let i = 0; i < 7 && CLINIC.closedWeekdays.includes(weekdayOf(form.date)); i++) form.date = addDays(form.date, 1);
  // Keep the preset doctor when they still have a free time that day; otherwise open on the first doctor who does.
  const snap = store.getSnapshot();
  if (slotsFor(form, snap).length === 0) {
    const pairs = SERVICES.flatMap((service) => doctorsForService(service.id).map((doctor) => ({ serviceId: service.id, doctorId: doctor.id })));
    const ordered = presetDoctor ? [...pairs.filter((p) => p.doctorId === presetDoctor.id), ...pairs.filter((p) => p.doctorId !== presetDoctor.id)] : pairs;
    const first = ordered.find((pair) => slotsFor({ ...pair, date: form.date }, snap).length > 0);
    if (first) Object.assign(form, first);
  }

  const nameInput = h('input', { class: 'input', id: 'wi-name', type: 'text', autocomplete: 'off', 'aria-required': 'true', autofocus: true });
  const mobileInput = h('input', {
    class: 'input input--ltr', id: 'wi-mobile', type: 'tel', inputmode: 'numeric', dir: 'ltr', autocomplete: 'off',
    placeholder: '05XXXXXXXX', maxlength: '18',
  });
  const serviceSelect = h('select', { class: 'input', id: 'wi-service' });
  const doctorSelect = h('select', { class: 'input', id: 'wi-doctor' });
  const dateInput = h('input', {
    class: 'input', id: 'wi-date', type: 'date', min: today, max: addDays(today, CLINIC.maxDaysAhead), value: form.date,
  });
  const timeSelect = h('select', { class: 'input', id: 'wi-time' });
  const notesInput = h('input', { class: 'input', id: 'wi-notes', type: 'text', maxlength: '120', autocomplete: 'off' });
  const error = h('p', { class: 'dialog__feedback is-error', role: 'alert' });

  const fields = {
    name: field({ id: 'wi-name', label: 'اسم المراجع', control: nameInput }),
    mobile: field({ id: 'wi-mobile', label: 'رقم الجوال', control: mobileInput, optional: true }),
    service: field({ id: 'wi-service', label: 'الخدمة', control: serviceSelect }),
    doctor: field({ id: 'wi-doctor', label: 'الطبيب', control: doctorSelect }),
    date: field({ id: 'wi-date', label: 'اليوم', control: dateInput }),
    time: field({ id: 'wi-time', label: 'الوقت', hint: 'تُعرض الأوقات المتاحة فقط.', control: timeSelect }),
    notes: field({ id: 'wi-notes', label: 'ملاحظات', control: notesInput, optional: true }),
  };

  setOptions(serviceSelect, SERVICES.map((service) => ({
    value: service.id,
    label: `${service.name} — ${formatDuration(service.duration)}`,
  })), form.serviceId);

  function refreshDoctors() {
    const eligible = doctorsForService(form.serviceId);
    if (!eligible.some((doctor) => doctor.id === form.doctorId)) form.doctorId = eligible[0].id;
    setOptions(doctorSelect, eligible.map((doctor) => ({ value: doctor.id, label: doctor.name })), form.doctorId);
  }

  function refreshTimes() {
    const slots = slotsFor(form);
    if (slots.length === 0) {
      form.start = null;
      setOptions(timeSelect, [{ value: '', label: 'لا توجد أوقات متاحة في هذا اليوم' }], '');
      timeSelect.disabled = true;
      return;
    }
    timeSelect.disabled = false;
    // Keep the requested time when it is free, otherwise the first free time at or after it.
    const wanted = form.start;
    const match = slots.find((slot) => slot.start === wanted) ?? slots.find((slot) => wanted !== null && slot.start >= wanted) ?? slots[0];
    form.start = match.start;
    setOptions(timeSelect, slots.map((slot) => ({ value: String(slot.start), label: formatTime12(slot.start) })), form.start);
  }

  serviceSelect.addEventListener('change', () => {
    form.serviceId = serviceSelect.value;
    refreshDoctors();
    refreshTimes();
  });
  doctorSelect.addEventListener('change', () => {
    form.doctorId = doctorSelect.value;
    refreshTimes();
  });
  dateInput.addEventListener('change', () => {
    form.date = dateInput.value;
    refreshTimes();
  });
  timeSelect.addEventListener('change', () => {
    form.start = timeSelect.value === '' ? null : Number(timeSelect.value);
  });

  refreshDoctors();
  refreshTimes();

  function submit() {
    error.textContent = '';
    const name = validateName(nameInput.value);
    const mobile = validateMobile(mobileInput.value, { required: false });
    fields.name.setError(name.ok ? '' : name.error);
    fields.mobile.setError(mobile.ok ? '' : mobile.error);
    fields.time.setError(form.start === null ? 'اختر وقتًا متاحًا، أو غيّر اليوم أو الطبيب.' : '');
    if (!name.ok) {
      nameInput.focus();
      return;
    }
    if (!mobile.ok) {
      mobileInput.focus();
      return;
    }
    if (form.start === null) {
      timeSelect.focus();
      return;
    }

    const outcome = store.createBooking({
      serviceId: form.serviceId,
      doctorId: form.doctorId,
      date: form.date,
      start: form.start,
      patient: { name: name.value, mobile: mobile.value },
      notes: notesInput.value,
      reminder: 'none',
      source: 'walkin',
    });
    if (!outcome.ok) {
      error.textContent = SLOT_ERRORS[outcome.reason] ?? 'تعذّر حفظ الحجز. راجع البيانات وحاول مرة أخرى.';
      refreshTimes();
      return;
    }
    dialog.close();
    onSaved(outcome.booking);
  }

  const dialog = openDialog({
    title: 'حجز حضوري',
    wide: true,
    content: h('form', {
      class: 'dialog-form',
      novalidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        submit();
      },
    },
    h('div', { class: 'form-grid' },
      fields.name.el, fields.mobile.el, fields.service.el, fields.doctor.el, fields.date.el, fields.time.el,
      h('div', { class: 'form-grid__wide' }, fields.notes.el)),
    error,
    h('div', { class: 'dialog__foot' },
      h('button', { type: 'button', class: 'btn btn--secondary', onClick: () => dialog.close() }, 'تراجع'),
      h('button', { type: 'submit', class: 'btn btn--primary' }, icon('plus'), h('span', null, 'حفظ الحجز')))),
  });
  return dialog;
}

/* ---------- block a time range ---------- */

export function openBlockDialog({ store, preset = {}, onSaved = () => {} }) {
  const today = store.now().date;
  const times = [];
  for (let minutes = CLINIC.dayStart; minutes <= CLINIC.dayEnd; minutes += 30) {
    times.push({ value: String(minutes), label: formatTime12(minutes) });
  }
  const defaultStart = Number.isInteger(preset.start) ? Math.min(preset.start - (preset.start % 30), CLINIC.dayEnd - 60) : 12 * 60;

  const doctorSelect = h('select', { class: 'input', id: 'bl-doctor', autofocus: true });
  setOptions(doctorSelect, DOCTORS.map((doctor) => ({ value: doctor.id, label: doctor.name })),
    preset.doctorId && getDoctor(preset.doctorId) ? preset.doctorId : DOCTORS[0].id);
  const dateInput = h('input', {
    class: 'input', id: 'bl-date', type: 'date', min: today, value: preset.date && preset.date >= today ? preset.date : today,
  });
  const fromSelect = h('select', { class: 'input', id: 'bl-from' });
  setOptions(fromSelect, times.slice(0, -1), defaultStart);
  const toSelect = h('select', { class: 'input', id: 'bl-to' });
  setOptions(toSelect, times.slice(1), defaultStart + 60);
  const reasonInput = h('input', {
    class: 'input', id: 'bl-reason', type: 'text', maxlength: '80', autocomplete: 'off', placeholder: 'مثال: اجتماع، إجازة، صيانة جهاز',
  });
  const error = h('p', { class: 'dialog__feedback is-error', role: 'alert' });

  // Keep the range valid while the start time is being changed.
  fromSelect.addEventListener('change', () => {
    const from = Number(fromSelect.value);
    if (Number(toSelect.value) <= from) toSelect.value = String(Math.min(from + 60, CLINIC.dayEnd));
  });

  function submit() {
    const outcome = store.addBlock({
      doctorId: doctorSelect.value,
      date: dateInput.value,
      start: Number(fromSelect.value),
      end: Number(toSelect.value),
      reason: reasonInput.value,
    });
    if (!outcome.ok) {
      error.textContent = outcome.reason === 'has_bookings'
        ? `توجد حجوزات قائمة في هذه الفترة (العدد: ${outcome.conflicts.length}). انقلها أو ألغِها أولًا.`
        : BLOCK_ERRORS[outcome.reason] ?? 'تعذّر حفظ الحجب.';
      return;
    }
    dialog.close();
    onSaved(outcome.block);
  }

  const dialog = openDialog({
    title: 'حجب وقت لطبيب',
    wide: true,
    content: h('form', {
      class: 'dialog-form',
      novalidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        submit();
      },
    },
    h('p', { class: 'dialog__text' }, 'الوقت المحجوب لا يظهر للمرضى ضمن الأوقات المتاحة للحجز.'),
    h('div', { class: 'form-grid' },
      field({ id: 'bl-doctor', label: 'الطبيب', control: doctorSelect }).el,
      field({ id: 'bl-date', label: 'اليوم', control: dateInput }).el,
      field({ id: 'bl-from', label: 'من', control: fromSelect }).el,
      field({ id: 'bl-to', label: 'إلى', control: toSelect }).el,
      h('div', { class: 'form-grid__wide' }, field({ id: 'bl-reason', label: 'السبب', control: reasonInput, optional: true }).el)),
    error,
    h('div', { class: 'dialog__foot' },
      h('button', { type: 'button', class: 'btn btn--secondary', onClick: () => dialog.close() }, 'تراجع'),
      h('button', { type: 'submit', class: 'btn btn--primary' }, icon('ban'), h('span', null, 'حجب الوقت')))),
  });
  return dialog;
}

/* ---------- blocked range details ---------- */

export function openBlockDetailsDialog({ store, block, onRemoved = () => {} }) {
  const doctor = getDoctor(block.doctorId);
  const dialog = openDialog({
    title: 'وقت محجوب',
    content: h('div', null,
      h('dl', { class: 'details' },
        h('div', { class: 'detail' }, h('dt', null, 'الطبيب'), h('dd', null, doctor ? doctor.name : '—')),
        h('div', { class: 'detail' }, h('dt', null, 'اليوم'), h('dd', null, formatDateLong(block.date))),
        h('div', { class: 'detail' }, h('dt', null, 'الوقت'), h('dd', null, formatTimeRange(block.start, block.end))),
        h('div', { class: 'detail' }, h('dt', null, 'السبب'), h('dd', null, block.reason || '—'))),
      h('div', { class: 'dialog__foot' },
        h('button', { type: 'button', class: 'btn btn--secondary', autofocus: true, onClick: () => dialog.close() }, 'إغلاق'),
        h('button', {
          type: 'button',
          class: 'btn btn--danger',
          onClick: () => {
            store.removeBlock(block.id);
            dialog.close();
            onRemoved();
          },
        }, icon('trash'), h('span', null, 'إزالة الحجب')))),
  });
  return dialog;
}
