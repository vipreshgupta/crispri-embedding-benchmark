/**
 * Details drawer (`ctx.details`): the right-hand panel that every click opens.
 *
 *   ctx.details.open({type: 'model', id: 'string_functional'})    (also open('model', {id}))
 *   ctx.details.close(), back(), forward(), isOpen(), current()
 *   ctx.details.register('model', async (container, entity, ctx) => { ... }, {title, subtitle, kicker})
 *   ctx.details.setTitle(title, subtitle?)   from inside a renderer
 *
 * Entity types and fields are listed in DEVELOPER.md ("Details entities"). This file has the built-in
 * `html` renderer ({type: 'html', title, html | markdown | node}) and minimal fallbacks for model,
 * metric, cell, gene, space and line that list the entity's fields; the full renderers replace them
 * by calling register() (registerDetails() can also be imported and called when a module loads).
 * Esc closes the drawer; the arrow buttons (or Alt + ← / →) walk back and forward through what was opened.
 */
import { el, icon } from './ui.js';

const renderers = new Map();

const KICKERS = { model: 'Model', metric: 'Metric', cell: 'Result', gene: 'Knockdown', space: 'Space', line: 'Cell line' };

/** Register (or replace) the renderer of an entity type. options: {title(e, ctx), subtitle(e, ctx), kicker} */
export function registerDetails(type, render, options = {}) {
  if (typeof render !== 'function') throw new Error(`details.register('${type}'): a render(container, entity, ctx) function is required`);
  renderers.set(type, { render, ...options });
}

export function detailsRenderer(type) {
  return renderers.get(type) || null;
}

const sameEntity = (a, b) => {
  if (!a || !b) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
};

// ---- small building blocks for renderers ------------------------------------------------------

/** <dl class="kv"> from [[key, value], ...]; empty values are skipped. */
export function kv(rows) {
  const dl = el('dl', { class: 'kv' });
  for (const [k, v] of rows) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    dl.append(el('dt', {}, k), el('dd', {}, v instanceof Node ? v : Array.isArray(v) ? v.join(', ') : String(v)));
  }
  return dl;
}

/** A titled section of the drawer. */
export function section(title, ...children) {
  return el('section', { class: 'dsec' }, title ? el('h3', { class: 'dsec-title' }, title) : null, ...children);
}

/** The entity's fields as a key / value list (fallback renderers). */
function fieldList(entity) {
  return kv(Object.entries(entity).filter(([k]) => k !== 'type').map(([k, v]) => [k, typeof v === 'object' && v !== null && !(v instanceof Node) ? JSON.stringify(v) : v]));
}

function prose(ctx, text) {
  const box = el('div', { class: 'prose prose--sm' });
  ctx.md.render(box, text);
  return box;
}

/** First page that has a block of this type, as a link button (or null). */
function pageLink(ctx, type, params, label) {
  const hit = ctx.registry.findBlock(type);
  if (!hit) return null;
  return ctx.ui.button({
    label: label || hit.page.label,
    icon: 'arrow-right',
    small: true,
    onClick: () => {
      ctx.details.close();
      ctx.router.go(hit.section.id, hit.page.id, params);
    },
  });
}

// ---- built-in renderer and fallbacks -------------------------------------------------------------

registerDetails('html', async (box, e, ctx) => {
  if (e.node instanceof Node) box.append(e.node);
  else if (e.html instanceof Node) box.append(e.html);
  else if (e.markdown) box.append(prose(ctx, e.markdown));
  else if (e.html !== undefined) box.append(el('div', { class: 'prose prose--sm', html: e.html }));
}, { kicker: '' });

registerDetails('model', async (box, e, ctx) => {
  const m = ctx.registry.model(e.id);
  if (!m) {
    box.append(ctx.ui.note(`There is no model "${e.id}" in models.yaml.`, 'warn'), fieldList(e));
    return;
  }
  box.append(el('div', { class: 'dmeta' }, ctx.ui.swatch(ctx.colours.model(m.id), 'dot'), el('span', { class: 'grow' }, m.groupLabel || m.kind), ctx.ui.pinButton(m.id)));
  if (m.description) box.append(prose(ctx, m.description));
  box.append(section('About', kv([
    ['Kind', m.kind],
    ['Group', m.groupLabel],
    ['Source', m.source],
    ['Dimensions', m.dims],
    ['Variants', m.variants],
    ['Technique', m.technique],
    ['Head', m.head],
    ['Based on', m.base ? ctx.ui.link({ type: 'model', id: m.base }) : null],
    ['Change', m.variant],
    ['Cell lines', m.lines ? m.lines.map((l) => ctx.registry.lineLabel(l)) : null],
    ['Flags', m.flags],
    ['Id', el('code', {}, m.id)],
  ])));
  if (m.details) box.append(section('Details', prose(ctx, m.details)));
}, { kicker: 'Model' });

registerDetails('metric', async (box, e, ctx) => {
  const m = ctx.registry.metric(e.id);
  if (!m) {
    box.append(ctx.ui.note(`There is no metric "${e.id}" in metrics.yaml.`, 'warn'), fieldList(e));
    return;
  }
  if (m.definition) box.append(prose(ctx, m.definition));
  if (m.formula) box.append(ctx.md.tex(el('div', { class: 'math-display' }), m.formula, true));
  box.append(section('About', kv([
    ['Better', m.direction === 'lower' ? 'Lower' : 'Higher'],
    ['Range', Array.isArray(m.range) ? m.range.join(' to ') : m.range],
    ['Chance', m.chance === null || m.chance === undefined ? null : ctx.format.metric(m.id, m.chance)],
    ['Group', m.groupLabel],
    ['Source', m.source],
    ['VCC metric', m.vcc ? 'yes' : null],
    ['Upper Bound', m.ceiling ? 'defined by Cell Eval 2' : null],
    ['Id', el('code', {}, m.id)],
  ])));
  if (m.notes) box.append(section('Notes', prose(ctx, m.notes)));
}, { kicker: 'Metric' });

registerDetails('cell', async (box, e, ctx) => {
  const r = ctx.registry;
  const line = e.line ?? 'all';
  let v = null;
  let problem = null;
  try {
    v = (await ctx.data.scores()).value(e.set, line, e.metric);
  } catch (err) {
    problem = err.message;
  }
  if (v) {
    box.append(el('div', { class: 'dvalue' }, ctx.format.metric(e.metric, v.mean),
      v.sd === null ? null : el('small', {}, `± ${ctx.format.metric(e.metric, v.sd)}`)));
    box.append(kv([
      ['Seeds', v.seeds.map((s) => `${s.seed}: ${ctx.format.metric(e.metric, s.value)}`).join(' · ')],
      ['Lines', v.lines ? v.lines.map((l) => r.lineLabel(l)) : null],
      // for all lines n is the sum of the lines' knockdowns (a gene tested in two lines counts twice)
      [v.lines && v.lines.length > 1 ? 'Knockdowns (summed over lines)' : 'Knockdowns', v.seeds[0]?.n ? ctx.format.int(v.seeds[0].n) : null],
    ]));
  } else {
    box.append(ctx.ui.note(problem || 'No value for this combination in scores.json.', problem ? 'warn' : 'info'));
  }
  box.append(section('Open', el('div', { class: 'dlinks' },
    ctx.ui.link({ type: 'model', id: e.set }, r.label(e.set)),
    ctx.ui.link({ type: 'metric', id: e.metric }, r.label(e.metric)),
    line !== 'all' ? ctx.ui.link({ type: 'line', line }, r.lineLabel(line)) : null)));
}, {
  kicker: 'Result',
  title: (e, ctx) => ctx.registry.label(e.set),
  subtitle: (e, ctx) => `${ctx.registry.label(e.metric)} · ${ctx.registry.lineLabel(e.line ?? 'all')}`,
});

registerDetails('gene', async (box, e, ctx) => {
  box.append(fieldList(e));
  const link = pageLink(ctx, 'gene-explorer', { gene: e.gene, line: e.line }, 'Open in the gene explorer');
  if (link) box.append(el('div', { class: 'dlinks' }, link));
}, {
  kicker: 'Knockdown',
  title: (e) => e.gene,
  subtitle: (e, ctx) => (e.line ? ctx.registry.lineLabel(e.line) : ''),
});

registerDetails('space', async (box, e) => {
  box.append(fieldList(e));
}, {
  kicker: 'Space',
  title: (e, ctx) => ctx.registry.label(e.space),
  subtitle: (e, ctx) => ctx.registry.lineLabel(e.line),
});

registerDetails('line', async (box, e, ctx) => {
  const id = e.line ?? e.id;
  let numbers = null;
  try {
    numbers = (await ctx.data.dataset())?.lines?.[id] || null;
  } catch {
    numbers = null;
  }
  box.append(numbers ? kv(Object.entries(numbers).map(([k, v]) => [k.replace(/_/g, ' '), typeof v === 'number' ? ctx.format.int(v) : JSON.stringify(v)])) : fieldList(e));
}, {
  kicker: 'Cell line',
  title: (e, ctx) => ctx.registry.lineLabel(e.line ?? e.id),
});

// ---- the drawer ------------------------------------------------------------------------------------

export function createDetails(ctx) {
  let root = null;
  let body;
  let titleEl;
  let subEl;
  let kickerEl;
  let backBtn;
  let fwdBtn;
  let stack = [];
  let pos = -1;
  let token = 0;
  let returnFocus = null;

  function build() {
    if (root) return;
    backBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Back', title: 'Back (Alt+←)', onclick: () => api.back() }, icon('chevron-left'));
    fwdBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Forward', title: 'Forward (Alt+→)', onclick: () => api.forward() }, icon('chevron-right'));
    kickerEl = el('div', { class: 'drawer-kicker' });
    titleEl = el('h2', { class: 'drawer-title', id: 'drawer-title', tabindex: '-1' });
    subEl = el('div', { class: 'drawer-sub' });
    body = el('div', { class: 'drawer-body', tabindex: '-1' });
    root = el('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'drawer-title', 'aria-hidden': 'true' },
      el('div', { class: 'drawer-head' },
        el('div', { class: 'drawer-nav' }, backBtn, fwdBtn),
        el('div', { class: 'drawer-titles' }, kickerEl, titleEl, subEl),
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close details', title: 'Close (Esc)', onclick: () => api.close() }, icon('x'))),
      body);
    root.addEventListener('keydown', (e) => {
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); api.back(); }
      if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); api.forward(); }
    });
    document.body.append(root);
  }

  function heading(entity, def) {
    const r = ctx.registry;
    const kicker = entity.kicker ?? def?.kicker ?? KICKERS[entity.type] ?? entity.type ?? '';
    let title = entity.title;
    let subtitle = entity.subtitle;
    try {
      if (title === undefined && def?.title) title = def.title(entity, ctx);
      if (subtitle === undefined && def?.subtitle) subtitle = def.subtitle(entity, ctx);
    } catch (err) {
      console.error('[atlas] details title failed:', err);
    }
    if (title === undefined || title === null) title = r.label(entity.id ?? entity.set ?? entity.gene ?? entity.type ?? '');
    return { kicker, title: String(title), subtitle: subtitle ? String(subtitle) : '' };
  }

  async function show() {
    const entity = stack[pos];
    const mine = ++token;
    const def = renderers.get(entity.type);
    const head = heading(entity, def);
    kickerEl.textContent = head.kicker;
    titleEl.textContent = head.title;
    subEl.textContent = head.subtitle;
    backBtn.disabled = pos <= 0;
    fwdBtn.disabled = pos >= stack.length - 1;
    // Renderers draw into an attached container (charts need real widths); the spinner sits beside
    // it and only becomes visible if rendering takes a moment (CSS delay).
    const content = el('div', { class: 'drawer-content' });
    body.replaceChildren(content);
    body.scrollTop = 0;
    if (!def) {
      content.append(ctx.ui.note(`There is no details view for "${entity.type}" items yet.`, 'warn'), fieldList(entity));
      return;
    }
    const spinner = ctx.ui.loading(el('div', { class: 'drawer-loading' }));
    body.prepend(spinner);
    try {
      await def.render(content, entity, ctx);
    } catch (err) {
      if (mine !== token) return; // another item was opened meanwhile
      console.error(`[atlas] details for ${entity.type} failed:`, err);
      content.replaceChildren(ctx.ui.note(`These details could not be shown: ${err.message}`, 'error'));
    } finally {
      spinner.remove();
    }
  }

  const api = {
    open(entity, fields) {
      const e = typeof entity === 'string' ? { type: entity, ...(fields || {}) } : entity;
      if (!e || !e.type) {
        console.warn('[atlas] details.open needs an entity with a type, got', entity);
        return;
      }
      build();
      ctx.tooltip.hide();
      const wasOpen = api.isOpen();
      if (!wasOpen) returnFocus = document.activeElement;
      if (wasOpen && sameEntity(stack[pos], e)) return;
      stack = stack.slice(0, pos + 1);
      stack.push(e);
      if (stack.length > 50) stack.shift();
      pos = stack.length - 1;
      root.classList.add('is-open');
      root.setAttribute('aria-hidden', 'false');
      document.body.classList.add('drawer-open');
      show();
      if (!wasOpen) titleEl.focus({ preventScroll: true }); // the heading, so screen readers announce it
    },

    close() {
      if (!root || !api.isOpen()) return;
      token += 1;
      root.classList.remove('is-open');
      root.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('drawer-open');
      stack = [];
      pos = -1;
      if (returnFocus && returnFocus.isConnected && typeof returnFocus.focus === 'function') returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    },

    back() {
      if (pos > 0) {
        pos -= 1;
        show();
      }
    },

    forward() {
      if (pos < stack.length - 1) {
        pos += 1;
        show();
      }
    },

    isOpen() {
      return Boolean(root && root.classList.contains('is-open'));
    },

    current() {
      return pos >= 0 ? stack[pos] : null;
    },

    /** Change the heading of the open item (for renderers that learn a better title while loading). */
    setTitle(title, subtitle) {
      if (!root) return;
      if (title !== undefined && title !== null) titleEl.textContent = String(title);
      if (subtitle !== undefined) subEl.textContent = subtitle ? String(subtitle) : '';
    },

    register: registerDetails,
    renderer: detailsRenderer,
    kv,
    section,
  };

  // Esc closes the drawer (the search palette and menus handle their own Esc first)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && api.isOpen()) {
      e.preventDefault();
      api.close();
    }
  });

  return api;
}
