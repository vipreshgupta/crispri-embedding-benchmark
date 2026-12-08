/**
 * `weights-chart` block: the weight each embedding gets inside a learned fusion (attention.json).
 *
 *   - type: weights-chart
 *     sets: [fusion_attention_linear, fusion_attention_knn, fusion_gated_linear]   fusion runs (picker)
 *
 * One row per embedding, one thin bar per cell line (mean over the line's folds, ± SD over those folds,
 * not over seeds), sorted by the mean over the lines. The dashed line is the uniform weight 1 / number of
 * embeddings: an embedding above it gets more than an equal share. Hover a bar for the numbers, click an
 * embedding (label or bar) for its details.
 */
import { registerComponent } from '../core/registry.js';
import { ensureChartCss, pickerSelect, isNum, avg, linearScale, barPanel, markPinned, markKeys, modelLabel, clip } from './bar-chart.js';
import { sampleSd } from '../core/data.js';

/** Colour of the k-th cell line (the categorical palette; lines are the only encoding here). */
const lineColour = (ctx, k) => ctx.colours.categorical(k);

registerComponent('weights-chart', {
  rerenderOn: ['theme'],
  update(el, block, ctx, change) {
    markPinned(el, change.value);
  },

  async render(root, block, ctx) {
    await ensureChartCss();
    const { el } = ctx.ui;
    const R = ctx.registry;
    const att = await ctx.data.attention();
    const weights = att.weights || {};
    const wanted = Array.isArray(block.sets) ? block.sets.map(String) : R.ids(block.sets || { kinds: ['fusion'] });
    const sets = wanted.filter((id) => weights[id]);
    if (!sets.length) {
      ctx.ui.empty(root, 'No learned weights recorded for these runs yet.');
      return;
    }
    const missing = wanted.filter((id) => !weights[id]);
    const views = (att.views || []).map(String);
    if (!views.length) throw new Error('weights-chart: attention.json lists no embeddings (views).');
    const uniform = 1 / views.length;
    const st = ctx.blockState;
    let set = sets.includes(st.set) ? st.set : sets[0];

    const wrap = el('div', { class: 'chx wts' });
    const body = el('div');
    if (sets.length > 1) {
      // a select keeps long run names usable on phones (a segmented row would overflow)
      wrap.append(ctx.ui.toolbar(pickerSelect(ctx, {
        label: 'Fusion run',
        options: sets.map((id) => ({ value: id, label: R.model(id)?.label || id })),
        value: set,
        onChange: (v) => { set = v; st.set = v; draw(); },
      })));
    }
    wrap.append(body);
    root.append(wrap);

    /** mean ± SD (over folds) of one embedding in one line, or null. */
    function cell(bySet, line, view) {
      const w = bySet?.[line];
      if (!w) return null;
      const mean = w.mean?.[view];
      if (!isNum(mean)) return null;
      let sd = w.sd?.[view];
      const folds = (w.folds || []).map((f) => f.weights?.[view]).filter(isNum);
      if (!isNum(sd)) sd = sampleSd(folds);
      return { mean, sd: isNum(sd) ? sd : null, nFolds: w.n_folds ?? folds.length, folds };
    }

    function draw() {
      const bySet = weights[set];
      const lines = R.lines().filter((l) => bySet[l.id]);
      const setLabel = R.model(set)?.label || set;
      const rows = views.map((view) => {
        const m = R.model(view);
        const label = m ? modelLabel(m) : view;
        const cells = lines.map((l) => ({ line: l, c: cell(bySet, l.id, view) }));
        const means = cells.map((x) => x.c?.mean).filter(isNum);
        const overall = avg(means);
        const entity = m ? { type: 'model', id: view } : null;
        const subs = cells.map((x, k) => ({
          mean: x.c?.mean,
          sd: x.c?.sd,
          colour: lineColour(ctx, R.lines().findIndex((l) => l.id === x.line.id) >= 0 ? R.lines().findIndex((l) => l.id === x.line.id) : k),
          tip: () => ({
            title: label,
            subtitle: `${setLabel} · ${x.line.label}`,
            colour: ctx.colours.model(view),
            rows: x.c ? [
              ['Weight', `${ctx.format.num(x.c.mean, 3)}${isNum(x.c.sd) ? ` ± ${ctx.format.num(x.c.sd, 3)}` : ''}`, { strong: true }],
              ['Folds', `${x.c.nFolds} (± SD over folds)`],
              ['Uniform weight', ctx.format.num(uniform, 3)],
              ['Relative to uniform', `× ${ctx.format.num(x.c.mean / uniform, 2)}`],
            ] : [['Weight', 'not recorded']],
          }),
        }));
        return {
          set: view,
          label,
          hideDot: true, // colours in this chart mean cell lines, not model groups
          colour: ctx.colours.model(view),
          mean: overall,
          subs,
          valueText: isNum(overall) ? ctx.format.num(overall, 3) : '—',
          valueTone: isNum(overall) ? null : 'muted',
          missing: means.length ? null : 'no weight recorded',
          labelEntity: entity,
          barEntity: entity,
          labelTip: m ? () => ctx.ui.describe({ type: 'model', id: view }) : null,
          tip: () => ({
            title: label,
            subtitle: setLabel,
            colour: ctx.colours.model(view),
            rows: [
              ['Mean of the lines', isNum(overall) ? ctx.format.num(overall, 3) : '—', { strong: true }],
              ...cells.map((x) => [x.line.label, x.c ? `${ctx.format.num(x.c.mean, 3)}${isNum(x.c.sd) ? ` ± ${ctx.format.num(x.c.sd, 3)}` : ''}` : '—']),
              ['Uniform weight', ctx.format.num(uniform, 3)],
            ],
          }),
        };
      });
      rows.sort((a, b) => (isNum(b.mean) ? b.mean : -1) - (isNum(a.mean) ? a.mean : -1));

      const values = rows.flatMap((r) => r.subs.flatMap((s) => (isNum(s.mean) ? [s.mean, s.mean + (s.sd || 0)] : [])));
      values.push(uniform);
      const scale = linearScale(values, { base: 0, target: 4 });
      const panel = barPanel(ctx, rows, {
        scale,
        base: 0,
        ref: { value: uniform, label: `uniform 1/${views.length} = ${ctx.format.num(uniform, 3)}`, colour: ctx.colours.token('--text-2') },
        axisTitle: 'Mean weight in the fusion (± SD over folds)',
      });

      const keys = markKeys(ctx, [
        ...lines.map((l) => ({ kind: 'swatch', colour: lineColour(ctx, R.lines().findIndex((x) => x.id === l.id)), label: l.label })),
        { kind: 'line', colour: ctx.colours.token('--text-2'), label: 'uniform weight' },
        { kind: 'err', label: '± SD over folds' },
      ]);
      // folds and seeds behind each line's mean, read from the data (not assumed)
      const nFolds = [...new Set(lines.map((l) => bySet[l.id]?.n_folds ?? bySet[l.id]?.folds?.length).filter(isNum))];
      const nSeeds = [...new Set(lines.map((l) => new Set((bySet[l.id]?.folds || []).map((f) => f.seed)).size))];
      const foldText = nFolds.length === 1 ? `${nFolds[0]} test folds${nSeeds.length === 1 && nSeeds[0] > 1 ? ` (${nSeeds[0]} seeds)` : ''}` : 'test folds';
      const notes = [
        el('div', { class: 'chx-note' },
          `Bars: mean weight per cell line over its ${foldText}; error bars: ± SD over those folds (not seeds). Right column: mean of the lines.`),
      ];
      if (att.notes?.weights) notes.push(el('div', { class: 'chx-note' }, clip(att.notes.weights, 400)));
      if (missing.length) notes.push(el('div', { class: 'chx-note' }, `No weights recorded for: ${missing.map((id) => R.model(id)?.label || id).join(', ')}.`));
      body.replaceChildren(keys || '', el('div', { class: 'chx-panels' }, panel), ...notes);
    }

    draw();
  },
});
