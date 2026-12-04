/**
 * Overlays: side drawer, modal dialog and confirm dialog.
 *
 * One small manager gives all three the same accessible behaviour:
 *  - role="dialog" + aria-modal + aria-labelledby (title);
 *  - focus moves into the dialog, Tab/Shift+Tab are trapped inside it,
 *    Esc or a click on the backdrop closes it;
 *  - the page behind is made `inert` and cannot scroll;
 *  - on close, focus returns to the control that opened the dialog.
 * Overlays stack (e.g. a confirm dialog on top of the product form).
 */

import { patch } from './dom.js';
import { icon } from './icons.js';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const EXIT_MS = 200;
const stack = [];
let sequence = 0;
let listening = false;

function focusableIn(panel) {
  return [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
}

function onKeydown(event) {
  const top = stack[stack.length - 1];
  if (!top) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    top.close();
    return;
  }
  if (event.key !== 'Tab') return;

  const items = focusableIn(top.panel);
  if (!items.length) {
    event.preventDefault();
    top.panel.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const outside = !top.panel.contains(active);
  if (event.shiftKey && (active === first || active === top.panel || outside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || outside)) {
    event.preventDefault();
    first.focus();
  }
}

/** Only the top-most overlay is interactive; everything under it is inert. */
function syncBackground() {
  const app = document.getElementById('app');
  if (app) app.inert = stack.length > 0;
  stack.forEach((entry, index) => {
    entry.el.inert = index < stack.length - 1;
  });
  document.documentElement.classList.toggle('has-overlay', stack.length > 0);

  if (stack.length && !listening) {
    document.addEventListener('keydown', onKeydown, true);
    listening = true;
  } else if (!stack.length && listening) {
    document.removeEventListener('keydown', onKeydown, true);
    listening = false;
  }
}

/**
 * @param {object} options
 * @param {'drawer'|'modal'} options.kind
 * @param {string} options.title    trusted HTML (escape dynamic parts)
 * @param {string} [options.subtitle] trusted HTML
 * @param {string} options.body     trusted HTML
 * @param {string} [options.footer] trusted HTML
 * @param {'sm'|'md'} [options.size]
 * @param {string} [options.role]   'dialog' (default) or 'alertdialog'
 * @param {(handle: object) => void} [options.onOpen] wire up events here
 * @param {(result: any, reason: string) => void} [options.onClose]
 */
function open({ kind, title, subtitle = '', body, footer = '', size = 'md', role = 'dialog', onOpen, onClose }) {
  const id = `ov-${++sequence}`;
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const openerKey = opener ? opener.getAttribute('data-fk') : null;

  const el = document.createElement('div');
  el.className = `overlay overlay--${kind}`;
  el.innerHTML = `
    <div class="overlay__scrim" data-dismiss></div>
    <section class="dialog dialog--${kind} dialog--${size}" role="${role}" aria-modal="true" aria-labelledby="${id}-title" tabindex="-1">
      <header class="dialog__head">
        <div class="dialog__titles">
          <h2 class="dialog__title" id="${id}-title">${title}</h2>
          <p class="dialog__sub"${subtitle ? '' : ' hidden'}>${subtitle}</p>
        </div>
        <button type="button" class="icon-btn" data-dismiss aria-label="إغلاق">${icon('x')}</button>
      </header>
      <div class="dialog__body">${body}</div>
      <footer class="dialog__foot"${footer ? '' : ' hidden'}>${footer}</footer>
    </section>`;

  const panel = el.querySelector('.dialog');
  const bodyEl = el.querySelector('.dialog__body');
  const footEl = el.querySelector('.dialog__foot');
  let closed = false;

  const handle = {
    el,
    panel,
    body: bodyEl,
    foot: footEl,
    get isOpen() {
      return !closed;
    },
    setTitle(html) {
      el.querySelector('.dialog__title').innerHTML = html;
    },
    setSubtitle(html) {
      const sub = el.querySelector('.dialog__sub');
      sub.innerHTML = html;
      sub.hidden = !html;
    },
    /** Re-render the body, keeping focus on the same control (see dom.patch). */
    setBody(html) {
      patch(bodyEl, html);
    },
    setFooter(html) {
      patch(footEl, html);
      footEl.hidden = !html;
    },
    /**
     * @param {any} [result] passed to onClose
     * @param {{instant?: boolean, restoreFocus?: boolean, reason?: string}} [how]
     *        `reason` is forwarded to onClose ('navigation' when the route changed)
     */
    close(result, { instant = false, restoreFocus = true, reason = 'dismiss' } = {}) {
      if (closed) return;
      closed = true;
      const index = stack.indexOf(handle);
      if (index !== -1) stack.splice(index, 1);
      syncBackground();

      if (restoreFocus) {
        // The opener may have been re-rendered meanwhile: find its twin by focus key.
        let target = opener && opener.isConnected ? opener : null;
        if (!target && openerKey) target = document.querySelector(`[data-fk="${openerKey.replace(/["\\]/g, '\\$&')}"]`);
        if (target) target.focus({ preventScroll: true });
      }

      el.classList.remove('is-open');
      if (instant) el.remove();
      else setTimeout(() => el.remove(), EXIT_MS);
      if (onClose) onClose(result, reason);
    },
  };

  el.addEventListener('click', (event) => {
    if (event.target.closest('[data-dismiss]')) handle.close();
  });

  document.getElementById('overlay-root').append(el);
  stack.push(handle);
  syncBackground();

  if (onOpen) onOpen(handle);

  // Reading a layout property commits the "closed" styles first, so adding the
  // class below animates from them instead of jumping straight to the end state.
  void panel.offsetWidth;
  el.classList.add('is-open');
  (panel.querySelector('[data-autofocus]') || panel).focus({ preventScroll: true });

  return handle;
}

/** Side panel for record details (order, customer). */
export function openDrawer(options) {
  return open({ ...options, kind: 'drawer' });
}

/** Centered dialog for forms. */
export function openModal(options) {
  return open({ ...options, kind: 'modal' });
}

/**
 * Ask the user to confirm an action.
 * @returns {Promise<boolean>} true when confirmed
 */
export function confirmDialog({ title, message, confirmLabel = 'تأكيد', cancelLabel = 'إلغاء', danger = false }) {
  return new Promise((resolve) => {
    open({
      kind: 'modal',
      size: 'sm',
      role: 'alertdialog',
      title,
      body: `<p class="dialog__text">${message}</p>`,
      footer: `
        <button type="button" class="btn" data-dismiss${danger ? ' data-autofocus' : ''}>${cancelLabel}</button>
        <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-confirm${danger ? '' : ' data-autofocus'}>${confirmLabel}</button>`,
      onOpen(handle) {
        handle.foot.querySelector('[data-confirm]').addEventListener('click', () => handle.close(true));
      },
      onClose: (result) => resolve(result === true),
    });
  });
}

/** Close everything at once (used when the route changes). */
export function closeAllOverlays() {
  for (const handle of [...stack].reverse()) {
    handle.close(undefined, { instant: true, restoreFocus: false, reason: 'navigation' });
  }
}

export function hasOpenOverlay() {
  return stack.length > 0;
}
