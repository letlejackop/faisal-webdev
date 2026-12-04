/**
 * Customers — list with lifetime value, order count and last order, plus a
 * profile drawer with the customer's order history.
 */

import { CITIES } from '../core/constants.js';
import { fmtCount, fmtDate, fmtNumber, fmtRelative, NOUNS } from '../core/format.js';
import { customerRows, customerSortValue, filterCustomers, isRevenue, paginate, SEGMENTS, sortRows } from '../core/query.js';
import { replaceHash } from '../core/router.js';
import { getState, subscribe } from '../core/store.js';
import { $, debounce, esc, patch } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openDrawer } from '../ui/overlay.js';
import { avatar, badge, emptyState, ltr, money, options, pagination, sortTh, statusBadge, th } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

export const title = 'العملاء';

const ui = {
  q: '',
  city: 'all',
  segment: 'all',
  sort: { key: 'spend', dir: 'desc' },
  page: 1,
  size: 10,
};

const MOBILE_SORTS = [
  ['spend:desc', 'الأعلى إنفاقًا'],
  ['orders:desc', 'الأكثر طلبًا'],
  ['last:desc', 'آخر طلب: الأحدث'],
  ['name:asc', 'الاسم (أ – ي)'],
];

const hasFilters = () => Boolean(ui.q || ui.city !== 'all' || ui.segment !== 'all');

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

export function compute(state = getState()) {
  const rows = customerRows(state.customers, state.orders);
  const filtered = filterCustomers(rows, ui);
  const sorted = sortRows(filtered, customerSortValue(ui.sort.key), ui.sort.dir);
  const page = paginate(sorted, ui.page, ui.size);
  ui.page = page.page;
  return { state, rows, sorted, page, now: new Date() };
}

/* ------------------------------------------------------------------ */
/* Markup                                                              */
/* ------------------------------------------------------------------ */

export function pageHtml() {
  const cities = CITIES.map(([name]) => [name, name]);
  return `
    <header class="page-head">
      <div class="page-head__text">
        <h1 class="page-title">العملاء</h1>
        <p class="page-sub" data-region="summary"></p>
      </div>
    </header>

    <section class="card card--flush" aria-label="قائمة العملاء">
      <div class="toolbar">
        <label class="search-field toolbar__grow">
          <span class="sr-only">بحث في العملاء</span>
          ${icon('search', { size: 16 })}
          <input type="search" class="input" data-filter="q" value="${esc(ui.q)}" placeholder="ابحث باسم العميل أو المدينة أو البريد" autocomplete="off">
        </label>
        <label class="field-inline">
          <span class="sr-only">المدينة</span>
          <select class="select" data-filter="city">
            <option value="all">كل المدن</option>
            ${options(cities, ui.city)}
          </select>
        </label>
        <label class="field-inline">
          <span class="sr-only">شريحة العميل</span>
          <select class="select" data-filter="segment">
            <option value="all">كل الشرائح</option>
            ${options(Object.values(SEGMENTS), ui.segment)}
          </select>
        </label>
        <label class="field-inline only-cards">
          <span class="sr-only">ترتيب العملاء</span>
          <select class="select" data-mobile-sort>${options(MOBILE_SORTS, `${ui.sort.key}:${ui.sort.dir}`)}</select>
        </label>
        <button type="button" class="btn btn--ghost" data-action="clear-filters" hidden>${icon('x', { size: 14 })}<span>مسح الفلاتر</span></button>
      </div>
      <div data-region="results"></div>
    </section>`;
}

function summaryText(view) {
  const total = view.rows.length;
  const active = view.rows.filter((row) => row.orders > 0).length;
  if (hasFilters()) return `عرض ${fmtNumber(view.sorted.length)} من أصل ${fmtCount(total, NOUNS.customer, { oblique: true })}`;
  return `${fmtCount(total, NOUNS.customer)} · ${fmtNumber(active)} منهم طلبوا خلال آخر 90 يومًا`;
}

function rowHtml(row, view) {
  return `
    <tr role="row" class="row-link" data-customer="${row.id}">
      <td role="cell" class="cell-title">
        <button type="button" class="cell-user cell-user--btn" data-open-customer="${row.id}" data-fk="open-${row.id}" aria-label="عرض ملف ${esc(row.name)}">
          ${avatar(row.name, 'md')}
          <span class="cell-user__text">
            <span class="cell-user__name">${esc(row.name)}</span>
            <span class="cell-user__sub" dir="ltr">${esc(row.email)}</span>
          </span>
        </button>
      </td>
      <td role="cell" data-label="المدينة">${esc(row.city)}</td>
      <td role="cell" data-label="الشريحة" class="col-md">${badge(row.segment.label, row.segment.tone, { dot: false })}</td>
      <td role="cell" data-label="الطلبات" class="t-num">${fmtNumber(row.orders)}</td>
      <td role="cell" data-label="إجمالي الإنفاق" class="t-num t-strong">${money(row.spend)}</td>
      <td role="cell" data-label="آخر طلب" class="t-muted t-nowrap">${row.lastOrderAt ? esc(fmtRelative(row.lastOrderAt, view.now)) : '—'}</td>
    </tr>`;
}

export function resultsHtml(view) {
  if (!view.page.total) {
    return emptyState({
      icon: 'users',
      title: 'لا يوجد عملاء مطابقون',
      text: 'جرّب كلمة بحث أخرى أو غيّر الفلاتر.',
      action: hasFilters() ? '<button type="button" class="btn btn--sm" data-action="clear-filters">مسح الفلاتر</button>' : '',
    });
  }
  return `
    <div class="table-wrap">
      <table class="table table--cards" role="table">
        <caption class="sr-only">العملاء — ${fmtNumber(view.page.total)} نتيجة، الصفحة ${view.page.page} من ${view.page.pages}</caption>
        <thead role="rowgroup">
          <tr role="row">
            ${sortTh('name', 'العميل', ui.sort)}
            ${sortTh('city', 'المدينة', ui.sort)}
            ${th('الشريحة', 'col-md')}
            ${sortTh('orders', 'الطلبات', ui.sort, 't-num')}
            ${sortTh('spend', 'إجمالي الإنفاق', ui.sort, 't-num')}
            ${sortTh('last', 'آخر طلب', ui.sort)}
          </tr>
        </thead>
        <tbody role="rowgroup">${view.page.items.map((row) => rowHtml(row, view)).join('')}</tbody>
      </table>
    </div>
    ${pagination(view.page)}`;
}

/** Customer profile shown in the drawer. `row` comes from query.customerRows(). */
export function customerBodyHtml(row, state) {
  const orders = state.orders
    .filter((order) => order.customerId === row.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const paidOrders = orders.filter(isRevenue).length;
  const average = paidOrders ? row.spend / paidOrders : 0;

  const history = orders.length
    ? `<ul class="mini-orders">${orders
        .map(
          (order) => `
          <li>
            <a class="mini-order" href="#/orders?order=${order.id}">
              <span class="mini-order__main">
                <span class="mini-order__no">${ltr(`#${order.number}`)}</span>
                <span class="mini-order__date">${esc(fmtDate(order.createdAt))}</span>
              </span>
              ${statusBadge(order.status)}
              <span class="mini-order__total">${money(order.total)}</span>
              ${icon('chevron-left', { size: 16 })}
            </a>
          </li>`,
        )
        .join('')}</ul>`
    : emptyState({ icon: 'orders', title: 'لا توجد طلبات بعد', text: 'لم يُتم هذا العميل أي طلب حتى الآن.' });

  return `
    <div class="person person--hero">
      ${avatar(row.name, 'xl')}
      <div class="person__main">
        <p class="person__name">${esc(row.name)}</p>
        <p class="person__meta">${esc(row.city)}، ${esc(row.district)}</p>
      </div>
      ${badge(row.segment.label, row.segment.tone, { dot: false })}
    </div>

    <dl class="stats">
      <div class="stats__item"><dt>إجمالي الإنفاق</dt><dd>${money(row.spend)}</dd></div>
      <div class="stats__item"><dt>عدد الطلبات</dt><dd dir="ltr">${fmtNumber(row.orders)}</dd></div>
      <div class="stats__item"><dt>متوسط قيمة الطلب</dt><dd>${money(average)}</dd></div>
    </dl>

    <section class="detail">
      <h3 class="detail__title">معلومات التواصل</h3>
      <dl class="kv">
        <div class="kv__row"><dt>${icon('phone', { size: 14 })}الجوال</dt><dd dir="ltr">${esc(row.phone)}</dd></div>
        <div class="kv__row"><dt>${icon('mail', { size: 14 })}البريد</dt><dd dir="ltr">${esc(row.email)}</dd></div>
        <div class="kv__row"><dt>${icon('pin', { size: 14 })}العنوان</dt><dd>${esc(row.city)}، ${esc(row.district)}</dd></div>
        <div class="kv__row"><dt>${icon('calendar', { size: 14 })}عميل منذ</dt><dd>${esc(fmtDate(row.joinedAt))}</dd></div>
      </dl>
    </section>

    <section class="detail">
      <h3 class="detail__title">سجل الطلبات <span class="detail__count">${fmtNumber(orders.length)}</span></h3>
      ${history}
    </section>`;
}

/* ------------------------------------------------------------------ */
/* Mount                                                               */
/* ------------------------------------------------------------------ */

export function mount(root, { params = {} } = {}) {
  const abort = new AbortController();
  const { signal } = abort;
  let view = null;
  let drawer = null;
  let drawerCustomerId = null;

  if (typeof params.q === 'string' && params.q) Object.assign(ui, { q: params.q, page: 1 });

  root.innerHTML = pageHtml();
  const regions = {
    summary: $('[data-region="summary"]', root),
    results: $('[data-region="results"]', root),
  };

  function refresh() {
    view = compute();
    regions.summary.textContent = summaryText(view);
    patch(regions.results, resultsHtml(view));
    $('[data-action="clear-filters"]', root).hidden = !hasFilters();
    $('[data-mobile-sort]', root).value = `${ui.sort.key}:${ui.sort.dir}`;
  }

  function clearFilters() {
    Object.assign(ui, { q: '', city: 'all', segment: 'all', page: 1 });
    $('[data-filter="q"]', root).value = '';
    $('[data-filter="city"]', root).value = 'all';
    $('[data-filter="segment"]', root).value = 'all';
    refresh();
  }

  function openCustomer(customerId) {
    const state = getState();
    const row = customerRows(state.customers, state.orders).find((c) => c.id === customerId);
    if (!row) {
      toast('تعذّر العثور على هذا العميل.', { tone: 'error' });
      replaceHash('/customers');
      return;
    }
    if (drawer) drawer.close(undefined, { instant: true, restoreFocus: false, reason: 'replace' });

    drawerCustomerId = row.id;
    replaceHash('/customers', { customer: row.id });
    drawer = openDrawer({
      title: 'ملف العميل',
      subtitle: row.lastOrderAt ? `آخر طلب ${esc(fmtRelative(row.lastOrderAt))}` : 'لم يطلب بعد',
      body: customerBodyHtml(row, state),
      onClose(_result, reason) {
        drawer = null;
        drawerCustomerId = null;
        if (reason === 'dismiss') replaceHash('/customers');
      },
    });
  }

  root.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (target.closest('[data-action="clear-filters"]')) return clearFilters();

      const sortButton = target.closest('[data-sort]');
      if (sortButton) {
        const key = sortButton.dataset.sort;
        const firstDir = key === 'name' || key === 'city' ? 'asc' : 'desc';
        ui.sort = { key, dir: ui.sort.key === key ? (ui.sort.dir === 'asc' ? 'desc' : 'asc') : firstDir };
        return refresh();
      }
      const pageButton = target.closest('[data-page]');
      if (pageButton) {
        ui.page = Number(pageButton.dataset.page);
        return refresh();
      }
      const opener = target.closest('[data-open-customer]');
      if (opener) return openCustomer(opener.dataset.openCustomer);

      const row = target.closest('tr[data-customer]');
      if (row && !target.closest('input, button, a, select, label')) openCustomer(row.dataset.customer);
      return undefined;
    },
    { signal },
  );

  root.addEventListener(
    'change',
    (event) => {
      const target = event.target;
      if (target.matches('[data-filter]') && target.dataset.filter !== 'q') {
        ui[target.dataset.filter] = target.value;
        ui.page = 1;
        return refresh();
      }
      if (target.matches('[data-mobile-sort]')) {
        const [key, dir] = target.value.split(':');
        ui.sort = { key, dir };
        return refresh();
      }
      if (target.matches('[data-size]')) {
        ui.size = Number(target.value);
        ui.page = 1;
        return refresh();
      }
      return undefined;
    },
    { signal },
  );

  const onSearch = debounce((value) => {
    ui.q = value.trim();
    ui.page = 1;
    refresh();
  }, 160);
  root.addEventListener(
    'input',
    (event) => {
      if (event.target.matches('[data-filter="q"]')) onSearch(event.target.value);
    },
    { signal },
  );

  const unsubscribe = subscribe((event) => {
    if (event.type === 'orders' || event.type === 'settings' || event.type === 'reset') {
      refresh();
      if (drawer) {
        const state = getState();
        const row = customerRows(state.customers, state.orders).find((c) => c.id === drawerCustomerId);
        if (row) drawer.setBody(customerBodyHtml(row, state));
        else drawer.close();
      }
    }
  });

  refresh();
  if (params.customer) openCustomer(params.customer);

  return () => {
    abort.abort();
    unsubscribe();
  };
}
