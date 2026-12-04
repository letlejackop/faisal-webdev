/**
 * Settings — store details, currency display, theme, language note and the
 * demo-data reset. Choices apply instantly; the store form has an explicit
 * save because it contains free text that needs validation.
 */

import { CURRENCIES } from '../core/constants.js';
import { fmtCount, fmtDate, fmtMoney, fmtNumber, NOUNS, parseNumber } from '../core/format.js';
import { getState, isStorageHealthy, storageSize, subscribe, updateSettings } from '../core/store.js';
import { $, $$, attr, esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';

export const title = 'الإعدادات';

const THEMES = [
  { id: 'light', label: 'فاتح', hint: 'خلفية بيضاء هادئة', glyph: 'sun' },
  { id: 'dark', label: 'داكن', hint: 'مريح في الإضاءة الخافتة', glyph: 'moon' },
  { id: 'system', label: 'حسب النظام', hint: 'يتبع إعداد جهازك', glyph: 'monitor' },
];

const SAMPLE_AMOUNT = 1234.5;

/* ------------------------------------------------------------------ */
/* Markup                                                              */
/* ------------------------------------------------------------------ */

function row(id, heading, description, body) {
  return `
    <section class="settings__row" aria-labelledby="${id}">
      <div class="settings__intro">
        <h2 class="settings__title" id="${id}">${heading}</h2>
        <p class="settings__desc">${description}</p>
      </div>
      ${body}
    </section>`;
}

function storeCard(settings) {
  return `
    <form class="card settings__card form" data-form="store" novalidate>
      <div class="field">
        <label class="field__label" for="set-name">اسم المتجر</label>
        <input class="input" id="set-name" name="storeName" type="text" value="${esc(settings.storeName)}" maxlength="40" autocomplete="off" aria-describedby="set-name-error">
        <p class="field__error" id="set-name-error" data-error="storeName" role="alert" hidden></p>
      </div>
      <div class="field">
        <label class="field__label" for="set-low">حد تنبيه المخزون المنخفض</label>
        <div class="input-affix input-affix--narrow">
          <input class="input" id="set-low" name="lowStock" type="text" inputmode="numeric" dir="ltr" value="${esc(settings.lowStock)}" autocomplete="off" aria-describedby="set-low-hint set-low-error">
          <span class="input-affix__text">قطعة</span>
        </div>
        <p class="field__hint" id="set-low-hint">يُعدّ المنتج «منخفض المخزون» عندما تصل كميته إلى هذا العدد أو أقل.</p>
        <p class="field__error" id="set-low-error" data-error="lowStock" role="alert" hidden></p>
      </div>
      <div class="form__actions">
        <button type="submit" class="btn btn--primary">حفظ التغييرات</button>
      </div>
    </form>`;
}

function currencyCard(settings) {
  const choices = Object.entries(CURRENCIES)
    .map(([id, currency]) => {
      const [symbol, hint] = currency.label.split(' — ');
      return `
        <label class="choice">
          <input class="choice__input" type="radio" name="currency" value="${id}"${attr('checked', settings.currency === id)}>
          <span class="choice__box">
            <span class="choice__title">${esc(symbol)}</span>
            <span class="choice__hint">${esc(hint)}</span>
          </span>
        </label>`;
    })
    .join('');
  return `
    <div class="card settings__card">
      <fieldset class="choices">
        <legend class="field__label">رمز العملة</legend>
        <div class="choices__grid">${choices}</div>
      </fieldset>
      <label class="switch">
        <input type="checkbox" class="switch__input" name="decimals"${attr('checked', settings.decimals)}>
        <span class="switch__track" aria-hidden="true"></span>
        <span class="switch__text"><span class="switch__title">إظهار الهللات</span><span class="switch__hint">عرض المبالغ بخانتين عشريتين.</span></span>
      </label>
      <p class="preview">
        <span class="preview__label">هكذا تظهر المبالغ في اللوحة</span>
        <output class="preview__value" data-preview>${esc(fmtMoney(SAMPLE_AMOUNT))}</output>
      </p>
    </div>`;
}

function themeCard(settings) {
  const choices = THEMES.map(
    (theme) => `
    <label class="choice choice--theme">
      <input class="choice__input" type="radio" name="theme" value="${theme.id}"${attr('checked', settings.theme === theme.id)}>
      <span class="choice__box">
        <span class="theme-thumb theme-thumb--${theme.id}" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="choice__title">${icon(theme.glyph, { size: 15 })}${theme.label}</span>
        <span class="choice__hint">${theme.hint}</span>
      </span>
    </label>`,
  ).join('');
  return `
    <div class="card settings__card">
      <fieldset class="choices">
        <legend class="field__label">مظهر اللوحة</legend>
        <div class="choices__grid">${choices}</div>
      </fieldset>
    </div>`;
}

function languageCard() {
  return `
    <div class="card settings__card">
      <div class="field">
        <label class="field__label" for="set-lang">لغة الواجهة</label>
        <select class="select" id="set-lang" disabled aria-describedby="set-lang-note">
          <option>العربية (السعودية)</option>
        </select>
      </div>
      <div class="note" id="set-lang-note">
        ${icon('globe', { size: 16 })}
        <div>
          <p>هذه النسخة عربية بالكامل ومبنية من الأساس للاتجاه من اليمين إلى اليسار. تُعرض الأرقام بالصيغة 123 لتطابق الفواتير وملفات Excel.</p>
          <p>إضافة الإنجليزية ممكنة دون إعادة بناء: التنسيق يعتمد خصائص CSS المنطقية، ونصوص الواجهة مفصولة عن منطق البيانات.</p>
        </div>
      </div>
    </div>`;
}

function dataCard(state) {
  const kilobytes = Math.max(1, Math.round((storageSize() * 2) / 1024)); // JS strings are UTF-16: 2 bytes per unit
  return `
    <div class="card settings__card">
      <dl class="kv" data-region="data-stats">
        <div class="kv__row"><dt>الطلبات</dt><dd>${fmtCount(state.orders.length, NOUNS.order)}</dd></div>
        <div class="kv__row"><dt>المنتجات</dt><dd>${fmtCount(state.products.length, NOUNS.product)}</dd></div>
        <div class="kv__row"><dt>العملاء</dt><dd>${fmtCount(state.customers.length, NOUNS.customer)}</dd></div>
        <div class="kv__row"><dt>تاريخ البيانات</dt><dd>حتى ${esc(fmtDate(state.anchor))}</dd></div>
        <div class="kv__row"><dt>التخزين المحلي</dt><dd>${
          isStorageHealthy()
            ? `<span dir="ltr">${fmtNumber(kilobytes)} KB</span> تقريبًا`
            : 'غير متاح — التغييرات مؤقتة حتى إغلاق الصفحة'
        }</dd></div>
      </dl>
      <div class="form__actions form__actions--split">
        <p class="field__hint">تعيد توليد البيانات الأصلية وتحذف كل ما عدّلته.</p>
        <button type="button" class="btn btn--danger-ghost" data-action="reset-demo">${icon('refresh', { size: 16 })}<span>إعادة ضبط بيانات العرض</span></button>
      </div>
    </div>`;
}

export function settingsHtml(state) {
  const { settings } = state;
  return `
    <header class="page-head">
      <div class="page-head__text">
        <h1 class="page-title">الإعدادات</h1>
        <p class="page-sub">تفضيلات المتجر وطريقة عرض اللوحة — تُحفظ في متصفحك فقط.</p>
      </div>
    </header>

    <div class="settings">
      ${row('set-store', 'معلومات المتجر', 'الاسم الظاهر في اللوحة، وحدّ التنبيه الذي تُبنى عليه شارات المخزون.', storeCard(settings))}
      ${row('set-currency', 'العملة والأرقام', 'طريقة كتابة المبالغ في الجداول والبطاقات والتقارير.', currencyCard(settings))}
      ${row('set-theme', 'المظهر', 'اختر المظهر المناسب لعينيك، أو دعه يتبع إعداد النظام تلقائيًا.', themeCard(settings))}
      ${row('set-language', 'اللغة', 'لغة الواجهة واتجاهها.', languageCard())}
      ${row('set-data', 'بيانات العرض', 'هذه لوحة تجريبية: كل البيانات وهمية ومحفوظة محليًا في متصفحك.', dataCard(state))}
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Mount                                                               */
/* ------------------------------------------------------------------ */

export function mount(root) {
  const abort = new AbortController();
  const { signal } = abort;

  function render() {
    root.innerHTML = settingsHtml(getState());
  }

  /** Reflect settings changed elsewhere (e.g. the top-bar theme button) without touching text fields. */
  function syncControls() {
    const { settings } = getState();
    for (const input of $$('input[type="radio"]', root)) input.checked = settings[input.name] === input.value;
    const decimals = $('input[name="decimals"]', root);
    if (decimals) decimals.checked = settings.decimals;
    const preview = $('[data-preview]', root);
    if (preview) preview.textContent = fmtMoney(SAMPLE_AMOUNT);
  }

  function setError(form, name, message) {
    const slot = $(`[data-error="${name}"]`, form);
    slot.textContent = message;
    slot.hidden = !message;
    form.elements[name].setAttribute('aria-invalid', String(Boolean(message)));
  }

  root.addEventListener(
    'submit',
    (event) => {
      const form = event.target.closest('[data-form="store"]');
      if (!form) return;
      event.preventDefault();

      const storeName = form.elements.storeName.value.trim().replace(/\s+/g, ' ');
      const lowStock = parseNumber(form.elements.lowStock.value);
      const nameError = storeName.length < 2 ? 'اكتب اسم المتجر (حرفان على الأقل).' : '';
      const lowError = !Number.isInteger(lowStock) || lowStock < 0 || lowStock > 999 ? 'أدخل عددًا صحيحًا بين 0 و999.' : '';
      setError(form, 'storeName', nameError);
      setError(form, 'lowStock', lowError);
      if (nameError || lowError) {
        form.elements[nameError ? 'storeName' : 'lowStock'].focus();
        return;
      }
      form.elements.storeName.value = storeName;
      form.elements.lowStock.value = String(lowStock);
      updateSettings({ storeName, lowStock });
      toast('تم حفظ إعدادات المتجر.');
    },
    { signal },
  );

  root.addEventListener(
    'change',
    (event) => {
      const input = event.target;
      if (input.name === 'currency' || input.name === 'theme') updateSettings({ [input.name]: input.value });
      else if (input.name === 'decimals') updateSettings({ decimals: input.checked });
    },
    { signal },
  );

  root.addEventListener(
    'input',
    (event) => {
      const form = event.target.closest('[data-form="store"]');
      if (form && event.target.name) setError(form, event.target.name, '');
    },
    { signal },
  );

  // The "reset demo data" button needs no handler here: the shell listens for
  // [data-action="reset-demo"] anywhere in the app (sidebar card and this page).

  const unsubscribe = subscribe((event) => {
    if (event.type === 'reset') render();
    else if (event.type === 'settings' || event.type === 'appearance') syncControls();
  });

  render();

  return () => {
    abort.abort();
    unsubscribe();
  };
}
