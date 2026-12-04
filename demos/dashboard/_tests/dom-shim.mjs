/**
 * A deliberately small DOM for headless smoke tests — just enough of the
 * browser API for this app to boot and be clicked through in Node, with no
 * dependencies. It is NOT a general-purpose DOM: it implements the subset the
 * dashboard uses (innerHTML parsing, a CSS-selector subset, event bubbling
 * and capture, focus, form controls, hash routing).
 *
 * Used by _tests/ui-smoke.mjs. Layout does not exist here: every element
 * reports a fixed size, which is all the chart code needs.
 */

const VOID = new Set(['input', 'br', 'hr', 'img', 'meta', 'link']);
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (text) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);
const encode = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* ------------------------------------------------------------------ */
/* Selectors: tag, #id, .class, [attr], [attr="v"], :not(simple),      */
/* descendant and child combinators, comma lists.                      */
/* ------------------------------------------------------------------ */

function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '[' || char === '(') {
      depth++;
    } else if (char === ']' || char === ')') {
      depth--;
    }
    if (!quote && depth === 0 && separator.test(char)) {
      if (current) parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function parseCompound(source) {
  const compound = { tag: null, id: null, classes: [], attrs: [], nots: [] };
  let rest = source;
  const take = (pattern) => {
    const match = pattern.exec(rest);
    if (match) rest = rest.slice(match[0].length);
    return match;
  };
  let match;
  while (rest) {
    if ((match = take(/^([a-zA-Z][\w-]*|\*)/))) compound.tag = match[1] === '*' ? null : match[1].toUpperCase();
    else if ((match = take(/^#([\w-]+)/))) compound.id = match[1];
    else if ((match = take(/^\.([\w-]+)/))) compound.classes.push(match[1]);
    else if ((match = take(/^\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/))) {
      compound.attrs.push({ name: match[1], value: match[2] ?? match[3] ?? match[4] ?? null });
    } else if ((match = take(/^:not\(((?:[^()]|\([^()]*\))*)\)/))) compound.nots.push(parseCompound(match[1]));
    else throw new Error(`dom-shim: unsupported selector "${source}"`);
  }
  return compound;
}

const selectorCache = new Map();
function parseSelector(selector) {
  if (!selectorCache.has(selector)) {
    selectorCache.set(
      selector,
      splitTopLevel(selector, /,/).map((complex) => {
        // "a > b" → compounds [a, b] with a child flag on b
        const tokens = splitTopLevel(complex.replace(/\s*>\s*/g, ' > ').trim(), /\s/);
        const steps = [];
        let child = false;
        for (const token of tokens) {
          if (token === '>') child = true;
          else {
            steps.push({ compound: parseCompound(token), child });
            child = false;
          }
        }
        return steps;
      }),
    );
  }
  return selectorCache.get(selector);
}

function matchesCompound(el, c) {
  if (c.tag && el.tagName !== c.tag) return false;
  if (c.id && el.id !== c.id) return false;
  for (const name of c.classes) if (!el.classList.contains(name)) return false;
  for (const { name, value } of c.attrs) {
    if (!el.hasAttribute(name)) return false;
    if (value !== null && el.getAttribute(name) !== value) return false;
  }
  for (const not of c.nots) if (matchesCompound(el, not)) return false;
  return true;
}

function matchesSteps(el, steps, index = steps.length - 1) {
  if (!matchesCompound(el, steps[index].compound)) return false;
  if (index === 0) return true;
  let parent = el.parentNode;
  if (steps[index].child) return parent instanceof Element && matchesSteps(parent, steps, index - 1);
  for (; parent instanceof Element; parent = parent.parentNode) {
    if (matchesSteps(parent, steps, index - 1)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Nodes                                                               */
/* ------------------------------------------------------------------ */

class Node {
  constructor() {
    this.parentNode = null;
    this.childNodes = [];
    this.listeners = [];
  }

  get isConnected() {
    for (let node = this; node; node = node.parentNode) if (node instanceof Document) return true;
    return false;
  }

  contains(other) {
    for (let node = other; node; node = node.parentNode) if (node === this) return true;
    return false;
  }

  addEventListener(type, handler, options = {}) {
    const capture = options === true || Boolean(options && options.capture);
    const entry = { type, handler, capture };
    this.listeners.push(entry);
    const signal = options && options.signal;
    if (signal) signal.addEventListener('abort', () => this.removeEventListener(type, handler, capture));
  }

  removeEventListener(type, handler, options = {}) {
    const capture = options === true || Boolean(options && options.capture);
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.handler === handler && l.capture === capture));
  }

  dispatchEvent(event) {
    event.target = this;
    const path = [];
    for (let node = this; node; node = node.parentNode) path.push(node);
    const run = (node, capture) => {
      for (const listener of [...node.listeners]) {
        if (listener.type !== event.type || listener.capture !== capture || event.stopped) continue;
        event.currentTarget = node;
        listener.handler.call(node, event);
      }
    };
    for (let i = path.length - 1; i >= 0; i--) run(path[i], true);
    for (let i = 0; i < path.length; i++) {
      run(path[i], false);
      if (!event.bubbles) break;
    }
    return !event.defaultPrevented;
  }
}

class Text extends Node {
  constructor(data) {
    super();
    this.data = data;
  }
  get textContent() {
    return this.data;
  }
}

class Element extends Node {
  constructor(tagName, ownerDocument) {
    super();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.style = {};
    this.inert = false;
    this.indeterminate = false;
  }

  /* --- attributes --- */
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  get id() {
    return this.getAttribute('id') || '';
  }
  get className() {
    return this.getAttribute('class') || '';
  }
  set className(value) {
    this.setAttribute('class', value);
  }
  get name() {
    return this.getAttribute('name') || '';
  }
  get type() {
    return this.getAttribute('type') || (this.tagName === 'BUTTON' ? 'submit' : 'text');
  }
  get hidden() {
    return this.hasAttribute('hidden');
  }
  set hidden(value) {
    if (value) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  }
  get disabled() {
    return this.hasAttribute('disabled');
  }
  set disabled(value) {
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  }
  get isContentEditable() {
    return false;
  }

  get classList() {
    const el = this;
    const read = () => el.className.split(/\s+/).filter(Boolean);
    const write = (names) => el.setAttribute('class', names.join(' '));
    return {
      contains: (name) => read().includes(name),
      add: (...names) => write([...new Set([...read(), ...names])]),
      remove: (...names) => write(read().filter((n) => !names.includes(n))),
      toggle(name, force) {
        const on = force === undefined ? !read().includes(name) : Boolean(force);
        if (on) this.add(name);
        else this.remove(name);
        return on;
      },
    };
  }

  get dataset() {
    const el = this;
    const attr = (key) => `data-${String(key).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
    return new Proxy(
      {},
      {
        get: (_target, key) => (typeof key === 'string' && el.hasAttribute(attr(key)) ? el.getAttribute(attr(key)) : undefined),
        set: (_target, key, value) => {
          el.setAttribute(attr(key), value);
          return true;
        },
      },
    );
  }

  /* --- form controls --- */
  get value() {
    if (this.tagName === 'SELECT') {
      const options = this.querySelectorAll('option');
      const selected = options.find((o) => o.hasAttribute('selected')) || options[0];
      if (!selected) return '';
      return selected.hasAttribute('value') ? selected.getAttribute('value') : selected.textContent;
    }
    if (this.tagName === 'TEXTAREA') return this._value ?? this.textContent;
    return this._value ?? this.getAttribute('value') ?? '';
  }
  set value(next) {
    if (this.tagName === 'SELECT') {
      for (const option of this.querySelectorAll('option')) {
        const optionValue = option.hasAttribute('value') ? option.getAttribute('value') : option.textContent;
        if (optionValue === String(next)) option.setAttribute('selected', '');
        else option.removeAttribute('selected');
      }
    } else {
      this._value = String(next);
    }
  }
  get checked() {
    return this._checked ?? this.hasAttribute('checked');
  }
  set checked(next) {
    this._checked = Boolean(next);
  }
  get form() {
    const id = this.getAttribute('form');
    return id ? this.ownerDocument.getElementById(id) : this.closest('form');
  }
  /** form.elements[name] → first control with that name. */
  get elements() {
    const form = this;
    return new Proxy({}, { get: (_target, key) => form.querySelector(`[name="${String(key)}"]`) || undefined });
  }
  select() {}
  setSelectionRange() {}

  /* --- tree --- */
  get children() {
    return this.childNodes.filter((node) => node instanceof Element);
  }
  get firstElementChild() {
    return this.children[0] || null;
  }
  get lastElementChild() {
    const children = this.children;
    return children[children.length - 1] || null;
  }
  append(...nodes) {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new Text(node) : node;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.childNodes = this.parentNode.childNodes.filter((node) => node !== this);
    this.parentNode = null;
  }

  get textContent() {
    return this.childNodes.map((node) => node.textContent).join('');
  }
  set textContent(text) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (text !== '') this.append(new Text(String(text)));
  }

  get innerHTML() {
    return this.childNodes.map((node) => (node instanceof Text ? encode(node.data) : node.outerHTML)).join('');
  }
  set innerHTML(html) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    parseInto(this, String(html));
  }
  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    const attrs = [...this.attributes].map(([name, value]) => ` ${name}="${encode(value)}"`).join('');
    return VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
  }

  /* --- queries --- */
  matches(selector) {
    return parseSelector(selector).some((steps) => matchesSteps(this, steps));
  }
  closest(selector) {
    for (let node = this; node instanceof Element; node = node.parentNode) if (node.matches(selector)) return node;
    return null;
  }
  querySelectorAll(selector) {
    const list = parseSelector(selector);
    const found = [];
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (!(child instanceof Element)) continue;
        if (list.some((steps) => matchesSteps(child, steps))) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  /* --- "layout" --- */
  get clientWidth() {
    return 800;
  }
  get offsetWidth() {
    return 200;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 800, bottom: 300, width: 800, height: 300 };
  }
  /** Rendered = connected and no ancestor is hidden. */
  getClientRects() {
    if (!this.isConnected) return [];
    for (let node = this; node instanceof Element; node = node.parentNode) if (node.hidden) return [];
    return [this.getBoundingClientRect()];
  }
  scrollIntoView() {}

  /* --- focus & activation --- */
  focus() {
    const doc = this.ownerDocument;
    if (!this.getClientRects().length || this.disabled) return;
    for (let node = this; node instanceof Element; node = node.parentNode) if (node.inert) return;
    if (doc.activeElement === this) return;
    const previous = doc.activeElement;
    if (previous && previous !== doc.body) previous.blur();
    doc._active = this;
    this.dispatchEvent(new Event('focus'));
    this.dispatchEvent(new Event('focusin', { bubbles: true }));
  }
  blur() {
    const doc = this.ownerDocument;
    if (doc._active !== this) return;
    doc._active = null;
    this.dispatchEvent(new Event('blur'));
    this.dispatchEvent(new Event('focusout', { bubbles: true }));
  }
  /** Programmatic click: the event only (no pointer events, no focus). */
  click() {
    this.dispatchEvent(new Event('click', { bubbles: true }));
  }
}

class Document extends Node {
  constructor() {
    super();
    this.title = '';
    this._active = null;
    this.documentElement = new Element('html', this);
    this.documentElement.parentNode = this;
    this.childNodes.push(this.documentElement);
    this.body = new Element('body', this);
    this.documentElement.append(this.body);
  }
  get activeElement() {
    return this._active && this._active.isConnected ? this._active : this.body;
  }
  createElement(tag) {
    return new Element(tag, this);
  }
  getElementById(id) {
    return this.documentElement.querySelectorAll(`[id="${id}"]`)[0] || null;
  }
  querySelector(selector) {
    return this.documentElement.matches(selector) ? this.documentElement : this.documentElement.querySelector(selector);
  }
  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }
}

export class Event {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.defaultPrevented = false;
    this.stopped = false;
    Object.assign(this, init);
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this.stopped = true;
  }
}

/* ------------------------------------------------------------------ */
/* HTML parser (well-formed markup produced by our own templates)       */
/* ------------------------------------------------------------------ */

function parseInto(parent, html) {
  const doc = parent.ownerDocument;
  const tagPattern = /<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  const attrPattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const stack = [parent];
  const top = () => stack[stack.length - 1];
  const addText = (text) => {
    if (text) top().append(new Text(decode(text)));
  };

  let last = 0;
  let match;
  while ((match = tagPattern.exec(html))) {
    addText(html.slice(last, match.index));
    last = tagPattern.lastIndex;
    const [, closing, opening, rawAttrs = ''] = match;

    if (closing) {
      const index = stack.map((el) => el.tagName).lastIndexOf(closing.toUpperCase());
      if (index <= 0) throw new Error(`dom-shim: unexpected </${closing}>`);
      stack.length = index;
      continue;
    }

    const selfClosing = rawAttrs.trimEnd().endsWith('/');
    const el = new Element(opening, doc);
    const attrs = selfClosing ? rawAttrs.trimEnd().slice(0, -1) : rawAttrs;
    let attr;
    while ((attr = attrPattern.exec(attrs))) el.setAttribute(attr[1], decode(attr[2] ?? attr[3] ?? attr[4] ?? ''));
    top().append(el);
    if (!selfClosing && !VOID.has(opening.toLowerCase())) stack.push(el);
  }
  addText(html.slice(last));
  if (stack.length !== 1) throw new Error(`dom-shim: unclosed <${top().tagName.toLowerCase()}>`);
}

/* ------------------------------------------------------------------ */
/* Environment                                                          */
/* ------------------------------------------------------------------ */

/**
 * Install browser globals on `globalThis` and return handles for the test.
 * @param {{mobile?: boolean}} [options] `mobile` makes max-width media queries match
 */
export function installDom({ mobile = false } = {}) {
  const document = new Document();
  const windowListeners = [];
  const storage = new Map();
  const downloads = [];

  const location = {
    protocol: 'http:',
    _hash: '',
    get hash() {
      return this._hash;
    },
    set hash(value) {
      const next = value && !String(value).startsWith('#') ? `#${value}` : String(value);
      if (next === this._hash) return;
      this._hash = next;
      window.dispatchEvent(new Event('hashchange'));
    },
    reload() {},
  };

  const window = {
    document,
    location,
    addEventListener: (type, handler) => windowListeners.push({ type, handler }),
    dispatchEvent(event) {
      for (const listener of [...windowListeners]) if (listener.type === event.type) listener.handler(event);
      return true;
    },
    scrollTo() {},
    matchMedia: (query) => ({
      media: query,
      matches: mobile && /max-width/.test(query),
      addEventListener() {},
      removeEventListener() {},
    }),
  };

  class FormDataShim {
    constructor(form) {
      this.entriesList = [];
      for (const control of form.querySelectorAll('input, select, textarea')) {
        if (!control.name || control.disabled) continue;
        if ((control.type === 'checkbox' || control.type === 'radio') && !control.checked) continue;
        this.entriesList.push([control.name, control.type === 'checkbox' && !control.hasAttribute('value') ? 'on' : control.value]);
      }
    }
    [Symbol.iterator]() {
      return this.entriesList[Symbol.iterator]();
    }
  }

  Object.assign(globalThis, {
    window,
    document,
    location,
    history: {
      replaceState(_state, _title, url) {
        location._hash = String(url).includes('#') ? String(url).slice(String(url).indexOf('#')) : '';
      },
    },
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    matchMedia: window.matchMedia,
    requestAnimationFrame: (callback) => setTimeout(() => callback(Date.now()), 0),
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    HTMLElement: Element,
    HashChangeEvent: Event,
    FormData: FormDataShim,
    CSS: { escape: (value) => String(value).replace(/["\\]/g, '\\$&') },
  });

  // Capture downloads instead of writing files.
  const originalCreate = URL.createObjectURL;
  URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return `blob:test/${downloads.length}`;
  };
  URL.revokeObjectURL = () => {};

  return {
    document,
    window,
    location,
    storage,
    downloads,
    Event,
    restore() {
      URL.createObjectURL = originalCreate;
    },
  };
}
