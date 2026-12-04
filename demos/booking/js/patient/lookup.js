/**
 * "مواعيدي" — find a booking by mobile number + reference, then cancel it,
 * reschedule it (hands over to the wizard) or export it to a calendar.
 */

import { getDoctor, getService } from '../core/catalog.js';
import { formatDateLong, formatTime12, formatTimeRange } from '../core/time.js';
import { canPatientModify } from '../core/scheduling.js';
import { validateMobile, validateReference } from '../core/validation.js';
import { h } from '../ui/dom.js';
import { avatar, field, icon, ltr, statusChip } from '../ui/components.js';
import { confirmDialog, toast } from '../ui/feedback.js';
import { downloadBookingICS } from './wizard.js';

/**
 * @param {object} options
 * @param {HTMLElement} options.root
 * @param {object} options.store
 * @param {{mobile: string, ref: string}} options.demo   ready-made booking visitors can try
 * @param {(booking: object) => void} options.onReschedule
 * @param {() => void} [options.onChanged]               a booking was cancelled
 */
export function createLookup({ root, store, demo, onReschedule, onChanged = () => {} }) {
  let current = null; // { mobile, ref } of the booking on screen

  const mobileInput = h('input', {
    class: 'input input--ltr', id: 'lk-mobile', name: 'mobile', type: 'tel', inputmode: 'numeric', dir: 'ltr',
    autocomplete: 'tel-national', placeholder: '05XXXXXXXX', maxlength: '18', 'aria-required': 'true',
  });
  const refInput = h('input', {
    class: 'input input--ltr', id: 'lk-ref', name: 'reference', type: 'text', dir: 'ltr', autocomplete: 'off',
    autocapitalize: 'characters', spellcheck: 'false', placeholder: 'NQ-XXXXX', maxlength: '12', 'aria-required': 'true',
  });
  const fields = {
    mobile: field({ id: 'lk-mobile', label: 'رقم الجوال', hint: 'الرقم الذي استخدمته عند الحجز.', control: mobileInput }),
    ref: field({ id: 'lk-ref', label: 'رقم المرجع', hint: 'ظهر لك بعد تأكيد الحجز، مثل NQ-AB123.', control: refInput }),
  };
  const result = h('div', { class: 'lookup__result', 'aria-live': 'polite' });

  const form = h('form', {
    class: 'lookup__form',
    novalidate: true,
    onSubmit: (event) => {
      event.preventDefault();
      submit();
    },
  },
  fields.mobile.el,
  fields.ref.el,
  h('button', { type: 'submit', class: 'btn btn--primary lookup__submit' }, icon('search'), h('span', null, 'عرض الموعد')));

  const demoHint = h('p', { class: 'lookup__demo' },
    icon('sparkle'),
    h('span', null, 'للتجربة السريعة: '),
    h('button', { type: 'button', class: 'link-btn', onClick: () => show(demo.mobile, demo.ref) }, 'اعرض الحجز التجريبي الجاهز'));

  root.replaceChildren(h('div', { class: 'lookup' }, h('div', { class: 'lookup__card' }, form, demoHint), result));

  function submit() {
    const mobile = validateMobile(mobileInput.value);
    const ref = validateReference(refInput.value);
    fields.mobile.setError(mobile.ok ? '' : mobile.error);
    fields.ref.setError(ref.ok ? '' : ref.error);
    if (!mobile.ok) {
      mobileInput.focus();
      return;
    }
    if (!ref.ok) {
      refInput.focus();
      return;
    }
    show(mobile.value, ref.value);
  }

  /** Fills the form and displays the matching booking (or a "not found" message). */
  function show(mobile, ref) {
    mobileInput.value = mobile;
    refInput.value = ref;
    fields.mobile.setError('');
    fields.ref.setError('');
    current = { mobile, ref };
    renderResult();
  }

  function renderResult() {
    if (!current) {
      result.replaceChildren();
      return;
    }
    const booking = store.findBooking(current.mobile, current.ref);
    if (!booking) {
      result.replaceChildren(h('div', { class: 'empty empty--card' }, icon('search'),
        h('p', null, 'لم نجد حجزًا بهذه البيانات. تأكّد من رقم الجوال ورقم المرجع ثم حاول مرة أخرى.')));
      return;
    }
    result.replaceChildren(bookingCard(booking));
  }

  function bookingCard(booking) {
    const service = getService(booking.serviceId);
    const doctor = getDoctor(booking.doctorId);
    const modifiable = canPatientModify(booking, store.now());

    let note = null;
    if (!modifiable) {
      if (booking.status === 'cancelled') note = 'أُلغي هذا الموعد. يمكنك حجز موعد جديد في أي وقت.';
      else if (booking.status === 'confirmed') note = 'حان وقت هذا الموعد، لذلك لم يعد تعديله أو إلغاؤه متاحًا من هنا.';
      else note = 'هذا الموعد منتهٍ.';
    }

    return h('article', { class: 'booking-card' },
      h('header', { class: 'booking-card__head' },
        h('div', null,
          h('p', { class: 'booking-card__ref' }, 'المرجع ', ltr(booking.ref)),
          h('h3', { class: 'booking-card__title', tabIndex: -1 }, service ? service.name : 'موعد')),
        statusChip(booking.status)),
      h('div', { class: 'booking-card__body' },
        doctor
          ? h('div', { class: 'booking-card__doctor' }, avatar(doctor),
            h('div', null, h('strong', null, doctor.name), h('span', null, doctor.title)))
          : null,
        h('ul', { class: 'booking-card__meta' },
          h('li', null, icon('calendar'), h('span', null, formatDateLong(booking.date))),
          h('li', null, icon('clock'), h('span', null, formatTimeRange(booking.start, booking.start + booking.duration))),
          h('li', null, icon('user'), h('span', null, booking.patient.name)))),
      note ? h('p', { class: 'booking-card__note' }, note) : null,
      modifiable
        ? h('div', { class: 'booking-card__actions' },
          h('button', { type: 'button', class: 'btn btn--secondary', onClick: () => onReschedule(booking) },
            icon('edit'), h('span', null, 'تعديل الموعد')),
          h('button', { type: 'button', class: 'btn btn--ghost', onClick: () => downloadBookingICS(booking) },
            icon('download'), h('span', null, 'أضف إلى التقويم')),
          h('button', { type: 'button', class: 'btn btn--danger-ghost', onClick: () => cancel(booking) },
            icon('x'), h('span', null, 'إلغاء الموعد')))
        : null);
  }

  async function cancel(booking) {
    const service = getService(booking.serviceId);
    const confirmed = await confirmDialog({
      title: 'إلغاء الموعد؟',
      message: `سيُلغى موعد «${service ? service.name : 'الزيارة'}» يوم ${formatDateLong(booking.date)} الساعة ${formatTime12(booking.start)}، ويصبح وقته متاحًا لمراجع آخر.`,
      confirmLabel: 'نعم، ألغِ الموعد',
      cancelLabel: 'تراجع',
      danger: true,
    });
    if (!confirmed) return;

    const outcome = store.cancelBooking({ ref: booking.ref, mobile: booking.patient.mobile });
    if (outcome.ok) toast('أُلغي الموعد، وأصبح وقته متاحًا من جديد.');
    else toast('تعذّر إلغاء الموعد — ربما تغيّرت حالته.', { tone: 'error' });
    renderResult();
    onChanged();
  }

  return {
    show,
    /** Re-reads the booking on screen (after a change made elsewhere). */
    refresh: renderResult,
    clear() {
      current = null;
      mobileInput.value = '';
      refInput.value = '';
      renderResult();
    },
    focus() {
      const heading = result.querySelector('.booking-card__title');
      (heading ?? mobileInput).focus({ preventScroll: true });
    },
  };
}
