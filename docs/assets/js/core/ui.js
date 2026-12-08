/**
 * UI helpers shared by all components (`ctx.ui`). Everything returns plain DOM elements styled by
 * site.css, so blocks look alike without a framework.
 *
 *   el(tag, attrs?, ...children)          element; attrs: class, style, dataset, text, html, on, onclick, aria-*, ...
 *   select({label, options, value, onChange})       options: ['a', 'b'] or [{value, label, group?, disabled?}]
 *   segmented({label, options, value, onChange})    a row of toggle buttons (radio group, arrow keys)
 *   checkbox({label, checked, onChange})
 *   searchBox({placeholder, value, onInput, suggest, onSubmit})   suggest(q) -> [{value, label, hint}]
 *   legend(items, {onClick})               items: [{label, colour, kind?, entity?, tooltip?, muted?}]
 *   note(content, kind)                    kind: info | warn | error | soon
 *   loading(el, text?) / empty(el, text?)  replace el's content with a loading / empty state
 *   downloadCsv(name, rows, columns?)      rows: arrays (first row = header) or objects
 *   bind(node, entity, tooltip?)           hover/focus tooltip + click/Enter opens the details panel
 *   entity(entity, label?)                 inline clickable term (span) for an entity
 *   link(entity, label)                    text button that opens the details of an entity
 *   describe(entity)                       default tooltip content for an entity
 *   button({label, icon, onClick, kind, title, small}), icon(name), swatch(colour, kind), pinButton(modelId)
 *   toolbar(...children), placeholder(el, block), debounce(fn, ms), uid(prefix), copyText(text)
 *
 * Positional forms work too: select(options, value, onChange), segmented(options, value, onChange),
 * checkbox(label, checked, onChange), searchBox(placeholder, onInput).
 */

// ---- DOM basics (exported for the core modules, which use them without ctx) -------------------

let uidCounter = 0;
/** Unique id for aria attributes: uid('tab') -> 'tab-7'. */
export function uid(prefix = 'u') {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Sanitised HTML (DOMPurify); without DOMPurify the text is escaped instead. */
export function sanitize(html) {
  return window.DOMPurify ? window.DOMPurify.sanitize(String(html)) : escapeHtml(html);
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Node);

const PROPS = new Set(['value', 'checked', 'selected', 'indeterminate']);

function setAttr(node, key, value) {
  if (value === null || value === undefined || value === false) return;
  if (key === 'class' || key === 'className') {
    node.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
  } else if (key === 'style') {
    if (typeof value === 'string') node.setAttribute('style', value);
    else for (const [p, v] of Object.entries(value)) {
      if (v === null || v === undefined) continue;
      if (p.startsWith('--')) node.style.setProperty(p, v);
      else node.style[p] = v;
    }
  } else if (key === 'dataset') {
    for (const [d, v] of Object.entries(value)) if (v !== null && v !== undefined) node.dataset[d] = v;
  } else if (key === 'text') {
    node.textContent = String(value);
  } else if (key === 'html') {
    node.innerHTML = sanitize(value);
  } else if (key === 'on') {
    for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
  } else if (key.startsWith('on') && typeof value === 'function') {
    node.addEventListener(key.slice(2).toLowerCase(), value);
  } else if (PROPS.has(key)) {
    node[key] = value;
  } else if (value === true) {
    node.setAttribute(key === 'htmlFor' ? 'for' : key, '');
  } else {
    node.setAttribute(key === 'htmlFor' ? 'for' : key, String(value));
  }
}

function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    node.append(child instanceof Node ? child : String(child));
  }
}

/** el('div', {class: 'x', onclick: fn}, 'text', otherNode, [more, nodes]) */
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs !== undefined && !isPlainObject(attrs)) children.unshift(attrs);
  else if (attrs) for (const [k, v] of Object.entries(attrs)) setAttr(node, k, v);
  appendChildren(node, children);
  return node;
}

// ---- icons (24 x 24, stroked; drawn for this site) ---------------------------------------------

const ICONS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  moon: '<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7z"/>',
  auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'arrow-left': '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.4"/>',
  link: '<path d="M10 13.5a4 4 0 0 0 5.66 0l2.83-2.83a4 4 0 0 0-5.66-5.66l-1.06 1.06"/><path d="M14 10.5a4 4 0 0 0-5.66 0l-2.83 2.83a4 4 0 0 0 5.66 5.66l1.06-1.06"/>',
  pin: '<path d="M9 3.5h6M10 3.5v5.2L7 12.5v1.5h10v-1.5l-3-3.8V3.5M12 14v6.5"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  external: '<path d="M14 4h6v6M20 4l-8.5 8.5M18 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5.5"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4L12 4z"/><path d="M12 10v4.5M12 17v.4"/>',
  book: '<path d="M4.5 5.5a2 2 0 0 1 2-2h13v14h-13a2 2 0 0 0-2 2z"/><path d="M4.5 19.5a2 2 0 0 0 2 2h13v-4"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" stroke-dasharray="2 2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  file: '<path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"/><path d="M14 3.5v5h5"/>',
  model: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  metric: '<path d="M4 19.5h16M7 16V10M12 16V5.5M17 16v-4"/>',
  gene: '<path d="M7 3c0 4.5 10 4.5 10 9s-10 4.5-10 9M17 3c0 4.5-10 4.5-10 9s10 4.5 10 9M8.6 7.5h6.8M8.6 16.5h6.8"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  dot: '<circle cx="12" cy="12" r="3"/>',
};

/** Inline SVG icon (aria-hidden). Unknown names draw a dot. */
export function icon(name, size = 18) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="icon icon-${escapeHtml(name)}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ICONS.dot}</svg>`;
  return t.content.firstElementChild;
}

/** The site mark (same drawing as assets/img/favicon.svg), coloured by the accent token. */
export function brandMark(cls = 'brand-mark') {
  const t = document.createElement('template');
  const cells = [[6.5, 6.5, 1], [13.3, 6.5, 0.5], [20.1, 6.5, 0.25], [6.5, 13.3, 0.5], [13.3, 13.3, 1], [20.1, 13.3, 0.5], [6.5, 20.1, 0.25], [13.3, 20.1, 0.5], [20.1, 20.1, 1]]
    .map(([x, y, o]) => `<rect x="${x}" y="${y}" width="5.4" height="5.4" rx="1.3" fill="#fff" opacity="${o}"/>`).join('');
  t.innerHTML = `<svg class="${cls}" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="var(--accent)"/>${cells}</svg>`;
  return t.content.firstElementChild;
}

export function debounce(fn, ms = 150) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

// ---- argument helpers ---------------------------------------------------------------------------

/** Accept either one options object or positional arguments named by `names`. */
function options(args, names) {
  if (args.length === 1 && isPlainObject(args[0])) return { ...args[0] };
  const o = {};
  names.forEach((name, i) => { if (args[i] !== undefined) o[name] = args[i]; });
  if (isPlainObject(args[names.length])) Object.assign(o, args[names.length]);
  return o;
}

/** ['a', 'b'] | [{value|id, label|name, ...}] -> [{value, label, ...}] */
function normaliseOptions(list) {
  return (list || []).map((o) => {
    if (o !== null && typeof o === 'object') {
      const value = o.value !== undefined ? o.value : o.id;
      return { ...o, value, label: String(o.label ?? o.name ?? value) };
    }
    return { value: o, label: String(o) };
  });
}

const sameValue = (a, b) => a === b || String(a) === String(b);

// ---- CSV ------------------------------------------------------------------------------------------

function csvCell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v);
  // keep spreadsheet apps from evaluating text as a formula
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Trigger a download of `rows` as CSV (UTF-8 with BOM so spreadsheet apps read "±" correctly). */
export function downloadCsv(name, rows, columns) {
  let table = rows || [];
  if (table.length && !Array.isArray(table[0])) {
    const keys = columns || [...new Set(table.flatMap((r) => Object.keys(r)))];
    table = [keys, ...table.map((r) => keys.map((k) => r[k]))];
  } else if (columns) {
    table = [columns, ...table];
  }
  const text = table.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: /\.csv$/i.test(name) ? name : `${name}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Copy text to the clipboard; resolves true on success. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el('textarea', { style: { position: 'fixed', opacity: '0' } }, text);
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

// ---- the ctx.ui service ---------------------------------------------------------------------

export function createUi(ctx) {
  const ui = {
    el,
    icon,
    uid,
    debounce,
    downloadCsv,
    copyText,
    escapeHtml,
    sanitize,
    options: normaliseOptions,

    /** Native <select> in a labelled field. onChange(value, option). `.value` reads/writes the value. */
    select(...args) {
      const o = options(args, ['options', 'value', 'onChange']);
      const opts = normaliseOptions(o.options);
      const sel = el('select', { class: 'ui-select', id: o.id, 'aria-label': o.label ? null : (o.title || o.ariaLabel || 'Choose') });
      let group = null;
      let groupName;
      opts.forEach((opt, i) => {
        const option = el('option', { value: String(i), disabled: opt.disabled || null, title: opt.title }, opt.label);
        if (opt.group) {
          if (opt.group !== groupName) {
            group = el('optgroup', { label: opt.group });
            sel.append(group);
            groupName = opt.group;
          }
          group.append(option);
        } else {
          sel.append(option);
          groupName = undefined;
        }
      });
      const index = opts.findIndex((x) => sameValue(x.value, o.value));
      sel.selectedIndex = index >= 0 ? index : 0;
      sel.addEventListener('change', () => {
        const opt = opts[sel.selectedIndex];
        if (opt && o.onChange) o.onChange(opt.value, opt);
      });
      const wrap = el('label', { class: ['ui-field', o.class], title: o.title },
        o.label ? el('span', { class: 'ui-field-label' }, o.label) : null,
        el('span', { class: 'ui-select-wrap' }, sel));
      Object.defineProperty(wrap, 'value', {
        get: () => opts[sel.selectedIndex]?.value,
        set: (v) => { const i = opts.findIndex((x) => sameValue(x.value, v)); if (i >= 0) sel.selectedIndex = i; },
      });
      wrap.input = sel; try { if (wrap.tagName !== "LABEL") wrap.control = sel; } catch (e) { /* <label>.control is read-only and already points at the control */ }
      return wrap;
    },

    /** Segmented control (radio group). Options may carry {icon, title}. `.value` reads/writes. */
    segmented(...args) {
      const o = options(args, ['options', 'value', 'onChange']);
      const opts = normaliseOptions(o.options);
      let current = Math.max(0, opts.findIndex((x) => sameValue(x.value, o.value)));
      const group = el('div', { class: 'ui-seg', role: 'radiogroup', 'aria-label': o.label || o.title || null });
      const buttons = opts.map((opt, i) => el('button', {
        type: 'button',
        class: 'ui-seg-btn',
        role: 'radio',
        title: opt.title,
        'aria-checked': String(i === current),
        tabindex: i === current ? '0' : '-1',
        onclick: () => choose(i, true),
      }, opt.icon ? icon(opt.icon, 15) : null, opt.label));
      function choose(i, fire) {
        current = i;
        buttons.forEach((b, j) => {
          b.setAttribute('aria-checked', String(j === i));
          b.tabIndex = j === i ? 0 : -1;
        });
        if (fire && o.onChange) o.onChange(opts[i].value, opts[i]);
      }
      group.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = (current + step + opts.length) % opts.length;
        choose(next, true);
        buttons[next].focus();
      });
      group.append(...buttons);
      const wrap = o.label
        ? el('div', { class: ['ui-field', o.class] }, el('span', { class: 'ui-field-label' }, o.label), group)
        : group;
      Object.defineProperty(wrap, 'value', {
        get: () => opts[current]?.value,
        set: (v) => { const i = opts.findIndex((x) => sameValue(x.value, v)); if (i >= 0) choose(i, false); },
      });
      wrap.input = group; try { if (wrap.tagName !== "LABEL") wrap.control = group; } catch (e) { /* <label>.control is read-only and already points at the control */ }
      return wrap;
    },

    /** Checkbox with label. onChange(checked). `.checked` reads/writes. */
    checkbox(...args) {
      const o = options(args, ['label', 'checked', 'onChange']);
      const input = el('input', { type: 'checkbox' });
      input.checked = Boolean(o.checked);
      input.addEventListener('change', () => o.onChange && o.onChange(input.checked));
      const wrap = el('label', { class: ['ui-check', o.class], title: o.title }, input, el('span', {}, o.label));
      Object.defineProperty(wrap, 'checked', { get: () => input.checked, set: (v) => { input.checked = Boolean(v); } });
      wrap.input = input; try { if (wrap.tagName !== "LABEL") wrap.control = input; } catch (e) { /* <label>.control is read-only and already points at the control */ }
      return wrap;
    },

    /**
     * Search input. onInput(text) fires while typing (debounced). With suggest(query) -> items (sync or
     * async; strings or {value, label, hint}) a suggestion list opens; onSubmit(value, item) fires on Enter
     * or when a suggestion is chosen.
     */
    searchBox(...args) {
      const o = options(args, ['placeholder', 'onInput']);
      const input = el('input', {
        type: 'search',
        class: 'ui-search-input',
        placeholder: o.placeholder || 'Search…',
        'aria-label': o.label || o.placeholder || 'Search',
        autocomplete: 'off',
        spellcheck: 'false',
      });
      input.value = o.value ?? '';
      const wrap = el('div', { class: ['ui-search', o.class] }, icon('search', 16), input);
      let list = null;
      let items = [];
      let active = -1;
      if (o.suggest) {
        list = el('ul', { class: 'ui-suggest', role: 'listbox', id: uid('suggest'), hidden: true });
        wrap.append(list);
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', list.id);
      }
      const hide = () => {
        if (!list) return;
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        active = -1;
      };
      const highlight = (i) => {
        active = i;
        [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
        if (i >= 0) {
          input.setAttribute('aria-activedescendant', list.children[i].id);
          list.children[i].scrollIntoView({ block: 'nearest' });
        }
      };
      const choose = (i) => {
        const it = items[i];
        if (!it) return;
        input.value = it.label;
        hide();
        if (o.onSubmit) o.onSubmit(it.value, it);
      };
      const renderList = () => {
        list.replaceChildren(...items.map((it, i) => el('li', {
          id: `${list.id}-${i}`,
          role: 'option',
          'aria-selected': 'false',
          onmousedown: (e) => { e.preventDefault(); choose(i); },
          onmousemove: () => { if (active !== i) highlight(i); },
        }, el('span', {}, it.label), it.hint ? el('span', { class: 'hint' }, it.hint) : null)));
        list.hidden = items.length === 0;
        input.setAttribute('aria-expanded', String(!list.hidden));
        active = -1;
      };
      let seq = 0;
      const update = debounce(async () => {
        if (o.onInput) o.onInput(input.value);
        if (!list) return;
        const q = input.value.trim();
        const mine = ++seq;
        const res = q ? await o.suggest(q) : [];
        if (mine !== seq) return;
        items = normaliseOptions(res).slice(0, o.limit || 12);
        renderList();
      }, o.debounce ?? 120);
      input.addEventListener('input', update);
      input.addEventListener('keydown', (e) => {
        const open = list && !list.hidden && items.length;
        if (open && e.key === 'ArrowDown') { e.preventDefault(); highlight((active + 1) % items.length); }
        else if (open && e.key === 'ArrowUp') { e.preventDefault(); highlight((active - 1 + items.length) % items.length); }
        else if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
        else if (e.key === 'Enter') {
          e.preventDefault();
          if (open) choose(active >= 0 ? active : 0);
          else if (o.onSubmit) o.onSubmit(input.value.trim(), null);
        }
      });
      input.addEventListener('blur', () => setTimeout(hide, 120));
      Object.defineProperty(wrap, 'value', { get: () => input.value, set: (v) => { input.value = v ?? ''; } });
      wrap.input = input;
      wrap.input = input; try { if (wrap.tagName !== "LABEL") wrap.control = input; } catch (e) { /* <label>.control is read-only and already points at the control */ }
      return wrap;
    },

    /** Colour swatch. kind: square (default) | dot | line | dash | hatch */
    swatch(colour, kind = 'square') {
      return el('span', { class: ['swatch', kind !== 'square' && `swatch--${kind}`], style: colour ? { '--swatch': colour } : null, 'aria-hidden': 'true' });
    },

    /**
     * Legend. Items with an `entity` get a tooltip and open its details on click; `onClick(item)`
     * (per item or in opts) overrides the click. `muted: true` greys an item out.
     */
    legend(items, opts = {}) {
      const wrap = el('div', { class: ['ui-legend', opts.class] });
      for (const it of items || []) {
        const click = it.onClick || opts.onClick;
        const interactive = Boolean(click || it.entity);
        const node = el(interactive ? 'button' : 'span', {
          class: ['ui-legend-item', it.muted && 'is-muted'],
          type: interactive ? 'button' : null,
        }, ui.swatch(it.colour, it.kind), el('span', {}, it.label));
        if (it.entity || it.tooltip) {
          ui.bind(node, click ? null : it.entity, it.tooltip || (it.entity ? () => ui.describe(it.entity) : null));
        }
        if (click) node.addEventListener('click', () => click(it));
        wrap.append(node);
      }
      return wrap;
    },

    /** Callout. content: text, a node, or [nodes]. kind: info | warn | error | soon */
    note(content, kind = 'info') {
      const iconName = { warn: 'alert', error: 'alert', soon: 'book' }[kind] || 'info';
      return el('div', { class: `ui-note ui-note--${kind}`, role: kind === 'error' ? 'alert' : 'note' },
        icon(iconName), el('div', { class: 'ui-note-body' }, content));
    },

    /** Replace target's content with a spinner; returns target. */
    loading(target, text = 'Loading…') {
      target.replaceChildren(el('div', { class: 'ui-loading', role: 'status' }, el('span', { class: 'ui-spinner', 'aria-hidden': 'true' }), el('span', {}, text)));
      return target;
    },

    /** Replace target's content with an empty-state message; returns target. */
    empty(target, text = 'Nothing to show.') {
      target.replaceChildren(el('div', { class: 'ui-empty' }, text));
      return target;
    },

    button({ label, icon: iconName, onClick, kind, title, small, pressed, href, disabled } = {}) {
      const node = el(href ? 'a' : 'button', {
        class: ['btn', kind && `btn--${kind}`, small && 'btn--small'],
        type: href ? null : 'button',
        href,
        title,
        disabled: disabled || null,
        'aria-pressed': pressed === undefined ? null : String(Boolean(pressed)),
        'aria-label': !label && title ? title : null,
      }, iconName ? icon(iconName, 16) : null, label ? el('span', { class: 'btn-label' }, label) : null);
      if (onClick) node.addEventListener('click', onClick);
      return node;
    },

    toolbar(...children) {
      return el('div', { class: 'ui-toolbar' }, ...children);
    },

    /** Default tooltip content of an entity (see DEVELOPER.md, "Details entities"). */
    describe(entity) {
      const r = ctx.registry;
      if (!entity) return null;
      switch (entity.type) {
        case 'model': {
          const m = r.model(entity.id);
          if (!m) return { title: entity.id, subtitle: 'Unknown model' };
          return { title: m.label, subtitle: m.groupLabel || m.kind, colour: ctx.colours.model(m.id), note: clip(ctx.md.text(m.description || ''), 220) };
        }
        case 'metric': {
          const m = r.metric(entity.id);
          if (!m) return { title: entity.id, subtitle: 'Unknown metric' };
          const rows = [['Better', m.direction === 'lower' ? 'lower' : 'higher']];
          if (m.chance !== null && m.chance !== undefined) rows.push(['Chance', ctx.format.metric(m.id, m.chance)]);
          return { title: m.label, subtitle: m.short !== m.label ? m.short : m.groupLabel, rows, note: clip(firstSentence(ctx.md.text(m.definition || '')), 200) };
        }
        case 'line':
          return { title: r.lineLabel(entity.line ?? entity.id), subtitle: 'Cell line' };
        case 'gene':
          return { title: entity.gene, subtitle: entity.line ? `Knockdown in ${r.lineLabel(entity.line)}` : 'Knockdown' };
        case 'cell':
          return { title: r.label(entity.set), subtitle: `${r.label(entity.metric)} · ${r.lineLabel(entity.line ?? 'all')}`, colour: ctx.colours.model(entity.set) };
        case 'space':
          return { title: r.label(entity.space), subtitle: `Space · ${r.lineLabel(entity.line)}` };
        default:
          return { title: entity.title || entity.label || entity.id || entity.type || 'Details' };
      }
    },

    /**
     * Make `node` interactive: tooltip on hover (and on keyboard focus), click / Enter / Space opens
     * the details of `entity` (when given). `tooltip` is content or a function returning content.
     */
    bind(node, entity, tooltip) {
      const content = () => {
        const c = typeof tooltip === 'function' ? tooltip() : tooltip;
        const base = c || ui.describe(entity);
        if (entity && base && typeof base === 'object' && !(base instanceof Node) && base.hint === undefined) {
          return { ...base, hint: 'Click for details' };
        }
        return base;
      };
      const interactiveTag = /^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(node.tagName);
      if (entity) {
        node.classList.add('is-interactive');
        if (!interactiveTag && !node.hasAttribute('tabindex')) node.tabIndex = 0;
        if (!interactiveTag && !node.hasAttribute('role')) node.setAttribute('role', 'button');
      }
      node.addEventListener('mouseenter', (e) => { const c = content(); if (c) ctx.tooltip.show(e, c); });
      node.addEventListener('mousemove', (e) => ctx.tooltip.move(e));
      node.addEventListener('mouseleave', () => ctx.tooltip.hide());
      node.addEventListener('focus', (e) => {
        if (!node.matches(':focus-visible')) return;
        const c = content();
        if (c) ctx.tooltip.show(e, c);
      });
      node.addEventListener('blur', () => ctx.tooltip.hide());
      if (entity) {
        node.addEventListener('click', (e) => {
          if (node.tagName === 'A') e.preventDefault();
          ctx.tooltip.hide();
          ctx.details.open(entity);
        });
        if (!interactiveTag) {
          node.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              ctx.tooltip.hide();
              ctx.details.open(entity);
            }
          });
        }
      }
      return node;
    },

    /** Inline term for an entity: label + tooltip + click opens details. */
    entity(entity, label, opts = {}) {
      const text = label ?? ui.describe(entity)?.title ?? '';
      const node = el('span', { class: ['mx', 'mx-term', `mx-${entity.type}`, opts.class] }, text);
      if (entity.type === 'model') node.style.setProperty('--dot', ctx.colours.model(entity.id));
      return ui.bind(node, entity, opts.tooltip);
    },

    /**
     * Small "known issue" badge for a model flagged `known_issue` in models.yaml (else null). Its tooltip is
     * the first sentence of the model's description, which says what the issue is.
     */
    issueBadge(id) {
      const m = ctx.registry.model(id);
      if (!m || !m.flags.includes('known_issue')) return null;
      const note = firstSentence(ctx.md.text(m.description || '')) || 'This run has a known issue; its numbers are not a result.';
      const node = el('span', { class: 'issue-badge', 'aria-label': `Known issue: ${note}` }, 'known issue');
      node.addEventListener('mouseenter', (e) => { e.stopPropagation(); ctx.tooltip.show(e, { title: 'Known issue', subtitle: m.label, note }); });
      node.addEventListener('mousemove', (e) => ctx.tooltip.move(e));
      node.addEventListener('mouseleave', () => ctx.tooltip.hide());
      return node;
    },

    /** Text button that opens the details of `entity` (for links inside panels and tables). */
    link(entity, label) {
      const node = el('button', { type: 'button', class: 'link-btn' }, label ?? ui.describe(entity)?.title ?? 'Details');
      return ui.bind(node, entity);
    },

    /** Toggle that pins / unpins a model (pinned models are highlighted in every view). */
    pinButton(id) {
      const node = ui.button({ icon: 'pin', label: 'Pin', kind: 'ghost', small: true, pressed: false });
      let seen = false;
      const sync = () => {
        const on = ctx.state.isPinned(id);
        node.setAttribute('aria-pressed', String(on));
        node.querySelector('.btn-label').textContent = on ? 'Pinned' : 'Pin';
        node.title = on ? 'Unpin: stop highlighting this model' : 'Pin: highlight this model in every view';
      };
      node.addEventListener('click', () => ctx.state.togglePin(id));
      const off = ctx.state.on('pinned', () => {
        if (node.isConnected) seen = true;
        else if (seen) { off(); return; }
        sync();
      });
      sync();
      return node;
    },

    /** Placeholder for block types that are not built yet (used by the stub components). */
    placeholder(target, block = {}) {
      const skip = new Set(['type', 'id', 'title', 'intro', 'howto', 'source', 'width']);
      const rows = Object.entries(block).filter(([k]) => !skip.has(k));
      const show = (v) => {
        if (v !== null && typeof v === 'object') {
          try { return window.jsyaml.dump(v, { flowLevel: 0, lineWidth: -1 }).trim(); } catch { return JSON.stringify(v); }
        }
        return String(v);
      };
      target.replaceChildren(el('div', { class: 'placeholder' },
        el('div', { class: 'placeholder-icon' }, icon('grid', 22)),
        el('div', { class: 'placeholder-main' },
          el('div', { class: 'placeholder-title' }, 'This view is being built'),
          el('div', { class: 'placeholder-sub' }, 'Block type ', el('code', {}, block.type || '?'),
            rows.length ? ' · options from site.yaml:' : ' · no options'),
          rows.length ? el('dl', { class: 'placeholder-opts' }, rows.map(([k, v]) => [el('dt', {}, k), el('dd', {}, show(v))])) : null)));
      return target;
    },
  };
  return ui;
}

function clip(text, n) {
  if (!text) return '';
  const s = String(text).replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

function firstSentence(text) {
  const m = /^(.+?[.!?])(\s|$)/.exec(String(text || '').trim());
  return m ? m[1] : String(text || '');
}
