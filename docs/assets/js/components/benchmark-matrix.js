/**
 * `benchmark-matrix` block: the centrepiece table of the site.
 *
 * Rows = models, columns = cell lines, one block per metric stacked vertically. Within each metric block
 * the rows are sorted best -> worst by their all-lines mean (or kept in models.yaml order, or grouped by
 * model group), every cell is coloured by its value and shows it, the reference rows (Train Mean, Best
 * single, Upper Bound) sit at the bottom, and two summary columns on the right show the all-lines mean as a
 * bar (dashed line = Train Mean) and the share of the gap between Train Mean and the Upper Bound closed.
 *
 *   - type: benchmark-matrix
 *     sets: {kinds: [single], include: [...], exclude: [...], flags_exclude: [...], base: ...}
 *     references: [train_mean, best_single, upper_bound]      rows at the bottom of every block
 *     metrics: [pds_cosine, delta_pearson, ...]               initial metric blocks
 *     metric_picker: true        chips to add / remove metric blocks (metrics.yaml in_matrix + in scores.json)
 *     show_all_toggle: true      "Show all runs" also shows models flagged secondary / experimental / hidden_in_matrix
 *     sort: score | registry     rows best -> worst (default) or in models.yaml order
 *     summary: [overall, gap]    the summary columns on the right
 *     planned_columns: [{label, note}]   narrow hatched columns after the cell lines ("planned"), drawn in the
 *                                first metric block only (the later blocks keep the space empty)
 *     group_by: false            start grouped by model group (the visitor can switch)
 *     view: values               start view: values | rank | delta (difference to Train Mean)
 *
 * Rows always show the model's `label` (models.yaml); models flagged `known_issue` get a "known issue" badge.
 * On phones (≤ 640 px) the matrix starts compact - name, 4-line mean and gap closed - with a "Per-line
 * columns" toggle; the name column stays put and a fade + caption say the table scrolls sideways.
 * Numbers come only from ctx.data.scores() (core/data.js aggregates the seeds); nothing is hard-coded.
 * Hover any cell, label, header or legend entry for a tooltip; click (or Enter) opens the details panel.
 * Arrow keys move between the cells (one tab stop for the whole table); "p" pins the focused row.
 * wireKeyboard() is exported for other tables that use the same keyboard grid (the S1 heatmaps).
 */
import { registerComponent } from '../core/registry.js';

// ---- constants ------------------------------------------------------------------------------------

/** Flags that hide a model unless it is listed in `include` or "Show all runs" is on. */
const DEFAULT_FLAGS_EXCLUDE = ['secondary', 'experimental', 'hidden_in_matrix'];
const DEFAULT_REFERENCES = ['train_mean', 'best_single', 'upper_bound'];
const TRAIN_MEAN = 'train_mean';
const BEST_SINGLE = 'best_single';
const UPPER_BOUND = 'upper_bound';

/** Reference rows are drawn in a fixed reference colour (DEVELOPER.md, "Look"); Best single in grey. */
const REFERENCE_TOKENS = { [TRAIN_MEAN]: '--tm', [UPPER_BOUND]: '--ub', [BEST_SINGLE]: '--muted' };

const VIEWS = [
  { value: 'values', label: 'Values', title: 'Show the mean of each cell' },
  { value: 'rank', label: 'Rank', title: 'Show the rank of each model within the metric and line (1 = best)' },
  { value: 'delta', label: 'Δ Train Mean', title: 'Show the difference to Train Mean on the same line' },
];

const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---- stylesheet (loaded once, the first time a matrix renders) ------------------------------------

const CSS_HREF = new URL('../../css/components/benchmark-matrix.css', import.meta.url).href;
let cssReady = null;
function loadCss() {
  if (cssReady) return cssReady;
  cssReady = new Promise((resolve) => {
    if (document.querySelector('link[data-component-css="benchmark-matrix"]')) {
      resolve();
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS_HREF;
    link.dataset.componentCss = 'benchmark-matrix';
    link.addEventListener('load', () => resolve());
    link.addEventListener('error', () => {
      console.warn('[atlas] benchmark-matrix.css could not be loaded; the matrix is shown unstyled.');
      resolve();
    });
    document.head.append(link);
  });
  return cssReady;
}

// ---- options ------------------------------------------------------------------------------------------

function readOptions(block) {
  const sets = block.sets && typeof block.sets === 'object' && !Array.isArray(block.sets)
    ? { ...block.sets }
    : { include: asArray(block.sets) };
  const flagsExclude = asArray(sets.flags_exclude ?? DEFAULT_FLAGS_EXCLUDE).map(String);
  delete sets.flags_exclude; // not a registry filter key; applied here
  return {
    sets,
    include: new Set(asArray(sets.include).map(String)),
    flagsExclude,
    references: asArray(block.references ?? DEFAULT_REFERENCES).map(String),
    metrics: asArray(block.metrics).map(String),
    metricPicker: Boolean(block.metric_picker),
    showAllToggle: Boolean(block.show_all_toggle),
    sort: block.sort === 'registry' ? 'registry' : 'score',
    summary: asArray(block.summary ?? ['overall', 'gap']).map(String),
    planned: asArray(block.planned_columns).filter((p) => p && p.label),
    groupBy: Boolean(block.group_by),
    view: VIEWS.some((v) => v.value === block.view) ? block.view : 'values',
  };
}

/** Main rows of the matrix (references excluded) and the number hidden by the flag filter. */
function selectModels(ctx, opt, showAll) {
  const refs = new Set(opt.references);
  const spec = Object.keys(opt.sets).length ? opt.sets : { kinds: ['single'] };
  const all = ctx.registry.models(spec).filter((m) => !refs.has(m.id));
  const hiddenByFlag = (m) => !opt.include.has(m.id) && m.flags.some((f) => opt.flagsExclude.includes(f));
  const visible = showAll ? all : all.filter((m) => !hiddenByFlag(m));
  return { models: visible, hidden: all.filter(hiddenByFlag).length };
}

// ---- the component ------------------------------------------------------------------------------------

registerComponent('benchmark-matrix', {
  // theme -> full redraw (cell colours are computed); pinned models -> update() toggles classes only

  async render(el, block, ctx) {
    const { ui } = ctx;
    ui.loading(el, 'Loading the benchmark matrix…');
    const [scores] = await Promise.all([ctx.data.scores(), loadCss()]);
    const opt = readOptions(block);

    // metrics on offer: in_matrix in metrics.yaml and present in scores.json
    const inData = new Set(scores.metrics());
    const offered = ctx.registry.metrics({ in_matrix: true }).filter((m) => inData.has(m.id)).map((m) => m.id);
    const known = (id) => Boolean(ctx.registry.metric(id));
    let initial = opt.metrics.filter(known);
    if (!initial.length) initial = offered.slice(0, 4);
    if (!initial.length) throw new Error('No metrics to show: set `metrics` in site.yaml (ids from metrics.yaml).');

    // visitor choices, kept while they stay on the site
    const bs = ctx.blockState;
    if (!Array.isArray(bs.metrics)) bs.metrics = initial;
    bs.metrics = bs.metrics.filter(known);
    if (!bs.metrics.length) bs.metrics = initial;
    if (bs.showAll === undefined) bs.showAll = false;
    if (bs.grouped === undefined) bs.grouped = opt.groupBy;
    if (bs.view === undefined) bs.view = opt.view;
    if (bs.perLine === undefined) bs.perLine = false; // phones: compact (mean + gap) until the visitor asks

    const compactable = opt.summary.includes('overall') || opt.summary.includes('gap');
    const root = ui.el('div', { class: ['bm', compactable && !bs.perLine && 'bm--compact'] });
    const controls = ui.el('div', { class: 'bm-controls' });
    const legendHost = ui.el('div', { class: 'bm-legend-host' });
    const scroller = ui.el('div', { class: 'bm-scroll', tabindex: '-1' });
    const swipe = ui.el('p', { class: 'bm-swipe', 'aria-hidden': 'true' }, '← swipe for more columns →');
    const footnote = ui.el('p', { class: 'bm-foot' });
    root.append(controls, legendHost, swipe, scroller, footnote);
    // fade on the right edge while there is more to scroll (phones)
    const updateFade = () => {
      const more = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 4;
      root.classList.toggle('bm-more-right', more);
      root.classList.toggle('bm-scrollable', scroller.scrollWidth - scroller.clientWidth > 4);
    };
    scroller.addEventListener('scroll', updateFade, { passive: true });
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(updateFade);
      ro.observe(scroller);
      ctx.onCleanup(() => ro.disconnect());
    }
    el.replaceChildren(root);

    let current = null; // what is drawn now, for the CSV download

    const draw = () => {
      const { models, hidden } = selectModels(ctx, opt, bs.showAll);
      current = buildMatrix(ctx, scores, opt, bs, models);
      scroller.replaceChildren(current.table);
      legendHost.replaceChildren(buildLegend(ctx, scores, opt, bs, models));
      footnote.replaceChildren(...footText(ctx, bs, opt));
      requestAnimationFrame(updateFade);
      if (showAllBox) showAllBox.querySelector('span').textContent = hidden ? `Show all runs (+${hidden})` : 'Show all runs';
      ctx.tooltip.hide();
    };

    // ---- header controls ----
    const toolbar = ui.el('div', { class: 'bm-toolbar' });
    if (opt.metricPicker && offered.length) {
      controls.append(metricPicker(ctx, offered, bs, draw));
    }
    let showAllBox = null;
    if (opt.showAllToggle) {
      showAllBox = checkbox(ctx, 'Show all runs', bs.showAll, (v) => { bs.showAll = v; draw(); });
      showAllBox.title = 'Also show runs flagged secondary, experimental or with a known issue (other heads, tests, variants)';
      toolbar.append(showAllBox);
    }
    if (compactable) {
      // phones only (CSS): per-line columns on / off
      const perLine = checkbox(ctx, 'Per-line columns', bs.perLine, (v) => {
        bs.perLine = v;
        root.classList.toggle('bm--compact', !v);
        requestAnimationFrame(updateFade);
      });
      perLine.classList.add('bm-perline');
      perLine.title = 'Show one column per cell line (the table then scrolls sideways)';
      toolbar.append(perLine);
    }
    const groupBox = checkbox(ctx, 'Group by type', bs.grouped, (v) => { bs.grouped = v; draw(); });
    groupBox.title = 'Group the rows by model type (sorted within each group) instead of one ranking';
    toolbar.append(groupBox);
    toolbar.append(ui.el('span', { class: 'bm-view' }, ui.el('span', { class: 'bm-view-label' }, 'Show'),
      ui.segmented({ title: 'What the cells show', options: VIEWS, value: bs.view, onChange: (v) => { bs.view = v; draw(); } })));
    toolbar.append(ui.el('span', { class: 'bm-spacer' }));
    toolbar.append(ui.button({
      label: 'CSV',
      icon: 'download',
      small: true,
      title: 'Download the visible table as CSV (raw numbers)',
      onClick: () => current && ui.downloadCsv(csvName(block), current.csv),
    }));
    controls.append(toolbar);

    draw();
  },

  /** Pinned models changed: toggle the highlight without redrawing. */
  update(el, block, ctx, change) {
    const pinned = new Set(change?.value ?? ctx.state.get('pinned'));
    for (const tr of el.querySelectorAll('tr[data-set]')) tr.classList.toggle('is-pinned', pinned.has(tr.dataset.set));
    for (const btn of el.querySelectorAll('.bm-pin')) {
      const on = pinned.has(btn.dataset.set);
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', on ? 'Unpin this model' : 'Pin this model');
    }
  },
});

/**
 * Checkbox in the site's `.ui-check` style. (ctx.ui.checkbox cannot be used at the moment: it assigns
 * `.control` on a <label>, which is a read-only property of label elements.)
 */
function checkbox(ctx, label, checked, onChange) {
  const input = ctx.ui.el('input', { type: 'checkbox' });
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onChange(input.checked));
  return ctx.ui.el('label', { class: 'ui-check' }, input, ctx.ui.el('span', {}, label));
}

// ---- metric picker (chips) ----------------------------------------------------------------------------

function metricPicker(ctx, offered, bs, onChange) {
  const { ui } = ctx;
  const wrap = ui.el('div', { class: 'bm-chips', role: 'group', 'aria-label': 'Metric blocks shown' },
    ui.el('span', { class: 'bm-chips-label' }, 'Metrics'));
  const chips = offered.map((id) => {
    const m = ctx.registry.metric(id);
    const chip = ui.el('button', { type: 'button', class: 'bm-chip', 'aria-pressed': String(bs.metrics.includes(id)) },
      ui.el('span', { class: 'bm-chip-tick', 'aria-hidden': 'true' }), m.label);
    ui.bind(chip, null, () => {
      const d = ui.describe({ type: 'metric', id });
      const on = bs.metrics.includes(id);
      return { ...d, hint: on ? (bs.metrics.length > 1 ? 'Click to remove this block' : 'At least one metric stays shown') : 'Click to add this block' };
    });
    chip.addEventListener('click', () => {
      const on = bs.metrics.includes(id);
      if (on && bs.metrics.length === 1) return;
      // keep the order of the blocks shown; an added block goes to the bottom
      bs.metrics = on ? bs.metrics.filter((x) => x !== id) : [...bs.metrics, id];
      chip.setAttribute('aria-pressed', String(!on));
      onChange();
    });
    return chip;
  });
  wrap.append(...chips);
  return wrap;
}

// ---- numbers of one metric block ----------------------------------------------------------------------

/**
 * Everything one metric block needs: per-cell values, colour scales, ranks, sorted rows and summaries.
 * Only the main (non-reference) rows define the colour scale and the ranks.
 */
function blockData(ctx, scores, opt, metricId, models) {
  const metric = ctx.registry.metric(metricId);
  const lower = metric.direction === 'lower';
  const good = (v) => (lower ? -v : v); // "goodness": larger is always better
  const lines = ctx.registry.lines();
  const mainIds = models.map((m) => m.id);
  const refIds = opt.references.filter((id) => ctx.registry.model(id) || scores.sets().includes(id));

  // per-line ranks among the main rows (1 = best)
  const ranks = new Map(lines.map((l) => [l.id, scores.rank(mainIds, metricId, l.id)]));
  ranks.set('all', scores.rank(mainIds, metricId, 'all'));
  const nRanked = new Map([...ranks].map(([k, r]) => [k, r.size]));

  // colour scale (values view): block min..max over the main rows' line cells
  let gMin = Infinity;
  let gMax = -Infinity;
  let dMax = 0; // largest |difference to Train Mean| among main rows (delta view)
  for (const id of mainIds) {
    for (const l of lines) {
      const v = scores.value(id, l.id, metricId);
      if (!v) continue;
      gMin = Math.min(gMin, good(v.mean));
      gMax = Math.max(gMax, good(v.mean));
      const dl = scores.delta(id, TRAIN_MEAN, metricId, l.id); // paired by split seed
      if (isNum(dl)) dMax = Math.max(dMax, Math.abs(dl));
    }
  }

  // summary bar scale over every row (main + references): bar length = the value itself, from the metric's
  // chance level (else 0) to the largest value, so for the errors a shorter bar is better
  const overallVals = [...mainIds, ...refIds].map((id) => scores.overall(id, metricId)).filter(Boolean).map((v) => v.mean);
  const barBase = isNum(metric.chance) ? metric.chance : 0;
  const barMax = Math.max(barBase, ...overallVals);
  const barTop = barMax + 0.05 * (barMax - barBase);
  const barT = (v) => (barTop === barBase ? 1 : clamp01((v - barBase) / (barTop - barBase)));

  // sort the main rows
  const overallGood = (id) => {
    const v = scores.overall(id, metricId);
    return v ? good(v.mean) : -Infinity;
  };
  const sorted = [...models];
  if (opt.sort === 'score') sorted.sort((a, b) => (overallGood(b.id) - overallGood(a.id)) || (a.order - b.order));

  return {
    metric,
    lower,
    good,
    lines,
    mainIds,
    refIds,
    sorted,
    ranks,
    nRanked,
    valueT: (v) => (gMax === gMin ? 1 : clamp01((good(v) - gMin) / (gMax - gMin))),
    rankT: (r, n) => (n <= 1 ? 1 : 1 - (r - 1) / (n - 1)),
    deltaS: (d) => (dMax === 0 ? 0 : Math.max(-1, Math.min(1, (lower ? -d : d) / dMax))),
    barT,
    gap: (set) => gapOf(ctx, scores, set, metricId),
  };
}

/**
 * Share of the gap between Train Mean (0) and the Upper Bound (1) that `set` closes, from the means over
 * the lines where the set, Train Mean and the Upper Bound all have values (direction-aware by construction).
 * -> {value, lines, partial, s, tm, ub} or {value: null, reason}
 */
function gapOf(ctx, scores, set, metricId) {
  return scores.gapInfo(set, metricId, 'all', TRAIN_MEAN, UPPER_BOUND); // core/data.js: shared with KPIs and {{g:...}}
}

// ---- building the table ------------------------------------------------------------------------------

function buildMatrix(ctx, scores, opt, bs, models) {
  const { ui, registry: r } = ctx;
  const lines = r.lines();
  const showMean = opt.summary.includes('overall');
  const showGap = opt.summary.includes('gap');
  const nCols = 1 + lines.length + opt.planned.length + (showMean ? 1 : 0) + (showGap ? 1 : 0);
  const pinned = new Set(ctx.state.get('pinned'));
  const meanLabel = `${lines.length}-line mean`;

  const table = ui.el('table', { class: ['bm-table', `bm-view-${bs.view}`] });
  table.append(ui.el('colgroup', {},
    ui.el('col', { class: 'bm-col-label' }),
    lines.map(() => ui.el('col', { class: 'bm-col-line' })),
    opt.planned.map(() => ui.el('col', { class: 'bm-col-planned' })),
    showMean ? ui.el('col', { class: 'bm-col-mean' }) : null,
    showGap ? ui.el('col', { class: 'bm-col-gap' }) : null));

  // keyboard grid: rows of focusable nodes (one tab stop for the whole table)
  const grid = [];
  const navRow = () => { grid.push([]); return grid.length - 1; };
  const nav = (node, col) => {
    node.tabIndex = -1;
    node.dataset.navR = String(grid.length - 1);
    node.dataset.navC = String(col);
    grid[grid.length - 1][col] = node;
    return node;
  };

  // CSV of what is shown
  const csv = [['metric', 'metric_label', 'model', 'model_label', 'kind', 'group', 'reference',
    ...lines.flatMap((l) => [`${l.id}_mean`, `${l.id}_sd`, `${l.id}_seeds`]),
    'all_lines_mean', 'all_lines_sd', 'all_lines_seeds', 'all_lines_used', 'gap_closed', 'gap_lines']];

  bs.metrics.forEach((metricId, blockIndex) => {
    const d = blockData(ctx, scores, opt, metricId, models);
    const m = d.metric;
    const plannedHere = blockIndex === 0; // the planned (hatched) columns are drawn once, in the first block
    const body = ui.el('tbody', { class: 'bm-block', dataset: { metric: metricId } });
    if (blockIndex > 0) body.append(ui.el('tr', { class: 'bm-spacer', 'aria-hidden': 'true' }, ui.el('td', { colspan: String(nCols) })));

    // ---- header row of the block: metric | lines | planned | summaries ----
    navRow();
    const head = ui.el('tr', { class: 'bm-head' });
    const metricBtn = ui.el('button', { type: 'button', class: 'bm-metric' },
      ui.el('span', { class: 'bm-metric-name' }, m.label),
      ui.el('span', { class: 'bm-metric-dir', title: d.lower ? 'lower is better' : 'higher is better' }, d.lower ? '↓' : '↑'),
      ui.el('span', { class: 'bm-metric-group' }, m.groupLabel));
    ui.bind(metricBtn, { type: 'metric', id: metricId }, () => ({
      ...ui.describe({ type: 'metric', id: metricId }),
      subtitle: `${m.groupLabel} · ${d.lower ? 'lower' : 'higher'} is better`,
    }));
    head.append(ui.el('th', { class: 'bm-label bm-label--head', scope: 'col' }, nav(metricBtn, 0)));
    lines.forEach((l, i) => {
      const btn = ui.el('button', { type: 'button', class: 'bm-colhead' }, l.label);
      ui.bind(btn, { type: 'line', line: l.id }, () => lineTip(ctx, scores, d, l));
      head.append(ui.el('th', { scope: 'col', dataset: { zc: l.id } }, nav(btn, 1 + i)));
    });
    opt.planned.forEach((p, i) => {
      if (!plannedHere) {
        head.append(ui.el('th', { class: 'bm-th-planned', 'aria-hidden': 'true' }));
        return;
      }
      const short = String(p.label).split(/\s*[·:]\s*/)[0];
      const btn = ui.el('button', { type: 'button', class: 'bm-colhead bm-colhead--planned', 'aria-label': `${p.label} (planned)` }, short);
      ui.bind(btn, plannedEntity(p), () => plannedTip(p));
      head.append(ui.el('th', { scope: 'col', class: 'bm-th-planned' }, nav(btn, 1 + lines.length + i)));
    });
    let col = 1 + lines.length + opt.planned.length;
    if (showMean) {
      const btn = ui.el('button', { type: 'button', class: 'bm-colhead bm-colhead--sum' }, meanLabel);
      ui.bind(btn, { type: 'metric', id: metricId }, () => ({
        title: meanLabel,
        subtitle: m.label,
        rows: [['Train Mean', meanSdOf(ctx, scores.overall(TRAIN_MEAN, metricId), metricId)]],
        note: `Mean over the cell lines, ± SD over the seeds (for each seed the mean over the lines, then mean ± SD). Longer bar = better (${d.lower ? 'lower' : 'higher'} values); the dashed line marks Train Mean.`,
      }));
      head.append(ui.el('th', { scope: 'col', class: 'bm-th-sum', dataset: { zc: 'mean' } }, nav(btn, col)));
      col += 1;
    }
    if (showGap) {
      // when every row's gap uses the same subset of lines (e.g. the Upper Bound exists for K562 only),
      // say it once in the header instead of on every row
      const used = [...d.mainIds, ...d.refIds].map((id) => d.gap(id)).filter((g) => g && g.value !== null).map((g) => g.lines.join(','));
      const same = used.length && used.every((x) => x === used[0]) ? used[0].split(',') : null;
      d.gapSharedLines = same && same.length < lines.length ? same : null;
      const suffix = d.gapSharedLines ? ui.el('span', { class: 'bm-colhead-sub' }, ` · ${d.gapSharedLines.map((l) => r.lineLabel(l)).join(', ')}`) : null;
      const btn = ui.el('button', { type: 'button', class: 'bm-colhead bm-colhead--sum' }, 'Gap closed', suffix);
      ui.bind(btn, gapEntity(m), () => ({
        title: 'Gap closed',
        subtitle: m.label,
        note: `(model − Train Mean) / (Upper Bound − Train Mean): 0% = no better than Train Mean, 100% = as good as the data ceiling. Means over the lines where the model, Train Mean and the Upper Bound all have values.${d.gapSharedLines ? ` The Upper Bound is available for ${d.gapSharedLines.map((l) => r.lineLabel(l)).join(', ')} only so far, so every gap here uses ${d.gapSharedLines.length === 1 ? 'that line' : 'those lines'}.` : ''}`,
      }));
      head.append(ui.el('th', { scope: 'col', class: 'bm-th-sum', dataset: { zc: 'gap' } }, nav(btn, col)));
    }
    body.append(head);

    // ---- main rows (optionally grouped) ----
    const emit = (model) => {
      const tr = buildRow(ctx, scores, opt, d, model, false, { pinned, lines, showMean, showGap, navRow, nav, meanLabel, plannedHere });
      body.append(tr);
      csv.push(csvRow(ctx, scores, d, model.id, false));
    };
    if (bs.grouped) {
      const order = r.groups().map((g) => g.id);
      const byGroup = new Map();
      for (const model of d.sorted) {
        const g = model.group ?? '';
        if (!byGroup.has(g)) byGroup.set(g, []);
        byGroup.get(g).push(model);
      }
      const groups = [...byGroup.keys()].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
      for (const g of groups) {
        navRow();
        body.append(groupRow(ctx, g, byGroup.get(g), nCols, nav));
        byGroup.get(g).forEach(emit);
      }
    } else {
      d.sorted.forEach(emit);
    }
    if (!d.sorted.length) {
      body.append(ui.el('tr', { class: 'bm-empty' }, ui.el('td', { colspan: String(nCols) }, 'No models match this selection.')));
    }

    // ---- reference rows ----
    if (d.refIds.length) {
      body.append(ui.el('tr', { class: 'bm-refsep', 'aria-hidden': 'true' }, ui.el('td', { colspan: String(nCols) }, ui.el('span', {}, 'References'))));
      for (const id of d.refIds) {
        const model = r.model(id) || { id, label: id, short: id, kind: 'reference', flags: [], lines: null };
        body.append(buildRow(ctx, scores, opt, d, model, true, { pinned, lines, showMean, showGap, navRow, nav, meanLabel, plannedHere }));
        csv.push(csvRow(ctx, scores, d, id, true));
      }
    }
    table.append(body);
  });

  wireKeyboard(ctx, table, grid);
  ctx.zoom.table(table, { cells: 'td.bm-v' }); // hover: enlarged value, row and column highlighted
  return { table, csv };
}

/** One row (main or reference) of a metric block. */
function buildRow(ctx, scores, opt, d, model, isRef, env) {
  const { ui, registry: r } = ctx;
  const { pinned, lines, showMean, showGap, navRow, nav, meanLabel, plannedHere = true } = env;
  const metricId = d.metric.id;
  const colour = rowColour(ctx, model.id, isRef);
  navRow();
  const tr = ui.el('tr', {
    class: ['bm-row', isRef && 'bm-row--ref', isRef && `bm-ref-${model.id}`, pinned.has(model.id) && 'is-pinned'],
    dataset: { set: model.id },
  });

  // label cell: dot, name (always the full label), "K562 only" / "known issue" tags, pin button
  const nameBtn = ui.el('button', { type: 'button', class: 'bm-name', title: model.label },
    ui.el('span', { class: 'bm-dot', style: { '--dot': colour }, 'aria-hidden': 'true' }),
    ui.el('span', { class: 'bm-name-full' }, model.label));
  ui.bind(nameBtn, { type: 'model', id: model.id }, () => labelTip(ctx, scores, d, model, isRef));
  const tags = [];
  if (model.lines && model.lines.length < lines.length) {
    const tag = ui.el('span', { class: 'bm-tag' }, model.lines.length === 1 ? `${r.lineLabel(model.lines[0])} only` : `${model.lines.length} lines`);
    tags.push(tag);
  }
  if (model.flags?.includes('experimental')) tags.push(ui.el('span', { class: 'bm-tag bm-tag--exp' }, 'test'));
  const issue = ui.issueBadge ? ui.issueBadge(model.id) : null;
  if (issue) tags.push(issue);
  const pin = ui.el('button', {
    type: 'button',
    class: 'bm-pin',
    'aria-pressed': String(pinned.has(model.id)),
    'aria-label': pinned.has(model.id) ? 'Unpin this model' : 'Pin this model',
    tabindex: '-1',
    dataset: { set: model.id },
  }, ui.icon('pin', 14));
  ui.bind(pin, null, () => ({ title: ctx.state.isPinned(model.id) ? 'Unpin' : 'Pin', note: 'Pinned models are outlined in every view of the site (key: P).' }));
  pin.addEventListener('click', (e) => {
    e.stopPropagation();
    ctx.tooltip.hide();
    ctx.state.togglePin(model.id);
  });
  tr.append(ui.el('th', { class: 'bm-label', scope: 'row' },
    ui.el('div', { class: 'bm-label-in' }, nav(nameBtn, 0), tags, pin)));

  // line cells
  lines.forEach((l, i) => {
    const td = ui.el('td', { class: 'bm-v', dataset: { zc: l.id } });
    const v = scores.value(model.id, l.id, metricId);
    fillCell(ctx, scores, d, td, model, isRef, l.id, v, colour);
    ui.bind(td, { type: 'cell', set: model.id, metric: metricId, line: l.id }, () => cellTip(ctx, scores, d, model, isRef, l.id));
    tr.append(nav(td, 1 + i));
  });

  // planned columns
  opt.planned.forEach((p, i) => {
    if (!plannedHere) {
      tr.append(ui.el('td', { class: 'bm-planned bm-planned--blank', 'aria-hidden': 'true' }));
      return;
    }
    const td = ui.el('td', { class: 'bm-planned hatch' });
    ui.bind(td, plannedEntity(p), () => plannedTip(p));
    tr.append(nav(td, 1 + lines.length + i));
  });

  // summaries
  let col = 1 + lines.length + opt.planned.length;
  if (showMean) {
    const td = ui.el('td', { class: 'bm-sum', dataset: { zc: 'mean' } });
    td.append(meanBar(ctx, scores, d, model, colour, meanLabel));
    ui.bind(td, { type: 'cell', set: model.id, metric: metricId, line: 'all' }, () => cellTip(ctx, scores, d, model, isRef, 'all'));
    tr.append(nav(td, col));
    col += 1;
  }
  if (showGap) {
    const td = ui.el('td', { class: 'bm-sum', dataset: { zc: 'gap' } });
    const g = d.gap(model.id);
    td.append(gapBar(ctx, g, colour, d.gapSharedLines));
    ui.bind(td, { type: 'cell', set: model.id, metric: metricId, line: 'all' }, () => gapTip(ctx, d, model, g));
    tr.append(nav(td, col));
  }
  return tr;
}

/** Colour of a row: reference token for references, the model's (group) colour otherwise. */
function rowColour(ctx, id, isRef) {
  if (isRef && REFERENCE_TOKENS[id]) return ctx.colours.token(REFERENCE_TOKENS[id]);
  return ctx.colours.model(id);
}

/** Write a line cell: text and background for the current view, hatched when there is no value. */
function fillCell(ctx, scores, d, td, model, isRef, line, v, colour) {
  const { format, colours } = ctx;
  const view = ctx.blockState.view;
  if (!v) {
    td.classList.add('is-na');
    td.setAttribute('aria-label', `${model.label}, ${ctx.registry.lineLabel(line)}: no value`);
    return;
  }
  let text;
  let fill;
  if (view === 'rank') {
    const rank = rankOf(scores, d, model.id, line, isRef, v);
    const n = d.nRanked.get(line) || 0;
    text = isRef ? `(${rank})` : String(rank);
    fill = isRef ? refFill(ctx, colour) : colours.shade(colour, 0.1 + 0.85 * d.rankT(rank, n));
  } else if (view === 'delta') {
    const delta = scores.delta(model.id, TRAIN_MEAN, d.metric.id, line); // paired by split seed
    text = isNum(delta) ? format.signed(delta, format.digits(d.metric.id)) : format.dash;
    fill = isRef ? refFill(ctx, colour) : (isNum(delta) ? colours.diverging(d.deltaS(delta)) : colours.token('--surface-2'));
  } else {
    text = format.metric(d.metric.id, v.mean);
    fill = isRef ? refFill(ctx, colour) : colours.shade(colour, 0.1 + 0.85 * d.valueT(v.mean));
  }
  td.style.background = fill;
  td.style.color = colours.textOn(fill);
  td.textContent = text;
  if (v.nSeeds === 1) td.classList.add('is-one-seed');
}

/** Constant, soft fill of a reference row. */
function refFill(ctx, colour) {
  return ctx.colours.shade(colour, ctx.colours.isDark() ? 0.42 : 0.5);
}

/** Rank of a main row, or the rank a reference row would take among the main rows. */
function rankOf(scores, d, id, line, isRef, v) {
  if (!isRef) return d.ranks.get(line)?.get(id) ?? null;
  let better = 0; // main rows better than this reference, each compared on the split seeds both have
  for (const other of d.mainIds) {
    const diff = scores.pairedDelta(other, id, d.metric.id, line);
    if (diff && d.good(diff.mean) > 0) better += 1;
  }
  return better + 1;
}

/** Horizontal bar of the all-lines mean with a dashed Train Mean marker and the value. */
function meanBar(ctx, scores, d, model, colour, meanLabel) {
  const { ui, format } = ctx;
  const v = scores.overall(model.id, d.metric.id);
  const tm = scores.overall(TRAIN_MEAN, d.metric.id);
  const track = ui.el('span', { class: 'bm-bar-track' });
  if (v) {
    track.append(ui.el('span', { class: 'bm-bar-fill', style: { width: `${(d.barT(v.mean) * 100).toFixed(1)}%`, background: colour } }));
  } else {
    track.classList.add('hatch');
  }
  if (tm) track.append(ui.el('span', { class: 'bm-bar-tm', style: { left: `${(d.barT(tm.mean) * 100).toFixed(1)}%` } }));
  const partial = v && v.lines && v.lines.length < ctx.registry.lines().length;
  return ui.el('div', { class: 'bm-bar', 'aria-label': `${meanLabel}: ${v ? format.metric(d.metric.id, v.mean) : 'no value'}` },
    track,
    ui.el('span', { class: ['bm-bar-val', !v && 'is-missing'] }, v ? format.metric(d.metric.id, v.mean) : format.dash,
      partial ? ui.el('sup', { class: 'bm-sup' }, linesTag(ctx, v.lines)) : null));
}

/** Short tag for a subset of lines: the line's name for one line, else "3 lines". */
function linesTag(ctx, lines) {
  return lines.length === 1 ? ctx.registry.lineLabel(lines[0]) : `${lines.length} lines`;
}

/** Small 0-100% bar of the gap closed, or a dash with the reason in the tooltip. */
function gapBar(ctx, g, colour, sharedLines) {
  const { ui, format } = ctx;
  if (!g || g.value === null) {
    return ui.el('div', { class: 'bm-gap is-missing' }, ui.el('span', { class: 'bm-gap-track hatch' }), ui.el('span', { class: 'bm-gap-val' }, format.dash));
  }
  const pct = Math.round(g.value * 100);
  const label = `${pct < 0 ? format.minus : ''}${Math.abs(pct)}%`;
  return ui.el('div', { class: 'bm-gap' },
    ui.el('span', { class: 'bm-gap-track' },
      ui.el('span', { class: 'bm-gap-fill', style: { width: `${(clamp01(g.value) * 100).toFixed(1)}%`, background: colour } })),
    ui.el('span', { class: ['bm-gap-val', g.value < 0 && 'is-neg'] }, label,
      g.partial && !(sharedLines && sharedLines.join(',') === g.lines.join(','))
        ? ui.el('sup', { class: 'bm-sup' }, linesTag(ctx, g.lines)) : null));
}

/** Header row of a model group (grouped view). */
function groupRow(ctx, groupId, members, nCols, nav) {
  const { ui } = ctx;
  const group = ctx.registry.group(groupId);
  const colour = ctx.colours.group(groupId);
  const btn = ui.el('button', { type: 'button', class: 'bm-group' },
    ui.el('span', { class: 'bm-group-strip', style: { background: colour }, 'aria-hidden': 'true' }),
    ui.el('span', {}, group?.label ?? groupId),
    ui.el('span', { class: 'bm-group-n' }, String(members.length)));
  ui.bind(btn, groupEntity(ctx, groupId, members), () => ({
    title: group?.label ?? groupId,
    colour,
    rows: [['Models in this table', members.length]],
    note: members.map((m) => m.label).join(', '),
  }));
  return ui.el('tr', { class: 'bm-grouprow' }, ui.el('th', { colspan: String(nCols), scope: 'rowgroup' }, nav(btn, 0)));
}

// ---- tooltips ----------------------------------------------------------------------------------------

function meanSdOf(ctx, v, metricId) {
  return v ? ctx.format.meanSd(v, metricId) : ctx.format.dash;
}

/** Plain reason why a cell has no value. */
function missingReason(ctx, scores, model, metricId, line) {
  const r = ctx.registry;
  const metric = r.metric(metricId);
  const lineText = line === 'all' ? 'any line' : r.lineLabel(line);
  if (model.lines && line !== 'all' && !model.lines.includes(line)) {
    return `Not run on ${lineText}: this model was run on ${model.lines.map((l) => r.lineLabel(l)).join(', ')} only.`;
  }
  if (model.id === UPPER_BOUND) {
    if (!metric.ceiling) return 'Upper Bound not defined for this metric: Cell Eval 2 defines its data ceiling only for some metrics.';
    const have = scores.linesOf(UPPER_BOUND, metricId);
    if (have.length) return `Upper Bound not computed for ${lineText} yet (available: ${have.map((l) => r.lineLabel(l)).join(', ')}).`;
    return 'Upper Bound not computed yet for this metric.';
  }
  if (!scores.sets().includes(model.id)) return 'No results for this model in the data yet.';
  if (!scores.has(model.id, metricId)) return `${metric.label} was not computed for this model.`;
  return `No value for ${lineText} in the results.`;
}

/** Text after the numbers: better / worse than a reference. */
function versus(ctx, d, delta) {
  if (!isNum(delta)) return null;
  const digits = ctx.format.digits(d.metric.id);
  if (Number(delta.toFixed(digits)) === 0) return `${ctx.format.signed(delta, digits)} (same)`;
  const better = d.lower ? delta < 0 : delta > 0;
  return `${ctx.format.signed(delta, digits)} (${better ? 'better' : 'worse'})`;
}

function seedList(ctx, v, metricId) {
  return v.seeds.map((s) => `s${s.seed}: ${ctx.format.metric(metricId, s.value)}`).join(' · ');
}

function knockdownText(ctx, v) {
  const ns = v.seeds.map((s) => s.n).filter(isNum);
  if (!ns.length) return null;
  const lo = Math.min(...ns);
  const hi = Math.max(...ns);
  return lo === hi ? ctx.format.int(lo) : `${ctx.format.int(lo)}–${ctx.format.int(hi)} (per seed)`;
}

function oneSeedNote(ctx, scores, model, metricId, v) {
  const s = v.seeds[0]?.seed;
  return `Single seed: this value comes from seed ${s} only, so there is no SD.${model.id === UPPER_BOUND ? '' : ' Some metrics (e.g. the DE metrics of single embeddings) were computed for seed 0 only.'}`;
}

function cellTip(ctx, scores, d, model, isRef, line) {
  const { format, registry: r } = ctx;
  const metricId = d.metric.id;
  const v = scores.value(model.id, line, metricId);
  const colour = rowColour(ctx, model.id, isRef);
  const where = line === 'all' ? `${r.lines().length}-line mean` : r.lineLabel(line);
  const base = { title: model.label, subtitle: `${d.metric.label} · ${where}`, colour };
  if (!v) return { ...base, rows: [['Value', 'no value']], note: missingReason(ctx, scores, model, metricId, line) };
  const rows = [['Mean ± SD', format.meanSd(v, metricId), { strong: true }]];
  rows.push(['Seeds', `${format.seeds(v.nSeeds)} · ${seedList(ctx, v, metricId)}`]);
  if (line === 'all' && v.lines) rows.push(['Lines', v.lines.map((l) => r.lineLabel(l)).join(', ')]);
  const rank = rankOf(scores, d, model.id, line, isRef, v);
  const n = d.nRanked.get(line) || 0;
  if (rank) rows.push(['Rank', isRef ? `would rank ${rank} of ${n + 1}` : `${rank} of ${n}`]);
  if (model.id !== TRAIN_MEAN) rows.push(['vs Train Mean', versus(ctx, d, scores.delta(model.id, TRAIN_MEAN, metricId, line)) ?? format.dash]);
  if (model.id !== BEST_SINGLE) rows.push(['vs Best single', versus(ctx, d, scores.delta(model.id, BEST_SINGLE, metricId, line)) ?? format.dash]);
  const kd = knockdownText(ctx, v);
  if (kd) rows.push(['Knockdowns', kd]);
  const notes = [];
  if (v.nSeeds === 1) notes.push(oneSeedNote(ctx, scores, model, metricId, v));
  if (line === 'all' && v.lines && v.lines.length < r.lines().length) {
    notes.push(`Mean over ${v.lines.map((l) => r.lineLabel(l)).join(', ')} only (no value for the other lines).`);
  }
  return { ...base, rows, note: notes.join(' ') || null };
}

function labelTip(ctx, scores, d, model, isRef) {
  const { format, ui } = ctx;
  const metricId = d.metric.id;
  const base = ui.describe({ type: 'model', id: model.id }) || { title: model.label };
  const v = scores.overall(model.id, metricId);
  const rows = [[`${d.metric.label}, ${ctx.registry.lines().length}-line mean`, v ? format.meanSd(v, metricId) : format.dash]];
  if (!isRef) {
    const rank = d.ranks.get('all')?.get(model.id);
    rows.push(['Rank', rank ? `${rank} of ${d.nRanked.get('all')}` : format.dash]);
  } else {
    rows.push(['Row', 'reference (not ranked, not in the colour scale)']);
  }
  return { ...base, colour: rowColour(ctx, model.id, isRef), rows, hint: 'Click for details · pin with the pin button or P' };
}

function lineTip(ctx, scores, d, line) {
  const best = [...(d.ranks.get(line.id) || new Map())].find(([, rank]) => rank === 1);
  const tm = scores.value(TRAIN_MEAN, line.id, d.metric.id);
  return {
    title: line.label,
    subtitle: 'Cell line',
    rows: [
      ['Best here', best ? ctx.registry.label(best[0]) : ctx.format.dash],
      ['Train Mean', meanSdOf(ctx, tm, d.metric.id)],
    ],
  };
}

function gapTip(ctx, d, model, g) {
  const { format, registry: r } = ctx;
  const base = { title: model.label, subtitle: `${d.metric.label} · gap closed`, colour: rowColour(ctx, model.id, d.refIds.includes(model.id)) };
  if (!g || g.value === null) return { ...base, rows: [['Gap closed', format.dash]], note: g?.reason || 'Not available.' };
  const id = d.metric.id;
  return {
    ...base,
    rows: [
      ['Gap closed', `${format.pct(g.value, 1)}${g.value < 0 ? ' (below Train Mean)' : ''}`, { strong: true }],
      ['Lines used', g.lines.map((l) => r.lineLabel(l)).join(', ')],
      ['Model', format.metric(id, g.s)],
      ['Train Mean', format.metric(id, g.tm), { swatch: ctx.colours.token('--tm') }],
      ['Upper Bound', format.metric(id, g.ub), { swatch: ctx.colours.token('--ub') }],
    ],
    note: `(model − Train Mean) / (Upper Bound − Train Mean) from the means over the lines used.${g.partial ? ' The Upper Bound is not available for every line yet, so only the lines listed are used.' : ''}`,
  };
}

function plannedTip(p) {
  return { title: p.label, subtitle: p.note || 'planned', note: 'Planned: no results yet for this generalisation setting.' };
}

// ---- details entities that are not models / metrics / cells ----------------------------------------

function plannedEntity(p) {
  return {
    type: 'html',
    title: p.label,
    html: `<p><strong>${escape(p.note || 'Planned')}.</strong> This generalisation setting has no results yet; the column is kept so the matrix shows where the benchmark is going. See the roadmap for what is planned.</p>`,
  };
}

function gapEntity(metric) {
  return {
    type: 'html',
    title: 'Gap closed',
    html: `<p>How much of the distance between <strong>Train Mean</strong> (0%) and the <strong>Upper Bound</strong> (100%, the Cell Eval 2 data ceiling) a model covers on <em>${escape(metric.label)}</em>:</p>`
      + '<p><code>(model − Train Mean) / (Upper Bound − Train Mean)</code></p>'
      + '<p>It uses the means over the cell lines where the model, Train Mean and the Upper Bound all have values, so it works the same for metrics where lower is better. Below 0% the model is worse than Train Mean. Metrics without a data ceiling show a dash.</p>',
  };
}

function groupEntity(ctx, groupId, members) {
  const group = ctx.registry.group(groupId);
  const items = members.map((m) => `<li><strong>${escape(m.label)}</strong>${m.description ? ` - ${escape(ctx.md.text ? ctx.md.text(m.description) : m.description)}` : ''}</li>`).join('');
  return { type: 'html', title: group?.label ?? groupId, html: `<p>Models of this group in the table:</p><ul>${items}</ul>` };
}

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---- legend and footnote ------------------------------------------------------------------------------

function buildLegend(ctx, scores, opt, bs, models) {
  const { ui } = ctx;
  const wrap = ui.el('div', { class: 'bm-legend', role: 'list' });
  const item = (swatch, label, entity, tip) => {
    const btn = ui.el('button', { type: 'button', class: 'bm-leg', role: 'listitem' }, swatch, ui.el('span', {}, label));
    ui.bind(btn, entity, tip);
    wrap.append(btn);
  };
  // model groups present in the rows (models.yaml order)
  const present = new Map();
  for (const m of models) {
    if (!present.has(m.group)) present.set(m.group, []);
    present.get(m.group).push(m);
  }
  for (const g of ctx.registry.groups()) {
    if (!present.has(g.id)) continue;
    const colour = ctx.colours.group(g.id);
    const members = present.get(g.id);
    item(ui.el('span', { class: 'bm-leg-strip', style: { '--c': colour }, 'aria-hidden': 'true' }), g.label, groupEntity(ctx, g.id, members), () => ({
      title: g.label,
      colour,
      rows: [['Models shown', members.length]],
      note: 'Cells of these models are shaded in this colour: stronger = better within the metric block.',
    }));
  }
  // reference rows
  for (const id of opt.references) {
    const m = ctx.registry.model(id);
    if (!m) continue;
    const colour = rowColour(ctx, id, true);
    item(ui.el('span', { class: 'bm-leg-swatch', style: { background: refFill(ctx, colour), borderColor: colour }, 'aria-hidden': 'true' }), m.label,
      { type: 'model', id }, () => ({ ...ui.describe({ type: 'model', id }), colour }));
  }
  // markers
  item(ui.el('span', { class: 'bm-leg-swatch hatch', 'aria-hidden': 'true' }), 'no value', {
    type: 'html',
    title: 'Cells without a value',
    html: '<p>Hatched grey cells have no value. Hover one to see why: the model was not run on that cell line, the metric was not computed for it, or the Upper Bound is not defined or not computed yet.</p>',
  }, () => ({ title: 'No value', note: 'Hover a hatched cell to see why it has no value.' }));
  item(ui.el('span', { class: 'bm-leg-seed', 'aria-hidden': 'true' }), 'single seed', {
    type: 'html',
    title: 'Values from a single seed',
    html: '<p>A small dot in the corner of a cell marks a value from one split seed only, so it has no SD. For example, the DE metrics, pds L1/L2 and the normalised error of the single embeddings were computed for seed 0 only (the other seeds were scored with a reduced metric set).</p>',
  }, () => ({ title: 'Single seed', note: 'The dot marks a value from one seed only (no SD).' }));
  item(ui.el('span', { class: 'bm-leg-pin', 'aria-hidden': 'true' }), 'pinned', {
    type: 'html',
    title: 'Pinned models',
    html: '<p>Pin a model with the pin button next to its name (or the P key) to outline it in every table and chart of the site. Pinned models are listed in the bar at the top.</p>',
  }, () => ({ title: 'Pinned', note: 'Pinned models are outlined in every view.' }));
  return wrap;
}

function footText(ctx, bs, opt) {
  const { ui } = ctx;
  const parts = {
    values: 'Colour: stronger = better within each metric block (from the block\'s worst to its best main row).',
    rank: 'Numbers are ranks among the main rows on that line (1 = best); references show the rank they would take in brackets.',
    delta: 'Numbers are differences to Train Mean on the same line; blue = better than Train Mean, red = worse.',
  };
  return [
    parts[bs.view] || parts.values,
    ' ',
    ui.el('span', { class: 'bm-foot-sep' }, 'Hover for mean ± SD over the seeds. A small superscript on a summary marks the lines used when not all have a value.'),
  ];
}

// ---- CSV ------------------------------------------------------------------------------------------------

function csvRow(ctx, scores, d, id, isRef) {
  const m = ctx.registry.model(id);
  const metricId = d.metric.id;
  const cells = d.lines.flatMap((l) => {
    const v = scores.value(id, l.id, metricId);
    return v ? [v.mean, v.sd, v.nSeeds] : [null, null, null];
  });
  const o = scores.overall(id, metricId);
  const g = d.gap(id);
  return [metricId, d.metric.label, id, m?.label ?? id, m?.kind ?? '', m?.group ?? '', isRef ? 'yes' : 'no', ...cells,
    o ? o.mean : null, o ? o.sd : null, o ? o.nSeeds : null, o ? o.lines.join(' ') : '',
    g && g.value !== null ? g.value : null, g && g.lines ? g.lines.join(' ') : ''];
}

function csvName(block) {
  const base = String(block.title || 'benchmark-matrix').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${base || 'benchmark-matrix'}.csv`;
}

// ---- keyboard: roving focus over the grid of focusable cells ---------------------------------------

export function wireKeyboard(ctx, table, grid) {
  const first = grid.find((row) => row && row.some(Boolean))?.find(Boolean);
  if (first) first.tabIndex = 0;
  let active = first;
  const focus = (node) => {
    if (!node) return;
    if (active && active !== node) active.tabIndex = -1;
    node.tabIndex = 0;
    active = node;
    node.focus();
  };
  /** Node in row r nearest to column c. */
  const nearest = (r, c) => {
    const row = grid[r];
    if (!row) return null;
    let best = null;
    let bestDist = Infinity;
    row.forEach((n, i) => {
      if (n && Math.abs(i - c) < bestDist) {
        best = n;
        bestDist = Math.abs(i - c);
      }
    });
    return best;
  };
  table.addEventListener('focusin', (e) => {
    const node = e.target.closest('[data-nav-r]');
    if (node && node !== active) {
      if (active) active.tabIndex = -1;
      node.tabIndex = 0;
      active = node;
    }
  });
  table.addEventListener('keydown', (e) => {
    const node = e.target.closest('[data-nav-r]');
    if (!node) return;
    const r = Number(node.dataset.navR);
    const c = Number(node.dataset.navC);
    let target = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const row = grid[r] || [];
      const step = e.key === 'ArrowRight' ? 1 : -1;
      for (let i = c + step; i >= 0 && i < row.length; i += step) if (row[i]) { target = row[i]; break; }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      for (let i = r + step; i >= 0 && i < grid.length; i += step) {
        target = nearest(i, c);
        if (target) break;
      }
    } else if (e.key === 'Home' || e.key === 'End') {
      const row = (grid[r] || []).filter(Boolean);
      target = e.key === 'Home' ? row[0] : row[row.length - 1];
    } else if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const set = node.closest('tr[data-set]')?.dataset.set;
      if (set) {
        e.preventDefault();
        ctx.state.togglePin(set);
      }
      return;
    } else {
      return;
    }
    e.preventDefault();
    if (target) {
      ctx.tooltip.hide();
      focus(target);
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
}
