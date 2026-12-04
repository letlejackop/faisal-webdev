/*
 * main.js — progressive enhancement only.
 * The page is complete and readable without this file; it adds the theme
 * toggle, the mobile menu, contact buttons (from config.js), scroll polish
 * and a few small conveniences. No dependencies.
 */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var isEn = /^en\b/i.test(root.getAttribute('lang') || '');
  var THEME_KEY = 'site-theme';
  var THEME_COLORS = { light: '#f4eee2', dark: '#0a1420' };

  var TEXT = isEn
    ? {
        menuOpen: 'Open menu',
        menuClose: 'Close menu',
        newTab: '(opens in a new tab)',
        channels: {
          mostaql: { name: 'Mostaql', glyph: 'M', via: 'Hire me on' },
          khamsat: { name: 'Khamsat', glyph: 'K', via: 'Order on' },
          bahr: { name: 'Bahr', glyph: 'B', via: 'Hire me on' },
          fiverr: { name: 'Fiverr', glyph: 'Fi', via: 'Order on' },
          upwork: { name: 'Upwork', glyph: 'Up', via: 'Hire me on' },
          linkedin: { name: 'LinkedIn', glyph: 'in', via: 'Connect on' },
          email: { name: 'Email', glyph: '@', via: 'Get in touch by' },
          github: { name: 'GitHub', glyph: 'GH', via: "This site's source on" }
        }
      }
    : {
        menuOpen: 'فتح القائمة',
        menuClose: 'إغلاق القائمة',
        newTab: '(يفتح في تبويب جديد)',
        channels: {
          mostaql: { name: 'مستقل', glyph: 'م', via: 'تواصل عبر' },
          khamsat: { name: 'خمسات', glyph: 'خ', via: 'اطلب الخدمة عبر' },
          bahr: { name: 'بحر', glyph: 'ب', via: 'تواصل عبر' },
          fiverr: { name: 'Fiverr', glyph: 'Fi', via: 'اطلب الخدمة عبر' },
          upwork: { name: 'Upwork', glyph: 'Up', via: 'تواصل عبر' },
          linkedin: { name: 'LinkedIn', glyph: 'in', via: 'تواصل عبر' },
          email: { name: 'البريد الإلكتروني', glyph: '@', via: 'راسلني عبر' },
          github: { name: 'GitHub', glyph: 'GH', via: 'كود هذا الموقع على' }
        }
      };

  /* Order of the buttons; "hire" marks the channels that count as a way to
     start a project (GitHub links to this site's source code only). */
  var CHANNELS = [
    { key: 'mostaql', hire: true },
    { key: 'khamsat', hire: true },
    { key: 'bahr', hire: true },
    { key: 'fiverr', hire: true },
    { key: 'upwork', hire: true },
    { key: 'linkedin', hire: true },
    { key: 'email', hire: true },
    { key: 'github', hire: false }
  ];

  function $(selector, scope) {
    return (scope || doc).querySelector(selector);
  }

  function $$(selector, scope) {
    return Array.prototype.slice.call((scope || doc).querySelectorAll(selector));
  }

  function media(query) {
    return window.matchMedia ? window.matchMedia(query) : null;
  }

  function onMediaChange(mq, handler) {
    if (!mq) return;
    if (mq.addEventListener) mq.addEventListener('change', handler);
    else if (mq.addListener) mq.addListener(handler);
  }

  function storeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storeSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (err) {
      /* Storage unavailable (private mode, blocked cookies): theme still
         applies for this page view. */
    }
  }

  /* ---------- Theme ---------- */
  var mqDark = media('(prefers-color-scheme: dark)');

  function explicitTheme() {
    var value = root.getAttribute('data-theme');
    return value === 'light' || value === 'dark' ? value : null;
  }

  function activeTheme() {
    return explicitTheme() || (mqDark && mqDark.matches ? 'dark' : 'light');
  }

  function syncThemeUi() {
    var theme = activeTheme();
    var chosen = explicitTheme();

    $$('[data-theme-toggle]').forEach(function (button) {
      button.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    });

    $$('meta[name="theme-color"]').forEach(function (meta) {
      if (!meta.hasAttribute('data-default')) {
        meta.setAttribute('data-default', meta.getAttribute('content') || '');
      }
      meta.setAttribute('content', chosen ? THEME_COLORS[chosen] : meta.getAttribute('data-default'));
    });
  }

  function initTheme() {
    var stored = storeGet(THEME_KEY);
    if ((stored === 'light' || stored === 'dark') && !explicitTheme()) {
      root.setAttribute('data-theme', stored);
    }

    $$('[data-theme-toggle]').forEach(function (button) {
      button.addEventListener('click', function () {
        var next = activeTheme() === 'dark' ? 'light' : 'dark';
        root.setAttribute('data-theme', next);
        storeSet(THEME_KEY, next);
        syncThemeUi();
      });
    });

    onMediaChange(mqDark, syncThemeUi);
    syncThemeUi();
  }

  /* ---------- Mobile menu ---------- */
  function initMenu() {
    var header = $('.site-header');
    var toggle = $('[data-nav-toggle]');
    var nav = $('#site-nav');
    if (!header || !toggle || !nav) return;

    function isOpen() {
      return header.classList.contains('is-open');
    }

    function setOpen(open) {
      header.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? TEXT.menuClose : TEXT.menuOpen);
    }

    toggle.addEventListener('click', function () {
      setOpen(!isOpen());
    });

    nav.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('a')) setOpen(false);
    });

    doc.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && isOpen()) {
        setOpen(false);
        toggle.focus();
      }
    });

    doc.addEventListener('click', function (event) {
      if (isOpen() && !header.contains(event.target)) setOpen(false);
    });

    onMediaChange(media('(min-width: 62em)'), function (event) {
      if (event.matches) setOpen(false);
    });
  }

  /* ---------- Header state ---------- */
  function initHeaderState() {
    var header = $('.site-header');
    if (!header) return;
    var ticking = false;

    function update() {
      header.classList.toggle('is-scrolled', window.scrollY > 8);
      ticking = false;
    }

    window.addEventListener(
      'scroll',
      function () {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(update);
      },
      { passive: true }
    );
    update();
  }

  /* ---------- Contact buttons (from config.js) ---------- */
  function cleanUrl(key, raw) {
    if (typeof raw !== 'string') return '';
    var value = raw.trim();
    if (!value) return '';

    if (key === 'email') {
      if (/^mailto:[^\s]+@[^\s]+$/i.test(value)) return value;
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? 'mailto:' + value : '';
    }
    return /^https?:\/\/[^\s]+$/i.test(value) ? value : '';
  }

  function svgIcon(pathData, className) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', pathData);
    svg.appendChild(path);
    return svg;
  }

  function buildContactButton(channel, href) {
    var copy = TEXT.channels[channel.key];
    var external = !/^mailto:/i.test(href);

    var link = doc.createElement('a');
    link.className = 'contact-btn' + (channel.hire ? ' contact-btn--hire' : '');
    link.href = href;
    link.setAttribute('data-channel', channel.key);
    if (external) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }

    var glyph = doc.createElement('span');
    glyph.className = 'contact-btn__glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.setAttribute('dir', 'auto');
    glyph.textContent = copy.glyph;

    var text = doc.createElement('span');
    text.className = 'contact-btn__text';
    var via = doc.createElement('small');
    via.textContent = copy.via;
    var name = doc.createElement('strong');
    name.textContent = copy.name;
    text.appendChild(via);
    text.appendChild(name);

    link.appendChild(glyph);
    link.appendChild(text);

    if (external) {
      link.appendChild(svgIcon('M8 16L16 8M9 8h7v7', 'icon icon--dir'));
      var hint = doc.createElement('span');
      hint.className = 'sr-only';
      hint.textContent = ' ' + TEXT.newTab;
      link.appendChild(hint);
    }

    var item = doc.createElement('li');
    item.appendChild(link);
    return item;
  }

  function initContact() {
    var list = $('[data-contact-links]');
    var emptyNote = $('[data-contact-empty]');
    if (!list) return;

    var config = window.SITE_CONFIG && window.SITE_CONFIG.links;
    var links = config && typeof config === 'object' ? config : {};
    var hasHireLink = false;

    list.textContent = '';
    CHANNELS.forEach(function (channel) {
      var href = cleanUrl(channel.key, links[channel.key]);
      if (!href) return;
      if (channel.hire) hasHireLink = true;
      list.appendChild(buildContactButton(channel, href));
    });

    /* The neutral "coming soon" line stays until a real hire link exists. */
    if (emptyNote) emptyNote.hidden = hasHireLink;
  }

  /* ---------- Scroll settle ---------- */
  function initReveal() {
    var targets = $$('[data-reveal]');
    var reduce = media('(prefers-reduced-motion: reduce)');
    if (!targets.length || !('IntersectionObserver' in window) || (reduce && reduce.matches)) return;

    /* Stagger siblings that enter together. */
    var counters = [];
    targets.forEach(function (el) {
      var parent = el.parentNode;
      var entry = null;
      for (var i = 0; i < counters.length; i++) {
        if (counters[i].parent === parent) entry = counters[i];
      }
      if (!entry) {
        entry = { parent: parent, count: 0 };
        counters.push(entry);
      }
      el.style.setProperty('--d', (entry.count % 4) * 70 + 'ms');
      entry.count += 1;
    });

    root.classList.add('reveal-ready');

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-in');
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }
    );

    targets.forEach(function (el) {
      observer.observe(el);
    });

    window.addEventListener('beforeprint', function () {
      targets.forEach(function (el) {
        el.classList.add('is-in');
      });
    });
  }

  /* ---------- Current section in the nav ---------- */
  function initScrollSpy() {
    if (!('IntersectionObserver' in window)) return;
    var links = $$('.site-nav__list a[href^="#"]');
    var sections = [];
    var visible = {};

    links.forEach(function (link) {
      var section = doc.getElementById(link.getAttribute('href').slice(1));
      if (section) sections.push({ el: section, link: link });
    });
    if (!sections.length) return;

    function paint() {
      var current = null;
      sections.forEach(function (item) {
        if (visible[item.el.id]) current = item;
      });
      sections.forEach(function (item) {
        if (item === current) item.link.setAttribute('aria-current', 'location');
        else item.link.removeAttribute('aria-current');
      });
    }

    var spy = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          visible[entry.target.id] = entry.isIntersecting;
        });
        paint();
      },
      { rootMargin: '-42% 0px -52% 0px' }
    );

    sections.forEach(function (item) {
      spy.observe(item.el);
    });
  }

  /* ---------- Small conveniences ---------- */
  function initLangLinks() {
    /* Keep the visitor on the same section when switching language. */
    $$('[data-lang-link]').forEach(function (link) {
      link.addEventListener('click', function () {
        var base = link.getAttribute('href').split('#')[0];
        if (window.location.hash) link.setAttribute('href', base + window.location.hash);
      });
    });
  }

  function initYear() {
    var year = String(new Date().getFullYear());
    $$('[data-year]').forEach(function (el) {
      el.textContent = year;
    });
  }

  function initAbsoluteMeta() {
    /* The site lives under a sub-path whose final address is not hard-coded,
       so canonical / hreflang / Open Graph URLs are written relative in the
       HTML and resolved against the real address here. */
    if (!/^https?:$/.test(window.location.protocol)) return;

    $$('link[rel="canonical"], link[rel="alternate"][hreflang]').forEach(function (link) {
      if (link.href) link.setAttribute('href', link.href);
    });

    $$('meta[property="og:url"], meta[property="og:image"], meta[name="twitter:image"]').forEach(function (meta) {
      try {
        meta.setAttribute('content', new URL(meta.getAttribute('content'), doc.baseURI).href);
      } catch (err) {
        /* Leave the relative value in place. */
      }
    });
  }

  function safely(task) {
    try {
      task();
    } catch (err) {
      if (window.console && console.error) console.error(err);
    }
  }

  function init() {
    [
      initTheme,
      initMenu,
      initHeaderState,
      initContact,
      initReveal,
      initScrollSpy,
      initLangLinks,
      initYear,
      initAbsoluteMeta
    ].forEach(safely);
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})();
