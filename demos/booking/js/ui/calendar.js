/**
 * Custom month calendar (Gregorian, weeks start on Sunday) following the
 * WAI-ARIA grid pattern:
 *   - one tab stop (roving tabindex); arrow keys move by day / week
 *   - Home / End jump to the start / end of the week
 *   - PageUp / PageDown change month, Enter or Space selects
 *   - unavailable days stay focusable so their reason can be read out
 *
 * The widget knows nothing about bookings: the caller supplies
 * `getDayInfo(date) → { status, count }` and receives `onSelect(date)`.
 */

import {
  WEEKDAYS, WEEKDAYS_SHORT, addDays, addMonthsClamped, formatDateLong, formatMonthYear, monthIndex,
  monthMatrix, parseDateStr, shiftMonth, startOfWeek,
} from '../core/time.js';
import { SLOT_FORMS, arPlural } from '../core/text.js';
import { h } from './dom.js';
import { icon } from './components.js';

export const CALENDAR_STATUS_TEXT = {
  open: 'متاح',
  full: 'لا توجد أوقات متاحة',
  off: 'لا يوجد دوام للطبيب في هذا اليوم',
  closed: 'العيادة مغلقة',
  past: 'يوم سابق',
  too_far: 'خارج فترة الحجز المتاحة',
};

let calendarCounter = 0;

/**
 * @param {object} options
 * @param {string} options.today     first selectable day
 * @param {string} options.maxDate   last selectable day
 * @param {string|null} options.selected
 * @param {(date: string) => {status: string, count: number}} options.getDayInfo
 * @param {(date: string) => void} options.onSelect
 * @param {(date: string, info: object) => void} [options.onUnavailable]
 */
export function createCalendar({ today, maxDate, selected = null, getDayInfo, onSelect, onUnavailable }) {
  const titleId = `cal-title-${++calendarCounter}`;
  const hintId = `${titleId}-hint`;
  const first = parseDateStr(today);
  const last = parseDateStr(maxDate);
  const minMonth = monthIndex(first.y, first.m);
  const maxMonth = monthIndex(last.y, last.m);

  let selectedDate = selected;
  let focusDate = selected ?? today;
  let view = (() => {
    const parts = parseDateStr(focusDate);
    return { y: parts.y, m: parts.m };
  })();

  const title = h('h4', { class: 'cal__title', id: titleId, 'aria-live': 'polite' });
  // In RTL the previous month sits on the right, so its arrow points right.
  const prevButton = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'الشهر السابق', onClick: () => changeMonth(-1) }, icon('chevronRight'));
  const nextButton = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'الشهر التالي', onClick: () => changeMonth(1) }, icon('chevronLeft'));
  const body = h('tbody');
  const grid = h('table', { class: 'cal__grid', role: 'grid', 'aria-labelledby': titleId, 'aria-describedby': hintId },
    h('thead', null,
      h('tr', null, WEEKDAYS_SHORT.map((name, index) =>
        h('th', { scope: 'col', abbr: WEEKDAYS[index], class: index === 5 ? 'is-closed' : null }, name)))),
    body,
  );
  const hint = h('p', { class: 'visually-hidden', id: hintId },
    'استخدم مفاتيح الأسهم للتنقل بين الأيام، ومفتاحَي Page Up و Page Down لتغيير الشهر، ومفتاح الإدخال لاختيار اليوم.');
  const el = h('div', { class: 'cal' }, h('div', { class: 'cal__head' }, prevButton, title, nextButton), grid, hint);

  const clamp = (date) => (date < today ? today : date > maxDate ? maxDate : date);
  const inView = (date) => {
    const parts = parseDateStr(date);
    return parts.y === view.y && parts.m === view.m;
  };
  const cellFor = (date) => body.querySelector(`[data-date="${date}"]`);

  function describe(date, info) {
    const status = CALENDAR_STATUS_TEXT[info.status] ?? '';
    const count = info.status === 'open' && info.count > 0 ? `، ${arPlural(info.count, SLOT_FORMS)}` : '';
    const todayNote = date === today ? '، اليوم' : '';
    return `${formatDateLong(date)}${todayNote}، ${status}${count}`;
  }

  function render() {
    title.textContent = formatMonthYear(view.y, view.m);
    const current = monthIndex(view.y, view.m);
    // aria-disabled (not disabled) so a button that reaches its limit keeps keyboard focus.
    prevButton.setAttribute('aria-disabled', current <= minMonth ? 'true' : 'false');
    nextButton.setAttribute('aria-disabled', current >= maxMonth ? 'true' : 'false');

    // Keep exactly one tabbable cell, inside the month on screen.
    if (!inView(focusDate)) {
      const days = monthMatrix(view.y, view.m).flat().filter(Boolean);
      const inRange = days.filter((date) => date >= today && date <= maxDate);
      focusDate = inRange.find((date) => getDayInfo(date).status === 'open') ?? inRange[0] ?? days[0];
    }

    body.replaceChildren(...monthMatrix(view.y, view.m).map((week) =>
      h('tr', null, week.map((date) => {
        if (!date) return h('td', { class: 'cal__blank', 'aria-hidden': 'true' });
        const info = getDayInfo(date);
        const isSelected = date === selectedDate;
        const classes = ['cal__day', `cal__day--${info.status}`];
        if (date === today) classes.push('is-today');
        if (isSelected) classes.push('is-selected');
        return h('td', {
          class: classes.join(' '),
          role: 'gridcell',
          tabIndex: date === focusDate ? 0 : -1,
          'aria-selected': isSelected ? 'true' : 'false',
          'aria-disabled': info.status === 'open' ? null : 'true',
          'aria-current': date === today ? 'date' : null,
          'aria-label': describe(date, info),
          dataset: { date },
        }, h('span', { class: 'cal__num' }, String(parseDateStr(date).d)));
      }))));
  }

  function moveFocus(date) {
    const target = clamp(date);
    const parts = parseDateStr(target);
    focusDate = target;
    view = { y: parts.y, m: parts.m };
    render();
    cellFor(target)?.focus();
  }

  function changeMonth(delta) {
    const next = monthIndex(view.y, view.m) + delta;
    if (next < minMonth || next > maxMonth) return;
    view = shiftMonth(view.y, view.m, delta);
    render();
  }

  function select(date) {
    const info = getDayInfo(date);
    if (info.status !== 'open') {
      if (onUnavailable) onUnavailable(date, info);
      return;
    }
    selectedDate = date;
    focusDate = date;
    render();
    cellFor(date)?.focus();
    onSelect(date);
  }

  grid.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-date]');
    if (cell) select(cell.dataset.date);
  });

  grid.addEventListener('keydown', (event) => {
    const cell = event.target.closest('[data-date]');
    if (!cell) return;
    const date = cell.dataset.date;
    let target;
    switch (event.key) {
      // Arrow keys follow the visual order of an RTL grid: left = next day.
      case 'ArrowLeft': target = addDays(date, 1); break;
      case 'ArrowRight': target = addDays(date, -1); break;
      case 'ArrowUp': target = addDays(date, -7); break;
      case 'ArrowDown': target = addDays(date, 7); break;
      case 'Home': target = startOfWeek(date); break;
      case 'End': target = addDays(startOfWeek(date), 6); break;
      case 'PageUp': target = addMonthsClamped(date, -1); break;
      case 'PageDown': target = addMonthsClamped(date, 1); break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        select(date);
        return;
      default:
        return;
    }
    event.preventDefault();
    moveFocus(target);
  });

  render();

  return {
    el,
    /** Re-reads day info (after bookings changed) without moving focus or month. */
    refresh() {
      const hadFocus = body.contains(document.activeElement);
      render();
      if (hadFocus) cellFor(focusDate)?.focus();
    },
    setSelected(date) {
      selectedDate = date;
      if (date) {
        const parts = parseDateStr(date);
        focusDate = date;
        view = { y: parts.y, m: parts.m };
      }
      render();
    },
    get selected() { return selectedDate; },
  };
}
