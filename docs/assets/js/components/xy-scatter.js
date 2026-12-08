/**
 * `xy-scatter` block: one point per model, an x measure against a y measure, per line, with Spearman ρ.
 *
 *   - type: xy-scatter
 *     source_data: alignment_vs_prediction.json   data file under docs/data (shape below)
 *     x_options: [mutual_knn, qsi, tsi, linear_cka]   x measures offered (metric ids; default: file x_metrics)
 *     y_options: [pds_cosine, delta_pearson]          y measures offered (default: file y_metrics)
 *     x: mutual_knn                y: pds_cosine       optional: shown first
 *     line: all                                       optional: line shown first ('all' = mean of the lines)
 *     trend: true                                     optional: least-squares trend line shown first (toggle)
 *     fused: true                                     optional: include the fused points first (toggle)
 *     labels: true                                    optional: point labels (hidden automatically below 520 px)
 *
 * Data shape (any source with it works):
 *   {lines: [ids], x_metrics, y_metrics,
 *    points: [{set (models.yaml id), label?, kind: single|fusion, space?, x: {<line|all>: {<metric>: v}},
 *              y: {<line|all>: {<metric>: v}}, seeds?: {<line|all>: {<metric>: n}}}],
 *    rho: {<line|all>: {"<x>|<y>": {singles: {rho, n}, with_fused: {rho, n}}}}, chance?: {<line>: {<x metric>: v}},
 *    method?: {x, y, rho, ...}}
 *
 * Points are coloured by model group (fusion points are diamonds), labelled with the short model name;
 * hover for the numbers, click for the model details. Below the chart: ρ per line for the current x and y
 * (singles / with fused); click a line to show it. A dashed vertical line marks the x chance level.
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

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Least-squares line through the points: [[x0, y0], [x1, y1]] over the x range, or null. */
function trendLine(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (!sxx) return null;
  const b = sxy / sxx;
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  return [[lo, my + b * (lo - mx)], [hi, my + b * (hi - mx)]];
}

/**
 * Label positions that avoid each other: greedy, in plot fractions (approximate text boxes).
 * Returns a Plotly textposition per point.
 */
function placeLabels(xs, ys, texts, widthPx) {
  const span = (v) => { const lo = Math.min(...v); const hi = Math.max(...v); return [lo, hi - lo || 1]; };
  const [x0, dx] = span(xs);
  const [y0, dy] = span(ys);
  const charW = 6.4 / Math.max(300, widthPx);
  const h = 0.07;
  const options = [
    ['top center', (w) => [-w / 2, w / 2, 0.02, 0.02 + h]],
    ['bottom center', (w) => [-w / 2, w / 2, -0.02 - h, -0.02]],
    ['middle right', (w) => [0.012, 0.012 + w, -h / 2, h / 2]],
    ['middle left', (w) => [-0.012 - w, -0.012, -h / 2, h / 2]],
    ['top right', (w) => [0.005, 0.005 + w, 0.02, 0.02 + h]],
    ['bottom left', (w) => [-0.005 - w, -0.005, -0.02 - h, -0.02]],
  ];
  const placed = [];
  const out = new Array(xs.length);
  const order = xs.map((_, i) => i).sort((a, b) => ys[b] - ys[a]);
  for (const i of order) {
    const px = (xs[i] - x0) / dx * 0.9;
    const py = (ys[i] - y0) / dy * 0.85;
    const w = texts[i].length * charW * 1.1;
    let best = options[0][0];
    let bestBox = null;
    for (const [pos, f] of options) {
      const [a, b, c, d] = f(w);
      const box = [px + a, px + b, py + c, py + d];
      const hit = placed.some((q) => !(box[1] < q[0] || box[0] > q[1] || box[3] < q[2] || box[2] > q[3]));
      if (!hit) { best = pos; bestBox = box; break; }
    }
    if (!bestBox) { const [a, b, c, d] = options[0][1](w); bestBox = [px + a, px + b, py + c, py + d]; }
    placed.push(bestBox);
    out[i] = best;
  }
  return out;
}

registerComponent('xy-scatter', {
  async render(el, block, ctx) {
    const { ui, registry, format } = ctx;
    await loadCss();
    const source = block.source_data || 'alignment_vs_prediction.json';
    const file = await ctx.data.json(source);
    const points = (file.points || []).filter((p) => registry.model(p.set));
    if (!points.length) throw new Error(`xy-scatter: ${source} has no points with a model in models.yaml.`);
    const xOpts = (block.x_options || file.x_metrics || []).filter((m) => (file.x_metrics || []).includes(m));
    const yOpts = (block.y_options || file.y_metrics || []).filter((m) => (file.y_metrics || []).includes(m));
    if (!xOpts.length || !yOpts.length) throw new Error(`xy-scatter: no x or y measure of ${source} matches the block options.`);
    const lineIds = ['all', ...(file.lines || [])];
    const lineName = (l) => (l === 'all' ? 'Mean of the lines' : registry.lineLabel(l));
    const hasFused = points.some((p) => p.kind === 'fusion');

    const st = ctx.blockState;
    if (!xOpts.includes(st.x)) st.x = xOpts.includes(block.x) ? block.x : xOpts[0];
    if (!yOpts.includes(st.y)) st.y = yOpts.includes(block.y) ? block.y : yOpts[0];
    if (!lineIds.includes(st.line)) st.line = lineIds.includes(block.line) ? block.line : 'all';
    if (typeof st.trend !== 'boolean') st.trend = block.trend !== false;
    if (typeof st.fused !== 'boolean') st.fused = block.fused !== false;

    const mOpt = (ids) => ids.map((m) => ({ value: m, label: registry.label(m) }));
    const lineSel = ui.select({ label: 'Line', options: lineIds.map((l) => ({ value: l, label: lineName(l) })), value: st.line, onChange: (v) => { st.line = v; draw(); } });
    const toolbar = ui.el('div', { class: 'bk-toolbar' },
      ui.select({ label: 'x (alignment)', options: mOpt(xOpts), value: st.x, onChange: (v) => { st.x = v; draw(); } }),
      ui.select({ label: 'y (benchmark)', options: mOpt(yOpts), value: st.y, onChange: (v) => { st.y = v; draw(); } }),
      lineSel,
      hasFused ? ui.checkbox({ label: 'Fused spaces', checked: st.fused, onChange: (v) => { st.fused = v; draw(); } }) : null,
      ui.checkbox({ label: 'Trend line', checked: st.trend, onChange: (v) => { st.trend = v; draw(); } }));
    const plot = ui.el('div', { class: 'an-xy-plot' });
    const strip = ui.el('div', { class: 'an-rho-strip', role: 'group', 'aria-label': 'Spearman ρ per line' });
    const legendHolder = ui.el('div');
    const note = ui.el('p', { class: 'bk-note' });
    el.append(toolbar, legendHolder, plot, strip, note);

    let shown = [];
    let lastEvent = null;
    plot.addEventListener('mousemove', (e) => { lastEvent = e; ctx.tooltip.move(e); });
    plot.addEventListener('mouseleave', () => ctx.tooltip.hide());

    function tip(p) {
      const l = st.line;
      const model = registry.model(p.set);
      const ns = p.seeds?.[l]?.[st.y];
      return {
        title: model.label,
        subtitle: `${p.kind === 'fusion' ? `Fused space${p.label ? ` (${p.label})` : ''}` : model.groupLabel} · ${lineName(l)}`,
        colour: ctx.colours.model(p.set),
        rows: [
          [registry.label(st.x), format.metric(st.x, p.x?.[l]?.[st.x]), { strong: true }],
          [registry.label(st.y), format.metric(st.y, p.y?.[l]?.[st.y]), { strong: true }],
          isNum(ns) ? ['Seeds (y)', String(ns)] : null,
        ],
        note: p.kind === 'fusion' && file.method?.fused ? file.method.fused : null,
        hint: 'Click for the model',
      };
    }

    function draw() {
      const l = st.line;
      lineSel.value = l;
      const pinned = new Set(ctx.state.get('pinned') || []);
      shown = points.filter((p) => (st.fused || p.kind !== 'fusion') && isNum(p.x?.[l]?.[st.x]) && isNum(p.y?.[l]?.[st.y]));
      const narrow = el.clientWidth && el.clientWidth < 520;
      const labels = block.labels !== false && !narrow;
      const traces = [];
      const positions = labels ? placeLabels(shown.map((p) => p.x[l][st.x]), shown.map((p) => p.y[l][st.y]), shown.map((p) => registry.short(p.set)), el.clientWidth || 800) : [];
      const trace = (kind) => {
        const idx = shown.map((p, i) => (p.kind === kind ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) return;
        traces.push({
          type: 'scatter',
          mode: labels ? 'markers+text' : 'markers',
          x: idx.map((i) => shown[i].x[l][st.x]),
          y: idx.map((i) => shown[i].y[l][st.y]),
          text: idx.map((i) => registry.short(shown[i].set)),
          textposition: labels ? idx.map((i) => positions[i]) : 'top center',
          textfont: { size: 10.5, color: ctx.colours.token('--text-2') },
          customdata: idx,
          hoverinfo: 'none',
          cliponaxis: false,
          marker: {
            size: idx.map((i) => (pinned.has(shown[i].set) ? 15 : 11)),
            symbol: kind === 'fusion' ? 'diamond' : 'circle',
            color: idx.map((i) => ctx.colours.model(shown[i].set)),
            line: { width: idx.map((i) => (pinned.has(shown[i].set) ? 2.5 : 1)), color: idx.map((i) => (pinned.has(shown[i].set) ? ctx.colours.token('--text') : ctx.colours.token('--surface'))) },
          },
          showlegend: false,
        });
      };
      trace('single');
      trace('fusion');
      const shapes = [];
      if (st.trend) {
        const t = trendLine(shown.map((p) => p.x[l][st.x]), shown.map((p) => p.y[l][st.y]));
        if (t) shapes.push({ type: 'line', x0: t[0][0], y0: t[0][1], x1: t[1][0], y1: t[1][1], line: { color: ctx.colours.token('--muted'), width: 1.5, dash: 'dot' }, layer: 'below' });
      }
      const chances = l === 'all' ? (file.lines || []).map((x) => file.chance?.[x]?.[st.x]).filter(isNum) : [file.chance?.[l]?.[st.x]].filter(isNum);
      const chance = chances.length ? chances.reduce((a, b) => a + b, 0) / chances.length : null;
      if (isNum(chance)) {
        shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: chance, x1: chance, y0: 0, y1: 1, line: { color: ctx.colours.token('--border-strong'), width: 1, dash: 'dash' }, layer: 'below' });
      }
      const annotations = isNum(chance) ? [{ x: chance, y: 1, xref: 'x', yref: 'paper', text: 'chance', showarrow: false, xanchor: 'left', yanchor: 'top', font: { size: 10, color: ctx.colours.token('--muted') } }] : [];
      ctx.plotly.plot(plot, traces, {
        margin: { l: 56, r: 18, t: 22, b: 46 },
        xaxis: { title: { text: `${registry.label(st.x)} (alignment)` }, zeroline: false },
        yaxis: { title: { text: registry.label(st.y) }, zeroline: false },
        shapes,
        annotations,
      }, { displayModeBar: false }).then(() => {
        if (plot.__anBound) return;
        plot.__anBound = true;
        plot.on('plotly_hover', (ev) => {
          const pt = ev?.points?.[0];
          if (!pt) return;
          ctx.tooltip.show(ev.event || lastEvent || plot, tip(shown[pt.customdata]));
        });
        plot.on('plotly_unhover', () => ctx.tooltip.hide());
        plot.on('plotly_click', (ev) => {
          const pt = ev?.points?.[0];
          if (!pt) return;
          ctx.tooltip.hide();
          ctx.details.open({ type: 'model', id: shown[pt.customdata].set });
        });
      });

      // legend: the groups on the chart
      const groups = [...new Set(shown.map((p) => registry.model(p.set)?.group).filter(Boolean))];
      legendHolder.replaceChildren(ui.legend(groups.map((g) => ({
        label: registry.group(g)?.label || g,
        colour: ctx.colours.group(g),
        kind: registry.group(g)?.kind === 'fusion' ? 'square' : 'dot',
        tooltip: { title: registry.group(g)?.label || g, subtitle: 'Model group', note: `${shown.filter((p) => registry.model(p.set)?.group === g).map((p) => registry.short(p.set)).join(', ')}` },
      }))));

      // ρ per line for the current pair
      const key = `${st.x}|${st.y}`;
      strip.replaceChildren(...lineIds.map((lid) => {
        const r = file.rho?.[lid]?.[key] || {};
        const main = st.fused && hasFused ? r.with_fused : r.singles;
        const other = st.fused && hasFused ? r.singles : r.with_fused;
        const chip = ui.el('button', { type: 'button', class: 'an-rho-chip', 'aria-pressed': String(lid === l) },
          ui.el('span', {}, lid === 'all' ? 'Mean' : registry.lineLabel(lid)),
          ui.el('strong', {}, `ρ ${format.num(main?.rho, 2)}`),
          hasFused ? ui.el('span', { class: 'an-sub' }, `${st.fused ? 'singles' : 'with fused'} ${format.num(other?.rho, 2)}`) : null);
        chip.addEventListener('click', () => { st.line = lid; draw(); });
        ui.bind(chip, null, () => ({
          title: `Spearman ρ · ${lineName(lid)}`,
          subtitle: `${registry.label(st.x)} vs ${registry.label(st.y)}`,
          rows: [
            ['Single embeddings', r.singles ? `${format.num(r.singles.rho, 2)} (n = ${r.singles.n})` : '—'],
            hasFused ? ['With fused spaces', r.with_fused ? `${format.num(r.with_fused.rho, 2)} (n = ${r.with_fused.n})` : '—'] : null,
          ],
          note: file.method?.rho || null,
          hint: lid === l ? null : 'Click to show this line',
        }));
        return chip;
      }));
      note.textContent = `${shown.length} points (${shown.filter((p) => p.kind !== 'fusion').length} single embeddings${hasFused ? `, ${shown.filter((p) => p.kind === 'fusion').length} fused spaces as diamonds` : ''}). `
        + `${file.method?.y || ''} ${file.method?.caveat || ''}`.trim();
    }
    draw();
  },
});
