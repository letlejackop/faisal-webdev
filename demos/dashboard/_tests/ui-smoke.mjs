/**
 * Headless UI smoke test: boots the real app (js/app.js) on the tiny DOM in
 * dom-shim.mjs and drives it like a user — routing, filters, sorting, bulk
 * actions, drawers, forms, settings, search, keyboard handling.
 *
 *   node _tests/ui-smoke.mjs
 *
 * It cannot judge how things look (no layout engine), but it does prove that
 * every interaction path runs without errors and leaves the right state.
 */

import { Event, installDom } from './dom-shim.mjs';

const MOBILE = process.argv.includes('--mobile');
const dom = installDom({ mobile: MOBILE });
const { document, location } = dom;
document.body.innerHTML = `
  <a class="skip-link" href="#main">skip</a>
  <div id="app" aria-busy="true"><div class="boot"></div></div>
  <div id="overlay-root"></div>
  <div id="toast-root" class="toasts"></div>`;

// Import after the globals exist: modules read matchMedia & co. at load time.
const store = await import('../js/core/store.js');
await import('../js/app.js');

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => root.querySelectorAll(selector);
const main = () => $('#main');
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const FOCUSABLE = 'a, button, input, select, textarea';

function assert(condition, message) {
  if (!condition) throw new Error(message || 'assertion failed');
}
const show = (value) => (value && value.tagName ? `<${value.tagName.toLowerCase()} class="${value.className}">` : JSON.stringify(value));
function equal(actual, expected, message = '') {
  if (actual !== expected) throw new Error(`${message ? `${message}: ` : ''}expected ${show(expected)}, got ${show(actual)}`);
}
function need(selector, root = document) {
  const el = $(selector, root);
  if (!el) throw new Error(`element not found: ${selector}`);
  return el;
}

/** What a real click does: pointer event, focus, default action, click event. */
function click(target) {
  const el = typeof target === 'string' ? need(target) : target;
  assert(el.getClientRects().length > 0, `clicking a hidden element: ${el.outerHTML.slice(0, 80)}`);
  assert(!el.disabled, `clicking a disabled element: ${el.outerHTML.slice(0, 80)}`);
  for (let node = el; node && node.tagName; node = node.parentNode) assert(!node.inert, `clicking inside an inert region: ${el.outerHTML.slice(0, 80)}`);

  el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  if (el.matches(FOCUSABLE)) el.focus();

  const isToggle = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio');
  if (isToggle) {
    if (el.type === 'radio') {
      for (const other of $$(`input[name="${el.name}"]`)) other.checked = false;
      el.checked = true;
    } else {
      el.checked = !el.checked;
    }
  }
  const event = new Event('click', { bubbles: true });
  el.dispatchEvent(event);
  if (isToggle) el.dispatchEvent(new Event('change', { bubbles: true }));
  if (event.defaultPrevented) return;
  if (el.tagName === 'BUTTON' && el.type === 'submit' && el.form) el.form.dispatchEvent(new Event('submit', { bubbles: true }));
  const link = el.closest('a');
  if (link && (link.getAttribute('href') || '').startsWith('#')) location.hash = link.getAttribute('href');
}

function type(target, value) {
  const el = typeof target === 'string' ? need(target) : target;
  el.focus();
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function choose(target, value) {
  const el = typeof target === 'string' ? need(target) : target;
  el.focus();
  el.value = value;
  equal(el.value, String(value), `option "${value}" exists`);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function press(key, init = {}) {
  const event = new Event('keydown', { bubbles: true, key, ...init });
  document.activeElement.dispatchEvent(event);
  return event;
}

function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new Event('hashchange'));
  else location.hash = hash;
}

const toasts = () => $$('#toast-root .toast').map((el) => text($('.toast__msg', el)));
const lastToast = () => toasts().pop() || '';
const overlays = () => $$('#overlay-root .overlay').filter((el) => el.classList.contains('is-open'));
/** The top-most open dialog (closing ones linger in the DOM during their exit transition). */
const top = () => {
  const open = overlays();
  if (!open.length) throw new Error('no open overlay');
  return open[open.length - 1];
};
const DEBOUNCE = 220;
const EXIT = 260;

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
  } catch (error) {
    failures.push({ name, error });
    // Leave a clean slate for the next scenario.
    while (overlays().length) press('Escape');
    await sleep(EXIT);
  }
}

// `--mobile` runs the small-screen scenario instead of the desktop ones
// (the shim's matchMedia then reports a narrow viewport).
const desktop = (name, fn) => (MOBILE ? Promise.resolve() : test(name, fn));
const mobile = (name, fn) => (MOBILE ? test(name, fn) : Promise.resolve());

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

await test('boot: skeleton first, then the shell and the overview', async () => {
  assert($('#app').hasAttribute('aria-busy'), 'skeleton is still shown right after load');
  assert($('.boot'), 'skeleton markup present');
  await sleep(560);
  assert(!$('#app').hasAttribute('aria-busy'), 'app is ready');
  assert(!$('.boot'), 'skeleton replaced');
  equal(text($('.page-title')), 'نظرة عامة');
  equal($$('.nav__item').length, 5);
  equal($('.nav__item[aria-current="page"]').getAttribute('href'), '#/overview');
  assert(document.title.startsWith('نظرة عامة — متجر سَنا'), document.title);
  assert(dom.storage.has(store.DATA_KEY) && dom.storage.has(store.SETTINGS_KEY), 'dataset persisted to localStorage');
  assert(text($('.demo-badge')).includes('عرض تجريبي — بيانات وهمية'));
  equal($('.topbar__link').getAttribute('href'), '../../index.html');
});

await desktop('overview: KPIs, period switch, chart tooltip, donut highlight', async () => {
  equal($$('.kpi').length, 4);
  const revenue30 = text($('.kpi__value'));
  assert($('#revenue-chart svg.lc'), 'line chart drawn');
  assert($$('#revenue-chart .lc__tick--x').length >= 3, 'x-axis labels');

  click('[data-days="7"]');
  equal(need('[data-days="7"]').getAttribute('aria-pressed'), 'true');
  assert(text($('.kpi__value')) !== revenue30, 'KPIs follow the period');
  equal(document.activeElement, $('[data-days="7"]'), 'focus stays on the pressed button after re-render');

  click('[data-days="90"]');
  assert(text($('.kpi__delta')).includes('لا توجد فترة سابقة'), '90 days has nothing to compare with');
  assert(!$('.lc__prev'), 'no comparison line');
  click('[data-days="30"]');
  assert($('.lc__prev'), 'comparison line is back');

  const chart = need('#revenue-chart');
  const tip = need('.chart__tip', chart);
  assert(tip.hidden, 'tooltip hidden initially');
  chart.dispatchEvent(new Event('pointermove', { bubbles: true, clientX: 400 }));
  assert(!tip.hidden && text(tip).includes('الإيرادات'), 'tooltip shows on hover');
  assert($('svg.lc', chart).classList.contains('is-active'));
  chart.focus();
  press('ArrowRight');
  press('ArrowLeft');
  press('Home');
  press('End');
  assert(!tip.hidden, 'keyboard walks the points');
  chart.dispatchEvent(new Event('pointerleave', { bubbles: false, pointerType: 'mouse' }));
  assert(tip.hidden, 'tooltip hides on leave');

  const row = need('.donut__row[data-k="completed"]');
  row.dispatchEvent(new Event('pointerover', { bubbles: true }));
  equal(text($('[data-donut-label]')), 'مكتمل');
  assert($('.donut__seg[data-k="new"]').classList.contains('is-dim'));
  row.dispatchEvent(new Event('pointerout', { bubbles: true }));
  equal(text($('[data-donut-label]')), 'إجمالي الطلبات');
  equal($$('.recent__item').length, 6);
});

await desktop('routing: sections, titles, focus and unknown routes', async () => {
  for (const [hash, title] of [['#/orders', 'الطلبات'], ['#/products', 'المنتجات'], ['#/customers', 'العملاء'], ['#/settings', 'الإعدادات']]) {
    click(`.nav__item[href="${hash}"]`);
    equal(text($('.page-title')), title);
    equal($('.nav__item[aria-current="page"]').getAttribute('href'), hash);
    assert(document.title.startsWith(title), document.title);
    equal(document.activeElement, main(), 'focus moves to the new page');
  }
  go('#/nope');
  assert(text(main()).includes('الصفحة غير موجودة'));
  equal($$('.nav__item[aria-current="page"]').length, 0);
  click($('a.btn', main()));
  equal(text($('.page-title')), 'نظرة عامة');
});

await desktop('orders: tabs, search, payment and date filters, clearing', async () => {
  go('#/orders');
  equal($$('tbody tr').length, 10);
  const total = store.getState().orders.length;
  equal(text($('[data-status="all"] .tab__count')), String(total));

  click('[data-status="completed"]');
  const completed = store.getState().orders.filter((o) => o.status === 'completed').length;
  assert($$('tbody tr .badge').every((b) => text(b) === 'مكتمل'), 'only completed orders');
  assert(text($('.pagination__info')).includes(String(completed)), 'pagination reflects the filter');
  equal(document.activeElement, $('[data-status="completed"]'), 'focus restored on the tab');

  choose('[data-filter="payment"]', 'mada');
  const expected = store.getState().orders.filter((o) => o.status === 'completed' && o.payment === 'mada').length;
  assert(text($('.pagination__info')).includes(` ${expected}`), `completed + mada = ${expected}`);
  assert(!need('[data-action="clear-filters"]').hidden, 'clear button visible');

  const customer = store.getState().customers.find((c) => store.getState().orders.some((o) => o.customerId === c.id));
  type('[data-filter="q"]', customer.name);
  await sleep(DEBOUNCE);
  equal(document.activeElement, $('[data-filter="q"]'), 'typing keeps focus in the search box');
  click('[data-action="clear-filters"]');
  equal($('[data-filter="q"]').value, '');
  equal($('[data-filter="payment"]').value, 'all');
  equal(text($('[data-status="all"] .tab__count')), String(total));

  type('[data-filter="q"]', 'zzzz-لا-يوجد');
  await sleep(DEBOUNCE);
  assert(text(main()).includes('لا توجد طلبات مطابقة'), 'empty state');
  click($('.empty [data-action="clear-filters"]'));
  equal($$('tbody tr').length, 10);

  // Reversed date range is swapped, not rejected.
  choose('[data-filter="from"]', '2099-01-01');
  choose('[data-filter="to"]', '2000-01-01');
  equal($('[data-filter="from"]').value, '2000-01-01');
  equal($('[data-filter="to"]').value, '2099-01-01');
  equal(text($('[data-status="all"] .tab__count')), String(total));
  click('[data-action="clear-filters"]');
});

await desktop('orders: sorting, pagination and page size', async () => {
  go('#/orders');
  click('[data-sort="total"]');
  const totals = store.getState().orders.map((o) => o.total);
  assert(text($('tbody tr td.t-strong')).startsWith(Math.max(...totals).toLocaleString('en-US', { minimumFractionDigits: 2 })), 'highest total first');
  equal($('[data-sort="total"]').closest('th').getAttribute('aria-sort'), 'descending');
  click('[data-sort="total"]');
  equal($('[data-sort="total"]').closest('th').getAttribute('aria-sort'), 'ascending');
  equal($('[data-sort="date"]').closest('th').getAttribute('aria-sort'), 'none');

  click('[data-page="2"]');
  assert(text($('.pagination__info')).includes('11–20'), text($('.pagination__info')));
  equal($('[data-page="2"]').getAttribute('aria-current'), 'page');
  click('[data-fk="page-next"]');
  assert(text($('.pagination__info')).includes('21–30'));
  click('[data-fk="page-prev"]');
  choose('[data-size]', '50');
  equal($$('tbody tr').length, 50);
  assert(text($('.pagination__info')).includes('1–50'));
  choose('[data-size]', '10');
  click('[data-sort="date"]');
  equal($('[data-sort="date"]').closest('th').getAttribute('aria-sort'), 'descending');
});

await desktop('orders: selection, bulk status change and undo', async () => {
  go('#/orders');
  assert(!$('.bulkbar'), 'no bulk bar without a selection');
  const boxes = $$('[data-select]');
  click(boxes[0]);
  click($$('[data-select]')[1]);
  assert(text($('.bulkbar__count')).includes('طلبين'), text($('.bulkbar__count')));
  assert($('[data-select-all]').indeterminate, 'header checkbox is indeterminate');
  equal($$('tr.is-selected').length, 2);

  click('[data-select-all]');
  equal($$('tr.is-selected').length, 10);
  assert(text($('.bulkbar__count')).includes('10 طلبات'));
  click('[data-select-all]');
  assert(!$('.bulkbar'));

  const ids = $$('[data-select]').slice(0, 3).map((box) => box.dataset.select);
  for (const id of ids) click(`[data-select="${id}"]`);
  click('[data-action="bulk-apply"]');
  assert(lastToast().includes('اختر الحالة'), 'asks for a status first');
  const before = ids.map((id) => store.getState().orders.find((o) => o.id === id).status);
  choose('#bulk-status', 'cancelled');
  click('[data-action="bulk-apply"]');
  assert(ids.every((id) => store.getState().orders.find((o) => o.id === id).status === 'cancelled'), 'statuses updated');
  assert(lastToast().includes('«ملغي»'), lastToast());
  assert(!$('.bulkbar'), 'selection cleared');

  const undo = $$('#toast-root .toast__action').pop();
  click(undo);
  equal(ids.map((id) => store.getState().orders.find((o) => o.id === id).status).join(), before.join(), 'undo restores statuses');
});

await desktop('orders: details drawer, status update, focus trap, Esc', async () => {
  go('#/orders');
  const opener = $$('[data-open-order]')[2];
  const orderId = opener.dataset.openOrder;
  click(opener);
  equal(overlays().length, 1);
  const dialog = need('#overlay-root .dialog--drawer');
  equal(dialog.getAttribute('role'), 'dialog');
  equal(dialog.getAttribute('aria-modal'), 'true');
  assert($(`#${dialog.getAttribute('aria-labelledby')}`), 'dialog is labelled by its title');
  equal(document.activeElement, dialog, 'focus moved into the drawer');
  assert($('#app').inert, 'page behind is inert');
  assert(document.documentElement.classList.contains('has-overlay'));
  equal(location.hash, `#/orders?order=${orderId}`, 'drawer is deep-linkable');
  assert(text(dialog).includes('ضريبة القيمة المضافة') && text(dialog).includes('سجل الطلب'));

  // Tab is trapped inside the dialog.
  const controls = $$('a, button, select', dialog);
  controls[controls.length - 1].focus();
  assert(press('Tab').defaultPrevented, 'Tab on the last control wraps');
  equal(document.activeElement, controls[0]);
  assert(press('Tab', { shiftKey: true }).defaultPrevented, 'Shift+Tab on the first control wraps');
  equal(document.activeElement, controls[controls.length - 1]);

  const order = store.getState().orders.find((o) => o.id === orderId);
  const next = order.status === 'shipped' ? 'completed' : 'shipped';
  const events = order.timeline.length;
  click('[data-action="save-status"]');
  assert(lastToast().includes('بهذه الحالة بالفعل'), 'saving the same status is a no-op');
  choose('[data-order-status]', next);
  click('[data-action="save-status"]');
  equal(order.status, next);
  equal($$('.timeline__item', dialog).length, events + 1, 'timeline shows the new event');
  assert(text(dialog).includes('تحديث يدوي'));
  equal($('[data-order-status]').value, next, 'footer select reflects the new status');
  assert(text($(`tr[data-order="${orderId}"]`)).includes(next === 'shipped' ? 'تم الشحن' : 'مكتمل'), 'table behind is updated');

  press('Escape');
  equal(overlays().length, 0);
  assert(!$('#app').inert);
  equal(location.hash, '#/orders');
  equal(document.activeElement, $(`[data-open-order="${orderId}"]`), 'focus returns to the opener');
  await sleep(EXIT);
  equal($$('#overlay-root .overlay').length, 0, 'drawer removed after its exit transition');

  // Row click (not on a control) opens too; the backdrop closes.
  click($('tbody tr td[data-label="التاريخ"]'));
  equal(overlays().length, 1);
  click('#overlay-root .overlay__scrim');
  equal(overlays().length, 0);
  await sleep(EXIT);
});

await desktop('orders: deep links and CSV export', async () => {
  const order = store.getState().orders[42];
  go(`#/orders?order=${order.id}`);
  equal(overlays().length, 1, 'deep link opens the drawer');
  assert(text($('.dialog__title', top())).includes(String(order.number)));
  go('#/customers');
  equal($$('#overlay-root .overlay').length, 0, 'navigation closes overlays immediately');
  equal(location.hash, '#/customers', 'closing by navigation does not rewrite the URL');

  go('#/orders?order=does-not-exist');
  assert(lastToast().includes('تعذّر العثور'));
  equal(overlays().length, 0);

  go('#/orders?status=shipped');
  equal(need('[data-status="shipped"]').getAttribute('aria-pressed'), 'true');
  const shipped = store.getState().orders.filter((o) => o.status === 'shipped');
  dom.downloads.length = 0;
  click('[data-action="export"]');
  equal(dom.downloads.length, 1, 'one file downloaded');
  const bytes = Buffer.from(await dom.downloads[0].arrayBuffer());
  equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf', 'UTF-8 BOM');
  const lines = bytes.toString('utf8').slice(1).trimEnd().split('\r\n');
  equal(lines.length, shipped.length + 1, 'exports the filtered set, not just the page');
  assert(lines.slice(1).every((line) => line.includes('تم الشحن')));
  assert(dom.downloads[0].type.startsWith('text/csv'));
  click('[data-status="all"]');

  // Inherited property names are not statuses: the deep link is ignored.
  for (const bogus of ['constructor', '__proto__', 'toString']) {
    go(`#/orders?status=${bogus}`);
    equal(need('[data-status="all"]').getAttribute('aria-pressed'), 'true', `?status=${bogus} is ignored`);
    equal($$('tbody tr').length, 10, `?status=${bogus} keeps the list`);
  }
});

await desktop('products: grid, inline stock editing, low-stock highlighting', async () => {
  go('#/products');
  equal($$('.pcard').length, 40);
  const threshold = store.getState().settings.lowStock;
  const healthy = store.getState().products.find((p) => p.stock > threshold + 5);
  const card = need(`.pcard[data-product="${healthy.id}"]`);
  const input = need('[data-stock-input]', card);
  const start = healthy.stock;

  click($('[data-step="1"]', card));
  equal(healthy.stock, start + 1);
  equal(input.value, String(start + 1));
  equal(document.activeElement, $('[data-step="1"]', card), 'stepping keeps focus (no re-render)');

  type(input, 'abc');
  input.dispatchEvent(new Event('change', { bubbles: true }));
  equal(input.value, String(start + 1), 'invalid input is reverted');
  assert(lastToast().includes('أدخل كمية صحيحة'));

  type(input, '٣');
  input.dispatchEvent(new Event('change', { bubbles: true }));
  equal(healthy.stock, 3, 'Arabic-Indic digits are accepted');
  assert(card.classList.contains('is-low'), 'card is highlighted');
  assert(text($('[data-stock-badge]', card)).includes('مخزون منخفض'));

  type(input, '0');
  input.dispatchEvent(new Event('keydown', { bubbles: true, key: 'Enter' }));
  equal(healthy.stock, 0);
  assert(card.classList.contains('is-out') && !card.classList.contains('is-low'));
  assert($('[data-step="-1"]', card).disabled, 'cannot go below zero');
  assert(text($('[data-stock-badge]', card)).includes('نافد'));

  const outCount = store.getState().products.filter((p) => p.stock === 0).length;
  equal(text($('[data-stock="out"] .chip-btn__count')), String(outCount), 'filter counters follow the edit');
  click('[data-stock="out"]');
  equal($$('.pcard').length, outCount);
  click('[data-stock="all"]');
  type(input.isConnected ? input : need(`.pcard[data-product="${healthy.id}"] [data-stock-input]`), String(start));
  need(`.pcard[data-product="${healthy.id}"] [data-stock-input]`).dispatchEvent(new Event('change', { bubbles: true }));
  equal(healthy.stock, start);
});

await desktop('products: filters, sorting and table view', async () => {
  go('#/products');
  choose('[data-filter="category"]', 'perfume');
  equal($$('.pcard').length, 7);
  type('[data-filter="q"]', 'عطر');
  await sleep(DEBOUNCE);
  assert($$('.pcard').length >= 2 && $$('.pcard').length < 7);
  click('[data-action="clear-filters"]');
  equal($$('.pcard').length, 40);

  choose('[data-sort-select]', 'price:desc');
  const prices = store.getState().products.map((p) => p.price);
  assert(text($('.pcard__price')).startsWith(Math.max(...prices).toLocaleString('en-US', { minimumFractionDigits: 2 })));

  click('[data-view="table"]');
  equal(store.getState().settings.productsView, 'table');
  equal($$('tbody tr').length, 40);
  equal(need('[data-view="table"]').getAttribute('aria-pressed'), 'true');
  click('[data-sort="stock"]');
  equal($('[data-sort="stock"]').closest('th').getAttribute('aria-sort'), 'descending');
  const row = $('tbody tr');
  click($('[data-step="-1"]', row));
  assert(row.isConnected, 'row survives a stock edit');
  click('[data-sort="name"]');
  click('[data-view="grid"]');
  equal($$('.pcard').length, 40);
  equal($('[data-sort-select]').value, 'name:asc');
});

await desktop('products: add, validate, edit and delete', async () => {
  go('#/products');
  click('[data-action="add-product"]');
  const modal = need('#overlay-root .dialog--modal');
  equal(document.activeElement, $('#pf-name'), 'first field is focused');
  equal($('#pf-sku').value, 'ELC-1008', 'SKU suggested for the default category');
  choose('#pf-category', 'home');
  equal($('#pf-sku').value, 'HOM-1008', 'suggestion follows the category');

  click($('button[type="submit"]', modal));
  equal(overlays().length, 1, 'invalid form stays open');
  for (const field of ['name', 'price', 'stock']) {
    assert(!$(`[data-error="${field}"]`).hidden, `${field} error shown`);
    equal($(`#pf-${field}`).getAttribute('aria-invalid'), 'true');
    assert($(`#pf-${field}`).getAttribute('aria-describedby').includes(`pf-${field}-error`));
  }
  assert($('[data-error="sku"]').hidden, 'valid fields have no error');
  assert(!$('[data-form-alert]').hidden);
  equal(document.activeElement, $('#pf-name'), 'focus goes to the first invalid field');

  type('#pf-name', 'مبخرة فخار يدوية');
  assert($('[data-error="name"]').hidden, 'error clears while typing');
  type('#pf-price', '١٢٩٫٥');
  type('#pf-stock', '14');
  type('#pf-sku', 'elc-1001');
  click($('button[type="submit"]', modal));
  assert(text($('[data-error="sku"]')).includes('مستخدم'), 'duplicate SKU rejected');
  type('#pf-sku', 'hom-2001');
  click($('button[type="submit"]', modal));

  equal(overlays().length, 0, 'modal closes after saving');
  equal(store.getState().products.length, 41);
  const created = store.getState().products[0];
  equal(created.name, 'مبخرة فخار يدوية');
  equal(created.price, 129.5);
  equal(created.sku, 'HOM-2001');
  assert(lastToast().includes('تمت إضافة'));
  assert($(`.pcard[data-product="${created.id}"]`), 'new product is listed');
  equal(document.activeElement, $('[data-action="add-product"]'), 'focus returns to the add button');
  await sleep(EXIT);

  click(`[data-edit="${created.id}"]`);
  equal(location.hash, `#/products?edit=${created.id}`);
  equal($('#pf-name').value, 'مبخرة فخار يدوية');
  type('#pf-price', '99');
  click($('button[type="submit"]', top()));
  equal(created.price, 99);
  equal(location.hash, '#/products');
  await sleep(EXIT);

  click(`[data-edit="${created.id}"]`);
  click('[data-action="delete-product"]');
  equal(overlays().length, 2, 'confirm dialog stacks on the form');
  equal($('.dialog', top()).getAttribute('role'), 'alertdialog');
  assert(overlays()[0].inert, 'form underneath is inert');
  press('Escape');
  equal(overlays().length, 1, 'Esc closes only the confirm');
  equal(store.getState().products.length, 41);
  click('[data-action="delete-product"]');
  click($('[data-confirm]', top()));
  await sleep(20); // confirmDialog resolves through a promise
  equal(store.getState().products.length, 40);
  equal(overlays().length, 0);
  assert(lastToast().includes('تم حذف'));
  equal(document.activeElement, $('[data-fk="add-product"]'), 'focus lands on the add button after a delete');
  await sleep(EXIT);

  go(`#/products?edit=${store.getState().products[5].id}`);
  equal(overlays().length, 1, 'edit deep link opens the form');
  click($('[data-dismiss]', top()));
  await sleep(EXIT);
});

await desktop('customers: filters, sorting and profile drawer', async () => {
  go('#/customers');
  equal($$('tbody tr').length, 10);
  choose('[data-filter="city"]', 'جدة');
  assert($$('tbody tr td[data-label="المدينة"]').every((cell) => text(cell) === 'جدة'));
  choose('[data-filter="segment"]', 'vip');
  assert($$('tbody tr .badge').every((b) => text(b) === 'عميل مميز'));
  click('[data-action="clear-filters"]');
  click('[data-sort="orders"]');
  equal($('[data-sort="orders"]').closest('th').getAttribute('aria-sort'), 'descending');
  click('[data-sort="spend"]');

  const opener = $('[data-open-customer]');
  const id = opener.dataset.openCustomer;
  click(opener);
  const dialog = need('#overlay-root .dialog--drawer');
  equal(location.hash, `#/customers?customer=${id}`);
  const count = store.getState().orders.filter((o) => o.customerId === id).length;
  equal($$('.mini-order', dialog).length, count);
  assert(count >= 3, 'top spender has several orders');

  click($('.mini-order', dialog));
  equal(text($('.page-title')), 'الطلبات', 'order link navigates to Orders');
  equal(overlays().length, 1, '…and opens that order');
  assert(text($('.dialog__title', top())).includes('#'));
  click($('.person a.btn', top()));
  equal(text($('.page-title')), 'العملاء', 'the "customer profile" link leads back to the customer');
  equal(overlays().length, 1);
  press('Escape');
  await sleep(EXIT);
});

await desktop('settings: store form, currency, theme and language note', async () => {
  go('#/settings');
  type('#set-name', ' ');
  click($('[data-form="store"] button[type="submit"]'));
  assert(!$('[data-error="storeName"]').hidden, 'name is required');
  equal($('#set-name').getAttribute('aria-invalid'), 'true');
  type('#set-name', 'متجر الواحة');
  type('#set-low', '25');
  click($('[data-form="store"] button[type="submit"]'));
  equal(store.getState().settings.storeName, 'متجر الواحة');
  equal(store.getState().settings.lowStock, 25);
  equal(text($('[data-store-name]')), 'متجر الواحة', 'sidebar shows the new name');
  assert(document.title.includes('متجر الواحة'));
  assert(lastToast().includes('تم حفظ'));

  equal(text($('[data-preview]')), '1,234.50 ر.س');
  click('input[name="currency"][value="sar_code"]');
  equal(text($('[data-preview]')), '1,234.50 SAR');
  click('input[name="decimals"]');
  equal(text($('[data-preview]')), '1,235 SAR');
  click('input[name="decimals"]');
  click('input[name="currency"][value="sar_ar"]');

  click('input[name="theme"][value="dark"]');
  equal(document.documentElement.dataset.theme, 'dark');
  click('[data-action="toggle-theme"]');
  equal(document.documentElement.dataset.theme, 'light');
  assert($('input[name="theme"][value="light"]').checked, 'radios follow the top-bar toggle');
  equal($('#set-name').value, 'متجر الواحة', 'unrelated fields are not re-rendered');
  click('input[name="theme"][value="system"]');
  equal(JSON.parse(dom.storage.get(store.SETTINGS_KEY)).theme, 'system', 'preference persisted');
  assert($('#set-lang').disabled && text(main()).includes('من اليمين إلى اليسار'), 'language note');

  go('#/products');
  const lowNow = store.getState().products.filter((p) => p.stock > 0 && p.stock <= 25).length;
  equal(text($('[data-stock="low"] .chip-btn__count')), String(lowNow), 'new threshold drives the low-stock filter');
});

await desktop('demo reset: confirmation, data and settings restored', async () => {
  go('#/settings');
  click($('#main [data-action="reset-demo"]'));
  equal(overlays().length, 1, 'exactly one confirmation');
  equal(document.activeElement, $('[data-dismiss].btn', top()), 'the safe choice is focused');
  click($('[data-dismiss].btn', top()));
  await sleep(20);
  equal(store.getState().settings.storeName, 'متجر الواحة', 'cancelling changes nothing');
  await sleep(EXIT);

  click($('.sidebar [data-action="reset-demo"]'));
  click($('[data-confirm]', top()));
  await sleep(20);
  equal(store.getState().settings.storeName, 'متجر سَنا');
  equal(store.getState().settings.lowStock, 10);
  equal(store.getState().orders.length, 240);
  equal($('#set-name').value, 'متجر سَنا', 'settings page re-rendered');
  equal(text($('[data-store-name]')), 'متجر سَنا');
  assert(lastToast().includes('أُعيد ضبط'));
  await sleep(EXIT);
});

await desktop('top bar: global search with keyboard, notifications, sidebar', async () => {
  go('#/overview');
  const input = need('#global-search');
  const panel = need('#search-panel');
  press('/');
  equal(document.activeElement, input, '"/" focuses the search');
  type(input, 'عطر');
  await sleep(DEBOUNCE);
  assert(!panel.hidden, 'results open');
  equal(input.getAttribute('aria-expanded'), 'true');
  const options = $$('.search__opt', panel);
  assert(options.length >= 2);
  equal(input.getAttribute('aria-activedescendant'), options[0].id, 'first result is active');
  press('ArrowDown');
  equal(input.getAttribute('aria-activedescendant'), options[1].id);
  assert($$('.search__opt.is-active', panel).length === 1);
  press('ArrowUp');
  press('Escape');
  assert(panel.hidden && input.value === '', 'Esc clears and closes');

  const order = store.getState().orders[10];
  type(input, String(order.number));
  await sleep(DEBOUNCE);
  press('Enter');
  equal(text($('.page-title')), 'الطلبات');
  equal(overlays().length, 1, 'Enter opens the order');
  assert(panel.hidden && input.value === '');
  press('Escape');
  await sleep(EXIT);

  type(input, 'لا-شيء-مطابق');
  await sleep(DEBOUNCE);
  assert(text(panel).includes('لا توجد نتائج'));
  need('#main').dispatchEvent(new Event('pointerdown', { bubbles: true }));
  assert(panel.hidden, 'outside click closes the results');
  input.value = '';

  const bell = need('[data-action="toggle-notifications"]');
  const notifications = need('#notif-panel');
  assert(!$('[data-unread-dot]').hidden, 'unread indicator');
  assert(bell.getAttribute('aria-label').includes('غير مقروءة'), 'unread count is announced before the popover opens');
  click(bell);
  assert(!notifications.hidden);
  equal(bell.getAttribute('aria-expanded'), 'true');
  assert($$('.notif', notifications).length >= 4);
  click($('[data-action="read-all"]', notifications));
  assert($('[data-unread-dot]').hidden);
  equal(bell.getAttribute('aria-label'), 'الإشعارات');
  equal($$('.notif.is-unread', notifications).length, 0);
  press('Escape');
  assert(notifications.hidden, 'Esc closes the popover');
  click(bell);
  click($('.notif', notifications));
  assert(notifications.hidden, 'following a notification closes the popover');
  if (overlays().length) press('Escape');
  await sleep(EXIT);

  const app = need('#app');
  const toggle = need('[data-action="toggle-sidebar"]');
  click(toggle);
  equal(app.dataset.sidebar, 'collapsed');
  equal(toggle.getAttribute('aria-expanded'), 'false');
  equal(store.getState().settings.sidebarCollapsed, true, 'collapse is remembered');
  click(toggle);
  equal(app.dataset.sidebar, 'expanded');
});

await mobile('mobile: the sidebar is an off-canvas menu', async () => {
  const app = need('#app');
  const toggle = need('[data-action="toggle-sidebar"]');
  const page = need('.main-col');
  equal(app.dataset.nav, 'closed');
  equal(toggle.getAttribute('aria-expanded'), 'false');

  click(toggle);
  equal(app.dataset.nav, 'open');
  equal(toggle.getAttribute('aria-expanded'), 'true');
  assert(page.inert, 'the page behind the menu is inert');
  assert(document.activeElement.classList.contains('nav__item'), 'focus moves into the menu');
  equal(app.dataset.sidebar, 'expanded', 'the desktop rail state is untouched');

  press('Escape');
  equal(app.dataset.nav, 'closed');
  assert(!page.inert);
  equal(document.activeElement, toggle, 'focus returns to the menu button');

  click(toggle);
  click('.sidebar-scrim');
  equal(app.dataset.nav, 'closed', 'backdrop closes the menu');

  click(toggle);
  click('.sidebar__close');
  equal(app.dataset.nav, 'closed', 'close button works');

  click(toggle);
  click('.nav__item[href="#/products"]');
  equal(app.dataset.nav, 'closed', 'choosing a section closes the menu');
  assert(!page.inert);
  equal(text($('.page-title')), 'المنتجات');
  equal($$('.pcard').length, 40);

  click(toggle);
  equal(document.activeElement, $('.nav__item[href="#/products"]'), 'the menu opens on the current page');
  press('Escape');
});

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

for (const { name, error } of failures) console.error(`✗ ${name}\n    ${error.stack.split('\n').slice(0, 4).join('\n    ')}\n`);
console.log(`${passed} passed, ${failures.length} failed (${passed + failures.length} UI scenarios${MOBILE ? ', mobile' : ''})`);
dom.restore();
process.exit(failures.length ? 1 : 0);
