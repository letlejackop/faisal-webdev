/**
 * Patient page entry point: wires the store to the booking wizard, the
 * "مواعيدي" lookup and the small live preview in the hero.
 */

import { CLINIC, DOCTORS, getDoctor } from '../core/catalog.js';
import { WEEKDAYS_SHORT, formatDateRelative, formatTime12, parseDateStr, weekdayOf } from '../core/time.js';
import { bookingWindow, dateStatus, findNextAvailable } from '../core/scheduling.js';
import { DEMO_LOOKUP } from '../core/seed.js';
import { STORAGE_KEY } from '../core/storage.js';
import { createStore } from '../core/store.js';
import { h, scrollToElement } from '../ui/dom.js';
import { confirmDialog, toast } from '../ui/feedback.js';
import { createLookup } from './lookup.js';
import { createWizard } from './wizard.js';

const store = createStore();
const lookupSection = document.getElementById('my-bookings');

const lookup = createLookup({
  root: document.getElementById('lookup-root'),
  store,
  demo: DEMO_LOOKUP,
  onReschedule(booking) {
    wizard.startReschedule(booking); // the wizard scrolls itself into view and moves focus
  },
  onChanged() {
    wizard.refresh();
    updateHero();
  },
});

const wizard = createWizard({
  root: document.getElementById('wizard-root'),
  store,
  onCommitted(booking) {
    lookup.show(booking.patient.mobile, booking.ref); // ready in "مواعيدي" without retyping
    updateHero();
  },
  onShowBooking(booking) {
    lookup.show(booking.patient.mobile, booking.ref);
    scrollToElement(lookupSection);
    lookup.focus();
  },
});

/** Live "next available appointment" card in the hero (decorative for assistive tech). */
function updateHero() {
  const snap = store.getSnapshot();
  const next = findNextAvailable({
    doctors: DOCTORS, duration: 30, bookings: snap.bookings, blocks: snap.blocks, now: snap.now, clinic: CLINIC,
  });
  const setText = (id, text) => {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
  };
  const doctor = next ? getDoctor(next.doctorId) : null;
  setText('hero-next-day', next ? formatDateRelative(next.date, snap.now.date) : 'لا مواعيد قريبة');
  setText('hero-next-time', next ? formatTime12(next.start) : '—');
  setText('hero-next-doctor', doctor ? doctor.name : '');
  setText('hero-next-role', doctor ? doctor.title : '');

  const strip = document.getElementById('hero-days');
  if (strip) {
    const from = next ? next.date : snap.now.date;
    const days = bookingWindow(snap.now.date, CLINIC)
      .filter((date) => date >= from && dateStatus(date, snap.now.date, CLINIC) === 'open')
      .slice(0, 5);
    strip.replaceChildren(...days.map((date) => h('span', { class: `hv-day${next && date === next.date ? ' is-active' : ''}` },
      h('small', null, WEEKDAYS_SHORT[weekdayOf(date)]),
      h('b', null, String(parseDateStr(date).d)))));
  }
}

async function resetDemo() {
  const confirmed = await confirmDialog({
    title: 'إعادة ضبط بيانات العرض؟',
    message: 'ستُحذف الحجوزات التي أضفتها في هذا المتصفح وتعود البيانات التجريبية الأصلية.',
    confirmLabel: 'إعادة الضبط',
    cancelLabel: 'تراجع',
  });
  if (!confirmed) return;
  store.reset();
  wizard.restart();
  lookup.clear();
  updateHero();
  toast('أُعيد ضبط بيانات العرض.');
}

for (const button of document.querySelectorAll('[data-action="reset-demo"]')) {
  button.addEventListener('click', resetDemo);
}

// Bookings changed in another tab (for example from the clinic dashboard).
window.addEventListener('storage', (event) => {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  wizard.refresh();
  lookup.refresh();
  updateHero();
});

updateHero();

if (!store.persistent) {
  toast('تعذّر استخدام تخزين المتصفح، لذلك ستبقى بيانات التجربة حتى إغلاق الصفحة فقط.', { tone: 'info', duration: 7000 });
}
