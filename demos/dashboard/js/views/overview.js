/**
 * Overview — KPIs, revenue trend, status mix, best sellers, cities, latest orders.
 *
 * One period selector (7 / 30 / 90 days) scopes every number on the page, so
 * the cards always agree with each other. `buildOverview` derives the data
 * (pure), `overviewHtml` turns it into markup (pure), `mount` wires events.
 */

import { addDays, fmtCount, fmtDate, fmtDayMonth, fmtMoney, fmtNumber, fmtPercent, fmtRelative, NOUNS } from '../core/format.js';
import { countByStatus, indexBy, kpis, revenueSeries, salesByCity, sortRows, topProducts } from '../core/query.js';
import { getState, subscribe } from '../core/store.js';
import { donutSvg, mountLineChart, sparklineSvg } from '../ui/charts.js';
import { $, cls, esc, patch } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { avatar, deltaChip, emptyState, money, productThumb, statusBadge } from '../ui/parts.js';

export const title = 'نظرة عامة';

const PERIODS = [
  { days: 7, label: '7 أيام', phrase: 'آخر 7 أيام' },
  { days: 30, label: '30 يومًا', phrase: 'آخر 30 يومًا' },
  { days: 90, label: '90 يومًا', phrase: 'آخر 90 يومًا' },
];

/** View state kept for the session, so coming back to the page keeps the period. */
const ui = { days: 30 };

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

export function buildOverview(state, days, now = new Date()) {
  const summary = kpis(state.orders, days, now);
  const { start, end } = summary.range;
  const inPeriod = state.orders.filter((order) => {
    const created = new Date(order.createdAt);
    return created >= start && created < end;
  });
  const series = revenueSeries(state.orders, days, now);

  return {
    days,
    now,
    period: PERIODS.find((p) => p.days === days) || PERIODS[1],
    summary,
    series,
    statuses: countByStatus(inPeriod),
    orderCount: inPeriod.length,
    top: topProducts(inPeriod, 5, indexBy(state.products)),
    cities: salesByCity(inPeriod, 5),
    recent: sortRows(state.orders, (order) => order.createdAt, 'desc').slice(0, 6),
  };
}

/** Label of one chart bucket: a day, or a week range. */
function bucketLabel(point, granularity, withYear = false) {
  if (granularity === 'day') return withYear ? fmtDate(point.start) : fmtDayMonth(point.start);
  const lastDay = addDays(point.end, -1);
  return `${fmtDayMonth(point.start)} – ${withYear ? fmtDate(lastDay) : fmtDayMonth(lastDay)}`;
}

/* ------------------------------------------------------------------ */
/* Markup                                                              */
/* ------------------------------------------------------------------ */

function kpiCard({ label, glyph, value, delta, comparable, spark, hint = '' }) {
  return `
    <article class="card kpi">
      <header class="kpi__head">
        <h2 class="kpi__label">${label}</h2>
        <span class="kpi__icon">${icon(glyph, { size: 16 })}</span>
      </header>
      <p class="kpi__value">${value}</p>${hint ? `
      <p class="kpi__hint">${hint}</p>` : ''}
      <footer class="kpi__foot">
        <p class="kpi__delta">${
          comparable
            ? `${delta}<span class="kpi__vs">عن الفترة السابقة</span>`
            : '<span class="kpi__vs">لا توجد فترة سابقة للمقارنة</span>'
        }</p>
        <span class="kpi__spark">${spark}</span>
      </footer>
    </article>`;
}

function kpisHtml(model) {
  const { current, delta, comparable } = model.summary;
  const points = model.series.points;
  return `
    <section class="grid grid--kpi" aria-label="مؤشرات الأداء">
      ${kpiCard({
        label: 'الإيرادات',
        glyph: 'banknote',
        value: money(current.revenue),
        delta: deltaChip(delta.revenue),
        comparable,
        spark: sparklineSvg(points.map((p) => p.revenue)),
      })}
      ${kpiCard({
        label: 'الطلبات',
        glyph: 'orders',
        value: `<span dir="ltr">${fmtNumber(current.orders)}</span>`,
        delta: deltaChip(delta.orders),
        comparable,
        spark: sparklineSvg(points.map((p) => p.placed)),
      })}
      ${kpiCard({
        label: 'متوسط قيمة الطلب',
        glyph: 'receipt',
        value: money(current.aov),
        delta: deltaChip(delta.aov),
        comparable,
        spark: sparklineSvg(points.map((p) => (p.orders ? p.revenue / p.orders : 0))),
      })}
      ${kpiCard({
        label: 'نسبة الاسترجاع',
        glyph: 'undo',
        value: `<span dir="ltr">${fmtPercent(current.returnRate)}</span>`,
        delta: deltaChip(delta.returnRate, { unit: 'points', goodWhen: 'down' }),
        comparable,
        spark: sparklineSvg(points.map((p) => p.returns)),
        hint: 'المرتجعات المُعالَجة خلال الفترة ÷ الطلبات المُنشأة خلالها',
      })}
    </section>`;
}

function revenueCardHtml(model) {
  const { points, granularity } = model.series;
  const comparable = model.summary.comparable;
  const unit = granularity === 'day' ? 'يوميًا' : 'أسبوعيًا';
  // The same data as a table for screen-reader users. It sits in a visually
  // hidden wrapper: a <table> itself ignores the 1px size used for hiding.
  const rows = points
    .map(
      (point) =>
        `<tr><th scope="row">${esc(bucketLabel(point, granularity, true))}</th><td>${esc(fmtMoney(point.revenue))}</td><td>${point.placed}</td></tr>`,
    )
    .join('');

  return `
    <section class="card chart-card">
      <header class="card__head">
        <div class="card__titles">
          <h2 class="card__title">الإيرادات</h2>
          <p class="card__sub">مبيعات ${model.period.phrase} شاملة الضريبة · ${unit}</p>
        </div>
        ${
          comparable
            ? `<ul class="legend" aria-label="مفتاح المخطط">
                <li class="legend__item"><span class="legend__key legend__key--current"></span>الفترة الحالية</li>
                <li class="legend__item"><span class="legend__key legend__key--prev"></span>الفترة السابقة</li>
              </ul>`
            : ''
        }
      </header>
      <div class="chart" id="revenue-chart" tabindex="0" role="group"
        aria-label="مخطط الإيرادات ${unit} خلال ${model.period.phrase}. استخدم السهمين الأيمن والأيسر لاستعراض القيم."></div>
      <div class="sr-only">
        <table>
          <caption>الإيرادات ${unit} خلال ${model.period.phrase}</caption>
          <thead><tr><th scope="col">الفترة</th><th scope="col">الإيرادات</th><th scope="col">الطلبات</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
}

function statusCardHtml(model) {
  const total = model.orderCount;
  const segments = model.statuses.map((status) => ({
    id: status.id,
    label: status.label,
    value: status.count,
    color: `var(--st-${status.id})`,
  }));
  const legend = model.statuses
    .map((status) => {
      const share = total ? (status.count / total) * 100 : 0;
      return `
        <li>
          <a class="donut__row" href="#/orders?status=${status.id}" data-k="${status.id}" title="عرض الطلبات بحالة ${status.label}">
            <span class="swatch" style="--seg:var(--st-${status.id})"></span>
            <span class="donut__name">${status.label}</span>
            <span class="donut__count" dir="ltr">${fmtNumber(status.count)}</span>
            <span class="donut__share" dir="ltr">${fmtPercent(share)}</span>
          </a>
        </li>`;
    })
    .join('');

  return `
    <section class="card">
      <header class="card__head">
        <div class="card__titles">
          <h2 class="card__title">الطلبات حسب الحالة</h2>
          <p class="card__sub">توزيع طلبات ${model.period.phrase}</p>
        </div>
      </header>
      <div class="donut" data-donut data-total="${fmtNumber(total)}">
        <div class="donut__chart">
          ${donutSvg(segments)}
          <p class="donut__center"><strong data-donut-value dir="ltr">${fmtNumber(total)}</strong><span data-donut-label>إجمالي الطلبات</span></p>
        </div>
        <ul class="donut__legend">${legend}</ul>
      </div>
    </section>`;
}

function topProductsHtml(model, state) {
  const productsById = indexBy(state.products);
  const max = model.top.length ? model.top[0].revenue : 0;
  const body = model.top.length
    ? `<ol class="rank">${model.top
        .map(
          (entry) => `
          <li class="rank__item">
            ${productThumb(productsById.get(entry.productId), 'sm')}
            <div class="rank__main">
              <p class="rank__row"><span class="rank__name">${esc(entry.name)}</span><span class="rank__value">${money(entry.revenue)}</span></p>
              <div class="meter" aria-hidden="true"><span class="meter__fill" style="inline-size:${max ? Math.max(2, (entry.revenue / max) * 100).toFixed(1) : 0}%"></span></div>
              <p class="rank__meta">بيع منها ${fmtCount(entry.units, NOUNS.piece)}</p>
            </div>
          </li>`,
        )
        .join('')}</ol>`
    : emptyState({ icon: 'package', title: 'لا توجد مبيعات في هذه الفترة' });

  return `
    <section class="card">
      <header class="card__head">
        <div class="card__titles">
          <h2 class="card__title">الأكثر مبيعًا</h2>
          <p class="card__sub">حسب قيمة المبيعات قبل الضريبة</p>
        </div>
        <a class="card__link" href="#/products">كل المنتجات</a>
      </header>
      ${body}
    </section>`;
}

function citiesHtml(model) {
  const max = model.cities.reduce((top, city) => Math.max(top, city.revenue), 0);
  const body = model.cities.length
    ? `<ol class="rank">${model.cities
        .map(
          (city) => `
          <li class="rank__item">
            <div class="rank__main">
              <p class="rank__row"><span class="rank__name">${esc(city.city)}</span><span class="rank__value">${money(city.revenue)}</span></p>
              <div class="meter" aria-hidden="true"><span class="${cls('meter__fill', city.other && 'meter__fill--muted')}" style="inline-size:${max ? Math.max(2, (city.revenue / max) * 100).toFixed(1) : 0}%"></span></div>
              <p class="rank__meta">${fmtCount(city.orders, NOUNS.order)} · <span dir="ltr">${fmtPercent(city.share)}</span> من المبيعات</p>
            </div>
          </li>`,
        )
        .join('')}</ol>`
    : emptyState({ icon: 'pin', title: 'لا توجد مبيعات في هذه الفترة' });

  return `
    <section class="card">
      <header class="card__head">
        <div class="card__titles">
          <h2 class="card__title">المبيعات حسب المدينة</h2>
          <p class="card__sub">مدن الشحن الأعلى إيرادًا</p>
        </div>
      </header>
      ${body}
    </section>`;
}

function recentHtml(model, state) {
  const customersById = indexBy(state.customers);
  const items = model.recent
    .map((order) => {
      const name = customersById.get(order.customerId)?.name ?? 'عميل';
      return `
        <li>
          <a class="recent__item" href="#/orders?order=${order.id}">
            ${avatar(name, 'sm')}
            <span class="recent__main">
              <span class="recent__name">${esc(name)}</span>
              <span class="recent__meta"><span dir="ltr">#${order.number}</span> · ${esc(fmtRelative(order.createdAt, model.now))}</span>
            </span>
            <span class="recent__side">
              <span class="recent__total">${money(order.total)}</span>
              ${statusBadge(order.status)}
            </span>
          </a>
        </li>`;
    })
    .join('');

  return `
    <section class="card">
      <header class="card__head">
        <div class="card__titles">
          <h2 class="card__title">أحدث الطلبات</h2>
          <p class="card__sub">آخر ما وصل إلى المتجر</p>
        </div>
        <a class="card__link" href="#/orders">عرض الكل</a>
      </header>
      <ul class="recent">${items}</ul>
    </section>`;
}

export function overviewHtml(model, state) {
  const { start, end } = model.summary.range;
  const range = `${fmtDayMonth(start)} – ${fmtDate(addDays(end, -1))}`;
  const periods = PERIODS.map(
    (period) =>
      `<button type="button" class="${cls('segmented__btn', period.days === model.days && 'is-active')}" data-days="${period.days}" data-fk="days-${period.days}" aria-pressed="${period.days === model.days}">${period.label}</button>`,
  ).join('');

  return `
    <header class="page-head">
      <div class="page-head__text">
        <h1 class="page-title">نظرة عامة</h1>
        <p class="page-sub">أداء «${esc(state.settings.storeName)}» خلال ${model.period.phrase} · ${esc(range)}</p>
      </div>
      <div class="page-actions">
        <div class="segmented" role="group" aria-label="الفترة الزمنية">${periods}</div>
      </div>
    </header>

    ${kpisHtml(model)}

    <div class="grid grid--chart">
      ${revenueCardHtml(model)}
      ${statusCardHtml(model)}
    </div>

    <div class="grid grid--three">
      ${topProductsHtml(model, state)}
      ${citiesHtml(model)}
      ${recentHtml(model, state)}
    </div>`;
}

/** Tooltip of chart point `index` (trusted HTML: every value is formatted by us). */
function tooltipHtml(model, index) {
  const point = model.series.points[index];
  const comparable = model.summary.comparable;
  return `
    <div class="tip" dir="rtl">
      <p class="tip__title">${esc(bucketLabel(point, model.series.granularity, true))}</p>
      <p class="tip__row"><span class="legend__key legend__key--current"></span><span class="tip__label">الإيرادات</span><strong class="tip__value">${money(point.revenue)}</strong></p>
      ${comparable ? `<p class="tip__row"><span class="legend__key legend__key--prev"></span><span class="tip__label">الفترة السابقة</span><strong class="tip__value">${money(point.prevRevenue)}</strong></p>` : ''}
      <p class="tip__row"><span class="legend__key legend__key--none"></span><span class="tip__label">الطلبات</span><strong class="tip__value" dir="ltr">${fmtNumber(point.placed)}</strong></p>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Mount                                                               */
/* ------------------------------------------------------------------ */

export function mount(root) {
  const abort = new AbortController();
  const { signal } = abort;
  let model = null;
  let chart = null;

  function refresh() {
    const state = getState();
    model = buildOverview(state, ui.days);
    if (chart) chart.destroy();
    patch(root, overviewHtml(model, state));

    const { points } = model.series;
    chart = mountLineChart($('#revenue-chart', root), () => ({
      current: points.map((p) => p.revenue),
      previous: model.summary.comparable ? points.map((p) => p.prevRevenue) : null,
      labels: points.map((p) => fmtDayMonth(p.start)), // weekly buckets are labelled by their first day
      tooltip: (index) => tooltipHtml(model, index),
    }));
  }

  /** Donut ↔ legend highlight: hovering either one focuses that status. */
  function highlight(statusId) {
    const donut = $('[data-donut]', root);
    if (!donut) return;
    donut.querySelectorAll('[data-k]').forEach((el) => {
      el.classList.toggle('is-dim', Boolean(statusId) && el.dataset.k !== statusId);
    });
    const status = statusId ? model.statuses.find((s) => s.id === statusId) : null;
    $('[data-donut-value]', donut).textContent = status ? fmtNumber(status.count) : donut.dataset.total;
    $('[data-donut-label]', donut).textContent = status ? status.label : 'إجمالي الطلبات';
  }

  root.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('[data-days]');
      if (!button) return;
      ui.days = Number(button.dataset.days);
      refresh();
    },
    { signal },
  );
  for (const type of ['pointerover', 'focusin']) {
    root.addEventListener(
      type,
      (event) => {
        const el = event.target.closest('[data-donut] [data-k]');
        if (el) highlight(el.dataset.k);
      },
      { signal },
    );
  }
  for (const type of ['pointerout', 'focusout']) {
    root.addEventListener(
      type,
      (event) => {
        if (event.target.closest('[data-donut] [data-k]')) highlight(null);
      },
      { signal },
    );
  }

  const unsubscribe = subscribe((event) => {
    // Theme and sidebar changes need no re-render: colours are CSS variables
    // and the chart re-draws itself when its container is resized.
    if (event.type !== 'notifications' && event.type !== 'appearance') refresh();
  });

  refresh();

  return () => {
    abort.abort();
    unsubscribe();
    if (chart) chart.destroy();
  };
}
