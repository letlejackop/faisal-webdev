/**
 * Small presentational building blocks shared by the patient and clinic pages.
 */

import { STATUS_LABELS } from '../core/catalog.js';
import { h } from './dom.js';
import { iconMarkup } from './icons.js';

export function icon(name, className = '') {
  return h('span', { class: `icon${className ? ` ${className}` : ''}`, 'aria-hidden': 'true', html: iconMarkup(name) });
}

const AVATAR_MARKUP = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">'
  + '<circle cx="24" cy="19" r="8" fill="currentColor"/>'
  + '<path d="M8 46c0-9.4 7.2-15 16-15s16 5.6 16 15z" fill="currentColor"/></svg>';

/** Abstract portrait tinted with the doctor's colour (no photos in this demo). */
export function avatar(doctor, className = '') {
  return h('span', {
    class: `avatar${className ? ` ${className}` : ''}`,
    'aria-hidden': 'true',
    style: { '--avatar': doctor.color },
    html: AVATAR_MARKUP,
  });
}

export function statusChip(status) {
  return h('span', { class: `status status--${status}` }, STATUS_LABELS[status] ?? status);
}

/** Wraps Latin / numeric strings (references, phone numbers) so they read left-to-right inside RTL text. */
export function ltr(text, className = '') {
  return h('bdi', { class: `ltr${className ? ` ${className}` : ''}`, dir: 'ltr' }, text);
}

/**
 * Labelled form field with hint and a polite live region for its error.
 * @returns {{el: HTMLElement, control: HTMLElement, setError: (message?: string) => void}}
 */
export function field({ id, label, hint = '', control, optional = false }) {
  const error = h('p', { class: 'field__error', id: `${id}-error`, 'aria-live': 'polite' });
  control.setAttribute('aria-describedby', [hint ? `${id}-hint` : '', `${id}-error`].filter(Boolean).join(' '));
  const el = h('div', { class: 'field' },
    h('label', { class: 'field__label', for: id }, label, optional ? h('span', { class: 'field__optional' }, ' (اختياري)') : null),
    control,
    hint ? h('p', { class: 'field__hint', id: `${id}-hint` }, hint) : null,
    error,
  );
  return {
    el,
    control,
    setError(message = '') {
      error.textContent = message;
      control.setAttribute('aria-invalid', message ? 'true' : 'false');
      el.classList.toggle('has-error', Boolean(message));
    },
  };
}

/** <select> built from [{ value, label }] with the given value preselected. */
export function select({ id, options, value, className = 'input', onChange, ariaLabel }) {
  return h('select', { id, class: className, value, onChange, 'aria-label': ariaLabel },
    options.map((option) => h('option', { value: option.value }, option.label)));
}
