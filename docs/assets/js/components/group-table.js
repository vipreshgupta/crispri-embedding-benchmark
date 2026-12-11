/**
 * `group-table` block: which knockdowns are predictable - results by response-strength quartile and by
 * response group (docs/data/predictability.json, written by build/sources/predictability.py).
 *
 *   - type: group-table
 *     line: k562                  optional: line shown first (default: the first line)
 *     metric: pds_cosine          optional: metric shown first (picker over the file's metrics)
 *     sets: [string_functional, best_single, fusion_attention_knn]   optional: compared sets (default: all but Train Mean)
 *     sort_by: string_functional  optional: the set whose gain over Train Mean orders the groups (picker)
 *     tables: [quartiles, groups] optional: which tables (default both)
 *
 * Two tables per line: response-strength quartiles (Q1 = weakest) and response groups sorted by the gain of
 * `sort_by` over Train Mean. Each set shows its paired gain over Train Mean with a small bar and the 95%
 * bootstrap interval as a whisker. Group names hover for the GO term (overlap, p); click a group for its genes
 * (each opens the gene details). Only the genes of the spaces set (all nine fusion embeddings) are used.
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

const FILE = 'predictability.json';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function goText(ctx, g) {
  if (!g.go_term) return null;
  const p = isNum(g.go_p) ? (g.go_p < 1e-3 ? g.go_p.toExponential(1) : ctx.format.num(g.go_p, 3)) : '—';
  return `${g.go_term}${g.go_id ? ` (${g.go_id})` : ''}: ${g.go_overlap ?? '?'} of ${g.size} genes, p = ${p}`;
}

/** Gain cell: number + bar from 0 with the interval as a whisker; scale = [low, high] of the table (incl. 0). */
function gainCell(ctx, entry, set, scale, label, tipBase) {
  const { ui, format } = ctx;
  const td = ui.el('td', {});
  if (!entry || !isNum(entry.gain)) {
    td.classList.add('an-muted');
    td.textContent = '—';
    return td;
  }
  const [lo, hi] = scale;
  const pos = (x) => 100 * (Math.max(lo, Math.min(hi, x)) - lo) / (hi - lo || 1);
  const a = pos(Math.min(0, entry.gain));
  const b = pos(Math.max(0, entry.gain));
  const colour = ctx.colours.model(set);
  const clear = isNum(entry.gain_lo) && (entry.gain_lo > 0 || entry.gain_hi < 0);
  const box = ui.el('div', { class: 'an-gain' },
    ui.el('span', { class: 'an-gain-num', style: clear ? { fontWeight: 600 } : null }, format.signed(entry.gain, 3)),
    ui.el('span', { class: 'an-gain-bar', 'aria-hidden': 'true' },
      ui.el('span', { class: 'an-zero', style: { left: `${pos(0)}%` } }),
      ui.el('span', { class: 'an-fill', style: { left: `${a}%`, width: `${b - a}%`, background: colour } }),
      isNum(entry.gain_lo) ? ui.el('span', { class: 'an-whisker', style: { left: `${pos(entry.gain_lo)}%`, width: `${pos(entry.gain_hi) - pos(entry.gain_lo)}%` } }) : null));
  td.append(box);
  ui.bind(td, null, () => ({
    ...tipBase,
    subtitle: `${ctx.registry.label(set)} − Train Mean · ${label}`,
    colour,
    rows: [
      ['Gain over Train Mean', format.signed(entry.gain, 3), { strong: true }],
      ['95% interval', isNum(entry.gain_lo) ? `${format.signed(entry.gain_lo, 3)} to ${format.signed(entry.gain_hi, 3)}` : '—'],
      [ctx.registry.label(set), format.num(entry.mean, 3)],
      ['Knockdowns (paired)', format.int(entry.n_paired)],
    ],
    note: clear ? null : 'The interval includes 0.',
  }));
  return td;
}

function header(ctx, first, sets, metric, extra) {
  const { ui, registry } = ctx;
  const tr = ui.el('tr', {}, ui.el('th', { class: 'an-left', scope: 'col' }, first));
  for (const [label, sub] of extra) tr.append(ui.el('th', { scope: 'col' }, label, sub ? ui.el('span', { class: 'an-sub' }, sub) : null));
  const tm = ui.el('span', {}, registry.label('train_mean'));
  ui.bind(tm, { type: 'model', id: 'train_mean' });
  tr.append(ui.el('th', { scope: 'col' }, tm, ui.el('span', { class: 'an-sub' }, registry.label(metric))));
  for (const s of sets) {
    const name = ui.el('span', {}, registry.label(s));
    ui.bind(name, { type: 'model', id: s });
    tr.append(ui.el('th', { scope: 'col', dataset: { model: s } }, name, ui.el('span', { class: 'an-sub' }, 'gain over Train Mean')));
  }
  return ui.el('thead', {}, tr);
}

async function openGroup(ctx, file, lineId, g, metric, sets) {
  const { ui, registry, format } = ctx;
  const ref = file.reference;
  const show = [...new Set([ref, ...sets])];
  const kd = await ctx.data.knockdowns(lineId).catch(() => null);
  const val = (s, gene) => {
    if (!kd) return null;
    const v = typeof kd.value === 'function' ? kd.value(s, metric, gene) : null;
    return isNum(v) ? v : null;
  };
  const main = sets[0];
  const genes = [...g.genes].map((gene) => ({ gene, ref: val(ref, gene), main: val(main, gene) }))
    .map((x) => ({ ...x, gain: isNum(x.ref) && isNum(x.main) ? x.main - x.ref : null }))
    .sort((a, b) => (isNum(b.gain) ? b.gain : -9) - (isNum(a.gain) ? a.gain : -9) || a.gene.localeCompare(b.gene));
  const rows = ui.el('div', {},
    ui.el('div', { class: 'an-gene-row is-head' }, ui.el('span', {}, 'Knockdown'), ui.el('span', { class: 'an-num' }, registry.label(ref)), ui.el('span', { class: 'an-num' }, registry.label(main)), ui.el('span', { class: 'an-num' }, 'gain')),
    genes.map((x) => ui.el('div', { class: 'an-gene-row' },
      ui.entity({ type: 'gene', gene: x.gene, line: lineId }, x.gene),
      ui.el('span', { class: 'an-num' }, format.num(x.ref, 3)),
      ui.el('span', { class: 'an-num' }, format.num(x.main, 3)),
      ui.el('span', { class: 'an-num' }, format.signed(x.gain, 3)))));
  const setRows = show.map((s) => {
    const e = g[s]?.[metric];
    return [registry.label(s), e ? `${format.num(e.mean, 3)}${isNum(e.gain) ? ` (gain ${format.signed(e.gain, 3)} [${format.signed(e.gain_lo, 3)}, ${format.signed(e.gain_hi, 3)}])` : ''} · n ${e.n}` : '—'];
  });
  const box = ui.el('div', {},
    ctx.details.section(null, ctx.details.kv([
      ['Line', registry.lineLabel(lineId)],
      ['Knockdowns', format.int(g.n)],
      ['Silhouette', format.num(g.silhouette, 3)],
      ['Mean response strength', format.num(g.strength, 2)],
      ['GO term', goText(ctx, g) || 'none'],
      ['GO name used', g.go_clear ? 'yes (clear: p < 1e-4, ≥ 3 genes)' : 'no (no clear GO theme)'],
    ])),
    ctx.details.section(`${registry.label(metric)} (mean over the group)`, ctx.details.kv(setRows)),
    ctx.details.section(`Knockdowns, by ${registry.label(main)} gain`, kd ? rows : ui.note('The per-knockdown values could not be loaded; the gene list follows.', 'warn'),
      kd ? null : ui.el('div', { class: 'an-genes' }, g.genes.map((gene) => ui.entity({ type: 'gene', gene, line: lineId }, gene)))),
    ctx.details.section('How the groups are made', ui.el('p', { class: 'prose prose--sm' }, `${file.method?.groups || ''} ${file.method?.genes || ''}`)));
  ctx.details.open({ type: 'html', kicker: 'Response group', title: g.go_clear ? g.name : `Group ${g.id}`, subtitle: `${registry.lineLabel(lineId)} · ${g.n} knockdowns`, node: box });
}

registerComponent('group-table', {
  async render(el, block, ctx) {
    const { ui, registry, format } = ctx;
    await loadCss();
    const file = await ctx.data.json(FILE);
    const ref = file.reference;
    const sets = (block.sets || file.sets.filter((s) => s !== ref)).filter((s) => file.sets.includes(s) && s !== ref);
    if (!sets.length) throw new Error(`group-table: none of the sets ${JSON.stringify(block.sets)} is in ${FILE}.`);
    const lines = file.lines.filter((l) => file.by_line[l]);
    const tables = block.tables || ['quartiles', 'groups'];
    const st = ctx.blockState;
    if (!lines.includes(st.line)) st.line = lines.includes(block.line) ? block.line : lines[0];
    if (!file.metrics.includes(st.metric)) st.metric = file.metrics.includes(block.metric) ? block.metric : file.metrics[0];
    if (!sets.includes(st.sort)) st.sort = sets.includes(block.sort_by) ? block.sort_by : sets[0];

    const toolbar = ui.el('div', { class: 'bk-toolbar' },
      ui.segmented({ label: 'Line', options: lines.map((l) => ({ value: l, label: registry.lineLabel(l) })), value: st.line, onChange: (v) => { st.line = v; draw(); } }),
      ui.segmented({ label: 'Metric', options: file.metrics.map((m) => ({ value: m, label: registry.label(m) })), value: st.metric, onChange: (v) => { st.metric = v; draw(); } }),
      tables.includes('groups') && sets.length > 1
        ? ui.select({ label: 'Sort groups by gain of', options: sets.map((s) => ({ value: s, label: registry.label(s) })), value: st.sort, onChange: (v) => { st.sort = v; draw(); } })
        : null);
    const holder = ui.el('div');
    el.append(toolbar, holder);

    function draw() {
      const L = file.by_line[st.line];
      const m = st.metric;
      const lineLabel = registry.lineLabel(st.line);
      const parts = [];
      const allRows = [...L.quartiles, ...L.groups];
      const ends = allRows.flatMap((r) => sets.flatMap((s) => { const e = r[s]?.[m]; return e ? [e.gain_lo ?? e.gain, e.gain_hi ?? e.gain].filter(isNum) : []; }));
      const scale = [Math.min(0, ...ends), Math.max(0, ...ends)];
      const nameCount = new Map();
      for (const g of L.groups) if (g.go_clear) nameCount.set(g.name, (nameCount.get(g.name) || 0) + 1);

      if (tables.includes('quartiles')) {
        const body = ui.el('tbody');
        for (const q of L.quartiles) {
          const head = ui.el('span', {}, q.label);
          ui.bind(head, null, { title: `${q.label}, ${lineLabel}`, subtitle: 'Response-strength quartile', rows: [['Strength (noise removed)', `${format.num(q.lo, 2)} to ${format.num(q.hi, 2)}`], ['Knockdowns', format.int(q.n)]], note: file.method?.strength });
          const tr = ui.el('tr', {}, ui.el('th', { scope: 'row' }, head),
            ui.el('td', { class: 'an-num' }, `${format.num(q.lo, 2)}–${format.num(q.hi, 2)}`),
            ui.el('td', { class: 'an-num' }, format.int(q.n)),
            ui.el('td', { class: 'an-num' }, format.num(q[ref]?.[m]?.mean, 3)));
          for (const s of sets) tr.append(gainCell(ctx, q[s]?.[m], s, scale, `${q.label} · ${registry.label(m)}`, { title: `${q.label}, ${lineLabel}` }));
          body.append(tr);
        }
        parts.push(ui.el('h4', { class: 'an-section-title' }, `By response strength (${lineLabel})`),
          ui.el('div', { class: 'bk-scroll' }, ui.el('table', { class: 'an-table', 'aria-label': 'By response-strength quartile' },
            header(ctx, 'Quartile', sets, m, [['Strength', 'noise removed'], ['n', null]]), body)));
        const rhoTm = L.rho?.[`${ref}:${m}`];
        const rhoGain = L.rho?.[`${st.sort}-gain:${m}`];
        if (rhoTm) {
          parts.push(ui.el('p', { class: 'an-rho' },
            'Spearman ρ of response strength with Train Mean ', registry.label(m), ': ', ui.el('strong', {}, format.num(rhoTm.rho, 2)),
            rhoGain ? [' · with the gain of ', registry.label(st.sort), ': ', ui.el('strong', {}, format.num(rhoGain.rho, 2))] : null,
            ` (n = ${format.int(rhoTm.n)} knockdowns).`));
        }
      }

      if (tables.includes('groups')) {
        const groups = [...L.groups].sort((a, b) => (b[st.sort]?.[m]?.gain ?? -9) - (a[st.sort]?.[m]?.gain ?? -9));
        const body = ui.el('tbody');
        for (const g of groups) {
          const name = ui.el('span', { class: ['an-group-name', !g.go_clear && 'is-unclear'] }, g.go_clear ? g.name : `Group ${g.id}: no clear GO theme`,
            g.go_clear && nameCount.get(g.name) > 1 ? ui.el('span', { class: 'an-muted' }, ` (group ${g.id})`) : null);
          name.tabIndex = 0;
          name.setAttribute('role', 'button');
          name.classList.add('is-interactive');
          ui.bind(name, null, () => ({
            title: g.go_clear ? g.name : `Group ${g.id}`,
            subtitle: `Response group · ${lineLabel} · ${g.n} knockdowns`,
            rows: [
              ['GO term', g.go_term || 'none'],
              ['Overlap', isNum(g.go_overlap) ? `${g.go_overlap} of ${g.size} genes` : '—'],
              ['p (hypergeometric)', isNum(g.go_p) ? g.go_p.toExponential(1) : '—'],
              ['Silhouette', format.num(g.silhouette, 3)],
            ],
            note: g.go_clear ? null : 'The best GO term is not clear enough to name the group (p ≥ 1e-4 or fewer than 3 genes).',
            hint: 'Click for the knockdowns',
          }));
          const open = () => { ctx.tooltip.hide(); openGroup(ctx, file, st.line, g, m, [st.sort, ...sets.filter((s) => s !== st.sort)]); };
          name.addEventListener('click', open);
          name.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
          const tr = ui.el('tr', {}, ui.el('th', { scope: 'row' }, name),
            ui.el('td', { class: 'an-num' }, format.int(g.n)),
            ui.el('td', { class: 'an-num' }, format.num(g.silhouette, 2)),
            ui.el('td', { class: 'an-num' }, format.num(g[ref]?.[m]?.mean, 3)));
          for (const s of sets) tr.append(gainCell(ctx, g[s]?.[m], s, scale, `${g.go_clear ? g.name : `group ${g.id}`} · ${registry.label(m)}`, { title: g.go_clear ? g.name : `Group ${g.id}` }));
          body.append(tr);
        }
        parts.push(ui.el('h4', { class: 'an-section-title' }, `By response group, sorted by the gain of ${registry.label(st.sort)} (${lineLabel})`),
          ui.el('div', { class: 'bk-scroll' }, ui.el('table', { class: 'an-table', 'aria-label': 'By response group' },
            header(ctx, 'Response group', sets, m, [['n', null], ['Silhouette', null]]), body)));
      }
      parts.push(ui.el('p', { class: 'bk-note' },
        `${format.int(L.n_genes)} of ${format.int(L.n_knockdowns)} knockdowns of ${lineLabel}: those with all nine fusion embeddings, where the response groups and strengths are defined. `
        + 'Gain = paired mean difference to Train Mean (bar; whisker = 95% bootstrap interval, bold = excludes 0). Click a group for its knockdowns.'));
      holder.replaceChildren(...parts);
    }
    draw();
  },
});
