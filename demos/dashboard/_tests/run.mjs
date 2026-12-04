/**
 * Static test-suite for the dashboard demo — no browser, no dependencies.
 *
 *   node _tests/run.mjs
 *
 * What it covers
 *   1. Data layer: seeded generator, filters, sorting, pagination, KPIs,
 *      CSV, validation, router parsing and the store actions.
 *   2. Rendering: every view's HTML is generated in Node and checked for
 *      balanced tags, unique ids, valid ARIA references and stray values
 *      ("undefined", "NaN"…).
 *   3. Styles: every class used by the templates has a rule in the CSS, and
 *      no asset path is absolute (the demo is hosted under a sub-path).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CATEGORIES, DEFAULT_SETTINGS, PAYMENTS, STATUSES, VAT_RATE } from '../js/core/constants.js';
import { ordersCsv, toCsv } from '../js/core/csv.js';
import {
  addDays, configureFormat, fmtCount, fmtDate, fmtDateTime, fmtMoney, fmtNumber, fmtPercent, fmtRelative,
  normalizeArabic, NOUNS, parseInputDate, parseNumber, toInputDate,
} from '../js/core/format.js';
import { createRng } from '../js/core/prng.js';
import {
  countByStatus, customerRows, customerSortValue, filterCustomers, filterOrders, filterProducts, globalSearch,
  indexBy, isRevenue, kpis, orderSortValue, pageList, paginate, parseStock, periodRange, revenueSeries,
  salesByCity, sortRows, stockLevel, stockSummary, suggestSku, topProducts, validateProduct,
} from '../js/core/query.js';
import { buildHash, parseHash } from '../js/core/router.js';
import { computeTotals, generateDataset, rebaseDataset } from '../js/core/seed.js';
import * as store from '../js/core/store.js';
import { donutSvg, lineChartSvg, niceScale, smoothPath, sparklineSvg } from '../js/ui/charts.js';
import { ICON_NAMES, icon } from '../js/ui/icons.js';
import { deltaChip, emptyState, pagination } from '../js/ui/parts.js';
import { notificationsHtml, searchResultsHtml, shellHtml } from '../js/ui/shell.js';
import * as customersView from '../js/views/customers.js';
import * as ordersView from '../js/views/orders.js';
import * as overviewView from '../js/views/overview.js';
import * as productsView from '../js/views/products.js';
import * as settingsView from '../js/views/settings.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------------ */
/* Tiny test harness                                                   */
/* ------------------------------------------------------------------ */

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (error) {
    failures.push({ name, error });
  }
}

function assert(condition, message = 'assertion failed') {
  if (!condition) throw new Error(message);
}

function equal(actual, expected, message = '') {
  if (actual !== expected) {
    throw new Error(`${message ? `${message}: ` : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function near(actual, expected, epsilon = 0.011, message = '') {
  if (Math.abs(actual - expected) > epsilon) {
    throw new Error(`${message ? `${message}: ` : ''}expected ≈${expected}, got ${actual}`);
  }
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

// A fixed "now" keeps the suite deterministic regardless of when it runs.
const NOW = new Date(2026, 11, 4, 15, 30, 0);
const data = generateDataset({ now: NOW });
const customersById = indexBy(data.customers);
const productsById = indexBy(data.products);

/* ------------------------------------------------------------------ */
/* 1. Data layer                                                       */
/* ------------------------------------------------------------------ */

test('prng: same seed gives the same sequence, different seeds differ', () => {
  const a = createRng(42);
  const b = createRng(42);
  const c = createRng(43);
  const seqA = Array.from({ length: 20 }, () => a.next());
  const seqB = Array.from({ length: 20 }, () => b.next());
  const seqC = Array.from({ length: 20 }, () => c.next());
  equal(JSON.stringify(seqA), JSON.stringify(seqB));
  assert(JSON.stringify(seqA) !== JSON.stringify(seqC));
  assert(seqA.every((n) => n >= 0 && n < 1), 'values must be in [0, 1)');
});

test('prng: helpers stay within bounds', () => {
  const rng = createRng(7);
  for (let i = 0; i < 500; i++) {
    const n = rng.int(3, 9);
    assert(n >= 3 && n <= 9 && Number.isInteger(n));
    const index = rng.weightedIndex([1, 0, 5]);
    assert(index === 0 || index === 2, 'zero-weight entries are never picked');
  }
});

test('dataset: deterministic for a given moment', () => {
  equal(JSON.stringify(generateDataset({ now: NOW })), JSON.stringify(data));
});

test('dataset: sizes match the brief', () => {
  equal(data.orders.length, 240, 'orders');
  equal(data.products.length, 40, 'products');
  equal(data.customers.length, 120, 'customers');
  equal(new Set(data.products.map((p) => p.category)).size, 6, 'categories');
  assert(data.notifications.length >= 4, 'notifications');
});

test('dataset: orders span the last 90 days and never the future', () => {
  const start = addDays(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()), -89);
  for (const order of data.orders) {
    const created = new Date(order.createdAt);
    assert(created >= start && created <= NOW, `order ${order.number} out of range: ${order.createdAt}`);
  }
  const numbers = data.orders.map((o) => o.number);
  assert(numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1), 'order numbers are sequential by date');
  equal(new Set(data.orders.map((o) => o.id)).size, 240, 'unique order ids');
});

test('dataset: totals follow subtotal − discount + shipping + 15% VAT', () => {
  for (const order of data.orders) {
    const subtotal = order.items.reduce((sum, item) => sum + item.price * item.qty, 0);
    near(order.subtotal, subtotal, 0.001, `subtotal of ${order.number}`);
    // Exact, in whole halalas: VAT is 15% of the taxable amount, halves rounded up.
    const taxable = Math.round(order.subtotal * 100) - Math.round(order.discount * 100) + Math.round(order.shipping * 100);
    equal(Math.round(order.vat * 100), Math.floor((taxable * 15 + 50) / 100), `vat of ${order.number}`);
    equal(Math.round(order.total * 100), taxable + Math.round(order.vat * 100), `total of ${order.number}`);
    assert(order.shipping === 0 || order.shipping === 25);
    assert(order.items.length >= 1 && order.items.length <= 4);
    assert(new Set(order.items.map((i) => i.productId)).size === order.items.length, 'no duplicate lines');
  }
});

test('dataset: computeTotals applies free shipping from 300 SAR', () => {
  const cheap = computeTotals([{ price: 100, qty: 1 }]);
  equal(cheap.shipping, 25);
  equal(cheap.vat, 18.75);
  equal(cheap.total, 143.75);
  const large = computeTotals([{ price: 200, qty: 2 }], 0.1);
  equal(large.discount, 40);
  equal(large.shipping, 0);
  equal(large.total, 414);
  // Half-halala VAT rounds up (binary floating point used to round these down).
  const half = computeTotals([{ price: 349, qty: 2 }], 0.15);
  equal(half.discount, 104.7);
  equal(half.vat, 89);
  equal(half.total, 682.3);
  equal(computeTotals([{ price: 39, qty: 2 }], 0.15).vat, 13.7);
  equal(computeTotals([{ price: 273, qty: 1 }], 0.1).vat, 40.61);
});

test('dataset: every status has a consistent timeline', () => {
  const valid = new Set(STATUSES.map((s) => s.id));
  for (const order of data.orders) {
    assert(valid.has(order.status), `unknown status ${order.status}`);
    const timeline = order.timeline;
    equal(timeline[0].status, 'new');
    equal(timeline[0].at, order.createdAt);
    equal(timeline[timeline.length - 1].status, order.status, `timeline of ${order.number} ends with its status`);
    for (let i = 1; i < timeline.length; i++) {
      assert(timeline[i].at >= timeline[i - 1].at, `timeline of ${order.number} goes back in time`);
      assert(new Date(timeline[i].at) <= NOW, `timeline of ${order.number} is in the future`);
    }
  }
  const counts = Object.fromEntries(countByStatus(data.orders).map((s) => [s.id, s.count]));
  for (const status of STATUSES) assert(counts[status.id] > 0, `no order with status ${status.id}`);
});

test('dataset: references, payments and customers are valid', () => {
  const payments = new Set(PAYMENTS.map((p) => p.id));
  for (const order of data.orders) {
    assert(customersById.has(order.customerId), 'customer exists');
    assert(payments.has(order.payment), 'payment exists');
    equal(order.city, customersById.get(order.customerId).city, 'ships to the customer city');
    for (const item of order.items) assert(productsById.has(item.productId), 'product exists');
  }
  equal(new Set(data.customers.map((c) => c.name)).size, 120, 'unique customer names');
  for (const customer of data.customers) {
    assert(/^\S+ \S\.$/.test(customer.name), `name is "first name + initial": ${customer.name}`);
    assert(customer.email.endsWith('@example.com'), 'reserved e-mail domain');
    assert(customer.phone.includes('•'), 'phone numbers are masked');
  }
  const firstOrder = new Map();
  for (const order of data.orders) if (!firstOrder.has(order.customerId)) firstOrder.set(order.customerId, order.createdAt);
  for (const customer of data.customers) {
    const first = firstOrder.get(customer.id);
    assert(!first || customer.joinedAt <= first, `${customer.id} ordered before joining`);
  }
});

test('dataset: products cover every stock state the UI shows', () => {
  const summary = stockSummary(data.products, 10);
  assert(summary.out >= 2, 'sold-out products');
  assert(summary.low >= 2, 'low-stock products');
  assert(summary.ok >= 20, 'healthy products');
  assert(data.products.some((p) => !p.active), 'an unpublished product');
  equal(new Set(data.products.map((p) => p.sku)).size, 40, 'unique SKUs');
});

test('dataset: rebasing shifts every date by whole days', () => {
  const copy = JSON.parse(JSON.stringify(data));
  equal(rebaseDataset(copy, NOW), false, 'same day → nothing to do');
  const later = addDays(NOW, 3);
  equal(rebaseDataset(copy, later), true);
  const shift = new Date(copy.orders[0].createdAt) - new Date(data.orders[0].createdAt);
  equal(shift, 3 * 86_400_000);
  equal(new Date(copy.orders[5].timeline[0].at) - new Date(data.orders[5].timeline[0].at), 3 * 86_400_000);
  equal(rebaseDataset(copy, later), false, 'idempotent');
});

test('dataset: rebasing to an earlier time of day never dates history in the future', () => {
  for (const [first, next] of [
    [new Date(2026, 11, 4, 22, 0), new Date(2026, 11, 5, 9, 0)],
    [new Date(2026, 11, 4, 15, 30), new Date(2026, 11, 5, 8, 0)],
    [new Date(2026, 11, 4, 23, 50), new Date(2026, 11, 6, 0, 0, 20)],
  ]) {
    const copy = JSON.parse(JSON.stringify(generateDataset({ now: first })));
    equal(rebaseDataset(copy, next), true);
    const label = `${first.toISOString()} → ${next.toISOString()}`;
    for (const order of copy.orders) {
      assert(new Date(order.createdAt) <= next, `${label}: order ${order.number} in the future`);
      equal(order.timeline[0].at, order.createdAt, `${label}: timeline starts at createdAt`);
      for (let i = 0; i < order.timeline.length; i++) {
        assert(new Date(order.timeline[i].at) <= next, `${label}: timeline of ${order.number} in the future`);
        if (i) assert(order.timeline[i].at >= order.timeline[i - 1].at, `${label}: timeline of ${order.number} goes back in time`);
      }
    }
    for (const notification of copy.notifications) assert(new Date(notification.at) <= next, `${label}: notification in the future`);
  }
});

test('format: numbers, money and percentages use Western digits', () => {
  configureFormat(DEFAULT_SETTINGS);
  equal(fmtNumber(1234567), '1,234,567');
  equal(fmtMoney(1234.5), '1,234.50 ر.س');
  equal(fmtPercent(12.345), '12.3%');
  equal(fmtPercent(-0.01), '0.0%');
  configureFormat({ currency: 'sar_code', decimals: false });
  equal(fmtMoney(1234.5), '1,235 SAR');
  configureFormat(DEFAULT_SETTINGS);
  assert(!/[٠-٩]/.test(fmtMoney(987654.32) + fmtDate(NOW)), 'no Arabic-Indic digits');
});

test('format: Arabic dates and relative time', () => {
  equal(fmtDate(new Date(2026, 11, 4)), '4 ديسمبر 2026');
  equal(fmtDateTime(new Date(2026, 0, 9, 15, 5)), '9 يناير 2026، 3:05 م');
  equal(fmtDateTime(new Date(2026, 0, 9, 0, 30)), '9 يناير 2026، 12:30 ص');
  const ago = (ms) => fmtRelative(new Date(NOW.getTime() - ms), NOW);
  equal(ago(20_000), 'الآن');
  equal(ago(60_000), 'قبل دقيقة');
  equal(ago(2 * 60_000), 'قبل دقيقتين');
  equal(ago(5 * 60_000), 'قبل 5 دقائق');
  equal(ago(15 * 60_000), 'قبل 15 دقيقة');
  equal(ago(2 * 3_600_000), 'قبل ساعتين');
  equal(ago(26 * 3_600_000), 'أمس');
  equal(ago(3 * 86_400_000), 'قبل 3 أيام');
  equal(ago(15 * 86_400_000), 'قبل أسبوعين');
});

test('format: Arabic plural agreement', () => {
  equal(fmtCount(1, NOUNS.order), 'طلب واحد');
  equal(fmtCount(2, NOUNS.order), 'طلبان');
  equal(fmtCount(2, NOUNS.order, { oblique: true }), 'طلبين');
  equal(fmtCount(3, NOUNS.order), '3 طلبات');
  equal(fmtCount(10, NOUNS.order), '10 طلبات');
  equal(fmtCount(11, NOUNS.order), '11 طلبًا');
  equal(fmtCount(99, NOUNS.order), '99 طلبًا');
  equal(fmtCount(100, NOUNS.order), '100 طلب');
  equal(fmtCount(103, NOUNS.order), '103 طلبات');
  equal(fmtCount(240, NOUNS.order), '240 طلبًا');
  equal(fmtCount(1200, NOUNS.customer), '1,200 عميل');
});

test('format: input dates, Arabic search folding and number parsing', () => {
  equal(toInputDate(new Date(2026, 2, 7)), '2026-03-07');
  equal(parseInputDate('2026-03-07').getTime(), new Date(2026, 2, 7).getTime());
  equal(parseInputDate('07/03/2026'), null);
  equal(normalizeArabic('  أَحْمَد  '), 'احمد');
  equal(normalizeArabic('نورة'), normalizeArabic('نوره'));
  equal(normalizeArabic('مصطفى'), normalizeArabic('مصطفي'));
  equal(normalizeArabic('١٠٤١٨'), '10418');
  equal(parseNumber('١٢٫٥'), 12.5);
  equal(parseNumber('1,250.75'), 1250.75);
  assert(Number.isNaN(parseNumber('abc')));
  assert(Number.isNaN(parseNumber('')));
});

test('orders: status, payment and combined filters', () => {
  for (const status of STATUSES) {
    const rows = filterOrders(data.orders, { status: status.id }, customersById);
    assert(rows.length > 0 && rows.every((o) => o.status === status.id), status.id);
  }
  const mada = filterOrders(data.orders, { payment: 'mada' }, customersById);
  assert(mada.length > 0 && mada.every((o) => o.payment === 'mada'));
  const both = filterOrders(data.orders, { status: 'completed', payment: 'mada' }, customersById);
  equal(both.length, data.orders.filter((o) => o.status === 'completed' && o.payment === 'mada').length);
  equal(filterOrders(data.orders, { status: 'all', payment: 'all' }, customersById).length, 240);
});

test('orders: date-range filter is inclusive on both ends', () => {
  const day = toInputDate(addDays(NOW, -10));
  const sameDay = filterOrders(data.orders, { from: day, to: day }, customersById);
  equal(sameDay.length, data.orders.filter((o) => toInputDate(o.createdAt) === day).length);
  const from = toInputDate(addDays(NOW, -20));
  const range = filterOrders(data.orders, { from, to: day }, customersById);
  assert(range.every((o) => toInputDate(o.createdAt) >= from && toInputDate(o.createdAt) <= day));
  assert(range.length >= sameDay.length);
  equal(filterOrders(data.orders, { from: toInputDate(addDays(NOW, 1)) }, customersById).length, 0, 'future range');
});

test('orders: search by number, customer name (folded spelling) and city', () => {
  const target = data.orders[100];
  const byNumber = filterOrders(data.orders, { q: `#${target.number}` }, customersById);
  equal(byNumber.length, 1);
  equal(byNumber[0].id, target.id);
  equal(filterOrders(data.orders, { q: '١٠٤١٨' }, customersById)[0].number, 10418, 'Arabic-Indic digits');

  const withHamza = data.customers.find((c) => /^[أإ]/.test(c.name) && data.orders.some((o) => o.customerId === c.id));
  assert(withHamza, 'fixture: a customer whose name starts with a hamza');
  const typed = withHamza.name.replace(/^[أإ]/, 'ا').replace('.', '');
  const byName = filterOrders(data.orders, { q: typed }, customersById);
  assert(byName.some((o) => o.customerId === withHamza.id), `"${typed}" finds ${withHamza.name}`);

  const byCity = filterOrders(data.orders, { q: 'الرياض' }, customersById);
  assert(byCity.length > 0 && byCity.every((o) => o.city === 'الرياض' || customersById.get(o.customerId).name.includes('الرياض')));
  equal(filterOrders(data.orders, { q: 'zzzz-no-match' }, customersById).length, 0);
});

test('sorting: numeric, date, Arabic text, direction and stability', () => {
  const byTotal = sortRows(data.orders, orderSortValue('total', customersById), 'desc');
  assert(byTotal.every((o, i) => i === 0 || byTotal[i - 1].total >= o.total));
  const byDate = sortRows(data.orders, orderSortValue('date', customersById), 'asc');
  assert(byDate.every((o, i) => i === 0 || byDate[i - 1].createdAt <= o.createdAt));
  const byName = sortRows(data.customers, (c) => c.name, 'asc');
  const collator = new Intl.Collator('ar');
  assert(byName.every((c, i) => i === 0 || collator.compare(byName[i - 1].name, c.name) <= 0));

  const rows = [{ k: 1, id: 'a' }, { k: 0, id: 'b' }, { k: 1, id: 'c' }, { k: 0, id: 'd' }];
  equal(sortRows(rows, (r) => r.k, 'asc').map((r) => r.id).join(''), 'bdac', 'stable ascending');
  equal(sortRows(rows, (r) => r.k, 'desc').map((r) => r.id).join(''), 'acbd', 'stable descending');
  equal(sortRows([{ v: 3 }, { v: null }, { v: 1 }], (r) => r.v, 'desc').map((r) => r.v).join(','), '3,1,', 'nulls last when descending');
  equal(data.orders[0].number, 10418, 'sortRows does not mutate its input');
});

test('pagination: slices, clamps and builds page lists', () => {
  const sorted = sortRows(data.orders, orderSortValue('date', customersById), 'desc');
  const first = paginate(sorted, 1, 10);
  equal(first.items.length, 10);
  equal(first.pages, 24);
  equal(first.from, 1);
  equal(first.to, 10);
  const last = paginate(sorted, 24, 10);
  equal(last.items.length, 10);
  equal(last.to, 240);
  equal(paginate(sorted, 99, 10).page, 24, 'clamped to the last page');
  equal(paginate(sorted, -3, 10).page, 1, 'clamped to the first page');
  const partial = paginate(sorted, 5, 50);
  equal(partial.items.length, 40);
  equal(partial.from, 201);
  const empty = paginate([], 1, 10);
  equal(empty.pages, 1);
  equal(empty.from, 0);
  equal(empty.to, 0);
  const seen = new Set();
  for (let p = 1; p <= 24; p++) paginate(sorted, p, 10).items.forEach((o) => seen.add(o.id));
  equal(seen.size, 240, 'pages cover every row exactly once');

  equal(pageList(1, 5).join(' '), '1 2 3 4 5');
  equal(pageList(1, 24).join(' '), '1 2 3 4 5 … 24');
  equal(pageList(12, 24).join(' '), '1 … 11 12 13 … 24');
  equal(pageList(24, 24).join(' '), '1 … 20 21 22 23 24');
  for (let p = 1; p <= 24; p++) assert(pageList(p, 24).includes(p), `page ${p} is listed`);
});

test('kpis: periods, revenue rules and deltas', () => {
  const range = periodRange(30, NOW);
  equal((range.end - range.start) / 86_400_000, 30);
  equal(range.prevEnd.getTime(), range.start.getTime());

  for (const days of [7, 30, 90]) {
    const k = kpis(data.orders, days, NOW);
    const inPeriod = data.orders.filter((o) => new Date(o.createdAt) >= k.range.start && new Date(o.createdAt) < k.range.end);
    equal(k.current.orders, inPeriod.length, `${days}d order count`);
    const revenue = inPeriod.filter(isRevenue).reduce((sum, o) => sum + o.total, 0);
    near(k.current.revenue, revenue, 0.01, `${days}d revenue`);
    near(k.current.aov, k.current.paidOrders ? revenue / k.current.paidOrders : 0, 0.01, `${days}d AOV`);
    assert(k.current.returnRate >= 0 && k.current.returnRate <= 100);
  }
  equal(kpis(data.orders, 90, NOW).current.orders, 240, '90 days cover the whole dataset');
  equal(kpis(data.orders, 90, NOW).comparable, false, 'nothing before the dataset to compare with');
  equal(kpis(data.orders, 90, NOW).delta.revenue, null);
  const month = kpis(data.orders, 30, NOW);
  assert(month.comparable && Number.isFinite(month.delta.revenue) && Number.isFinite(month.delta.returnRate));
  near(month.delta.orders, ((month.current.orders - month.previous.orders) / month.previous.orders) * 100, 1e-9);
});

test('kpis: chart series adds up to the headline revenue', () => {
  for (const days of [7, 30, 90]) {
    const series = revenueSeries(data.orders, days, NOW);
    const k = kpis(data.orders, days, NOW);
    equal(series.points.length, days === 90 ? 13 : days, `${days}d bucket count`);
    equal(series.granularity, days === 90 ? 'week' : 'day');
    near(series.points.reduce((sum, p) => sum + p.revenue, 0), k.current.revenue, 0.05, `${days}d revenue`);
    equal(series.points.reduce((sum, p) => sum + p.orders, 0), k.current.paidOrders, `${days}d paid orders`);
    equal(series.points.reduce((sum, p) => sum + p.placed, 0), k.current.orders, `${days}d placed orders match the «الطلبات» card`);
    equal(series.points.reduce((sum, p) => sum + p.returns, 0), k.current.returns, `${days}d returns`);
    near(series.points.reduce((sum, p) => sum + p.prevRevenue, 0), k.previous.revenue, 0.05, `${days}d previous revenue`);
    for (let i = 1; i < series.points.length; i++) {
      equal(series.points[i].start.getTime(), series.points[i - 1].end.getTime(), 'buckets are contiguous');
    }
    equal(series.points[0].start.getTime(), k.range.start.getTime());
    equal(series.points[series.points.length - 1].end.getTime(), k.range.end.getTime());
  }
});

test('aggregations: statuses, best sellers and cities', () => {
  equal(countByStatus(data.orders).reduce((sum, s) => sum + s.count, 0), 240);

  const top = topProducts(data.orders, 5, productsById);
  equal(top.length, 5);
  assert(top.every((p, i) => i === 0 || top[i - 1].revenue >= p.revenue), 'sorted by revenue');
  const first = top[0];
  const expected = data.orders.filter(isRevenue).flatMap((o) => o.items).filter((i) => i.productId === first.productId);
  near(first.revenue, expected.reduce((sum, i) => sum + i.price * i.qty, 0), 0.01);
  equal(first.units, expected.reduce((sum, i) => sum + i.qty, 0));

  const cities = salesByCity(data.orders, 5);
  equal(cities.length, 6, '5 cities + "other"');
  assert(cities[5].other);
  near(cities.reduce((sum, c) => sum + c.share, 0), 100, 0.001, 'shares add up to 100%');
  near(cities.reduce((sum, c) => sum + c.revenue, 0), kpis(data.orders, 90, NOW).current.revenue, 0.05);
});

test('customers: stats, segments, filters and sorting', () => {
  const rows = customerRows(data.customers, data.orders);
  equal(rows.length, 120);
  equal(rows.reduce((sum, r) => sum + r.orders, 0), 240, 'every order belongs to a customer');
  near(rows.reduce((sum, r) => sum + r.spend, 0), kpis(data.orders, 90, NOW).current.revenue, 0.5, 'spend equals revenue');
  assert(rows.some((r) => r.orders === 0 && r.segment.id === 'none'), 'customers without orders exist');
  assert(rows.some((r) => r.segment.id === 'vip'), 'VIP customers exist');
  for (const row of rows.filter((r) => r.orders > 0)) {
    const own = data.orders.filter((o) => o.customerId === row.id);
    equal(row.lastOrderAt, own[own.length - 1].createdAt, 'last order is the newest');
  }
  const riyadh = filterCustomers(rows, { city: 'الرياض' });
  assert(riyadh.length > 0 && riyadh.every((r) => r.city === 'الرياض'));
  const vip = filterCustomers(rows, { segment: 'vip' });
  assert(vip.every((r) => r.segment.id === 'vip'));
  const bySpend = sortRows(rows, customerSortValue('spend'), 'desc');
  assert(bySpend.every((r, i) => i === 0 || bySpend[i - 1].spend >= r.spend));
  const byLast = sortRows(rows, customerSortValue('last'), 'desc');
  equal(byLast[byLast.length - 1].lastOrderAt, null, 'customers without orders sort last');
});

test('products: stock levels, filters and SKU suggestion', () => {
  equal(stockLevel({ stock: 0 }, 10), 'out');
  equal(stockLevel({ stock: 10 }, 10), 'low');
  equal(stockLevel({ stock: 11 }, 10), 'ok');
  const low = filterProducts(data.products, { stock: 'low' }, 10);
  assert(low.length > 0 && low.every((p) => p.stock > 0 && p.stock <= 10));
  const perfume = filterProducts(data.products, { category: 'perfume' });
  equal(perfume.length, 7);
  assert(filterProducts(data.products, { q: 'ELC-1001' }).length === 1, 'search by SKU');
  assert(filterProducts(data.products, { q: 'ساعه ذكيه' }).length === 1, 'search folds ة/ه');
  equal(suggestSku('electronics', data.products), 'ELC-1008');
  equal(parseStock('12'), 12);
  equal(parseStock('٧'), 7);
  equal(parseStock('-1'), null);
  equal(parseStock('1.5'), null);
  equal(parseStock(''), null);
});

test('products: form validation', () => {
  const valid = { name: 'منتج تجريبي جديد', category: 'home', price: '149.5', stock: '20', sku: 'hom-2001', description: '', active: true };
  const ok = validateProduct(valid, data.products);
  assert(ok.ok, JSON.stringify(ok.errors));
  equal(ok.value.sku, 'HOM-2001', 'SKU is upper-cased');
  equal(ok.value.price, 149.5);
  equal(ok.value.stock, 20);

  const bad = validateProduct({ name: 'أ', category: 'nope', price: '0', stock: '-2', sku: '' }, data.products);
  assert(!bad.ok);
  for (const field of ['name', 'category', 'price', 'stock', 'sku']) assert(bad.errors[field], `error for ${field}`);

  const existing = data.products[0];
  assert(validateProduct({ ...valid, sku: existing.sku.toLowerCase() }, data.products).errors.sku, 'duplicate SKU rejected');
  assert(validateProduct({ ...valid, sku: existing.sku }, data.products, existing.id).ok, 'own SKU allowed when editing');
  assert(validateProduct({ ...valid, price: '١٤٩٫٥' }, data.products).ok, 'Arabic digits accepted');
  assert(validateProduct({ ...valid, sku: 'bad sku!' }, data.products).errors.sku, 'SKU charset');
  assert(validateProduct({ ...valid, price: '0.004' }, data.products).errors.price, 'a price that rounds to 0.00 is rejected');
  equal(validateProduct({ ...valid, price: '0.005' }, data.products).value.price, 0.01, 'the smallest valid price');
  for (const bogus of ['constructor', '__proto__', 'toString']) {
    assert(validateProduct({ ...valid, category: bogus }, data.products).errors.category, `category "${bogus}" rejected`);
  }
});

test('global search: grouped results across entities', () => {
  const state = { ...data, settings: DEFAULT_SETTINGS };
  equal(globalSearch(state, '   ').total, 0);
  const byOrder = globalSearch(state, '10500');
  equal(byOrder.orders.length, 1);
  const byProduct = globalSearch(state, 'عطر');
  assert(byProduct.products.length >= 2);
  const customer = data.customers[3];
  assert(globalSearch(state, customer.name).customers.some((c) => c.id === customer.id));
  assert(globalSearch(state, 'جدة').orders.length <= 4, 'respects the limit');
});

test('csv: BOM, CRLF, quoting and formula neutralisation', () => {
  const csv = toCsv(
    [
      { header: 'الاسم', value: (r) => r.name },
      { header: 'القيمة', value: (r) => r.value },
    ],
    [
      { name: 'نص, مع فاصلة', value: 10 },
      { name: 'اقتباس "مزدوج"', value: -5.5 },
      { name: '=SUM(A1:A9)', value: null },
      { name: 'سطر\nجديد', value: 0 },
    ],
  );
  equal(csv.charCodeAt(0), 0xfeff, 'starts with a UTF-8 BOM');
  const lines = csv.slice(1).split('\r\n');
  equal(lines[0], 'الاسم,القيمة');
  equal(lines[1], '"نص, مع فاصلة",10');
  equal(lines[2], '"اقتباس ""مزدوج""",-5.5');
  equal(lines[3], "'=SUM(A1:A9),");
  assert(csv.includes('"سطر\nجديد",0'), 'embedded newline is quoted');
  assert(csv.endsWith('\r\n'));
});

test('csv: orders export has one row per filtered order', () => {
  const filtered = filterOrders(data.orders, { status: 'shipped' }, customersById);
  const csv = ordersCsv(filtered, customersById);
  const lines = csv.slice(1).trimEnd().split('\r\n');
  equal(lines.length, filtered.length + 1);
  equal(lines[0].split(',').length, 12, 'twelve columns');
  assert(lines[0].startsWith('رقم الطلب,تاريخ الطلب,العميل'));
  const firstRow = lines[1].split(',');
  equal(Number(firstRow[0]), filtered[0].number);
  equal(firstRow[4], 'تم الشحن');
  equal(Number(firstRow[11]), filtered[0].total);
  const bytes = Buffer.from(csv, 'utf8');
  equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf', 'BOM bytes on disk');
});

test('router: parse and build hashes', () => {
  equal(parseHash('').path, '/overview');
  equal(parseHash('#/').path, '/overview');
  equal(parseHash('#/orders').path, '/orders');
  equal(parseHash('#/orders/').path, '/orders');
  const parsed = parseHash('#/orders?order=o10418&q=%D9%86%D9%88%D8%B1%D8%A9+%D8%B3');
  equal(parsed.params.order, 'o10418');
  equal(parsed.params.q, 'نورة س');
  equal(buildHash('/orders', { order: 'o10418', empty: '', none: null }), '#/orders?order=o10418');
  equal(buildHash('/settings'), '#/settings');
  const roundTrip = parseHash(buildHash('/customers', { q: 'محمد ع.' }));
  equal(roundTrip.path, '/customers');
  equal(roundTrip.params.q, 'محمد ع.');
});

test('store: actions mutate state, notify subscribers and can be undone', () => {
  const state = store.initStore(NOW); // no localStorage in Node → in-memory only
  equal(state.orders.length, 240);
  equal(state.settings.storeName, DEFAULT_SETTINGS.storeName);

  const events = [];
  const unsubscribe = store.subscribe((event) => events.push(event.type));

  const target = store.getState().orders.find((o) => o.status === 'new');
  const before = target.timeline.length;
  const snapshot = store.setOrderStatus([target.id], 'shipped', NOW);
  equal(snapshot.length, 1);
  equal(target.status, 'shipped');
  equal(target.timeline.length, before + 1);
  assert(target.timeline[before].manual);
  equal(store.setOrderStatus([target.id], 'shipped').length, 0, 'no-op when status is unchanged');
  store.restoreOrders(snapshot);
  equal(target.status, 'new');
  equal(target.timeline.length, before);

  const product = store.getState().products[0];
  equal(store.setStock(product.id, product.stock + 5), true);
  equal(store.setStock(product.id, product.stock), false, 'unchanged stock is ignored');

  const created = store.saveProduct({ name: 'منتج اختبار', category: 'home', price: 10, stock: 1, sku: 'HOM-9999', description: '', active: true });
  equal(store.getState().products.length, 41);
  equal(store.getState().products[0].id, created.id, 'new products are listed first');
  store.saveProduct({ name: 'اسم معدّل' }, created.id);
  equal(store.getState().products[0].name, 'اسم معدّل');
  store.deleteProduct(created.id);
  equal(store.getState().products.length, 40);

  store.updateSettings({ storeName: 'متجر الاختبار', lowStock: 5 });
  equal(store.getState().settings.storeName, 'متجر الاختبار');
  store.updateSettings({ storeName: 'متجر الاختبار' });
  store.markNotificationsRead();
  assert(store.getState().notifications.every((n) => n.read));

  store.updateSettings({ theme: 'dark' });
  store.resetDemoData(NOW);
  equal(store.getState().settings.storeName, DEFAULT_SETTINGS.storeName, 'reset restores store defaults');
  equal(store.getState().settings.theme, 'dark', 'reset keeps the theme');
  equal(JSON.stringify(store.getState().orders), JSON.stringify(data.orders), 'reset regenerates the same data');

  unsubscribe();
  equal(
    events.join(','),
    'orders,orders,product-stock,products,products,products,settings,notifications,appearance,reset',
    'one event per effective change',
  );
});

test('store: product ids are never reused', () => {
  store.initStore(NOW);
  const values = { category: 'home', price: 10, stock: 1, description: '', active: true };
  const created = store.saveProduct({ ...values, name: 'منتج اختبار', sku: 'HOM-9999' });
  store.deleteProduct(created.id);
  const again = store.saveProduct({ ...values, name: 'منتج اختبار آخر', sku: 'HOM-9998' });
  assert(again.id !== created.id, 'a deleted product id is never reused');
  // Deleting the catalogue's highest id must not hand its sales history to the next new product.
  const highest = [...store.getState().products].sort((a, b) => Number(b.id.slice(1)) - Number(a.id.slice(1)))[0];
  store.deleteProduct(highest.id);
  const fresh = store.saveProduct({ ...values, name: 'منتج جديد تمامًا', sku: 'HOM-9997' });
  assert(fresh.id !== highest.id, 'new id differs from the deleted one');
  assert(!store.getState().orders.some((o) => o.items.some((i) => i.productId === fresh.id)), 'new product starts without sales');
  store.resetDemoData(NOW);
});

/* ------------------------------------------------------------------ */
/* 2. Rendering                                                        */
/* ------------------------------------------------------------------ */

const VOID_TAGS = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'source', 'wbr']);

/** Minimal HTML well-formedness check for our own templates. */
function checkHtml(html, label) {
  const stack = [];
  const tagPattern = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let match;
  while ((match = tagPattern.exec(html))) {
    const [, closing, rawName, rest] = match;
    const name = rawName.toLowerCase();
    if (closing) {
      const open = stack.pop();
      if (open !== name) throw new Error(`${label}: </${name}> closes <${open ?? 'nothing'}> near "${html.slice(Math.max(0, match.index - 60), match.index + 20)}"`);
    } else if (!VOID_TAGS.has(name) && !rest.trimEnd().endsWith('/')) {
      stack.push(name);
    }
  }
  if (stack.length) throw new Error(`${label}: unclosed <${stack.join('>, <')}>`);

  const text = html.replace(/<[^>]*>/g, ' ');
  for (const bad of ['undefined', 'NaN', '[object Object]', 'Invalid Date', 'null']) {
    if (text.includes(bad) || new RegExp(`="[^"]*\\b${bad.replace(/[[\]]/g, '\\$&')}\\b[^"]*"`).test(html)) {
      const at = html.indexOf(bad);
      throw new Error(`${label}: contains "${bad}" near "${html.slice(Math.max(0, at - 80), at + 40)}"`);
    }
  }
  if (/\$\{/.test(html)) throw new Error(`${label}: unrendered template expression`);

  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (duplicates.length) throw new Error(`${label}: duplicate ids ${[...new Set(duplicates)].join(', ')}`);
  return new Set(ids);
}

/** Every id referenced by label[for] / aria-* must exist in the same fragment. */
function checkReferences(html, label, knownIds = new Set()) {
  const ids = new Set([...checkHtml(html, label), ...knownIds]);
  for (const attribute of ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls']) {
    for (const match of html.matchAll(new RegExp(`\\s${attribute}="([^"]+)"`, 'g'))) {
      for (const id of match[1].split(/\s+/)) {
        if (!ids.has(id)) throw new Error(`${label}: ${attribute}="${id}" points to a missing id`);
      }
    }
  }
}

/** Buttons without text need an accessible name; images of text are not used at all. */
function checkAccessibleNames(html, label) {
  for (const match of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const [, attributes, inner] = match;
    const text = inner.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, '').trim();
    if (!text && !/aria-label="[^"]+"/.test(attributes)) throw new Error(`${label}: icon-only button without aria-label: ${match[0].slice(0, 120)}`);
    if (!/\stype="(button|submit)"/.test(attributes)) throw new Error(`${label}: <button> without an explicit type: ${match[0].slice(0, 120)}`);
  }
  for (const match of html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
    const attributes = match[2];
    if (/type="hidden"/.test(attributes)) continue;
    const id = /\sid="([^"]+)"/.exec(attributes)?.[1];
    const labelled =
      /aria-label="[^"]+"/.test(attributes) ||
      (id && html.includes(`for="${id}"`)) ||
      // wrapped by a <label> … </label>
      /<label\b[^>]*>(?:(?!<\/label>)[\s\S])*$/.test(html.slice(0, match.index));
    if (!labelled) throw new Error(`${label}: form control without a label: ${match[0].slice(0, 140)}`);
  }
}

const rendered = {}; // label → html, reused by the CSS coverage test

function render(label, html, { references = true, knownIds } = {}) {
  rendered[label] = html;
  if (references) checkReferences(html, label, knownIds);
  else checkHtml(html, label);
  checkAccessibleNames(html, label);
  return html;
}

store.initStore(NOW);
configureFormat(store.getState().settings);

test('render: shell, notifications and search results', () => {
  const state = store.getState();
  const html = render('shell', shellHtml(state.settings));
  assert(html.includes('عرض تجريبي — بيانات وهمية'), 'demo badge');
  assert(html.includes('href="../../index.html"'), 'link to the developer page');
  assert(html.includes('إعادة ضبط بيانات العرض'), 'reset action');
  for (const route of ['overview', 'orders', 'products', 'customers', 'settings']) assert(html.includes(`href="#/${route}"`), route);

  const notifications = notificationsHtml(state);
  render('notifications', notifications.html);
  assert(notifications.unread >= 1);

  const results = searchResultsHtml(state, 'عطر');
  render('search results', results.html);
  assert(results.count >= 2);
  const none = searchResultsHtml(state, '<script>alert(1)</script>');
  equal(none.count, 0);
  assert(!none.html.includes('<script>'), 'queries are escaped');
});

test('render: overview for every period', () => {
  const state = store.getState();
  for (const days of [7, 30, 90]) {
    const model = overviewView.buildOverview(state, days, NOW);
    const html = render(`overview ${days}d`, overviewView.overviewHtml(model, state));
    equal((html.match(/class="card kpi"/g) || []).length, 4, 'four KPI cards');
    assert(html.includes('id="revenue-chart"'));
    equal((html.match(/class="donut__row"/g) || []).length, 6, 'six statuses in the legend');
    equal((html.match(/class="recent__item"/g) || []).length, 6, 'six recent orders');
    assert(html.includes(`aria-pressed="true">${days === 7 ? '7 أيام' : `${days} يومًا`}`), 'active period');
  }
  // An empty store must still render (new shop, no orders yet).
  const empty = { ...state, orders: [] };
  render('overview empty', overviewView.overviewHtml(overviewView.buildOverview(empty, 30, NOW), empty));
});

test('render: orders table, empty state and drawer', () => {
  const state = store.getState();
  const view = ordersView.compute(state);
  render('orders page', ordersView.pageHtml());
  const html = render('orders results', ordersView.resultsHtml(view));
  equal((html.match(/<tr role="row" class="row-link/g) || []).length, 10, 'ten rows per page');
  assert(html.includes('aria-sort="descending"'), 'sorted column is announced');
  assert(html.includes('data-select-all'));
  equal((html.match(/data-label="/g) || []).length, 60, 'cells carry labels for the card layout');

  render('orders empty', ordersView.resultsHtml({ ...view, page: paginate([], 1, 10) }));

  for (const status of STATUSES) {
    const order = state.orders.find((o) => o.status === status.id);
    const body = render(`order drawer (${status.id})`, ordersView.orderBodyHtml(order, state));
    assert(body.includes('ضريبة القيمة المضافة'), 'VAT line');
    equal((body.match(/class="line"/g) || []).length, order.items.length, 'one line per item');
    equal((body.match(/timeline__item/g) || []).length, order.timeline.length, 'one entry per timeline event');
  }
});

test('render: products grid, table and form', () => {
  const state = store.getState();
  render('products page', productsView.pageHtml());

  const grid = render('products grid', productsView.resultsHtml(productsView.compute(state)));
  equal((grid.match(/<li class="pcard/g) || []).length, 40);
  assert(grid.includes('is-low') && grid.includes('is-out'), 'stock highlighting classes');
  equal((grid.match(/data-stock-input/g) || []).length, 40, 'inline stock editors');

  store.updateSettings({ productsView: 'table' });
  const table = render('products table', productsView.resultsHtml(productsView.compute(store.getState())));
  equal((table.match(/<tr role="row" class="[^"]*" data-product/g) || []).length, 40);
  store.updateSettings({ productsView: 'grid' });

  const form = render('product form', productsView.productFormHtml({ ...state.products[0] }));
  for (const field of ['name', 'category', 'sku', 'price', 'stock', 'description', 'active']) {
    assert(new RegExp(`name="${field}"`).test(form), `form field ${field}`);
  }
  const hostile = productsView.productFormHtml({ ...state.products[0], name: '"><img src=x onerror=1>' });
  assert(!hostile.includes('<img'), 'values are escaped inside attributes');
});

test('render: customers table and profile drawer', () => {
  const state = store.getState();
  render('customers page', customersView.pageHtml());
  const view = customersView.compute(state);
  const html = render('customers results', customersView.resultsHtml(view));
  equal((html.match(/data-open-customer/g) || []).length, 10);

  const withOrders = view.rows.find((r) => r.orders >= 3);
  const body = render('customer drawer', customersView.customerBodyHtml(withOrders, state));
  equal((body.match(/class="mini-order"/g) || []).length, withOrders.orders);
  const without = view.rows.find((r) => r.orders === 0);
  const emptyBody = render('customer drawer (no orders)', customersView.customerBodyHtml(without, state));
  assert(emptyBody.includes('لا توجد طلبات بعد'));
});

test('render: settings', () => {
  const html = render('settings', settingsView.settingsHtml(store.getState()));
  equal((html.match(/type="radio" name="theme"/g) || []).length, 3);
  equal((html.match(/type="radio" name="currency"/g) || []).length, 3);
  assert(html.includes('data-action="reset-demo"'));
  assert(html.includes('1,234.50 ر.س'), 'currency preview');
});

test('render: shared parts', () => {
  render('pagination', pagination(paginate(new Array(240).fill(0), 3, 10)));
  render('empty state', emptyState({ title: 'لا شيء', text: 'نص', action: '<button type="button" class="btn">زر</button>' }));
  for (const value of [12.34, -5, 0, null]) render(`delta ${value}`, deltaChip(value));
  render('delta points', deltaChip(-1.2, { unit: 'points', goodWhen: 'down' }));
  assert(deltaChip(-1.2, { goodWhen: 'down' }).includes('delta--good'), 'a drop in returns is good news');
  assert(deltaChip(-1.2).includes('delta--bad'));
  for (const name of ICON_NAMES) checkHtml(icon(name), `icon ${name}`);
});

test('charts: scales, paths and SVG output', () => {
  equal(niceScale(3911).ticks.join(','), '0,1000,2000,3000,4000');
  equal(niceScale(13989).max, 15000);
  equal(niceScale(0).max, 100);
  equal(niceScale(7).ticks.join(','), '0,2,4,6,8');
  for (const max of [1, 9, 42, 999, 1000, 1001, 5400, 87000, 250000]) {
    const scale = niceScale(max);
    assert(scale.max >= max && scale.ticks.length >= 3 && scale.ticks.length <= 7, `scale for ${max}: ${scale.ticks}`);
  }

  equal(smoothPath([]), '');
  equal(smoothPath([{ x: 0, y: 5 }]), 'M0,5');
  const points = [0, 30, 10, 10, 80, 0].map((y, i) => ({ x: i * 20, y }));
  const d = smoothPath(points);
  assert(/^M0,0( C[-\d.,]+ [-\d.,]+ [-\d.,]+)+$/.test(d), d);
  // Monotone interpolation must not overshoot the data range.
  const ys = [...d.matchAll(/[-\d.]+,([-\d.]+)/g)].map((m) => Number(m[1]));
  assert(Math.min(...ys) >= 0 && Math.max(...ys) <= 80, 'no overshoot');

  const series = revenueSeries(store.getState().orders, 30, NOW);
  const chart = lineChartSvg({
    width: 720,
    current: series.points.map((p) => p.revenue),
    previous: series.points.map((p) => p.prevRevenue),
    labels: series.points.map((p) => fmtDate(p.start)),
  });
  checkHtml(chart.svg, 'line chart');
  equal(chart.geometry.xs.length, 30);
  assert(chart.geometry.xs.every((x, i) => i === 0 || x > chart.geometry.xs[i - 1]), 'x grows with time (LTR)');
  assert(chart.geometry.ys.every((y) => y >= 14 && y <= 250), 'points stay inside the plot');
  assert(!/NaN|Infinity/.test(chart.svg));
  checkHtml(lineChartSvg({ width: 320, height: 220, current: [0, 0, 0, 0, 0, 0, 0], labels: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }).svg, 'flat chart');

  checkHtml(sparklineSvg([1, 5, 2, 8]), 'sparkline');
  assert(!/NaN/.test(sparklineSvg([0, 0, 0])), 'flat sparkline');
  equal(sparklineSvg([]), '');

  const segments = STATUSES.map((s, i) => ({ id: s.id, label: s.label, value: i * 3, color: `var(--st-${s.id})` }));
  const donut = donutSvg(segments);
  checkHtml(donut, 'donut');
  equal((donut.match(/class="donut__seg"/g) || []).length, 5, 'zero-value segments are not drawn');
  assert(donutSvg([{ id: 'a', label: 'a', value: 5, color: 'red' }]).includes('donut__ring'), 'single segment is a full ring');
  assert(donutSvg(segments.map((s) => ({ ...s, value: 0 }))).includes('donut__empty'), 'empty state ring');
  assert(!/NaN/.test(donut));
});

/* ------------------------------------------------------------------ */
/* 3. Styles & static assets                                           */
/* ------------------------------------------------------------------ */

/** Like fs.existsSync, but case-sensitive even on Windows/macOS (GitHub Pages is). */
function existsExactCase(file) {
  let current = path.resolve(file);
  while (current.length > ROOT.length) {
    const parent = path.dirname(current);
    if (!fs.existsSync(parent) || !fs.readdirSync(parent).includes(path.basename(current))) return false;
    current = parent;
  }
  return true;
}

function walk(dir, filter, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '_tests') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, filter, out);
    else if (filter.test(entry.name)) out.push(full);
  }
  return out;
}

const read = (file) => fs.readFileSync(file, 'utf8');
const cssFiles = walk(path.join(ROOT, 'css'), /\.css$/);
const jsFiles = walk(path.join(ROOT, 'js'), /\.js$/);
const css = cssFiles.map(read).join('\n');
const indexHtml = read(path.join(ROOT, 'index.html'));

test('css: braces are balanced and every custom property is defined', () => {
  for (const file of cssFiles) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    equal((source.match(/{/g) || []).length, (source.match(/}/g) || []).length, `braces in ${path.basename(file)}`);
  }
  const defined = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const inlineDefined = new Set(['--seg']); // set through style="" by the donut
  const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((name) => !defined.has(name) && !inlineDefined.has(name));
  equal(missing.join(', '), '', 'undefined custom properties');

  // Both themes must define the same colour tokens.
  const block = (selector) => {
    const start = css.indexOf(`${selector} {`);
    return new Set([...css.slice(start, css.indexOf('\n}', start)).matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  };
  const light = block(':root');
  const dark = block('[data-theme="dark"]');
  const colourTokens = [...light].filter((name) => !/^--(font|fs-|radius|sidebar|topbar|gutter|on-accent)/.test(name));
  const notThemed = colourTokens.filter((name) => !dark.has(name));
  equal(notThemed.join(', '), '', 'tokens missing from the dark theme');
});

test('css: declarations are well-formed', () => {
  for (const file of cssFiles) {
    const lines = read(file).replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')).split('\n');
    let depth = 0;
    lines.forEach((raw, index) => {
      const line = raw.trim();
      const where = `${path.basename(file)}:${index + 1}`;
      if (line && depth > 0 && !/[{},;]$/.test(line) && !line.startsWith('@')) {
        // A selector list may continue on the next line; a declaration may not.
        if (/^[a-z-]+\s*:\s*\S/.test(line) && !/^[\w.#[\]:="'() >~+*-]+,?$/.test(line)) throw new Error(`${where}: declaration is not terminated: ${line}`);
      }
      if (/^[a-z-]+\s*:/.test(line) && /;\s*;/.test(line)) throw new Error(`${where}: stray semicolon: ${line}`);
      const declaration = /^(--[\w-]+|[a-z-]+)\s*:\s*(.*?);?$/.exec(line);
      if (declaration && depth > 0 && !line.endsWith('{') && declaration[2] === '') throw new Error(`${where}: empty value: ${line}`);
      depth += (line.match(/{/g) || []).length - (line.match(/}/g) || []).length;
      if (depth < 0) throw new Error(`${where}: unexpected "}"`);
    });
    equal(depth, 0, `unbalanced braces in ${path.basename(file)}`);
  }
});

test('css: every class used by the templates has a style rule', () => {
  const classesInCss = new Set([...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
  const used = new Set();
  const addTokens = (value) => value.split(/\s+/).filter((token) => token && !/[${}'"`?:()=&|<>,]/.test(token)).forEach((token) => used.add(token));

  // a) classes present in real rendered output (covers dynamic ones like tone-blue)
  for (const html of [...Object.values(rendered), indexHtml]) {
    for (const match of html.matchAll(/\sclass="([^"]*)"/g)) addTokens(match[1]);
  }
  // b) static class names in the JS sources (covers DOM-only code: overlays, toasts)
  for (const file of jsFiles) {
    const source = read(file);
    // Tokens built from a template expression ("avatar--${size}") are dynamic: skipped
    // here, they are covered by the rendered output above.
    for (const match of source.matchAll(/class(?:Name)?\s*=\s*["'`]([^"'`]*)["'`]/g)) addTokens(match[1].replace(/\S*\$\{[^}]*\}?\S*/g, ' '));
    for (const match of source.matchAll(/classList\.(?:add|remove|toggle)\('([^']+)'/g)) addTokens(match[1]);
    for (const match of source.matchAll(/cls\(([^)]*)\)/g)) {
      // Only class arguments, not the strings they are compared with (level === 'low').
      for (const token of match[1].matchAll(/'([^']+)'/g)) {
        const before = match[1].slice(Math.max(0, token.index - 5), token.index);
        if (!/[=!]==\s*$/.test(before)) addTokens(token[1]);
      }
    }
  }
  for (const dynamic of ['toast--success', 'toast--error', 'toast--info', 'overlay--drawer', 'overlay--modal', 'dialog--drawer', 'dialog--modal', 'dialog--sm']) {
    used.add(dynamic);
  }

  // Hooks that are intentionally unstyled (behaviour only) or styled through a parent.
  const allowed = new Set(['app', 'boot__main', 'view', 'icon', 'toast', 'overlay', 'overlay--drawer', 'overlay--modal', 'dialog--md', 'page-head__text', 'legend__key--current', 'settings__intro', 'kpi__head', 'search__group', 'search__icon', 'rank__item', 'timeline__body', 'pop__panel--notif', 'choice--theme', 'theme-thumb--light', 'toolbar__grow', 'chart__plot', 'money__n', 'donut__name', 'brand-text', 'nav__text']);
  const missing = [...used].filter((name) => !classesInCss.has(name) && !allowed.has(name)).sort();
  equal(missing.join(', '), '', 'classes without CSS');
  assert(used.size > 250, `expected a realistic number of classes, got ${used.size}`);
});

test('assets: no absolute paths, modules resolve, required hooks exist', () => {
  for (const match of indexHtml.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const url = match[1];
    assert(!url.startsWith('/'), `absolute path in index.html: ${url}`);
    if (/^(https?:|data:|#)/.test(url)) continue;
    assert(existsExactCase(path.join(ROOT, url)), `index.html points to a missing file (check letter case): ${url}`);
  }
  assert(!/url\(\s*['"]?\//.test(css), 'absolute url() in CSS');
  assert(/<html lang="ar" dir="rtl"/.test(indexHtml), 'document is Arabic RTL');
  assert(indexHtml.includes(store.SETTINGS_KEY), 'theme bootstrap uses the store settings key');
  for (const id of ['app', 'overlay-root', 'toast-root']) assert(indexHtml.includes(`id="${id}"`), `#${id} exists`);

  for (const file of jsFiles) {
    const source = read(file);
    for (const match of source.matchAll(/(?:from|import)\s+'([^']+)'/g)) {
      const specifier = match[1];
      assert(specifier.startsWith('./') || specifier.startsWith('../'), `${path.basename(file)}: non-relative import ${specifier}`);
      assert(existsExactCase(path.resolve(path.dirname(file), specifier)), `${path.basename(file)}: missing module (check letter case) ${specifier}`);
    }
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert(!/\bMath\.random\(/.test(code), `${path.basename(file)}: Math.random() would break determinism`);
  }
  const external = [...indexHtml.matchAll(/(?:href|src)="(https?:[^"]+)"/g)].map((m) => new URL(m[1]).hostname);
  assert(external.every((host) => host === 'fonts.googleapis.com' || host === 'fonts.gstatic.com'), `only Google Fonts is external: ${external}`);
});

test('icons: every icon referenced in the code exists', () => {
  const known = new Set(ICON_NAMES);
  const missing = new Set();
  for (const file of jsFiles) {
    const source = read(file);
    for (const match of source.matchAll(/\bicon\('([a-z-]+)'/g)) if (!known.has(match[1])) missing.add(match[1]);
    for (const match of source.matchAll(/(?:icon|glyph):\s*'([a-z-]+)'/g)) if (!known.has(match[1])) missing.add(match[1]);
  }
  for (const category of CATEGORIES) if (!known.has(category.icon)) missing.add(category.icon);
  equal([...missing].join(', '), '', 'unknown icons');
});

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

for (const { name, error } of failures) {
  console.error(`✗ ${name}\n    ${error.message}\n`);
}
console.log(`${passed} passed, ${failures.length} failed (${passed + failures.length} tests)`);
process.exit(failures.length ? 1 : 0);
