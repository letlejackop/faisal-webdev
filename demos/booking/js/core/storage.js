/**
 * Persistence adapter over a Web Storage–like backend (localStorage in the
 * browser, an in-memory map in tests or when storage is unavailable).
 *
 * The stored document is versioned:
 *   { version, seedDate, bookings: [...], blocks: [...] }
 * Anything unreadable, malformed or from an unknown version is reported as
 * invalid so the store can fall back to fresh demo data instead of crashing.
 */

import { isValidDateStr } from './time.js';
import { STATUSES } from './scheduling.js';

export const STORAGE_KEY = 'naqaa-booking-demo:state';
export const SCHEMA_VERSION = 1;

/** Upgrade steps keyed by the version they upgrade FROM, e.g. { 1: (v1) => v2 }. */
const MIGRATIONS = {};

export function createMemoryBackend(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

/**
 * Returns localStorage when it is really usable (it can throw in private
 * mode or when blocked by policy), otherwise an in-memory stand-in.
 */
export function resolveBackend(candidate) {
  try {
    const backend = candidate ?? globalThis.localStorage;
    const probe = '__naqaa_probe__';
    backend.setItem(probe, '1');
    backend.removeItem(probe);
    return { backend, persistent: true };
  } catch {
    return { backend: createMemoryBackend(), persistent: false };
  }
}

function isValidBooking(booking) {
  return !!booking
    && typeof booking === 'object'
    && typeof booking.id === 'string'
    && typeof booking.ref === 'string'
    && typeof booking.serviceId === 'string'
    && typeof booking.doctorId === 'string'
    && isValidDateStr(booking.date)
    && Number.isInteger(booking.start)
    && Number.isInteger(booking.duration) && booking.duration > 0
    && STATUSES.includes(booking.status)
    && !!booking.patient && typeof booking.patient.name === 'string' && typeof booking.patient.mobile === 'string';
}

function isValidBlock(block) {
  return !!block
    && typeof block === 'object'
    && typeof block.id === 'string'
    && typeof block.doctorId === 'string'
    && isValidDateStr(block.date)
    && Number.isInteger(block.start)
    && Number.isInteger(block.end)
    && block.end > block.start;
}

export function isValidState(data) {
  return !!data
    && typeof data === 'object'
    && data.version === SCHEMA_VERSION
    && typeof data.seedDate === 'string'
    && Array.isArray(data.bookings) && data.bookings.every(isValidBooking)
    && Array.isArray(data.blocks) && data.blocks.every(isValidBlock);
}

/** Brings an older document up to the current schema; null when it can't be trusted. */
export function migrate(data) {
  if (!data || typeof data !== 'object' || !Number.isInteger(data.version)) return null;
  let current = data;
  while (current.version < SCHEMA_VERSION) {
    const upgrade = MIGRATIONS[current.version];
    if (!upgrade) return null;
    current = upgrade(current);
  }
  return isValidState(current) ? current : null;
}

export function createStorage(backend, key = STORAGE_KEY) {
  return {
    /** @returns {{status: 'ok'|'empty'|'invalid'|'error', data: object|null}} */
    read() {
      try {
        const raw = backend.getItem(key);
        if (raw === null || raw === undefined) return { status: 'empty', data: null };
        const data = migrate(JSON.parse(raw));
        return data ? { status: 'ok', data } : { status: 'invalid', data: null };
      } catch (error) {
        // A SyntaxError means corrupt JSON (treat as invalid); anything else is the backend failing.
        return { status: error instanceof SyntaxError ? 'invalid' : 'error', data: null };
      }
    },
    /** @returns {boolean} false when the write failed (quota, blocked storage…) */
    write(data) {
      try {
        backend.setItem(key, JSON.stringify(data));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      try {
        backend.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
  };
}
