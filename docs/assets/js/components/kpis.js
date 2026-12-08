/**
 * `kpis` block: big-number cards.
 *
 *   - type: kpis
 *     items:
 *       - {label: "Best single · identity", set: best_single, metric: pds_cosine, line: all, compare: train_mean, gap: true}
 *
 * Each card: the title, the metric and what the value covers ("mean of 4 lines", or "K562 only" when a set
 * has fewer lines), the value (mean ± SD over split seeds), the difference to `compare` (paired by seed,
 * green when better, red when worse, by the metric's direction), with `gap: true` how far the value gets
 * from Train Mean (0%) to the Upper Bound (100%) as "X% of the way from Train Mean to the Upper Bound"
 * (Scores.gapInfo, the same numbers as the matrices' "Gap closed"), and small bars per cell line.
 * Hover for the numbers; click the card for the cell details, a mini bar for that line's cell.
 * A set without numbers yet shows "Not computed yet" instead of a value.
 */
import { registerComponent } from '../core/registry.js';
import {
  ensureChartCss, isNum, pairedDelta, isBetter, baselineOf, seedsText, knockdownsText, markPinned,
} from './bar-chart.js';

registerComponent('kpis', {
  rerenderOn: ['theme'],
  update(el, block, ctx, change) {
    markPinned(el, change.value);
  },

  async render(root, block, ctx) {
    await ensureChartCss();
    const { el } = ctx.ui;
    const R = ctx.registry;
    const items = Array.isArray(block.items) ? block.items : [];
    if (!items.length) throw new Error('kpis: the block needs `items` ([{label, set, metric, line, compare}]).');
    const scores = await ctx.data.scores();
    const pinned = new Set(ctx.state.get('pinned') || []);
    const allLines = R.lines();
    const grid = el('div', { class: 'kpi-grid' });

    for (const it of items) {
      const set = String(it.set || '');
      const metricId = String(it.metric || '');
      const line = it.line ? String(it.line) : 'all';
      const model = R.model(set);
      const metric = R.metric(metricId);
      const colour = ctx.colours.model(set);
      const label = it.label || `${model?.label || set} · ${metric?.label || metricId}`;
      const card = el('div', { class: ['kpi', pinned.has(set) && 'is-pinned'], dataset: { set }, style: { '--c': colour } });
      card.append(el('div', { class: 'kpi-label' }, label, ctx.ui.issueBadge ? ctx.ui.issueBadge(set) : null));

      const v = model && metric ? scores.value(set, line, metricId) : null;
      if (!v) {
        // not in scores.json (yet): say so instead of showing a number
        card.append(el('div', { class: 'kpi-missing' }, 'Not computed yet'));
        card.append(el('div', { class: 'kpi-meta' },
          metric ? ctx.ui.entity({ type: 'metric', id: metricId }, metric.label) : metricId,
          ` · ${R.lineLabel(line)}`));
        ctx.ui.bind(card, model ? { type: 'model', id: set } : null, {
          title: model?.label || set,
          subtitle: `${metric?.label || metricId} · ${R.lineLabel(line)}`,
          colour,
          note: !model ? `"${set}" is not in models.yaml.` : !metric ? `"${metricId}" is not in metrics.yaml.`
            : (scores.has(set, metricId) ? `No value for ${R.lineLabel(line)} yet.` : 'This number has not been computed yet; it appears here once the data build includes it.'),
        });
        grid.append(card);
        continue;
      }

      const fmt = (x) => ctx.format.metric(metricId, x);

      // what the number covers
      const covers = line === 'all'
        ? (v.lines.length < allLines.length
          ? (v.lines.length === 1 ? `${R.lineLabel(v.lines[0])} only` : `mean of ${v.lines.length} of ${allLines.length} lines`)
          : `mean of ${v.lines.length} lines`)
        : R.lineLabel(line);
      // what the number is, above the number (metric · lines · seeds)
      card.append(el('div', { class: 'kpi-meta' },
        ctx.ui.entity({ type: 'metric', id: metricId }, metric.label),
        ` · ${covers} · ${ctx.format.seeds(v.nSeeds)}`));
      card.append(el('div', { class: 'kpi-value' },
        el('span', { class: 'kpi-num' }, fmt(v.mean)),
        isNum(v.sd) ? el('span', { class: 'kpi-sd' }, `± ${fmt(v.sd)}`) : null));

      // difference to the comparison set, paired by seed
      let d = null;
      const cmp = it.compare ? R.model(String(it.compare)) : null;
      if (cmp) {
        d = pairedDelta(scores, set, cmp.id, metricId, line);
        if (d) {
          const flat = Math.abs(d.mean) < 10 ** -ctx.format.digits(metricId) / 2;
          const tone = flat ? 'flat' : isBetter(metric, d.mean) ? 'good' : 'bad';
          card.append(el('div', { class: `kpi-delta kpi-delta--${tone}` },
            el('strong', {}, ctx.format.signed(d.mean, ctx.format.digits(metricId))),
            el('span', {}, `vs ${cmp.label}`)));
        } else {
          card.append(el('div', { class: 'kpi-delta kpi-delta--flat' }, el('span', {}, `no value for ${cmp.label}`)));
        }
      }

      // how far from Train Mean (0%) to the Upper Bound (100%)
      let g = null;
      if (it.gap) {
        g = scores.gapInfo(set, metricId, line);
        if (g.value !== null) {
          const pct = Math.round(g.value * 100);
          const gapEl = el('div', { class: ['kpi-gap', g.value < 0 && 'is-neg'] },
            el('div', { class: 'kpi-gap-track' },
              el('span', { class: 'kpi-gap-fill', style: { width: `${Math.max(0, Math.min(100, g.value * 100)).toFixed(1)}%` } })),
            el('div', { class: 'kpi-gap-text' },
              el('strong', {}, `${pct < 0 ? ctx.format.minus : ''}${Math.abs(pct)}%`),
              pct < 0 ? ' below Train Mean' : ' of the way from Train Mean to the Upper Bound'));
          ctx.ui.bind(gapEl, null, {
            title: `${model.label} · gap closed`,
            subtitle: `${metric.label} · ${R.lineLabel(line)}`,
            colour,
            rows: [
              ['Gap closed', ctx.format.pct(g.value, 1), { strong: true }],
              [model.label, fmt(g.s)],
              ['Train Mean', fmt(g.tm), { swatch: ctx.colours.token('--tm') }],
              ['Upper Bound', fmt(g.ub), { swatch: ctx.colours.token('--ub') }],
              ['Lines used', g.lines.map((l) => R.lineLabel(l)).join(', ')],
            ],
            note: '(model − Train Mean) / (Upper Bound − Train Mean), from the means over the lines used: 0% = no better than Train Mean, 100% = as good as the data ceiling.',
          });
          gapEl.addEventListener('click', (e) => e.stopPropagation());
          card.append(gapEl);
        } else {
          const miss = el('div', { class: 'kpi-gap is-missing' }, el('div', { class: 'kpi-gap-text' }, 'Way to the Upper Bound: n/a'));
          ctx.ui.bind(miss, null, { title: 'Gap closed: n/a', subtitle: metric.label, note: g.reason });
          card.append(miss);
        }
      }

      // mini bars per line (from the metric's chance level, else 0, to the largest line value)
      const per = allLines.map((l) => ({ l, v: scores.value(set, l.id, metricId) }));
      const base = baselineOf(metric);
      const vals = per.filter((p) => p.v).map((p) => p.v.mean);
      const lo = Math.min(base, ...vals);
      const hi = Math.max(base, ...vals);
      const span = hi - lo || 1;
      const mini = el('div', { class: 'kpi-mini', 'aria-label': 'Per cell line' });
      for (const p of per) {
        const col = el('div', { class: 'kpi-mini-col' });
        const barWrap = el('div', { class: 'kpi-mini-bar-wrap' });
        if (p.v) {
          // bar height from the baseline; a value below the baseline is drawn as a sliver
          const h = Math.max(4, ((p.v.mean - lo) / span) * 100);
          barWrap.append(el('div', { class: 'kpi-mini-bar', style: { height: `${h}%` } }));
        } else {
          barWrap.append(el('div', { class: 'kpi-mini-na' }));
        }
        col.append(barWrap, el('div', { class: 'kpi-mini-lab' }, p.l.label));
        ctx.ui.bind(col, p.v ? { type: 'cell', set, metric: metricId, line: p.l.id } : null, {
          title: `${model.label} · ${p.l.label}`,
          subtitle: metric.label,
          colour,
          rows: p.v
            ? [['Mean ± SD', ctx.format.meanSd(p.v, metricId), { strong: true }], ['Seeds', seedsText(p.v)], ['Knockdowns', knockdownsText(ctx, p.v)]]
            : [['Value', 'none on this line']],
          hint: p.v ? 'Click for details' : null,
        });
        col.addEventListener('click', (e) => e.stopPropagation()); // its own details, not the card's
        mini.append(col);
      }
      card.append(mini);

      // the card: tooltip + cell details
      ctx.ui.bind(card, { type: 'cell', set, metric: metricId, line }, () => ({
        title: model.label,
        subtitle: `${metric.label} · ${line === 'all' ? covers : R.lineLabel(line)}`,
        colour,
        rows: [
          ['Mean ± SD', ctx.format.meanSd(v, metricId), { strong: true }],
          ['Seeds', `${seedsText(v)}${v.nSeeds === 1 ? ' (one seed, no SD)' : ''}`],
          ['Knockdowns', knockdownsText(ctx, v)],
          g && g.value !== null ? ['Gap closed', ctx.format.pct(g.value, 1)] : null,
          d ? [`Δ to ${cmp.label}`, `${ctx.format.signed(d.mean, ctx.format.digits(metricId))}${isNum(d.sd) ? ` ± ${fmt(d.sd)}` : ''}`] : null,
          d ? ['Paired on seeds', d.paired ? d.seeds.join(', ') : `not paired (${d.unpairedReason})`] : null,
          ['Better', metric.direction === 'lower' ? 'lower' : 'higher'],
        ],
      }));
      grid.append(card);
    }
    root.append(grid);
  },
});
