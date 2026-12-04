/**
 * Minimal hash router.
 *
 * Hash routing keeps the demo a single static file set that works from any
 * sub-path (GitHub Pages) without server rewrites. Routes look like
 *   #/orders            -> { path: '/orders', params: {} }
 *   #/orders?order=o1   -> { path: '/orders', params: { order: 'o1' } }
 */

export const DEFAULT_PATH = '/overview';

/** Pure: turn a location hash into { path, params }. */
export function parseHash(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = pathPart && pathPart !== '/' ? `/${pathPart.replace(/^\/+|\/+$/g, '')}` : DEFAULT_PATH;
  const params = {};
  for (const pair of queryPart.split('&')) {
    if (!pair) continue;
    const [key, value = ''] = pair.split('=');
    try {
      params[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
    } catch {
      /* ignore malformed escapes */
    }
  }
  return { path, params };
}

/** Pure: the inverse of parseHash. Empty params are dropped. */
export function buildHash(path, params = {}) {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return `#${path}${query ? `?${query}` : ''}`;
}

/**
 * Update the URL without re-rendering — used to make drawers deep-linkable
 * (#/orders?order=…) while the page behind them stays as it is.
 */
export function replaceHash(path, params) {
  try {
    history.replaceState(null, '', buildHash(path, params));
  } catch {
    /* some sandboxed contexts forbid replaceState — deep links are optional */
  }
}

/** Start listening. `onRoute` runs immediately and on every hash change. */
export function startRouter(onRoute) {
  const handle = () => onRoute(parseHash(location.hash));
  window.addEventListener('hashchange', handle);
  handle();
}
