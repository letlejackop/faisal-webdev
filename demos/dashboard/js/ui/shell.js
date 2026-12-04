/**
 * Application shell: sidebar, top bar, global search and notifications.
 * Rendered once; the routed view lives in <main id="main">.
 */

import { CATEGORY_BY_ID, STATUS_BY_ID } from '../core/constants.js';
import { fmtCount, fmtMoney, fmtRelative, NOUNS } from '../core/format.js';
import { globalSearch, indexBy } from '../core/query.js';
import { getState, markNotificationsRead, resetDemoData, subscribe, updateSettings } from '../core/store.js';
import { $, $$, debounce, esc } from './dom.js';
import { icon } from './icons.js';
import { closeAllOverlays, confirmDialog } from './overlay.js';
import { avatar, productThumb } from './parts.js';
import { resolveTheme } from './theme.js';
import { toast } from './toast.js';

export const NAV = [
  { path: '/overview', label: 'نظرة عامة', icon: 'dashboard', group: 'المتجر' },
  { path: '/orders', label: 'الطلبات', icon: 'orders', group: 'المتجر' },
  { path: '/products', label: 'المنتجات', icon: 'package', group: 'المتجر' },
  { path: '/customers', label: 'العملاء', icon: 'users', group: 'المتجر' },
  { path: '/settings', label: 'الإعدادات', icon: 'settings', group: 'النظام' },
];

/** Below this width the sidebar becomes an off-canvas drawer (matches layout.css). */
const MOBILE_NAV = '(max-width: 1023px)';

/* ------------------------------------------------------------------ */
/* Markup                                                              */
/* ------------------------------------------------------------------ */

function navHtml() {
  let lastGroup = null;
  return NAV.map((item) => {
    const heading = item.group !== lastGroup ? `<p class="nav__label">${item.group}</p>` : '';
    lastGroup = item.group;
    return `${heading}
      <a class="nav__item" href="#${item.path}" data-route="${item.path}" title="${item.label}">
        ${icon(item.icon, { size: 18 })}
        <span class="nav__text">${item.label}</span>
        ${item.path === '/orders' ? '<span class="nav__count" data-new-orders hidden></span>' : ''}
      </a>`;
  }).join('');
}

export function shellHtml(settings) {
  return `
    <aside class="sidebar" id="sidebar" aria-label="القائمة الجانبية">
      <div class="sidebar__brand">
        <span class="brand-mark" aria-hidden="true">${icon('store', { size: 18 })}</span>
        <span class="brand-text">
          <strong class="brand-name" data-store-name>${esc(settings.storeName)}</strong>
          <span class="brand-sub">لوحة التحكم</span>
        </span>
        <button type="button" class="icon-btn sidebar__close" data-action="close-nav" aria-label="إغلاق القائمة">${icon('x')}</button>
      </div>

      <nav class="nav" aria-label="أقسام لوحة التحكم">${navHtml()}</nav>

      <div class="sidebar__foot">
        <div class="demo-card">
          <p class="demo-card__title">${icon('flask', { size: 16 })}<span>نسخة عرض</span></p>
          <p class="demo-card__text">كل ما تراه بيانات وهمية محفوظة في متصفحك فقط. جرّب كل شيء بحرية.</p>
          <button type="button" class="btn btn--sm btn--block" data-action="reset-demo">${icon('refresh', { size: 14 })}<span>إعادة ضبط بيانات العرض</span></button>
        </div>
      </div>
    </aside>
    <div class="sidebar-scrim" data-action="close-nav"></div>

    <div class="main-col">
      <header class="topbar">
        <button type="button" class="icon-btn topbar__toggle" data-action="toggle-sidebar" aria-controls="sidebar" aria-expanded="true" aria-label="إظهار أو إخفاء القائمة الجانبية">
          ${icon('menu', { className: 'only-mobile' })}${icon('panel', { className: 'only-desktop' })}
        </button>

        <div class="search" data-search>
          <span class="search__icon">${icon('search', { size: 16 })}</span>
          <input class="search__input" id="global-search" type="search" placeholder="ابحث عن طلب، منتج أو عميل…" autocomplete="off" spellcheck="false"
            role="combobox" aria-label="بحث شامل في الطلبات والمنتجات والعملاء" aria-autocomplete="list" aria-expanded="false" aria-controls="search-panel">
          <kbd class="search__kbd" aria-hidden="true">/</kbd>
          <div class="search__panel" id="search-panel" role="listbox" aria-label="نتائج البحث" hidden></div>
        </div>

        <div class="topbar__actions">
          <span class="demo-badge" title="جميع البيانات في هذه اللوحة وهمية ولأغراض العرض فقط">
            ${icon('flask', { size: 14 })}<span class="demo-badge__full">عرض تجريبي — بيانات وهمية</span><span class="demo-badge__short">عرض تجريبي</span>
          </span>
          <a class="topbar__link" href="../../index.html">
            <span class="topbar__link-text">عن المطوّر</span>${icon('arrow-left', { size: 15 })}
          </a>
          <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="التبديل بين المظهر الفاتح والداكن">
            ${icon('moon', { className: 'only-light' })}${icon('sun', { className: 'only-dark' })}
          </button>
          <div class="pop" data-notifications>
            <button type="button" class="icon-btn" data-action="toggle-notifications" aria-haspopup="dialog" aria-expanded="false" aria-controls="notif-panel" aria-label="الإشعارات">
              ${icon('bell')}<span class="icon-btn__dot" data-unread-dot hidden></span>
            </button>
            <div class="pop__panel pop__panel--notif" id="notif-panel" role="dialog" aria-label="الإشعارات" hidden></div>
          </div>
          <span class="user-chip" title="مدير المتجر (حساب تجريبي)">
            <span class="avatar avatar--md tone-accent" aria-hidden="true">م</span>
            <span class="sr-only">مدير المتجر</span>
          </span>
        </div>
      </header>

      <main class="view" id="main" tabindex="-1"></main>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

/** Turn a stored notification reference into something displayable (null if stale). */
function describeNotification(notification, lookup) {
  const order = lookup.orders.get(notification.refId);
  const product = lookup.products.get(notification.refId);
  switch (notification.kind) {
    case 'new-order':
      if (!order) return null;
      return {
        icon: 'orders', tone: 'blue',
        title: `طلب جديد #${order.number}`,
        text: `${lookup.customers.get(order.customerId)?.name ?? 'عميل'} · ${fmtMoney(order.total)}`,
        href: `#/orders?order=${order.id}`,
      };
    case 'returned':
      if (!order) return null;
      return {
        icon: 'undo', tone: 'red',
        title: `طلب مسترجع #${order.number}`,
        text: `${lookup.customers.get(order.customerId)?.name ?? 'عميل'} · ${fmtMoney(order.total)}`,
        href: `#/orders?order=${order.id}`,
      };
    case 'low-stock':
      if (!product) return null;
      return {
        icon: 'alert', tone: 'amber',
        title: 'مخزون منخفض',
        text: `${product.name} — المتبقي ${fmtCount(product.stock, NOUNS.piece)}`,
        href: '#/products?stock=low',
      };
    case 'payout':
      return {
        icon: 'banknote', tone: 'green',
        title: 'تم إيداع التسوية الأسبوعية',
        text: 'حُوّلت مستحقات مبيعات الأسبوع الماضي إلى حسابك البنكي.',
        href: '#/overview',
      };
    default:
      return null;
  }
}

export function notificationsHtml(state) {
  const lookup = {
    orders: indexBy(state.orders),
    products: indexBy(state.products),
    customers: indexBy(state.customers),
  };
  const now = new Date();
  const items = state.notifications
    .map((n) => ({ n, view: describeNotification(n, lookup) }))
    .filter((entry) => entry.view);
  const unread = items.filter((entry) => !entry.n.read).length;

  const list = items.length
    ? `<ul class="notif-list">${items
        .map(
          ({ n, view }) => `
          <li>
            <a class="notif${n.read ? '' : ' is-unread'}" href="${view.href}" data-notification="${n.id}">
              <span class="notif__icon tone-${view.tone}">${icon(view.icon, { size: 16 })}</span>
              <span class="notif__body">
                <span class="notif__title">${esc(view.title)}</span>
                <span class="notif__text">${esc(view.text)}</span>
                <span class="notif__time">${esc(fmtRelative(n.at, now))}</span>
              </span>
              ${n.read ? '' : '<span class="notif__dot"><span class="sr-only">غير مقروء</span></span>'}
            </a>
          </li>`,
        )
        .join('')}</ul>`
    : '<p class="pop__empty">لا توجد إشعارات حاليًا.</p>';

  return {
    unread,
    html: `
      <div class="pop__head">
        <h2 class="pop__title">الإشعارات</h2>
        <button type="button" class="link-btn" data-action="read-all"${unread ? '' : ' disabled'}>تحديد الكل كمقروء</button>
      </div>
      ${list}
      <p class="pop__foot">إشعارات تجريبية مولّدة من بيانات العرض.</p>`,
  };
}

/* ------------------------------------------------------------------ */
/* Global search                                                       */
/* ------------------------------------------------------------------ */

export function searchResultsHtml(state, query) {
  const results = globalSearch(state, query, 4);
  if (!results.total) {
    return {
      count: 0,
      html: `<p class="search__empty">لا توجد نتائج لـ «${esc(query)}». جرّب رقم طلب مثل ${state.orders.length ? state.orders[state.orders.length - 1].number : ''} أو اسم منتج.</p>`,
    };
  }
  const customersById = indexBy(state.customers);
  let index = 0;
  const option = (href, inner) =>
    `<a class="search__opt" role="option" id="search-opt-${index}" data-index="${index++}" aria-selected="false" tabindex="-1" href="${href}">${inner}</a>`;
  const group = (title, body) => (body ? `<div class="search__group" role="group" aria-label="${title}"><p class="search__label">${title}</p>${body}</div>` : '');

  const orders = results.orders
    .map((order) =>
      option(
        `#/orders?order=${order.id}`,
        `<span class="search__glyph">${icon('orders', { size: 16 })}</span>
         <span class="search__main"><span dir="ltr">#${order.number}</span> · ${esc(customersById.get(order.customerId)?.name ?? '')}</span>
         <span class="search__meta">${esc(STATUS_BY_ID[order.status]?.label ?? '')}</span>`,
      ),
    )
    .join('');
  const products = results.products
    .map((product) =>
      option(
        `#/products?edit=${product.id}`,
        `${productThumb(product, 'sm')}
         <span class="search__main">${esc(product.name)}</span>
         <span class="search__meta">${esc(CATEGORY_BY_ID[product.category]?.label ?? '')}</span>`,
      ),
    )
    .join('');
  const customers = results.customers
    .map((customer) =>
      option(
        `#/customers?customer=${customer.id}`,
        `${avatar(customer.name, 'sm')}
         <span class="search__main">${esc(customer.name)}</span>
         <span class="search__meta">${esc(customer.city)}</span>`,
      ),
    )
    .join('');

  return {
    count: index,
    html: group('الطلبات', orders) + group('المنتجات', products) + group('العملاء', customers),
  };
}

/* ------------------------------------------------------------------ */
/* Mount                                                               */
/* ------------------------------------------------------------------ */

/**
 * @param {HTMLElement} app the #app element
 * @returns {{view: HTMLElement, setActive: (path: string) => void}}
 */
export function mountShell(app) {
  const state = getState();
  app.className = 'app';
  app.dataset.sidebar = state.settings.sidebarCollapsed ? 'collapsed' : 'expanded';
  app.dataset.nav = 'closed';
  app.innerHTML = shellHtml(state.settings);

  const mobileNav = matchMedia(MOBILE_NAV);
  const toggleButton = $('[data-action="toggle-sidebar"]', app);
  const mainCol = $('.main-col', app);

  /* ----- Sidebar: collapse on desktop, off-canvas on mobile ----- */

  function setNavOpen(open) {
    app.dataset.nav = open ? 'open' : 'closed';
    // While the off-canvas menu is open the page behind must not be reachable.
    mainCol.inert = open;
    syncToggle();
    // A selector list matches in document order, so look for the current page first.
    if (open) ($('.nav__item[aria-current="page"]', app) || $('.nav__item', app))?.focus();
    else if (mobileNav.matches) toggleButton.focus({ preventScroll: true });
  }

  function syncToggle() {
    const expanded = mobileNav.matches ? app.dataset.nav === 'open' : app.dataset.sidebar === 'expanded';
    toggleButton.setAttribute('aria-expanded', String(expanded));
  }

  function toggleSidebar() {
    if (mobileNav.matches) {
      setNavOpen(app.dataset.nav !== 'open');
    } else {
      const collapsed = app.dataset.sidebar !== 'collapsed';
      app.dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
      updateSettings({ sidebarCollapsed: collapsed });
      syncToggle();
    }
  }

  mobileNav.addEventListener('change', () => {
    if (!mobileNav.matches && app.dataset.nav === 'open') {
      app.dataset.nav = 'closed';
      mainCol.inert = false;
    }
    syncToggle();
  });
  syncToggle();

  /* ----- Notifications popover ----- */

  const notifWrap = $('[data-notifications]', app);
  const notifButton = $('[data-action="toggle-notifications"]', app);
  const notifPanel = $('#notif-panel', app);

  function renderNotifications() {
    const { html, unread } = notificationsHtml(getState());
    notifPanel.innerHTML = html;
    $('[data-unread-dot]', app).hidden = unread === 0;
    notifButton.setAttribute('aria-label', unread ? `الإشعارات (${unread} غير مقروءة)` : 'الإشعارات');
  }

  function setNotificationsOpen(open) {
    notifPanel.hidden = !open;
    notifButton.setAttribute('aria-expanded', String(open));
    if (open) renderNotifications();
  }

  /* ----- Global search (combobox pattern) ----- */

  const searchWrap = $('[data-search]', app);
  const searchInput = $('#global-search', app);
  const searchPanel = $('#search-panel', app);
  let optionCount = 0;
  let activeOption = -1;

  function setActiveOption(index) {
    activeOption = index;
    $$('.search__opt', searchPanel).forEach((el, i) => {
      const selected = i === index;
      el.classList.toggle('is-active', selected);
      el.setAttribute('aria-selected', String(selected));
      if (selected) el.scrollIntoView({ block: 'nearest' });
    });
    if (index >= 0) searchInput.setAttribute('aria-activedescendant', `search-opt-${index}`);
    else searchInput.removeAttribute('aria-activedescendant');
  }

  function closeSearch() {
    searchPanel.hidden = true;
    searchInput.setAttribute('aria-expanded', 'false');
    setActiveOption(-1);
  }

  function runSearch() {
    const query = searchInput.value.trim();
    if (!query) {
      closeSearch();
      return;
    }
    const { html, count } = searchResultsHtml(getState(), query);
    searchPanel.innerHTML = html;
    optionCount = count;
    searchPanel.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
    setActiveOption(count ? 0 : -1);
  }

  function chooseOption(element) {
    if (!element) return;
    const href = element.getAttribute('href');
    searchInput.value = '';
    closeSearch();
    searchInput.blur();
    if (location.hash === href) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = href;
  }

  searchInput.addEventListener('input', debounce(runSearch, 120));
  searchInput.addEventListener('focus', () => {
    if (searchInput.value.trim()) runSearch();
  });
  searchInput.addEventListener('keydown', (event) => {
    const isOpen = !searchPanel.hidden;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!isOpen || !optionCount) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveOption((activeOption + step + optionCount) % optionCount);
    } else if (event.key === 'Enter') {
      if (isOpen && activeOption >= 0) {
        event.preventDefault();
        chooseOption($(`#search-opt-${activeOption}`, searchPanel));
      }
    } else if (event.key === 'Escape') {
      if (isOpen || searchInput.value) {
        event.preventDefault();
        searchInput.value = '';
        closeSearch();
      }
    }
  });
  // Keep focus in the input while the pointer picks a result.
  searchPanel.addEventListener('mousedown', (event) => event.preventDefault());
  searchPanel.addEventListener('click', (event) => {
    const option = event.target.closest('.search__opt');
    if (option) {
      event.preventDefault();
      chooseOption(option);
    }
  });

  /* ----- Delegated clicks ----- */

  app.addEventListener('click', async (event) => {
    const actionEl = event.target.closest('[data-action]');
    const action = actionEl ? actionEl.dataset.action : null;

    if (action === 'toggle-sidebar') toggleSidebar();
    else if (action === 'close-nav') setNavOpen(false);
    else if (action === 'toggle-theme') {
      const next = resolveTheme(getState().settings.theme) === 'dark' ? 'light' : 'dark';
      updateSettings({ theme: next });
    } else if (action === 'toggle-notifications') setNotificationsOpen(notifPanel.hidden);
    else if (action === 'read-all') {
      markNotificationsRead();
      renderNotifications();
      notifButton.focus();
    } else if (action === 'reset-demo') {
      await requestDemoReset();
    }

    const notification = event.target.closest('[data-notification]');
    if (notification) {
      markNotificationsRead([notification.dataset.notification]);
      setNotificationsOpen(false);
    }
    // Following a link in the off-canvas menu closes it.
    if (event.target.closest('.nav__item') && app.dataset.nav === 'open') {
      app.dataset.nav = 'closed';
      mainCol.inert = false;
      syncToggle();
    }
  });

  /* ----- Dismiss popovers: outside click and Esc ----- */

  document.addEventListener('pointerdown', (event) => {
    if (!notifPanel.hidden && !notifWrap.contains(event.target)) setNotificationsOpen(false);
    if (!searchPanel.hidden && !searchWrap.contains(event.target)) closeSearch();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!notifPanel.hidden) {
        setNotificationsOpen(false);
        notifButton.focus();
      } else if (app.dataset.nav === 'open') {
        setNavOpen(false);
      }
      return;
    }
    // "/" or Ctrl/⌘+K jumps to search — unless the user is typing somewhere.
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
    const slash = event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey;
    const commandK = (event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'k';
    if ((slash || commandK) && !app.inert) {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  /* ----- Keep the chrome in sync with the store ----- */

  function syncChrome() {
    const current = getState();
    $$('[data-store-name]', app).forEach((el) => (el.textContent = current.settings.storeName));
    const newOrders = current.orders.filter((order) => order.status === 'new').length;
    const counter = $('[data-new-orders]', app);
    counter.textContent = String(newOrders);
    counter.hidden = newOrders === 0;
    counter.setAttribute('aria-label', `${fmtCount(newOrders, NOUNS.order)} بحالة جديد`);
    const { unread } = notificationsHtml(current);
    $('[data-unread-dot]', app).hidden = unread === 0;
    notifButton.setAttribute('aria-label', unread ? `الإشعارات (${unread} غير مقروءة)` : 'الإشعارات');
  }

  subscribe((event) => {
    if (event.type !== 'product-stock') syncChrome();
    if (!notifPanel.hidden) renderNotifications();
  });
  syncChrome();

  return {
    view: $('#main', app),
    /** Highlight the current section in the sidebar. */
    setActive(path) {
      $$('.nav__item', app).forEach((link) => {
        if (link.dataset.route === path) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
      closeSearch();
      setNotificationsOpen(false);
    },
  };
}

/** Shared by the sidebar card and the Settings page. */
export async function requestDemoReset() {
  const confirmed = await confirmDialog({
    title: 'إعادة ضبط بيانات العرض؟',
    message: 'ستعود الطلبات والمنتجات والعملاء وإعدادات المتجر إلى حالتها الأولى، وتُحذف كل التعديلات التي أجريتها. لا يمكن التراجع عن هذه الخطوة.',
    confirmLabel: 'إعادة الضبط',
    danger: true,
  });
  if (!confirmed) return false;
  closeAllOverlays();
  resetDemoData();
  toast('أُعيد ضبط بيانات العرض إلى حالتها الأولى.');
  return true;
}
