/**
 * `s1-heatmap` block: the results of S1 (seen knockdown, unseen cell line) as heatmaps.
 *
 *   - type: s1-heatmap
 *     mode: overview        at a glance: one fixed embedding per model (scores.json `overview`); rows = the
 *                           methods, then the cross-line mean under a separator; columns = the four held-out
 *                           lines and a bar of the 4-line mean with dashed marks of the training average and
 *                           the cross-line mean; one block per metric. Shading per line column within each
 *                           block: the best of the rows = the strongest colour (lower is better for the errors).
 *     metrics: [...]        metric blocks (default: all six)
 *     set: any | all4       start test set; set_toggle: true offers the switch
 *
 *   - type: s1-heatmap
 *     mode: embeddings      every embedding: rows = the real embeddings (sorted by the ridge 4-line mean),
 *                           then the controls; column groups = models × (four lines + their mean)
 *     models: [emb, knn, emb_ctx]
 *     kinds: [single]       which rows: the `kind` of the data file's embeddings (S2: single, fusion,
 *                           ablation). Left out, every row is shown.
 *     metric: pds_cosine    start metric; metric_picker: true offers the others
 *     set / set_toggle      as above
 *     view: values | train_mean | ridge     values (one blue from chance), or the difference to the training
 *                           average / to ridge with the same embedding (blue = better, orange = worse, grey = 0)
 *     views: [...]          the views offered (default all three)
 *     references: true      rows of the training average and the cross-line mean in the values view
 *
 *   data: s1/scores.json | s2/scores.json   the file to draw (default s1/scores.json). Both scenarios have
 *                           the same shape, so every option above works on either; the reference rows and the
 *                           model the "Δ ridge" view compares with are named by the file, not here.
 *
 * Numbers come only from the data file (build/sources/s1.py, s2.py). Hover a cell for mean ± SD, seeds
 * and knockdowns; click it (or Enter) for the details. Arrow keys move between the cells.
 */
import { registerComponent } from '../core/registry.js';
import { wireKeyboard } from './benchmark-matrix.js';
import {
  loadS1, loadCss, isNum, clamp01, good, betterText, arrow, num, signed, meanSd, versus, seedsText, lineLabel,
  methodColour, unitColour, choiceText, cellEntity, unitEntity, lineEntity, metricEntity, lazyEntity,
  lineKicker, lineRows, sc,
} from './s1-common.js';

const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

const VIEWS = [
  { value: 'values', label: 'Values', title: 'The mean of each cell' },
  { value: 'train_mean', label: 'Δ training average', title: 'Difference to the training average in the same line' },
  { value: 'ridge', label: 'Δ ridge', title: 'Difference to ridge with the same embedding in the same line (the ridge columns are then left out)' },
];

registerComponent('s1-heatmap', {
  rerenderOn: ['theme'],

  async render(el, block, ctx) {
    ctx.ui.loading(el, 'Loading the S1 results…');
    const [s1] = await Promise.all([loadS1(ctx, block.data), loadCss({ matrix: true })]);
    if (block.mode === 'embeddings') renderEmbeddings(el, block, ctx, s1);
    else renderOverview(el, block, ctx, s1);
  },
});

// ---- shared pieces ------------------------------------------------------------------------------------

function shell(ctx, cls) {
  const { el } = ctx.ui;
  const root = el('div', { class: ['bm', 's1', cls] });
  const toolbar = el('div', { class: 'bm-toolbar' });
  const legend = el('div', { class: 's1-legend' });
  const scroller = el('div', { class: 'bm-scroll', tabindex: '-1' });
  const foot = el('p', { class: 'bm-foot' });
  root.append(el('div', { class: 'bm-controls' }, toolbar), legend, scroller, foot);
  return { root, toolbar, legend, scroller, foot };
}

function setToggle(ctx, s1, bs, onChange) {
  const { el } = ctx.ui;
  return el('span', { class: 'bm-view' }, el('span', { class: 'bm-view-label' }, 'Test set'),
    ctx.ui.segmented({
      title: 'Which test knockdowns',
      options: s1.sets.map((s) => ({ value: s.id, label: s.short, title: `${s.label}: ${s.description}` })),
      value: bs.set,
      onChange: (v) => { bs.set = v; onChange(); },
    }));
}

function csvButton(ctx, name, rows) {
  return ctx.ui.button({
    label: 'CSV', icon: 'download', small: true, title: 'Download the table as CSV (raw numbers)',
    onClick: () => { const r = rows(); if (r) ctx.ui.downloadCsv(name(), r); },
  });
}

/** Rows of focusable nodes for the arrow keys (benchmark-matrix's wireKeyboard). */
function navGrid() {
  const grid = [];
  return {
    grid,
    row() { grid.push([]); },
    add(node, col) {
      node.tabIndex = -1;
      node.dataset.navR = String(grid.length - 1);
      node.dataset.navC = String(col);
      grid[grid.length - 1][col] = node;
      return node;
    },
  };
}

function metricHead(ctx, s1, m) {
  const { el } = ctx.ui;
  const btn = el('button', { type: 'button', class: 'bm-metric' },
    el('span', { class: 'bm-metric-name' }, m.label),
    el('span', { class: 's1-dir' }, `${arrow(m)} ${betterText(m)}`),
    el('span', { class: 's1-src' }, m.source));
  ctx.ui.bind(btn, metricEntity(ctx, s1, m.id), () => ({ title: m.label, subtitle: `${m.source} · ${betterText(m)}`, note: m.question }));
  return btn;
}

function fillCell(ctx, td, fill, text) {
  td.style.background = fill;
  td.style.color = ctx.colours.textOn(fill);
  td.textContent = text;
}

// ---- at a glance ------------------------------------------------------------------------------------------

function renderOverview(el, block, ctx, s1) {
  const bs = ctx.blockState;
  const metrics = (block.metrics ? asArray(block.metrics) : s1.metrics.map((m) => m.id)).filter((id) => s1.metric(id));
  const units = (block.units ? asArray(block.units) : s1.raw.overview).filter((id) => s1.unit(id));
  if (!metrics.length || !units.length) throw new Error('s1-heatmap: no metrics or rows to show.');
  if (!bs.set || !s1.set(bs.set)) bs.set = s1.set(block.set) ? block.set : s1.sets[0].id;
  const ui = shell(ctx);
  let current = null;
  const draw = () => {
    current = overviewTable(ctx, s1, metrics, units, bs.set);
    ui.scroller.replaceChildren(current.table);
    ui.foot.replaceChildren([s1.raw.method.overview && `Rows: ${s1.raw.method.overview}`,
      s1.set(bs.set).description, s1.raw.method.values].filter(Boolean).join(' '));
    ctx.tooltip.hide();
  };
  if (block.set_toggle !== false) ui.toolbar.append(setToggle(ctx, s1, bs, draw));
  ui.toolbar.append(ctx.ui.el('span', { class: 'bm-spacer' }), csvButton(ctx, () => `s1-at-a-glance-${bs.set}.csv`, () => current?.csv));
  ui.legend.append(...overviewLegend(ctx, s1));
  el.replaceChildren(ui.root);
  draw();
}

function overviewLegend(ctx, s1) {
  const { el } = ctx.ui;
  return [
    el('span', {}, 'Shading per line column within each metric: the strongest colour is the best row.'),
    ...s1.references.map((u) => el('span', {},
      el('span', { class: 's1-legend-mark', style: { '--ref': methodColour(ctx, s1.unit(u).model) } }),
      s1.unit(u).label.toLowerCase())),
    el('span', {}, el('span', { class: 'bm-leg-seed', 'aria-hidden': 'true' }), ' one seed only (DE overlap: seed 0)'),
  ];
}

/** Bar scale of the 4-line means: bar length = the value, from the chance level (PDS: 0.5) or else from 0. */
function barScale(m, means) {
  const base = isNum(m.chance) ? m.chance : 0;
  const hi = Math.max(...means);
  const top = hi + 0.08 * (hi - base);
  return (v) => (top === base ? 1 : clamp01((v - base) / (top - base)));
}

function overviewTable(ctx, s1, metrics, units, set) {
  const { ui, colours } = ctx;
  const { el } = ui;
  const lines = s1.lines;
  const nCols = lines.length + 2;
  const isRef = (u) => s1.model(s1.unit(u).model)?.kind === 'reference';
  const main = units.filter((u) => !isRef(u));
  const refs = units.filter(isRef);
  const table = el('table', { class: 'bm-table' });
  table.append(el('colgroup', {}, el('col', { class: 'bm-col-label' }), lines.map(() => el('col', { class: 'bm-col-line' })), el('col', { class: 'bm-col-mean' })));
  const nav = navGrid();
  const csv = [['metric', 'metric_label', 'test_set', 'unit', 'unit_label',
    ...lines.flatMap((l) => [`${l}_mean`, `${l}_sd`, `${l}_seeds`]), 'mean_of_4_lines']];

  metrics.forEach((mid, bi) => {
    const m = s1.metric(mid);
    const body = el('tbody', { class: 'bm-block', dataset: { metric: mid } });
    if (bi > 0) body.append(el('tr', { class: 'bm-spacer', 'aria-hidden': 'true' }, el('td', { colspan: String(nCols) })));

    // shading: per line column over every row of the block (best = 1, worst = 0)
    const shadeT = new Map();
    for (const l of lines) {
      const g = units.map((u) => { const v = s1.value(u, l, set, mid); return v ? good(m, v.mean) : null; });
      const ok = g.filter(isNum);
      const lo = Math.min(...ok);
      const hi = Math.max(...ok);
      units.forEach((u, k) => shadeT.set(`${u}|${l}`, isNum(g[k]) ? (hi === lo ? 0 : (g[k] - lo) / (hi - lo)) : null));
    }
    const means = new Map(units.map((u) => [u, s1.mean4(u, set, mid)?.mean]));
    const barT = barScale(m, [...means.values()].filter(isNum));
    const marks = s1.references
      .map((u) => ({ unit: u, mean: s1.mean4(u, set, mid)?.mean, colour: methodColour(ctx, s1.unit(u).model) }))
      .filter((mk) => isNum(mk.mean));
    const rank = (u, l) => {
      const mine = s1.value(u, l, set, mid);
      if (!mine) return null;
      return 1 + units.filter((o) => { const v = s1.value(o, l, set, mid); return v && good(m, v.mean) > good(m, mine.mean); }).length;
    };

    // header row: metric | lines | mean
    nav.row();
    const head = el('tr', { class: 'bm-head' });
    head.append(el('th', { class: 'bm-label bm-label--head', scope: 'col' }, nav.add(metricHead(ctx, s1, m), 0)));
    lines.forEach((l, i) => {
      const btn = el('button', { type: 'button', class: 'bm-colhead' }, ctx.registry.lineLabel(l));
      ui.bind(btn, lineEntity(ctx, s1, l), () => {
        const best = units.find((u) => rank(u, l) === 1);
        return {
          title: ctx.registry.lineLabel(l),
          subtitle: lineKicker(s1),
          rows: [
            ...(s1.scenario === 's2' ? lineRows(ctx, s1, l)
              : [['Test knockdowns', ctx.format.int(s1.n(set, l))],
                ['Training knockdowns', ctx.format.int(s1.split(l)?.n_train)]]),
            ['Best row here', best ? `${s1.unit(best).label} (${num(ctx, m, s1.value(best, l, set, mid).mean)})` : ctx.format.dash],
          ],
        };
      });
      head.append(el('th', { scope: 'col', dataset: { zc: l } }, nav.add(btn, 1 + i)));
    });
    const sumBtn = el('button', { type: 'button', class: 'bm-colhead bm-colhead--sum' }, 'Mean of 4 lines');
    ui.bind(sumBtn, null, {
      title: 'Mean of 4 lines',
      subtitle: m.label,
      note: 'The mean of the four held-out lines (each line: the mean over its seeds). Longer bar = better. The dashed marks are the training average (grey) and the cross-line mean (gold).',
    });
    head.append(el('th', { scope: 'col', class: 'bm-th-sum', dataset: { zc: 'mean' } }, nav.add(sumBtn, 1 + lines.length)));
    body.append(head);

    const emit = (u, ref) => {
      const unit = s1.unit(u);
      const model = s1.model(unit.model);
      const colour = unitColour(ctx, s1, u);
      nav.row();
      const tr = el('tr', { class: ['bm-row', ref && 'bm-row--ref'], dataset: { unit: u } });
      const name = el('button', { type: 'button', class: 'bm-name', title: unit.label },
        el('span', { class: 'bm-dot', style: { '--dot': colour }, 'aria-hidden': 'true' }),
        el('span', { class: 'bm-name-full' }, unit.label));
      ui.bind(name, unitEntity(ctx, s1, u), () => ({ title: unit.label, subtitle: model?.label, colour, note: model?.description }));
      tr.append(el('th', { class: 'bm-label', scope: 'row' }, el('div', { class: 'bm-label-in' }, nav.add(name, 0))));
      lines.forEach((l, i) => {
        const v = s1.value(u, l, set, mid);
        const td = el('td', { class: 'bm-v', dataset: { zc: l, kind: 'line' } });
        if (v) {
          fillCell(ctx, td, colours.shade(colour, 0.12 + 0.8 * (shadeT.get(`${u}|${l}`) ?? 0)), num(ctx, m, v.mean));
          if (v.n === 1) td.classList.add('is-one-seed');
        } else {
          td.classList.add('is-na');
        }
        ui.bind(td, cellEntity(ctx, s1, u, l, set, mid), () => cellTip(ctx, s1, u, l, set, m, colour, rank(u, l), units.length));
        tr.append(nav.add(td, 1 + i));
      });
      const sum = el('td', { class: 'bm-sum', dataset: { zc: 'mean', kind: 'mean' } }, meanBar(ctx, m, means.get(u), colour, barT, marks));
      ui.bind(sum, cellEntity(ctx, s1, u, 'mean', set, mid), () => meanTip(ctx, s1, u, set, m, colour));
      tr.append(nav.add(sum, 1 + lines.length));
      body.append(tr);
      csv.push([mid, m.label, set, u, unit.label,
        ...lines.flatMap((l) => { const v = s1.value(u, l, set, mid); return v ? [v.mean, v.sd, v.n] : [null, null, null]; }),
        means.get(u) ?? null]);
    };
    main.forEach((u) => emit(u, false));
    if (refs.length) {
      body.append(el('tr', { class: 'bm-refsep', 'aria-hidden': 'true' }, el('td', { colspan: String(nCols) }, el('span', {}, 'Reference: measured in the other lines'))));
      refs.forEach((u) => emit(u, true));
    }
    table.append(body);
  });

  wireKeyboard(ctx, table, nav.grid);
  ctx.zoom.table(table, { cells: 'td.bm-v' });
  return { table, csv };
}

function meanBar(ctx, m, mean, colour, barT, marks) {
  const { el } = ctx.ui;
  const track = el('span', { class: 'bm-bar-track' });
  if (isNum(mean)) track.append(el('span', { class: 'bm-bar-fill', style: { width: `${(Math.max(0.02, barT(mean)) * 100).toFixed(1)}%`, background: ctx.colours.shade(colour, 0.85) } }));
  for (const mk of marks) {
    track.append(el('span', { class: 's1-bar-ref', style: { left: `${(barT(mk.mean) * 100).toFixed(1)}%`, '--ref': mk.colour } }));
  }
  return el('div', { class: 'bm-bar', 'aria-label': `Mean of 4 lines: ${isNum(mean) ? num(ctx, m, mean) : 'no value'}` },
    track, el('span', { class: 'bm-bar-val' }, isNum(mean) ? num(ctx, m, mean) : ctx.format.dash));
}

function cellTip(ctx, s1, u, line, set, m, colour, rank, nRows) {
  const unit = s1.unit(u);
  const v = s1.value(u, line, set, m.id);
  const base = { title: unit.label, subtitle: `${m.label} · ${lineLabel(ctx, line)} · ${s1.set(set).short} test set`, colour };
  if (!v) return { ...base, rows: [['Value', 'none']], note: 'No value for this combination.' };
  const ref = (other) => s1.value(other, line, set, m.id)?.mean;
  const rows = [['Mean ± SD', meanSd(ctx, m, v), { strong: true }], ['Seeds', seedsText(v)], ['Test knockdowns', ctx.format.int(s1.n(set, line))]];
  for (const r of s1.references) {
    if (u !== r && isNum(ref(r))) rows.push([`vs ${s1.unit(r).label.toLowerCase()}`, versus(ctx, m, v.mean - ref(r))]);
  }
  const ch = choiceText(s1, u, line);
  if (ch) rows.push(['Chosen setting', ch]);
  if (rank && nRows) rows.push(['Rank in this column', `${rank} of ${nRows}`]);
  return { ...base, rows };
}

function meanTip(ctx, s1, u, set, m, colour) {
  const unit = s1.unit(u);
  const mv = s1.mean4(u, set, m.id);
  const rows = [['Mean of 4 lines', mv ? num(ctx, m, mv.mean) : ctx.format.dash, { strong: true }]];
  for (const l of s1.lines) rows.push([ctx.registry.lineLabel(l), meanSd(ctx, m, s1.value(u, l, set, m.id))]);
  const other = (o) => s1.mean4(o, set, m.id)?.mean;
  for (const r of s1.references) {
    if (mv && u !== r && isNum(other(r))) rows.push([`vs ${s1.unit(r).label.toLowerCase()}`, versus(ctx, m, mv.mean - other(r))]);
  }
  return {
    title: unit.label,
    subtitle: `${m.label} · mean of 4 lines · ${s1.set(set).short} test set`,
    colour,
    rows,
    note: 'The mean of the four line means; the SD over the seeds is given per line.',
  };
}

// ---- every embedding ---------------------------------------------------------------------------------------

function renderEmbeddings(el, block, ctx, s1) {
  const { ui } = ctx;
  const bs = ctx.blockState;
  const models = asArray(block.models ?? ['emb', 'knn', 'emb_ctx']).filter((id) => s1.model(id));
  if (!models.length) throw new Error('s1-heatmap: `models` names no S1 model.');
  const compare = s1.raw.compare_model || 'emb';
  const views = VIEWS.filter((v) => (!block.views || asArray(block.views).includes(v.value))
    && (v.value !== 'ridge' || s1.model(compare)));
  if (!bs.metric || !s1.metric(bs.metric)) bs.metric = s1.metric(block.metric) ? block.metric : s1.metrics[0].id;
  if (!bs.set || !s1.set(bs.set)) bs.set = s1.set(block.set) ? block.set : s1.sets[0].id;
  if (!bs.view || !views.some((v) => v.value === bs.view)) bs.view = views.some((v) => v.value === block.view) ? block.view : views[0].value;
  const showRefs = block.references !== false;
  const kinds = block.kinds ? asArray(block.kinds) : null;  // which rows: embedding kinds of the data file

  const sh = shell(ctx, 's1-emb');
  let current = null;
  const draw = () => {
    current = embeddingsTable(ctx, s1, { models, metric: bs.metric, set: bs.set, view: bs.view, showRefs, kinds });
    sh.scroller.replaceChildren(current.table);
    sh.legend.replaceChildren(...current.legend);
    sh.foot.replaceChildren(current.foot);
    ctx.tooltip.hide();
  };
  if (block.metric_picker !== false) {
    sh.toolbar.append(ui.select({
      label: 'Metric',
      title: 'Metric shown',
      options: s1.metrics.map((m) => ({ value: m.id, label: `${m.label} (${m.source})` })),
      value: bs.metric,
      onChange: (v) => { bs.metric = v; draw(); },
    }));
  }
  if (block.set_toggle !== false) sh.toolbar.append(setToggle(ctx, s1, bs, draw));
  if (views.length > 1) {
    sh.toolbar.append(ui.el('span', { class: 'bm-view' }, ui.el('span', { class: 'bm-view-label' }, 'Show'),
      ui.segmented({ title: 'What the cells show', options: views, value: bs.view, onChange: (v) => { bs.view = v; draw(); } })));
  }
  sh.toolbar.append(ui.el('span', { class: 'bm-spacer' }), csvButton(ctx, () => `s1-embeddings-${bs.metric}-${bs.set}-${bs.view}.csv`, () => current?.csv));
  el.replaceChildren(sh.root);
  draw();
}

function embeddingsTable(ctx, s1, opt) {
  const { ui, colours } = ctx;
  const { el } = ui;
  const m = s1.metric(opt.metric);
  const { set, view } = opt;
  const lines = s1.lines;
  const cols = [...lines, 'mean'];
  const compare = s1.raw.compare_model || 'emb';
  const models = view === 'ridge' ? opt.models.filter((x) => x !== compare) : opt.models;
  if (!models.length) throw new Error('s1-heatmap: the "Δ ridge" view needs a model other than ridge.');
  const valueOf = (u, c) => (c === 'mean' ? s1.mean4(u, set, m.id)?.mean : s1.value(u, c, set, m.id)?.mean);
  const refOf = (model, emb) => (view === 'train_mean' ? 'train_mean' : view === 'ridge' ? s1.unitOf(compare, emb) : null);

  // rows: real embeddings by the ridge (or first model's) 4-line mean, best first; then the controls
  const sortModel = opt.models.includes(compare) ? compare : opt.models[0];
  const score = (e) => { const v = valueOf(s1.unitOf(sortModel, e.id), 'mean'); return isNum(v) ? good(m, v) : -Infinity; };
  const kinds = opt.kinds;
  const mine = s1.embeddings.filter((e) => !kinds || kinds.includes(e.kind || 'single'));
  const real = mine.filter((e) => !e.control).sort((a, b) => score(b) - score(a));
  const controls = mine.filter((e) => e.control);

  // the numbers of every cell first (colour scales need all of them)
  const cell = new Map();
  for (const e of mine) {
    for (const model of models) {
      const u = s1.unitOf(model, e.id);
      for (const c of cols) {
        const v = valueOf(u, c);
        const r = refOf(model, e.id);
        const d = r && isNum(v) ? v - valueOf(r, c) : null;
        cell.set(`${u}|${c}`, { v, d: isNum(d) ? d : null });
      }
    }
  }
  const all = [...cell.values()];
  const blue = colours.token('--div-pos');
  let colourOf;
  let legend;
  let foot;
  if (view === 'values') {
    if (isNum(m.chance)) {
      const hiG = Math.max(...all.map((x) => x.v).filter(isNum).map((v) => good(m, v)));
      const lo = good(m, m.chance);
      const tOf = (v) => (hiG <= lo ? 0 : clamp01((good(m, v) - lo) / (hiG - lo)));
      colourOf = (u, c, x) => colours.shade(blue, 0.9 * tOf(x.v));
      legend = scaleLegend(ctx, `chance (${num(ctx, m, m.chance)})`, `best (${num(ctx, m, m.direction === 'lower' ? -hiG : hiG)})`, [colours.token('--surface'), colours.shade(blue, 0.9)]);
      foot = `Colour: one blue scale from chance (${num(ctx, m, m.chance)}, no colour) to the best cell of the table; values at or below chance stay uncoloured.`;
    } else {
      // errors have no chance level: per column, from the training average of that column to the column's best
      const best = new Map(cols.map((c) => {
        const xs = [...cell].filter(([k]) => k.endsWith(`|${c}`)).map(([, x]) => x.v).filter(isNum);
        return [c, m.direction === 'lower' ? Math.min(...xs) : Math.max(...xs)];
      }));
      const tOf = (c, v) => {
        const tm = valueOf('train_mean', c);
        const b = best.get(c);
        const span = good(m, b) - good(m, tm);
        return span <= 0 ? 0 : clamp01((good(m, v) - good(m, tm)) / span);
      };
      colourOf = (u, c, x) => colours.shade(blue, 0.9 * tOf(c, x.v));
      legend = scaleLegend(ctx, 'training average of the column', 'best of the column', [colours.token('--surface'), colours.shade(blue, 0.9)]);
      foot = `Colour: ${m.label} has no chance level, so each column is coloured from the training average of that line (no colour) to the best cell of the column; worse than the training average stays uncoloured.`;
    }
  } else {
    const maxAbs = Math.max(1e-12, ...all.map((x) => x.d).filter(isNum).map(Math.abs));
    const mid = colours.token('--s1-mid');
    const neg = colours.token('--s1-neg');
    colourOf = (u, c, x) => {
      const s = Math.max(-1, Math.min(1, good(m, x.d) / maxAbs));
      return s >= 0 ? colours.mix(mid, blue, s) : colours.mix(mid, neg, -s);
    };
    const what = view === 'ridge' ? 'ridge with the same embedding' : 'the training average';
    legend = scaleLegend(ctx, `worse (−${num(ctx, m, maxAbs)})`, `better (+${num(ctx, m, maxAbs)})`, [neg, mid, blue]);
    foot = `Each cell minus ${what} in the same line (the mean column: minus its 4-line mean). Blue = better, orange = worse, grey = no difference; the colour is scaled to the largest difference in the table.`;
  }

  const table = el('table', { class: ['bm-table', `s1-view-${view}`] });
  table.append(el('colgroup', {}, el('col', { class: 'bm-col-label' }),
    models.map(() => [lines.map(() => el('col', { class: 'bm-col-line' })), el('col', { class: 'bm-col-mean' })])));
  const nCols = 1 + models.length * cols.length;
  const nav = navGrid();
  const body = el('tbody', { class: 'bm-block', dataset: { metric: m.id } });
  const csv = [['metric', 'test_set', 'view', 'model', 'embedding', 'control', ...cols.map((c) => (c === 'mean' ? 'mean_of_4_lines' : c))]];

  // group header: one per model
  const groups = el('tr', { class: 's1-grouphead' }, el('th', { class: 'bm-label', scope: 'col' }));
  for (const model of models) {
    const mdl = s1.model(model);
    const btn = el('button', { type: 'button', class: 's1-group', style: { '--g': methodColour(ctx, model) } }, mdl.label);
    ui.bind(btn, lazyEntity({ kicker: `${sc(s1)} method`, title: mdl.label, key: `${s1.scenario}|model|${model}` }, () => {
      const box = el('div', { class: 'prose prose--sm' });
      ctx.md.render(box, mdl.description || '');
      return box;
    }), () => ({ title: mdl.label, colour: methodColour(ctx, model), note: mdl.description }));
    groups.append(el('th', { scope: 'colgroup', colspan: String(cols.length), class: 's1-gstart' }, btn));
  }
  body.append(groups);

  // column header
  nav.row();
  const head = el('tr', { class: 'bm-head' });
  head.append(el('th', { class: 'bm-label bm-label--head', scope: 'col' }, nav.add(metricHead(ctx, s1, m), 0)));
  let col = 1;
  for (const model of models) {
    cols.forEach((c, i) => {
      const label = c === 'mean' ? 'mean' : ctx.registry.lineLabel(c);
      const btn = el('button', { type: 'button', class: ['bm-colhead', c === 'mean' && 'bm-colhead--sum'] }, label);
      if (c === 'mean') ui.bind(btn, null, { title: `${s1.model(model).label} · mean of 4 lines`, note: 'The mean of the four held-out lines (each line: the mean over its seeds).' });
      else ui.bind(btn, lineEntity(ctx, s1, c), () => ({ title: ctx.registry.lineLabel(c), subtitle: `Held-out line · ${s1.model(model).label}`, rows: [['Test knockdowns', ctx.format.int(s1.n(set, c))]] }));
      head.append(el('th', { scope: 'col', class: i === 0 ? 's1-gstart' : null, dataset: { zc: `${model}-${c}` } }, nav.add(btn, col)));
      col += 1;
    });
  }
  body.append(head);

  const emitRow = (e) => {
    nav.row();
    const tr = el('tr', { class: 'bm-row', dataset: { emb: e.id } });
    const name = el('button', { type: 'button', class: 'bm-name', title: e.label },
      el('span', { class: 'bm-name-full' }, e.label));
    ui.bind(name, lazyEntity({ kicker: 'Embedding', title: e.label, subtitle: e.control ? 'Control' : '', key: `${s1.scenario}|emb|${e.id}` }, () => {
      const box = el('div', { class: 'prose prose--sm' });
      ctx.md.render(box, e.description || '');
      return box;
    }), () => ({ title: e.label, subtitle: e.control ? 'Control' : 'Embedding', note: e.description }));
    tr.append(el('th', { class: 'bm-label', scope: 'row' }, el('div', { class: 'bm-label-in' }, nav.add(name, 0),
      e.control ? el('span', { class: 's1-tag-control' }, 'control') : null)));
    let k = 1;
    const out = [];
    for (const model of models) {
      const u = s1.unitOf(model, e.id);
      const colour = methodColour(ctx, model);
      cols.forEach((c, i) => {
        const x = cell.get(`${u}|${c}`);
        const td = el('td', { class: ['bm-v', c === 'mean' && 's1-mean', i === 0 && 's1-gstart'], dataset: { zc: `${model}-${c}`, kind: c === 'mean' ? 'mean' : 'line' } });
        const shown = view === 'values' ? x?.v : x?.d;
        if (isNum(shown)) {
          fillCell(ctx, td, colourOf(u, c, x), view === 'values' ? num(ctx, m, shown) : signed(ctx, m, shown));
          if (c !== 'mean' && s1.value(u, c, set, m.id)?.n === 1) td.classList.add('is-one-seed');
        } else {
          td.classList.add('is-na');
        }
        ui.bind(td, cellEntity(ctx, s1, u, c, set, m.id), () => embTip(ctx, s1, u, c, set, m, colour, view));
        tr.append(nav.add(td, k));
        out.push(shown ?? null);
        k += 1;
      });
      csv.push([m.id, set, view, model, e.id, e.control ? 'yes' : 'no', ...cols.map((c) => { const x = cell.get(`${u}|${c}`); return (view === 'values' ? x?.v : x?.d) ?? null; })]);
    }
    body.append(tr);
  };
  real.forEach(emitRow);
  if (controls.length) {
    body.append(el('tr', { class: 'bm-refsep', 'aria-hidden': 'true' }, el('td', { colspan: String(nCols) }, el('span', {}, 'Controls'))));
    controls.forEach(emitRow);
  }

  // reference rows (values view): the training average and the cross-line mean, the same in every group
  if (opt.showRefs && view === 'values') {
    body.append(el('tr', { class: 'bm-refsep', 'aria-hidden': 'true' }, el('td', { colspan: String(nCols) }, el('span', {}, 'References (not coloured)'))));
    for (const u of s1.references) {
      nav.row();
      const unit = s1.unit(u);
      const colour = methodColour(ctx, unit.model);
      const tr = el('tr', { class: 'bm-row bm-row--ref', dataset: { unit: u } });
      const name = el('button', { type: 'button', class: 'bm-name', title: unit.label },
        el('span', { class: 'bm-dot', style: { '--dot': colour }, 'aria-hidden': 'true' }), el('span', { class: 'bm-name-full' }, unit.label));
      ui.bind(name, unitEntity(ctx, s1, u), () => ({ title: unit.label, colour, note: s1.model(unit.model)?.description }));
      tr.append(el('th', { class: 'bm-label', scope: 'row' }, el('div', { class: 'bm-label-in' }, nav.add(name, 0))));
      let k = 1;
      for (const model of models) {
        cols.forEach((c, i) => {
          const v = valueOf(u, c);
          const td = el('td', { class: ['bm-v', 's1-ref', c === 'mean' && 's1-mean', i === 0 && 's1-gstart'], dataset: { zc: `${model}-${c}`, kind: c === 'mean' ? 'mean' : 'line' } }, isNum(v) ? num(ctx, m, v) : ctx.format.dash);
          ui.bind(td, cellEntity(ctx, s1, u, c, set, m.id), () => (c === 'mean' ? meanTip(ctx, s1, u, set, m, colour) : cellTip(ctx, s1, u, c, set, m, colour)));
          tr.append(nav.add(td, k));
          k += 1;
        });
      }
      body.append(tr);
    }
  }
  table.append(body);
  wireKeyboard(ctx, table, nav.grid);
  ctx.zoom.table(table, { cells: 'td.bm-v' });
  const rowWord = kinds && kinds.length === 1 && kinds[0] === 'fusion' ? 'fusion techniques'
    : kinds && kinds.length === 1 && kinds[0] === 'ablation' ? 'view changes' : 'embeddings';
  const sortNote = ` Rows: the ${real.length} ${rowWord} sorted by the 4-line mean of ${s1.model(sortModel).label} (best first)`
    + (controls.length ? `, then the ${controls.length} controls.` : '.');
  return { table, csv, legend, foot: foot + sortNote };
}

function scaleLegend(ctx, left, right, stops) {
  const { el } = ctx.ui;
  return [
    el('span', { class: 's1-scale' }, el('span', {}, left),
      el('span', { class: 's1-scale-bar', style: { background: `linear-gradient(90deg, ${stops.join(', ')})` }, 'aria-hidden': 'true' }),
      el('span', {}, right)),
    el('span', {}, el('span', { class: 'bm-leg-seed', 'aria-hidden': 'true' }), ' one seed only (DE overlap: seed 0)'),
  ];
}

function embTip(ctx, s1, u, c, set, m, colour, view) {
  const unit = s1.unit(u);
  const emb = s1.emb(unit.embedding);
  const base = { title: unit.label, subtitle: `${m.label} · ${lineLabel(ctx, c)} · ${s1.set(set).short} test set`, colour };
  const val = c === 'mean' ? s1.mean4(u, set, m.id) : s1.value(u, c, set, m.id);
  if (!val) return { ...base, rows: [['Value', 'none']] };
  const other = (o) => (c === 'mean' ? s1.mean4(o, set, m.id)?.mean : s1.value(o, c, set, m.id)?.mean);
  const rows = [c === 'mean' ? ['Mean of 4 lines', num(ctx, m, val.mean), { strong: view === 'values' }] : ['Mean ± SD', meanSd(ctx, m, val), { strong: view === 'values' }]];
  if (c !== 'mean') {
    rows.push(['Seeds', seedsText(val)]);
    rows.push(['Test knockdowns', ctx.format.int(s1.n(set, c))]);
  }
  rows.push(['vs training average', versus(ctx, m, val.mean - other('train_mean')), { strong: view === 'train_mean' }]);
  if (unit.model !== 'emb') rows.push([`vs Ridge · ${emb?.label}`, versus(ctx, m, val.mean - other(s1.unitOf('emb', unit.embedding))), { strong: view === 'ridge' }]);
  if (c !== 'mean') {
    const ch = s1.choice(u, c);
    if (ch) rows.push(['Chosen setting', choiceText(s1, u, c)]);
    if (ch && ch.n_fallback) rows.push(['Without the embedding', `${ctx.format.int(ch.n_fallback)} knockdowns (training average)`]);
  }
  return { ...base, rows, note: emb?.control ? `A control: ${emb.description}` : null };
}
