/**
 * A deliberately small DOM stand-in for smoke-testing the UI modules in Node
 * without any dependency. It implements only what this project uses:
 * element tree, attributes, classList, dataset, simple CSS selectors,
 * bubbling events, form-control state, <dialog>, focus and Web Storage.
 *
 * It is NOT a browser: there is no layout, no CSS and no rendering. Its job is
 * to execute the real UI code paths end to end and catch wiring mistakes.
 */

import { readFileSync } from 'node:fs';

const VOID_TAGS = new Set(['meta', 'link', 'input', 'br', 'hr', 'img', 'source', 'area', 'base', 'col', 'embed', 'track', 'wbr']);
const RAW_TEXT_TAGS = new Set(['script', 'style']);
const BOOLEAN_PROPS = { hidden: 'hidden', disabled: 'disabled', open: 'open', readOnly: 'readonly' };

/* ---------- events ---------- */

export class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.cancelable = Boolean(init.cancelable);
    this.defaultPrevented = false;
    this.target = null;
    this.currentTarget = null;
    this.stopped = false;
    Object.assign(this, init.extra ?? {});
  }

  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }

  stopPropagation() {
    this.stopped = true;
  }
}

class EventTargetLike {
  constructor() {
    this.listeners = new Map();
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }

  removeEventListener(type, handler) {
    this.listeners.get(type)?.delete(handler);
  }

  fire(event) {
    for (const handler of [...(this.listeners.get(event.type) ?? [])]) handler.call(this, event);
  }
}

/* ---------- selectors ---------- */

function parseCompound(text) {
  const compound = { tag: null, id: null, classes: [], attrs: [] };
  let rest = text;
  const tag = /^[a-zA-Z][\w-]*/.exec(rest);
  if (tag) {
    compound.tag = tag[0].toLowerCase();
    rest = rest.slice(tag[0].length);
  }
  while (rest.length > 0) {
    let match;
    if ((match = /^#([\w-]+)/.exec(rest))) compound.id = match[1];
    else if ((match = /^\.([\w-]+)/.exec(rest))) compound.classes.push(match[1]);
    else if ((match = /^\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest))) {
      const hasValue = match[2] !== undefined || match[3] !== undefined || match[4] !== undefined;
      compound.attrs.push({ name: match[1], value: hasValue ? (match[2] ?? match[3] ?? match[4]) : undefined });
    } else throw new Error(`fake-dom: unsupported selector "${text}"`);
    rest = rest.slice(match[0].length);
  }
  return compound;
}

const parseSelector = (selector) => selector.split(',').map((part) => part.trim().split(/\s+/).map(parseCompound));

function matchesCompound(el, compound) {
  if (compound.tag && el.localName !== compound.tag) return false;
  if (compound.id && el.getAttribute('id') !== compound.id) return false;
  for (const name of compound.classes) if (!el.classList.contains(name)) return false;
  for (const attr of compound.attrs) {
    if (!el.hasAttribute(attr.name)) return false;
    if (attr.value !== undefined && el.getAttribute(attr.name) !== attr.value) return false;
  }
  return true;
}

function matchesChain(el, chain) {
  if (!matchesCompound(el, chain[chain.length - 1])) return false;
  let index = chain.length - 2;
  for (let node = el.parentNode; node && index >= 0; node = node.parentNode) {
    if (node.nodeType === 1 && matchesCompound(node, chain[index])) index -= 1;
  }
  return index < 0;
}

/* ---------- nodes ---------- */

class FakeText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() { return this.data; }

  remove() { this.parentNode?.removeChild(this); }
}

class FakeElement extends EventTargetLike {
  constructor(tagName, ownerDocument) {
    super();
    this.nodeType = 1;
    this.localName = tagName.toLowerCase();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.rawHTML = '';
    this.stateValue = undefined;
    this.stateChecked = undefined;

    const element = this;
    this.classList = {
      add: (...names) => element.#setClasses([...new Set([...element.#classes(), ...names])]),
      remove: (...names) => element.#setClasses(element.#classes().filter((name) => !names.includes(name))),
      contains: (name) => element.#classes().includes(name),
      toggle: (name, force) => {
        const has = element.#classes().includes(name);
        const want = force === undefined ? !has : Boolean(force);
        if (want && !has) element.classList.add(name);
        if (!want && has) element.classList.remove(name);
        return want;
      },
    };
    const styles = new Map();
    this.style = {
      setProperty: (name, value) => { styles.set(name, String(value)); },
      getPropertyValue: (name) => styles.get(name) ?? '',
      removeProperty: (name) => { styles.delete(name); },
    };
    this.dataset = new Proxy({}, {
      get: (_, key) => (typeof key === 'string' ? element.attributes.get(`data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`) : undefined),
      set: (_, key, value) => {
        element.setAttribute(`data-${String(key).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, String(value));
        return true;
      },
    });
  }

  #classes() { return (this.attributes.get('class') ?? '').split(/\s+/).filter(Boolean); }

  #setClasses(list) { this.attributes.set('class', list.join(' ')); }

  /* attributes */
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }

  removeAttribute(name) { this.attributes.delete(name); }

  hasAttribute(name) { return this.attributes.has(name); }

  get id() { return this.getAttribute('id') ?? ''; }

  set id(value) { this.setAttribute('id', value); }

  get className() { return this.getAttribute('class') ?? ''; }

  set className(value) { this.setAttribute('class', value); }

  get type() { return this.getAttribute('type') ?? (this.localName === 'button' ? 'submit' : this.localName === 'input' ? 'text' : ''); }

  get name() { return this.getAttribute('name') ?? ''; }

  get tabIndex() { return this.hasAttribute('tabindex') ? Number(this.getAttribute('tabindex')) : -1; }

  set tabIndex(value) { this.setAttribute('tabindex', String(value)); }

  /* tree */
  get children() { return this.childNodes.filter((node) => node.nodeType === 1); }

  get firstChild() { return this.childNodes[0] ?? null; }

  get firstElementChild() { return this.children[0] ?? null; }

  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node === this.ownerDocument.documentElement;
  }

  #adopt(node) {
    const child = typeof node === 'string' ? new FakeText(node) : node;
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    return child;
  }

  append(...nodes) {
    for (const node of nodes) this.childNodes.push(this.#adopt(node));
  }

  appendChild(node) {
    this.append(node);
    return node;
  }

  removeChild(node) {
    const index = this.childNodes.indexOf(node);
    if (index >= 0) this.childNodes.splice(index, 1);
    node.parentNode = null;
    return node;
  }

  remove() {
    if (this.ownerDocument.activeElement && this.contains(this.ownerDocument.activeElement)) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
    this.parentNode?.removeChild(this);
  }

  replaceChildren(...nodes) {
    const active = this.ownerDocument.activeElement;
    if (active && active !== this && this.contains(active)) this.ownerDocument.activeElement = this.ownerDocument.body;
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    this.rawHTML = '';
    this.append(...nodes);
  }

  contains(node) {
    for (let current = node; current; current = current.parentNode) if (current === this) return true;
    return false;
  }

  get textContent() { return this.childNodes.map((node) => node.textContent).join(''); }

  set textContent(value) { this.replaceChildren(...(value === '' || value === null || value === undefined ? [] : [String(value)])); }

  get innerHTML() { return this.rawHTML; }

  set innerHTML(value) {
    this.replaceChildren();
    this.rawHTML = String(value); // trusted icon markup: kept opaque
  }

  /* queries */
  matches(selector) { return parseSelector(selector).some((chain) => matchesChain(this, chain)); }

  closest(selector) {
    for (let node = this; node && node.nodeType === 1; node = node.parentNode) if (node.matches(selector)) return node;
    return null;
  }

  querySelectorAll(selector) {
    const chains = parseSelector(selector);
    const found = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        if (chains.some((chain) => matchesChain(child, chain))) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }

  /* events */
  dispatchEvent(event) {
    event.target = this;
    const path = [];
    for (let node = this; node; node = node.parentNode) path.push(node);
    path.push(this.ownerDocument, this.ownerDocument.defaultView);
    for (const node of path) {
      event.currentTarget = node;
      node.fire(event);
      if (!event.bubbles || event.stopped) break;
    }
    return !event.defaultPrevented;
  }

  click() {
    if (this.disabled) return;
    const event = new FakeEvent('click', { bubbles: true, cancelable: true });
    this.dispatchEvent(event);
    if (event.defaultPrevented) return;
    if (this.localName === 'input' && this.type === 'radio') {
      if (!this.checked) {
        this.checked = true;
        this.dispatchEvent(new FakeEvent('input', { bubbles: true }));
        this.dispatchEvent(new FakeEvent('change', { bubbles: true }));
      }
    } else if (this.localName === 'button' && this.type === 'submit') {
      this.closest('form')?.dispatchEvent(new FakeEvent('submit', { bubbles: true, cancelable: true }));
    }
  }

  focus() {
    const doc = this.ownerDocument;
    const previous = doc.activeElement;
    if (previous === this) return;
    if (previous && previous !== doc.body) previous.dispatchEvent(new FakeEvent('blur'));
    doc.activeElement = this;
    this.dispatchEvent(new FakeEvent('focus'));
  }

  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = this.ownerDocument.body;
    this.dispatchEvent(new FakeEvent('blur'));
  }

  select() {}

  scrollIntoView() {}

  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }

  /* form state */
  get value() {
    if (this.localName === 'select') {
      const options = this.querySelectorAll('option');
      const current = options.find((option) => option.value === this.stateValue);
      return current ? current.value : (options[0]?.value ?? '');
    }
    if (this.localName === 'option') return this.getAttribute('value') ?? this.textContent;
    return this.stateValue ?? this.getAttribute('value') ?? '';
  }

  set value(value) {
    this.stateValue = String(value);
    // <option> and radio / checkbox inputs reflect their value to the content attribute.
    const reflects = this.localName === 'option' || (this.localName === 'input' && ['radio', 'checkbox'].includes(this.type));
    if (reflects) this.setAttribute('value', String(value));
  }

  get checked() { return this.stateChecked ?? this.hasAttribute('checked'); }

  set checked(value) {
    this.stateChecked = Boolean(value);
    if (!value || this.type !== 'radio' || !this.name) return;
    let root = this;
    while (root.parentNode) root = root.parentNode;
    for (const other of root.querySelectorAll('input')) {
      if (other !== this && other.type === 'radio' && other.name === this.name) other.stateChecked = false;
    }
  }

  /* <dialog> */
  showModal() {
    this.setAttribute('open', '');
    const target = this.querySelector('[autofocus]') ?? this.querySelectorAll('button, input, select, textarea')[0];
    this.returnFocusTo = this.ownerDocument.activeElement;
    target?.focus();
  }

  close() {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    if (this.returnFocusTo?.isConnected) this.returnFocusTo.focus();
    setTimeout(() => this.dispatchEvent(new FakeEvent('close')), 0); // the real event is queued as a task too
  }
}

for (const [prop, attr] of Object.entries(BOOLEAN_PROPS)) {
  Object.defineProperty(FakeElement.prototype, prop, {
    get() { return this.hasAttribute(attr); },
    set(value) {
      if (value) this.setAttribute(attr, '');
      else this.removeAttribute(attr);
    },
  });
}

class FakeDocument extends EventTargetLike {
  constructor(defaultView) {
    super();
    this.defaultView = defaultView;
    this.documentElement = new FakeElement('html', this);
    this.head = new FakeElement('head', this);
    this.body = new FakeElement('body', this);
    this.documentElement.append(this.head, this.body);
    this.activeElement = this.body;
  }

  createElement(tag) { return new FakeElement(tag, this); }

  createTextNode(data) { return new FakeText(data); }

  getElementById(id) { return this.documentElement.querySelector(`#${id}`); }

  querySelector(selector) { return this.documentElement.querySelector(selector); }

  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
}

/* ---------- HTML → fake tree ---------- */

const TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>|([^<]+)/gi;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g;

function loadHTML(doc, html) {
  const stack = [];
  let current = null;
  TOKEN.lastIndex = 0;
  let token;
  while ((token = TOKEN.exec(html))) {
    const [, closeTag, openTag, attributeText, selfClosing, text] = token;
    if (openTag) {
      const name = openTag.toLowerCase();
      let el;
      if (name === 'html') el = doc.documentElement;
      else if (name === 'head') el = doc.head;
      else if (name === 'body') el = doc.body;
      else el = doc.createElement(name);
      for (const attr of (attributeText ?? '').matchAll(ATTRIBUTE)) {
        el.setAttribute(attr[1].toLowerCase(), attr[2] ?? attr[3] ?? attr[4] ?? '');
      }
      if (current && el.parentNode === null && el !== doc.documentElement) current.append(el);
      if (RAW_TEXT_TAGS.has(name)) {
        const end = html.toLowerCase().indexOf(`</${name}`, TOKEN.lastIndex);
        TOKEN.lastIndex = html.indexOf('>', end) + 1;
      } else if (!VOID_TAGS.has(name) && !selfClosing) {
        stack.push(current);
        current = el;
      }
    } else if (closeTag) {
      current = stack.pop() ?? null;
    } else if (text && current && text.trim()) {
      current.append(text.replace(/\s+/g, ' '));
    }
  }
}

/* ---------- environment ---------- */

export function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    clear: () => map.clear(),
  };
}

/**
 * Installs the fake browser globals and loads an HTML file into the document.
 * @returns {{document: FakeDocument, window: object, downloads: Blob[], fireStorage: (key: string) => void}}
 */
export function installDom(htmlPath) {
  const windowLike = new EventTargetLike();
  const doc = new FakeDocument(windowLike);
  loadHTML(doc, readFileSync(htmlPath, 'utf8'));

  const downloads = [];
  const realSetTimeout = globalThis.setTimeout;
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

  define('window', globalThis);
  define('document', doc);
  define('localStorage', createMemoryStorage());
  define('sessionStorage', createMemoryStorage());
  define('navigator', { clipboard: { writeText: async () => {} } });
  define('innerHeight', 800);
  define('matchMedia', (query) => ({ matches: false, media: query }));
  define('addEventListener', (type, handler) => windowLike.addEventListener(type, handler));
  define('removeEventListener', (type, handler) => windowLike.removeEventListener(type, handler));
  // Long timers (toast dismissal, clock tick) would only keep the test process alive.
  define('setTimeout', (fn, delay = 0, ...args) => (delay > 100 ? 0 : realSetTimeout(fn, delay, ...args)));
  define('setInterval', () => 0);
  URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return `blob:fake/${downloads.length}`;
  };
  URL.revokeObjectURL = () => {};

  return {
    document: doc,
    window: windowLike,
    downloads,
    /** Simulates the `storage` event another tab would trigger. */
    fireStorage(key) {
      windowLike.fire(new FakeEvent('storage', { extra: { key } }));
    },
  };
}

/* ---------- small test helpers ---------- */

/** Lets queued tasks (dialog close events, promise continuations) run. */
export const flush = () => new Promise((resolve) => { setTimeout(resolve, 10); });

export function keydown(target, key) {
  const event = new FakeEvent('keydown', { bubbles: true, cancelable: true, extra: { key } });
  target.dispatchEvent(event);
  return event;
}

export function typeInto(input, value) {
  input.focus();
  input.value = value;
  input.dispatchEvent(new FakeEvent('input', { bubbles: true }));
}

export function choose(select, value) {
  select.value = value;
  select.dispatchEvent(new FakeEvent('change', { bubbles: true }));
}

export function buttonByText(root, text) {
  return root.querySelectorAll('button').find((button) => button.textContent.includes(text)) ?? null;
}
