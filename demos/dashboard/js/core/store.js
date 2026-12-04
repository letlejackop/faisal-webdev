/**
 * Application store: one in-memory state object, a tiny pub/sub and
 * localStorage persistence. In a real product this module is where the API
 * client would live — the views only ever call the actions exported here.
 *
 * Storage layout (two keys so the theme can be read before first paint
 * without parsing the whole dataset):
 *   sana-admin-demo:settings:v1  -> user preferences
 *   sana-admin-demo:data:v1      -> products, customers, orders, notifications
 */

import { DEFAULT_SETTINGS } from './constants.js';
import { generateDataset, rebaseDataset } from './seed.js';

export const SETTINGS_KEY = 'sana-admin-demo:settings:v1';
export const DATA_KEY = 'sana-admin-demo:data:v1';
const SCHEMA = 1;

/** @type {{settings: object, products: object[], customers: object[], orders: object[], notifications: object[], anchor: string}} */
let state = null;
const listeners = new Set();
let storageHealthy = true;

/* ---------- Storage (every access is guarded: private mode, quota, SSR/Node) ---------- */

function readJson(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // quota exceeded or storage blocked — the app keeps working in memory
  }
}

function persistData() {
  const { settings, ...data } = state;
  storageHealthy = writeJson(DATA_KEY, { schema: SCHEMA, ...data });
}

function persistSettings() {
  storageHealthy = writeJson(SETTINGS_KEY, state.settings) && storageHealthy;
}

function isValidData(data) {
  return Boolean(
    data &&
      data.schema === SCHEMA &&
      typeof data.anchor === 'string' &&
      Array.isArray(data.orders) && data.orders.length > 0 &&
      Array.isArray(data.products) &&
      Array.isArray(data.customers) &&
      Array.isArray(data.notifications),
  );
}

/* ---------- Lifecycle ---------- */

/** Load the saved state, or generate the demo dataset on first visit. */
export function initStore(now = new Date()) {
  const settings = { ...DEFAULT_SETTINGS, ...(readJson(SETTINGS_KEY) || {}) };
  const saved = readJson(DATA_KEY);

  if (isValidData(saved)) {
    const { schema, ...data } = saved;
    state = { settings, ...data };
    // Keep the demo "live": move all dates forward if days have passed.
    if (rebaseDataset(state, now)) persistData();
  } else {
    state = { settings, ...generateDataset({ now }) };
    persistData();
    persistSettings();
  }
  return state;
}

export function getState() {
  return state;
}

/** @returns {() => void} unsubscribe */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(event) {
  for (const listener of [...listeners]) listener(event);
}

/** False when the browser refused to store data (changes then last until reload). */
export function isStorageHealthy() {
  return storageHealthy;
}

/** Approximate size of the saved demo data, for the Settings page. */
export function storageSize() {
  try {
    if (typeof localStorage === 'undefined') return 0;
    return (localStorage.getItem(DATA_KEY) || '').length + (localStorage.getItem(SETTINGS_KEY) || '').length;
  } catch {
    return 0;
  }
}

/* ---------- Orders ---------- */

/**
 * Move one or many orders to a status and log it in their timeline.
 * @returns {object[]} snapshot of the changed orders, to feed `restoreOrders` (undo)
 */
export function setOrderStatus(ids, status, at = new Date()) {
  const wanted = new Set(ids);
  const snapshot = [];
  for (const order of state.orders) {
    if (!wanted.has(order.id) || order.status === status) continue;
    snapshot.push({ id: order.id, status: order.status, timeline: order.timeline });
    order.status = status;
    order.timeline = [...order.timeline, { status, at: at.toISOString(), manual: true }];
  }
  if (snapshot.length) {
    persistData();
    emit({ type: 'orders', ids: snapshot.map((entry) => entry.id) });
  }
  return snapshot;
}

/** Undo a status change using the snapshot returned by `setOrderStatus`. */
export function restoreOrders(snapshot) {
  const byId = new Map(snapshot.map((entry) => [entry.id, entry]));
  for (const order of state.orders) {
    const previous = byId.get(order.id);
    if (previous) {
      order.status = previous.status;
      order.timeline = previous.timeline;
    }
  }
  persistData();
  emit({ type: 'orders', ids: [...byId.keys()] });
}

/* ---------- Products ---------- */

export function setStock(productId, stock) {
  const product = state.products.find((p) => p.id === productId);
  if (!product || product.stock === stock) return false;
  product.stock = stock;
  persistData();
  emit({ type: 'product-stock', id: productId });
  return true;
}

/** Create (no id) or update (with id) a product. Returns the saved product. */
export function saveProduct(values, id = null) {
  let product = id ? state.products.find((p) => p.id === id) : null;
  if (product) {
    Object.assign(product, values);
  } else {
    // Ids are never reused: a new product must not inherit a deleted one's sales history.
    const used = [...state.products.map((p) => p.id), ...state.orders.flatMap((o) => o.items.map((i) => i.productId))];
    const nextNumber = used.reduce((max, pid) => Math.max(max, Number(String(pid).slice(1)) || 0), state.lastProductNumber || 0) + 1;
    state.lastProductNumber = nextNumber;
    product = { id: `p${String(nextNumber).padStart(2, '0')}`, createdAt: new Date().toISOString(), ...values };
    state.products.unshift(product);
  }
  persistData();
  emit({ type: 'products', id: product.id });
  return product;
}

export function deleteProduct(productId) {
  const index = state.products.findIndex((p) => p.id === productId);
  if (index === -1) return null;
  const [removed] = state.products.splice(index, 1);
  persistData();
  emit({ type: 'products', id: productId });
  return removed;
}

/* ---------- Notifications ---------- */

/** Mark the given notification ids (or all of them) as read. */
export function markNotificationsRead(ids = null) {
  let changed = false;
  for (const notification of state.notifications) {
    if (!notification.read && (!ids || ids.includes(notification.id))) {
      notification.read = true;
      changed = true;
    }
  }
  if (changed) {
    persistData();
    emit({ type: 'notifications' });
  }
}

/* ---------- Settings ---------- */

/** Preferences that change how the app looks, not what the views display. */
const APPEARANCE_KEYS = new Set(['theme', 'sidebarCollapsed']);

/**
 * Emits 'appearance' when only look-and-feel preferences changed (views need
 * no re-render: colours are CSS variables), otherwise 'settings'.
 */
export function updateSettings(patch) {
  const keys = Object.keys(patch).filter((key) => state.settings[key] !== patch[key]);
  if (!keys.length) return;
  state.settings = { ...state.settings, ...patch };
  persistSettings();
  emit({ type: keys.every((key) => APPEARANCE_KEYS.has(key)) ? 'appearance' : 'settings', keys });
}

/* ---------- Demo reset ---------- */

/**
 * "إعادة ضبط بيانات العرض": regenerate the dataset and restore the store
 * defaults. Purely visual preferences (theme, sidebar) are kept.
 */
export function resetDemoData(now = new Date()) {
  const { theme, sidebarCollapsed, productsView } = state.settings;
  state = {
    settings: { ...DEFAULT_SETTINGS, theme, sidebarCollapsed, productsView },
    ...generateDataset({ now }),
  };
  persistData();
  persistSettings();
  emit({ type: 'reset' });
}
