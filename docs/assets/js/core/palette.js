/**
 * Search / command palette (Ctrl K, ⌘ K or "/"). Searches the pages of site.yaml (with the titles,
 * measures and metrics of their blocks as keywords), the models of models.yaml, the metrics of
 * metrics.yaml, the key findings (findings.yaml), the glossary terms (content/reference/glossary.md:
 * list items that start with a **bold term**) and - once the data are built - the genes of
 * data/index.json, plus a few actions (theme, clear pins).
 *
 *   Page    -> go to the page          Model / metric -> open its details
 *   Finding -> the page with its evidence      Term -> the glossary, scrolled to the term
 *   Gene    -> the gene explorer page (the first page with a `gene-explorer` block) with ?gene=SYM&line=..
 *
 * A cell line in the query ("STRING rpe1", "MYC in K562") is taken out of the search words and used as
 * the line: models open with that line, genes open in that line. Common words (how, is, the, ...) are ignored.
 *
 * Keyboard: ↑ ↓ move, Enter opens, Esc closes. Everything is built from the registries, so new pages,
 * models and metrics are searchable without changes here.
 */
import { el, icon } from './ui.js';
import { slugify } from './md.js';

const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
const PLACEHOLDER = `Search pages, models, metrics, genes… (${IS_MAC ? '⌘ K' : 'Ctrl K'})`;
const GROUPS = [
  { kind: 'page', label: 'Pages', limit: 8 },
  { kind: 'model', label: 'Models', limit: 8 },
  { kind: 'metric', label: 'Metrics', limit: 6 },
  { kind: 'finding', label: 'Key findings', limit: 4 },
  { kind: 'term', label: 'Glossary', limit: 5 },
  { kind: 'gene', label: 'Genes (knockdowns)', limit: 8 },
  { kind: 'action', label: 'Actions', limit: 4 },
];

/** Words that carry no meaning for the search (taken out of the query). */
const STOP_WORDS = new Set(['how', 'good', 'is', 'the', 'what', 'does', 'of', 'in', 'a', 'an', 'and', 'for', 'on', 'to', 'do', 'which', 'why', 'are']);
const EMPTY_HINT = "Try: a gene name (MYC), a model (STRING), a metric (pds), a term ('QSI') or a model and a line ('STRING rpe1').";

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Score of an item for the query tokens (0 = no match). Every token must match the label or keywords. */
function score(item, tokens) {
  const label = item._label;
  let total = 0;
  for (const t of tokens) {
    let s;
    if (label === t) s = 100;
    else if (label.startsWith(t)) s = 80;
    else if (new RegExp(`(^|[^a-z0-9])${escapeRe(t)}`).test(label)) s = 60;
    else if (label.includes(t)) s = 40;
    else if (item._keywords.includes(t)) s = 14;
    else return 0;
    total += s;
  }
  return total + (item.boost || 0) - label.length * 0.02;
}

/** Wrap the first case-insensitive match of the query in <mark>. */
function highlight(text, query) {
  const q = query.trim();
  const i = q ? norm(text).indexOf(norm(q)) : -1;
  if (i < 0) return [text];
  return [text.slice(0, i), el('mark', {}, text.slice(i, i + q.length)), text.slice(i + q.length)];
}

export function createPalette(ctx) {
  const { registry, router, state } = ctx;
  let items = null;       // static items (pages, models, metrics, actions)
  let genes = null;       // gene items once index.json is loaded
  let genesRequested = false;
  let results = [];
  let active = 0;
  let returnFocus = null;

  const input = el('input', {
    class: 'palette-input', type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list',
    'aria-autocomplete': 'list', placeholder: PLACEHOLDER, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Search',
  });
  const list = el('ul', { class: 'palette-list', id: 'palette-list', role: 'listbox', 'aria-label': 'Results' });
  const status = el('div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  const panel = el('div', { class: 'palette-panel' },
    el('div', { class: 'palette-input-row' }, icon('search', 19), input, el('kbd', {}, 'Esc')),
    list,
    el('div', { class: 'palette-foot' },
      el('span', {}, el('kbd', {}, '↑'), el('kbd', {}, '↓'), 'move'),
      el('span', {}, el('kbd', {}, 'Enter'), 'open'),
      el('span', {}, el('kbd', {}, 'Esc'), 'close')),
    status);
  const root = el('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search', hidden: true },
    el('div', { class: 'palette-scrim', onclick: () => close() }), panel);
  document.body.append(root);

  function geneExplorer() {
    return registry.findBlock('gene-explorer');
  }

  function buildItems() {
    const out = [];
    for (const { section, page } of registry.pages()) {
      // keywords: the page's summary and its blocks' titles, measures and metrics (labels and ids)
      const blockWords = [];
      for (const b of page.blocks) {
        blockWords.push(b.title || '', b.type || '');
        for (const id of [].concat(b.measures || [], b.metrics || [], b.metric || [], b.x_options || [], b.y_options || [])) {
          if (typeof id !== 'string') continue;
          blockWords.push(id, registry.metric(id)?.label || '');
        }
      }
      out.push({
        kind: 'page', label: page.label, sub: section.label, iconName: 'file', hidden: page.hidden,
        keywords: [page.summary, section.label, section.id, page.id, ...blockWords].join(' '),
        run: () => router.go(section.id, page.id),
      });
    }
    for (const m of registry.models()) {
      out.push({
        kind: 'model', label: m.label, sub: [m.groupLabel || m.kind, m.flags.includes('secondary') ? 'secondary' : null].filter(Boolean).join(' · '),
        colour: ctx.colours.model(m.id),
        keywords: [m.id, m.short, m.kind, m.technique, m.head, m.description, m.source].join(' '),
        boost: m.flags.includes('secondary') ? -5 : 0,
        lineAware: true,
        run: (line) => ctx.details.open(line ? { type: 'model', id: m.id, line } : { type: 'model', id: m.id }),
      });
    }
    for (const m of registry.metrics()) {
      out.push({
        kind: 'metric', label: m.label, sub: m.short !== m.label ? m.short : m.groupLabel, iconName: 'metric',
        keywords: [m.id, m.short, m.groupLabel, m.source, String(m.definition || '').slice(0, 240)].join(' '),
        run: () => ctx.details.open({ type: 'metric', id: m.id }),
      });
    }
    const findings = ctx.config.findings?.findings;
    for (const f of Array.isArray(findings) ? findings : []) {
      if (!f || !f.title || !f.link) continue;
      const [sec, pg, anchor] = String(f.link).split('/');
      const hit = registry.resolvePage(sec, pg);
      if (!hit) continue;
      out.push({
        kind: 'finding', label: String(f.title), sub: hit.page.label, iconName: 'info',
        keywords: ctx.md.text(String(f.text || '')).slice(0, 400),
        run: () => router.go(hit.section.id, hit.page.id, {}, f.anchor ? String(f.anchor).split('/').pop() : (anchor || null)),
      });
    }
    const themes = { light: 'Light theme', dark: 'Dark theme', auto: 'Theme follows the system' };
    for (const [value, label] of Object.entries(themes)) {
      out.push({ kind: 'action', label, sub: 'Appearance', iconName: value === 'light' ? 'sun' : value === 'dark' ? 'moon' : 'auto', keywords: 'theme colour color mode appearance', run: () => state.set('theme', value) });
    }
    out.push({ kind: 'action', label: 'Clear pinned models', sub: 'Pins', iconName: 'pin', keywords: 'unpin pins pinned', when: () => state.get('pinned').length > 0, run: () => state.set('pinned', []) });
    return prepare(out);
  }

  function prepare(list) {
    for (const it of list) {
      it._label = norm(it.label);
      it._keywords = norm(it.keywords || '');
    }
    return list;
  }

  async function loadGenes() {
    if (genesRequested) return;
    genesRequested = true;
    const listed = await ctx.data.has('index.json');
    if (listed === false) return; // manifest exists and has no gene index
    try {
      const index = await ctx.data.index();
      const target = geneExplorer();
      const order = registry.lines().map((l) => l.id);
      genes = prepare(Object.entries(index.genes || {}).map(([gene, lines]) => {
        const sorted = [...lines].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        return {
          kind: 'gene', label: gene, iconName: 'gene', gene, lines: sorted,
          sub: sorted.map((l) => registry.lineLabel(l)).join(' · '),
          lineAware: true,
          run: (asked) => {
            const current = router.params().line;
            const line = sorted.includes(asked) ? asked : sorted.includes(current) ? current : sorted[0];
            if (!target) {
              ctx.details.open({ type: 'gene', gene, line });
              return;
            }
            router.go(target.section.id, target.page.id, { gene, line });
          },
        };
      }));
      if (!root.hidden) update();
    } catch (err) {
      console.warn('[atlas] the gene search index is not available:', err.message);
    }
  }

  /** Glossary terms: list items of the glossary page's markdown that start with a **bold term**. */
  let terms = null;
  let termsRequested = false;
  async function loadTerms() {
    if (termsRequested) return;
    termsRequested = true;
    let hit = null;
    let src = null;
    for (const { section, page } of registry.pages()) {
      const b = page.blocks.find((x) => x.type === 'markdown' && /glossary\.md$/.test(String(x.src || '')));
      if (b) { hit = { section, page }; src = b.src; break; }
    }
    if (!hit) return;
    try {
      const text = await ctx.data.text(`content/${String(src).replace(/^\/+/, '')}`);
      if (!text) return;
      const list = [];
      const re = /^\s*[-*]\s+\*\*([^*]+)\*\*\s*[-–—:]?\s*(.*)$/gm;
      let m;
      while ((m = re.exec(text))) {
        const term = m[1].trim();
        const def = ctx.md.text(m[2]).slice(0, 200);
        list.push({
          kind: 'term', label: term, sub: def.length > 90 ? `${def.slice(0, 89)}…` : def, iconName: 'info', boost: -25,
          keywords: def,
          run: () => router.go(hit.section.id, hit.page.id, {}, `term-${slugify(term)}`),
        });
      }
      terms = prepare(list);
      if (!root.hidden) update();
    } catch (err) {
      console.warn('[atlas] the glossary terms could not be loaded for the search:', err.message);
    }
  }

  /** Split a query into search words and a cell line ("string rpe1" -> {tokens: ['string'], line: 'rpe1'}). */
  function parseQuery(query) {
    const words = norm(query).split(/\s+/).filter(Boolean);
    const lines = registry.lines();
    let line = null;
    const tokens = [];
    for (const w of words) {
      const hitLine = lines.find((l) => norm(l.id) === w || norm(l.label) === w);
      if (hitLine && words.length > 1) { line = hitLine.id; continue; }
      if (STOP_WORDS.has(w) && words.length > 1) continue;
      tokens.push(w);
    }
    return { tokens: tokens.length ? tokens : words.filter((w) => !STOP_WORDS.has(w)), line };
  }
  let queryLine = null;

  function search(query) {
    const parsed = parseQuery(query);
    const { tokens } = parsed;
    queryLine = parsed.line;
    const pool = items.concat(terms || []).filter((it) => !it.when || it.when());
    if (!tokens.length) {
      // no query: the pages of the current section first, then the rest
      const sec = router.current().section;
      const pages = pool.filter((it) => it.kind === 'page');
      const mine = pages.filter((it) => norm(it.sub) === norm(registry.section(sec)?.label));
      return [...(mine.length ? mine : pages.filter((it) => !it.hidden).slice(0, 8)), ...pool.filter((it) => it.kind === 'action').slice(0, 3)];
    }
    let scored = pool.map((it) => [it, score(it, tokens)]).filter(([, s]) => s > 0);
    // a line in the query asks for something line-aware (a model or a gene): rank those first
    if (queryLine) scored = scored.map(([it, sc]) => [it, it.lineAware ? sc + 40 : sc]);
    if (genes && tokens.length === 1 && tokens[0].length >= 2) {
      const t = tokens[0];
      const hits = [];
      for (const g of genes) {
        const label = g._label;
        const s = label === t ? 120 : label.startsWith(t) ? 90 - label.length * 0.5 : (t.length >= 3 && label.includes(t) ? 30 : 0);
        if (s > 0) hits.push([g, s]);
      }
      scored = scored.concat(hits);
    }
    // groups in the order of their best match (fixed order breaks ties)
    const groups = GROUPS.map((g, order) => {
      const hits = scored.filter(([it]) => it.kind === g.kind).sort((a, b) => b[1] - a[1]).slice(0, g.limit);
      return { hits, best: hits.length ? hits[0][1] : -Infinity, order };
    }).filter((g) => g.hits.length);
    groups.sort((a, b) => b.best - a.best || a.order - b.order);
    return groups.flatMap((g) => g.hits.map(([it]) => it));
  }

  function render() {
    const query = input.value;
    results = search(query);
    active = Math.min(active, Math.max(0, results.length - 1));
    const nodes = [];
    let lastKind = null;
    results.forEach((it, i) => {
      if (it.kind !== lastKind) {
        nodes.push(el('li', { class: 'palette-group', role: 'presentation' }, GROUPS.find((g) => g.kind === it.kind)?.label || it.kind));
        lastKind = it.kind;
      }
      nodes.push(el('li', {
        class: 'palette-item', id: `palette-opt-${i}`, role: 'option', 'aria-selected': String(i === active),
        onmousemove: () => { if (active !== i) select(i, false); },
        onclick: () => choose(i),
      },
      el('span', { class: 'palette-item-icon' }, it.colour ? ctx.ui.swatch(it.colour, 'dot') : icon(it.iconName || 'dot', 16)),
      el('span', { class: 'palette-item-text' },
        el('span', { class: 'palette-item-label' }, highlight(it.label, query)),
        it.sub || (queryLine && it.lineAware) ? el('span', { class: 'palette-item-sub' },
          [it.sub, queryLine && it.lineAware && (it.kind !== 'gene' || it.lines?.includes(queryLine)) ? `in ${registry.lineLabel(queryLine)}` : null].filter(Boolean).join(' · ')) : null)));
    });
    if (!results.length) {
      const hint = genes || !query.trim() ? 'Nothing found.' : 'Nothing found. (Gene search becomes available once the data are built.)';
      nodes.push(el('li', { class: 'palette-empty', role: 'presentation' }, hint, el('br'), el('small', {}, EMPTY_HINT)));
    } else if (!query.trim()) {
      nodes.push(el('li', { class: 'palette-empty palette-empty--hint', role: 'presentation' }, el('small', {}, EMPTY_HINT)));
    }
    list.replaceChildren(...nodes);
    status.textContent = results.length ? `${results.length} results` : 'No results';
    select(active, true);
  }

  const update = () => {
    active = 0;
    render();
  };

  function select(i, scroll) {
    active = i;
    for (const node of list.querySelectorAll('.palette-item')) node.setAttribute('aria-selected', String(node.id === `palette-opt-${i}`));
    const node = list.querySelector(`#palette-opt-${i}`);
    if (node) {
      input.setAttribute('aria-activedescendant', node.id);
      if (scroll) node.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function choose(i) {
    const it = results[i];
    if (!it) return;
    close(false);
    try {
      it.run(it.lineAware ? queryLine : undefined);
    } catch (err) {
      console.error('[atlas] search action failed:', err);
    }
  }

  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (results.length) select((active + 1) % results.length, true); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (results.length) select((active - 1 + results.length) % results.length, true); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') e.preventDefault(); // keep focus in the dialog
  });

  function open(query = '') {
    if (!items) items = buildItems();
    returnFocus = document.activeElement;
    ctx.tooltip.hide();
    root.hidden = false;
    document.body.classList.add('palette-open');
    input.value = query;
    update();
    input.focus();
    loadGenes();
    loadTerms();
  }

  function close(restore = true) {
    if (root.hidden) return;
    root.hidden = true;
    document.body.classList.remove('palette-open');
    if (restore && returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }

  /** Rebuild the static items (after a registry change). */
  function refresh() {
    items = null;
  }

  return { open, close, refresh, isOpen: () => !root.hidden };
}
