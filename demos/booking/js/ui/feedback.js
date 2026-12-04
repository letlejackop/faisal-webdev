/**
 * Transient feedback: toasts (polite live region) and modal dialogs built on
 * the native <dialog> element (focus trapping, Esc to close and focus return
 * come from the browser).
 */

import { h } from './dom.js';
import { icon } from './components.js';

const TOAST_ICONS = { success: 'checkCircle', error: 'alert', info: 'info' };

function toastRegion() {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = h('div', { id: 'toast-region', class: 'toast-region', role: 'status', 'aria-live': 'polite' });
    document.body.append(region);
  }
  return region;
}

export function toast(message, { tone = 'success', duration = 4500 } = {}) {
  const node = h('div', { class: `toast toast--${tone}` }, icon(TOAST_ICONS[tone] ?? 'info'), h('span', null, message));
  toastRegion().append(node);
  setTimeout(() => {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 260);
  }, duration);
}

let dialogCounter = 0;

/**
 * Opens a modal dialog.
 * @param {object} options
 * @param {string} options.title
 * @param {Node} options.content
 * @param {boolean} [options.wide]
 * @param {(value: unknown) => void} [options.onClose]  called once, with the value passed to close()
 * @returns {{el: HTMLDialogElement, close: (value?: unknown) => void}}
 */
export function openDialog({ title, content, wide = false, onClose }) {
  const titleId = `dialog-title-${++dialogCounter}`;
  let result;
  let finished = false;

  const dialog = h('dialog', { class: `dialog${wide ? ' dialog--wide' : ''}`, 'aria-labelledby': titleId });

  function finish() {
    if (finished) return;
    finished = true;
    dialog.remove();
    if (onClose) onClose(result);
  }
  function close(value) {
    result = value;
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    else finish();
  }

  dialog.append(
    h('div', { class: 'dialog__head' },
      h('h2', { class: 'dialog__title', id: titleId }, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'إغلاق', onClick: () => close() }, icon('x')),
    ),
    h('div', { class: 'dialog__body' }, content),
  );
  dialog.addEventListener('close', finish);
  // Clicking the backdrop closes the dialog. The backdrop reports the <dialog> itself as the
  // target, so the pointer position is checked too. The press must also have started on the
  // backdrop: a text selection that starts in a field and ends outside the box makes the browser
  // fire the click on the <dialog>, and that must not dismiss a half-filled form.
  const outsideBox = (event) => {
    const box = dialog.getBoundingClientRect();
    return !(event.clientX >= box.left && event.clientX <= box.right
      && event.clientY >= box.top && event.clientY <= box.bottom);
  };
  let pressedOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedOnBackdrop = event.target === dialog && outsideBox(event);
  });
  dialog.addEventListener('click', (event) => {
    const fromBackdrop = pressedOnBackdrop;
    pressedOnBackdrop = false;
    if (event.target !== dialog || !fromBackdrop) return;
    if (outsideBox(event)) close();
  });

  document.body.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');

  return { el: dialog, close };
}

/** Yes/No confirmation. Resolves to true only when the confirm button is pressed. */
export function confirmDialog({ title, message, confirmLabel = 'تأكيد', cancelLabel = 'تراجع', danger = false }) {
  return new Promise((resolve) => {
    const cancelButton = h('button', { type: 'button', class: 'btn btn--secondary', autofocus: true }, cancelLabel);
    const confirmButton = h('button', { type: 'button', class: `btn ${danger ? 'btn--danger' : 'btn--primary'}` }, confirmLabel);
    const dialog = openDialog({
      title,
      content: h('div', null,
        typeof message === 'string' ? h('p', { class: 'dialog__text' }, message) : message,
        h('div', { class: 'dialog__foot' }, cancelButton, confirmButton),
      ),
      onClose: (value) => resolve(value === true),
    });
    cancelButton.addEventListener('click', () => dialog.close(false));
    confirmButton.addEventListener('click', () => dialog.close(true));
  });
}
