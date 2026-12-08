/**
 * `distribution` block: how the scores of single knockdowns spread, one row per model, for one metric
 * and one cell line (docs/data/knockdowns/<line>.json; a knockdown's value is its mean over the seeds
 * where it has the metric).
 *
 *   - type: distribution
 *     sets: {include: [train_mean, best_single, ...]}   rows (registry selection)
 *     metric: pds_cosine        metric_picker: true      (the knockdown file's metrics)
 *     line: k562                line_picker: true
 *     plot: box | violin        optional, default box (the visitor can switch)
 *     points: false             optional: start with every knockdown drawn as a point
 *     include_fallback: false   optional: start with the Train Mean fallback knockdowns included
 *
 * URL parameters override the start values: ?metric=<id>&line=<id>&highlight=<set id> (the highlighted
 * model is emphasised like a pinned one, and added as a row if the block does not list it).
 *
 * Knockdowns whose gene has no embedding were predicted by the Train Mean fallback; they are left out
 * by default (toggle), with a note of how many. Box: quartiles, whiskers to the last value within
 * 1.5 × IQR, points beyond them drawn singly; the white circle is the mean. Dashed line: the median of
 * Train Mean. Hover a box for its numbers (click: cell details), a label for the model (click: model
 * details), a point for the knockdown (click: gene details).
 */
import { registerComponent } from '../core/registry.js';
import {
  ensureChartCss, isNum, avg, setSpec, modelLabel, linearScale, markPinned, pickerSelect, axisTitleOf,
} from './bar-chart.js';

const ROW = 40;        // px per model row
const TOP = 24;        // px above the first row (reference label)
const AXIS = 40;       // px below the last row (ticks + title)
const PAD_L = 6;       // px inside the plot on the left and right
const PAD_R = 10;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** SVG element with attributes. */
function svg(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) node.setAttribute(k, String(v));
  for (const c of children) if (c) node.append(c);
  return node;
}

/** Quantile of sorted values (linear interpolation, as numpy's default). */
function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Box-plot numbers of [{i, v}] items. */
function boxStats(items) {
  const vs = items.map((d) => d.v).sort((a, b) => a - b);
  const n = vs.length;
  if (!n) return null;
  const q1 = quantile(vs, 0.25);
  const med = quantile(vs, 0.5);
  const q3 = quantile(vs, 0.75);
  const iqr = q3 - q1;
  const loFence = q1 - 1.5 * iqr;
  const hiFence = q3 + 1.5 * iqr;
  const inside = vs.filter((v) => v >= loFence && v <= hiFence);
  return {
    n,
    q1,
    med,
    q3,
    mean: avg(vs),
    min: vs[0],
    max: vs[n - 1],
    wLo: inside.length ? inside[0] : q1,
    wHi: inside.length ? inside[inside.length - 1] : q3,
    loFence,
    hiFence,
    sorted: vs,
  };
}

/** Gaussian kernel density on `m` points between min and max (Silverman's bandwidth). */
function density(stats, m = 64) {
  const vs = stats.sorted;
  const n = vs.length;
  if (n < 3 || stats.max === stats.min) return null;
  const sd = Math.sqrt(vs.reduce((a, v) => a + (v - stats.mean) ** 2, 0) / (n - 1));
  const spread = Math.min(sd, (stats.q3 - stats.q1) / 1.34) || sd;
  const bw = 0.9 * spread * n ** -0.2 || (stats.max - stats.min) / 20;
  const out = [];
  for (let k = 0; k < m; k += 1) {
    const x = stats.min + ((stats.max - stats.min) * k) / (m - 1);
    let s = 0;
    for (const v of vs) {
      const z = (x - v) / bw;
      if (z > -4 && z < 4) s += Math.exp(-0.5 * z * z);
    }
    out.push([x, s]);
  }
  return out;
}

/** Stable pseudo-random jitter in [-1, 1] for a knockdown index. */
function jitter(i, salt) {
  const h = Math.imul((i + 1) ^ (salt * 7919), 2654435761) >>> 0;
  return (h / 4294967296) * 2 - 1;
}

registerComponent('distribution', {
  rerenderOn: ['theme'],
  update(el, block, ctx, change) {
    const h = ctx.router?.params?.()?.highlight;
    markPinned(el, h ? [...(change.value || []), String(h)] : change.value);
  },

  async render(root, block, ctx) {
    await ensureChartCss();
    const { el } = ctx.ui;
    const R = ctx.registry;
    if (!block.sets) throw new Error('distribution: the block needs `sets` (which models to show).');
    const models = R.models(setSpec(block.sets));
    if (!models.length) throw new Error('distribution: `sets` selects no model of models.yaml.');
    const st = ctx.blockState;
    const lines = R.lines();
    if (!lines.length) throw new Error('distribution: no cell lines are configured.');

    // URL parameters (links from the details panel): ?metric=..&line=..&highlight=<set id>
    const params = (ctx.router && typeof ctx.router.params === 'function' ? ctx.router.params() : null) || {};
    const highlight = params.highlight ? String(params.highlight) : null;
    // a highlighted model that is not among the block's rows is added at the end
    if (highlight && R.model(highlight) && !models.some((m) => m.id === highlight)) models.push(R.model(highlight));
    let line = params.line || st.line || block.line || lines[0].id;
    if (!lines.some((l) => l.id === line)) line = lines[0].id;
    let metricId = params.metric || st.metric || block.metric;
    let plot = st.plot || (block.plot === 'violin' ? 'violin' : 'box');
    let showPoints = st.points ?? Boolean(block.points);
    let withFallback = st.fallback ?? Boolean(block.include_fallback);

    const wrap = el('div', { class: 'chx dist' });
    const toolbar = el('div', { class: 'ui-toolbar' });
    const body = el('div');
    wrap.append(toolbar, body);
    root.append(wrap);

    let kd = null;
    let ro = null;
    ctx.onCleanup(() => ro && ro.disconnect());

    async function load() {
      ctx.ui.loading(body, `Loading the ${R.lineLabel(line)} knockdowns…`);
      kd = await ctx.data.knockdowns(line);
      const metrics = (kd.metrics || []).filter((id) => R.metric(id));
      if (!metrics.includes(metricId)) metricId = metrics.includes(block.metric) ? block.metric : metrics[0];
      buildToolbar(metrics);
      draw();
    }

    function buildToolbar(metrics) {
      const tools = [];
      if (block.metric_picker && metrics.length > 1) {
        tools.push(pickerSelect(ctx, {
          label: 'Metric',
          options: metrics.map((id) => ({ value: id, label: R.metric(id).label, group: R.metric(id).groupLabel || undefined })),
          value: metricId,
          onChange: (v) => { metricId = v; st.metric = v; draw(); },
        }));
      }
      if (block.line_picker && lines.length > 1) {
        tools.push(ctx.ui.segmented({
          label: 'Cell line',
          options: lines.map((l) => ({ value: l.id, label: l.label })),
          value: line,
          onChange: (v) => { line = v; st.line = v; load(); },
        }));
      }
      tools.push(ctx.ui.segmented({
        label: 'Shape',
        options: [{ value: 'box', label: 'Box' }, { value: 'violin', label: 'Violin' }],
        value: plot,
        onChange: (v) => { plot = v; st.plot = v; draw(); },
      }));
      const checks = el('div', { class: 'ui-field', style: { gap: '2px' } },
        ctx.ui.checkbox({ label: 'Every knockdown as a point', checked: showPoints, onChange: (v) => { showPoints = v; st.points = v; draw(); } }),
        ctx.ui.checkbox({ label: 'Include Train Mean fallback', checked: withFallback, onChange: (v) => { withFallback = v; st.fallback = v; draw(); } }));
      tools.push(checks);
      toolbar.replaceChildren(...tools);
    }

    /** Per model: included items, the numbers, and what was left out. */
    function collect() {
      return models.map((m) => {
        const values = kd.values?.[m.id]?.[metricId];
        const fallback = kd.fallback?.[m.id] || {};
        const row = { m, id: m.id, label: modelLabel(m), colour: ctx.colours.model(m.id), seeds: kd.seeds?.[m.id]?.[metricId] || [] };
        if (!values) {
          row.missing = kd.values?.[m.id] ? 'no values for this metric' : `no per-knockdown values in ${R.lineLabel(line)}`;
          return row;
        }
        const items = [];
        let excluded = 0;
        let empty = 0;
        values.forEach((v, i) => {
          if (!isNum(v)) { empty += 1; return; }
          if (!withFallback && fallback[kd.genes[i]]) { excluded += 1; return; }
          items.push({ i, v });
        });
        row.items = items;
        row.excluded = excluded;
        row.fallbackTotal = Object.keys(fallback).length;
        row.empty = empty;
        row.stats = boxStats(items);
        if (!row.stats) row.missing = 'no values';
        return row;
      });
    }

    function draw() {
      if (!kd) return;
      const metric = R.metric(metricId);
      const fmt = (v) => ctx.format.metric(metricId, v);
      const rows = collect();
      const pinned = new Set(ctx.state.get('pinned') || []);
      if (highlight) pinned.add(highlight); // a set named in the URL is emphasised like a pinned one
      const all = rows.flatMap((r) => (r.stats ? [r.stats.min, r.stats.max] : []));
      const scale = linearScale(all, { target: 5, clamp: Array.isArray(metric.range) ? metric.range : null });
      const tm = rows.find((r) => r.id === 'train_mean' && r.stats);
      const tmMedian = tm ? tm.stats.med : null;

      // HTML columns: labels and medians (the SVG in between is drawn at its measured width)
      const labels = el('div', { class: 'dist-labels' }, el('div', { class: 'chx-head' }));
      const stats = el('div', { class: 'dist-stats' }, el('div', { class: 'chx-head chx-val chx-val--muted', style: { fontFamily: 'var(--font-sans)', fontSize: '11px', alignItems: 'flex-end' } }, 'median'));
      for (const r of rows) {
        const label = el('button', { type: 'button', class: ['chx-label', pinned.has(r.id) && 'is-pinned'], dataset: { set: r.id } },
          el('span', { class: 'chx-label-text' }, r.label),
          el('span', { class: 'chx-dot', style: { '--c': r.colour } }));
        ctx.ui.bind(label, { type: 'model', id: r.id });
        labels.append(label);
        stats.append(el('div', { class: ['chx-val', !r.stats && 'chx-val--muted'] }, r.stats ? fmt(r.stats.med) : '—'));
      }
      const plotBox = el('div', { class: 'dist-plot' });
      const grid = el('div', { class: 'dist-wrap', style: { '--dist-row': `${ROW}px`, '--dist-top': `${TOP}px` } }, labels, plotBox, stats);

      const notes = [];
      const left = rows.filter((r) => r.excluded);
      if (!withFallback && left.length) {
        notes.push(el('div', { class: 'chx-note' }, el('strong', {}, 'Left out: '),
          `knockdowns whose gene has no embedding (predicted by the Train Mean fallback) - ${left.map((r) => `${r.label} ${r.excluded}`).join(', ')}. Tick "Include Train Mean fallback" to show them.`));
      } else if (withFallback && rows.some((r) => r.fallbackTotal)) {
        notes.push(el('div', { class: 'chx-note' }, el('strong', {}, 'Included: '), 'knockdowns predicted by the Train Mean fallback (no embedding for the gene) count with their fallback score.'));
      }
      const emptyRows = rows.filter((r) => r.empty);
      if (emptyRows.length) {
        notes.push(el('div', { class: 'chx-note' }, `Knockdowns without a value on this metric are not shown (${emptyRows[0].empty} of ${kd.genes.length} for ${emptyRows[0].label}${emptyRows.length > 1 ? ', similar for the others' : ''}).`));
      }
      const seedGroups = new Map();
      for (const r of rows) if (r.items) {
        const key = r.seeds.length ? r.seeds.join(', ') : '?';
        if (!seedGroups.has(key)) seedGroups.set(key, []);
        seedGroups.get(key).push(r.label);
      }
      if (seedGroups.size > 1) {
        notes.push(el('div', { class: 'chx-note' }, 'Each knockdown\'s value is its mean over the seeds that have this metric: ',
          [...seedGroups.entries()].map(([k, labs]) => `seed${k.includes(',') ? 's' : ''} ${k} for ${labs.join(', ')}`).join('; '), '.'));
      } else {
        notes.push(el('div', { class: 'chx-note' }, `Each knockdown's value is its mean over seeds ${[...seedGroups.keys()][0] || '—'}.`));
      }

      body.replaceChildren(grid, ...notes);

      // ---- the SVG, redrawn when the plot width changes --------------------------------------------
      let lastW = 0;
      const paint = () => {
        const W = Math.max(120, Math.floor(plotBox.clientWidth));
        if (W === lastW) return;
        lastW = W;
        plotBox.replaceChildren(drawSvg(W));
      };
      if (ro) ro.disconnect();
      ro = new ResizeObserver(() => requestAnimationFrame(paint));
      ro.observe(plotBox);
      paint();

      function drawSvg(W) {
        const H = TOP + rows.length * ROW + AXIS;
        const px = (v) => PAD_L + (scale.x(v) / 100) * (W - PAD_L - PAD_R);
        const root = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${metric.label} per knockdown, ${R.lineLabel(line)}` });
        const yAxis = TOP + rows.length * ROW;
        // gridlines + ticks (every other tick label on narrow plots)
        const every = W < 260 ? 2 : 1;
        scale.ticks.forEach((t, k) => {
          root.append(svg('line', { class: 'd-grid', x1: px(t), x2: px(t), y1: TOP - 4, y2: yAxis }));
          if (k % every === 0) {
            const anchor = k === 0 && px(t) < 14 ? 'start' : k === scale.ticks.length - 1 && px(t) > W - 14 ? 'end' : 'middle';
            const tx = svg('text', { class: 'd-tick', x: px(t), y: yAxis + 15, 'text-anchor': anchor });
            tx.textContent = ctx.format.num(t, scale.digits);
            root.append(tx);
          }
        });
        root.append(svg('line', { class: 'd-axis', x1: PAD_L, x2: W - PAD_R, y1: yAxis, y2: yAxis }));
        const title = svg('text', { class: 'd-reflabel', x: W / 2, y: yAxis + 33, 'text-anchor': 'middle' });
        title.textContent = axisTitleOf(metric);
        root.append(title);

        rows.forEach((r, k) => {
          const y0 = TOP + k * ROW;
          const cy = y0 + ROW / 2;
          const g = svg('g', { class: ['d-row', pinned.has(r.id) && 'is-pinned'].filter(Boolean).join(' '), 'data-set': r.id });
          g.append(svg('rect', { class: 'd-rowbg', x: 0, y: y0, width: W, height: ROW }));
          if (!r.stats) {
            const t = svg('text', { class: 'd-tick', x: PAD_L + 6, y: cy + 4 });
            t.textContent = r.missing || 'no values';
            g.append(t);
            root.append(g);
            return;
          }
          const s = r.stats;
          const c = r.colour;
          const fill = ctx.colours.alpha(c, plot === 'violin' ? 0.28 : 0.22);
          // all points (behind the box) or only the outliers (in front)
          const pts = showPoints ? r.items : r.items.filter((d) => d.v < s.loFence || d.v > s.hiFence);
          const ptsG = svg('g');
          for (const d of pts) {
            const outlier = d.v < s.loFence || d.v > s.hiFence;
            ptsG.append(svg('circle', {
              class: 'd-pt',
              cx: px(d.v).toFixed(1),
              cy: (cy + jitter(d.i, k) * (showPoints ? ROW * 0.36 : ROW * 0.22)).toFixed(1),
              r: outlier ? 2.6 : 2,
              fill: showPoints && !outlier ? ctx.colours.alpha(c, 0.45) : c,
              'fill-opacity': outlier ? 0.85 : null,
              'data-k': 'pt',
              'data-r': k,
              'data-i': d.i,
            }));
          }
          if (plot === 'violin') {
            const dens = density(s);
            if (dens) {
              const max = Math.max(...dens.map((p) => p[1])) || 1;
              const half = ROW * 0.42;
              const top = dens.map(([x, v]) => `${px(x).toFixed(1)},${(cy - (v / max) * half).toFixed(1)}`);
              const bottom = dens.slice().reverse().map(([x, v]) => `${px(x).toFixed(1)},${(cy + (v / max) * half).toFixed(1)}`);
              g.append(svg('polygon', { class: 'd-violin', points: [...top, ...bottom].join(' '), fill, stroke: c, 'data-k': 'box', 'data-r': k, tabindex: 0 }));
            }
            if (showPoints) g.append(ptsG);
            // slim box inside the violin
            g.append(svg('line', { class: 'd-whisker', x1: px(s.wLo), x2: px(s.wHi), y1: cy, y2: cy, stroke: ctx.colours.token('--text-2'), 'pointer-events': 'none' }));
            g.append(svg('rect', { x: px(s.q1), y: cy - 3, width: Math.max(1, px(s.q3) - px(s.q1)), height: 6, rx: 2, fill: ctx.colours.token('--text-2'), 'pointer-events': 'none' }));
            g.append(svg('circle', { cx: px(s.med), cy, r: 3.4, fill: ctx.colours.token('--surface'), stroke: ctx.colours.token('--text'), 'stroke-width': 1.5, 'pointer-events': 'none' }));
            if (!showPoints) g.append(ptsG);
          } else {
            if (showPoints) g.append(ptsG);
            const bh = 18;
            g.append(svg('line', { class: 'd-whisker', x1: px(s.wLo), x2: px(s.q1), y1: cy, y2: cy, stroke: c }));
            g.append(svg('line', { class: 'd-whisker', x1: px(s.q3), x2: px(s.wHi), y1: cy, y2: cy, stroke: c }));
            g.append(svg('line', { class: 'd-whisker', x1: px(s.wLo), x2: px(s.wLo), y1: cy - 5, y2: cy + 5, stroke: c }));
            g.append(svg('line', { class: 'd-whisker', x1: px(s.wHi), x2: px(s.wHi), y1: cy - 5, y2: cy + 5, stroke: c }));
            g.append(svg('rect', { class: 'd-box', x: px(s.q1), y: cy - bh / 2, width: Math.max(1.5, px(s.q3) - px(s.q1)), height: bh, rx: 3, fill, stroke: c, 'data-k': 'box', 'data-r': k, tabindex: 0 }));
            g.append(svg('line', { class: 'd-median', x1: px(s.med), x2: px(s.med), y1: cy - bh / 2, y2: cy + bh / 2, 'pointer-events': 'none' }));
            g.append(svg('circle', { class: 'd-mean', cx: px(s.mean), cy, r: 3, 'pointer-events': 'none' }));
            if (!showPoints) g.append(ptsG);
          }
          root.append(g);
        });

        // Train Mean's median as the reference line
        if (isNum(tmMedian)) {
          const xr = px(tmMedian);
          root.append(svg('line', { class: 'd-ref', x1: xr, x2: xr, y1: TOP - 6, y2: yAxis, 'pointer-events': 'none' }));
          const anchor = xr < 70 ? 'start' : xr > W - 70 ? 'end' : 'middle';
          const lab = svg('text', { class: 'd-reflabel', x: xr, y: TOP - 10, 'text-anchor': anchor });
          lab.textContent = `Train Mean median ${fmt(tmMedian)}`;
          root.append(lab);
        }

        // one set of listeners for every mark (event delegation)
        const target = (e) => e.target.closest && e.target.closest('[data-k]');
        root.addEventListener('mousemove', (e) => {
          const t = target(e);
          if (!t) { ctx.tooltip.hide(); return; }
          const r = rows[Number(t.dataset.r)];
          ctx.tooltip.show(e, t.dataset.k === 'pt' ? pointTip(r, Number(t.dataset.i)) : boxTip(r));
        });
        root.addEventListener('mouseleave', () => ctx.tooltip.hide());
        root.addEventListener('click', (e) => {
          const t = target(e);
          if (!t) return;
          ctx.tooltip.hide();
          ctx.details.open(entityOf(t));
        });
        root.addEventListener('focusin', (e) => {
          const t = target(e);
          if (t && t.dataset.k === 'box') ctx.tooltip.show(t, boxTip(rows[Number(t.dataset.r)]));
        });
        root.addEventListener('focusout', () => ctx.tooltip.hide());
        root.addEventListener('keydown', (e) => {
          const t = target(e);
          if (t && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            ctx.details.open(entityOf(t));
          }
        });
        return root;
      }

      function entityOf(t) {
        const r = rows[Number(t.dataset.r)];
        if (t.dataset.k === 'pt') return { type: 'gene', gene: kd.genes[Number(t.dataset.i)], line };
        return { type: 'cell', set: r.id, metric: metricId, line };
      }

      function boxTip(r) {
        const s = r.stats;
        const outliers = r.items.filter((d) => d.v < s.loFence || d.v > s.hiFence).length;
        const rowsOut = [
          ['Knockdowns', ctx.format.int(s.n)],
          ['Median', fmt(s.med), { strong: true }],
          ['Quartiles (Q1 – Q3)', `${fmt(s.q1)} – ${fmt(s.q3)}`],
          ['Mean', fmt(s.mean)],
          ['Whiskers', `${fmt(s.wLo)} – ${fmt(s.wHi)}`],
          ['Beyond the whiskers', ctx.format.int(outliers)],
          ['Seeds averaged', r.seeds.length ? r.seeds.join(', ') : '—'],
        ];
        if (r.fallbackTotal) rowsOut.push([withFallback ? 'Fallback knockdowns (included)' : 'Fallback knockdowns left out', ctx.format.int(withFallback ? r.fallbackTotal : r.excluded)]);
        return {
          title: r.label,
          subtitle: `${metric.label} · ${R.lineLabel(line)}`,
          colour: r.colour,
          rows: rowsOut,
          hint: 'Click for details',
        };
      }

      function pointTip(r, i) {
        const gene = kd.genes[i];
        const v = kd.values[r.id][metricId][i];
        const fb = kd.fallback?.[r.id]?.[gene];
        return {
          title: gene,
          subtitle: `Knockdown in ${R.lineLabel(line)} · ${r.label}`,
          colour: r.colour,
          rows: [
            [metric.label, fmt(v), { strong: true }],
            isNum(kd.cells?.[i]) ? ['Cells', ctx.format.int(kd.cells[i])] : null,
            r.stats ? ['Median of the model', fmt(r.stats.med)] : null,
            fb ? ['Train Mean fallback', `seed${fb.length > 1 ? 's' : ''} ${fb.join(', ')}`] : null,
          ],
          hint: 'Click for details',
        };
      }
    }

    await load();
  },
});
