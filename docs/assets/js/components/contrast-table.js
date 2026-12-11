/**
 * `contrast-table` block: paired differences between two models with bootstrap 95% intervals
 * (docs/data/contrasts.json, written by build/sources/contrasts.py).
 *
 *   - type: contrast-table
 *     contrasts: [string_vs_tm, attention_knn_vs_string]   optional: contrast ids, in this order (default: all in the file)
 *     metrics: [pds_cosine, delta_pearson]        optional: metrics offered (default: all in the file)
 *     metric: pds_cosine                          optional: metric shown first
 *     lines: [all, k562, rpe1, hepg2, jurkat]     optional: columns ('all' = pooled over the lines)
 *     view: lines                                 lines (metric picker, one column per line; default) |
 *                                                 metrics (line picker, one column per metric)
 *     picker: true                                show the view / metric / line pickers (default true)
 *
 * Each cell: A − B as "difference [low, high]" and a small interval bar around 0. Colour by direction from
 * metrics.yaml: an interval that excludes 0 is solid (blue = A better, red = A worse); otherwise neutral.
 * No p-values. Hover a cell for the numbers, click for a details panel with n, the two means, the seeds
 * and links; model names open the model details.
 */
import { registerComponent } from '../core/registry.js';

const CSS = [
  ['blocks', new URL('../../css/components/blocks.css', import.meta.url).href],
  ['analysis', new URL('../../css/components/analysis.css', import.meta.url).href],
];
function loadCss() {
  return Promise.all(CSS.map(([key, href]) => {
    let link = document.querySelector(`link[data-${key}-css]`);
    if (!link) {
      link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute(`data-${key}-css`, '');
      link.ready = new Promise((resolve) => { link.onload = resolve; link.onerror = resolve; });
      document.head.append(link);
    }
    return link.ready || Promise.resolve();
  }));
}

const FILE = 'contrasts.json';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** 'better' | 'worse' | 'neutral' for a result (direction from metrics.yaml). */
function verdict(ctx, r) {
  if (!r || !isNum(r.lo) || !isNum(r.hi)) return 'neutral';
  if (r.lo <= 0 && r.hi >= 0) return 'neutral';
  const lower = ctx.registry.metric(r.metric)?.direction === 'lower';
  const up = r.lo > 0;
  return up !== lower ? 'better' : 'worse';
}

function cellColours(ctx, v) {
  if (v === 'neutral') return { bg: '', fg: '' };
  const bg = ctx.colours.diverging(v === 'better' ? 0.5 : -0.5);
  return { bg, fg: ctx.colours.textOn(bg) };
}

/** Digits for differences: one more than the metric uses (differences are small), at least 3. */
const diffDigits = (ctx, metric) => Math.max(3, (ctx.format.digits(metric) ?? 3) + (metric === 'delta_mse' ? 1 : 0));

export function contrastLabel(ctx, c) {
  return c.label || `${ctx.registry.label(c.a)} − ${ctx.registry.label(c.b)}`;
}

/** Name cell: "A − B" with both models as clickable terms. */
function nameNode(ctx, c, onlyLines) {
  const { ui } = ctx;
  return ui.el('div', {},
    ui.el('div', { class: 'an-contrast-name' },
      ui.entity({ type: 'model', id: c.a }, ctx.registry.label(c.a)),
      ui.el('span', { class: 'an-minus' }, '−'),
      ui.entity({ type: 'model', id: c.b }, ctx.registry.label(c.b))),
    c.label ? ui.el('span', { class: 'an-contrast-note' }, c.label) : null,
    onlyLines ? ui.el('span', { class: 'an-contrast-note' }, `only ${onlyLines}`) : null);
}

function tooltip(ctx, c, r, lineLabel) {
  const { registry, format } = ctx;
  const d = diffDigits(ctx, r.metric);
  const v = verdict(ctx, r);
  return {
    title: `${registry.label(c.a)} − ${registry.label(c.b)}`,
    subtitle: `${registry.label(r.metric)} · ${lineLabel}`,
    rows: [
      ['Difference', format.signed(r.diff, d), { strong: true }],
      ['95% interval', `${format.signed(r.lo, d)} to ${format.signed(r.hi, d)}`],
      [registry.label(c.a), format.num(r.mean_a, d)],
      [registry.label(c.b), format.num(r.mean_b, d)],
      ['Knockdowns', format.int(r.n)],
      r.excluded_fallback ? ['Left out (fallback)', format.int(r.excluded_fallback)] : null,
    ],
    note: v === 'neutral' ? 'The interval includes 0: no clear difference.'
      : `${registry.label(c.a)} is ${v} than ${registry.label(c.b)} (${registry.metric(r.metric)?.direction === 'lower' ? 'lower' : 'higher'} is better).`,
    hint: 'Click for details',
  };
}

function openDetails(ctx, file, c, r, lineLabel) {
  const { ui, registry, format } = ctx;
  const d = diffDigits(ctx, r.metric);
  const others = file.results.filter((x) => x.contrast === c.id && x.metric === r.metric);
  const lineName = (id) => (id === 'all' ? 'Pooled (lines)' : registry.lineLabel(id));
  const table = ui.el('table', { class: 'an-table' },
    ui.el('thead', {}, ui.el('tr', {},
      ui.el('th', { class: 'an-left' }, 'Line'), ui.el('th', {}, 'Difference'), ui.el('th', {}, '95% interval'), ui.el('th', {}, 'n'))),
    ui.el('tbody', {}, others.map((x) => ui.el('tr', {},
      ui.el('th', { scope: 'row' }, lineName(x.line)),
      ui.el('td', { class: 'an-num' }, format.signed(x.diff, d)),
      ui.el('td', { class: 'an-num' }, `${format.signed(x.lo, d)} to ${format.signed(x.hi, d)}`),
      ui.el('td', { class: 'an-num' }, format.int(x.n))))));
  const seeds = (s) => (typeof s === 'string' ? s.replace(/^seeds /, '') : s);
  const box = ui.el('div', {},
    ctx.details.section(null, ctx.details.kv([
      ['Difference', `${format.signed(r.diff, d)} (${registry.label(r.metric)}, ${registry.metric(r.metric)?.direction === 'lower' ? 'lower' : 'higher'} is better)`],
      ['95% interval', `${format.signed(r.lo, d)} to ${format.signed(r.hi, d)}`],
      [`Mean ${registry.label(c.a)}`, format.num(r.mean_a, d)],
      [`Mean ${registry.label(c.b)}`, format.num(r.mean_b, d)],
      ['Knockdowns compared', format.int(r.n)],
      ['Left out (Train Mean fallback)', r.excluded_fallback ? format.int(r.excluded_fallback) : '0'],
      r.line === 'all' ? ['Lines pooled', (r.lines || []).map((l) => registry.lineLabel(l)).join(', ')] : null,
      r.seeds_a ? [`Seeds ${registry.label(c.a)}`, seeds(r.seeds_a)] : null,
      r.seeds_b ? [`Seeds ${registry.label(c.b)}`, seeds(r.seeds_b)] : null,
    ].filter(Boolean))),
    ctx.details.section('All lines', ui.el('div', { class: 'bk-scroll' }, table)),
    ctx.details.section('How it is computed', ui.el('p', { class: 'prose prose--sm' },
      `${file.method?.estimate || ''} ${file.method?.pairing || ''} ${file.method?.interval || ''} ${r.line === 'all' ? file.method?.pooled || '' : ''} ${/de_/.test(r.metric) ? file.method?.seed0 || '' : ''}`),
    ui.el('p', { class: 'prose prose--sm an-muted' }, file.method?.no_tests || '')),
    ctx.details.section('Open', ui.el('div', { class: 'dlinks' },
      ui.link({ type: 'model', id: c.a }), ui.link({ type: 'model', id: c.b }), ui.link({ type: 'metric', id: r.metric }),
      r.line !== 'all' ? ui.link({ type: 'line', line: r.line }) : null)));
  ctx.details.open({ type: 'html', kicker: 'Paired contrast', title: `${registry.label(c.a)} − ${registry.label(c.b)}`, subtitle: `${registry.label(r.metric)} · ${lineLabel}`, node: box });
}

function ciCell(ctx, file, c, r, lineLabel, scale, reason) {
  const { ui, format } = ctx;
  const td = ui.el('td', { class: 'an-ci-cell' });
  if (!r) {
    td.classList.add('is-na', 'hatch');
    td.textContent = 'n/a';
    ui.bind(td, null, { title: contrastLabel(ctx, c), subtitle: lineLabel, note: reason || 'This contrast was not computed for this line.' });
    return td;
  }
  const v = verdict(ctx, r);
  const { bg, fg } = cellColours(ctx, v);
  td.classList.add(`is-${v}`);
  if (bg) { td.style.background = bg; td.style.color = fg; }
  const base = diffDigits(ctx, r.metric);
  const tiny = [r.lo, r.hi].some((x) => isNum(x) && x !== 0 && Math.abs(x) < 0.5 * 10 ** -base);
  const d = tiny ? base + 1 : base;
  const pos = (x) => `${(50 + 50 * Math.max(-1, Math.min(1, x / scale))).toFixed(1)}%`;
  td.append(
    ui.el('span', { class: 'an-diff' }, format.signed(r.diff, d)),
    ui.el('span', { class: 'an-ci' }, `[${format.signed(r.lo, d)}, ${format.signed(r.hi, d)}]`),
    ui.el('span', { class: 'an-ci-bar', 'aria-hidden': 'true' },
      ui.el('span', { class: 'an-zero', style: { left: '50%' } }),
      ui.el('span', { class: 'an-whisker', style: { left: pos(r.lo), width: `calc(${pos(r.hi)} - ${pos(r.lo)})` } }),
      ui.el('span', { class: 'an-point', style: { left: pos(r.diff) } })));
  td.tabIndex = 0;
  td.setAttribute('role', 'button');
  td.setAttribute('aria-label', `${contrastLabel(ctx, c)}, ${ctx.registry.label(r.metric)}, ${lineLabel}: ${format.signed(r.diff, d)}`);
  ui.bind(td, null, () => tooltip(ctx, c, r, lineLabel));
  const open = () => { ctx.tooltip.hide(); openDetails(ctx, file, c, r, lineLabel); };
  td.addEventListener('click', open);
  td.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  return td;
}

function markPinned(root, ctx) {
  const pinned = new Set(ctx.state.get('pinned') || []);
  for (const tr of root.querySelectorAll('tr[data-a]')) tr.classList.toggle('is-pinned', pinned.has(tr.dataset.a) || pinned.has(tr.dataset.b));
}

registerComponent('contrast-table', {
  async render(el, block, ctx) {
    const { ui, registry } = ctx;
    await loadCss();
    const file = await ctx.data.json(FILE);
    const byId = new Map(file.contrasts.map((c) => [c.id, c]));
    const contrasts = (block.contrasts || file.contrasts.map((c) => c.id)).map((id) => {
      if (!byId.has(id)) throw new Error(`contrast-table: no contrast "${id}" in ${FILE} (it has ${[...byId.keys()].join(', ')}).`);
      return byId.get(id);
    });
    const metrics = (block.metrics || file.metrics).filter((m) => file.metrics.includes(m));
    if (!metrics.length) throw new Error(`contrast-table: none of the metrics ${JSON.stringify(block.metrics)} is in ${FILE}.`);
    const lineIds = block.lines || ['all', ...file.lines];
    const lineLabel = (id) => (id === 'all' ? 'Pooled' : registry.lineLabel(id));
    const lookup = new Map(file.results.map((r) => [`${r.contrast}|${r.metric}|${r.line}`, r]));
    const skipped = new Map((file.skipped || []).map((s) => [`${s.contrast}|${s.metric}|${s.line}`, s.reason]));

    const st = ctx.blockState;
    if (!['lines', 'metrics'].includes(st.view)) st.view = block.view === 'metrics' ? 'metrics' : 'lines';
    if (!metrics.includes(st.metric)) st.metric = metrics.includes(block.metric) ? block.metric : metrics[0];
    if (!lineIds.includes(st.line)) st.line = lineIds[0];

    const holder = ui.el('div');
    const pickers = ui.el('div', { class: 'bk-toolbar' });
    if (block.picker !== false) el.append(pickers);
    el.append(holder);

    function reason(c, metric, line) {
      const s = skipped.get(`${c.id}|${metric}|${line}`);
      if (s) return s;
      if (line === 'all') return 'Pooled only when the contrast exists in two or more lines.';
      const m = registry.model(c.a)?.lines || registry.model(c.b)?.lines;
      if (m && !m.includes(line)) return `${registry.label(c.a)} or ${registry.label(c.b)} only runs in ${m.map((l) => registry.lineLabel(l)).join(', ')}.`;
      return 'No result for this line.';
    }
    function onlyLines(c) {
      const ls = [...new Set(file.results.filter((r) => r.contrast === c.id && r.line !== 'all').map((r) => r.line))];
      return ls.length < file.lines.length ? ls.map((l) => registry.lineLabel(l)).join(', ') : null;
    }

    function drawPickers() {
      if (block.picker === false) return;
      const view = ui.segmented({ label: 'Columns', options: [{ value: 'lines', label: 'Lines' }, { value: 'metrics', label: 'Metrics' }], value: st.view, onChange: (v) => { st.view = v; drawPickers(); draw(); } });
      const second = st.view === 'lines'
        ? ui.select({ label: 'Metric', options: metrics.map((m) => ({ value: m, label: registry.label(m) })), value: st.metric, onChange: (v) => { st.metric = v; draw(); } })
        : ui.select({ label: 'Line', options: lineIds.map((l) => ({ value: l, label: l === 'all' ? 'Pooled over the lines' : registry.lineLabel(l) })), value: st.line, onChange: (v) => { st.line = v; draw(); } });
      const legend = ui.el('div', { class: 'an-legend' },
        ui.el('span', {}, ui.el('span', { class: 'an-chip', style: { background: ctx.colours.diverging(0.5) } }), 'first model better'),
        ui.el('span', {}, ui.el('span', { class: 'an-chip', style: { background: ctx.colours.diverging(-0.5) } }), 'first model worse'),
        ui.el('span', {}, ui.el('span', { class: 'an-chip', style: { background: 'var(--surface)' } }), 'interval includes 0'));
      pickers.replaceChildren(view, second, ui.el('span', { class: 'grow' }), legend);
    }

    function draw() {
      const cols = st.view === 'lines'
        ? lineIds.map((l) => ({ key: l, metric: st.metric, line: l, label: lineLabel(l), sub: l === 'all' ? `${file.lines.length} lines` : null }))
        : metrics.map((m) => ({ key: m, metric: m, line: st.line, label: registry.label(m), sub: registry.metric(m)?.direction === 'lower' ? 'lower is better' : 'higher is better' }));
      // interval bars share a scale per column
      const scale = new Map(cols.map((col) => {
        const xs = contrasts.flatMap((c) => { const r = lookup.get(`${c.id}|${col.metric}|${col.line}`); return r ? [Math.abs(r.lo), Math.abs(r.hi)] : []; });
        return [col.key, Math.max(1e-9, ...xs)];
      }));
      const head = ui.el('tr', {}, ui.el('th', { class: 'an-left', scope: 'col' }, 'Contrast (A − B)'));
      for (const col of cols) {
        const th = ui.el('th', { scope: 'col', class: col.line === 'all' && st.view === 'lines' ? 'is-mean' : null });
        const label = ui.el('span', {}, col.label);
        if (st.view === 'metrics') ui.bind(label, { type: 'metric', id: col.metric });
        else if (col.line !== 'all') ui.bind(label, { type: 'line', line: col.line });
        else ui.bind(label, null, { title: 'Pooled over the lines', note: file.method?.pooled });
        th.append(label);
        if (col.sub) th.append(ui.el('span', { class: 'an-sub' }, col.sub));
        head.append(th);
      }
      const body = ui.el('tbody');
      for (const c of contrasts) {
        const tr = ui.el('tr', { dataset: { a: c.a, b: c.b } }, ui.el('th', { scope: 'row' }, nameNode(ctx, c, onlyLines(c))));
        for (const col of cols) {
          const r = lookup.get(`${c.id}|${col.metric}|${col.line}`);
          const td = ciCell(ctx, file, c, r, lineLabel(col.line), scale.get(col.key), r ? null : reason(c, col.metric, col.line));
          if (col.line === 'all' && st.view === 'lines') td.classList.add('is-mean');
          tr.append(td);
        }
        body.append(tr);
      }
      const table = ui.el('table', { class: 'an-table', 'aria-label': block.title || 'Paired contrasts' }, ui.el('thead', {}, head), body);
      const ctxt = st.view === 'lines' ? registry.label(st.metric) : lineLabel(st.line);
      holder.replaceChildren(
        ui.el('div', { class: 'bk-scroll' }, table),
        ui.el('p', { class: 'bk-note' },
          `${ctxt}: mean paired difference over knockdowns [95% bootstrap interval, ${ctx.format.int(file.n_boot)} resamples]. `
          + 'Knockdowns predicted with the Train Mean fallback by either model are left out; hover for n. '
          + 'Pooled = mean of the line differences, resampling within each line. No p-values; intervals reflect knockdown-to-knockdown noise, not split seeds.'));
      markPinned(holder, ctx);
    }
    drawPickers();
    draw();
  },
  update(el, block, ctx) {
    markPinned(el, ctx);
  },
});
