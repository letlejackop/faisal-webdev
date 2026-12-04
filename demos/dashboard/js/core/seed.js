/**
 * Mock dataset generator (pure — no DOM, no storage).
 *
 * Builds a believable 90-day history for a small Saudi online store from a
 * fixed seed, so every visitor sees the same shop. Only the dates are relative
 * ("today" is the day the data is generated), which keeps the demo fresh.
 *
 * Realism the generator cares about:
 *  - more orders at weekends and in the evening, with a mild growth trend;
 *  - order status depends on the order's age (new orders are "جديد", old
 *    ones are mostly "مكتمل"), and every status has a matching timeline;
 *  - a few customers buy often, many buy once, some never ordered yet;
 *  - totals follow real checkout maths: discount, shipping, then 15% VAT.
 */

import { createRng } from './prng.js';
import { addDays, startOfDay } from './format.js';
import {
  CATALOG, CATEGORIES, CITIES, CUSTOMER_COUNT, DATASET_DAYS, DISTRICTS, FEMALE_NAMES,
  FIRST_ORDER_NUMBER, FREE_SHIPPING_FROM, INITIALS, MALE_NAMES, ORDER_COUNT, PAYMENTS, SEED,
  SHIPPING_FEE, VAT_RATE,
} from './constants.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Relative likelihood of an order per hour of the day (00 → 23). */
const HOUR_WEIGHTS = [
  2, 1, 0.5, 0.3, 0.3, 0.4, 0.8, 1.2, 1.8, 2.4, 2.8, 3,
  3, 3.2, 3, 3, 3.4, 3.8, 4.2, 4.8, 5.4, 5.8, 5, 3.4,
];

/** Steps an order went through to reach each status. */
const FLOW = {
  new: ['new'],
  processing: ['new', 'processing'],
  shipped: ['new', 'processing', 'shipped'],
  completed: ['new', 'processing', 'shipped', 'completed'],
  returned: ['new', 'processing', 'shipped', 'completed', 'returned'],
};

/** Hours between two consecutive steps: [min, max]. */
const STEP_GAP = {
  processing: [1, 10],
  shipped: [6, 30],
  completed: [24, 96],
  returned: [24, 120],
  cancelled: [1, 20],
};

/**
 * Compute order totals from its lines. Exported because the same maths is
 * documented in the order drawer and verified by the test-suite.
 */
export function computeTotals(items, discountRate = 0) {
  // Money maths in whole halalas (integers), rates in basis points, halves rounded up:
  // exact, unlike rounding binary floating-point products.
  const halalas = (n) => Math.round(Number(n) * 100);
  const percentOf = (amount, rate) => Math.floor((amount * Math.round(rate * 10_000) + 5_000) / 10_000);
  const subtotal = items.reduce((sum, item) => sum + halalas(item.price) * item.qty, 0);
  const discount = percentOf(subtotal, discountRate);
  const shipping = subtotal - discount >= halalas(FREE_SHIPPING_FROM) ? 0 : halalas(SHIPPING_FEE);
  const vat = percentOf(subtotal - discount + shipping, VAT_RATE);
  const total = subtotal - discount + shipping + vat;
  return { subtotal: subtotal / 100, discount: discount / 100, shipping: shipping / 100, vat: vat / 100, total: total / 100 };
}

function buildProducts(rng, today) {
  const products = [];
  const popularity = [];
  for (const category of CATEGORIES) {
    CATALOG[category.id].forEach(([name, price, weight], index) => {
      const roll = rng.next();
      let stock;
      if (roll < 0.14) stock = rng.int(1, 9); // مخزون منخفض
      else if (roll < 0.22) stock = rng.int(10, 14);
      else stock = rng.int(15, 160);

      products.push({
        id: `p${String(products.length + 1).padStart(2, '0')}`,
        sku: `${category.prefix}-${1001 + index}`,
        name,
        category: category.id,
        price,
        stock,
        active: true,
        description: '',
        createdAt: addDays(today, -rng.int(100, 420)).toISOString(),
      });
      popularity.push(weight);
    });
  }
  // Guarantee the states the UI wants to demonstrate: two sold-out products
  // ("نافد") and two unpublished ones ("مخفي").
  products[11].stock = 0;
  products[28].stock = 0;
  products[18].active = false;
  products[31].active = false;
  return { products, popularity };
}

function buildCustomers(rng, today) {
  const customers = [];
  const usedNames = new Set();
  const cityWeights = CITIES.map(([, weight]) => weight);

  while (customers.length < CUSTOMER_COUNT) {
    const female = rng.chance(0.52);
    const name = `${rng.pick(female ? FEMALE_NAMES : MALE_NAMES)} ${rng.pick(INITIALS)}.`;
    if (usedNames.has(name)) continue;
    usedNames.add(name);

    const index = customers.length + 1;
    customers.push({
      id: `c${String(index).padStart(3, '0')}`,
      name,
      city: CITIES[rng.weightedIndex(cityWeights)][0],
      district: rng.pick(DISTRICTS),
      // Masked on purpose: the demo never shows a full (even fake) phone number.
      phone: `05${rng.int(0, 9)} ••• ••${rng.int(10, 99)}`,
      email: `customer${1000 + index}@example.com`,
      joinedAt: new Date(addDays(today, -rng.int(3, 400)).getTime() + rng.int(8, 22) * HOUR).toISOString(),
    });
  }
  return customers;
}

/** Spread the orders over the period: growth trend × weekend lift × noise. */
function buildOrderDates(rng, now, today) {
  const elapsedToday = Math.max(0, now.getTime() - today.getTime() - 60_000);
  const dayWeights = [];
  for (let offset = 0; offset < DATASET_DAYS; offset++) {
    const weekday = addDays(today, -offset).getDay(); // 5 = Friday, 6 = Saturday
    const trend = 1 + 1.2 * (1 - offset / (DATASET_DAYS - 1));
    const weekend = weekday === 5 ? 1.3 : weekday === 6 ? 1.2 : weekday === 4 ? 1.1 : 1;
    const noise = 0.75 + rng.next() * 0.5;
    // "Today" is only partly over, so it gets a proportional share.
    const partial = offset === 0 ? Math.max(0.12, elapsedToday / DAY) : 1;
    dayWeights.push(trend * weekend * noise * partial);
  }

  // Stratified sampling: order i lands in the i-th slice of the cumulative
  // distribution. Daily volumes then follow the weights closely instead of
  // clumping at random, which keeps the revenue chart believable.
  const totalWeight = dayWeights.reduce((sum, w) => sum + w, 0);
  const dates = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    let target = ((i + rng.next()) / ORDER_COUNT) * totalWeight;
    let offset = 0;
    while (offset < DATASET_DAYS - 1 && target >= dayWeights[offset]) {
      target -= dayWeights[offset];
      offset++;
    }
    const dayStart = addDays(today, -offset).getTime();
    const msIntoDay =
      offset === 0
        ? rng.next() * elapsedToday
        : (rng.weightedIndex(HOUR_WEIGHTS) + rng.next()) * HOUR;
    dates.push(new Date(dayStart + msIntoDay));
  }
  return dates.sort((a, b) => a - b);
}

function pickStatus(rng, ageHours) {
  let table;
  if (ageHours < 12) table = [['new', 100]];
  else if (ageHours < 48) table = [['new', 55], ['processing', 35], ['shipped', 5], ['cancelled', 5]];
  else if (ageHours < 120) table = [['new', 10], ['processing', 40], ['shipped', 40], ['completed', 5], ['cancelled', 5]];
  else if (ageHours < 240) table = [['processing', 10], ['shipped', 45], ['completed', 37], ['cancelled', 5], ['returned', 3]];
  else if (ageHours < 384) table = [['shipped', 15], ['completed', 72], ['cancelled', 6], ['returned', 7]];
  else table = [['completed', 88], ['cancelled', 6], ['returned', 6]];
  return table[rng.weightedIndex(table.map(([, weight]) => weight))][0];
}

function buildTimeline(rng, status, createdAt, now) {
  let steps = FLOW[status];
  if (status === 'cancelled') {
    steps = rng.chance(0.3) ? ['new', 'processing', 'cancelled'] : ['new', 'cancelled'];
  }
  let t = createdAt.getTime();
  return steps.map((step, index) => {
    if (index > 0) {
      const [min, max] = STEP_GAP[step];
      let next = t + (min + rng.next() * (max - min)) * HOUR;
      // Never write history in the future.
      if (next > now.getTime()) next = t + (now.getTime() - t) * (0.3 + rng.next() * 0.5);
      t = next;
    }
    return { status: step, at: new Date(t).toISOString() };
  });
}

function buildOrders(rng, { products, popularity, customers, now, today }) {
  const dates = buildOrderDates(rng, now, today);
  // Zipf-like loyalty: a few customers order often, most only once or twice.
  // Ranks are shuffled so loyalty is not tied to the customer id.
  const ranks = customers.map((_, index) => index);
  for (let i = ranks.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
  }
  const loyalty = ranks.map((rank) => 1 / Math.pow(rank + 1, 0.4));
  const paymentWeights = PAYMENTS.map((p) => p.weight);

  return dates.map((createdAt, index) => {
    const customer = customers[rng.weightedIndex(loyalty)];

    const lineCount = [1, 2, 3, 4][rng.weightedIndex([45, 30, 17, 8])];
    const chosen = new Set();
    while (chosen.size < lineCount) chosen.add(rng.weightedIndex(popularity));
    const items = [...chosen].map((productIndex) => {
      const product = products[productIndex];
      return {
        productId: product.id,
        name: product.name, // snapshot: later renames must not rewrite history
        price: product.price,
        qty: [1, 2, 3][rng.weightedIndex([72, 20, 8])],
      };
    });

    const discountRate = rng.chance(0.18) ? rng.pick([0.05, 0.1, 0.15]) : 0;
    const ageHours = (now.getTime() - createdAt.getTime()) / HOUR;
    const status = pickStatus(rng, ageHours);
    const number = FIRST_ORDER_NUMBER + index;

    return {
      id: `o${number}`,
      number,
      customerId: customer.id,
      city: customer.city,
      createdAt: createdAt.toISOString(),
      status,
      payment: PAYMENTS[rng.weightedIndex(paymentWeights)].id,
      items,
      ...computeTotals(items, discountRate),
      timeline: buildTimeline(rng, status, createdAt, now),
    };
  });
}

/** A customer cannot have ordered before signing up. */
function alignJoinDates(rng, customers, orders) {
  const firstOrder = new Map();
  for (const order of orders) {
    if (!firstOrder.has(order.customerId)) firstOrder.set(order.customerId, order.createdAt);
  }
  for (const customer of customers) {
    const first = firstOrder.get(customer.id);
    if (first && first < customer.joinedAt) {
      customer.joinedAt = new Date(new Date(first).getTime() - rng.int(1, 600) * HOUR).toISOString();
    }
  }
}

/** Notifications are stored as references and rendered on demand. */
function buildNotifications({ orders, products, now }) {
  const list = [];
  const newest = orders.filter((o) => o.status === 'new').slice(-3).reverse();
  newest.forEach((order) => list.push({ kind: 'new-order', refId: order.id, at: order.createdAt }));

  const lowStock = products.filter((p) => p.active && p.stock > 0 && p.stock <= 9).slice(0, 2);
  lowStock.forEach((product, index) =>
    list.push({ kind: 'low-stock', refId: product.id, at: new Date(now.getTime() - (5 + index * 22) * HOUR).toISOString() }),
  );

  const returned = [...orders].reverse().find((o) => o.status === 'returned');
  if (returned) {
    list.push({ kind: 'returned', refId: returned.id, at: returned.timeline[returned.timeline.length - 1].at });
  }
  list.push({ kind: 'payout', refId: null, at: new Date(now.getTime() - 2.2 * DAY).toISOString() });

  return list
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .map((item, index) => ({ ...item, id: `n${index + 1}`, read: index >= 4 }));
}

/**
 * @param {{seed?: number, now?: Date}} [options]
 * @returns {{anchor: string, products: object[], customers: object[], orders: object[], notifications: object[]}}
 */
export function generateDataset({ seed = SEED, now = new Date() } = {}) {
  const rng = createRng(seed);
  const today = startOfDay(now);

  const { products, popularity } = buildProducts(rng, today);
  const customers = buildCustomers(rng, today);
  const orders = buildOrders(rng, { products, popularity, customers, now, today });
  alignJoinDates(rng, customers, orders);
  const notifications = buildNotifications({ orders, products, now });

  return { anchor: today.toISOString(), products, customers, orders, notifications };
}

/**
 * Shift every date forward by the whole days elapsed since the data was
 * generated, so a visitor who returns next week still sees "today's" orders.
 * @returns {boolean} true when something changed
 */
export function rebaseDataset(data, now = new Date()) {
  const today = startOfDay(now).getTime();
  const anchor = startOfDay(data.anchor).getTime();
  const days = Math.round((today - anchor) / DAY);
  if (!Number.isFinite(days) || days <= 0) return false;

  const nowMs = now.getTime();
  const move = (iso) => new Date(iso).getTime() + days * DAY;
  let latest = 0;
  for (const order of data.orders) for (const entry of order.timeline) latest = Math.max(latest, move(entry.at));
  for (const notification of data.notifications) latest = Math.max(latest, move(notification.at));
  // Never write history in the future: compress today's entries into the hours already gone.
  const k = latest > nowMs ? Math.max(0, nowMs - 60_000 - today) / (latest - today) : 1;
  const shift = (iso) => {
    const t = move(iso);
    return new Date(t >= today ? today + (t - today) * k : t).toISOString();
  };
  for (const order of data.orders) {
    order.createdAt = shift(order.createdAt);
    order.timeline = order.timeline.map((entry) => ({ ...entry, at: shift(entry.at) }));
  }
  for (const customer of data.customers) customer.joinedAt = shift(customer.joinedAt);
  for (const product of data.products) product.createdAt = shift(product.createdAt);
  for (const notification of data.notifications) notification.at = shift(notification.at);
  data.anchor = new Date(today).toISOString();
  return true;
}
