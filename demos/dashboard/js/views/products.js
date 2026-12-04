/**
 * Products — grid/table catalogue with inline stock editing, low-stock
 * highlighting and an add/edit form with validation.
 *
 * Stock edits are applied to the DOM surgically (see `syncStock`) instead of
 * re-rendering the list: the user is usually tabbing through several stock
 * fields in a row and a full re-render would steal the focus each time.
 */

import { CATEGORIES, CATEGORY_BY_ID } from '../core/constants.js';
import { currencySymbol, fmtCount, fmtNumber, NOUNS } from '../core/format.js';
import { filterProducts, parseStock, sortRows, stockLevel, stockSummary, suggestSku, unitsSold, validateProduct } from '../core/query.js';
import { replaceHash } from '../core/router.js';
import { deleteProduct, getState, saveProduct, setStock, subscribe, updateSettings } from '../core/store.js';
import { $, $$, attr, cls, debounce, esc, patch } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { confirmDialog, openModal } from '../ui/overlay.js';
import { badge, emptyState, money, options, productThumb, sortTh, stockBadge, th } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

export const title = 'المنتجات';

const SORTS = [
  ['name:asc', 'الاسم (أ – ي)'],
  ['sold:desc', 'الأكثر مبيعًا'],
  ['price:asc', 'السعر: الأقل أولًا'],
  ['price:desc', 'السعر: الأعلى أولًا'],
  ['stock:asc', 'المخزون: الأقل أولًا'],
  ['stock:desc', 'المخزون: الأعلى أولًا'],
];

const STOCK_FILTERS = [
  { id: 'all', label: 'الكل' },
  { id: 'low', label: 'مخزون منخفض' },
  { id: 'out', label: 'نافد' },
];

const ui = { q: '', category: 'all', stock: 'all', sort: { key: 'name', dir: 'asc' } };

const hasFilters = () => Boolean(ui.q || ui.category !== 'all' || ui.stock !== 'all');
const sortKey = () => `${ui.sort.key}:${ui.sort.dir}`;

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

export function compute(state = getState()) {
  const threshold = state.settings.lowStock;
  const sold = unitsSold(state.orders);
  const filtered = filterProducts(state.products, ui, threshold);
  const accessors = {
    name: (p) => p.name,
    price: (p) => p.price,
    stock: (p) => p.stock,
    sold: (p) => sold.get(p.id) || 0,
  };
  return {
    state,
    threshold,
    sold,
    mode: state.settings.productsView === 'table' ? 'table' : 'grid',
    rows: sortRows(filtered, accessors[ui.sort.key] || accessors.name, ui.sort.dir),
    // Counters ignore the stock filter itself so the chips stay informative.
    summary: stockSummary(filterProducts(state.products, { ...ui, stock: 'all' }, threshold), threshold),
    totals: stockSummary(state.products, threshold),
  };
}

/* ------------------------------------------------------------------ */
/* Markup: page                                                        */
/* ------------------------------------------------------------------ */

export function pageHtml() {
  return `
    <header class="page-head">
      <div class="page-head__text">
        <h1 class="page-title">المنتجات</h1>
        <p class="page-sub" data-region="summary"></p>
      </div>
      <div class="page-actions">
        <div class="segmented" role="group" aria-label="طريقة عرض المنتجات" data-region="mode"></div>
        <button type="button" class="btn btn--primary" data-action="add-product" data-fk="add-product">${icon('plus', { size: 16 })}<span>إضافة منتج</span></button>
      </div>
    </header>

    <section class="card card--flush" aria-label="قائمة المنتجات">
      <div class="toolbar">
        <label class="search-field toolbar__grow">
          <span class="sr-only">بحث في المنتجات</span>
          ${icon('search', { size: 16 })}
          <input type="search" class="input" data-filter="q" value="${esc(ui.q)}" placeholder="ابحث باسم المنتج أو رمزه (SKU)" autocomplete="off">
        </label>
        <label class="field-inline">
          <span class="sr-only">الفئة</span>
          <select class="select" data-filter="category">
            <option value="all">كل الفئات</option>
            ${options(CATEGORIES, ui.category)}
          </select>
        </label>
        <label class="field-inline" data-sort-wrap>
          <span class="sr-only">ترتيب المنتجات</span>
          <select class="select" data-sort-select>${options(SORTS, sortKey())}</select>
        </label>
        <div class="chips" role="group" aria-label="تصفية حسب المخزون" data-region="stock"></div>
        <button type="button" class="btn btn--ghost" data-action="clear-filters" hidden>${icon('x', { size: 14 })}<span>مسح الفلاتر</span></button>
      </div>
      <div data-region="results"></div>
    </section>`;
}

function modeHtml(mode) {
  const button = (id, label, glyph) => `
    <button type="button" class="${cls('segmented__btn', mode === id && 'is-active')}" data-view="${id}" data-fk="view-${id}" aria-pressed="${mode === id}">
      ${icon(glyph, { size: 16 })}<span>${label}</span>
    </button>`;
  return button('grid', 'شبكة', 'grid') + button('table', 'جدول', 'rows');
}

function stockChipsHtml(view) {
  const counts = { all: view.summary.total, low: view.summary.low, out: view.summary.out };
  return STOCK_FILTERS.map(
    (filter) => `
    <button type="button" class="${cls('chip-btn', ui.stock === filter.id && 'is-active')}" data-stock="${filter.id}" data-fk="stock-${filter.id}" aria-pressed="${ui.stock === filter.id}">
      <span>${filter.label}</span><span class="chip-btn__count" dir="ltr">${fmtNumber(counts[filter.id])}</span>
    </button>`,
  ).join('');
}

function summaryText(view) {
  const { total, low, out } = view.totals;
  return `${fmtCount(total, NOUNS.product)} في الكتالوج · مخزون منخفض: ${fmtNumber(low)} · نافد: ${fmtNumber(out)}`;
}

/** Badge shown on a product: sold out / low stock (nothing when healthy on cards). */
function stockFlag(level, { always = false } = {}) {
  if (level === 'ok' && !always) return '';
  return stockBadge(level);
}

function stepperHtml(product) {
  const name = esc(product.name);
  return `
    <div class="stepper" role="group" aria-label="مخزون ${name}">
      <button type="button" class="stepper__btn" data-step="-1" aria-label="إنقاص مخزون ${name}"${attr('disabled', product.stock <= 0)}>${icon('minus', { size: 14 })}</button>
      <input class="stepper__input" type="text" inputmode="numeric" autocomplete="off" data-stock-input value="${product.stock}" aria-label="كمية مخزون ${name}">
      <button type="button" class="stepper__btn" data-step="1" aria-label="زيادة مخزون ${name}">${icon('plus', { size: 14 })}</button>
    </div>`;
}

function cardHtml(product, view) {
  const category = CATEGORY_BY_ID[product.category];
  const level = stockLevel(product, view.threshold);
  return `
    <li class="${cls('pcard', level === 'low' && 'is-low', level === 'out' && 'is-out', !product.active && 'is-unlisted')}" data-product="${product.id}">
      <div class="pcard__media tone-${category?.tone ?? 'gray'}">
        ${icon(category?.icon ?? 'package', { size: 40 })}
        <span class="pcard__flags">
          <span data-stock-badge>${stockFlag(level)}</span>
          ${product.active ? '' : badge('مخفي', 'gray', { dot: false })}
        </span>
      </div>
      <div class="pcard__body">
        <p class="pcard__meta"><span>${esc(category?.label ?? '')}</span><span dir="ltr">${esc(product.sku)}</span></p>
        <h3 class="pcard__name">${esc(product.name)}</h3>
        <p class="pcard__price">${money(product.price)}</p>
      </div>
      <div class="pcard__foot">
        <div class="pcard__stock">
          <span class="pcard__stock-label">المخزون</span>
          ${stepperHtml(product)}
        </div>
        <button type="button" class="icon-btn" data-edit="${product.id}" data-fk="edit-${product.id}" aria-label="تعديل ${esc(product.name)}">${icon('edit', { size: 16 })}</button>
      </div>
    </li>`;
}

function tableRowHtml(product, view) {
  const category = CATEGORY_BY_ID[product.category];
  const level = stockLevel(product, view.threshold);
  return `
    <tr role="row" class="${cls(level === 'low' && 'is-low', level === 'out' && 'is-out')}" data-product="${product.id}">
      <td role="cell" class="cell-title">
        <span class="cell-product">
          ${productThumb(product, 'md')}
          <span class="cell-product__text">
            <span class="cell-product__name">${esc(product.name)}</span>
            <span class="cell-product__sku" dir="ltr">${esc(product.sku)}</span>
          </span>
        </span>
      </td>
      <td role="cell" data-label="الفئة" class="col-md">${esc(category?.label ?? '—')}</td>
      <td role="cell" data-label="السعر" class="t-num">${money(product.price)}</td>
      <td role="cell" data-label="المخزون">${stepperHtml(product)}</td>
      <td role="cell" data-label="الحالة">
        <span class="badge-group"><span data-stock-badge>${stockFlag(level, { always: true })}</span>${product.active ? '' : badge('مخفي', 'gray', { dot: false })}</span>
      </td>
      <td role="cell" data-label="المبيعات" class="col-lg t-num">${fmtNumber(view.sold.get(product.id) || 0)}</td>
      <td role="cell" class="cell-actions">
        <button type="button" class="icon-btn" data-edit="${product.id}" data-fk="edit-${product.id}" aria-label="تعديل ${esc(product.name)}">${icon('edit', { size: 16 })}</button>
      </td>
    </tr>`;
}

export function resultsHtml(view) {
  if (!view.rows.length) {
    return emptyState({
      icon: 'package',
      title: 'لا توجد منتجات مطابقة',
      text: hasFilters() ? 'جرّب كلمة بحث أخرى أو غيّر الفلاتر.' : 'أضف أول منتج إلى متجرك.',
      action: hasFilters()
        ? '<button type="button" class="btn btn--sm" data-action="clear-filters">مسح الفلاتر</button>'
        : '<button type="button" class="btn btn--sm btn--primary" data-action="add-product">إضافة منتج</button>',
    });
  }
  if (view.mode === 'grid') {
    return `<ul class="product-grid">${view.rows.map((product) => cardHtml(product, view)).join('')}</ul>`;
  }
  return `
    <div class="table-wrap">
      <table class="table table--cards table--products" role="table">
        <caption class="sr-only">المنتجات — ${fmtNumber(view.rows.length)} نتيجة</caption>
        <thead role="rowgroup">
          <tr role="row">
            ${sortTh('name', 'المنتج', ui.sort)}
            ${th('الفئة', 'col-md')}
            ${sortTh('price', 'السعر', ui.sort, 't-num')}
            ${sortTh('stock', 'المخزون', ui.sort)}
            ${th('الحالة')}
            ${sortTh('sold', 'المبيعات', ui.sort, 'col-lg t-num')}
            <th role="columnheader" scope="col" class="cell-actions"><span class="sr-only">إجراءات</span></th>
          </tr>
        </thead>
        <tbody role="rowgroup">${view.rows.map((product) => tableRowHtml(product, view)).join('')}</tbody>
      </table>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Markup: product form                                                */
/* ------------------------------------------------------------------ */

function fieldHtml({ name, label, control, hint = '', required = false }) {
  return `
    <div class="field" data-field="${name}">
      <label class="field__label" for="pf-${name}">${label}${required ? ' <span class="field__req" aria-hidden="true">*</span>' : ''}</label>
      ${control}
      ${hint ? `<p class="field__hint" id="pf-${name}-hint">${hint}</p>` : ''}
      <p class="field__error" id="pf-${name}-error" data-error="${name}" role="alert" hidden></p>
    </div>`;
}

export function productFormHtml(draft) {
  return `
    <form class="form" id="product-form" novalidate>
      ${fieldHtml({
        name: 'name',
        label: 'اسم المنتج',
        required: true,
        control: `<input class="input" id="pf-name" name="name" type="text" value="${esc(draft.name)}" maxlength="90" autocomplete="off" aria-required="true" data-autofocus>`,
      })}
      <div class="form__grid">
        ${fieldHtml({
          name: 'category',
          label: 'الفئة',
          required: true,
          control: `<select class="select" id="pf-category" name="category" aria-required="true">${options(CATEGORIES, draft.category)}</select>`,
        })}
        ${fieldHtml({
          name: 'sku',
          label: 'رمز المنتج (SKU)',
          required: true,
          control: `<input class="input" id="pf-sku" name="sku" type="text" dir="ltr" value="${esc(draft.sku)}" maxlength="20" autocomplete="off" spellcheck="false" aria-required="true">`,
        })}
        ${fieldHtml({
          name: 'price',
          label: 'السعر قبل الضريبة',
          required: true,
          control: `<div class="input-affix"><input class="input" id="pf-price" name="price" type="text" inputmode="decimal" dir="ltr" value="${esc(draft.price)}" autocomplete="off" aria-required="true"><span class="input-affix__text">${esc(currencySymbol())}</span></div>`,
        })}
        ${fieldHtml({
          name: 'stock',
          label: 'الكمية في المخزون',
          required: true,
          control: `<input class="input" id="pf-stock" name="stock" type="text" inputmode="numeric" dir="ltr" value="${esc(draft.stock)}" autocomplete="off" aria-required="true">`,
        })}
      </div>
      ${fieldHtml({
        name: 'description',
        label: 'وصف مختصر',
        hint: 'اختياري — حتى 300 حرف.',
        control: `<textarea class="input textarea" id="pf-description" name="description" rows="3" maxlength="320" aria-describedby="pf-description-hint">${esc(draft.description)}</textarea>`,
      })}
      <label class="switch">
        <input type="checkbox" class="switch__input" name="active"${attr('checked', draft.active)}>
        <span class="switch__track" aria-hidden="true"></span>
        <span class="switch__text"><span class="switch__title">منشور في المتجر</span><span class="switch__hint">عند الإيقاف يبقى المنتج محفوظًا لكنه لا يظهر للعملاء.</span></span>
      </label>
      <p class="form__alert" data-form-alert role="alert" hidden>${icon('alert', { size: 16 })}<span>راجع الحقول المشار إليها ثم حاول مجددًا.</span></p>
    </form>`;
}

/* ------------------------------------------------------------------ */
/* Mount                                                               */
/* ------------------------------------------------------------------ */

export function mount(root, { params = {} } = {}) {
  const abort = new AbortController();
  const { signal } = abort;
  let view = null;

  // Deep links: #/products?stock=low, #/products?q=…, #/products?edit=p07
  if (params.stock && STOCK_FILTERS.some((f) => f.id === params.stock)) Object.assign(ui, { stock: params.stock, q: '', category: 'all' });
  if (typeof params.q === 'string' && params.q) ui.q = params.q;

  root.innerHTML = pageHtml();
  const regions = {
    summary: $('[data-region="summary"]', root),
    mode: $('[data-region="mode"]', root),
    stock: $('[data-region="stock"]', root),
    results: $('[data-region="results"]', root),
  };

  function refreshCounters() {
    regions.summary.textContent = summaryText(view);
    patch(regions.stock, stockChipsHtml(view));
  }

  function refresh() {
    view = compute();
    refreshCounters();
    patch(regions.mode, modeHtml(view.mode));
    patch(regions.results, resultsHtml(view));
    $('[data-action="clear-filters"]', root).hidden = !hasFilters();
    const select = $('[data-sort-select]', root);
    select.value = sortKey();
    // The sort menu is redundant next to sortable table headers on wide screens.
    $('[data-sort-wrap]', root).classList.toggle('only-cards', view.mode === 'table');
  }

  function clearFilters() {
    Object.assign(ui, { q: '', category: 'all', stock: 'all' });
    $('[data-filter="q"]', root).value = '';
    $('[data-filter="category"]', root).value = 'all';
    refresh();
  }

  /* ----- Inline stock editing ----- */

  /** Reflect one product's new stock in place (no list re-render). */
  function syncStock(productId) {
    const state = getState();
    const product = state.products.find((p) => p.id === productId);
    if (!product) return;
    const level = stockLevel(product, state.settings.lowStock);
    for (const el of $$(`[data-product="${productId}"]`, root)) {
      el.classList.toggle('is-low', level === 'low');
      el.classList.toggle('is-out', level === 'out');
      const input = $('[data-stock-input]', el);
      if (input) input.value = String(product.stock);
      const minus = $('[data-step="-1"]', el);
      if (minus) minus.disabled = product.stock <= 0;
      const flag = $('[data-stock-badge]', el);
      if (flag) flag.innerHTML = stockFlag(level, { always: el.tagName === 'TR' });
    }
    view = { ...compute(state), rows: view.rows }; // keep the visible order stable while editing
    refreshCounters();
  }

  function commitStock(input) {
    const productId = input.closest('[data-product]').dataset.product;
    const product = getState().products.find((p) => p.id === productId);
    if (!product) return;
    const value = parseStock(input.value);
    if (value === null) {
      input.value = String(product.stock);
      toast('أدخل كمية صحيحة: عدد صحيح لا يقل عن صفر.', { tone: 'error' });
      return;
    }
    input.value = String(value);
    if (setStock(productId, value)) toast(`تم تحديث مخزون «${product.name}» إلى ${fmtNumber(value)}.`);
  }

  /* ----- Add / edit form ----- */

  function openForm(productId = null) {
    const state = getState();
    const product = productId ? state.products.find((p) => p.id === productId) : null;
    if (productId && !product) {
      toast('تعذّر العثور على هذا المنتج.', { tone: 'error' });
      replaceHash('/products');
      return;
    }
    const draft = product
      ? { ...product }
      : { name: '', category: CATEGORIES[0].id, sku: suggestSku(CATEGORIES[0].id, state.products), price: '', stock: '', description: '', active: true };
    let skuEdited = Boolean(product);
    if (product) replaceHash('/products', { edit: product.id });

    openModal({
      title: product ? 'تعديل المنتج' : 'إضافة منتج جديد',
      subtitle: product ? esc(product.name) : 'أدخل بيانات المنتج كما ستظهر في المتجر.',
      body: productFormHtml(draft),
      footer: `
        ${product ? `<button type="button" class="btn btn--danger-ghost dialog__foot-start" data-action="delete-product">${icon('trash', { size: 16 })}<span>حذف</span></button>` : ''}
        <button type="button" class="btn" data-dismiss>إلغاء</button>
        <button type="submit" form="product-form" class="btn btn--primary">${product ? 'حفظ التغييرات' : 'إضافة المنتج'}</button>`,
      onOpen(handle) {
        const form = $('#product-form', handle.body);

        function showErrors(errors) {
          let firstInvalid = null;
          for (const slot of $$('[data-error]', form)) {
            const name = slot.dataset.error;
            const control = form.elements[name];
            const message = errors[name] || '';
            slot.textContent = message;
            slot.hidden = !message;
            if (control) {
              control.setAttribute('aria-invalid', String(Boolean(message)));
              const describedBy = [message && slot.id, $(`#pf-${name}-hint`, form) && `pf-${name}-hint`].filter(Boolean).join(' ');
              if (describedBy) control.setAttribute('aria-describedby', describedBy);
              else control.removeAttribute('aria-describedby');
              if (message && !firstInvalid) firstInvalid = control;
            }
          }
          $('[data-form-alert]', form).hidden = !firstInvalid;
          return firstInvalid;
        }

        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const data = Object.fromEntries(new FormData(form));
          data.active = form.elements.active.checked;
          const result = validateProduct(data, getState().products, product ? product.id : null);
          const firstInvalid = showErrors(result.errors);
          if (!result.ok) {
            if (firstInvalid) firstInvalid.focus();
            return;
          }
          const saved = saveProduct(result.value, product ? product.id : null);
          handle.close();
          toast(product ? `تم حفظ تغييرات «${saved.name}».` : `تمت إضافة «${saved.name}» إلى المنتجات.`);
        });

        // Clear a field's error as soon as the user starts fixing it.
        form.addEventListener('input', (event) => {
          const name = event.target.name;
          if (name === 'sku') skuEdited = true;
          const slot = name ? $(`[data-error="${name}"]`, form) : null;
          if (slot && !slot.hidden) {
            slot.hidden = true;
            slot.textContent = '';
            event.target.setAttribute('aria-invalid', 'false');
          }
        });
        // Suggest a SKU that matches the chosen category until the user types their own.
        form.addEventListener('change', (event) => {
          if (event.target.name === 'category' && !skuEdited) {
            form.elements.sku.value = suggestSku(event.target.value, getState().products);
          }
        });

        handle.foot.addEventListener('click', async (event) => {
          if (!event.target.closest('[data-action="delete-product"]')) return;
          const confirmed = await confirmDialog({
            title: 'حذف المنتج؟',
            message: `سيُحذف «${esc(product.name)}» من الكتالوج نهائيًا. الطلبات السابقة التي تتضمنه لن تتأثر.`,
            confirmLabel: 'حذف المنتج',
            danger: true,
          });
          if (!confirmed) return;
          deleteProduct(product.id);
          // The row that opened the form is gone: land on the add button instead of <body>.
          handle.close(undefined, { restoreFocus: false });
          $('[data-fk="add-product"]', root)?.focus({ preventScroll: true });
          toast(`تم حذف «${product.name}».`);
        });
      },
      onClose(_result, reason) {
        if (reason === 'dismiss') replaceHash('/products');
      },
    });
  }

  /* ----- Events ----- */

  root.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      const action = target.closest('[data-action]')?.dataset.action;
      if (action === 'add-product') return openForm();
      if (action === 'clear-filters') return clearFilters();

      const edit = target.closest('[data-edit]');
      if (edit) return openForm(edit.dataset.edit);

      const step = target.closest('[data-step]');
      if (step) {
        const productId = step.closest('[data-product]').dataset.product;
        const product = getState().products.find((p) => p.id === productId);
        if (product) setStock(productId, Math.max(0, product.stock + Number(step.dataset.step)));
        return undefined;
      }
      const modeButton = target.closest('[data-view]');
      if (modeButton) {
        // Table headers allow sort orders the menu does not list; fall back to a listed one.
        if (!SORTS.some(([value]) => value === sortKey())) ui.sort = { key: 'name', dir: 'asc' };
        updateSettings({ productsView: modeButton.dataset.view });
        return undefined;
      }
      const stockChip = target.closest('[data-stock]');
      if (stockChip) {
        ui.stock = stockChip.dataset.stock;
        return refresh();
      }
      const sortButton = target.closest('[data-sort]');
      if (sortButton) {
        const key = sortButton.dataset.sort;
        const firstDir = key === 'name' ? 'asc' : 'desc';
        ui.sort = { key, dir: ui.sort.key === key ? (ui.sort.dir === 'asc' ? 'desc' : 'asc') : firstDir };
        return refresh();
      }
      return undefined;
    },
    { signal },
  );

  root.addEventListener(
    'change',
    (event) => {
      const target = event.target;
      if (target.matches('[data-stock-input]')) return commitStock(target);
      if (target.matches('[data-filter="category"]')) {
        ui.category = target.value;
        return refresh();
      }
      if (target.matches('[data-sort-select]')) {
        const [key, dir] = target.value.split(':');
        ui.sort = { key, dir };
        return refresh();
      }
      return undefined;
    },
    { signal },
  );

  root.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' && event.target.matches('[data-stock-input]')) {
        event.preventDefault();
        commitStock(event.target);
        event.target.select();
      }
    },
    { signal },
  );

  const onSearch = debounce((value) => {
    ui.q = value.trim();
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
    if (event.type === 'product-stock') syncStock(event.id);
    else if (event.type === 'products' || event.type === 'settings' || event.type === 'reset') refresh();
  });

  refresh();
  if (params.edit) openForm(params.edit);

  return () => {
    abort.abort();
    unsubscribe();
  };
}
