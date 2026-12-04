/**
 * Minimal DOM helpers. All user-supplied text goes through text nodes, never
 * through innerHTML; the `html` prop is reserved for trusted markup (icons).
 */

const PROPERTY_KEYS = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'tabIndex', 'readOnly']);

function appendChildren(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === '') continue;
    if (Array.isArray(child)) appendChildren(parent, child);
    else parent.append(child); // strings become text nodes
  }
}

/**
 * Hyperscript-style element factory.
 *   h('button', { class: 'btn', type: 'button', onClick: fn }, 'نص الزر')
 *
 * - `class` sets className, `dataset` and `style` take objects
 * - `onEvent` keys add listeners, known DOM properties are assigned directly
 * - null / undefined / false props are skipped, `true` becomes an empty attribute
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  appendChildren(el, children);
  if (!props) return el;

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style') {
      for (const [name, styleValue] of Object.entries(value)) el.style.setProperty(name, String(styleValue));
    } else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (PROPERTY_KEYS.has(key)) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  return el;
}

export const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Smoothly brings an element into view, honouring reduced-motion. */
export function scrollToElement(el) {
  if (!el || typeof el.scrollIntoView !== 'function') return;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

/** Triggers a client-side file download — nothing leaves the browser. */
export function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: filename, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
