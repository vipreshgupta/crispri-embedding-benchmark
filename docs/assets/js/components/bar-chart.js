/**
 * `bar-chart` block: horizontal bars, one row per model, for one metric.
 *
 *   - type: bar-chart
 *     sets: {kinds, include, exclude, flags_exclude, base, ...}   rows (registry selection, see core/registry.js)
 *     metric: pds_cosine          metric shown first
 *     metric_picker: true         let the visitor pick another metric
 *     lines: overall | per-line | both   4-line mean, one panel per line, or a toggle between the two
 *     line_filter: [k562]         only these lines in the per-line view
 *     reference: train_mean       dashed line at that set's value
 *     sort: value | registry      best first, or the order of `sets`
 *     delta_to: fusion_concat_knn plot differences to this set (bars left / right of zero), paired by seed
 *     source_data: depmap-strength   special mode: cross-validated Spearman per embedding (depmap_strength.json)
 *
 * Bars start at the metric's chance level (metrics.yaml `chance`, else 0), so a bar shows the distance
 * from "no information". Error bars are ± SD over split seeds and only drawn with more than one seed.
 * The Upper Bound is drawn as a cyan diamond, not a bar. Hover any mark for its numbers, click a bar for
 * the cell details and a label for the model details. Pinned models are highlighted.
 *
 * The helpers exported at the top (CSS loading, scales, seed-paired differences, the bar panel) are
 * shared with distribution.js, weights-chart.js and kpis.js.
 */
import { registerComponent } from '../core/registry.js';
import { sampleSd } from '../core/data.js';

// =================================================================================================
// Shared helpers
// =================================================================================================

let cssPromise = null;

/** Load assets/css/components/charts.css once (resolves when it is applied, or failed). */
export function ensureChartCss() {
  if (cssPromise) return cssPromise;
  cssPromise = new Promise((resolve) => {
    if (document.querySelector('link[data-chart-css]')) {
      resolve();
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('../../css/components/charts.css', import.meta.url).href;
    link.dataset.chartCss = '';
    link.addEventListener('load', () => resolve());
    link.addEventListener('error', () => {
      console.warn('[atlas] charts.css could not be loaded; the charts are drawn without their styles.');
      resolve();
    });
    document.head.append(link);
  });
  return cssPromise;
}

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** The site.yaml `sets` selection in the registry's form (flags_exclude -> exclude_flags). */
export function setSpec(sets) {
  if (!sets || typeof sets !== 'object' || Array.isArray(sets)) return sets;
  const spec = { ...sets };
  if (spec.flags_exclude !== undefined && spec.exclude_flags === undefined) spec.exclude_flags = spec.flags_exclude;
  delete spec.flags_exclude;
  return spec;
}

/** Row label of a model: control runs use their short label (the base run is in the block title). */
export function modelLabel(m) {
  if (!m) return '';
  return m.kind === 'control' ? (m.short || m.label) : m.label;
}

/** Where bars start for a metric: its chance level, else 0. */
export function baselineOf(metric) {
  return metric && isNum(metric.chance) ? metric.chance : 0;
}

/** A "nice" tick step (1, 2, 2.5 or 5 × 10^k) for a span divided into about `target` parts. */
export function niceStep(span, target = 4) {
  if (!(span > 0)) return 1;
  const raw = span / target;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  const m = f < 1.5 ? 1 : f < 2.25 ? 2 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10;
  return m * p;
}

/** Decimals needed to print ticks of this step. */
export function stepDigits(step) {
  let d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  if (Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) > 1e-6) d += 1;
  return Math.min(d, 6);
}

/**
 * Linear scale over the given values (and `base`), widened to whole tick steps; `clamp` = [min, max]
 * keeps the padding inside a metric's possible range.
 * -> {lo, hi, step, ticks: [v], digits, x(v) -> percent (0-100, clamped)}
 */
export function linearScale(values, { base = null, target = 4, pad = 0.03, clamp = null } = {}) {
  const xs = values.filter(isNum);
  if (isNum(base)) xs.push(base);
  if (!xs.length) xs.push(0, 1);
  let lo = Math.min(...xs);
  let hi = Math.max(...xs);
  if (lo === hi) {
    const d = Math.abs(lo) * 0.1 || 0.1;
    lo -= d;
    hi += d;
  }
  const span = hi - lo;
  if (!(isNum(base) && lo === base)) lo -= span * pad;
  if (!(isNum(base) && hi === base)) hi += span * pad;
  // stay inside the metric's possible range ([lo, hi], either may be null)
  if (clamp && isNum(clamp[0])) lo = Math.max(lo, clamp[0]);
  if (clamp && isNum(clamp[1])) hi = Math.min(hi, clamp[1]);
  const step = niceStep(hi - lo, target);
  const lo2 = Math.floor(lo / step + 1e-9) * step;
  const hi2 = Math.ceil(hi / step - 1e-9) * step;
  const ticks = [];
  for (let v = lo2; v <= hi2 + step * 1e-6; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  const width = hi2 - lo2 || 1;
  return {
    lo: lo2,
    hi: hi2,
    step,
    ticks,
    digits: stepDigits(step),
    x: (v) => Math.min(100, Math.max(0, ((v - lo2) / width) * 100)),
  };
}

/** "0, 1, 2" */
export function seedsText(v) {
  return v && v.seeds ? v.seeds.map((s) => s.seed).join(', ') : '—';
}

/** Knockdowns per seed: one number, or a range when the seeds differ. */
export function knockdownsText(ctx, v) {
  const ns = (v?.seeds || []).map((s) => s.n).filter(isNum);
  if (!ns.length) return '—';
  const lo = Math.min(...ns);
  const hi = Math.max(...ns);
  return Math.round(lo) === Math.round(hi) ? ctx.format.int(Math.round(lo)) : `${ctx.format.int(Math.round(lo))}–${ctx.format.int(Math.round(hi))}`;
}

/**
 * Difference set − ref on a metric, paired by split seed where possible.
 * Seeds both have: per-seed differences, mean ± SD over them (SD only with > 1 seed). This is what
 * makes a control run with seed 0 only comparable with a base run that has 3 seeds: it is compared
 * with the base's seed-0 value, not with the base's 3-seed mean.
 * Without shared seeds (or, for 'all', when the two cover different lines) the difference of the
 * means is returned with paired: false.
 * -> {mean, sd, nSeeds, seeds: [seed], paired, refAtSeeds, a, b, unpairedReason} or null
 */
export function pairedDelta(scores, set, ref, metric, line = 'all') {
  const a = scores.value(set, line, metric);
  const b = scores.value(ref, line, metric);
  if (!a || !b) return null;
  const sameLines = line !== 'all' || (a.lines || []).join() === (b.lines || []).join();
  const refBySeed = new Map(b.seeds.map((s) => [s.seed, s.value]));
  const common = a.seeds.filter((s) => refBySeed.has(s.seed));
  if (sameLines && common.length) {
    const diffs = common.map((s) => s.value - refBySeed.get(s.seed));
    return {
      mean: avg(diffs),
      sd: sampleSd(diffs),
      nSeeds: diffs.length,
      seeds: common.map((s) => s.seed),
      paired: true,
      refAtSeeds: avg(common.map((s) => refBySeed.get(s.seed))),
      a,
      b,
    };
  }
  return {
    mean: a.mean - b.mean,
    sd: null,
    nSeeds: 0,
    seeds: [],
    paired: false,
    refAtSeeds: b.mean,
    a,
    b,
    unpairedReason: sameLines ? 'no shared seed' : 'different cell lines',
  };
}

/** Is a difference an improvement for this metric? (direction from metrics.yaml) */
export function isBetter(metric, delta) {
  return metric?.direction === 'lower' ? delta < 0 : delta > 0;
}

/** "K562 only" / "3 of 4 lines" when an all-lines value covers fewer lines than the site has. */
export function partialLinesText(ctx, v) {
  const total = ctx.registry.lines().length;
  if (!v || !v.lines || !total || v.lines.length >= total) return '';
  return v.lines.length === 1 ? `${ctx.registry.lineLabel(v.lines[0])} only` : `${v.lines.length} of ${total} lines`;
}

/** Shorten long notes for tooltips. */
export function clip(text, n = 240) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

/** Toggle `.is-pinned` on every element of a chart that carries data-set. */
export function markPinned(root, ids) {
  const pinned = new Set(ids || []);
  for (const node of root.querySelectorAll('[data-set]')) node.classList.toggle('is-pinned', pinned.has(node.dataset.set));
}

/** Small legend of the marks (keys: [{kind: 'line'|'diamond'|'err'|'swatch', colour, label}]). */
export function markKeys(ctx, keys) {
  const { el } = ctx.ui;
  const items = keys.filter(Boolean).map((k) => el('span', { class: 'chx-key' },
    el('span', { class: `chx-key-${k.kind === 'swatch' ? 'sw' : k.kind === 'diamond' ? 'dia' : k.kind}`, style: k.colour ? { '--c': k.colour } : null }),
    el('span', {}, k.label)));
  return items.length ? el('div', { class: 'chx-keys' }, items) : null;
}

/**
 * One panel of horizontal bars (an HTML grid: label · track · value). Rows:
 *   {set, label, colour, marker: 'bar'|'diamond', mean, sd, dots: [{value}], subs: [{mean, sd, colour, tip}],
 *    valueText, sdText, valueTone: 'good'|'bad'|'muted', badge, missing, tip(), barEntity, labelEntity, labelTip()}
 * opts: {title, titleEntity, sub, scale, base, ref: {value, label, colour}, axisTitle, wideLabels}
 */
export function barPanel(ctx, rows, opts) {
  const { el } = ctx.ui;
  const { scale } = opts;
  const x = scale.x;
  const base = isNum(opts.base) ? opts.base : 0;
  const pinned = new Set(ctx.state.get('pinned') || []);
  const panel = el('div', { class: 'chx-panel' });

  if (opts.title) {
    const title = el('div', { class: 'chx-panel-title' });
    if (opts.titleEntity) title.append(ctx.ui.bind(el('button', { type: 'button' }, opts.title), opts.titleEntity));
    else title.append(el('span', {}, opts.title));
    if (opts.sub) title.append(el('span', { class: 'chx-sub' }, opts.sub));
    panel.append(title);
  }

  const hasRef = opts.ref && isNum(opts.ref.value);
  const grid = el('div', { class: ['chx-grid', opts.wideLabels && 'chx-grid--wide-labels', hasRef && 'chx-grid--has-ref'], role: 'list' });
  const n = rows.length;

  // gridlines and the reference line, behind the bars (spans all rows of the track column)
  const overlay = el('div', { class: 'chx-overlay', style: { gridColumn: '2', gridRow: `1 / ${n + 1}` }, 'aria-hidden': 'true' });
  for (const t of scale.ticks) {
    overlay.append(el('div', { class: ['chx-gridline', Math.abs(t - base) < scale.step * 1e-6 && 'chx-gridline--zero'], style: { left: `${x(t)}%` } }));
  }
  if (hasRef) {
    const pos = x(opts.ref.value);
    overlay.append(el('div', { class: 'chx-refline', style: { left: `${pos}%`, '--c': opts.ref.colour || null } }));
    const edge = pos < 15 ? 'chx-reflabel--start' : pos > 85 ? 'chx-reflabel--end' : null;
    overlay.append(el('div', { class: ['chx-reflabel', edge], style: { left: `${pos}%` } }, opts.ref.label));
  }
  grid.append(overlay);

  rows.forEach((row, i) => {
    const r = String(i + 1);
    const rowEl = el('div', { class: ['chx-row', row.set && pinned.has(row.set) && 'is-pinned'], role: 'listitem', dataset: { set: row.set || null } });

    // label (click: model details)
    const label = el('button', { type: 'button', class: 'chx-label', style: { gridColumn: '1', gridRow: r } },
      row.badge ? el('span', { class: 'chx-badge' }, row.badge) : null,
      el('span', { class: 'chx-label-text' }, row.label),
      row.set && ctx.ui.issueBadge ? ctx.ui.issueBadge(row.set) : null,
      row.hideDot ? null : el('span', { class: 'chx-dot', style: { '--c': row.colour } }));
    ctx.ui.bind(label, row.labelEntity || null, row.labelTip || null);
    rowEl.append(label);

    // track: bar (or diamond) + error bar
    const track = el('div', { class: 'chx-track', style: { gridColumn: '2', gridRow: r }, 'aria-label': `${row.label}: ${row.valueText ?? ''}` });
    if (row.missing) {
      track.append(el('div', { class: 'chx-missing' }, row.missing));
    } else if (row.subs) {
      const k = row.subs.length;
      row.subs.forEach((s, j) => {
        if (!isNum(s.mean)) return;
        const off = (j - (k - 1) / 2) * 8;
        const left = x(Math.min(base, s.mean));
        track.append(el('div', { class: 'chx-bar chx-bar--sub', style: { left: `${left}%`, width: `${Math.max(0, x(Math.max(base, s.mean)) - left)}%`, top: `calc(50% + ${off}px)`, '--c': s.colour } }));
        if (isNum(s.sd) && s.sd > 0) {
          const l = x(s.mean - s.sd);
          track.append(el('div', { class: 'chx-err chx-err--sub', style: { left: `${l}%`, width: `${x(s.mean + s.sd) - l}%`, top: `calc(50% + ${off}px)` } }));
        }
      });
    } else if (isNum(row.mean)) {
      if (row.marker === 'diamond') {
        track.append(el('div', { class: 'chx-diamond', style: { left: `${x(row.mean)}%`, '--c': row.colour } }));
      } else {
        const left = x(Math.min(base, row.mean));
        track.append(el('div', { class: 'chx-bar', style: { left: `${left}%`, width: `${Math.max(0, x(Math.max(base, row.mean)) - left)}%`, '--c': row.colour } }));
      }
      if (isNum(row.sd) && row.sd > 0) {
        const l = x(row.mean - row.sd);
        track.append(el('div', { class: 'chx-err', style: { left: `${l}%`, width: `${x(row.mean + row.sd) - l}%` } }));
      }
      for (const d of row.dots || []) if (isNum(d.value)) track.append(el('div', { class: 'chx-dotmark', style: { left: `${x(d.value)}%` } }));
    }
    if (row.subs && !row.missing) {
      // thin bars are hard to hit: the pointer's height in the row picks the sub-bar
      track.tabIndex = 0;
      track.classList.add('is-interactive');
      const pick = (e) => {
        const rect = track.getBoundingClientRect();
        const j = Math.round((e.clientY - (rect.top + rect.height / 2)) / 8 + (row.subs.length - 1) / 2);
        return row.subs[Math.min(row.subs.length - 1, Math.max(0, j))];
      };
      track.addEventListener('mousemove', (e) => {
        const s = pick(e);
        if (s && s.tip) ctx.tooltip.show(e, { ...s.tip(), hint: 'Click for details' });
      });
      track.addEventListener('mouseleave', () => ctx.tooltip.hide());
      if (row.barEntity) {
        track.addEventListener('click', () => { ctx.tooltip.hide(); ctx.details.open(row.barEntity); });
        track.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ctx.details.open(row.barEntity); }
        });
      }
      track.addEventListener('focus', () => { if (row.tip) ctx.tooltip.show(track, { ...row.tip(), hint: 'Click for details' }); });
      track.addEventListener('blur', () => ctx.tooltip.hide());
    } else {
      ctx.ui.bind(track, row.missing ? (row.labelEntity || null) : (row.barEntity || null), row.tip || null);
    }
    rowEl.append(track);

    // value text
    rowEl.append(el('div', { class: ['chx-val', row.valueTone && `chx-val--${row.valueTone}`], style: { gridColumn: '3', gridRow: r } },
      row.valueText ?? '', row.sdText ? el('span', { class: 'chx-sd' }, row.sdText) : null));
    grid.append(rowEl);
  });

  // axis with tick labels
  const axis = el('div', { class: 'chx-axis', style: { gridColumn: '2', gridRow: String(n + 1) }, 'aria-hidden': 'true' });
  scale.ticks.forEach((t, i) => {
    const pos = x(t);
    const edge = i === 0 && pos < 4 ? 'chx-tick--start' : i === scale.ticks.length - 1 && pos > 96 ? 'chx-tick--end' : null;
    axis.append(el('span', { class: ['chx-tick', edge, i % 2 && 'chx-tick--odd'], style: { left: `${pos}%` } }, ctx.format.num(t, scale.digits)));
  });
  grid.append(axis);
  if (opts.axisTitle) grid.append(el('div', { class: 'chx-axis-title', style: { gridRow: String(n + 2) } }, opts.axisTitle));
  panel.append(grid);
  return panel;
}

/**
 * Labelled <select> styled like ctx.ui.select (options: [{value, label, group?}]); onChange(value).
 * Uses ctx.ui.select when it works and builds the same markup itself otherwise.
 */
export function pickerSelect(ctx, { label, options, value, onChange }) {
  try {
    return ctx.ui.select({ label, options, value, onChange });
  } catch {
    const { el } = ctx.ui;
    const sel = el('select', { class: 'ui-select' });
    let group = null;
    let groupName;
    options.forEach((o, i) => {
      const opt = el('option', { value: String(i) }, o.label);
      if (o.group) {
        if (o.group !== groupName) { group = el('optgroup', { label: o.group }); sel.append(group); groupName = o.group; }
        group.append(opt);
      } else {
        sel.append(opt);
        groupName = undefined;
      }
    });
    sel.selectedIndex = Math.max(0, options.findIndex((o) => String(o.value) === String(value)));
    sel.addEventListener('change', () => onChange(options[sel.selectedIndex].value));
    return el('label', { class: 'ui-field' }, el('span', { class: 'ui-field-label' }, label), el('span', { class: 'ui-select-wrap' }, sel));
  }
}

/** "pds cosine (higher is better)" */
export function axisTitleOf(metric, prefix = '') {
  if (!metric) return prefix;
  return `${prefix}${metric.label} (${metric.direction === 'lower' ? 'lower' : 'higher'} is better)`;
}

// =================================================================================================
// The bar-chart component
// =================================================================================================

registerComponent('bar-chart', {
  rerenderOn: ['theme'],              // colours are read from the theme tokens when drawing
  update(el, block, ctx, change) {    // pinning only changes highlights
    markPinned(el, change.value);
  },
  async render(el, block, ctx) {
    await ensureChartCss();
    if (block.source_data === 'depmap-strength') return renderDepmap(el, block, ctx);
    if (block.source_data) throw new Error(`bar-chart: unknown source_data "${block.source_data}" (supported: depmap-strength).`);
    return renderScores(el, block, ctx);
  },
});

/** Toolbar control: overall / per-line toggle (only for lines: both). */
function lineToggle(ctx, value, onChange) {
  return ctx.ui.segmented({
    label: 'Cell lines',
    options: [
      { value: 'overall', label: 'Mean of lines' },
      { value: 'per-line', label: 'Per line' },
    ],
    value,
    onChange,
  });
}

// ---- scores mode ----------------------------------------------------------------------------------

async function renderScores(root, block, ctx) {
  const { el } = ctx.ui;
  const R = ctx.registry;
  const scores = await ctx.data.scores();
  if (!block.sets) throw new Error('bar-chart: the block needs `sets` (which models to show).');
  const models = R.models(setSpec(block.sets));
  if (!models.length) throw new Error('bar-chart: `sets` selects no model of models.yaml.');
  const deltaTo = block.delta_to ? String(block.delta_to) : null;
  if (deltaTo && !R.model(deltaTo)) throw new Error(`bar-chart: delta_to "${deltaTo}" is not in models.yaml.`);
  const st = ctx.blockState;

  // metrics offered: those in scores.json with a value for at least one row (in registry order)
  const inFile = new Set(scores.metrics());
  const metricIds = R.metrics().map((m) => m.id)
    .filter((id) => inFile.has(id) && models.some((m) => scores.has(m.id, id)) && (!deltaTo || scores.has(deltaTo, id)));
  const wanted = st.metric || block.metric;
  let metricId = metricIds.includes(wanted) ? wanted : (metricIds.includes(block.metric) ? block.metric : metricIds[0]);
  if (!metricId) {
    ctx.ui.empty(root, 'None of these models has a value on any metric yet.');
    return;
  }

  const mode = ['overall', 'per-line', 'both'].includes(block.lines) ? block.lines : 'overall';
  let view = mode === 'both' ? (st.view === 'per-line' ? 'per-line' : 'overall') : mode;
  const filter = asArray(block.line_filter).map(String);
  const lines = R.lines().filter((l) => !filter.length || filter.includes(l.id));

  const wrap = el('div', { class: 'chx' });
  const body = el('div');
  const tools = [];
  let aboutSlot = el('span');
  if (block.metric_picker && metricIds.length > 1) {
    tools.push(pickerSelect(ctx, {
      label: 'Metric',
      options: metricIds.map((id) => ({ value: id, label: R.metric(id).label, group: R.metric(id).groupLabel || undefined })),
      value: metricId,
      onChange: (v) => { metricId = v; st.metric = v; draw(); },
    }));
  }
  if (mode === 'both') tools.push(lineToggle(ctx, view, (v) => { view = v; st.view = v; draw(); }));
  tools.push(aboutSlot);
  wrap.append(ctx.ui.toolbar(...tools), body);
  root.append(wrap);

  function draw() {
    const metric = R.metric(metricId);
    const fmt = (v) => ctx.format.metric(metricId, v);
    const base = deltaTo ? 0 : baselineOf(metric);
    const panelLines = view === 'overall' ? ['all'] : lines.map((l) => l.id);
    const refId = !deltaTo && block.reference ? String(block.reference) : null;
    const refModel = refId ? R.model(refId) : null;
    const good = ctx.colours.token('--good');
    const bad = ctx.colours.token('--bad');

    const aboutNew = el('span', { style: { alignSelf: 'center' } }, ctx.ui.link({ type: 'metric', id: metricId }, `About ${metric.label}`));
    aboutSlot.replaceWith(aboutNew);
    aboutSlot = aboutNew;

    // rows of every panel first, so all panels share one scale
    const panels = panelLines.map((line) => {
      const ids = models.map((m) => m.id);
      const ranks = deltaTo ? null : scores.rank(ids, metricId, line);
      const rows = models.map((m) => makeScoreRow(m, line));
      if (deltaTo) {
        // rank by the difference (best first)
        const withD = rows.filter((r) => isNum(r.mean)).sort((a, b) => (metric.direction === 'lower' ? a.mean - b.mean : b.mean - a.mean));
        withD.forEach((r, i) => { r.rank = i + 1; });
        rows.forEach((r) => { r.ranked = withD.length; });
      } else {
        rows.forEach((r) => { r.rank = ranks.get(r.set); r.ranked = ranks.size; });
      }
      if (block.sort === 'value') {
        const sign = metric.direction === 'lower' ? 1 : -1;
        rows.sort((a, b) => {
          const av = isNum(a.mean);
          const bv = isNum(b.mean);
          if (av !== bv) return av ? -1 : 1;
          return av ? sign * (a.mean - b.mean) : 0;
        });
      }
      const ref = refModel ? scores.value(refId, line, metricId) : null;
      return { line, rows, ref };
    });

    const values = [];
    for (const p of panels) {
      for (const r of p.rows) {
        if (!isNum(r.mean)) continue;
        values.push(r.mean);
        if (isNum(r.sd)) values.push(r.mean - r.sd, r.mean + r.sd);
      }
      if (p.ref) values.push(p.ref.mean);
    }
    const scale = linearScale(values, { base, target: 4 });

    // fill in the parts that need the rank / scale
    function makeScoreRow(m, line) {
      const colour = ctx.colours.model(m.id);
      const label = modelLabel(m);
      const row = {
        set: m.id,
        label,
        colour,
        marker: m.id === 'upper_bound' ? 'diamond' : 'bar',
        labelEntity: { type: 'model', id: m.id },
        barEntity: { type: 'cell', set: m.id, metric: metricId, line },
      };
      const missingReason = () => (!scores.has(m.id, metricId)
        ? (m.id === 'upper_bound' ? 'no ceiling for this metric' : 'not computed for this metric')
        : 'not run on this line');

      if (deltaTo) {
        const d = pairedDelta(scores, m.id, deltaTo, metricId, line);
        if (!d) {
          row.missing = scores.value(m.id, line, metricId) ? `no value for ${R.model(deltaTo).short}` : missingReason();
          row.valueText = '—';
          row.valueTone = 'muted';
        } else {
          row.mean = d.mean;
          row.sd = d.sd;
          row.delta = d;
          const better = isBetter(metric, d.mean);
          const flat = Math.abs(d.mean) < 10 ** -ctx.format.digits(metricId) / 2; // rounds to zero
          row.colour = flat ? ctx.colours.token('--muted') : better ? good : bad;
          row.valueText = ctx.format.signed(d.mean, ctx.format.digits(metricId));
          row.sdText = isNum(d.sd) ? `± ${fmt(d.sd)}` : '';
          row.valueTone = flat ? null : better ? 'good' : 'bad';
        }
      } else {
        const v = scores.value(m.id, line, metricId);
        if (!v) {
          row.missing = missingReason();
          row.valueText = '—';
          row.valueTone = 'muted';
        } else {
          row.mean = v.mean;
          row.sd = v.sd;
          row.v = v;
          row.valueText = fmt(v.mean);
          row.sdText = isNum(v.sd) ? `± ${fmt(v.sd)}` : '';
          if (line === 'all') row.badge = partialLinesText(ctx, v) || null;
        }
      }
      row.labelTip = () => ctx.ui.describe({ type: 'model', id: m.id });
      row.tip = () => scoreTip(row, m, line);
      return row;
    }

    function scoreTip(row, m, line) {
      const lineLabel = R.lineLabel(line);
      if (row.missing) {
        return {
          title: row.label,
          subtitle: `${metric.label} · ${lineLabel}`,
          colour: row.colour,
          rows: [['Value', `none (${row.missing})`]],
          note: clip(scores.note(m.id)) || null,
        };
      }
      if (deltaTo) {
        const d = row.delta;
        const baseLabel = R.model(deltaTo).label;
        return {
          title: row.label,
          subtitle: `${metric.label} · ${lineLabel} · difference to ${baseLabel}`,
          colour: row.colour,
          rows: [
            ['Difference', `${ctx.format.signed(d.mean, ctx.format.digits(metricId))}${isNum(d.sd) ? ` ± ${fmt(d.sd)}` : ''}`, { strong: true }],
            ['This run', ctx.format.meanSd(d.a, metricId)],
            [d.paired ? `${R.model(deltaTo).short}, same seeds` : R.model(deltaTo).short, fmt(d.refAtSeeds)],
            ['Seeds compared', d.paired ? d.seeds.join(', ') : `none (${d.unpairedReason})`],
            ['Rank', row.rank ? `${row.rank} of ${row.ranked}` : '—'],
          ],
          note: d.paired
            ? (d.nSeeds === 1 ? `Paired on seed ${d.seeds[0]} only: no SD.` : `Paired seed by seed; ± SD over the ${d.nSeeds} differences.`)
            : 'Not paired: difference of the means.',
        };
      }
      const v = row.v;
      const rowsOut = [
        ['Mean ± SD', ctx.format.meanSd(v, metricId), { strong: true }],
        ['Seeds', `${seedsText(v)}${v.nSeeds === 1 ? ' (one seed, no SD)' : ''}`],
        ['Knockdowns', knockdownsText(ctx, v)],
      ];
      if (line === 'all') rowsOut.push(['Lines', v.lines.map((l) => R.lineLabel(l)).join(', ')]);
      rowsOut.push(['Rank', row.rank ? `${row.rank} of ${row.ranked}` : '—']);
      if (refModel && refId !== m.id) {
        const d = pairedDelta(scores, m.id, refId, metricId, line);
        if (d) rowsOut.push([`Δ to ${refModel.short}`, `${ctx.format.signed(d.mean, ctx.format.digits(metricId))}${d.paired ? '' : ' (unpaired)'}`]);
      }
      const partial = line === 'all' ? partialLinesText(ctx, v) : '';
      return {
        title: row.label,
        subtitle: `${metric.label} · ${lineLabel}`,
        colour: row.colour,
        rows: rowsOut,
        note: partial ? `${partial}: this "all lines" value covers ${v.lines.map((l) => R.lineLabel(l)).join(', ')} only.` : null,
      };
    }

    const multi = panels.length > 1;
    const panelEls = panels.map((p) => {
      let ref = null;
      if (deltaTo) {
        ref = { value: 0, label: `0 = ${R.model(deltaTo).short}`, colour: ctx.colours.token('--text-2') };
      } else if (p.ref) {
        ref = { value: p.ref.mean, label: `${refModel.short} ${fmt(p.ref.mean)}`, colour: ctx.colours.model(refId) };
      }
      return barPanel(ctx, p.rows, {
        title: multi || (p.line !== 'all' && filter.length) ? R.lineLabel(p.line) : null,
        titleEntity: p.line !== 'all' ? { type: 'line', line: p.line, id: p.line } : null,
        scale,
        base,
        ref,
        wideLabels: models.some((m) => modelLabel(m).length > 28),
        axisTitle: axisTitleOf(metric, deltaTo ? 'Difference in ' : ''),
      });
    });

    const keys = markKeys(ctx, [
      deltaTo ? { kind: 'swatch', colour: good, label: 'better than the base run' } : null,
      deltaTo ? { kind: 'swatch', colour: bad, label: 'worse' } : null,
      !deltaTo && refModel ? { kind: 'line', colour: ctx.colours.model(refId), label: refModel.label } : null,
      models.some((m) => m.id === 'upper_bound') ? { kind: 'diamond', colour: ctx.colours.model('upper_bound'), label: 'Upper Bound (data ceiling)' } : null,
      { kind: 'err', label: '± SD over split seeds (only with more than one seed)' },
    ]);

    const notes = [];
    if (deltaTo) notes.push(deltaNote(panels));
    if (!deltaTo && isNum(metric.chance) && metric.chance !== 0) {
      notes.push(el('div', { class: 'chx-note' }, `Bars start at chance level (${fmt(metric.chance)}).`));
    }
    body.replaceChildren(keys || '', el('div', { class: ['chx-panels', multi && 'chx-panels--multi'] }, panelEls), ...notes);
  }

  /** Note under a delta chart: the base value and how the seeds were paired. */
  function deltaNote(panels) {
    const metricLabel = R.metric(metricId).label;
    const baseM = R.model(deltaTo);
    const allRows = panels.flatMap((p) => p.rows).filter((r) => r.delta);
    const baseVal = scores.value(deltaTo, panels[0].line, metricId);
    const parts = [el('strong', {}, '0 = '), ctx.ui.entity({ type: 'model', id: deltaTo }, baseM.label)];
    if (baseVal && panels.length === 1) parts.push(` (${metricLabel} ${ctx.format.meanSd(baseVal, metricId)}, ${ctx.format.seeds(baseVal.nSeeds)})`);
    parts.push('. Each bar is the run minus the base run, paired by split seed. ');
    const single = allRows.filter((r) => r.delta.paired && r.delta.nSeeds === 1);
    const multiSeed = allRows.filter((r) => r.delta.paired && r.delta.nSeeds > 1);
    if (single.length) {
      const seeds = [...new Set(single.map((r) => r.delta.seeds[0]))].join(', ');
      parts.push(`${single.length === allRows.length ? 'All runs here have' : `${single.length} runs have`} seed ${seeds} only and are compared with the base's seed-${seeds} value${panels.length === 1 && single[0].delta.refAtSeeds !== undefined ? ` (${ctx.format.metric(metricId, single[0].delta.refAtSeeds)})` : ''}, so they carry no error bar. `);
    }
    if (multiSeed.length) parts.push(`${multiSeed.length} run${multiSeed.length > 1 ? 's' : ''} with several seeds: ± SD over the per-seed differences.`);
    const unpaired = allRows.filter((r) => !r.delta.paired);
    if (unpaired.length) parts.push(` ${unpaired.length} without a shared seed: difference of the means.`);
    return el('div', { class: 'chx-note' }, parts);
  }

  draw();
}

// ---- DepMap / response strength mode ----------------------------------------------------------------

async function renderDepmap(root, block, ctx) {
  const { el } = ctx.ui;
  const R = ctx.registry;
  const d = await ctx.data.depmapStrength();
  const cv = d.cv || {};
  const st = ctx.blockState;

  // rows: the embeddings with a cross-validated value (registry order, or the block's `sets`)
  let ids = block.sets ? R.ids(setSpec(block.sets)) : R.models().map((m) => m.id);
  ids = ids.filter((id) => cv[id]);
  for (const id of Object.keys(cv)) if (!ids.includes(id) && !block.sets) ids.push(id);
  if (!ids.length) {
    ctx.ui.empty(root, 'No cross-validated values in depmap_strength.json yet.');
    return;
  }
  const lines = R.lines().filter((l) => ids.some((id) => isNum(cv[id]?.[l.id])));
  const mode = ['overall', 'per-line', 'both'].includes(block.lines) ? block.lines : 'both';
  let view = mode === 'both' ? (st.view === 'per-line' ? 'per-line' : 'overall') : mode;

  const wrap = el('div', { class: 'chx' });
  const body = el('div');
  if (mode === 'both') wrap.append(ctx.ui.toolbar(lineToggle(ctx, view, (v) => { view = v; st.view = v; draw(); })));
  wrap.append(body);
  root.append(wrap);
  const fmt = (v) => ctx.format.num(v, 3);

  function rowsFor(line) {
    const rows = ids.map((id) => {
      const m = R.model(id);
      const label = m ? modelLabel(m) : id;
      const colour = ctx.colours.model(id);
      const perLine = lines.map((l) => ({ line: l.id, value: cv[id]?.[l.id] })).filter((x) => isNum(x.value));
      const value = line === 'all' ? avg(perLine.map((x) => x.value)) : cv[id]?.[line];
      const row = {
        set: id,
        label,
        colour,
        labelEntity: m ? { type: 'model', id } : null,
        barEntity: m ? { type: 'model', id } : null,
        labelTip: m ? () => ctx.ui.describe({ type: 'model', id }) : null,
      };
      if (!isNum(value)) {
        row.missing = 'no value';
        row.valueText = '—';
        row.valueTone = 'muted';
      } else {
        row.mean = value;
        row.valueText = fmt(value);
        if (line === 'all' && perLine.length > 1) row.dots = perLine.map((x) => ({ value: x.value }));
        if (line === 'all' && perLine.length < lines.length) row.badge = `${perLine.length} of ${lines.length} lines`;
      }
      row.tip = () => ({
        title: label,
        subtitle: `Predicting response strength · ${R.lineLabel(line)}`,
        colour,
        rows: line === 'all'
          ? [['Mean of lines', fmt(value), { strong: true }], ...perLine.map((x) => [R.lineLabel(x.line), fmt(x.value)]), ['Rank', `${row.rank} of ${row.ranked}`]]
          : [['Spearman ρ (out-of-fold)', fmt(value), { strong: true }], ['Rank', row.rank ? `${row.rank} of ${row.ranked}` : '—']],
        note: line === 'all' ? 'Mean over the lines; the small circles are the single lines. One cross-validation per line, so there is no SD.' : null,
      });
      return row;
    });
    const ranked = rows.filter((r) => isNum(r.mean)).sort((a, b) => b.mean - a.mean);
    ranked.forEach((r, i) => { r.rank = i + 1; r.ranked = ranked.length; });
    if (block.sort !== 'registry') rows.sort((a, b) => (isNum(b.mean) ? b.mean : -Infinity) - (isNum(a.mean) ? a.mean : -Infinity));
    return rows;
  }

  function draw() {
    const panelLines = view === 'overall' ? ['all'] : lines.map((l) => l.id);
    const panels = panelLines.map((line) => ({ line, rows: rowsFor(line) }));
    const values = panels.flatMap((p) => p.rows.flatMap((r) => [r.mean, ...(r.dots || []).map((x) => x.value)]));
    const scale = linearScale(values, { base: 0, target: 4 });
    const multi = panels.length > 1;
    const panelEls = panels.map((p) => barPanel(ctx, p.rows, {
      title: multi ? R.lineLabel(p.line) : null,
      titleEntity: p.line !== 'all' ? { type: 'line', line: p.line, id: p.line } : null,
      scale,
      base: 0,
      axisTitle: 'Spearman ρ, predicted vs real response strength (higher is better)',
    }));

    // DepMap's own mean gene effect against response strength, per line, as context
    const rho = d.rho || {};
    const rhoParts = lines.filter((l) => isNum(rho[l.id])).flatMap((l, i) => [
      i ? ' · ' : '',
      ctx.ui.entity({ type: 'line', line: l.id, id: l.id }, l.label),
      ` ${ctx.format.num(rho[l.id], 3)}`,
    ]);
    const notes = [];
    if (rhoParts.length) {
      notes.push(el('div', { class: 'chx-note' },
        el('strong', {}, 'For comparison: '),
        "Spearman ρ between DepMap's mean gene effect (more negative = more essential) and response strength: ",
        ...rhoParts,
        '. Negative: knockdowns of more essential genes have stronger responses.'));
    }
    notes.push(el('div', { class: 'chx-note' },
      `Ridge regression from each embedding to log response strength, ${d.method?.cv_folds ?? 5}-fold cross-validation (the same folds for every embedding); value = Spearman ρ of the out-of-fold predictions. 0 = no predictive information.`));
    const keys = view === 'overall' ? markKeys(ctx, [{ kind: 'dotmark', label: 'single lines' }]) : null;
    if (keys) {
      // the "single lines" key uses the same circle as the chart
      const k = keys.querySelector('.chx-key-dotmark');
      if (k) k.replaceWith(el('span', { class: 'chx-dotmark', style: { position: 'relative', top: '0', transform: 'none', display: 'inline-block' } }));
    }
    body.replaceChildren(keys || '', el('div', { class: ['chx-panels', multi && 'chx-panels--multi'] }, panelEls), ...notes);
  }

  draw();
}
