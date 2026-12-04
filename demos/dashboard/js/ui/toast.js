/**
 * Toast notifications — brief confirmation of an action, optionally with an
 * "undo"-style button. The container is an aria-live region (see index.html),
 * so screen readers announce each message without moving focus.
 */

import { icon } from './icons.js';

const ICONS = { success: 'check-circle', error: 'x-circle', info: 'info' };
const MAX_VISIBLE = 3;

/**
 * @param {string} message plain text (inserted with textContent)
 * @param {{tone?: 'success'|'error'|'info', duration?: number, action?: {label: string, onClick: () => void}}} [options]
 */
export function toast(message, { tone = 'success', duration = 4200, action = null } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return { dismiss() {} };

  const el = document.createElement('div');
  el.className = `toast toast--${tone}`;
  el.innerHTML = `
    <span class="toast__icon">${icon(ICONS[tone] || ICONS.info, { size: 18 })}</span>
    <p class="toast__msg"></p>
    ${action ? '<button type="button" class="toast__action"></button>' : ''}
    <button type="button" class="toast__close" aria-label="إغلاق التنبيه">${icon('x', { size: 14 })}</button>`;
  el.querySelector('.toast__msg').textContent = message;

  let timer = null;
  let gone = false;

  function dismiss() {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    el.classList.remove('is-in');
    // Remove after the exit transition (or right away if it never runs).
    setTimeout(() => el.remove(), 220);
  }
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, duration);
  };

  if (action) {
    const button = el.querySelector('.toast__action');
    button.textContent = action.label;
    button.addEventListener('click', () => {
      action.onClick();
      dismiss();
    });
  }
  el.querySelector('.toast__close').addEventListener('click', dismiss);
  // Do not let a message vanish while the user is reading or reaching for it.
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', arm);
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('focusout', arm);

  root.append(el);
  while (root.children.length > MAX_VISIBLE) root.firstElementChild.remove();
  void el.offsetWidth; // commit the starting styles so the enter transition runs
  el.classList.add('is-in');
  arm();

  return { dismiss };
}
