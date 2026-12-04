/*!
 * محمصة سَدِيم — عرض تجريبي (علامة خيالية)
 * JavaScript خام بلا مكتبات ولا خطوة بناء.
 * لا يُرسَل أي شيء إلى أي خادم: السلة تُحفظ في localStorage فقط،
 * ونموذج إتمام الطلب ينتهي بحالة نجاح محاكاة دون تخزين بيانات العميل.
 */
(() => {
  'use strict';

  const doc = document;
  const root = doc.documentElement;
  const $ = (sel, ctx = doc) => ctx.querySelector(sel);
  const $$ = (sel, ctx = doc) => Array.from(ctx.querySelectorAll(sel));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isRTL = (root.getAttribute('dir') || '').toLowerCase() === 'rtl';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const CONFIG = Object.freeze({
    vatRate: 0.15,
    freeShippingFrom: 200,
    shippingFee: 19,
    maxQty: 12,
    quarterlyDiscount: 0.1,
    storageKey: 'sadeem-demo-cart-v1',
    currency: 'ر.س',
  });

  /* ───────────── أدوات عامة ───────────── */

  // أرقام غربية دائمًا، بخانتين عشريتين، في كل مكان يظهر فيه سعر.
  const numberFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = value => numberFormat.format(value);
  const money = value => `${fmt(value)} ${CONFIG.currency}`;
  const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
  // الأسعار شاملة الضريبة، فنستخرج الضريبة المتضمَّنة: المبلغ × 15 / 115، بالهللات لتجنّب أخطاء الكسور.
  const VAT_PERCENT = Math.round(CONFIG.vatRate * 100);
  const includedVat = amount => Math.round((Math.round(amount * 100) * VAT_PERCENT) / (100 + VAT_PERCENT)) / 100;
  const weightLabel = grams => (Number(grams) === 1000 ? '1 كجم' : '250 جم');

  function countLabel(n) {
    if (n === 0) return 'لا توجد منتجات';
    if (n === 1) return 'منتج واحد';
    if (n === 2) return 'منتجان';
    const mod = n % 100;
    if (mod >= 3 && mod <= 10) return `${n} منتجات`;
    if (mod >= 11) return `${n} منتجًا`;
    return `${n} منتج`;
  }

  const toWesternDigits = text => text
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06F0));

  // يقبل 05XXXXXXXX، وأيضًا ‎+9665XXXXXXXX‎ و 5XXXXXXXX والأرقام الهندية، ويعيدها بصيغة 05XXXXXXXX.
  // لا نقصّ الأرقام الزائدة: رقم من 11 خانة يبقى كما هو فيرفضه التحقق بدل أن يُقبل ناقصًا.
  function normalizePhone(raw) {
    let digits = toWesternDigits(String(raw)).replace(/\D/g, '');
    if (digits.startsWith('00966')) digits = digits.slice(5);
    else if (digits.startsWith('966') && digits.length > 10) digits = digits.slice(3);
    if (digits.length === 9 && digits.startsWith('5')) digits = `0${digits}`;
    return digits;
  }

  function h(tag, attrs = {}, ...children) {
    const node = doc.createElement(tag);
    Object.entries(attrs).forEach(([name, value]) => {
      if (value === null || value === undefined || value === false) return;
      if (name === 'text') node.textContent = value;
      else node.setAttribute(name, value === true ? '' : String(value));
    });
    children.forEach(child => { if (child) node.append(child); });
    return node;
  }

  function svgUse(symbolId, attrs = {}) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    Object.entries(attrs).forEach(([name, value]) => svg.setAttribute(name, value));
    const use = doc.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#${symbolId}`);
    svg.append(use);
    return svg;
  }

  // يعيد تشغيل حركة CSS قصيرة على عنصر.
  function replay(el, className) {
    if (!el) return;
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);
    el.addEventListener('animationend', () => el.classList.remove(className), { once: true });
  }

  const liveRegion = $('#live');
  let liveTimer = 0;
  function announce(message) {
    if (!liveRegion) return;
    window.clearTimeout(liveTimer);
    liveRegion.textContent = '';
    liveTimer = window.setTimeout(() => { liveRegion.textContent = message; }, 80);
  }

  /* ───────────── الإشعارات ───────────── */

  const toastHost = $('.toasts');
  function toast(message, { actionLabel, onAction, duration = 4200 } = {}) {
    if (!toastHost) return;
    const node = h('div', { class: 'toast' }, h('span', { class: 'toast__msg', text: message }));
    let timer = 0;
    const dismiss = () => {
      window.clearTimeout(timer);
      node.classList.remove('is-in');
      window.setTimeout(() => node.remove(), reducedMotion.matches ? 0 : 320);
    };
    const arm = () => { window.clearTimeout(timer); timer = window.setTimeout(dismiss, duration); };
    const hold = () => window.clearTimeout(timer);

    if (actionLabel && typeof onAction === 'function') {
      const button = h('button', { type: 'button', class: 'toast__action', text: actionLabel });
      button.addEventListener('click', () => { dismiss(); onAction(); });
      node.append(button);
    }
    node.addEventListener('pointerenter', hold);
    node.addEventListener('pointerleave', arm);
    node.addEventListener('focusin', hold);
    node.addEventListener('focusout', arm);

    while (toastHost.children.length >= 2) toastHost.firstElementChild.remove();
    toastHost.append(node);
    void node.offsetWidth;
    node.classList.add('is-in');
    arm();
  }

  /* ───────────── النوافذ (السلة + إتمام الطلب) ─────────────
     حبس التركيز، Esc للإغلاق، تعطيل الخلفية بـ inert، وإعادة التركيز للزر الذي فتحها. */

  const overlay = (() => {
    const backdrop = $('.backdrop');
    const background = $$('[data-inert-root]');
    const FOCUSABLE = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled]):not([type="hidden"])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');
    let active = null;

    const duration = () => (reducedMotion.matches ? 0 : 400);

    function focusables(container) {
      return $$(FOCUSABLE, container).filter(node => {
        if (node.closest('[hidden]') || !node.getClientRects().length) return false;
        if (node.type === 'radio' && !node.checked) {
          // مجموعة الراديو محطة Tab واحدة: المحدَّد، أو الأول إن لم يُحدَّد شيء.
          const group = $$(`input[type="radio"][name="${node.name}"]`, container);
          return group.some(radio => radio.checked) ? false : group[0] === node;
        }
        return true;
      });
    }

    function setBackgroundDisabled(disabled) {
      background.forEach(node => {
        if (disabled) node.setAttribute('inert', '');
        else node.removeAttribute('inert');
      });
      root.classList.toggle('is-locked', disabled);
    }

    function close({ restoreFocus = true } = {}) {
      if (!active) return;
      const { el, opener } = active;
      active = null;
      el.classList.remove('is-open');
      if (backdrop) backdrop.classList.remove('is-open');
      setBackgroundDisabled(false);
      if (restoreFocus && opener && doc.contains(opener) && typeof opener.focus === 'function') {
        opener.focus({ preventScroll: true });
      }
      window.setTimeout(() => {
        if (active && active.el === el) return; // أُعيد فتحها قبل انتهاء الحركة
        el.hidden = true;
        if (!active && backdrop) backdrop.hidden = true;
      }, duration());
    }

    function open(el, { opener = doc.activeElement, focus = null } = {}) {
      if (!el) return;
      if (active && active.el === el) return;
      if (active) close({ restoreFocus: false });
      active = { el, opener };
      el.hidden = false;
      if (backdrop) backdrop.hidden = false;
      void el.offsetWidth; // لتبدأ حركة الدخول من الحالة المغلقة
      el.classList.add('is-open');
      if (backdrop) backdrop.classList.add('is-open');
      const target = focus || focusables(el)[0] || el;
      target.focus({ preventScroll: true });
      setBackgroundDisabled(true);
    }

    doc.addEventListener('keydown', event => {
      if (!active) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables(active.el);
      if (!items.length) {
        event.preventDefault();
        active.el.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = doc.activeElement;
      const outside = !active.el.contains(current);
      if (event.shiftKey && (current === first || current === active.el || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    });

    doc.addEventListener('click', event => {
      if (!active) return;
      if (event.target === backdrop || event.target.closest('[data-close]')) close();
    });

    return {
      open,
      close,
      isOpen: el => Boolean(active) && active.el === el,
      get hasActive() { return Boolean(active); },
    };
  })();

  /* ───────────── الكتالوج (مصدره بطاقات المنتجات في HTML) ───────────── */

  const catalog = new Map();
  $$('.product').forEach(card => {
    const { id, name, origin } = card.dataset;
    const prices = { 250: Number(card.dataset.p250), 1000: Number(card.dataset.p1000) };
    if (!id || !Number.isFinite(prices[250]) || !Number.isFinite(prices[1000])) return;
    catalog.set(id, {
      id,
      name,
      origin,
      prices,
      bag: card.style.getPropertyValue('--bag').trim(),
      tint: card.style.getPropertyValue('--tint').trim(),
    });
  });

  /* ───────────── السلة ───────────── */

  const storage = {
    load() {
      try {
        return JSON.parse(window.localStorage.getItem(CONFIG.storageKey) || '[]');
      } catch {
        return [];
      }
    },
    save(items) {
      try {
        window.localStorage.setItem(CONFIG.storageKey, JSON.stringify(items));
      } catch {
        /* وضع التصفح الخاص أو امتلاء المساحة: تبقى السلة في الذاكرة لهذه الجلسة فقط */
      }
    },
  };

  const cart = (() => {
    const els = {
      drawer: $('#cart-drawer'),
      list: $('[data-cart-list]'),
      empty: $('[data-cart-empty]'),
      foot: $('[data-cart-foot]'),
      ship: $('[data-ship]'),
      shipText: $('[data-ship-text]'),
      shipBar: $('[data-ship-bar]'),
      subtotal: $('[data-subtotal]'),
      shipFee: $('[data-ship-fee]'),
      vat: $('[data-vat]'),
      total: $('[data-total]'),
      countText: $('[data-cart-count-text]'),
      badges: $$('[data-cart-count]'),
      openers: $$('[data-cart-open]'),
      checkout: $('[data-checkout]'),
    };

    const keyOf = (id, w) => `${id}:${w}`;

    // لا نثق بما في localStorage: نتحقق من كل عنصر مقابل الكتالوج.
    function sanitize(raw) {
      const merged = new Map();
      if (!Array.isArray(raw)) return [];
      raw.forEach(entry => {
        if (!entry || typeof entry !== 'object') return;
        const id = String(entry.id);
        const w = Number(entry.w);
        const qty = Math.floor(Number(entry.qty));
        const product = catalog.get(id);
        if (!product || !(w === 250 || w === 1000) || !Number.isFinite(qty) || qty < 1) return;
        const key = keyOf(id, w);
        const previous = merged.get(key);
        merged.set(key, { id, w, qty: Math.min(CONFIG.maxQty, (previous ? previous.qty : 0) + qty) });
      });
      return Array.from(merged.values());
    }

    let items = sanitize(storage.load());

    function totals() {
      let subtotal = 0;
      let count = 0;
      items.forEach(item => {
        subtotal += catalog.get(item.id).prices[item.w] * item.qty;
        count += item.qty;
      });
      subtotal = round2(subtotal);
      // أسعار الكتالوج نهائية شاملة الضريبة: الإجمالي = المجموع، والضريبة سطر معلوماتي منه.
      return { subtotal, vat: includedVat(subtotal), total: subtotal, count };
    }

    function renderItem(item) {
      const product = catalog.get(item.id);
      const unit = product.prices[item.w];
      const label = `${product.name} (${weightLabel(item.w)})`;

      const thumb = h('span', { class: 'cart-item__thumb', 'aria-hidden': 'true' }, svgUse('bag', { viewBox: '0 0 200 250' }));
      if (product.bag) thumb.style.setProperty('--bag', product.bag);
      if (product.tint) thumb.style.setProperty('--tint', product.tint);

      const qty = h('div', { class: 'qty', role: 'group', 'aria-label': `كمية ${label}` },
        h('button', { type: 'button', class: 'qty__btn', 'data-act': 'dec', 'aria-label': item.qty > 1 ? `إنقاص كمية ${label}` : `حذف ${label} من السلة` }, svgUse('i-minus', { class: 'icon' })),
        h('span', { class: 'qty__val', text: String(item.qty) }),
        h('button', { type: 'button', class: 'qty__btn', 'data-act': 'inc', 'aria-label': `زيادة كمية ${label}` }, svgUse('i-plus', { class: 'icon' })),
      );

      return h('li', { class: 'cart-item', 'data-key': keyOf(item.id, item.w) },
        thumb,
        h('div', { class: 'cart-item__body' },
          h('p', { class: 'cart-item__name', text: product.name }),
          h('p', { class: 'cart-item__meta', text: `${weightLabel(item.w)} · ${money(unit)}` }),
          qty,
        ),
        h('div', { class: 'cart-item__end' },
          h('p', { class: 'cart-item__total', text: money(round2(unit * item.qty)) }),
          h('button', { type: 'button', class: 'cart-item__remove', 'data-act': 'remove', 'aria-label': `حذف ${label} من السلة`, text: 'حذف' }),
        ),
      );
    }

    function render() {
      const t = totals();
      const isEmpty = items.length === 0;

      els.badges.forEach(badge => {
        badge.textContent = String(t.count);
        badge.classList.toggle('is-empty', t.count === 0);
      });
      els.openers.forEach(button => {
        button.setAttribute('aria-label', t.count ? `افتح السلة — ${countLabel(t.count)}` : 'افتح السلة — فارغة');
      });
      if (els.countText) els.countText.textContent = t.count ? `(${t.count})` : '';

      if (els.list) {
        els.list.replaceChildren(...items.map(renderItem));
        els.list.hidden = isEmpty;
      }
      if (els.empty) els.empty.hidden = !isEmpty;
      if (els.foot) els.foot.hidden = isEmpty;
      if (els.ship) els.ship.hidden = isEmpty;

      if (els.subtotal) els.subtotal.textContent = money(t.subtotal);
      if (els.shipFee) els.shipFee.textContent = t.subtotal >= CONFIG.freeShippingFrom ? 'مجانًا' : 'يُحدَّد حسب طريقة الاستلام';
      if (els.vat) els.vat.textContent = money(t.vat);
      if (els.total) els.total.textContent = money(t.total);

      const remaining = round2(CONFIG.freeShippingFrom - t.subtotal);
      if (els.shipBar) els.shipBar.style.setProperty('--v', `${Math.min(100, Math.round((t.subtotal / CONFIG.freeShippingFrom) * 100))}%`);
      if (els.shipText) {
        els.shipText.textContent = remaining > 0
          ? `باقي ${money(remaining)} وتحصل على توصيل مجاني`
          : 'مبروك! طلبك مؤهّل للتوصيل المجاني';
      }
      if (els.checkout) els.checkout.disabled = isEmpty;
    }

    function commit() {
      storage.save(items);
      render();
    }

    function add(id, w, qty = 1) {
      const product = catalog.get(id);
      if (!product || !(w === 250 || w === 1000)) return false;
      const existing = items.find(item => item.id === id && item.w === w);
      if (existing) {
        if (existing.qty >= CONFIG.maxQty) return false;
        existing.qty = Math.min(CONFIG.maxQty, existing.qty + qty);
      } else {
        items.push({ id, w, qty: Math.min(CONFIG.maxQty, qty) });
      }
      commit();
      els.badges.forEach(badge => replay(badge, 'is-bump'));
      return true;
    }

    function clear() {
      items = [];
      commit();
    }

    function open(opener) {
      if (!els.drawer) return;
      overlay.open(els.drawer, { opener: opener || els.openers[0] });
    }

    if (els.list) {
      els.list.addEventListener('click', event => {
        const button = event.target.closest('button[data-act]');
        if (!button) return;
        const row = button.closest('[data-key]');
        const key = row ? row.dataset.key : '';
        const item = items.find(entry => keyOf(entry.id, entry.w) === key);
        if (!item) return;
        const product = catalog.get(item.id);
        const label = `${product.name} (${weightLabel(item.w)})`;
        const action = button.dataset.act;
        let removed = false;

        if (action === 'inc') {
          if (item.qty >= CONFIG.maxQty) {
            toast(`الحد الأقصى ${CONFIG.maxQty} كيسًا من كل محصول ووزن في الطلب.`);
            return;
          }
          item.qty += 1;
        } else if (action === 'dec' && item.qty > 1) {
          item.qty -= 1;
        } else {
          items = items.filter(entry => entry !== item);
          removed = true;
        }
        commit();

        // إعادة الرسم تستبدل الأزرار، فنعيد التركيز إلى مكانه المنطقي.
        const t = totals();
        if (removed) {
          announce(`حُذف ${label} من السلة. ${items.length ? `الإجمالي ${money(t.total)}.` : 'السلة فارغة الآن.'}`);
          const next = $('[data-act="remove"]', els.list) || $('.btn', els.empty) || els.drawer;
          next.focus({ preventScroll: true });
        } else {
          announce(`${label}: الكمية ${item.qty}. الإجمالي ${money(t.total)}.`);
          const same = $(`[data-key="${key}"] [data-act="${action}"]`, els.list);
          if (same) same.focus({ preventScroll: true });
        }
      });
    }

    els.openers.forEach(button => button.addEventListener('click', () => open(button)));

    // مزامنة السلة إذا تغيّرت من تبويب آخر.
    window.addEventListener('storage', event => {
      if (event.key !== CONFIG.storageKey) return;
      items = sanitize(storage.load());
      render();
    });

    render();

    return {
      add,
      clear,
      open,
      totals,
      get isEmpty() { return items.length === 0; },
      get checkoutButton() { return els.checkout; },
      get opener() { return els.openers[0] || null; },
    };
  })();

  /* ───────────── بطاقات المنتجات + التصفية ───────────── */

  function initProducts() {
    $$('.product').forEach(card => {
      const product = catalog.get(card.dataset.id);
      if (!product) return;
      const priceEl = $('[data-price]', card);
      const radios = $$('input[type="radio"]', card);
      const addBtn = $('[data-add]', card);
      const addLabel = $('[data-add-label]', card);
      const defaultLabel = addLabel ? addLabel.textContent : '';
      let resetTimer = 0;

      const selectedWeight = () => Number((radios.find(radio => radio.checked) || radios[0] || { value: 250 }).value);
      const paintPrice = animate => {
        if (!priceEl) return;
        const next = fmt(product.prices[selectedWeight()]);
        if (priceEl.textContent !== next) priceEl.textContent = next; // لا نوقظ aria-live بلا تغيير فعلي
        if (animate) replay(priceEl, 'is-flip');
      };

      radios.forEach(radio => radio.addEventListener('change', () => paintPrice(true)));
      paintPrice(false);

      if (!addBtn) return;
      addBtn.addEventListener('click', () => {
        const weight = selectedWeight();
        if (!cart.add(product.id, weight)) {
          toast(`وصلت الحد الأقصى (${CONFIG.maxQty} كيسًا) من «${product.name}» بوزن ${weightLabel(weight)} في الطلب الواحد.`);
          return;
        }
        addBtn.classList.add('is-added');
        if (addLabel) addLabel.textContent = 'أُضيف إلى السلة';
        window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => {
          addBtn.classList.remove('is-added');
          if (addLabel) addLabel.textContent = defaultLabel;
        }, 1700);
        toast(`أُضيف «${product.name}» (${weightLabel(weight)}) إلى سلّتك.`, {
          actionLabel: 'عرض السلة',
          onAction: () => cart.open(),
        });
      });
    });

    const filters = $$('[data-filter]');
    const cards = $$('.product');
    const emptyNote = $('[data-filter-empty]');
    filters.forEach(button => {
      button.addEventListener('click', () => {
        const value = button.dataset.filter;
        filters.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
        let shown = 0;
        cards.forEach(card => {
          const match = value === 'all' || (card.dataset.brew || '').split(/\s+/).includes(value);
          card.hidden = !match;
          if (match) {
            shown += 1;
            card.classList.add('is-in');
          }
        });
        if (emptyNote) emptyNote.hidden = shown > 0;
        announce(shown ? `يُعرض ${shown} من ${cards.length} محاصيل.` : 'لا توجد محاصيل ضمن هذه التصفية.');
      });
    });
  }

  /* ───────────── إتمام الطلب ───────────── */

  function initCheckout() {
    const modal = $('#checkout-modal');
    const form = modal ? $('[data-checkout-form]', modal) : null;
    if (!modal || !form) return;

    const views = { form: $('[data-view="form"]', modal), success: $('[data-view="success"]', modal) };
    const controls = {
      fullname: form.elements.namedItem('fullname'),
      phone: form.elements.namedItem('phone'),
      city: form.elements.namedItem('city'),
    };
    const deliveryGroup = $('[data-delivery-group]', form);
    const deliveryRadios = $$('input[name="delivery"]', form);
    const errorEls = {
      fullname: $('#co-name-err'),
      phone: $('#co-phone-err'),
      city: $('#co-city-err'),
      delivery: $('#co-delivery-err'),
    };
    const sum = {
      count: $('[data-sum-count]', modal),
      subtotal: $('[data-sum-subtotal]', modal),
      vat: $('[data-sum-vat]', modal),
      ship: $('[data-sum-ship]', modal),
      total: $('[data-sum-total]', modal),
    };
    const submitBtn = $('[data-submit]', form);
    const submitLabel = $('[data-submit-label]', form);
    const submitText = submitLabel.textContent;
    const title = $('#checkout-title');
    const successTitle = $('#success-title');
    let busy = false;
    let busyTimer = 0;

    const BRANCH_CITIES = ['الرياض', 'جدة', 'الخبر'];
    const deliveryValue = () => (deliveryRadios.find(radio => radio.checked) || { value: '' }).value;
    const values = () => ({
      fullname: controls.fullname.value.trim().replace(/\s+/g, ' '),
      phone: normalizePhone(controls.phone.value),
      city: controls.city.value,
      delivery: deliveryValue(),
    });

    const rules = {
      fullname: value => (value.length >= 3 && /\p{L}/u.test(value) ? '' : 'اكتب اسمك الكامل (3 أحرف على الأقل).'),
      phone: value => (/^05\d{8}$/.test(value) ? '' : 'اكتب رقم جوال سعوديًّا صحيحًا: 10 أرقام تبدأ بـ 05.'),
      city: value => (value ? '' : 'اختر مدينتك من القائمة.'),
      delivery: value => {
        if (!value) return 'اختر طريقة الاستلام.';
        const city = values().city;
        if (value === 'pickup' && city && !BRANCH_CITIES.includes(city)) return 'الاستلام متاح من فروعنا في الرياض وجدة والخبر فقط. اختر التوصيل للباب.';
        return '';
      },
    };

    function setError(name, message) {
      const target = name === 'delivery' ? deliveryGroup : controls[name];
      errorEls[name].textContent = message;
      if (message) target.setAttribute('aria-invalid', 'true');
      else target.removeAttribute('aria-invalid');
    }

    function validateField(name) {
      const message = rules[name](values()[name]);
      setError(name, message);
      return !message;
    }

    function quote() {
      const t = cart.totals();
      const method = deliveryValue();
      const fee = method === 'delivery' && t.subtotal < CONFIG.freeShippingFrom ? CONFIG.shippingFee : 0;
      const grand = round2(t.total + fee);
      return { ...t, method, fee, grand, vat: includedVat(grand) };
    }

    function updateSummary() {
      const q = quote();
      sum.count.textContent = `(${countLabel(q.count)})`;
      sum.subtotal.textContent = money(q.subtotal);
      sum.vat.textContent = money(q.vat);
      sum.ship.textContent = !q.method ? 'يُحدَّد حسب طريقة الاستلام' : (q.fee ? money(q.fee) : 'مجانًا');
      sum.total.textContent = money(q.grand);
    }

    function setBusy(state) {
      busy = state;
      submitBtn.classList.toggle('is-loading', state);
      if (state) submitBtn.setAttribute('aria-disabled', 'true');
      else submitBtn.removeAttribute('aria-disabled');
      submitLabel.textContent = state ? 'جارٍ تأكيد الطلب…' : submitText;
    }

    // رقم طلب عشوائي للعرض فقط، مثل SDM-261204-4821.
    function orderNumber() {
      const now = new Date();
      const pad = value => String(value).padStart(2, '0');
      let random;
      try {
        random = window.crypto.getRandomValues(new Uint32Array(1))[0];
      } catch {
        random = Math.floor(Math.random() * 1e9);
      }
      return `SDM-${pad(now.getFullYear() % 100)}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${String(random % 10000).padStart(4, '0')}`;
    }

    function complete() {
      if (!overlay.isOpen(modal)) {
        setBusy(false);
        return;
      }
      const data = values();
      const q = quote();
      const where = q.method === 'pickup' ? `استلام من فرع ${data.city}` : `توصيل إلى ${data.city}`;
      $('[data-order-greeting]', modal).textContent = `شكرًا يا ${data.fullname}! في المتجر الحقيقي يبدأ تجهيز طلبك من هذه اللحظة.`;
      $('[data-order-no]', modal).textContent = orderNumber();
      $('[data-order-summary]', modal).textContent = `${countLabel(q.count)} · ${where} · الإجمالي ${money(q.grand)}`;

      cart.clear();
      form.reset(); // لا نُبقي بيانات العميل في الصفحة بعد انتهاء العرض
      setBusy(false);
      views.form.hidden = true;
      views.success.hidden = false;
      modal.setAttribute('aria-labelledby', 'success-title');
      $('.modal__panel', modal).scrollTop = 0;
      successTitle.focus({ preventScroll: true });
    }

    function open(opener) {
      window.clearTimeout(busyTimer);
      setBusy(false);
      form.reset();
      Object.keys(rules).forEach(name => setError(name, ''));
      views.form.hidden = false;
      views.success.hidden = true;
      modal.setAttribute('aria-labelledby', 'checkout-title');
      updateSummary();
      // على شاشات اللمس نركّز على العنوان حتى لا تقفز لوحة المفاتيح فور الفتح.
      const finePointer = window.matchMedia('(pointer: fine)').matches;
      overlay.open(modal, { opener, focus: finePointer ? controls.fullname : title });
    }

    controls.phone.addEventListener('input', () => {
      const cleaned = normalizePhone(controls.phone.value);
      if (cleaned !== controls.phone.value) controls.phone.value = cleaned;
    });

    Object.keys(controls).forEach(name => {
      const control = controls[name];
      control.addEventListener('blur', () => {
        if (control.value.trim() || control.getAttribute('aria-invalid') === 'true') validateField(name);
      });
      const recheck = () => {
        if (control.getAttribute('aria-invalid') === 'true') validateField(name);
      };
      control.addEventListener('input', recheck);
      control.addEventListener('change', recheck);
    });

    // تغيير المدينة بعد اختيار الاستلام: نعيد التحقق لنُظهر أو نُخفي تنبيه الفروع فورًا.
    controls.city.addEventListener('change', () => {
      if (deliveryValue() === 'pickup') validateField('delivery');
    });

    deliveryRadios.forEach(radio => radio.addEventListener('change', () => {
      validateField('delivery');
      updateSummary();
    }));

    form.addEventListener('submit', event => {
      event.preventDefault();
      if (busy) return;
      const invalid = Object.keys(rules).filter(name => !validateField(name));
      if (invalid.length) {
        const n = invalid.length;
        announce(`تعذّر تأكيد الطلب: ${n === 1 ? 'حقل واحد يحتاج' : n === 2 ? 'حقلان يحتاجان' : `${n} حقول تحتاج`} إلى تصحيح.`);
        const first = invalid[0];
        (first === 'delivery' ? deliveryRadios[0] : controls[first]).focus();
        return;
      }
      if (cart.isEmpty) {
        overlay.close();
        return;
      }
      setBusy(true);
      busyTimer = window.setTimeout(complete, reducedMotion.matches ? 250 : 950);
    });

    const trigger = cart.checkoutButton;
    if (trigger) {
      trigger.addEventListener('click', () => {
        if (cart.isEmpty) return;
        open(cart.opener); // بعد الإغلاق يعود التركيز إلى زر السلة في الترويسة
      });
    }
  }

  /* ───────────── الترويسة: القائمة، الظل عند التمرير، الرابط النشط ───────────── */

  function initHeader() {
    const header = $('.site-header');
    const toggle = $('[data-nav-toggle]');
    const nav = $('#site-nav');
    if (!header || !nav) return;

    if (toggle) {
      const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
      const setOpen = open => {
        nav.classList.toggle('is-open', open);
        toggle.setAttribute('aria-expanded', String(open));
      };
      toggle.addEventListener('click', () => setOpen(!isOpen()));
      nav.addEventListener('click', event => {
        if (event.target.closest('a')) setOpen(false);
      });
      doc.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !isOpen() || overlay.hasActive) return;
        setOpen(false);
        toggle.focus();
      });
      doc.addEventListener('click', event => {
        if (isOpen() && !header.contains(event.target)) setOpen(false);
      });
      const wide = window.matchMedia('(min-width: 60rem)');
      const onWide = event => { if (event.matches) setOpen(false); };
      if (wide.addEventListener) wide.addEventListener('change', onWide);
    }

    if (!('IntersectionObserver' in window)) return;

    const sentinel = $('.top-sentinel');
    if (sentinel) {
      new IntersectionObserver(entries => {
        header.classList.toggle('is-stuck', !entries[0].isIntersecting);
      }).observe(sentinel);
    }

    const linkBySection = new Map();
    $$('a[href^="#"]', nav).forEach(link => {
      const section = doc.getElementById(link.getAttribute('href').slice(1));
      if (section) linkBySection.set(section, link);
    });
    if (linkBySection.size) {
      const spy = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          const link = linkBySection.get(entry.target);
          if (entry.isIntersecting) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
        });
      }, { rootMargin: '-45% 0px -54% 0px' });
      linkBySection.forEach((link, section) => spy.observe(section));
    }
  }

  /* ───────────── الظهور عند التمرير ───────────── */

  function initReveal() {
    const items = $$('.reveal');
    if (!items.length) return;
    if (!('IntersectionObserver' in window) || reducedMotion.matches) return; // يبقى كل شيء ظاهرًا
    root.classList.add('has-reveal');
    const observer = new IntersectionObserver((entries, self) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        self.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    items.forEach(item => observer.observe(item));
  }

  /* ───────────── الاشتراكات: شهري / كل 3 أشهر ───────────── */

  function initPlans() {
    const radios = $$('input[name="billing"]');
    const plans = $$('[data-plan]');
    if (!radios.length || !plans.length) return;

    const paint = animate => {
      const quarterly = (radios.find(radio => radio.checked) || { value: 'monthly' }).value === 'quarterly';
      plans.forEach(plan => {
        const monthly = Number(plan.dataset.monthly);
        const priceEl = $('[data-plan-price]', plan);
        const noteEl = $('[data-plan-note]', plan);
        if (!Number.isFinite(monthly) || !priceEl) return;
        const perMonth = quarterly ? Math.round(monthly * (1 - CONFIG.quarterlyDiscount)) : monthly;
        priceEl.textContent = fmt(perMonth);
        if (noteEl) {
          noteEl.textContent = quarterly
            ? `تُدفع ${money(perMonth * 3)} كل 3 أشهر — توفّر ${money((monthly - perMonth) * 3)}.`
            : 'تُدفع شهريًا، وتوقفها متى شئت.';
        }
        if (animate) replay(priceEl, 'is-flip');
      });
      if (animate) announce(quarterly ? 'تُعرض الأسعار الآن بالدفع كل 3 أشهر مع خصم 10%.' : 'تُعرض الأسعار الآن بالدفع الشهري.');
    };

    radios.forEach(radio => radio.addEventListener('change', () => paint(true)));
    paint(false);
  }

  /* ───────────── دليل التحضير: تبويبات ARIA ───────────── */

  function initTabs() {
    $$('[data-tabs]').forEach(wrapper => {
      const tabs = $$('[role="tab"]', wrapper);
      const panels = tabs.map(tab => doc.getElementById(tab.getAttribute('aria-controls')));
      if (!tabs.length) return;

      const select = (index, moveFocus) => {
        tabs.forEach((tab, i) => {
          const selected = i === index;
          tab.setAttribute('aria-selected', String(selected));
          tab.tabIndex = selected ? 0 : -1;
          if (panels[i]) panels[i].hidden = !selected;
        });
        if (moveFocus) tabs[index].focus();
      };

      // في الواجهة العربية التبويب «التالي» يقع يسارًا، فنعكس الأسهم.
      const nextKey = isRTL ? 'ArrowLeft' : 'ArrowRight';
      const prevKey = isRTL ? 'ArrowRight' : 'ArrowLeft';

      tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => select(i, false));
        tab.addEventListener('keydown', event => {
          let target = -1;
          if (event.key === nextKey) target = (i + 1) % tabs.length;
          else if (event.key === prevKey) target = (i - 1 + tabs.length) % tabs.length;
          else if (event.key === 'Home') target = 0;
          else if (event.key === 'End') target = tabs.length - 1;
          if (target < 0) return;
          event.preventDefault();
          select(target, true);
        });
      });

      select(Math.max(0, tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true')), false);
    });
  }

  /* ───────────── الأسئلة الشائعة: أكورديون ───────────── */

  function initFaq() {
    const buttons = $$('.faq__btn');
    if (!buttons.length) return;
    buttons.forEach((button, index) => {
      const item = button.closest('.faq__item');
      const set = open => {
        button.setAttribute('aria-expanded', String(open));
        if (item) item.classList.toggle('is-open', open);
      };
      set(index === 0);
      button.addEventListener('click', () => set(button.getAttribute('aria-expanded') !== 'true'));
    });
    root.classList.add('has-accordion');
  }

  /* ───────────── الفروع: مفتوح / مغلق بتوقيت الرياض ───────────── */

  function initBranches() {
    const branches = $$('.branch[data-hours]');
    if (!branches.length) return;
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const parseRange = text => {
      const match = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(text || '');
      return match ? [Number(match[1]) * 60 + Number(match[2]), Number(match[3]) * 60 + Number(match[4])] : null;
    };
    const clock = minutes => {
      const hours = Math.floor(minutes / 60) % 24;
      return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hours < 12 ? 'ص' : 'م'}`;
    };
    const riyadhNow = () => {
      try {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Riyadh', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(new Date());
        const pick = type => (parts.find(part => part.type === type) || {}).value;
        const day = DAYS.indexOf(pick('weekday'));
        const minutes = (Number(pick('hour')) % 24) * 60 + Number(pick('minute'));
        return day < 0 || !Number.isFinite(minutes) ? null : { day, minutes };
      } catch {
        return null;
      }
    };

    const paint = () => {
      const now = riyadhNow();
      branches.forEach(branch => {
        const status = $('[data-status]', branch);
        const regular = parseRange(branch.dataset.hours);
        if (!status || !regular || !now) return;
        const friday = parseRange(branch.dataset.hoursFri) || regular;
        const hoursFor = day => (day === 5 ? friday : regular);
        const [opens, closes] = hoursFor(now.day);
        const isOpen = now.minutes >= opens && now.minutes < closes;
        status.classList.toggle('is-open', isOpen);
        status.classList.toggle('is-closed', !isOpen);
        if (isOpen) {
          status.textContent = `مفتوح الآن · يغلق ${clock(closes)}`;
        } else {
          const nextOpens = now.minutes < opens ? opens : hoursFor((now.day + 1) % 7)[0];
          status.textContent = `مغلق الآن · يفتح ${clock(nextOpens)}`;
        }
      });
    };

    paint();
    window.setInterval(paint, 60000);
  }

  /* ───────────── النشرة البريدية ───────────── */

  function initNewsletter() {
    const form = $('[data-newsletter]');
    if (!form) return;
    const input = $('input[type="email"]', form);
    const message = $('[data-newsletter-msg]', form);
    if (!input || !message) return;

    const setMessage = (text, state) => {
      message.textContent = text;
      if (state) message.dataset.state = state;
      else delete message.dataset.state;
    };

    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
        input.setAttribute('aria-invalid', 'true');
        setMessage(value ? 'تأكد من كتابة البريد بصيغة صحيحة، مثل name@example.com' : 'اكتب بريدك الإلكتروني أولًا.', 'error');
        input.focus();
        return;
      }
      input.removeAttribute('aria-invalid');
      form.reset();
      setMessage('تمّ! هذا عرض تجريبي، فلم نحفظ بريدك ولن يصلك شيء.', 'success');
    });

    input.addEventListener('input', () => {
      if (input.getAttribute('aria-invalid') !== 'true') return;
      input.removeAttribute('aria-invalid');
      setMessage('', '');
    });
  }

  /* ───────────── روابط العرض غير المفعّلة ───────────── */

  function initDemoLinks() {
    doc.addEventListener('click', event => {
      const el = event.target.closest('[data-demo]');
      if (!el) return;
      event.preventDefault();
      toast(el.dataset.demo || 'رابط تجريبي — هذه الصفحة نموذج عرض وليست متجرًا حقيقيًا.');
    });
  }

  /* ───────────── زر إيقاف الحركة المستمرة (الشريط المتحرك وحركة الرسمة) ───────────── */

  function initMotionToggle() {
    const button = $('[data-motion-toggle]');
    if (!button) return;
    button.addEventListener('click', () => {
      const paused = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(paused));
      root.classList.toggle('motion-paused', paused);
      announce(paused ? 'أُوقفت الحركة المستمرة.' : 'عادت الحركة.');
    });
  }

  /* ───────────── حركة خفيفة لرسمة الواجهة مع المؤشر ───────────── */

  function initHeroParallax() {
    const hero = $('.hero');
    const art = $('.hero-art');
    if (!hero || !art || reducedMotion.matches) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0;
    hero.addEventListener('pointermove', event => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const rect = hero.getBoundingClientRect();
        art.style.setProperty('--px', ((event.clientX - rect.left) / rect.width - 0.5).toFixed(3));
        art.style.setProperty('--py', ((event.clientY - rect.top) / rect.height - 0.5).toFixed(3));
      });
    });
    hero.addEventListener('pointerleave', () => {
      art.style.setProperty('--px', '0');
      art.style.setProperty('--py', '0');
    });
  }

  /* ───────────── التشغيل ───────────── */

  // كل وحدة مستقلة: خطأ في واحدة لا يعطّل بقية الصفحة.
  [
    initHeader,
    initReveal,
    initProducts,
    initCheckout,
    initPlans,
    initTabs,
    initFaq,
    initBranches,
    initNewsletter,
    initDemoLinks,
    initMotionToggle,
    initHeroParallax,
  ].forEach(init => {
    try {
      init();
    } catch (error) {
      console.error(`[sadeem-demo] ${init.name}:`, error);
    }
  });
})();
