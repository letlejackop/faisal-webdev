/**
 * Orders — searchable, filterable, sortable table with bulk actions,
 * CSV export and a details drawer.
 *
 * Layout of the module:
 *   compute()        filters → sort → page (all via pure core/query functions)
 *   *Html()          string templates for each region
 *   mount()          delegated events + store subscription
 * The toolbar inputs are rendered once; only the regions below them are
 * re-rendered, so typing in the search box never loses focus.
 */

import { PAYMENTS, PAYMENT_BY_ID, STATUSES, STATUS_BY_ID, VAT_RATE } from '../core/constants.js';
import { ordersCsv, downloadTextFile } from '../core/csv.js';
import { currencySymbol, fmtAmount, fmtCount, fmtDateTime, fmtNumber, fmtShortDateTime, NOUNS, toInputDate } from '../core/format.js';
import { countByStatus, filterOrders, indexBy, orderSortValue, paginate, sortRows } from '../core/query.js';
import { replaceHash } from '../core/router.js';
import { getState, restoreOrders, setOrderStatus, subscribe } from '../core/store.js';
import { $, attr, cls, debounce, esc, patch } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openDrawer } from '../ui/overlay.js';
import { avatar, emptyState, ltr, money, options, pagination, productThumb, sortTh, statusBadge, th } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

export const title = 'الطلبات';

const DEFAULT_SORT = { key: 'date', dir: 'desc' };

/** View state — survives navigation between sections during the session. */
const ui = {
  q: '',
  status: 'all',
  payment: 'all',
  from: '',
  to: '',
  sort: { ...DEFAULT_SORT },
  page: 1,
  size: 10,
  selected: new Set(),
  bulkStatus: '',
};

const MOBILE_SORTS = [
  ['date:desc', 'الأحدث أولًا'],
  ['date:asc', 'الأقدم أولًا'],
  ['total:desc', 'الأعلى قيمة'],
  ['total:asc', 'الأقل قيمة'],
  ['customer:asc', 'اسم العميل'],
];

const hasFilters = () => Boolean(ui.q || ui.payment !== 'all' || ui.from || ui.to || ui.status !== 'all');

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

export function compute(state = getState()) {
  const customersById = indexBy(state.customers);
  // Tab counters reflect every filter except the status itself.
  const base = filterOrders(state.orders, { ...ui, status: 'all' }, customersById);
  const filtered = ui.status === 'all' ? base : base.filter((order) => order.status === ui.status);
  const sorted = sortRows(filtered, orderSortValue(ui.sort.key, customersById), ui.sort.dir);
  const page = paginate(sorted, ui.page, ui.size);
  ui.page = page.page;
  return { state, customersById, base, sorted, page, counts: countByStatus(base) };
}

/* ------------------------------------------------------------------ */
/* Markup: page                                                        */
/* ------------------------------------------------------------------ */

export function pageHtml() {
  return `
    <header class="page-head">
      <div class="page-head__text">
        <h1 class="page-title">الطلبات</h1>
        <p class="page-sub" data-region="summary"></p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn" data-action="export">${icon('download', { size: 16 })}<span>تصدير CSV</span></button>
      </div>
    </header>

    <section class="card card--flush" aria-label="قائمة الطلبات">
      <div class="tabs" role="group" aria-label="تصفية الطلبات حسب الحالة" data-region="tabs"></div>

      <div class="toolbar">
        <label class="search-field toolbar__grow">
          <span class="sr-only">بحث في الطلبات</span>
          ${icon('search', { size: 16 })}
          <input type="search" class="input" data-filter="q" value="${esc(ui.q)}" placeholder="ابحث برقم الطلب أو اسم العميل أو المدينة" autocomplete="off">
        </label>
        <label class="field-inline">
          <span class="sr-only">طريقة الدفع</span>
          <select class="select" data-filter="payment">
            <option value="all">كل طرق الدفع</option>
            ${options(PAYMENTS, ui.payment)}
          </select>
        </label>
        <div class="date-range" role="group" aria-label="نطاق تاريخ الطلب">
          <label class="field-inline"><span class="field-inline__label">من</span><input type="date" class="input" data-filter="from" value="${esc(ui.from)}"></label>
          <label class="field-inline"><span class="field-inline__label">إلى</span><input type="date" class="input" data-filter="to" value="${esc(ui.to)}"></label>
        </div>
        <label class="field-inline only-cards">
          <span class="sr-only">ترتيب الطلبات</span>
          <select class="select" data-mobile-sort>${options(MOBILE_SORTS, `${ui.sort.key}:${ui.sort.dir}`)}</select>
        </label>
        <button type="button" class="btn btn--ghost" data-action="clear-filters" hidden>${icon('x', { size: 14 })}<span>مسح الفلاتر</span></button>
      </div>

      <div data-region="results"></div>
    </section>`;
}

function tabsHtml(view) {
  const tab = (id, label, count) => `
    <button type="button" class="${cls('tab', ui.status === id && 'is-active')}" data-status="${id}" data-fk="tab-${id}" aria-pressed="${ui.status === id}">
      <span>${label}</span><span class="tab__count" dir="ltr">${fmtNumber(count)}</span>
    </button>`;
  return tab('all', 'الكل', view.base.length) + view.counts.map((status) => tab(status.id, status.label, status.count)).join('');
}

function summaryText(view) {
  const all = view.state.orders.length;
  if (hasFilters()) return `عرض ${fmtNumber(view.sorted.length)} من أصل ${fmtCount(all, NOUNS.order, { oblique: true })}`;
  return `${fmtCount(all, NOUNS.order)} خلال آخر 90 يومًا — تابع حالتها وحدّثها من هنا.`;
}

function bulkBarHtml() {
  if (!ui.selected.size) return '';
  return `
    <div class="bulkbar" role="region" aria-label="إجراءات على الطلبات المحددة">
      <p class="bulkbar__count">تم تحديد ${fmtCount(ui.selected.size, NOUNS.order, { oblique: true })}</p>
      <label class="sr-only" for="bulk-status">الحالة الجديدة للطلبات المحددة</label>
      <select class="select select--sm" id="bulk-status" data-fk="bulk-status">
        <option value="">تغيير الحالة إلى…</option>
        ${options(STATUSES, ui.bulkStatus)}
      </select>
      <button type="button" class="btn btn--sm btn--primary" data-action="bulk-apply" data-fk="bulk-apply">تطبيق</button>
      <button type="button" class="btn btn--sm btn--ghost" data-action="clear-selection" data-fk="bulk-clear">إلغاء التحديد</button>
    </div>`;
}

function rowHtml(order, view) {
  const customer = view.customersById.get(order.customerId);
  const name = customer ? customer.name : 'عميل محذوف';
  const pieces = order.items.reduce((sum, item) => sum + item.qty, 0);
  const selected = ui.selected.has(order.id);
  return `
    <tr role="row" class="${cls('row-link', selected && 'is-selected')}" data-order="${order.id}">
      <td role="cell" class="cell-check">
        <input type="checkbox" class="check" data-select="${order.id}" data-fk="sel-${order.id}" aria-label="تحديد الطلب ${order.number}"${attr('checked', selected)}>
      </td>
      <td role="cell" class="cell-title">
        <button type="button" class="link-btn link-btn--strong" data-open-order="${order.id}" data-fk="open-${order.id}" aria-label="عرض تفاصيل الطلب ${order.number}">${ltr(`#${order.number}`)}</button>
      </td>
      <td role="cell" data-label="العميل"><span class="cell-user">${avatar(name, 'sm')}<span class="truncate">${esc(name)}</span></span></td>
      <td role="cell" data-label="التاريخ" class="t-muted t-nowrap">${esc(fmtShortDateTime(order.createdAt))}</td>
      <td role="cell" data-label="الحالة">${statusBadge(order.status)}</td>
      <td role="cell" data-label="الدفع" class="col-md t-nowrap">${esc(PAYMENT_BY_ID[order.payment]?.label ?? order.payment)}</td>
      <td role="cell" data-label="القطع" class="col-lg t-num">${fmtNumber(pieces)}</td>
      <td role="cell" data-label="الإجمالي" class="t-num t-strong">${money(order.total)}</td>
    </tr>`;
}

export function resultsHtml(view) {
  if (!view.page.total) {
    return emptyState({
      icon: 'search',
      title: 'لا توجد طلبات مطابقة',
      text: hasFilters() ? 'جرّب تعديل كلمات البحث أو تخفيف الفلاتر.' : 'ستظهر الطلبات هنا فور وصولها.',
      action: hasFilters() ? '<button type="button" class="btn btn--sm" data-action="clear-filters">مسح الفلاتر</button>' : '',
    });
  }
  const pageIds = view.page.items.map((order) => order.id);
  const allSelected = pageIds.every((id) => ui.selected.has(id));

  return `
    ${bulkBarHtml()}
    <div class="table-wrap">
      <table class="table table--cards" role="table">
        <caption class="sr-only">الطلبات — ${fmtNumber(view.page.total)} نتيجة، الصفحة ${view.page.page} من ${view.page.pages}</caption>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col" class="cell-check">
              <input type="checkbox" class="check" data-select-all data-fk="sel-all" aria-label="تحديد كل طلبات هذه الصفحة"${attr('checked', allSelected)}>
            </th>
            ${sortTh('number', 'رقم الطلب', ui.sort)}
            ${sortTh('customer', 'العميل', ui.sort)}
            ${sortTh('date', 'التاريخ', ui.sort)}
            ${sortTh('status', 'الحالة', ui.sort)}
            ${th('الدفع', 'col-md')}
            ${sortTh('items', 'القطع', ui.sort, 'col-lg t-num')}
            ${sortTh('total', 'الإجمالي', ui.sort, 't-num')}
          </tr>
        </thead>
        <tbody role="rowgroup">${view.page.items.map((order) => rowHtml(order, view)).join('')}</tbody>
      </table>
    </div>
    ${pagination(view.page)}`;
}

/* ------------------------------------------------------------------ */
/* Markup: order drawer                                                */
/* ------------------------------------------------------------------ */

export function orderBodyHtml(order, state) {
  const customer = state.customers.find((c) => c.id === order.customerId);
  const productsById = indexBy(state.products);
  const symbol = esc(currencySymbol());
  const pieces = order.items.reduce((sum, item) => sum + item.qty, 0);

  const lines = order.items
    .map(
      (item) => `
      <li class="line">
        ${productThumb(productsById.get(item.productId), 'md')}
        <div class="line__main">
          <p class="line__name">${esc(item.name)}</p>
          <p class="line__meta"><span dir="ltr">${item.qty} × ${fmtAmount(item.price)}</span> ${symbol}</p>
        </div>
        <span class="line__total">${money(item.price * item.qty)}</span>
      </li>`,
    )
    .join('');

  const timeline = [...order.timeline]
    .reverse()
    .map((entry, index) => {
      const status = STATUS_BY_ID[entry.status];
      const tone = status ? status.tone : 'gray';
      return `
        <li class="${cls('timeline__item', index === 0 && 'is-current', `tone-${tone}`)}">
          <span class="timeline__dot" aria-hidden="true"></span>
          <div class="timeline__body">
            <p class="timeline__title">${esc(status?.event ?? entry.status)}${entry.manual ? ' <span class="tag">تحديث يدوي</span>' : ''}</p>
            <p class="timeline__time">${esc(fmtDateTime(entry.at))}</p>
          </div>
        </li>`;
    })
    .join('');

  return `
    <div class="detail-chips">
      ${statusBadge(order.status)}
      <span class="chip">${icon('card', { size: 14 })}${esc(PAYMENT_BY_ID[order.payment]?.label ?? order.payment)}</span>
      <span class="chip">${icon('pin', { size: 14 })}${esc(order.city)}</span>
    </div>

    <section class="detail">
      <h3 class="detail__title">العميل</h3>
      ${
        customer
          ? `<div class="person">
              ${avatar(customer.name, 'lg')}
              <div class="person__main">
                <p class="person__name">${esc(customer.name)}</p>
                <p class="person__meta">${esc(customer.city)}، ${esc(customer.district)}</p>
              </div>
              <a class="btn btn--sm" href="#/customers?customer=${customer.id}">ملف العميل</a>
            </div>
            <dl class="kv">
              <div class="kv__row"><dt>${icon('phone', { size: 14 })}الجوال</dt><dd dir="ltr">${esc(customer.phone)}</dd></div>
              <div class="kv__row"><dt>${icon('mail', { size: 14 })}البريد</dt><dd dir="ltr">${esc(customer.email)}</dd></div>
            </dl>`
          : '<p class="t-muted">بيانات العميل غير متاحة.</p>'
      }
    </section>

    <section class="detail">
      <h3 class="detail__title">المنتجات <span class="detail__count">${fmtCount(pieces, NOUNS.piece)}</span></h3>
      <ul class="lines">${lines}</ul>
      <dl class="totals">
        <div class="totals__row"><dt>المجموع الفرعي</dt><dd>${money(order.subtotal)}</dd></div>
        ${order.discount > 0 ? `<div class="totals__row"><dt>الخصم</dt><dd class="t-good">${money(-order.discount)}</dd></div>` : ''}
        <div class="totals__row"><dt>الشحن</dt><dd>${order.shipping > 0 ? money(order.shipping) : 'مجاني'}</dd></div>
        <div class="totals__row"><dt>ضريبة القيمة المضافة (<span dir="ltr">${Math.round(VAT_RATE * 100)}%</span>)</dt><dd>${money(order.vat)}</dd></div>
        <div class="totals__row totals__row--grand"><dt>الإجمالي</dt><dd>${money(order.total)}</dd></div>
      </dl>
    </section>

    <section class="detail">
      <h3 class="detail__title">سجل الطلب</h3>
      <ol class="timeline">${timeline}</ol>
    </section>`;
}

function orderFooterHtml(order) {
  return `
    <label class="field-inline field-inline--grow">
      <span class="field-inline__label">حالة الطلب</span>
      <select class="select" data-order-status data-fk="order-status">${options(STATUSES, order.status)}</select>
    </label>
    <button type="button" class="btn btn--primary" data-action="save-status" data-fk="save-status">تحديث الحالة</button>`;
}

/* ------------------------------------------------------------------ */
/* Mount                                                               */
/* ------------------------------------------------------------------ */

export function mount(root, { params = {} } = {}) {
  const abort = new AbortController();
  const { signal } = abort;
  let view = null;
  let drawer = null;
  let drawerOrderId = null;

  // Deep links: #/orders?status=shipped, #/orders?q=…, #/orders?order=o10418
  if (params.status && (params.status === 'all' || Object.hasOwn(STATUS_BY_ID, params.status))) {
    Object.assign(ui, { status: params.status, q: '', payment: 'all', from: '', to: '', page: 1 });
    ui.selected.clear();
  }
  if (typeof params.q === 'string' && params.q) Object.assign(ui, { q: params.q, page: 1 });

  root.innerHTML = pageHtml();
  const regions = {
    summary: $('[data-region="summary"]', root),
    tabs: $('[data-region="tabs"]', root),
    results: $('[data-region="results"]', root),
  };

  function refresh() {
    view = compute();
    regions.summary.textContent = summaryText(view);
    patch(regions.tabs, tabsHtml(view));
    patch(regions.results, resultsHtml(view));
    $('[data-action="clear-filters"]', root).hidden = !hasFilters();
    $('[data-mobile-sort]', root).value = `${ui.sort.key}:${ui.sort.dir}`;

    // `indeterminate` is a DOM property only — it cannot be set from HTML.
    const selectAll = $('[data-select-all]', root);
    if (selectAll) {
      const onPage = view.page.items.filter((order) => ui.selected.has(order.id)).length;
      selectAll.indeterminate = onPage > 0 && onPage < view.page.items.length;
    }
  }

  function resetPaging() {
    ui.page = 1;
    ui.selected.clear();
    ui.bulkStatus = '';
  }

  function clearFilters() {
    Object.assign(ui, { q: '', status: 'all', payment: 'all', from: '', to: '' });
    resetPaging();
    root.querySelectorAll('[data-filter]').forEach((input) => {
      input.value = input.dataset.filter === 'payment' ? 'all' : '';
    });
    refresh();
  }

  /* ----- Drawer ----- */

  function openOrder(orderId) {
    const state = getState();
    const order = state.orders.find((o) => o.id === orderId || String(o.number) === String(orderId));
    if (!order) {
      toast('تعذّر العثور على هذا الطلب.', { tone: 'error' });
      replaceHash('/orders');
      return;
    }
    if (drawer) drawer.close(undefined, { instant: true, restoreFocus: false, reason: 'replace' });

    drawerOrderId = order.id;
    replaceHash('/orders', { order: order.id });
    drawer = openDrawer({
      title: `الطلب ${ltr(`#${order.number}`)}`,
      subtitle: esc(fmtDateTime(order.createdAt)),
      body: orderBodyHtml(order, state),
      footer: orderFooterHtml(order),
      onOpen(handle) {
        handle.foot.addEventListener('click', (event) => {
          if (!event.target.closest('[data-action="save-status"]')) return;
          const current = getState().orders.find((o) => o.id === drawerOrderId);
          const next = $('[data-order-status]', handle.foot).value;
          if (!current || current.status === next) {
            toast('الطلب بهذه الحالة بالفعل.', { tone: 'info' });
            return;
          }
          const snapshot = setOrderStatus([current.id], next);
          toast(`تم تحديث حالة الطلب ${current.number} إلى «${STATUS_BY_ID[next].label}».`, {
            action: { label: 'تراجع', onClick: () => restoreOrders(snapshot) },
          });
        });
      },
      onClose(_result, reason) {
        drawer = null;
        drawerOrderId = null;
        if (reason === 'dismiss') replaceHash('/orders');
      },
    });
  }

  /** Keep an open drawer in sync when its order changes (save, undo, bulk edit). */
  function syncDrawer() {
    if (!drawer) return;
    const state = getState();
    const order = state.orders.find((o) => o.id === drawerOrderId);
    if (!order) {
      drawer.close();
      return;
    }
    drawer.setBody(orderBodyHtml(order, state));
    drawer.setFooter(orderFooterHtml(order));
  }

  /* ----- Actions ----- */

  function applyBulk() {
    if (!ui.bulkStatus) {
      toast('اختر الحالة الجديدة أولًا.', { tone: 'info' });
      $('#bulk-status', root)?.focus();
      return;
    }
    const status = ui.bulkStatus;
    const snapshot = setOrderStatus([...ui.selected], status);
    ui.selected.clear();
    ui.bulkStatus = '';
    refresh();
    if (!snapshot.length) {
      toast('الطلبات المحددة بهذه الحالة بالفعل.', { tone: 'info' });
      return;
    }
    toast(`تم تحديث حالة ${fmtCount(snapshot.length, NOUNS.order, { oblique: true })} إلى «${STATUS_BY_ID[status].label}».`, {
      duration: 6000,
      action: { label: 'تراجع', onClick: () => restoreOrders(snapshot) },
    });
  }

  function exportCsv() {
    if (!view.sorted.length) {
      toast('لا توجد طلبات لتصديرها بهذه الفلاتر.', { tone: 'info' });
      return;
    }
    downloadTextFile(`orders-${toInputDate(new Date())}.csv`, ordersCsv(view.sorted, view.customersById));
    toast(`تم تصدير ${fmtCount(view.sorted.length, NOUNS.order, { oblique: true })} إلى ملف CSV.`);
  }

  /* ----- Events ----- */

  root.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      const action = target.closest('[data-action]')?.dataset.action;

      if (action === 'export') return exportCsv();
      if (action === 'clear-filters') return clearFilters();
      if (action === 'bulk-apply') return applyBulk();
      if (action === 'clear-selection') {
        ui.selected.clear();
        ui.bulkStatus = '';
        return refresh();
      }

      const tab = target.closest('[data-status]');
      if (tab) {
        ui.status = tab.dataset.status;
        resetPaging();
        return refresh();
      }
      const sortButton = target.closest('[data-sort]');
      if (sortButton) {
        const key = sortButton.dataset.sort;
        // Text columns start A→Z; numbers and dates start with the largest/newest.
        const firstDir = key === 'customer' || key === 'status' ? 'asc' : 'desc';
        ui.sort = { key, dir: ui.sort.key === key ? (ui.sort.dir === 'asc' ? 'desc' : 'asc') : firstDir };
        return refresh();
      }
      const pageButton = target.closest('[data-page]');
      if (pageButton) {
        ui.page = Number(pageButton.dataset.page);
        return refresh();
      }
      const opener = target.closest('[data-open-order]');
      if (opener) return openOrder(opener.dataset.openOrder);

      // Clicking anywhere on a row opens it — unless a control inside was the target.
      const row = target.closest('tr[data-order]');
      if (row && !target.closest('input, button, a, select, label')) openOrder(row.dataset.order);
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
        // A reversed range is almost always a slip: swap instead of showing nothing.
        if (ui.from && ui.to && ui.from > ui.to) {
          [ui.from, ui.to] = [ui.to, ui.from];
          $('[data-filter="from"]', root).value = ui.from;
          $('[data-filter="to"]', root).value = ui.to;
        }
        resetPaging();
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
      if (target.matches('#bulk-status')) {
        ui.bulkStatus = target.value;
        return undefined;
      }
      if (target.matches('[data-select]')) {
        if (target.checked) ui.selected.add(target.dataset.select);
        else ui.selected.delete(target.dataset.select);
        return refresh();
      }
      if (target.matches('[data-select-all]')) {
        for (const order of view.page.items) {
          if (target.checked) ui.selected.add(order.id);
          else ui.selected.delete(order.id);
        }
        return refresh();
      }
      return undefined;
    },
    { signal },
  );

  const onSearch = debounce((value) => {
    ui.q = value.trim();
    resetPaging();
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
      syncDrawer();
    }
  });

  refresh();
  if (params.order) openOrder(params.order);

  return () => {
    abort.abort();
    unsubscribe();
  };
}
