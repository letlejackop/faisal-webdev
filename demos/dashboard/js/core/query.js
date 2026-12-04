/**
 * Data queries (pure — no DOM, no storage, no hidden state).
 *
 * Everything the views display is derived here from plain arrays, which keeps
 * the rendering code dumb and lets `_tests/run.mjs` verify the numbers.
 */

import { CATEGORY_BY_ID, STATUSES } from './constants.js';
import { addDays, normalizeArabic, parseInputDate, parseNumber, round2, startOfDay } from './format.js';

/* ------------------------------------------------------------------ */
/* Generic helpers                                                     */
/* ------------------------------------------------------------------ */

const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });

function compare(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * Stable sort by an accessor. Strings use Arabic collation, numbers compare
 * numerically, and null/undefined sort first (last when descending).
 */
export function sortRows(rows, getValue, dir = 'asc') {
  const sign = dir === 'desc' ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index, value: getValue(row) }))
    .sort((a, b) => compare(a.value, b.value) * sign || a.index - b.index)
    .map((entry) => entry.row);
}

/** Slice a list into a page and describe it for the pagination control. */
export function paginate(rows, page = 1, size = 10) {
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const offset = (current - 1) * size;
  return {
    items: rows.slice(offset, offset + size),
    page: current,
    pages,
    size,
    total,
    from: total ? offset + 1 : 0,
    to: Math.min(total, offset + size),
  };
}

/** Page buttons with gaps: [1, '…', 4, 5, 6, '…', 24]. */
export function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const list = [1];
  const start = Math.max(2, Math.min(page - 1, pages - 4));
  const end = Math.min(pages - 1, Math.max(page + 1, 5));
  if (start > 2) list.push('…');
  for (let p = start; p <= end; p++) list.push(p);
  if (end < pages - 1) list.push('…');
  list.push(pages);
  return list;
}

export function indexBy(list, key = 'id') {
  return new Map(list.map((item) => [item[key], item]));
}

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

/** Cancelled and returned orders bring in no money. */
export const isRevenue = (order) => order.status !== 'cancelled' && order.status !== 'returned';

/**
 * @param {object[]} orders
 * @param {{q?: string, status?: string, payment?: string, from?: string, to?: string}} filters
 *        `from`/`to` are inclusive "YYYY-MM-DD" days in local time.
 * @param {Map<string, object>} customersById used to search by customer name
 */
export function filterOrders(orders, filters = {}, customersById = new Map()) {
  const q = normalizeArabic(filters.q).replace(/^#/, '');
  const from = parseInputDate(filters.from);
  const toDay = parseInputDate(filters.to);
  const to = toDay ? addDays(toDay, 1) : null; // exclusive upper bound

  return orders.filter((order) => {
    if (filters.status && filters.status !== 'all' && order.status !== filters.status) return false;
    if (filters.payment && filters.payment !== 'all' && order.payment !== filters.payment) return false;
    if (from || to) {
      const created = new Date(order.createdAt);
      if (from && created < from) return false;
      if (to && created >= to) return false;
    }
    if (q) {
      const customer = customersById.get(order.customerId);
      const haystack = normalizeArabic(`${order.number} ${customer ? customer.name : ''} ${order.city}`);
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/** Sort accessors for the orders table. */
export function orderSortValue(key, customersById) {
  switch (key) {
    case 'number': return (o) => o.number;
    case 'customer': return (o) => customersById.get(o.customerId)?.name ?? '';
    case 'status': return (o) => STATUSES.findIndex((s) => s.id === o.status);
    case 'items': return (o) => o.items.reduce((sum, item) => sum + item.qty, 0);
    case 'total': return (o) => o.total;
    case 'date':
    default: return (o) => new Date(o.createdAt).getTime();
  }
}

export function countByStatus(orders) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s.id, 0]));
  for (const order of orders) counts[order.status] = (counts[order.status] || 0) + 1;
  return STATUSES.map((status) => ({ ...status, count: counts[status.id] }));
}

/* ------------------------------------------------------------------ */
/* Periods & KPIs                                                      */
/* ------------------------------------------------------------------ */

/**
 * The last `days` calendar days including today, and the equal-length period
 * right before it. Ends are exclusive.
 */
export function periodRange(days, now = new Date()) {
  const end = addDays(startOfDay(now), 1);
  const start = addDays(end, -days);
  return { start, end, prevStart: addDays(start, -days), prevEnd: start };
}

function inRange(iso, start, end) {
  const t = new Date(iso);
  return t >= start && t < end;
}

/** When was this order returned? (null if it was not) */
function returnedAt(order) {
  if (order.status !== 'returned') return null;
  for (let i = order.timeline.length - 1; i >= 0; i--) {
    if (order.timeline[i].status === 'returned') return order.timeline[i].at;
  }
  return order.createdAt;
}

/**
 * Headline numbers for [start, end):
 *  - revenue / orders / AOV are based on orders *placed* in the period;
 *  - return rate = orders *returned* in the period ÷ orders placed in it,
 *    the definition most store back-offices use.
 */
export function summarize(orders, start, end) {
  let revenue = 0;
  let placed = 0;
  let paid = 0;
  let returns = 0;
  for (const order of orders) {
    if (inRange(order.createdAt, start, end)) {
      placed++;
      if (isRevenue(order)) {
        revenue += order.total;
        paid++;
      }
    }
    const back = returnedAt(order);
    if (back && inRange(back, start, end)) returns++;
  }
  return {
    revenue: round2(revenue),
    orders: placed,
    paidOrders: paid,
    aov: paid ? round2(revenue / paid) : 0,
    returns,
    returnRate: placed ? (returns / placed) * 100 : 0,
  };
}

/** Relative change in percent, or null when there is nothing to compare with. */
export function pctChange(current, previous) {
  return previous ? ((current - previous) / previous) * 100 : null;
}

export function kpis(orders, days, now = new Date()) {
  const range = periodRange(days, now);
  const current = summarize(orders, range.start, range.end);
  const previous = summarize(orders, range.prevStart, range.prevEnd);
  const comparable = previous.orders > 0;
  return {
    range,
    current,
    previous,
    comparable,
    delta: {
      revenue: comparable ? pctChange(current.revenue, previous.revenue) : null,
      orders: comparable ? pctChange(current.orders, previous.orders) : null,
      aov: comparable ? pctChange(current.aov, previous.aov) : null,
      // Rates are compared in percentage points, not percent of percent.
      returnRate: comparable ? current.returnRate - previous.returnRate : null,
    },
  };
}

/**
 * Revenue over time for the chart: one point per day, or per week when the
 * period is long (a 90-point daily line of a small store is mostly noise).
 * Each point also carries the matching bucket of the previous period.
 */
export function revenueSeries(orders, days, now = new Date()) {
  const { start, end } = periodRange(days, now);
  const step = days > 31 ? 7 : 1;
  const count = Math.ceil(days / step);

  const points = [];
  for (let i = count - 1; i >= 0; i--) {
    const bucketEnd = addDays(end, -i * step);
    let bucketStart = addDays(bucketEnd, -step);
    if (bucketStart < start) bucketStart = start; // the oldest week may be short
    points.push({
      start: bucketStart,
      end: bucketEnd,
      prevStart: addDays(bucketStart, -days),
      prevEnd: addDays(bucketEnd, -days),
      revenue: 0,
      orders: 0, // paid orders (revenue), used for the average order value
      placed: 0, // every order placed, the same measure as the «الطلبات» KPI card
      returns: 0,
      prevRevenue: 0,
    });
  }

  for (const order of orders) {
    const created = new Date(order.createdAt);
    const back = returnedAt(order);
    const backDate = back ? new Date(back) : null;
    for (const point of points) {
      if (backDate && backDate >= point.start && backDate < point.end) point.returns++;
      if (created >= point.start && created < point.end) point.placed++;
      if (!isRevenue(order)) continue;
      if (created >= point.start && created < point.end) {
        point.revenue += order.total;
        point.orders++;
      } else if (created >= point.prevStart && created < point.prevEnd) {
        point.prevRevenue += order.total;
      }
    }
  }
  for (const point of points) {
    point.revenue = round2(point.revenue);
    point.prevRevenue = round2(point.prevRevenue);
  }
  return { granularity: step === 1 ? 'day' : 'week', points };
}

/** Best sellers by revenue (before VAT) among orders that count as sales. */
export function topProducts(orders, limit = 5, productsById = new Map()) {
  const byProduct = new Map();
  for (const order of orders) {
    if (!isRevenue(order)) continue;
    for (const item of order.items) {
      const entry = byProduct.get(item.productId) || {
        productId: item.productId,
        name: productsById.get(item.productId)?.name ?? item.name,
        units: 0,
        revenue: 0,
      };
      entry.units += item.qty;
      entry.revenue += item.price * item.qty;
      byProduct.set(item.productId, entry);
    }
  }
  return [...byProduct.values()]
    .map((entry) => ({ ...entry, revenue: round2(entry.revenue) }))
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
    .slice(0, limit);
}

/** Units sold per product id (all sales orders). */
export function unitsSold(orders) {
  const units = new Map();
  for (const order of orders) {
    if (!isRevenue(order)) continue;
    for (const item of order.items) units.set(item.productId, (units.get(item.productId) || 0) + item.qty);
  }
  return units;
}

/** Revenue per city, largest first, with the long tail folded into "مدن أخرى". */
export function salesByCity(orders, limit = 6) {
  const byCity = new Map();
  let total = 0;
  for (const order of orders) {
    if (!isRevenue(order)) continue;
    const entry = byCity.get(order.city) || { city: order.city, revenue: 0, orders: 0 };
    entry.revenue += order.total;
    entry.orders++;
    byCity.set(order.city, entry);
    total += order.total;
  }
  const sorted = [...byCity.values()].sort((a, b) => b.revenue - a.revenue);
  const head = sorted.slice(0, limit);
  const tail = sorted.slice(limit);
  if (tail.length) {
    head.push({
      city: 'مدن أخرى',
      other: true,
      revenue: tail.reduce((sum, c) => sum + c.revenue, 0),
      orders: tail.reduce((sum, c) => sum + c.orders, 0),
    });
  }
  return head.map((entry) => ({
    ...entry,
    revenue: round2(entry.revenue),
    share: total ? (entry.revenue / total) * 100 : 0,
  }));
}

/* ------------------------------------------------------------------ */
/* Customers                                                           */
/* ------------------------------------------------------------------ */

/** Per-customer totals: Map<customerId, {orders, spend, lastOrderAt, lastOrderId}>. */
export function customerStats(orders) {
  const stats = new Map();
  for (const order of orders) {
    const entry = stats.get(order.customerId) || { orders: 0, spend: 0, lastOrderAt: null, lastOrderId: null };
    entry.orders++;
    if (isRevenue(order)) entry.spend = round2(entry.spend + order.total);
    if (!entry.lastOrderAt || order.createdAt > entry.lastOrderAt) {
      entry.lastOrderAt = order.createdAt;
      entry.lastOrderId = order.id;
    }
    stats.set(order.customerId, entry);
  }
  return stats;
}

export const SEGMENTS = {
  vip: { id: 'vip', label: 'عميل مميز', tone: 'violet' },
  returning: { id: 'returning', label: 'عميل متكرر', tone: 'blue' },
  new: { id: 'new', label: 'عميل جديد', tone: 'green' },
  none: { id: 'none', label: 'بلا طلبات', tone: 'gray' },
};

export function customerSegment(stats) {
  if (!stats || stats.orders === 0) return SEGMENTS.none;
  if (stats.spend >= 3000 || stats.orders >= 5) return SEGMENTS.vip;
  if (stats.orders >= 2) return SEGMENTS.returning;
  return SEGMENTS.new;
}

/** Join customers with their stats into table rows. */
export function customerRows(customers, orders) {
  const stats = customerStats(orders);
  return customers.map((customer) => {
    const s = stats.get(customer.id) || { orders: 0, spend: 0, lastOrderAt: null, lastOrderId: null };
    return { ...customer, ...s, segment: customerSegment(s) };
  });
}

export function filterCustomers(rows, filters = {}) {
  const q = normalizeArabic(filters.q);
  return rows.filter((row) => {
    if (filters.city && filters.city !== 'all' && row.city !== filters.city) return false;
    if (filters.segment && filters.segment !== 'all' && row.segment.id !== filters.segment) return false;
    if (q && !normalizeArabic(`${row.name} ${row.city} ${row.email}`).includes(q)) return false;
    return true;
  });
}

export function customerSortValue(key) {
  switch (key) {
    case 'name': return (c) => c.name;
    case 'city': return (c) => c.city;
    case 'orders': return (c) => c.orders;
    case 'last': return (c) => (c.lastOrderAt ? new Date(c.lastOrderAt).getTime() : null);
    case 'spend':
    default: return (c) => c.spend;
  }
}

/* ------------------------------------------------------------------ */
/* Products                                                            */
/* ------------------------------------------------------------------ */

/** 'out' (نافد) · 'low' (مخزون منخفض) · 'ok' */
export function stockLevel(product, threshold = 10) {
  if (product.stock <= 0) return 'out';
  if (product.stock <= threshold) return 'low';
  return 'ok';
}

export function filterProducts(products, filters = {}, threshold = 10) {
  const q = normalizeArabic(filters.q);
  return products.filter((product) => {
    if (filters.category && filters.category !== 'all' && product.category !== filters.category) return false;
    if (filters.stock && filters.stock !== 'all' && stockLevel(product, threshold) !== filters.stock) return false;
    if (q) {
      const category = CATEGORY_BY_ID[product.category]?.label ?? '';
      if (!normalizeArabic(`${product.name} ${product.sku} ${category}`).includes(q)) return false;
    }
    return true;
  });
}

export function stockSummary(products, threshold = 10) {
  const summary = { total: products.length, low: 0, out: 0, ok: 0 };
  for (const product of products) summary[stockLevel(product, threshold)]++;
  return summary;
}

/** Parse a stock value typed inline. Returns an integer ≥ 0, or null if invalid. */
export function parseStock(value) {
  const n = parseNumber(value);
  return Number.isInteger(n) && n >= 0 && n <= 99999 ? n : null;
}

/**
 * Validate the add/edit product form.
 * @returns {{ok: boolean, errors: Record<string,string>, value: object}}
 */
export function validateProduct(input, products = [], editingId = null) {
  const errors = {};

  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 3) errors.name = 'اكتب اسمًا للمنتج لا يقل عن 3 أحرف.';
  else if (name.length > 80) errors.name = 'اسم المنتج طويل جدًا (الحد الأقصى 80 حرفًا).';

  const category = String(input.category ?? '');
  if (!Object.hasOwn(CATEGORY_BY_ID, category)) errors.category = 'اختر فئة المنتج.';

  // Validate the value that will be saved (rounded to the halala), not the raw input.
  const price = round2(parseNumber(input.price));
  if (!Number.isFinite(price) || price <= 0) errors.price = 'أدخل سعرًا صحيحًا أكبر من صفر.';
  else if (price > 100000) errors.price = 'السعر يتجاوز الحد المسموح (100,000).';

  const stock = parseStock(input.stock);
  if (stock === null) errors.stock = 'أدخل كمية صحيحة (عدد صحيح لا يقل عن صفر).';

  const sku = String(input.sku ?? '').trim().toUpperCase();
  if (!sku) errors.sku = 'رمز المنتج (SKU) مطلوب.';
  else if (!/^[A-Z0-9-]{3,20}$/.test(sku)) errors.sku = 'استخدم من 3 إلى 20 حرفًا إنجليزيًا أو رقمًا أو شرطة.';
  else if (products.some((p) => p.id !== editingId && p.sku.toUpperCase() === sku)) {
    errors.sku = 'هذا الرمز مستخدم لمنتج آخر.';
  }

  const description = String(input.description ?? '').trim();
  if (description.length > 300) errors.description = 'الوصف طويل جدًا (الحد الأقصى 300 حرف).';

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: {
      name,
      category,
      price: Number.isFinite(price) ? price : 0,
      stock: stock ?? 0,
      sku,
      description,
      active: Boolean(input.active),
    },
  };
}

/** Next free SKU for a category, e.g. "ELC-1008". */
export function suggestSku(categoryId, products) {
  const prefix = CATEGORY_BY_ID[categoryId]?.prefix ?? 'PRD';
  let max = 1000;
  for (const product of products) {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(product.sku);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${max + 1}`;
}

/* ------------------------------------------------------------------ */
/* Global search                                                       */
/* ------------------------------------------------------------------ */

/** Top matches across orders, products and customers for the top-bar search. */
export function globalSearch(state, query, limit = 4) {
  const q = normalizeArabic(query).replace(/^#/, '');
  const empty = { orders: [], products: [], customers: [], total: 0 };
  if (!q) return empty;

  const customersById = indexBy(state.customers);
  const orders = filterOrders(state.orders, { q }, customersById);
  const products = filterProducts(state.products, { q });
  const customers = state.customers.filter((c) => normalizeArabic(`${c.name} ${c.city} ${c.email}`).includes(q));

  return {
    orders: sortRows(orders, (o) => o.createdAt, 'desc').slice(0, limit),
    products: products.slice(0, limit),
    customers: customers.slice(0, limit),
    total: orders.length + products.length + customers.length,
  };
}
