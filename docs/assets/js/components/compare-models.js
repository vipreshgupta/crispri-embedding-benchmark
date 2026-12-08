/**
 * `compare-models` block: two models knockdown by knockdown.
 *
 *   - type: compare-models
 *     title: Compare two models
 *     a: string_functional        default model A (URL ?a= wins)
 *     b: fusion_attention_knn     default model B (URL ?b= wins)
 *     metric: pds_cosine          default metric (URL ?metric= wins); any metric of knockdowns/<line>.json
 *     line: k562                  default cell line (URL ?line= wins)
 *
 * One dot per test knockdown (x = A, y = B, diagonal y = x), coloured by which model is better on it
 * (direction from metrics.yaml; ties = equal at the metric's shown decimals). Above: a summary strip and
 * warnings when the two sets have different seeds for the metric or used the Train Mean fallback for some
 * knockdowns (those are left out by default). Below: a histogram of the differences B - A.
 * Data: knockdowns/<line>.json (values, seeds, fallback).
 */
import { registerComponent } from '../core/registry.js';

/** Add the stylesheet of the gene pages once (shared with gene-explorer.js). */
function ensureCss() {
  if (document.getElementById('css-genes')) return;
  const link = document.createElement('link');
  link.id = 'css-genes';
  link.rel = 'stylesheet';
  link.href = new URL('../../css/components/genes.css', import.meta.url).href;
  document.head.append(link);
}
ensureCss();

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

const KIND_ORDER = ['baseline', 'reference', 'single', 'fusion', 'control'];
const KIND_LABELS = {
  baseline: 'Baselines',
  reference: 'References',
  single: 'Single embeddings',
  fusion: 'Fusion',
  control: 'Control runs',
};

registerComponent('compare-models', {
  async render(el, block, ctx) {
    const { ui, registry: r, format: f } = ctx;
    const h = ui.el;
    const bs = ctx.blockState;
    const params = ctx.router.params();
    const lineIds = r.lines().map((l) => l.id);

    const state = {
      line: [params.line, bs.line, block.line].find((l) => l && lineIds.includes(l)) || lineIds[0],
      a: params.a || bs.a || block.a,
      b: params.b || bs.b || block.b,
      metric: params.metric || bs.metric || block.metric,
      exclude: bs.exclude ?? true,
    };

    const toolbar = h('div', { class: 'ui-toolbar cm-toolbar' });
    const pair = h('div', { class: 'cm-pair' });
    const strip = h('div', { class: 'cm-strip' });
    const notes = h('div', { class: 'cm-notes' });
    const scatterEl = h('div', { class: 'cm-scatter' });
    const histEl = h('div', { class: 'cm-hist' });
    const legend = h('div');
    el.replaceChildren(toolbar, pair, strip, notes,
      h('div', { class: 'cm-plots' }, scatterEl, legend, h('p', { class: 'cm-hist-title' }, 'Differences B − A over the knockdowns'), histEl));

    let seq = 0;

    async function draw() {
      const mine = ++seq;
      const kd = await ctx.data.knockdowns(state.line);
      if (mine !== seq) return;

      // validate the choices against the file
      const sets = kd.sets.filter((s) => kd.values?.[s]);
      if (!sets.includes(state.a)) state.a = sets.includes(block.a) ? block.a : sets[0];
      if (!sets.includes(state.b)) state.b = sets.includes(block.b) ? block.b : sets[Math.min(1, sets.length - 1)];
      if (!kd.metrics.includes(state.metric)) state.metric = kd.metrics.includes(block.metric) ? block.metric : kd.metrics[0];
      Object.assign(bs, state);
      ctx.router.setParams({ a: state.a, b: state.b, metric: state.metric, line: state.line });

      drawToolbar(kd, sets);
      await drawAll(kd);
    }

    // ---- selectors ------------------------------------------------------------------------------

    function drawToolbar(kd, sets) {
      const setOptions = sets
        .map((id, i) => {
          const m = r.model(id);
          return { id, kind: m?.kind || 'other', order: m ? m.order : 1000 + i, label: m?.label ?? id };
        })
        .sort((x, y) => (KIND_ORDER.indexOf(x.kind) + 1 || 99) - (KIND_ORDER.indexOf(y.kind) + 1 || 99) || x.order - y.order)
        .map((x) => ({ value: x.id, label: x.label, group: KIND_LABELS[x.kind] || x.kind }));
      const metricOptions = kd.metrics.map((m) => ({ value: m, label: r.metric(m)?.label ?? m, group: r.metric(m)?.groupLabel || null }));

      const selA = ui.select({ label: 'Model A', options: setOptions, value: state.a, onChange: (v) => { state.a = v; draw(); } });
      const selB = ui.select({ label: 'Model B', options: setOptions, value: state.b, onChange: (v) => { state.b = v; draw(); } });
      const swap = ui.button({
        icon: 'arrow-right',
        title: 'Swap A and B',
        label: 'Swap',
        small: true,
        onClick: () => { [state.a, state.b] = [state.b, state.a]; draw(); },
      });
      swap.classList.add('cm-swap');
      const selM = ui.select({ label: 'Metric', options: metricOptions, value: state.metric, onChange: (v) => { state.metric = v; draw(); } });
      const lineSeg = ui.segmented({
        label: 'Cell line',
        options: lineIds.map((l) => ({ value: l, label: r.lineLabel(l) })),
        value: state.line,
        onChange: (v) => { state.line = v; draw(); },
      });
      const excl = ui.checkbox({
        label: 'Leave out Train Mean fallbacks',
        checked: state.exclude,
        onChange: (v) => { state.exclude = v; bs.exclude = v; drawAll(kd); },
      });
      ui.bind(excl, null, { title: 'Train Mean fallback', note: 'A model without an embedding for a gene predicts that knockdown with Train Mean. Leaving these knockdowns out compares the two models only where both used their own prediction.' });
      toolbar.replaceChildren(selA, swap, selB, selM, lineSeg, excl);
    }

    // ---- numbers, notes and plots --------------------------------------------------------------------

    async function drawAll(kd) {
      const { a, b, metric } = state;
      const md = r.metric(metric);
      const lower = md?.direction === 'lower';
      const digits = md?.digits ?? 3;
      const A = kd.values[a]?.[metric] || [];
      const B = kd.values[b]?.[metric] || [];
      const fbA = kd.fallback?.[a] || {};
      const fbB = kd.fallback?.[b] || {};
      const c = ctx.colours;
      const colA = c.mix(c.token('--cat-1'), c.token('--surface'), 0.12);
      const colB = c.mix(c.token('--cat-0'), c.token('--surface'), 0.12);
      const colTie = c.token('--muted');

      // classify every knockdown
      const pts = [];
      let missing = 0;
      let fallbackA = 0;
      let fallbackB = 0;
      let excluded = 0;
      kd.genes.forEach((gene, i) => {
        const va = A[i];
        const vb = B[i];
        if (!isNum(va) || !isNum(vb)) { missing += 1; return; }
        const inA = Boolean(fbA[gene]);
        const inB = Boolean(fbB[gene]);
        if (inA) fallbackA += 1;
        if (inB) fallbackB += 1;
        if ((inA || inB) && state.exclude) { excluded += 1; return; }
        const tie = va.toFixed(digits) === vb.toFixed(digits);
        const bBetter = !tie && (lower ? vb < va : vb > va);
        pts.push({ gene, i, va, vb, d: vb - va, cls: tie ? 'tie' : bBetter ? 'b' : 'a', fb: inA || inB, inA, inB });
      });

      // pair line: A and B badges in the plot colours (click for model details)
      const pinned = new Set(ctx.state.pinned);
      const chip = (id, letter, colour) => h('span', { class: 'cm-chip' },
        h('span', { class: 'cm-badge', style: { '--cm-c': colour } }, letter), ' ',
        ui.entity({ type: 'model', id }, r.label(id), { class: pinned.has(id) ? 'is-pinned' : null }));
      const metricTerm = ui.entity({ type: 'metric', id: metric }, md?.label ?? metric);
      pair.replaceChildren(chip(a, 'A', colA), h('span', {}, 'vs'), chip(b, 'B', colB),
        h('span', {}, '·'), metricTerm, h('span', {}, `· ${r.lineLabel(state.line)} · ${lower ? 'lower' : 'higher'} is better`));

      // summary strip
      const n = pts.length;
      const nB = pts.filter((p) => p.cls === 'b').length;
      const nA = pts.filter((p) => p.cls === 'a').length;
      const nTie = n - nA - nB;
      const mA = mean(pts.map((p) => p.va));
      const mB = mean(pts.map((p) => p.vb));
      const stat = (label, value, sub, tip) => {
        const node = h('div', { class: 'cm-stat' }, h('div', { class: 'cm-stat-label' }, label), h('div', { class: 'cm-stat-value' }, value), sub ? h('div', { class: 'cm-stat-sub' }, sub) : null);
        if (tip) ui.bind(node, null, tip);
        return node;
      };
      strip.replaceChildren(
        stat('Mean A', f.metric(metric, mA), r.label(a), { title: r.label(a), note: `Mean ${md?.label ?? metric} over the ${f.int(n)} knockdowns compared.` }),
        stat('Mean B', f.metric(metric, mB), r.label(b), { title: r.label(b), note: `Mean ${md?.label ?? metric} over the ${f.int(n)} knockdowns compared.` }),
        stat('Mean difference', isNum(mA) ? f.signed(mB - mA, digits) : f.dash, 'B − A', { title: 'Mean difference B − A', note: lower ? 'Lower is better here, so a negative difference favours B.' : 'Higher is better here, so a positive difference favours B.' }),
        stat('B better', n ? f.pct(nB / n, 0) : f.dash, `A better ${n ? f.pct(nA / n, 0) : f.dash} · ties ${f.int(nTie)}`,
          { title: 'Which model is better per knockdown', rows: [['B better', f.int(nB), { swatch: colB }], ['A better', f.int(nA), { swatch: colA }], ['Tie', f.int(nTie), { swatch: colTie }]], note: `A tie = equal at ${digits} decimals.` }),
        stat('Knockdowns', f.int(n), `of ${f.int(kd.genes.length)} in ${r.lineLabel(state.line)}`,
          { title: 'Knockdowns compared', rows: [['Compared', f.int(n)], ['No value in A or B', f.int(missing)], ['Left out (fallback)', f.int(excluded)]] }),
      );

      // notes
      const list = [];
      if (a === b) list.push(ui.note('A and B are the same model - every knockdown lies on the diagonal.', 'info'));
      const sA = kd.seeds?.[a]?.[metric] || [];
      const sB = kd.seeds?.[b]?.[metric] || [];
      const seedText = (s) => (s.length === 1 ? `seed ${s[0]} only` : `the mean of seeds ${s.join(', ')}`);
      if (sA.join() !== sB.join()) {
        list.push(ui.note([
          h('strong', {}, 'Different seeds. '),
          `For ${md?.label ?? metric}, A is ${seedText(sA)} and B is ${seedText(sB)}, so the two values of a knockdown are not like for like (a single seed is noisier).`,
        ], 'warn'));
      }
      if (fallbackA || fallbackB) {
        const parts = [];
        if (fallbackA) parts.push(`${f.int(fallbackA)} in A`);
        if (fallbackB) parts.push(`${f.int(fallbackB)} in B`);
        list.push(ui.note([
          h('strong', {}, 'Train Mean fallback. '),
          `Knockdowns predicted by Train Mean because the model has no embedding for the gene: ${parts.join(', ')}. `,
          state.exclude ? 'They are left out here.' : 'They are included and drawn as open circles.',
        ], state.exclude ? 'info' : 'warn'));
      }
      if (missing) list.push(ui.note(`${f.int(missing)} knockdowns have no ${md?.label ?? metric} value in A or B and are not shown.`, 'info'));
      notes.replaceChildren(...list);

      if (!n) {
        ctx.plotly.purge(scatterEl);
        ctx.plotly.purge(histEl);
        ui.empty(scatterEl, 'No knockdown has a value in both models.');
        histEl.replaceChildren();
        legend.replaceChildren();
        return;
      }
      // after an empty state the plots were purged and replaced by a message: clear it (never clear a live plot)
      if (scatterEl.querySelector('.ui-empty')) scatterEl.replaceChildren();

      // ---- scatter ----
      const all = pts.flatMap((p) => [p.va, p.vb]);
      let lo = Math.min(...all);
      let hi = Math.max(...all);
      const pad = (hi - lo || 1) * 0.04;
      lo -= pad;
      hi += pad;
      const groups = [
        { cls: 'b', name: 'B better', colour: colB },
        { cls: 'a', name: 'A better', colour: colA },
        { cls: 'tie', name: 'Tie', colour: colTie },
      ];
      const traces = groups.map((g) => {
        const ps = pts.filter((p) => p.cls === g.cls);
        return {
          type: 'scatter',
          mode: 'markers',
          name: g.name,
          x: ps.map((p) => p.va),
          y: ps.map((p) => p.vb),
          customdata: ps.map((p) => p.i),
          hoverinfo: 'none',
          marker: {
            size: 6,
            color: ps.map((p) => (p.fb ? 'rgba(0,0,0,0)' : c.alpha(g.colour, 0.72))),
            symbol: 'circle',
            line: { width: ps.map((p) => (p.fb ? 1.5 : 0)), color: g.colour },
          },
        };
      });
      const label = (id) => `${r.short(id)}`;
      const narrow = el.clientWidth < 560;
      const byIndex = new Map(pts.map((p) => [p.i, p]));
      await ctx.plotly.plot(scatterEl, traces, {
        showlegend: false,
        margin: { l: 56, r: 12, t: 10, b: 50 },
        xaxis: { range: [lo, hi], title: { text: `A · ${label(a)}` }, constrain: 'domain' },
        yaxis: { range: [lo, hi], title: { text: `B · ${label(b)}` }, scaleanchor: narrow ? undefined : 'x', scaleratio: 1 },
        shapes: [{ type: 'line', x0: lo, y0: lo, x1: hi, y1: hi, line: { color: c.token('--border-strong'), width: 1.2, dash: 'dash' }, layer: 'below' }],
        dragmode: narrow ? false : 'zoom',
      }, { displayModeBar: narrow ? false : 'hover' }).then(() => {
        scatterEl.on('plotly_hover', (ev) => {
          const p = byIndex.get(ev.points?.[0]?.customdata);
          if (!p) return;
          const fbNote = [p.inA && 'A', p.inB && 'B'].filter(Boolean);
          ctx.tooltip.show(ev.event, {
            title: p.gene,
            subtitle: `${md?.label ?? metric} · ${r.lineLabel(state.line)}`,
            rows: [
              [`A · ${r.label(a)}`, f.metric(metric, p.va), { swatch: colA }],
              [`B · ${r.label(b)}`, f.metric(metric, p.vb), { swatch: colB }],
              ['B − A', f.signed(p.d, digits), { strong: true }],
              ['Better', p.cls === 'tie' ? 'tie' : p.cls === 'b' ? 'B' : 'A'],
            ],
            note: fbNote.length ? `Train Mean fallback in ${fbNote.join(' and ')} (no embedding for this gene).` : null,
            hint: 'Click for details',
          });
        });
        scatterEl.on('plotly_unhover', () => ctx.tooltip.hide());
        scatterEl.on('plotly_click', (ev) => {
          const p = byIndex.get(ev.points?.[0]?.customdata);
          if (!p) return;
          ctx.tooltip.hide();
          ctx.details.open({ type: 'gene', gene: p.gene, line: state.line });
        });
      });

      legend.replaceChildren(ui.legend([
        { label: `B better (${f.int(nB)})`, colour: colB, kind: 'dot' },
        { label: `A better (${f.int(nA)})`, colour: colA, kind: 'dot' },
        { label: `Tie (${f.int(nTie)})`, colour: colTie, kind: 'dot' },
        { label: 'y = x', colour: c.token('--border-strong'), kind: 'dash' },
        ...(!state.exclude && excluded === 0 && (fallbackA || fallbackB) ? [{ label: 'Train Mean fallback', colour: 'transparent', kind: 'dot' }] : []),
      ], { class: 'cm-legend' }));
      const fbItem = legend.querySelectorAll('.ui-legend-item')[4];
      if (fbItem) fbItem.classList.add('gx-legend-hollow');

      // ---- histogram of differences ----
      const ds = pts.map((p) => p.d);
      const dMin = Math.min(...ds, 0);
      const dMax = Math.max(...ds, 0);
      const size = (dMax - dMin || 1) / 40;
      const xbins = { start: dMin - size / 2, end: dMax + size / 2, size };
      const hist = groups.map((g) => ({
        type: 'histogram',
        name: g.name,
        x: pts.filter((p) => p.cls === g.cls).map((p) => p.d),
        xbins,
        autobinx: false,
        marker: { color: c.alpha(g.colour, 0.8), line: { width: 0 } },
        hovertemplate: `${g.name}<br>B − A %{x}<br>%{y} knockdowns<extra></extra>`,
      }));
      const leftLabel = lower ? '← B better' : '← A better';
      const rightLabel = lower ? 'A better →' : 'B better →';
      await ctx.plotly.plot(histEl, hist, {
        barmode: 'stack',
        bargap: 0.04,
        showlegend: false,
        margin: { l: 56, r: 12, t: 22, b: 40 },
        xaxis: { title: { text: `B − A · ${md?.label ?? metric}` }, zeroline: false },
        yaxis: { title: { text: 'knockdowns' }, fixedrange: true },
        shapes: [{ type: 'line', x0: 0, x1: 0, yref: 'paper', y0: 0, y1: 1, line: { color: c.token('--text-2'), width: 1.2, dash: 'dot' } }],
        annotations: [
          { x: 0, xref: 'x', xanchor: 'right', y: 1.12, yref: 'paper', text: `${leftLabel}  `, showarrow: false, font: { size: 11.5, color: c.token('--muted') } },
          { x: 0, xref: 'x', xanchor: 'left', y: 1.12, yref: 'paper', text: `  ${rightLabel}`, showarrow: false, font: { size: 11.5, color: c.token('--muted') } },
        ],
        dragmode: false,
      }, { displayModeBar: false });
    }

    await draw();
  },
});
