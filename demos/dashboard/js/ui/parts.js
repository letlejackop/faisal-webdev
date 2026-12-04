/**
 * Shared HTML snippets (badges, money, avatars, pagination…).
 * Each function returns a string; dynamic text is escaped here so callers
 * can interpolate the result directly.
 */

import { CATEGORY_BY_ID, STATUS_BY_ID } from '../core/constants.js';
import { currencySymbol, fmtAmount, fmtNumber } from '../core/format.js';
import { pageList } from '../core/query.js';
import { attr, cls, esc } from './dom.js';
import { icon } from './icons.js';

/**
 * Amount + currency. The number sits in its own LTR run so a minus sign or
 * decimal point can never be reordered by the surrounding right-to-left text.
 */
export function money(value) {
  return `<span class="money"><span class="money__n" dir="ltr">${fmtAmount(value)}</span><span class="money__c">${esc(currencySymbol())}</span></span>`;
}

/** A number (or code like "#10418") that must read left-to-right. */
export function ltr(text) {
  return `<span class="ltr" dir="ltr">${esc(text)}</span>`;
}

export function badge(label, tone = 'gray', { dot = true } = {}) {
  return `<span class="badge tone-${tone}">${dot ? '<span class="badge__dot"></span>' : ''}${esc(label)}</span>`;
}

export function statusBadge(statusId) {
  const status = STATUS_BY_ID[statusId];
  return status ? badge(status.label, status.tone) : badge(statusId, 'gray');
}

/** 'out' | 'low' | 'ok' -> stock badge. */
export function stockBadge(level) {
  if (level === 'out') return badge('نافد', 'red');
  if (level === 'low') return badge('مخزون منخفض', 'amber');
  return badge('متوفر', 'green');
}

const AVATAR_TONES = ['blue', 'violet', 'green', 'amber', 'red', 'gray'];

/** Initial-letter avatar with a stable colour derived from the name. */
export function avatar(name, size = 'md') {
  const text = String(name || '؟');
  let hash = 0;
  for (const char of text) hash = (hash + char.codePointAt(0)) % 997;
  return `<span class="avatar avatar--${size} tone-${AVATAR_TONES[hash % AVATAR_TONES.length]}" aria-hidden="true">${esc(text.charAt(0))}</span>`;
}

/** Product "image": the demo ships no photos, so each category has an icon tile. */
export function productThumb(product, size = 'md') {
  const category = (product && CATEGORY_BY_ID[product.category]) || { icon: 'package', tone: 'gray' };
  const px = size === 'lg' ? 36 : size === 'sm' ? 16 : 18;
  return `<span class="thumb thumb--${size} tone-${category.tone}" aria-hidden="true">${icon(category.icon, { size: px })}</span>`;
}

/**
 * @param {{icon?: string, title: string, text?: string, action?: string}} options
 *        `action` is trusted HTML (usually a button).
 */
export function emptyState({ icon: name = 'inbox', title, text = '', action = '' }) {
  return `
    <div class="empty">
      <span class="empty__icon">${icon(name, { size: 22 })}</span>
      <h3 class="empty__title">${esc(title)}</h3>
      ${text ? `<p class="empty__text">${esc(text)}</p>` : ''}
      ${action}
    </div>`;
}

/** Sortable column header. `sort` is the current { key, dir }. */
export function sortTh(key, label, sort, className = '') {
  const active = sort.key === key;
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  const glyph = active ? (sort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'sort';
  return `
    <th role="columnheader" scope="col" aria-sort="${ariaSort}"${className ? ` class="${className}"` : ''}>
      <button type="button" class="${cls('th-sort', active && 'is-active')}" data-sort="${key}" data-fk="sort-${key}">
        <span>${esc(label)}</span>${icon(glyph, { size: 14 })}
      </button>
    </th>`;
}

/** Plain column header. */
export function th(label, className = '') {
  return `<th role="columnheader" scope="col"${className ? ` class="${className}"` : ''}>${esc(label)}</th>`;
}

/** Pagination bar for the object returned by query.paginate(). */
export function pagination(info) {
  if (!info.total) return '';
  const pages = pageList(info.page, info.pages)
    .map((p) =>
      p === '…'
        ? '<span class="page-gap" aria-hidden="true">…</span>'
        : `<button type="button" class="${cls('page-btn', p === info.page && 'is-active')}" data-page="${p}" data-fk="page-${p}" aria-label="الصفحة ${p}"${p === info.page ? ' aria-current="page"' : ''}>${p}</button>`,
    )
    .join('');

  return `
    <nav class="pagination" aria-label="التنقل بين الصفحات">
      <p class="pagination__info">عرض <span dir="ltr">${info.from}–${info.to}</span> من ${fmtNumber(info.total)}</p>
      <label class="pagination__size">
        <span>الصفوف في الصفحة</span>
        <select class="select select--sm" data-size data-fk="page-size">
          ${[10, 25, 50].map((n) => `<option value="${n}"${attr('selected', n === info.size)}>${n}</option>`).join('')}
        </select>
      </label>
      <div class="pagination__pages">
        <button type="button" class="page-btn" data-page="${info.page - 1}" data-fk="page-prev" aria-label="الصفحة السابقة"${attr('disabled', info.page <= 1)}>${icon('chevron-right', { size: 16 })}</button>
        ${pages}
        <button type="button" class="page-btn" data-page="${info.page + 1}" data-fk="page-next" aria-label="الصفحة التالية"${attr('disabled', info.page >= info.pages)}>${icon('chevron-left', { size: 16 })}</button>
      </div>
    </nav>`;
}

/**
 * Change versus the previous period.
 * @param {number|null} value percent change, or percentage points
 * @param {{unit?: 'percent'|'points', goodWhen?: 'up'|'down'}} [options]
 *        `goodWhen: 'down'` is for metrics where a drop is good news (returns).
 */
export function deltaChip(value, { unit = 'percent', goodWhen = 'up' } = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '<span class="delta delta--flat" title="لا توجد فترة سابقة للمقارنة"><span aria-hidden="true">—</span><span class="sr-only">لا توجد بيانات للمقارنة</span></span>';
  }
  const rounded = Math.round(value * 10) / 10;
  const direction = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
  const mood = direction === 'flat' ? 'flat' : direction === goodWhen ? 'good' : 'bad';
  const word = direction === 'up' ? 'ارتفاع' : direction === 'down' ? 'انخفاض' : 'بلا تغيير';
  const amount = fmtNumber(Math.abs(rounded), 1);
  const text = unit === 'points' ? `<span dir="ltr">${amount}</span> نقطة` : `<span dir="ltr">${amount}%</span>`;
  const glyph = direction === 'flat' ? '' : icon(direction === 'up' ? 'trend-up' : 'trend-down', { size: 14 });
  return `<span class="delta delta--${mood}"><span class="sr-only">${word} </span>${glyph}${text}</span>`;
}

/** <option> list. `items` are { id, label } (or [value, label] pairs). */
export function options(items, selected) {
  return items
    .map((item) => {
      const [value, label] = Array.isArray(item) ? item : [item.id, item.label];
      return `<option value="${esc(value)}"${attr('selected', String(value) === String(selected))}>${esc(label)}</option>`;
    })
    .join('');
}
