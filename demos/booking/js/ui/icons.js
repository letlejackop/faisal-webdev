/**
 * Inline SVG icon set (24×24, stroke-based, inherits `currentColor`).
 * Hand-drawn for this demo — no external assets or icon fonts.
 */

const TOOTH = 'M7.5 3.5C5.3 3.5 4 5.2 4 7.6c0 1.9.6 3.2 1.1 4.6.5 1.5.6 3 .9 4.9.2 1.6.7 3.4 1.8 3.4 1.2 0 1.4-1.5 1.7-3.1.3-1.5.9-2.6 2.5-2.6s2.2 1.1 2.5 2.6c.3 1.6.5 3.1 1.7 3.1 1.1 0 1.6-1.8 1.8-3.4.3-1.9.4-3.4.9-4.9.5-1.4 1.1-2.7 1.1-4.6 0-2.4-1.3-4.1-3.5-4.1-1.7 0-2.8.9-4.5.9s-2.8-.9-4.5-.9z';

const PATHS = {
  // services
  tooth: `<path d="${TOOTH}"/>`,
  toothSparkle: `<path d="${TOOTH}" transform="translate(-1 2.4) scale(.86)" vector-effect="non-scaling-stroke"/><path d="M19 2v5M16.5 4.5h5"/>`,
  smile: '<path d="M10 4l1.6 4.4L16 10l-4.4 1.6L10 16l-1.6-4.4L4 10l4.4-1.6z"/><path d="M18 14.5v5M15.5 17h5"/>',
  skin: '<circle cx="12" cy="12" r="8.5"/><path d="M9 14.5c.8 1 1.8 1.5 3 1.5s2.2-.5 3-1.5"/><path d="M9 10h.01M15 10h.01"/>',
  droplet: '<path d="M12 3.2c3.2 3.7 6 6.9 6 10.3a6 6 0 01-12 0c0-3.4 2.8-6.6 6-10.3z"/><path d="M9.2 14.2a2.9 2.9 0 002.3 2.6"/>',
  laser: '<path d="M13 2.5L5.5 13.5H11l-1 8 7.5-11H12z"/>',

  // interface
  calendar: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16 9.5"/>',
  chevronLeft: '<path d="M15 5l-7 7 7 7"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5c0-3.6 3.6-6 8-6s8 2.4 8 6"/>',
  users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5"/><path d="M16 5.2a3.5 3.5 0 010 6.6M18 14.9c2.1.7 3.5 2.5 3.5 5.1"/>',
  userX: '<circle cx="10" cy="8" r="4"/><path d="M3 20.5c0-3.6 3.1-6 7-6 1.5 0 2.9.4 4 1"/><path d="M16.5 15.5l5 5M21.5 15.5l-5 5"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
  download: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  refresh: '<path d="M4 12a8 8 0 0113.7-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 01-13.7 5.7L4 15.5"/><path d="M4 20v-4.5h4.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  alert: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17h.01"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><path d="M8.8 12l2.3 2.3 4.2-4.6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7"/>',
  mapPin: '<path d="M12 21.5s7-6.2 7-11.5a7 7 0 10-14 0c0 5.3 7 11.5 7 11.5z"/><circle cx="12" cy="10" r="2.5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7.5l8.5 6 8.5-6"/>',
  columns: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15M15 4.5v15"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  chart: '<path d="M5 20v-8M12 20V5M19 20v-5M3 20h18"/>',
  gauge: '<path d="M4.5 16a8 8 0 1115 0"/><path d="M12 16l3.5-5"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
};

export const ICON_NAMES = Object.freeze(Object.keys(PATHS));

/** Returns trusted SVG markup for a named icon. */
export function iconMarkup(name) {
  const body = PATHS[name] ?? PATHS.info;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
