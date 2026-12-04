/**
 * Small DOM utilities shared by the views.
 *
 * Rendering strategy of the whole app: views build HTML strings (always
 * passing dynamic text through `esc`) and swap them into a region with
 * `patch`, then handle interaction through delegated listeners on the view
 * root. No virtual DOM — at this size it would be machinery for its own sake.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text for safe interpolation into HTML (content or attribute). */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/**
 * Replace a region's HTML without losing the user's place.
 * Any focusable element can carry a stable `data-fk` ("focus key"); if the
 * focused element is inside the region, the element with the same key gets
 * focus again after the swap (with the caret restored for text inputs).
 */
export function patch(container, html) {
  if (!container) return;
  const active = document.activeElement;
  const key = active && container.contains(active) ? active.getAttribute('data-fk') : null;
  let caret = null;
  if (key) {
    try {
      if (typeof active.selectionStart === 'number') caret = [active.selectionStart, active.selectionEnd];
    } catch {
      /* number/date inputs do not expose a caret */
    }
  }

  container.innerHTML = html;

  if (key) {
    const next = container.querySelector(`[data-fk="${cssEscape(key)}"]`);
    if (next) {
      next.focus({ preventScroll: true });
      if (caret) {
        try {
          next.setSelectionRange(caret[0], caret[1]);
        } catch {
          /* not a text control */
        }
      }
    }
  }
}

function cssEscape(value) {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');
}

/** Delay calls until `wait` ms have passed without a new one. */
export function debounce(fn, wait = 150) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/** `cls('btn', active && 'is-active')` -> "btn is-active" */
export function cls(...names) {
  return names.filter(Boolean).join(' ');
}

/** Render `selected` / `checked` style boolean attributes. */
export function attr(name, on) {
  return on ? ` ${name}` : '';
}

export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
