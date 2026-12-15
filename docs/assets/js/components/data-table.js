/**
 * `data-table` block: a sortable, filterable table with CSV download.
 *
 *   - {type: data-table, source_data: dataset}            one row per cell line (dataset.json) + overlap note
 *   - {type: data-table, source_data: settings-single}    one row per embedding × line: kNN share, most common
 *                                                          k / alpha, variant and post-processing; per-fold details
 *   - {type: data-table, source_data: settings-fusion}    one row per fusion run × line: chosen candidate, head
 *                                                          parameter, epochs; per-fold details
 *   - {type: data-table, source_data: scores, sets: {kinds: [fusion]}, line_picker: true, metrics: [...]}
 *                                                          rows = sets, columns = metrics (4-line mean or one line)
 *   - {type: data-table, source_data: manifest}           the data files, sizes and build time
 *   - {type: data-table, source_data: models | metrics}   the registries
 *
 * Every table: click a header to sort (again to reverse), type in the filter box to keep matching rows,
 * download what is shown as CSV (raw numbers), sticky header, hover a row for a tooltip, click it for details.
 * Pinned models are highlighted.
 */
import { registerComponent } from '../core/registry.js';

// ---- shared stylesheet of this group of blocks (added once) ------------------------------------
const CSS_HREF = new URL('../../css/components/blocks.css', import.meta.url).href;
function blocksCss() {
  let link = document.querySelector('link[data-blocks-css]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS_HREF;
    link.dataset.blocksCss = '';
    link.ready = new Promise((resolve) => { link.onload = resolve; link.onerror = resolve; });
    document.head.append(link);
  }
  return link.ready || Promise.resolve();
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Most frequent key of a {key: count} object (ties: first), or null. */
function modeOf(counts) {
  let best = null;
  for (const [k, n] of Object.entries(counts || {})) if (best === null || n > counts[best]) best = k;
  return best;
}

/** "a 7 · b 2" from a {key: count} object, most frequent first. */
function countsText(counts, label = (k) => k) {
  return Object.entries(counts || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${label(k)} ${n}`).join(' · ');
}

/** "dropout 0.1 · weight decay 0.0001" from an object of settings. */
function settingsText(obj) {
  if (!obj || typeof obj !== 'object') return obj === null || obj === undefined ? '' : String(obj);
  return Object.entries(obj).map(([k, v]) => `${k.replace(/_/g, ' ')} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ');
}

// ================================================================================================
// sources: each returns {columns, rows, note?, meta?, controls?, firstSticky?, csvName}
//   column: {key, label, num?, title?, value(row) (sort + CSV), render(row)? (cell content), cell(row)? -> {entity, tooltip}}
//   row:    {entity?, tooltip?(), model?, expand?() -> Node, search (text matched by the filter)}
// ================================================================================================

async function sourceDataset(ctx) {
  const { registry, format, ui } = ctx;
  const d = await ctx.data.dataset();
  const fields = d.fields || {};
  const rows = registry.lines().filter((l) => d.lines?.[l.id]).map((l) => {
    const x = d.lines[l.id];
    return {
      line: l, x,
      entity: { type: 'line', line: l.id },
      search: l.label,
      tooltip: () => ({ title: l.label, subtitle: 'Cell line', rows: [['Knockdowns', format.int(x.n_knockdowns)], ['Cells', format.int(x.n_cells)], ['Panel genes', format.int(x.n_panel_genes)]] }),
    };
  });
  const int = (key, label, get) => ({ key, label, num: true, title: fields[key] || fields[key.split('.')[0]], value: (r) => get(r.x) ?? null, render: (r) => format.int(get(r.x)) });
  const columns = [
    { key: 'line', label: 'Cell line', value: (r) => r.line.label, render: (r) => ui.el('span', { class: 'dt-name' }, r.line.label) },
    int('n_knockdowns', 'Knockdowns', (x) => x.n_knockdowns),
    int('n_cells', 'Cells', (x) => x.n_cells),
    int('n_control_cells', 'Control cells', (x) => x.n_control_cells),
    int('n_panel_genes', 'Panel genes', (x) => x.n_panel_genes),
    { key: 'cpk', label: 'Cells per knockdown (min · median · max)', num: true, title: fields.cells_per_knockdown, value: (r) => r.x.cells_per_knockdown?.median ?? null, render: (r) => { const c = r.x.cells_per_knockdown || {}; return `${format.int(c.min)} · ${format.int(c.median)} · ${format.int(c.max)}`; } },
    int('evaluation', 'Cells scored', (x) => x.evaluation?.n_cells),
    int('n_alignment_genes', 'Alignment genes', (x) => x.n_alignment_genes),
  ];
  const o = d.overlap || {};
  const k = o.knockdowns_in_n_lines || {};
  const note = ui.el('p', { class: 'dt-footnote' },
    ui.el('strong', {}, 'Overlap. '),
    Object.keys(k).length ? `Knockdowns benchmarked in 1, 2, 3 and all 4 lines: ${['1', '2', '3', '4'].map((n) => format.int(k[n])).join(', ')}. ` : '',
    isNum(o.panel_genes_shared_all) ? `Panel genes measured in every line: ${format.int(o.panel_genes_shared_all)} of ${format.int(o.panel_genes_union)} measured in at least one. ` : '',
    evalText(d, format));
  return { columns, rows, note, csvName: 'cell_lines' };
}

/** Plain sentence on the scored cells, from the numbers of dataset.json (not the raw field description). */
function evalText(d, format) {
  const ev = Object.values(d.lines || {}).map((x) => x.evaluation).filter(Boolean);
  if (!ev.length) return '';
  const maxCells = [...new Set(ev.map((e) => e.max_cells_per_knockdown))];
  const ctrl = [...new Set(ev.map((e) => e.n_control_cells))];
  return `Cells scored: a seeded subsample of at most ${maxCells.map((n) => format.int(n)).join(' / ')} cells per knockdown, plus ${ctrl.map((n) => format.int(n)).join(' / ')} control cells per line.`;
}

/** Line filter shared by the settings tables: '' = all lines. */
function lineControl(ctx, onChange) {
  const options = [{ value: '', label: 'All lines' }, ...ctx.registry.lines().map((l) => ({ value: l.id, label: l.label }))];
  return ctx.ui.select({ label: 'Cell line', options, value: ctx.blockState.line || '', onChange: (v) => { ctx.blockState.line = v; onChange(); } });
}

async function sourceSettingsSingle(ctx) {
  const { registry, format, ui } = ctx;
  const s = await ctx.data.settings();
  const labels = s.labels || {};
  const variantLabel = (v) => (v ? (labels.variant?.[v] || '') : '');
  const postLabel = (p) => (p ? labels.post?.[p] || p : '');
  const headLabel = (h) => labels.head?.[h] || h;
  const rows = [];
  for (const [set, byLine] of Object.entries(s.single || {})) {
    const model = registry.model(set);
    for (const l of registry.lines()) {
      const x = byLine?.[l.id];
      if (!x) continue;
      const sum = x.summary || {};
      const knn = sum.head?.knn ?? null;
      const paramHead = sum.param_mode_head || modeOf(sum.head_counts);
      const variant = variantLabel(sum.variant_mode);
      const post = postLabel(sum.post_mode);
      const chosen = set === 'best_single' ? (s.best_single?.[l.id] || []) : null;
      rows.push({
        set, line: l, sum, folds: x.folds || [], model: set,
        entity: { type: 'model', id: set },
        search: `${registry.label(set)} ${l.label} ${variant} ${post}`,
        knn, paramHead, variant, post, chosen,
        tooltip: () => ({
          title: registry.label(set),
          subtitle: `${l.label} · ${sum.n_folds ?? x.folds?.length ?? '?'} outer folds`,
          colour: ctx.colours.model(set),
          rows: [
            ['Heads', countsText(sum.head_counts, headLabel)],
            ['k / alpha', countsText(sum.params?.[paramHead], (k) => `${labels.param?.[paramHead] || ''} ${k}`)],
            sum.variants ? ['Variants', countsText(sum.variants, (v) => variantLabel(v) || 'default')] : null,
            ['Post-processing', countsText(sum.posts, postLabel)],
            chosen && chosen.length ? ['Chosen embedding', countsText(chosen.reduce((a, c) => ({ ...a, [c.chosen]: (a[c.chosen] || 0) + 1 }), {}), (k) => registry.label(k))] : null,
          ],
        }),
        expand: () => {
          const best = new Map((chosen || []).map((c) => [c.fold, c]));
          const showModel = Boolean(chosen);
          return ui.el('table', { class: 'dt-subtable' },
            ui.el('thead', {}, ui.el('tr', {}, ['Fold', showModel ? 'Embedding' : null, 'Head', 'k / alpha', 'Variant', 'Post-processing', 'Inner energy'].filter(Boolean).map((h) => ui.el('th', {}, h)))),
            ui.el('tbody', {}, (x.folds || []).map((f) => ui.el('tr', {},
              ui.el('td', {}, f.fold),
              showModel ? ui.el('td', {}, registry.label(f.model || best.get(f.fold)?.chosen || '')) : null,
              ui.el('td', {}, headLabel(f.head)),
              ui.el('td', { class: 'num' }, f.param ?? '—'),
              ui.el('td', {}, variantLabel(f.variant) || 'default'),
              ui.el('td', {}, postLabel(f.post)),
              ui.el('td', { class: 'num' }, isNum(f.energy) ? format.num(f.energy, 4) : '—')))));
        },
      });
    }
  }
  const columns = [
    { key: 'set', label: 'Embedding', value: (r) => registry.label(r.set), render: (r) => ui.el('span', { class: 'dt-name' }, ui.swatch(ctx.colours.model(r.set), 'dot'), registry.label(r.set)) },
    { key: 'line', label: 'Line', value: (r) => r.line.label },
    { key: 'knn', label: 'kNN share', num: true, title: 'Share of the outer folds whose chosen head is kNN (the rest: ridge).', value: (r) => r.knn, render: (r) => (isNum(r.knn) ? ui.el('span', { class: 'dt-share', style: { '--p': `${Math.round(r.knn * 100)}%` } }, ui.el('i'), format.pct(r.knn, 0)) : '—') },
    { key: 'param', label: 'Most common k / alpha', num: true, title: 'Most often chosen k (kNN head) or alpha (ridge head).', value: (r) => (isNum(Number(r.sum.param_mode)) ? Number(r.sum.param_mode) : null), render: (r) => (r.sum.param_mode === undefined || r.sum.param_mode === null ? '—' : `${labels.param?.[r.paramHead] || ''} = ${r.sum.param_mode}`) },
    { key: 'variant', label: 'Most common variant', title: 'Model variant (pooling, isoform, gene region, ...) chosen most often; "default" = the embedding has one variant.', value: (r) => (r.chosen ? registry.label(modeOf(r.sum.models) || '') : r.variant || 'default') },
    { key: 'post', label: 'Most common post-processing', title: 'L2 normalisation, z-scoring and PCA chosen most often.', value: (r) => r.post },
    { key: 'folds', label: 'Folds', num: true, value: (r) => r.sum.n_folds ?? r.folds.length },
  ];
  const t = s.counts?.total;
  const note = t ? ui.el('p', { class: 'dt-footnote' }, `Over all embedding variants, folds and lines, kNN was chosen in ${format.int(t.variant_folds_knn)} of ${format.int(t.variant_folds)} choices; for the ${registry.models({ kinds: ['single'] }).length} single embeddings in ${format.int(t.single_embedding_folds_knn)} of ${format.int(t.single_embedding_folds)}. Click ▸ for every fold.`) : null;
  return { columns, rows, note, csvName: 'settings_single', lineFilter: true, firstSticky: true };
}

async function sourceSettingsFusion(ctx) {
  const { registry, format, ui } = ctx;
  const s = await ctx.data.settings();
  const rows = [];
  for (const [set, byLine] of Object.entries(s.fusion || {})) {
    for (const l of registry.lines()) {
      const x = byLine?.[l.id];
      if (!x) continue;
      const sum = x.summary || {};
      const cand = settingsText(sum.candidate_mode);
      rows.push({
        set, line: l, sum, model: set,
        entity: { type: 'model', id: set },
        search: `${registry.label(set)} ${l.label} ${cand}`,
        cand,
        tooltip: () => ({
          title: registry.label(set),
          subtitle: `${l.label} · ${sum.n_folds ?? x.folds?.length ?? '?'} outer folds`,
          colour: ctx.colours.model(set),
          rows: Object.entries(sum.candidate || {}).map(([k, c]) => [k.replace(/_/g, ' '), countsText(c)]).concat([
            sum.head_param ? ['Head parameter', countsText(sum.head_param)] : null,
            sum.epochs ? ['Epochs', `${format.num(sum.epochs.mean, 0)} (${sum.epochs.min}–${sum.epochs.max})`] : null,
          ]),
        }),
        expand: () => ui.el('table', { class: 'dt-subtable' },
          ui.el('thead', {}, ui.el('tr', {}, ['Fold', 'Candidate', 'Head parameter', 'Epochs', 'Inner energy'].map((h) => ui.el('th', {}, h)))),
          ui.el('tbody', {}, (x.folds || []).map((f) => ui.el('tr', {},
            ui.el('td', {}, f.fold),
            ui.el('td', {}, settingsText(f.candidate) || '—'),
            ui.el('td', { class: 'num' }, f.head_param ?? '—'),
            ui.el('td', { class: 'num' }, f.epochs ?? '—'),
            ui.el('td', { class: 'num' }, isNum(f.inner_energy) ? format.num(f.inner_energy, 4) : '—'))))),
      });
    }
  }
  const columns = [
    { key: 'set', label: 'Run', value: (r) => registry.label(r.set), render: (r) => ui.el('span', { class: 'dt-name' }, ui.swatch(ctx.colours.model(r.set), 'dot'), registry.label(r.set)) },
    { key: 'line', label: 'Line', value: (r) => r.line.label },
    { key: 'cand', label: 'Most common candidate', title: 'Settings of the fusion chosen most often by the inner cross-validation.', value: (r) => r.cand },
    { key: 'hp', label: 'Most common head parameter', num: true, value: (r) => (r.sum.head_param_mode ?? null) },
    { key: 'epochs', label: 'Epochs (mean)', num: true, value: (r) => r.sum.epochs?.mean ?? null, render: (r) => (r.sum.epochs ? format.num(r.sum.epochs.mean, 0) : '—') },
    { key: 'folds', label: 'Folds', num: true, value: (r) => r.sum.n_folds ?? null },
  ];
  return { columns, rows, csvName: 'settings_fusion', lineFilter: true, firstSticky: true };
}

async function sourceScores(ctx, block) {
  const { registry, format, ui } = ctx;
  const scores = await ctx.data.scores();
  const sets = registry.models(block.sets).filter((m) => scores.sets().includes(m.id));
  const metrics = (block.metrics ? registry.metrics([].concat(block.metrics)) : registry.metrics()).filter((m) => scores.metrics().includes(m.id) && sets.some((s) => scores.has(s.id, m.id)));
  const line = () => ctx.blockState.line || block.line || 'all';
  const rows = sets.map((m) => ({
    set: m.id, model: m.id,
    entity: { type: 'model', id: m.id },
    search: `${m.label} ${m.groupLabel} ${m.kind}`,
    tooltip: () => ({ title: m.label, subtitle: `${m.groupLabel} · ${registry.lineLabel(line())}`, colour: ctx.colours.model(m.id), note: ctx.md.text(m.description || '') }),
  }));
  const best = new Map(); // metric -> best mean among the rows (bold)
  const columns = [
    { key: 'set', label: 'Model', value: (r) => registry.label(r.set), render: (r) => ui.el('span', { class: 'dt-name' }, ui.swatch(ctx.colours.model(r.set), 'dot'), registry.label(r.set)) },
    ...metrics.map((m) => ({
      key: m.id,
      label: `${m.label} ${m.direction === 'lower' ? '↓' : '↑'}`,
      num: true,
      title: `${m.short || m.label}. ${m.direction === 'lower' ? 'Lower' : 'Higher'} is better. Mean ± SD over seeds.`,
      metric: m.id,
      value: (r) => scores.value(r.set, line(), m.id)?.mean ?? null,
      csv: (r) => { const v = scores.value(r.set, line(), m.id); return v ? [v.mean, v.sd] : [null, null]; },
      render: (r) => {
        const v = scores.value(r.set, line(), m.id);
        if (!v) return '—';
        return [format.metric(m.id, v.mean), v.sd === null ? null : ui.el('span', { class: 'sd' }, ` ± ${format.metric(m.id, v.sd)}`)];
      },
      cell: (r) => {
        const v = scores.value(r.set, line(), m.id);
        return {
          entity: v ? { type: 'cell', set: r.set, metric: m.id, line: line() } : null,
          best: v && best.get(m.id) === v.mean,
          tooltip: () => (v ? {
            title: registry.label(r.set), subtitle: `${m.label} · ${registry.lineLabel(line())}`, colour: ctx.colours.model(r.set),
            rows: [['Mean ± SD', format.meanSd(v, m.id), { strong: true }], ['Seeds', String(v.nSeeds)], ['Rank in table', `${scores.rank(sets.map((s) => s.id), m.id, line()).get(r.set)} of ${scores.rank(sets.map((s) => s.id), m.id, line()).size}`]],
          } : { title: registry.label(r.set), subtitle: m.label, note: scores.note(r.set) || 'No value for this line or metric.' }),
        };
      },
    })),
  ];
  const refreshBest = () => {
    for (const m of metrics) {
      const xs = sets.map((s) => scores.value(s.id, line(), m.id)?.mean).filter(isNum);
      best.set(m.id, xs.length ? (m.direction === 'lower' ? Math.min(...xs) : Math.max(...xs)) : null);
    }
  };
  refreshBest();
  const controls = block.line_picker ? (rerender) => ui.segmented({
    label: 'Cell line',
    options: [{ value: 'all', label: 'Mean of 4' }, ...registry.lines().map((l) => ({ value: l.id, label: l.label }))],
    value: line(),
    onChange: (v) => { ctx.blockState.line = v; refreshBest(); rerender(); },
  }) : null;
  const note = ui.el('p', { class: 'dt-footnote' }, 'Mean ± SD over the split seeds (one seed: no SD). Bold: best in the column. "Mean of 4": per seed the mean of the lines, then mean ± SD over seeds. Click a value for its details.');
  return { columns, rows, note, controls, csvName: `scores_${line()}`, firstSticky: true };
}

async function sourceManifest(ctx) {
  const { format, ui } = ctx;
  const m = await ctx.data.manifest();
  if (!m) throw new Error('docs/data/manifest.json is missing: run the data build (python build/build_data.py).');
  const files = Array.isArray(m.files) ? m.files.map((f) => [f.name || f.path, f]) : Object.entries(m.files || {});
  const rows = files.map(([name, f]) => ({
    name, f,
    search: `${name} ${f.source || ''}`,
    entity: { type: 'html', kicker: 'Data file', title: name, markdown: `**Source:** ${m.sources?.[f.source] || f.source || 'not recorded'}\n\n**Size:** ${format.bytes(f.bytes)} · **written** ${f.modified ? format.dateTime(f.modified) : 'unknown'}\n\nFormat: see DEVELOPER.md, "Data files".` },
    tooltip: () => ({ title: name, subtitle: f.source || '', note: m.sources?.[f.source] || '' }),
  }));
  const columns = [
    { key: 'name', label: 'File', value: (r) => r.name, render: (r) => ui.el('code', {}, r.name) },
    { key: 'source', label: 'Built by', value: (r) => r.f.source || '' },
    { key: 'bytes', label: 'Size', num: true, value: (r) => r.f.bytes ?? null, render: (r) => format.bytes(r.f.bytes) },
    { key: 'modified', label: 'Written', value: (r) => r.f.modified || '', render: (r) => (r.f.modified ? format.dateTime(r.f.modified) : '—') },
  ];
  const total = files.reduce((a, [, f]) => a + (f.bytes || 0), 0);
  const meta = ui.el('div', { class: 'dt-meta' },
    ui.el('span', {}, 'Data built ', ui.el('b', {}, m.built ? format.dateTime(m.built) : 'unknown')),
    ui.el('span', {}, ui.el('b', {}, String(files.length)), ' files, ', ui.el('b', {}, format.bytes(total))),
    m.lines ? ui.el('span', {}, 'Lines ', ui.el('b', {}, m.lines.map((l) => ctx.registry.lineLabel(l)).join(', '))) : null);
  return { columns, rows, meta, csvName: 'data_files' };
}

async function sourceModels(ctx) {
  const { registry, ui } = ctx;
  const rows = registry.models().map((m) => ({ m, model: m.id, entity: { type: 'model', id: m.id }, search: `${m.label} ${m.groupLabel} ${m.kind} ${m.source || ''}`, tooltip: null }));
  const columns = [
    { key: 'label', label: 'Model', value: (r) => r.m.label, render: (r) => ui.el('span', { class: 'dt-name' }, ui.swatch(ctx.colours.model(r.m.id), 'dot'), r.m.label) },
    { key: 'kind', label: 'Kind', value: (r) => r.m.kind },
    { key: 'group', label: 'Group', value: (r) => r.m.groupLabel },
    { key: 'source', label: 'Source', value: (r) => r.m.source || '' },
    { key: 'dims', label: 'Dims', num: true, value: (r) => (r.m.dims === undefined ? null : Number(r.m.dims) || r.m.dims) },
    { key: 'id', label: 'Id', value: (r) => r.m.id, render: (r) => ui.el('code', {}, r.m.id) },
  ];
  return { columns, rows, csvName: 'models', firstSticky: true };
}

async function sourceMetrics(ctx) {
  const { registry, format } = ctx;
  const rows = registry.metrics().map((m) => ({ m, entity: { type: 'metric', id: m.id }, search: `${m.label} ${m.short} ${m.groupLabel} ${m.source || ''}`, tooltip: null }));
  const columns = [
    { key: 'label', label: 'Metric', value: (r) => r.m.label },
    { key: 'group', label: 'Group', value: (r) => r.m.groupLabel },
    { key: 'dir', label: 'Better', value: (r) => r.m.direction },
    { key: 'chance', label: 'Chance', num: true, value: (r) => r.m.chance ?? null, render: (r) => (r.m.chance === null || r.m.chance === undefined ? '—' : format.metric(r.m.id, r.m.chance)) },
    { key: 'source', label: 'Source', value: (r) => r.m.source || '' },
    { key: 'vcc', label: 'VCC', value: (r) => (r.m.vcc ? 'yes' : '') },
    { key: 'ceiling', label: 'Upper Bound', value: (r) => (r.m.ceiling ? 'yes' : '') },
  ];
  return { columns, rows, csvName: 'metrics' };
}

const SOURCES = {
  dataset: sourceDataset,
  'settings-single': sourceSettingsSingle,
  'settings-fusion': sourceSettingsFusion,
  scores: sourceScores,
  manifest: sourceManifest,
  models: sourceModels,
  metrics: sourceMetrics,
};

// ================================================================================================
// the table
// ================================================================================================

function markPinned(el, ctx) {
  const pinned = new Set(ctx.state.get('pinned') || []);
  for (const tr of el.querySelectorAll('tr[data-model]')) tr.classList.toggle('is-pinned', pinned.has(tr.dataset.model));
}

registerComponent('data-table', {
  rerenderOn: ['theme'],

  async render(el, block, ctx) {
    const { ui } = ctx;
    const kind = block.source_data;
    const make = SOURCES[kind];
    if (!make) throw new Error(`data-table: unknown source_data "${kind}" (use ${Object.keys(SOURCES).join(', ')}).`);
    await blocksCss();
    const src = await make(ctx, block);
    const state = ctx.blockState;
    if (!state.sort) state.sort = null; // {key, dir: 1 | -1}
    if (state.filter === undefined) state.filter = '';
    const open = state.open || (state.open = new Set()); // expanded rows (key)

    const count = ui.el('span', { class: 'dt-count' });
    const thead = ui.el('thead');
    const tbody = ui.el('tbody');
    const table = ui.el('table', { class: 'ui-table dt-table', 'aria-label': block.title || 'Table' }, thead, tbody);
    const wrap = ui.el('div', { class: ['bk-scroll', 'dt-wrap', src.rows.length <= 12 && 'is-short'] }, table);
    const rowKey = (r) => [r.set, r.line?.id, r.name, r.m?.id].filter(Boolean).join('|') || String(src.rows.indexOf(r));
    const hasExpand = src.rows.some((r) => r.expand);

    // visible rows: line filter, text filter, sort
    function visible() {
      const q = state.filter.trim().toLowerCase();
      let list = src.rows.filter((r) => (!src.lineFilter || !state.line || r.line?.id === state.line)
        && (!q || String(r.search || '').toLowerCase().includes(q)));
      if (state.sort) {
        const col = src.columns.find((c) => c.key === state.sort.key);
        if (col) {
          list = [...list].sort((a, b) => {
            const x = col.value(a);
            const y = col.value(b);
            if (x === null || x === undefined || x === '') return 1; // missing values last
            if (y === null || y === undefined || y === '') return -1;
            const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true });
            return d * state.sort.dir;
          });
        }
      }
      return list;
    }

    function drawHead() {
      thead.replaceChildren(ui.el('tr', {}, src.columns.map((c, i) => {
        const sorted = state.sort?.key === c.key;
        const btn = ui.el('button', { type: 'button', class: 'dt-sort' },
          c.label, ui.el('span', { class: 'dt-arrow', 'aria-hidden': 'true' }, sorted ? (state.sort.dir > 0 ? '▲' : '▼') : '▲'));
        btn.addEventListener('click', () => {
          // first click: numbers best-first (descending), text A-Z; second click reverses
          const first = c.num ? (ctx.registry.metric(c.metric)?.direction === 'lower' ? 1 : -1) : 1;
          state.sort = sorted ? { key: c.key, dir: -state.sort.dir } : { key: c.key, dir: first };
          drawHead();
          drawBody();
        });
        if (c.title || c.metric) {
          ui.bind(btn, null, () => (c.metric ? { ...ui.describe({ type: 'metric', id: c.metric }), hint: 'Click to sort' } : { title: c.label, note: c.title, hint: 'Click to sort' }));
        }
        return ui.el('th', {
          class: ['dt-sortable', c.num && 'num', i === 0 && src.firstSticky && 'dt-first'],
          scope: 'col',
          'aria-sort': sorted ? (state.sort.dir > 0 ? 'ascending' : 'descending') : 'none',
        }, btn);
      })));
    }

    function drawBody() {
      const list = visible();
      tbody.replaceChildren();
      for (const r of list) {
        const key = rowKey(r);
        const tr = ui.el('tr', { class: 'dt-row', dataset: { model: r.model ?? null } });
        src.columns.forEach((c, i) => {
          const content = c.render ? c.render(r) : (c.value(r) ?? '—');
          const cell = c.cell ? c.cell(r) : null;
          const td = ui.el('td', { class: [c.num && 'num', i === 0 && src.firstSticky && 'dt-first', cell?.entity && 'dt-cell', cell?.best && 'dt-best', (content === '—' || content === '') && 'na'] });
          if (i === 0 && r.expand) {
            const exp = ui.el('button', { type: 'button', class: 'dt-exp', 'aria-expanded': String(open.has(key)), 'aria-label': 'Show every fold' }, ui.icon('chevron-right', 15));
            exp.addEventListener('click', (e) => {
              e.stopPropagation();
              if (open.has(key)) open.delete(key); else open.add(key);
              drawBody();
            });
            td.append(exp);
          }
          // a render() may return [value, null] when there is no SD; append(null) would print "null"
          td.append(...[].concat(content === '' ? '—' : content).filter((c) => c !== null && c !== undefined));
          if (cell) {
            // cells with their own entity (e.g. a score) open that instead of the row
            ui.bind(td, cell.entity, cell.tooltip);
            td.addEventListener('click', (e) => e.stopPropagation());
            td.removeAttribute('role');
            td.tabIndex = -1;
          }
          tr.append(td);
        });
        if (r.entity) {
          tr.tabIndex = 0;
          tr.addEventListener('click', () => { ctx.tooltip.hide(); ctx.details.open(r.entity); });
          tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ctx.details.open(r.entity); } });
        }
        const tip = () => {
          const t = r.tooltip ? r.tooltip() : ui.describe(r.entity);
          return t ? { ...t, hint: r.entity ? 'Click for details' : undefined } : null;
        };
        tr.addEventListener('mouseenter', (e) => { if (!e.target.closest?.('td.dt-cell')) { const t = tip(); if (t) ctx.tooltip.show(e, t); } });
        tr.addEventListener('mousemove', (e) => {
          if (e.target.closest('td.dt-cell')) return;
          if (!ctx.tooltip.isVisible?.()) { const t = tip(); if (t) ctx.tooltip.show(e, t); }
          ctx.tooltip.move(e);
        });
        tr.addEventListener('mouseleave', () => ctx.tooltip.hide());
        // leaving a value cell back onto the row shows the row tooltip again
        tr.addEventListener('mouseover', (e) => { if (!e.target.closest('td.dt-cell') && e.relatedTarget?.closest?.('td.dt-cell')) { const t = tip(); if (t) ctx.tooltip.show(e, t); } });
        tbody.append(tr);
        if (r.expand && open.has(key)) {
          tbody.append(ui.el('tr', { class: 'dt-sub' }, ui.el('td', { colspan: src.columns.length }, r.expand())));
        }
      }
      if (!list.length) tbody.append(ui.el('tr', {}, ui.el('td', { colspan: src.columns.length, class: 'na' }, 'No rows match the filter.')));
      count.textContent = `${list.length} of ${src.rows.length} rows`;
      markPinned(tbody, ctx);
    }

    function download() {
      const header = [];
      for (const c of src.columns) {
        if (c.csv) header.push(`${c.label.replace(/ [↑↓]$/, '')} mean`, `${c.label.replace(/ [↑↓]$/, '')} sd`);
        else header.push(c.label);
      }
      const rows = visible().map((r) => src.columns.flatMap((c) => (c.csv ? c.csv(r) : [c.value(r)])));
      ui.downloadCsv(src.csvName || kind, [header, ...rows]);
    }

    // toolbar: filter, optional controls, count, CSV
    const search = ui.searchBox({ placeholder: 'Filter rows…', value: state.filter, onInput: (v) => { state.filter = v; drawBody(); } });
    const tools = [search];
    if (src.lineFilter) tools.push(lineControl(ctx, drawBody));
    if (src.controls) tools.push(src.controls(() => { drawHead(); drawBody(); }));
    tools.push(count, ui.el('span', { class: 'grow' }), ui.button({ label: 'CSV', icon: 'download', small: true, title: 'Download the rows shown as CSV', onClick: download }));
    el.append(ui.el('div', { class: 'bk-toolbar dt-toolbar' }, tools));
    if (src.meta) el.append(src.meta);
    el.append(wrap);
    if (src.note) el.append(src.note);
    if (hasExpand && !src.note) el.append(ui.el('p', { class: 'bk-note' }, 'Click ▸ to see every fold.'));
    drawHead();
    drawBody();
  },

  update(el, block, ctx) {
    markPinned(el, ctx);
  },
});
