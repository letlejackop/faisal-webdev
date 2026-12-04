/**
 * Patient booking wizard: service → doctor → date & time → details → review → done.
 *
 * This module only orchestrates the UI. Every rule (which slots exist, whether
 * a form is valid, whether a booking may be saved) lives in js/core and is
 * re-checked by the store at confirmation time.
 */

import {
  CLINIC, REMINDERS, SERVICE_CATEGORIES, SERVICES, doctorsForService, getDoctor, getService, reminderLabel,
} from '../core/catalog.js';
import {
  PERIOD_LABELS, addDays, formatDateLong, formatDateMedium, formatDateRelative, formatDuration, formatTime12,
  formatTimeRange, periodOf,
} from '../core/time.js';
import { formatPrice } from '../core/text.js';
import {
  availabilityByDate, bookingWindow, dateStatus, findNextAvailable, generateSlotsForDoctors, pickDoctorForSlot,
} from '../core/scheduling.js';
import { NAME_MAX, NOTES_MAX, validateMobile, validateName, validateNotes, validatePatientForm } from '../core/validation.js';
import { buildICS, icsFileName } from '../core/ics.js';
import { downloadTextFile, h, scrollToElement } from '../ui/dom.js';
import { avatar, field, icon, ltr } from '../ui/components.js';
import { CALENDAR_STATUS_TEXT, createCalendar } from '../ui/calendar.js';
import { toast } from '../ui/feedback.js';

const STAGES = ['service', 'doctor', 'datetime', 'details', 'review', 'done'];
const STEPS = [
  { stage: 'service', label: 'الخدمة' },
  { stage: 'doctor', label: 'الطبيب' },
  { stage: 'datetime', label: 'الموعد' },
  { stage: 'details', label: 'بياناتك' },
];

/** Hands a booking to the visitor's calendar app as an .ics download. */
export function downloadBookingICS(booking) {
  const content = buildICS({
    booking,
    service: getService(booking.serviceId),
    doctor: getDoctor(booking.doctorId),
    clinic: CLINIC,
  });
  downloadTextFile(icsFileName(booking), content, 'text/calendar;charset=utf-8');
}

/**
 * @param {object} options
 * @param {HTMLElement} options.root
 * @param {ReturnType<import('../core/store.js').createStore>} options.store
 * @param {(booking: object, kind: 'created'|'rescheduled') => void} [options.onCommitted]
 * @param {(booking: object) => void} [options.onShowBooking]  "view in My appointments"
 */
export function createWizard({ root, store, onCommitted = () => {}, onShowBooking = () => {} }) {
  const state = {
    stage: 'service',
    serviceId: null,
    doctorChoice: null, // a doctor id, or 'any'
    date: null,
    slot: null, // { start, doctorId }
    patient: { name: '', mobile: '', notes: '', reminder: 'sms' },
    reschedule: null, // the booking being moved, while in reschedule mode
    result: null, // { booking, kind }
    notice: null, // one-off message shown on the next stage (e.g. "slot was just taken")
  };
  let direction = 'forward';
  let showError = () => {};
  let dateTimeView = null;

  /* ----- static skeleton ----- */

  const banner = h('div', { class: 'wizard__banner', hidden: true });
  const stepper = h('ol', { class: 'stepper', 'aria-label': 'مراحل الحجز' });
  const chips = h('div', { class: 'wizard__chips', hidden: true });
  const panelHost = h('div', { class: 'wizard__panel' });
  const summary = h('aside', { class: 'wizard__summary', 'aria-label': 'ملخص الحجز' });
  const shell = h('div', { class: 'wizard' },
    h('div', { class: 'wizard__main' }, banner, stepper, chips, panelHost),
    summary);
  root.replaceChildren(shell);

  /* ----- derived state ----- */

  const service = () => getService(state.serviceId);
  const eligibleDoctors = () => (state.serviceId ? doctorsForService(state.serviceId) : []);
  const chosenDoctors = () => (state.doctorChoice === 'any'
    ? eligibleDoctors()
    : [getDoctor(state.doctorChoice)].filter(Boolean));
  const assignedDoctor = () => {
    if (state.slot) return getDoctor(state.slot.doctorId);
    return state.doctorChoice && state.doctorChoice !== 'any' ? getDoctor(state.doctorChoice) : null;
  };

  /* ----- navigation ----- */

  function go(stage, { focus = true } = {}) {
    direction = STAGES.indexOf(stage) >= STAGES.indexOf(state.stage) ? 'forward' : 'back';
    state.stage = stage;
    render();
    if (focus) focusPanel();
  }

  function focusPanel() {
    const heading = panelHost.querySelector('.panel__title');
    if (!heading) return;
    heading.focus({ preventScroll: true });
    const top = root.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.55) scrollToElement(root);
  }

  function render() {
    renderBanner();
    renderStepper();
    renderSummary();
    dateTimeView = null;
    const view = VIEWS[state.stage]();
    view.classList.add(direction === 'back' ? 'panel--from-start' : 'panel--from-end');
    panelHost.replaceChildren(view);
    shell.classList.toggle('wizard--done', state.stage === 'done');
    state.notice = null;
  }

  function renderBanner() {
    const moving = state.reschedule;
    banner.hidden = !moving;
    if (!moving) {
      banner.replaceChildren();
      return;
    }
    banner.replaceChildren(
      icon('refresh'),
      h('p', null, 'تعديل موعد قائم — المرجع ', ltr(moving.ref)),
      h('button', { type: 'button', class: 'link-btn', onClick: cancelReschedule }, 'إلغاء التعديل'),
    );
  }

  function renderStepper() {
    const index = STAGES.indexOf(state.stage);
    const locked = Boolean(state.reschedule) || state.stage === 'done';
    stepper.replaceChildren(...STEPS.map((step, i) => {
      let status = i < index ? 'done' : i === index ? 'current' : 'todo';
      if (state.reschedule && i !== 2) status = 'done'; // only the date step is open when rescheduling
      const marker = h('span', { class: 'stepper__num' }, status === 'done' ? icon('check') : String(i + 1));
      const label = h('span', { class: 'stepper__label' }, step.label);
      const inner = status === 'done' && !locked
        ? h('button', { type: 'button', class: 'stepper__btn', 'aria-label': `العودة إلى مرحلة ${step.label}`, onClick: () => go(step.stage) }, marker, label)
        : h('span', { class: 'stepper__btn' }, marker, label,
          h('span', { class: 'visually-hidden' }, status === 'done' ? ' — مكتملة' : status === 'current' ? ' — المرحلة الحالية' : ''));
      return h('li', { class: `stepper__item is-${status}`, 'aria-current': status === 'current' ? 'step' : null }, inner);
    }));
  }

  function renderSummary() {
    const svc = service();
    const doctor = assignedDoctor();
    const doctorText = doctor ? doctor.name : state.doctorChoice === 'any' ? 'أي طبيب متاح' : null;
    const timeText = state.slot && svc ? formatTimeRange(state.slot.start, state.slot.start + svc.duration) : null;
    const rows = [
      ['الخدمة', svc ? svc.name : null],
      ['الطبيب', doctorText],
      ['اليوم', state.date ? formatDateMedium(state.date) : null],
      ['الوقت', timeText],
    ];

    summary.replaceChildren(
      h('h3', { class: 'summary__title' }, 'ملخص الحجز'),
      h('dl', { class: 'summary__list' }, rows.map(([label, value]) =>
        h('div', { class: `summary__row${value ? '' : ' is-empty'}` },
          h('dt', null, label),
          h('dd', null, value ?? 'لم يُحدَّد بعد')))),
      h('div', { class: 'summary__total' },
        h('span', null, 'تكلفة الخدمة'),
        h('strong', null, svc ? formatPrice(svc.price) : '—')),
      h('p', { class: 'summary__note' }, 'الدفع في العيادة عند الحضور.'),
    );

    // Compact version of the same summary for narrow screens.
    const parts = [
      svc ? [icon('check'), svc.name] : null,
      doctorText ? [icon('user'), doctorText] : null,
      timeText ? [icon('clock'), `${formatDateMedium(state.date)} · ${formatTime12(state.slot.start)}`] : null,
    ].filter(Boolean);
    chips.hidden = parts.length === 0 || state.stage === 'done' || state.stage === 'review';
    chips.replaceChildren(...parts.map((content) => h('span', { class: 'chip' }, content)));
  }

  /* ----- shared panel frame ----- */

  function panel({ step, title, intro, body, back, next, form }) {
    const error = h('p', { class: 'panel__error', role: 'alert' });
    showError = (message) => { error.textContent = message ?? ''; };

    const nav = h('div', { class: 'panel__nav' },
      back
        ? h('button', { type: 'button', class: 'btn btn--secondary', onClick: back.onClick },
          icon('chevronRight'), h('span', null, back.label ?? 'السابق'))
        : null,
      next
        ? h('button', { type: form ? 'submit' : 'button', class: 'btn btn--primary panel__next', onClick: form ? null : next.onClick },
          h('span', null, next.label ?? 'التالي'), icon('chevronLeft'))
        : null,
    );

    const content = h(form ? 'form' : 'div', {
      class: 'panel__content',
      novalidate: form ? true : null,
      onSubmit: form ? (event) => { event.preventDefault(); form.onSubmit(); } : null,
    }, body, error, nav);

    return h('section', { class: 'panel' },
      h('header', { class: 'panel__head' },
        h('h3', { class: 'panel__title', tabIndex: -1 },
          step ? h('span', { class: 'panel__kicker' }, `الخطوة ${step} من 4`) : null,
          h('span', null, title)),
        intro ? h('p', { class: 'panel__intro' }, intro) : null),
      state.notice
        ? h('div', { class: 'notice notice--warn', role: 'alert' }, icon('alert'), h('p', null, state.notice))
        : null,
      content);
  }

  /* ----- step 1: service ----- */

  function viewService() {
    const card = (svc) => h('label', { class: 'option option--service' },
      h('input', {
        class: 'option__input',
        type: 'radio',
        name: 'wz-service',
        value: svc.id,
        checked: state.serviceId === svc.id,
        onChange: () => selectService(svc.id),
      }),
      h('span', { class: 'option__body' },
        h('span', { class: 'option__icon' }, icon(svc.icon)),
        h('span', { class: 'option__text' },
          h('span', { class: 'option__title' }, svc.name),
          h('span', { class: 'option__desc' }, svc.description)),
        h('span', { class: 'option__meta' },
          h('span', { class: 'meta' }, icon('clock'), formatDuration(svc.duration)),
          h('span', { class: 'price' }, formatPrice(svc.price))),
        h('span', { class: 'option__check' }, icon('check'))));

    const body = h('div', { class: 'option-groups', role: 'radiogroup', 'aria-label': 'الخدمات المتاحة' },
      SERVICE_CATEGORIES.map((category) => h('div', { class: 'option-group' },
        h('h4', { class: 'option-group__title' }, category.label),
        h('div', { class: 'option-grid' }, SERVICES.filter((svc) => svc.category === category.id).map(card)))));

    return panel({
      step: 1,
      title: 'اختر الخدمة',
      intro: 'ابدأ باختيار نوع الزيارة، وسنعرض لك الأطباء والأوقات المتاحة لها.',
      body,
      next: {
        onClick: () => {
          if (!state.serviceId) showError('اختر الخدمة التي تريد حجزها للمتابعة.');
          else go('doctor');
        },
      },
    });
  }

  function selectService(serviceId) {
    if (state.serviceId !== serviceId) {
      state.serviceId = serviceId;
      state.doctorChoice = null;
      state.date = null;
      state.slot = null;
    }
    showError('');
    renderSummary();
  }

  /* ----- step 2: doctor ----- */

  function viewDoctor() {
    const svc = service();
    const doctors = eligibleDoctors();
    const snap = store.getSnapshot();
    if (doctors.length === 1 && !state.doctorChoice) state.doctorChoice = doctors[0].id;

    const nextLabel = (list) => {
      const next = findNextAvailable({
        doctors: list, duration: svc.duration, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC,
      });
      return next
        ? `أقرب موعد: ${formatDateRelative(next.date, snap.now.date)} · ${formatTime12(next.start)}`
        : 'لا توجد مواعيد متاحة خلال 30 يومًا';
    };

    const option = ({ value, media, title, subtitle, extra, next }) => h('label', { class: 'option option--doctor' },
      h('input', {
        class: 'option__input',
        type: 'radio',
        name: 'wz-doctor',
        value,
        checked: state.doctorChoice === value,
        onChange: () => selectDoctor(value),
      }),
      h('span', { class: 'option__body' },
        media,
        h('span', { class: 'option__text' },
          h('span', { class: 'option__title' }, title),
          h('span', { class: 'option__desc' }, subtitle),
          extra ? h('span', { class: 'option__desc' }, extra) : null),
        h('span', { class: 'option__meta' }, h('span', { class: 'meta meta--accent' }, icon('calendar'), next)),
        h('span', { class: 'option__check' }, icon('check'))));

    const options = [];
    if (doctors.length > 1) {
      options.push(option({
        value: 'any',
        media: h('span', { class: 'avatar avatar--any', 'aria-hidden': 'true' }, icon('users')),
        title: 'أي طبيب متاح',
        subtitle: 'نختار لك الطبيب المتاح في الوقت الذي يناسبك.',
        next: nextLabel(doctors),
      }));
    }
    for (const doctor of doctors) {
      options.push(option({
        value: doctor.id,
        media: avatar(doctor),
        title: doctor.name,
        subtitle: doctor.title,
        extra: `أيام العمل: ${doctor.daysLabel}`,
        next: nextLabel([doctor]),
      }));
    }

    return panel({
      step: 2,
      title: 'اختر الطبيب',
      intro: `الأطباء الذين يقدّمون خدمة «${svc.name}».`,
      body: h('div', { class: 'option-grid option-grid--doctors', role: 'radiogroup', 'aria-label': 'الأطباء المتاحون' }, options),
      back: { onClick: () => go('service') },
      next: {
        onClick: () => {
          if (!state.doctorChoice) showError('اختر طبيبًا، أو اختر «أي طبيب متاح» ونختار لك طبيبًا متاحًا في الوقت الذي يناسبك.');
          else go('datetime');
        },
      },
    });
  }

  function selectDoctor(value) {
    if (state.doctorChoice !== value) {
      state.doctorChoice = value;
      state.date = null;
      state.slot = null;
    }
    showError('');
    renderSummary();
  }

  /* ----- step 3: date & time ----- */

  function viewDateTime() {
    const svc = service();
    const doctors = chosenDoctors();
    const moving = state.reschedule;
    const excludeBookingId = moving ? moving.id : null;
    let snap;
    let today;
    let availability;

    function slotsFor(date) {
      const slots = generateSlotsForDoctors({
        doctors, date, duration: svc.duration, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC, excludeBookingId,
      });
      // When rescheduling, the patient's current time is not a "new" option.
      return moving && date === moving.date ? slots.filter((slot) => slot.start !== moving.start) : slots;
    }

    function load() {
      snap = store.getSnapshot();
      today = snap.now.date;
      availability = availabilityByDate({
        doctors, dates: bookingWindow(today, CLINIC), duration: svc.duration, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC, excludeBookingId,
      });
      if (moving && availability[moving.date] && availability[moving.date].status === 'open') {
        const count = slotsFor(moving.date).length;
        availability[moving.date] = { status: count > 0 ? 'open' : 'full', count };
      }
    }

    const dayInfo = (date) => availability[date] ?? { status: dateStatus(date, today, CLINIC), count: 0 };
    const firstOpenDate = () => bookingWindow(today, CLINIC).find((date) => availability[date].status === 'open') ?? null;

    function ensureValidDate() {
      if (!state.date || dayInfo(state.date).status !== 'open') {
        state.date = firstOpenDate();
        state.slot = null;
      }
    }

    load();
    ensureValidDate();

    const slotsTitle = h('h4', { class: 'slots__title', id: 'slots-title' });
    const slotsStatus = h('p', { class: 'slots__status', role: 'status' });
    const slotsHost = h('div', { class: 'slots__host' });
    const assignedNote = h('p', { class: 'slots__assigned', 'aria-live': 'polite' });
    const calendarNote = h('p', { class: 'cal__note', 'aria-live': 'polite' });

    function updateAssignedNote() {
      assignedNote.textContent = state.slot && state.doctorChoice === 'any'
        ? `سيكون موعدك مع ${getDoctor(state.slot.doctorId).name}.`
        : '';
    }

    function chooseSlot(slot) {
      const doctorId = slot.doctorIds.length === 1
        ? slot.doctorIds[0]
        : pickDoctorForSlot({ doctorIds: slot.doctorIds, date: state.date, bookings: snap.bookings });
      state.slot = { start: slot.start, doctorId };
      showError('');
      updateAssignedNote();
      renderSummary();
    }

    function renderSlots() {
      if (!state.date) {
        slotsTitle.textContent = 'الأوقات المتاحة';
        slotsStatus.textContent = '';
        slotsHost.replaceChildren(h('div', { class: 'empty' }, icon('calendar'),
          h('p', null, 'لا توجد مواعيد متاحة خلال الثلاثين يومًا القادمة. جرّب طبيبًا آخر أو خدمة أخرى.')));
        updateAssignedNote();
        return;
      }

      const slots = slotsFor(state.date);
      if (state.slot && !slots.some((slot) => slot.start === state.slot.start)) state.slot = null;

      slotsTitle.textContent = formatDateMedium(state.date);
      slotsStatus.textContent = slots.length > 0
        ? `الأوقات المتاحة: ${slots.length}`
        : 'لا توجد أوقات متاحة في هذا اليوم.';

      if (slots.length === 0) {
        slotsHost.replaceChildren(h('div', { class: 'empty' }, icon('clock'),
          h('p', null, 'اكتمل الحجز في هذا اليوم. اختر يومًا آخر من التقويم.')));
      } else {
        const groups = Object.keys(PERIOD_LABELS)
          .map((period) => [period, slots.filter((slot) => periodOf(slot.start) === period)])
          .filter(([, list]) => list.length > 0);
        slotsHost.replaceChildren(h('div', { class: 'slots__groups', role: 'radiogroup', 'aria-labelledby': 'slots-title' },
          groups.map(([period, list]) => h('div', { class: 'slots__group' },
            h('h5', { class: 'slots__period' }, PERIOD_LABELS[period]),
            h('div', { class: 'slots__grid' }, list.map((slot) => h('label', { class: 'slot' },
              h('input', {
                type: 'radio',
                name: 'wz-slot',
                value: String(slot.start),
                checked: Boolean(state.slot) && state.slot.start === slot.start,
                onChange: () => chooseSlot(slot),
              }),
              h('span', null, formatTime12(slot.start)))))))));
      }
      updateAssignedNote();
    }

    const calendar = createCalendar({
      today,
      maxDate: addDays(today, CLINIC.maxDaysAhead),
      selected: state.date,
      getDayInfo: dayInfo,
      onSelect: (date) => {
        state.date = date;
        state.slot = null;
        calendarNote.textContent = '';
        showError('');
        renderSlots();
        renderSummary();
      },
      onUnavailable: (date, info) => {
        calendarNote.textContent = `${formatDateMedium(date)}: ${CALENDAR_STATUS_TEXT[info.status] ?? 'غير متاح'}.`;
      },
    });

    renderSlots();
    renderSummary();

    // Lets the page refresh this step when bookings change in another tab.
    dateTimeView = {
      refresh() {
        const hadSlot = Boolean(state.slot);
        const previousDate = state.date;
        load();
        ensureValidDate();
        if (state.date !== previousDate) calendar.setSelected(state.date);
        else calendar.refresh();
        renderSlots();
        renderSummary();
        if (hadSlot && !state.slot) showError('الوقت الذي اخترته حُجز للتو. اختر وقتًا آخر من الأوقات المتاحة.');
      },
    };

    const body = h('div', { class: 'datetime' },
      h('div', { class: 'datetime__cal' },
        calendar.el,
        calendarNote,
        h('ul', { class: 'cal-legend', 'aria-hidden': 'true' },
          h('li', null, h('span', { class: 'cal-legend__swatch cal-legend__swatch--open' }), 'متاح'),
          h('li', null, h('span', { class: 'cal-legend__swatch cal-legend__swatch--selected' }), 'اليوم المختار'),
          h('li', null, h('span', { class: 'cal-legend__swatch cal-legend__swatch--off' }), 'غير متاح')),
        h('p', { class: 'datetime__hint' }, 'الحجز متاح حتى 30 يومًا مقدّمًا. العيادة مغلقة يوم الجمعة.')),
      h('div', { class: 'datetime__slots' },
        h('div', { class: 'slots__head' }, slotsTitle, slotsStatus),
        slotsHost,
        assignedNote,
        h('p', { class: 'datetime__hint' }, icon('clock'), 'جميع الأوقات بتوقيت الرياض.')));

    const intro = moving
      ? `اختر موعدًا جديدًا. موعدك الحالي: ${formatDateMedium(moving.date)} · ${formatTime12(moving.start)} مع ${getDoctor(moving.doctorId).name}.`
      : `الأوقات المعروضة تناسب مدة الخدمة (${formatDuration(svc.duration)}).`;

    return panel({
      step: 3,
      title: moving ? 'اختر الموعد الجديد' : 'اختر اليوم والوقت',
      intro,
      body,
      back: moving
        ? { label: 'إلغاء التعديل', onClick: cancelReschedule }
        : { onClick: () => go('doctor') },
      next: {
        onClick: () => {
          if (!state.date || !state.slot) showError('اختر اليوم ثم الوقت المناسب للمتابعة.');
          else go(moving ? 'review' : 'details');
        },
      },
    });
  }

  /* ----- step 4: patient details ----- */

  function viewDetails() {
    const validators = { name: validateName, mobile: validateMobile, notes: validateNotes };
    const touched = new Set();

    const nameInput = h('input', {
      class: 'input', id: 'pt-name', name: 'name', type: 'text', autocomplete: 'name',
      maxlength: String(NAME_MAX), 'aria-required': 'true', value: state.patient.name,
    });
    const mobileInput = h('input', {
      class: 'input input--ltr', id: 'pt-mobile', name: 'mobile', type: 'tel', inputmode: 'numeric', dir: 'ltr',
      autocomplete: 'tel-national', maxlength: '18', placeholder: '05XXXXXXXX', 'aria-required': 'true', value: state.patient.mobile,
    });
    const notesInput = h('textarea', {
      class: 'input input--area', id: 'pt-notes', name: 'notes', rows: '3', maxlength: String(NOTES_MAX), value: state.patient.notes,
    });
    const counter = h('span', { class: 'field__counter', 'aria-hidden': 'true' });
    const updateCounter = () => { counter.textContent = `${notesInput.value.length} / ${NOTES_MAX}`; };
    updateCounter();

    const fields = {
      name: field({ id: 'pt-name', label: 'الاسم الكامل', hint: 'كما تودّ أن يظهر في سجل العيادة.', control: nameInput }),
      mobile: field({ id: 'pt-mobile', label: 'رقم الجوال', hint: 'رقم سعودي من 10 أرقام يبدأ بـ 05.', control: mobileInput }),
      notes: field({ id: 'pt-notes', label: 'ملاحظات للطبيب', hint: 'مثل: حساسية من دواء معيّن، أو سبب الزيارة.', control: notesInput, optional: true }),
    };
    fields.notes.el.append(counter);

    function check(key) {
      const result = validators[key](state.patient[key]);
      fields[key].setError(result.ok ? '' : result.error);
      return result;
    }

    for (const key of Object.keys(fields)) {
      const control = fields[key].control;
      control.addEventListener('input', () => {
        state.patient[key] = control.value;
        if (key === 'notes') updateCounter();
        if (touched.has(key)) check(key); // clear the error as soon as it is fixed
      });
      control.addEventListener('blur', () => {
        if (control.value.trim() === '') return; // "required" is reported on submit, not while tabbing through
        touched.add(key);
        const result = check(key);
        if (result.ok && key !== 'notes') {
          control.value = result.value; // show the normalised value (Western digits, single spaces)
          state.patient[key] = result.value;
        }
      });
    }

    const reminderGroup = h('fieldset', { class: 'field field--group' },
      h('legend', { class: 'field__label' }, 'كيف تفضّل أن نذكّرك بالموعد؟'),
      h('div', { class: 'choice-row' }, REMINDERS.map((reminder) => h('label', { class: 'choice' },
        h('input', {
          type: 'radio',
          name: 'pt-reminder',
          value: reminder.id,
          checked: state.patient.reminder === reminder.id,
          onChange: () => { state.patient.reminder = reminder.id; },
        }),
        h('span', null, reminder.label)))));

    const body = h('div', { class: 'form-grid' },
      fields.name.el,
      fields.mobile.el,
      fields.notes.el,
      reminderGroup,
      h('p', { class: 'notice notice--info form-grid__wide' }, icon('info'),
        h('span', null, 'هذا عرض تجريبي: لن تصلك رسائل حقيقية، وتبقى بياناتك محفوظة في متصفحك فقط.')));

    function submit() {
      const result = validatePatientForm(state.patient);
      for (const key of Object.keys(fields)) {
        touched.add(key);
        fields[key].setError(result.errors[key] ?? '');
      }
      if (!result.ok) {
        showError('بقيت بعض البيانات بحاجة إلى تصحيح — راجع الحقول المشار إليها.');
        const firstInvalid = Object.keys(fields).find((key) => result.errors[key]);
        fields[firstInvalid].control.focus();
        return;
      }
      state.patient = { ...result.values };
      go('review');
    }

    return panel({
      step: 4,
      title: 'بياناتك',
      intro: 'نحتاج إلى اسمك ورقم جوالك لتأكيد الموعد وتمكينك من تعديله لاحقًا.',
      body,
      back: { onClick: () => go('datetime') },
      next: { label: 'مراجعة الحجز' },
      form: { onSubmit: submit },
    });
  }

  /* ----- review & confirm ----- */

  function viewReview() {
    const svc = service();
    const doctor = getDoctor(state.slot.doctorId);
    const moving = state.reschedule;
    const autoAssigned = state.doctorChoice === 'any';

    const row = (label, lines, editStage) => h('div', { class: 'review__row' },
      h('dt', null, label),
      h('dd', null,
        h('span', { class: 'review__lines' },
          lines.filter(Boolean).map((line, i) => h('span', { class: i === 0 ? 'review__main' : 'review__sub' }, line))),
        editStage
          ? h('button', { type: 'button', class: 'link-btn', 'aria-label': `تعديل ${label}`, onClick: () => go(editStage) }, 'تعديل')
          : null));

    const rows = [
      row('الخدمة', [svc.name, `${formatDuration(svc.duration)} · ${formatPrice(svc.price)}`], moving ? null : 'service'),
      row('الطبيب', [doctor.name, autoAssigned ? `${doctor.title} — اختيار تلقائي من بين الأطباء المتاحين في هذا الوقت` : doctor.title], moving ? null : 'doctor'),
    ];
    if (moving) {
      rows.push(h('div', { class: 'review__row review__row--old' },
        h('dt', null, 'الموعد الحالي'),
        h('dd', null, h('span', { class: 'review__lines' },
          h('span', { class: 'review__main' }, formatDateLong(moving.date)),
          h('span', { class: 'review__sub' }, formatTimeRange(moving.start, moving.start + moving.duration))))));
    }
    rows.push(row(moving ? 'الموعد الجديد' : 'الموعد',
      [formatDateLong(state.date), formatTimeRange(state.slot.start, state.slot.start + svc.duration)], 'datetime'));
    if (!moving) {
      rows.push(row('بياناتك', [
        state.patient.name,
        ltr(state.patient.mobile),
        `التذكير: ${reminderLabel(state.patient.reminder)}`,
        state.patient.notes ? `ملاحظات: ${state.patient.notes}` : null,
      ], 'details'));
    }

    const body = h('div', { class: 'review' },
      h('dl', { class: 'review__list' }, rows),
      h('div', { class: 'review__total' },
        h('span', null, 'تكلفة الخدمة — تُدفع في العيادة'),
        h('strong', null, formatPrice(svc.price))),
      h('p', { class: 'notice notice--info' }, icon('info'),
        h('span', null, 'عند التأكيد نتحقق مرة أخيرة من أن الوقت ما زال متاحًا ثم نحجزه باسمك. هذا عرض تجريبي ولا يُرسل أي شيء إلى أي جهة.')));

    return panel({
      title: moving ? 'راجِع الموعد الجديد' : 'راجِع حجزك قبل التأكيد',
      intro: 'تأكّد من التفاصيل، ويمكنك تعديل أي جزء منها.',
      body,
      back: { onClick: () => go(moving ? 'datetime' : 'details') },
      next: { label: moving ? 'تأكيد الموعد الجديد' : 'تأكيد الحجز', onClick: confirm },
    });
  }

  function confirm() {
    const moving = state.reschedule;
    const result = moving
      ? store.rescheduleBooking({ ref: moving.ref, mobile: moving.patient.mobile, date: state.date, start: state.slot.start })
      : store.createBooking({
        serviceId: state.serviceId,
        doctorId: state.slot.doctorId,
        anyDoctor: state.doctorChoice === 'any',
        date: state.date,
        start: state.slot.start,
        patient: { name: state.patient.name, mobile: state.patient.mobile },
        notes: state.patient.notes,
        reminder: state.patient.reminder,
        source: 'online',
      });

    if (result.ok) {
      state.result = { booking: result.booking, kind: moving ? 'rescheduled' : 'created' };
      state.reschedule = null;
      go('done');
      onCommitted(result.booking, state.result.kind);
      return;
    }

    if (result.reason === 'invalid_patient') {
      state.notice = 'تعذّر حفظ الحجز لأن بعض بياناتك غير مكتملة. راجعها ثم حاول مرة أخرى.';
      go('details');
    } else if (result.reason === 'not_found' || result.reason === 'not_modifiable') {
      toast('لم يعد هذا الموعد قابلًا للتعديل.', { tone: 'error' });
      cancelReschedule();
    } else {
      state.slot = null;
      state.notice = result.reason === 'patient_conflict'
        ? 'لديك موعد آخر مسجّل بالرقم نفسه في هذا الوقت. اختر وقتًا مختلفًا.'
        : 'عذرًا، حُجز هذا الوقت قبل لحظات. حدّثنا لك الأوقات المتاحة — اختر ما يناسبك.';
      go('datetime');
    }
  }

  /* ----- success ----- */

  function viewDone() {
    const { booking, kind } = state.result;
    const svc = getService(booking.serviceId);
    const doctor = getDoctor(booking.doctorId);

    const copyRef = () => {
      const failed = () => toast('تعذّر النسخ تلقائيًا — انسخ رقم المرجع يدويًا.', { tone: 'error' });
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        failed();
        return;
      }
      navigator.clipboard.writeText(booking.ref).then(() => toast('نُسخ رقم المرجع.'), failed);
    };

    const detail = (iconName, label, value) => h('li', { class: 'done__detail' },
      icon(iconName),
      h('div', null, h('span', { class: 'done__label' }, label), h('span', { class: 'done__value' }, value)));

    return h('section', { class: 'panel panel--done' },
      h('div', { class: 'done__badge', 'aria-hidden': 'true' }, icon('check')),
      h('h3', { class: 'panel__title', tabIndex: -1 }, kind === 'rescheduled' ? 'تم تعديل موعدك' : 'تم تأكيد حجزك'),
      h('p', { class: 'panel__intro' },
        `ننتظرك يوم ${formatDateLong(booking.date)} الساعة ${formatTime12(booking.start)}. يُفضَّل الحضور قبل الموعد بعشر دقائق.`),
      h('div', { class: 'ref-card' },
        h('span', { class: 'ref-card__label' }, 'رقم المرجع'),
        h('strong', { class: 'ref-card__code' }, ltr(booking.ref)),
        h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onClick: copyRef }, icon('copy'), h('span', null, 'نسخ'))),
      h('ul', { class: 'done__details' },
        detail('check', 'الخدمة', svc.name),
        detail('user', 'الطبيب', doctor.name),
        detail('calendar', 'اليوم', formatDateLong(booking.date)),
        detail('clock', 'الوقت', formatTimeRange(booking.start, booking.start + booking.duration))),
      h('p', { class: 'notice notice--info' }, icon('info'),
        h('span', null, 'احتفظ برقم المرجع: ستحتاجه مع رقم جوالك لتعديل الموعد أو إلغائه من قسم «مواعيدي».')),
      h('div', { class: 'done__actions' },
        h('button', { type: 'button', class: 'btn btn--primary', onClick: () => downloadBookingICS(booking) },
          icon('download'), h('span', null, 'أضف إلى التقويم')),
        h('button', { type: 'button', class: 'btn btn--secondary', onClick: startOver },
          icon('plus'), h('span', null, 'حجز موعد آخر')),
        h('button', { type: 'button', class: 'btn btn--ghost', onClick: () => onShowBooking(booking) },
          h('span', null, 'عرض الموعد في «مواعيدي»'))),
      h('p', { class: 'done__demo' }, 'عرض تجريبي — لم يُحجز موعد حقيقي ولم تُرسل أي رسالة.'));
  }

  const VIEWS = {
    service: viewService,
    doctor: viewDoctor,
    datetime: viewDateTime,
    details: viewDetails,
    review: viewReview,
    done: viewDone,
  };

  /* ----- flows started from outside ----- */

  function clearSelection() {
    state.serviceId = null;
    state.doctorChoice = null;
    state.date = null;
    state.slot = null;
    state.result = null;
    state.reschedule = null;
  }

  /** "Book another appointment": keep the patient's details, clear the rest. */
  function startOver() {
    clearSelection();
    state.patient.notes = '';
    go('service');
  }

  function cancelReschedule() {
    clearSelection();
    go('service');
  }

  /** Re-enters step 3 for an existing booking (same service and doctor). */
  function startReschedule(booking) {
    clearSelection();
    state.reschedule = booking;
    state.serviceId = booking.serviceId;
    state.doctorChoice = booking.doctorId;
    state.date = booking.date;
    go('datetime');
  }

  render();

  return {
    startReschedule,
    /** Bookings changed elsewhere (another tab, a cancellation): refresh what is on screen. */
    refresh() {
      if (state.stage === 'datetime' && dateTimeView) dateTimeView.refresh();
    },
    /** Demo data was reset: any in-progress or finished flow is no longer meaningful. */
    restart() {
      clearSelection();
      go('service', { focus: false });
    },
    get stage() { return state.stage; },
  };
}
