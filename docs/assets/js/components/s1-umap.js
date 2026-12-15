/**
 * `s1-umap` block: UMAPs of the knockdown changes of S1 (unseen cell line) and S2 (unseen knockdown).
 *
 *   - type: s1-umap
 *     mode: lines        S1: the knockdowns measured in all four lines, each in each line: one point per
 *                        knockdown and line, coloured by line. Search (or click) a gene to mark its four points.
 *   - type: s1-umap
 *     mode: predicted    S1: one held-out line: the measured changes of its test knockdowns make the map, and
 *                        the predictions of each method are placed on the same map (they do not move it).
 *                        Search (or click) a gene to connect its measured point with its predictions.
 *     line: k562         start line (a picker offers the four)
 *     methods: [copy, emb, knn, train_mean, ctx]   methods shown at the start (the others can be switched on)
 *   - type: s1-umap
 *     mode: s2-scored    S2: every knockdown of one line by its measured change, coloured by the score one
 *                        method got on it. Pickers for the line, the method and the metric.
 *     method: fusion_attention_knn   start method (the run id of the map file)
 *     metric: pds_cosine             start metric
 *   - type: s1-umap
 *     mode: s2-folds     S2: the same map, coloured by the outer fold that held each knockdown out, with a
 *                        picker for the split seed.
 *
 * Data: docs/data/s1/umap_lines.json, s1/umap_<line>.json and s2/umap_<line>.json (build/sources/s1_umap.py
 * and s2_umap.py: PCA-50 + UMAP by umap-learn; S1 predictions placed with UMAP.transform, S2 scores copied
 * from docs/data/knockdowns/<line>.json). Hover a point for its numbers; click it for its full record.
 */
import { registerComponent } from '../core/registry.js';
import { kv, section } from '../core/details.js';
import { loadS1, loadCss, isNum, methodColour, measuredColour, lazyEntity, lambdaText } from './s1-common.js';

const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
const DEFAULT_METHODS = ['copy', 'emb', 'knn', 'train_mean', 'ctx'];

registerComponent('s1-umap', {
  rerenderOn: ['theme'],

  async render(el, block, ctx) {
    ctx.ui.loading(el, 'Loading the map…');
    await loadCss();
    if (block.mode === 's2-scored' || block.mode === 's2-folds') await renderS2(el, block, ctx);
    else if (block.mode === 'predicted') await renderPredicted(el, block, ctx);
    else await renderLines(el, block, ctx);
  },
});

// ---- shared ---------------------------------------------------------------------------------------------

const AXIS = { showgrid: false, zeroline: false, showticklabels: false, ticks: '', showline: false, title: { text: '' } };
const CONFIG = { scrollZoom: false, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d', 'toggleSpikelines', 'hoverClosestCartesian', 'hoverCompareCartesian', 'toImage'] };

function layout(ctx, narrow, revision) {
  return {
    margin: { l: 6, r: 6, t: 6, b: 6 },
    xaxis: AXIS,
    yaxis: AXIS,
    showlegend: false,
    dragmode: narrow ? 'pan' : 'zoom',
    uirevision: revision,
    plot_bgcolor: ctx.colours.token('--surface'),
    hoverlabel: ctx.plotly.hoverlabel(),
  };
}

function chip(ctx, label, colour, pressed, onClick, { diamond = false, title = null } = {}) {
  const { el } = ctx.ui;
  const btn = el('button', { type: 'button', class: 's1u-chip', 'aria-pressed': String(pressed), title },
    el('span', { class: ['s1u-dot', diamond && 's1u-dot--diamond'], style: { '--dot': colour }, 'aria-hidden': 'true' }), label);
  btn.addEventListener('click', () => {
    const on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    onClick(on);
  });
  return btn;
}

function suggester(list) {
  return (q) => {
    const s = q.trim().toUpperCase();
    if (!s) return [];
    const starts = list.filter((g) => g.toUpperCase().startsWith(s));
    const inner = list.filter((g) => !g.toUpperCase().startsWith(s) && g.toUpperCase().includes(s));
    return [...starts, ...inner].slice(0, 12);
  };
}

/** Plotly hover / click wiring with the site's tooltip (as scatter-explorer.js). */
function wire(ctx, plot, { tip, click }) {
  let last = null;
  plot.addEventListener('mousemove', (e) => { last = e; ctx.tooltip.move(e); });
  plot.addEventListener('mouseleave', (e) => {
    if (e.buttons || e.relatedTarget?.classList?.contains('dragcover')) return;
    ctx.tooltip.hide();
  });
  plot.on('plotly_hover', (ev) => {
    const pt = ev?.points?.[0];
    if (!pt) return;
    const c = tip(pt);
    if (c) ctx.tooltip.show(ev.event || last || plot, c);
  });
  plot.on('plotly_unhover', () => ctx.tooltip.hide());
  plot.on('plotly_click', (ev) => {
    const pt = ev?.points?.[0];
    if (pt) { ctx.tooltip.hide(); click(pt); }
  });
}

const pct = (ctx, x) => ctx.format.pct(x, 0);

// ---- the same knockdown in four lines --------------------------------------------------------------------

async function renderLines(el, block, ctx) {
  const { ui } = ctx;
  const d = await ctx.data.json('s1/umap_lines.json');
  const bs = ctx.blockState;
  const n = d.genes.length;
  const lines = d.lines;
  const index = new Map(d.genes.map((g, i) => [g, i]));
  if (!bs.hidden) bs.hidden = [];
  if (bs.gene && !index.has(bs.gene)) bs.gene = null;
  const colour = (li) => ctx.colours.categorical(li);
  const sum = d.summary;

  const root = ui.el('div', { class: 's1u' });
  const plot = ui.el('div', { class: 's1u-plot', role: 'img', 'aria-label': `UMAP of ${n} knockdowns measured in all four lines, one point per knockdown and line` });
  const selected = ui.el('div', { class: 's1u-selected', 'aria-live': 'polite' });
  const search = ui.searchBox({
    placeholder: `Find a gene (${n} knockdowns)…`,
    suggest: suggester(d.genes),
    onSubmit: (v) => { const g = d.genes.find((x) => x.toUpperCase() === String(v || '').trim().toUpperCase()); if (g) select(g, false); },
  });
  const clear = ui.button({ label: 'Clear', small: true, title: 'Remove the marked gene', onClick: () => select(null, false) });
  const chips = ui.el('div', { class: 's1u-chips', role: 'group', 'aria-label': 'Lines shown' },
    lines.map((l, li) => chip(ctx, ctx.registry.lineLabel(l), colour(li), !bs.hidden.includes(l), (on) => {
      bs.hidden = on ? bs.hidden.filter((x) => x !== l) : [...bs.hidden, l];
      draw();
    }, { title: `Show or hide the points of ${ctx.registry.lineLabel(l)}` })));
  root.append(ui.el('div', { class: 's1u-controls' }, search, clear, chips), plot, selected,
    ui.el('p', { class: 's1u-caption' },
      `${ctx.format.int(sum.n_points)} points (${ctx.format.int(n)} knockdowns × ${lines.length} lines, over ${ctx.format.int(d.n_genes_used)} genes). `
      + `On average ${pct(ctx, sum.mean_same_line_share)} of a point's ${sum.n_neighbours} nearest neighbours come from the same line; `
      + `only ${pct(ctx, sum.share_with_same_kd_neighbour)} of the points have the same knockdown in another line among them. `
      + `The median agreement of a knockdown between the lines is ${ctx.format.num(sum.median_agreement, 2)} (cosine; two different knockdowns in the same line: ${ctx.format.num(sum.median_within_line_pair, 2)}).`),
    ui.el('p', { class: 's1u-caption' }, `${d.method.data} ${d.method.map}`));
  el.replaceChildren(root);

  const pointOf = (li, gi) => li * n + gi;
  const tip = (pt) => {
    const li = pt.data?.meta?.line;
    if (!isNum(li)) return null;
    const gi = pt.customdata;
    const p = pointOf(li, gi);
    return {
      title: d.genes[gi],
      subtitle: `Knockdown measured in ${ctx.registry.lineLabel(lines[li])}`,
      colour: colour(li),
      rows: [
        [`Same knockdown among its ${sum.n_neighbours} neighbours`, `${d.same_kd[p]} (other lines)`],
        [`Same line among its ${sum.n_neighbours} neighbours`, String(d.same_line[p])],
        ['Size of the change (RMS)', ctx.format.num(d.size[p], 3)],
        ['Agreement between the lines', ctx.format.num(d.agreement[gi], 2)],
      ],
      hint: 'Click to mark its four points',
    };
  };

  function geneEntity(g) {
    const gi = index.get(g);
    return lazyEntity({ kicker: 'Knockdown in four lines', title: g, subtitle: 'Measured in all four lines', key: `s1|umap4|${g}` }, () => {
      const { el: e } = ctx.ui;
      const t = e('table', { class: 's1t s1t--compact' },
        e('thead', {}, e('tr', {}, e('th', {}, 'Line'), e('th', { class: 'num' }, 'Size (RMS)'), e('th', { class: 'num' }, 'Same knockdown'), e('th', { class: 'num' }, 'Same line'))),
        e('tbody', {}, lines.map((l, li) => {
          const p = pointOf(li, gi);
          return e('tr', {}, e('td', {}, ctx.registry.lineLabel(l)), e('td', { class: 'num' }, ctx.format.num(d.size[p], 3)),
            e('td', { class: 'num' }, String(d.same_kd[p])), e('td', { class: 'num' }, String(d.same_line[p])));
        })));
      return e('div', { class: 's1-details' },
        kv([['Agreement between the lines', `${ctx.format.num(d.agreement[gi], 3)} (mean cosine of the six line pairs)`]]),
        section(`Its four points (neighbours out of ${sum.n_neighbours})`, e('div', { class: 's1t-scroll' }, t)),
        section('How to read it', e('p', {}, `${d.method.neighbours} ${d.method.agreement}`)));
    });
  }

  function renderSelected() {
    if (!bs.gene) {
      selected.replaceChildren(ui.el('span', { class: 's1t-muted' }, 'Search or click a gene to mark its four points.'));
      return;
    }
    const gi = index.get(bs.gene);
    selected.replaceChildren(ui.el('span', {}, ui.el('b', {}, bs.gene), ` · agreement between the lines ${ctx.format.num(d.agreement[gi], 2)}`),
      ui.link(geneEntity(bs.gene), 'Details'));
  }

  function select(g, open) {
    bs.gene = g;
    search.value = g || '';
    draw();
    if (open && g) ctx.details.open(geneEntity(g));
  }

  function draw() {
    const traces = [];
    lines.forEach((l, li) => {
      if (bs.hidden.includes(l)) return;
      traces.push({
        type: 'scattergl',
        mode: 'markers',
        name: ctx.registry.lineLabel(l),
        meta: { line: li },
        x: d.x.slice(li * n, (li + 1) * n),
        y: d.y.slice(li * n, (li + 1) * n),
        customdata: d.genes.map((_, i) => i),
        hoverinfo: 'none',
        marker: { color: colour(li), size: root.clientWidth < 560 ? 5 : 6, opacity: 0.78, line: { width: 0 } },
      });
    });
    if (bs.gene) {
      const gi = index.get(bs.gene);
      const xs = lines.map((_, li) => d.x[pointOf(li, gi)]);
      const ys = lines.map((_, li) => d.y[pointOf(li, gi)]);
      traces.push({
        type: 'scatter', mode: 'lines', x: [...xs, xs[0]], y: [...ys, ys[0]], hoverinfo: 'skip',
        line: { color: ctx.colours.token('--text-2'), width: 1.4, dash: 'dot' },
      });
      traces.push({
        type: 'scatter', mode: 'markers+text', x: xs, y: ys, hoverinfo: 'skip',
        text: lines.map((l) => ctx.registry.lineLabel(l)), textposition: 'top center',
        textfont: { size: 12, color: ctx.colours.token('--text') },
        marker: { size: 13, color: lines.map((_, li) => colour(li)), line: { width: 2, color: ctx.colours.token('--text') } },
      });
    }
    const ready = ctx.plotly.plot(plot, traces, layout(ctx, root.clientWidth < 560, 'lines'), CONFIG);
    renderSelected();
    return ready;
  }

  await draw();
  wire(ctx, plot, {
    tip,
    click: (pt) => {
      const li = pt.data?.meta?.line;
      if (isNum(li)) select(d.genes[pt.customdata], true);
    },
  });
}

// ---- measured vs predicted in one held-out line ------------------------------------------------------------

async function renderPredicted(el, block, ctx) {
  const { ui } = ctx;
  const s1 = await loadS1(ctx);
  const bs = ctx.blockState;
  const lines = s1.lines;
  if (!bs.line || !lines.includes(bs.line)) bs.line = lines.includes(block.line) ? block.line : lines[0];
  if (!bs.on) bs.on = asArray(block.methods).length ? asArray(block.methods) : DEFAULT_METHODS;
  if (bs.measured === undefined) bs.measured = true;

  const root = ui.el('div', { class: 's1u' });
  const plot = ui.el('div', { class: 's1u-plot', role: 'img' });
  const selected = ui.el('div', { class: 's1u-selected', 'aria-live': 'polite' });
  const chips = ui.el('div', { class: 's1u-chips', role: 'group', 'aria-label': 'Shown on the map' });
  const caption = ui.el('p', { class: 's1u-caption' });
  const caption2 = ui.el('p', { class: 's1u-caption' });
  let d = null;
  let index = new Map();
  let traceInfo = [];

  const search = ui.searchBox({
    placeholder: 'Find a gene…',
    suggest: (q) => (d ? suggester(d.perts)(q) : []),
    onSubmit: (v) => { const g = d?.perts.find((x) => x.toUpperCase() === String(v || '').trim().toUpperCase()); if (g) select(g, false); },
  });
  const clear = ui.button({ label: 'Clear', small: true, title: 'Remove the marked gene', onClick: () => select(null, false) });
  const linePick = ui.el('span', { class: 'bm-view' }, ui.el('span', { class: 'bm-view-label' }, 'Held-out line'),
    ui.segmented({
      title: 'Held-out line',
      options: lines.map((l) => ({ value: l, label: ctx.registry.lineLabel(l) })),
      value: bs.line,
      onChange: (v) => { bs.line = v; load(); },
    }));
  root.append(ui.el('div', { class: 's1u-controls' }, linePick, search, clear), chips, plot, selected, caption, caption2);
  el.replaceChildren(root);

  const choiceLine = (m) => {
    const c = m.choice || {};
    if (isNum(c.k)) return `k = ${c.k}, ${s1.raw.grids.post.find((p) => p.id === c.post_id)?.label ?? c.post_id}`;
    if (isNum(c.alpha)) return `λ = ${lambdaText(c.alpha)}`;
    return null;
  };

  function knockdownEntity(g) {
    const i = index.get(g);
    const line = bs.line;
    return lazyEntity({ kicker: 'Knockdown', title: g, subtitle: `Held-out line ${ctx.registry.lineLabel(line)}`, key: `s1|umapP|${line}|${g}` }, () => {
      const { el: e } = ctx.ui;
      const rows = d.methods.map((m) => {
        const drawn = m.single || m.idx.includes(i);
        return [m.label, m.single ? 'one point for every knockdown' : drawn ? 'drawn' : 'not drawn: no embedding for this gene (the run predicts the training average)'];
      });
      return e('div', { class: 's1-details' },
        kv([
          ['Measured in training lines', `${d.n_lines[i]} of ${lines.length - 1}`],
          ['Measured in all four lines', d.all4[i] ? 'yes' : 'no'],
        ]),
        section('Predictions on the map', kv(rows)),
        section('How to read it', e('p', {}, `${d.method.placement} ${d.method.neighbours_kept}`)));
    });
  }

  function methodEntity(m) {
    return lazyEntity({ kicker: 'S1 method on the map', title: m.label, subtitle: `Held-out line ${ctx.registry.lineLabel(bs.line)}`, key: `s1|umapM|${bs.line}|${m.id}` }, () => {
      const { el: e } = ctx.ui;
      const model = s1.model(m.id);
      const rows = [
        ['Points', m.single ? '1 (the same prediction for every knockdown)' : `${ctx.format.int(m.n_points)} of ${ctx.format.int(d.perts.length)} knockdowns`],
        m.n_fallback ? ['Not drawn', `${ctx.format.int(m.n_fallback)} knockdowns without the embedding (the run predicts the training average)`] : null,
        choiceLine(m) ? ['Chosen setting', choiceLine(m)] : null,
        isNum(m.choice?.n_fit) ? ['Fitted on', `${ctx.format.int(m.choice.n_fit)} training knockdowns`] : null,
        isNum(m.choice?.n_fit_knockdowns) ? ['Neighbours searched among', `${ctx.format.int(m.choice.n_fit_knockdowns)} training knockdowns`] : null,
        ['Neighbours kept', `${pct(ctx, m.neighbours_kept)} (measured points: ${pct(ctx, d.placement.neighbours_kept_measured)})`],
      ].filter(Boolean);
      const box = e('div', { class: 's1-details' }, kv(rows));
      if (model?.description) box.append(section('About', e('p', {}, model.description)));
      box.append(section('How to read it', e('p', {}, `${d.method.predictions} ${d.method.neighbours_kept}`)));
      return box;
    });
  }

  function renderChips() {
    const items = [chip(ctx, 'Measured', measuredColour(ctx), bs.measured, (on) => { bs.measured = on; draw(); }, { title: 'The measured changes (they make the map)' })];
    for (const m of d.methods) {
      items.push(chip(ctx, m.label, methodColour(ctx, m.id), bs.on.includes(m.id), (on) => {
        bs.on = on ? [...bs.on, m.id] : bs.on.filter((x) => x !== m.id);
        draw();
      }, { diamond: m.single, title: m.single ? 'The same prediction for every knockdown: one point' : `${ctx.format.int(m.n_points)} predicted knockdowns` }));
    }
    chips.replaceChildren(...items);
  }

  function renderCaptions() {
    const kept = d.methods.map((m) => `${m.label} ${pct(ctx, m.neighbours_kept)}`).join(', ');
    caption.textContent = `${ctx.format.int(d.perts.length)} test knockdowns of ${ctx.registry.lineLabel(bs.line)} (measured in at least one training line), over ${ctx.format.int(d.n_genes_used)} genes. Diamonds: methods that predict the same change for every knockdown. Neighbours kept on the map: measured ${pct(ctx, d.placement.neighbours_kept_measured)}; ${kept}.`;
    caption2.textContent = `${d.method.map} ${d.method.placement} ${d.method.predictions}`;
  }

  function renderSelected() {
    if (!bs.gene) {
      selected.replaceChildren(ui.el('span', { class: 's1t-muted' }, 'Search or click a gene to connect its measured change with its predictions.'));
      return;
    }
    const i = index.get(bs.gene);
    selected.replaceChildren(ui.el('span', {}, ui.el('b', {}, bs.gene),
      ` · measured in ${d.n_lines[i]} of ${lines.length - 1} training lines${d.all4[i] ? ' (all four lines)' : ''}`), ui.link(knockdownEntity(bs.gene), 'Details'));
  }

  function select(g, open) {
    bs.gene = g;
    search.value = g || '';
    draw();
    if (open && g) ctx.details.open(knockdownEntity(g));
  }

  function draw() {
    if (!d) return Promise.resolve();
    const narrow = root.clientWidth < 560;
    const traces = [];
    traceInfo = [];
    if (bs.measured) {
      traces.push({
        type: 'scattergl', mode: 'markers', x: d.measured.x, y: d.measured.y, customdata: d.perts.map((_, i) => i), hoverinfo: 'none',
        marker: { color: ctx.colours.alpha(measuredColour(ctx), 0.5), size: narrow ? 4.5 : 5.5, line: { width: 0 } },
      });
      traceInfo.push({ kind: 'measured' });
    }
    for (const m of d.methods) {
      if (!bs.on.includes(m.id) || m.single) continue;
      traces.push({
        type: 'scattergl', mode: 'markers', x: m.x, y: m.y, customdata: m.idx, hoverinfo: 'none',
        marker: { color: methodColour(ctx, m.id), size: narrow ? 4.5 : 5.5, opacity: 0.75, line: { width: 0 } },
      });
      traceInfo.push({ kind: 'method', method: m });
    }
    for (const m of d.methods) {
      if (!bs.on.includes(m.id) || !m.single) continue;
      traces.push({
        type: 'scatter', mode: 'markers', x: m.x, y: m.y, customdata: [-1], hoverinfo: 'none',
        marker: { symbol: 'diamond', size: 17, color: methodColour(ctx, m.id), line: { width: 2, color: ctx.colours.token('--surface') } },
      });
      traceInfo.push({ kind: 'single', method: m });
    }
    if (bs.gene && index.has(bs.gene)) {
      const i = index.get(bs.gene);
      const mx = d.measured.x[i];
      const my = d.measured.y[i];
      const lx = [];
      const ly = [];
      const px = [];
      const py = [];
      const pc = [];
      for (const m of d.methods) {
        if (!bs.on.includes(m.id)) continue;
        const j = m.single ? 0 : m.idx.indexOf(i);
        if (j < 0) continue;
        lx.push(mx, m.x[j], null);
        ly.push(my, m.y[j], null);
        px.push(m.x[j]);
        py.push(m.y[j]);
        pc.push(methodColour(ctx, m.id));
      }
      traces.push({ type: 'scatter', mode: 'lines', x: lx, y: ly, hoverinfo: 'skip', line: { color: ctx.colours.token('--text-2'), width: 1.3, dash: 'dot' } });
      traceInfo.push({ kind: 'overlay' });
      traces.push({ type: 'scatter', mode: 'markers', x: px, y: py, hoverinfo: 'skip', marker: { size: 11, color: pc, line: { width: 1.5, color: ctx.colours.token('--text') } } });
      traceInfo.push({ kind: 'overlay' });
      traces.push({
        type: 'scatter', mode: 'markers+text', x: [mx], y: [my], hoverinfo: 'skip', text: [bs.gene], textposition: 'top center',
        textfont: { size: 12.5, color: ctx.colours.token('--text') },
        marker: { size: 15, color: 'rgba(0,0,0,0)', symbol: 'circle-open', line: { width: 2.6, color: ctx.colours.token('--text') } },
      });
      traceInfo.push({ kind: 'overlay' });
    }
    plot.setAttribute('aria-label', `UMAP of the ${d.perts.length} test knockdowns of ${ctx.registry.lineLabel(bs.line)}: measured and predicted changes`);
    const ready = ctx.plotly.plot(plot, traces, layout(ctx, narrow, `pred-${bs.line}`), CONFIG);
    renderSelected();
    return ready;
  }

  const tip = (pt) => {
    const info = traceInfo[pt.curveNumber];
    if (!info || info.kind === 'overlay') return null;
    if (info.kind === 'single') {
      const m = info.method;
      return {
        title: m.label,
        subtitle: `The same prediction for every knockdown of ${ctx.registry.lineLabel(bs.line)}`,
        colour: methodColour(ctx, m.id),
        rows: [choiceLine(m) ? ['Chosen setting', choiceLine(m)] : null].filter(Boolean),
        hint: 'Click for details',
      };
    }
    const i = pt.customdata;
    const g = d.perts[i];
    if (info.kind === 'measured') {
      return {
        title: g,
        subtitle: `Measured in ${ctx.registry.lineLabel(bs.line)}`,
        colour: measuredColour(ctx),
        rows: [['Measured in training lines', `${d.n_lines[i]} of ${lines.length - 1}`], ['Measured in all four lines', d.all4[i] ? 'yes' : 'no']],
        hint: 'Click to connect it with its predictions',
      };
    }
    const m = info.method;
    return {
      title: g,
      subtitle: `${m.label} · predicted for ${ctx.registry.lineLabel(bs.line)}`,
      colour: methodColour(ctx, m.id),
      rows: [choiceLine(m) ? ['Chosen setting', choiceLine(m)] : null, ['Neighbours kept (this method)', pct(ctx, m.neighbours_kept)]].filter(Boolean),
      hint: 'Click to connect it with its measured change',
    };
  };

  let mine = 0;
  async function load() {
    const token = ++mine;
    const data = await ctx.data.json(`s1/umap_${bs.line}.json`);
    if (token !== mine) return;
    d = data;
    index = new Map(d.perts.map((g, i) => [g, i]));
    if (bs.gene && !index.has(bs.gene)) bs.gene = null;
    search.value = bs.gene || '';
    renderChips();
    renderCaptions();
    await draw();
  }

  await load();
  wire(ctx, plot, {
    tip,
    click: (pt) => {
      const info = traceInfo[pt.curveNumber];
      if (!info || info.kind === 'overlay') return;
      if (info.kind === 'single') ctx.details.open(methodEntity(info.method));
      else select(d.perts[pt.customdata], true);
    },
  });
}

// ---- S2: every knockdown of one line, by its fold or by a method's score -----------------------------------

const FOLD_LETTER = ['A', 'B', 'C', 'D', 'E', 'F'];
const seedList = (seeds) => (seeds.length === 1 ? `split seed ${seeds[0]} only` : `mean over ${seeds.length} split seeds`);
const quantile = (sorted, q) => {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
};

async function renderS2(el, block, ctx) {
  const { ui } = ctx;
  const scored = block.mode === 's2-scored';
  const s1 = await loadS1(ctx, block.index || 's2/scores.json');
  const bs = ctx.blockState;
  const lines = s1.lines;
  if (!bs.line || !lines.includes(bs.line)) bs.line = lines.includes(block.line) ? block.line : lines[0];

  const root = ui.el('div', { class: 's1u' });
  const plot = ui.el('div', { class: 's1u-plot', role: 'img' });
  const selected = ui.el('div', { class: 's1u-selected', 'aria-live': 'polite' });
  const legend = ui.el('div', { class: scored ? 's1u-legend' : 's1u-chips', role: scored ? null : 'group', 'aria-label': scored ? null : 'Folds shown' });
  const caption = ui.el('p', { class: 's1u-caption' });
  const caption2 = ui.el('p', { class: 's1u-caption' });
  const picks = ui.el('span', { class: 's1u-picks' });
  let d = null;
  let index = new Map();
  let traceInfo = [];

  const search = ui.searchBox({
    placeholder: 'Find a gene…',
    suggest: (q) => (d ? suggester(d.perts)(q) : []),
    onSubmit: (v) => { const g = d?.perts.find((x) => x.toUpperCase() === String(v || '').trim().toUpperCase()); if (g) select(g, false); },
  });
  const clear = ui.button({ label: 'Clear', small: true, title: 'Remove the marked gene', onClick: () => select(null, false) });
  const linePick = ui.el('span', { class: 'bm-view' }, ui.el('span', { class: 'bm-view-label' }, 'Cell line'),
    ui.segmented({
      title: 'Cell line',
      options: lines.map((l) => ({ value: l, label: ctx.registry.lineLabel(l) })),
      value: bs.line,
      onChange: (v) => { bs.line = v; load(); },
    }));
  root.append(ui.el('div', { class: 's1u-controls' }, linePick, picks, search, clear), legend, plot, selected, caption, caption2);
  el.replaceChildren(root);

  // ---- the current colouring
  const method = () => d.methods.find((m) => m.run === bs.method) || d.methods[0];
  const metric = () => d.metrics.find((m) => m.id === bs.metric) || d.metrics[0];
  const seedIndex = () => Math.max(0, d.seeds.indexOf(bs.seed));

  function ramp() {
    const m = metric();
    const vals = method().values[m.id] || [];
    const ok = vals.filter(isNum).sort((a, b) => a - b);
    const lo = quantile(ok, 0.02);
    const hi = quantile(ok, 0.98);
    const span = hi - lo > 1e-12 ? hi - lo : 1;
    return {
      lo, hi, metric: m,
      at: (v) => {
        const t = Math.min(1, Math.max(0, (v - lo) / span));
        return ctx.colours.sequential(m.higher ? t : 1 - t);
      },
    };
  }

  function renderPicks() {
    const items = [];
    if (scored) {
      items.push(ui.select({
        label: 'Method',
        title: 'Whose score the colour shows',
        options: d.methods.map((m) => ({ value: m.run, label: m.label })),
        value: method().run,
        onChange: (v) => { bs.method = v; renderLegend(); redraw(); },
      }));
      items.push(ui.select({
        label: 'Metric',
        title: 'Metric shown',
        options: d.metrics.map((m) => ({ value: m.id, label: `${m.label} (${m.source})` })),
        value: metric().id,
        onChange: (v) => { bs.metric = v; renderLegend(); redraw(); },
      }));
    } else {
      items.push(ui.el('span', { class: 'bm-view' }, ui.el('span', { class: 'bm-view-label' }, 'Split seed'),
        ui.segmented({
          title: 'Which of the three split seeds the folds come from',
          options: d.seeds.map((s) => ({ value: String(s), label: `Seed ${s}` })),
          value: String(d.seeds[seedIndex()]),
          onChange: (v) => { bs.seed = Number(v); redraw(); },
        })));
    }
    picks.replaceChildren(...items);
  }

  function renderLegend() {
    if (scored) {
      const r = ramp();
      const stops = Array.from({ length: 9 }, (_, i) => ctx.colours.sequential(r.metric.higher ? i / 8 : 1 - i / 8));
      legend.replaceChildren(
        ui.el('span', { class: 's1u-legend-label' }, `${r.metric.label} per knockdown`),
        ui.el('span', {}, ctx.format.num(r.lo, r.metric.digits)),
        ui.el('span', { class: 's1u-legend-bar', style: { background: `linear-gradient(90deg, ${stops.join(', ')})` }, 'aria-hidden': 'true' }),
        ui.el('span', {}, ctx.format.num(r.hi, r.metric.digits)),
        ui.el('span', { class: 's1t-muted' },
          `(2nd to 98th percentile; ${r.metric.higher ? 'higher' : 'lower'} is better)`));
      return;
    }
    if (!bs.hiddenFolds) bs.hiddenFolds = [];
    const items = [];
    for (let f = 0; f < d.n_folds; f += 1) {
      items.push(chip(ctx, `Fold ${FOLD_LETTER[f]}`, ctx.colours.categorical(f), !bs.hiddenFolds.includes(f), (on) => {
        bs.hiddenFolds = on ? bs.hiddenFolds.filter((x) => x !== f) : [...bs.hiddenFolds, f];
        redraw();
      }, { title: `Show or hide the knockdowns held out in fold ${FOLD_LETTER[f]}` }));
    }
    legend.replaceChildren(...items);
  }

  function foldText(i) {
    return d.seeds.map((s, si) => `seed ${s}: fold ${FOLD_LETTER[d.folds[si][i]]}`).join(', ');
  }

  function renderCaptions() {
    const line = ctx.registry.lineLabel(bs.line);
    if (scored) {
      const m = method();
      const mt = metric();
      const have = m.metrics.find((x) => x.metric === mt.id);
      const n = have ? have.scored : 0;
      caption.textContent = `${ctx.format.int(d.perts.length)} knockdowns of ${line}, over ${ctx.format.int(d.n_genes_used)} genes. `
        + `${m.label}: ${ctx.format.int(n)} of ${ctx.format.int(d.perts.length)} knockdowns have ${mt.label}`
        + `${have && have.seeds.length ? ` (${seedList(have.seeds)})` : ''}`
        + `${m.fallback.length ? `; ${ctx.format.int(m.fallback.length)} are marked as not covered by the embedding` : ''}.`;
      caption2.textContent = `${d.method.map} ${d.method.scores}${m.fallback.length ? ` ${d.method.fallback}` : ''}`;
      return;
    }
    const share = d.summary.mean_same_fold_share;
    caption.textContent = `${ctx.format.int(d.perts.length)} knockdowns of ${line} in ${d.n_folds} outer folds, redrawn under ${d.seeds.length} split seeds. `
      + `Of a knockdown's ${d.n_neighbours} nearest neighbours on this map, ${pct(ctx, share)} are in its own fold - `
      + `${pct(ctx, d.summary.chance_same_fold_share)} is what a split that ignores the map gives.`;
    caption2.textContent = `${d.method.map} ${d.method.folds}`;
  }

  function renderSelected() {
    if (!bs.gene || !index.has(bs.gene)) {
      selected.replaceChildren(ui.el('span', { class: 's1t-muted' }, 'Search or click a knockdown to mark it.'));
      return;
    }
    const i = index.get(bs.gene);
    const bits = [ui.el('b', {}, bs.gene), ` · held out in ${foldText(i)}`];
    if (scored) {
      const v = (method().values[metric().id] || [])[i];
      bits.push(` · ${metric().label} ${isNum(v) ? ctx.format.num(v, metric().digits) : 'not scored'}`);
    }
    selected.replaceChildren(ui.el('span', {}, ...bits),
      ui.link({ type: 'gene', gene: bs.gene, line: bs.line }, 'Full record'));
  }

  function select(g, open) {
    bs.gene = g;
    search.value = g || '';
    redraw();
    if (open && g) ctx.details.open({ type: 'gene', gene: g, line: bs.line });
  }

  function draw() {
    if (!d) return Promise.resolve();
    const narrow = root.clientWidth < 560;
    const size = narrow ? 4.5 : 5.5;
    const traces = [];
    traceInfo = [];
    const push = (idx, colour, info, symbol) => {
      if (!idx.length) return;
      traces.push({
        type: 'scattergl', mode: 'markers', hoverinfo: 'none',
        x: idx.map((i) => d.x[i]), y: idx.map((i) => d.y[i]), customdata: idx,
        marker: {
          color: colour, size: symbol === 'diamond' ? size + 2.5 : size, opacity: 0.8,
          symbol: symbol || 'circle',
          line: symbol === 'diamond' ? { width: 1, color: ctx.colours.token('--text') } : { width: 0 },
        },
      });
      traceInfo.push(info);
    };
    if (scored) {
      const r = ramp();
      const m = method();
      const vals = m.values[r.metric.id] || [];
      const fb = new Set(m.fallback);
      const plain = [];
      const missing = [];
      const marked = [];
      d.perts.forEach((_, i) => {
        if (!isNum(vals[i])) missing.push(i);
        else if (fb.has(i)) marked.push(i);
        else plain.push(i);
      });
      push(plain, plain.map((i) => r.at(vals[i])), { kind: 'scored' });
      push(marked, marked.map((i) => r.at(vals[i])), { kind: 'scored' }, 'diamond');
      push(missing, ctx.colours.token('--border-strong'), { kind: 'scored' });
    } else {
      const f = d.folds[seedIndex()];
      for (let k = 0; k < d.n_folds; k += 1) {
        if ((bs.hiddenFolds || []).includes(k)) continue;
        const idx = [];
        f.forEach((v, i) => { if (v === k) idx.push(i); });
        push(idx, ctx.colours.categorical(k), { kind: 'fold', fold: k });
      }
    }
    if (bs.gene && index.has(bs.gene)) {
      const i = index.get(bs.gene);
      traces.push({
        type: 'scatter', mode: 'markers+text', x: [d.x[i]], y: [d.y[i]], hoverinfo: 'skip',
        text: [bs.gene], textposition: 'top center',
        textfont: { size: 12.5, color: ctx.colours.token('--text') },
        marker: { size: 15, color: 'rgba(0,0,0,0)', symbol: 'circle-open', line: { width: 2.6, color: ctx.colours.token('--text') } },
      });
      traceInfo.push({ kind: 'overlay' });
    }
    plot.setAttribute('aria-label', scored
      ? `UMAP of the ${d.perts.length} knockdowns of ${ctx.registry.lineLabel(bs.line)}, coloured by the ${metric().label} of ${method().label}`
      : `UMAP of the ${d.perts.length} knockdowns of ${ctx.registry.lineLabel(bs.line)}, coloured by the outer fold that held each out`);
    const ready = ctx.plotly.plot(plot, traces, layout(ctx, narrow, `s2-${bs.line}`), CONFIG);
    renderSelected();
    return ready;
  }

  function redraw() {
    renderCaptions();
    return draw();
  }

  const tip = (pt) => {
    const info = traceInfo[pt.curveNumber];
    if (!info || info.kind === 'overlay') return null;
    const i = pt.customdata;
    const g = d.perts[i];
    const rows = [];
    let colour = ctx.colours.categorical(info.fold || 0);
    if (scored) {
      const m = method();
      const mt = metric();
      const v = (m.values[mt.id] || [])[i];
      colour = isNum(v) ? ramp().at(v) : ctx.colours.token('--border-strong');
      rows.push([mt.label, isNum(v) ? ctx.format.num(v, mt.digits) : 'not scored in any seed']);
      if (m.fallback.includes(i)) rows.push(['Covered by the embedding', 'no - the run predicts the training average']);
    }
    rows.push(['Held out in', foldText(i)], ['Cells in the screen', ctx.format.int(d.cells[i])],
      ['Size of the change (RMS)', ctx.format.num(d.size[i], 3)]);
    return {
      title: g,
      subtitle: scored ? `${method().label} · ${ctx.registry.lineLabel(bs.line)}` : `Knockdown of ${ctx.registry.lineLabel(bs.line)}`,
      colour,
      rows,
      hint: 'Click for its full record',
    };
  };

  let mine = 0;
  async function load() {
    const token = ++mine;
    const data = await ctx.data.json((block.data || 's2/umap_{line}.json').replace('{line}', bs.line));
    if (token !== mine) return;
    d = data;
    index = new Map(d.perts.map((g, i) => [g, i]));
    if (bs.gene && !index.has(bs.gene)) bs.gene = null;
    if (!d.methods.some((m) => m.run === bs.method)) bs.method = d.methods.some((m) => m.run === block.method) ? block.method : d.methods[0].run;
    if (!d.metrics.some((m) => m.id === bs.metric)) bs.metric = d.metrics.some((m) => m.id === block.metric) ? block.metric : d.metrics[0].id;
    if (!d.seeds.includes(bs.seed)) bs.seed = d.seeds[0];
    search.value = bs.gene || '';
    renderPicks();
    renderLegend();
    await redraw();
  }

  await load();
  wire(ctx, plot, {
    tip,
    click: (pt) => {
      const info = traceInfo[pt.curveNumber];
      if (info && info.kind !== 'overlay') select(d.perts[pt.customdata], true);
    },
  });
}
