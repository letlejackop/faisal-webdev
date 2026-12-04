/**
 * Entry point: boot the store, mount the shell and route between views.
 *
 * Architecture in one glance
 *   core/   pure data layer — seeded generator, queries, formatting, CSV,
 *           store (state + localStorage) and the hash router. No DOM.
 *   ui/     reusable interface pieces — icons, charts, overlays, toasts, shell.
 *   views/  one module per page; each exports `title` and `mount(root, ctx)`
 *           and returns a cleanup function.
 */

import { configureFormat } from './core/format.js';
import { startRouter } from './core/router.js';
import { DATA_KEY, getState, initStore, SETTINGS_KEY, subscribe } from './core/store.js';
import { closeAllOverlays, hasOpenOverlay } from './ui/overlay.js';
import { emptyState } from './ui/parts.js';
import { mountShell } from './ui/shell.js';
import { applyTheme, watchSystemTheme } from './ui/theme.js';
import * as customers from './views/customers.js';
import * as orders from './views/orders.js';
import * as overview from './views/overview.js';
import * as products from './views/products.js';
import * as settings from './views/settings.js';

const ROUTES = {
  '/overview': overview,
  '/orders': orders,
  '/products': products,
  '/customers': customers,
  '/settings': settings,
};

/**
 * The data is generated locally in a few milliseconds, but a real dashboard
 * waits for an API. Holding the skeleton briefly shows how loading is handled
 * (and avoids a jarring flash of placeholder → content).
 */
const MIN_SKELETON_MS = 450;

function applyPreferences() {
  const { settings: prefs } = getState();
  configureFormat(prefs);
  applyTheme(prefs.theme);
}

function boot() {
  const startedAt = performance.now();
  initStore();
  applyPreferences();
  watchSystemTheme(() => getState().settings.theme);
  // Registered first on purpose: formatting must be reconfigured before any
  // view re-renders in response to the same settings change.
  subscribe((event) => {
    if (event.type === 'settings' || event.type === 'appearance' || event.type === 'reset') applyPreferences();
  });

  const remaining = Math.max(0, MIN_SKELETON_MS - (performance.now() - startedAt));
  setTimeout(() => {
    try {
      start();
    } catch (error) {
      showFatalError(error);
    }
  }, remaining);
}

function start() {
  const app = document.getElementById('app');
  const shell = mountShell(app);
  app.removeAttribute('aria-busy');

  let unmount = null;
  let currentTitle = '';
  let firstRoute = true;

  const setTitle = () => {
    document.title = `${currentTitle} — ${getState().settings.storeName} | لوحة التحكم`;
  };

  startRouter(({ path, params }) => {
    const view = ROUTES[path];
    closeAllOverlays();
    if (unmount) {
      unmount();
      unmount = null;
    }
    shell.setActive(path);
    shell.view.innerHTML = '';
    window.scrollTo(0, 0);

    try {
      if (view) {
        currentTitle = view.title;
        unmount = view.mount(shell.view, { params });
      } else {
        currentTitle = 'الصفحة غير موجودة';
        shell.view.innerHTML = emptyState({
          icon: 'alert',
          title: 'الصفحة غير موجودة',
          text: 'الرابط الذي فتحته لا يقابل أي قسم في لوحة التحكم.',
          action: '<a class="btn btn--primary btn--sm" href="#/overview">العودة إلى نظرة عامة</a>',
        });
      }
    } catch (error) {
      console.error(error);
      currentTitle = 'حدث خطأ';
      shell.view.innerHTML = emptyState({
        icon: 'alert',
        title: 'تعذّر عرض هذه الصفحة',
        text: 'حدث خطأ غير متوقع. جرّب إعادة تحميل الصفحة، أو أعد ضبط بيانات العرض من القائمة الجانبية.',
        action: '<button type="button" class="btn btn--sm" data-reload>إعادة التحميل</button>',
      });
    }
    setTitle();

    // After in-app navigation, move focus to the new page for keyboard and
    // screen-reader users (the first render keeps the browser's default; a
    // deep link that opened a drawer has already moved focus into it).
    if (!firstRoute && !hasOpenOverlay()) shell.view.focus({ preventScroll: true });
    firstRoute = false;
  });

  subscribe((event) => {
    if (event.type === 'settings' || event.type === 'reset') setTitle();
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-reload]')) location.reload();
  });

  // The skip link targets <main> without touching the hash (which is the route).
  const skip = document.querySelector('.skip-link');
  if (skip) {
    skip.addEventListener('click', (event) => {
      event.preventDefault();
      shell.view.focus();
    });
  }
}

function showFatalError(error) {
  console.error(error);
  const app = document.getElementById('app');
  if (!app) return;
  app.removeAttribute('aria-busy');
  app.innerHTML = `
    <div class="fatal" role="alert">
      <h1>تعذّر تشغيل لوحة التحكم</h1>
      <p>قد تكون بيانات العرض المحفوظة في المتصفح تالفة. يمكنك حذفها وإعادة المحاولة.</p>
      <button type="button" class="btn btn--primary" id="fatal-reset">حذف البيانات المحفوظة وإعادة التحميل</button>
    </div>`;
  document.getElementById('fatal-reset').addEventListener('click', () => {
    try {
      localStorage.removeItem(DATA_KEY);
      localStorage.removeItem(SETTINGS_KEY);
    } catch {
      /* storage unavailable — reloading is still the best we can do */
    }
    location.reload();
  });
}

try {
  boot();
} catch (error) {
  showFatalError(error);
}
