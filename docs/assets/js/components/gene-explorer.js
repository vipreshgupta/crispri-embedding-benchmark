/**
 * `gene-explorer` block: everything about one knockdown in one cell line.
 *
 *   - type: gene-explorer
 *     title: Gene explorer
 *     line: k562                 default cell line (URL ?line= wins)
 *     gene: AAAS                 optional default gene (URL ?gene= wins; else the first gene of the
 *                                response group with the clearest structure, i.e. the highest silhouette)
 *     metric: pds_cosine         optional default metric of the per-model chart
 *     spaces: [response, string_functional, depmap_1178, genept_scaled, best_fusion]
 *                                optional; the mini UMAPs. `best_fusion` = the fused space with the most
 *                                shared neighbours (alignment.json, mutual_knn) in the line
 *     compare_sets: [train_mean, best_single, string_functional]      optional; rows of "other lines"
 *     compare_metrics: [pds_cosine, delta_pearson, delta_mse]          optional; its columns
 *
 * Panels: (a) header card, (b) how each model did on this knockdown, (c) neighbourhood in a few spaces,
 * (d) the same gene in the other cell lines. Gene and line are kept in the URL (?gene=&line=).
 * Data: knockdowns/<line>.json, spaces/<line>.json, index.json, alignment.json, settings.json.
 */
import { registerComponent } from '../core/registry.js';

// ---- shared helpers -----------------------------------------------------------------------------

/** Add the stylesheet of the gene pages once (shared with compare-models.js). */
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

/** 1 -> '1st', 22 -> '22nd', 13 -> '13th' */
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

/** Round axis ticks covering [lo, hi]: {lo, hi, ticks}. */
function niceTicks(lo, hi, n = 5) {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const err = raw / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const start = Math.floor(lo / step + 1e-9) * step;
  const end = Math.ceil(hi / step - 1e-9) * step;
  const ticks = [];
  for (let t = start; t <= end + step / 2; t += step) ticks.push(Math.abs(t) < step / 1e6 ? 0 : t);
  return { lo: start, hi: end, ticks, step };
}

/** Decimals needed to show the ticks of a step. */
const tickDigits = (step) => Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9)));

/** 's1-f2' -> 'fold 2' */
const foldLabel = (f) => {
  const m = /f(\d+)$/.exec(String(f));
  return m ? `fold ${m[1]}` : String(f);
};

const KIND_ORDER = ['baseline', 'reference', 'single', 'fusion', 'control'];
const KIND_LABELS = {
  baseline: 'Baselines',
  reference: 'References',
  single: 'Single embeddings',
  fusion: 'Fusion',
  control: 'Control runs',
};

const DEFAULT_SPACES = ['response', 'string_functional', 'depmap_1178', 'genept_scaled', 'best_fusion'];
const DEFAULT_COMPARE_SETS = ['train_mean', 'best_single', 'string_functional'];
const DEFAULT_COMPARE_METRICS = ['pds_cosine', 'delta_pearson', 'delta_mse'];

// ---- the component ------------------------------------------------------------------------------

registerComponent('gene-explorer', {
  // Theme changes need a redraw (Plotly colours); pinned models only toggle classes (update below).
  rerenderOn: ['theme'],

  update(el, block, ctx) {
    if (el.__geneExplorer) el.__geneExplorer.applyPins();
  },

  async render(el, block, ctx) {
    const { ui, registry: r, format: f } = ctx;
    const h = ui.el;
    const bs = ctx.blockState;
    const params = ctx.router.params();

    ui.loading(el, 'Loading the knockdowns…');
    const index = await ctx.data.index();
    const geneLines = index.genes || {};
    const allGenes = Object.keys(geneLines).sort();
    const byUpper = new Map(allGenes.map((g) => [g.toUpperCase(), g]));
    const lineOrder = r.lines().map((l) => l.id);
    /** Lines of a gene in the site's line order. */
    const linesOf = (g) => {
      const ls = geneLines[g] || [];
      return [...lineOrder.filter((l) => ls.includes(l)), ...ls.filter((l) => !lineOrder.includes(l))];
    };

    // ---- state: URL first, then what the visitor chose before, then the block options ----
    const state = {
      gene: null,
      line: params.line || bs.line || block.line || lineOrder[0],
      metric: bs.metric || block.metric || null,
      sort: bs.sort || 'group',
    };
    const wanted = params.gene || bs.gene || block.gene || null;
    let notFound = null;
    if (wanted) {
      state.gene = byUpper.get(String(wanted).toUpperCase()) || null;
      if (!state.gene) notFound = String(wanted);
    }
    if (!state.gene) state.gene = await defaultGene(state.line);
    if (!linesOf(state.gene).includes(state.line)) state.line = linesOf(state.gene)[0];

    async function defaultGene(line) {
      // first gene of the response group whose genes cluster most clearly (highest silhouette)
      try {
        const sp = await ctx.data.spaces(line);
        const groups = (sp.groups || []).filter((g) => g.go_clear !== false);
        const best = groups.reduce((a, g) => (!a || g.silhouette > a.silhouette ? g : a), null);
        const i = best ? sp.group.findIndex((gid) => gid === best.id) : -1;
        if (i >= 0) return sp.genes[i];
      } catch {
        /* no spaces file: fall back to the knockdowns */
      }
      const kd = await ctx.data.knockdowns(line);
      return kd.genes[0];
    }

    // ---- static frame: toolbar + panels ----
    const message = h('div', { class: 'gx-message', role: 'status', 'aria-live': 'polite' });
    const search = ui.searchBox({
      placeholder: 'Search a gene, e.g. MED14',
      label: 'Search a knockdown by gene symbol',
      value: state.gene,
      limit: 12,
      suggest: (q) => {
        const Q = q.toUpperCase();
        const starts = [];
        const contains = [];
        for (const g of allGenes) {
          const G = g.toUpperCase();
          if (G.startsWith(Q)) starts.push(g);
          else if (G.includes(Q)) contains.push(g);
          if (starts.length >= 12) break;
        }
        return [...starts, ...contains].slice(0, 12).map((g) => ({
          value: g,
          label: g,
          hint: linesOf(g).map((l) => r.lineLabel(l)).join(' · '),
        }));
      },
      onSubmit: (value) => {
        const g = byUpper.get(String(value || '').trim().toUpperCase());
        if (!g) {
          message.textContent = value ? `No knockdown "${value}" in any cell line.` : '';
          return;
        }
        message.textContent = '';
        selectGene(g);
      },
    });
    search.classList.add('gx-search');
    const searchField = h('label', { class: 'ui-field gx-search-field' }, h('span', { class: 'ui-field-label' }, 'Knockdown'), search);
    const lineSlot = h('div', { class: 'gx-line-slot' });
    const recordBtn = ui.button({
      label: 'Full record',
      icon: 'gene',
      small: true,
      title: 'Open everything about this knockdown in the side panel',
      onClick: () => ctx.details.open({ type: 'gene', gene: state.gene, line: state.line }),
    });
    const toolbar = ui.toolbar(searchField, lineSlot, h('span', { class: 'spacer' }), recordBtn);

    const header = h('div', { class: 'gx-header' });
    const modelsBody = h('div', { class: 'gx-models' });
    const metricSlot = h('div', { class: 'gx-panel-tools' });
    const neighbourBody = h('div', { class: 'gx-neigh' });
    const linesBody = h('div', { class: 'gx-lines' });

    const panel = (title, intro, tools, body) => h('section', { class: 'gx-panel' },
      h('div', { class: 'gx-panel-head' },
        h('div', {}, h('h3', { class: 'gx-panel-title' }, title), intro ? h('p', { class: 'gx-panel-intro' }, intro) : null),
        tools),
      body);

    el.replaceChildren(
      toolbar,
      message,
      header,
      panel('How each model did on this knockdown',
        'One bar per model for this test knockdown (mean over the seeds that have the metric). The dashed line is Train Mean, which knows nothing about the gene.',
        metricSlot, modelsBody),
      panel('Neighbourhood',
        'Where the gene sits in the real response and in a few embeddings. The 10 nearest genes of each space are ringed; a filled ring is also one of the 10 nearest in the real response.',
        null, neighbourBody),
      panel('Same gene in other lines', null, null, linesBody),
    );
    if (notFound) message.textContent = `No knockdown "${notFound}" in any cell line - showing ${state.gene} instead.`;

    // things drawn per gene, kept for pin updates and cleanup
    let seq = 0;
    let rowsByModel = new Map();   // model id -> chart rows (panel b)
    let cellsByModel = new Map();  // model id -> table cells (panel d)
    const plots = new Set();
    const purgePlots = () => {
      for (const p of plots) {
        try { ctx.plotly.purge(p); } catch { /* gone */ }
      }
      plots.clear();
    };
    ctx.onCleanup(purgePlots);

    el.__geneExplorer = {
      applyPins() {
        const pinned = new Set(ctx.state.pinned);
        for (const map of [rowsByModel, cellsByModel]) {
          for (const [id, nodes] of map) for (const n of nodes) n.classList.toggle('is-pinned', pinned.has(id));
        }
      },
    };
    ctx.onCleanup(() => { delete el.__geneExplorer; });

    // optional files: settings (Best single's choice), alignment (best fused space)
    const settingsP = ctx.data.settings().catch(() => null);
    const alignmentP = ctx.data.alignment().catch(() => null);

    function remember() {
      Object.assign(bs, { gene: state.gene, line: state.line, metric: state.metric, sort: state.sort });
      ctx.router.setParams({ gene: state.gene, line: state.line });
    }

    function selectGene(g, line) {
      state.gene = g;
      const ls = linesOf(g);
      state.line = line && ls.includes(line) ? line : ls.includes(state.line) ? state.line : ls[0];
      search.value = g;
      show();
    }

    function drawLineSelector() {
      const ls = linesOf(state.gene);
      lineSlot.replaceChildren(ui.segmented({
        label: 'Cell line',
        options: ls.map((l) => ({ value: l, label: r.lineLabel(l), title: `${state.gene} in ${r.lineLabel(l)}` })),
        value: state.line,
        onChange: (v) => { state.line = v; show(); },
      }));
    }

    async function show() {
      const mine = ++seq;
      remember();
      drawLineSelector();
      ui.loading(header, `Loading ${state.gene}…`);
      const [kd, sp] = await Promise.all([
        ctx.data.knockdowns(state.line),
        ctx.data.spaces(state.line).catch(() => null),
      ]);
      if (mine !== seq) return;
      const gi = kd.indexOf(state.gene);
      if (gi < 0) {
        header.replaceChildren(ui.note(`${state.gene} is not a knockdown in ${r.lineLabel(state.line)}.`, 'warn'));
        modelsBody.replaceChildren();
        neighbourBody.replaceChildren();
        return;
      }
      const si = sp ? sp.genes.indexOf(state.gene) : -1;
      if (!state.metric || !kd.metrics.includes(state.metric)) state.metric = kd.metrics.includes('pds_cosine') ? 'pds_cosine' : kd.metrics[0];

      drawHeader(kd, gi, sp, si);
      drawMetricPicker(kd, gi);
      await drawModels(kd, gi, mine);
      if (mine !== seq) return;
      await drawNeighbours(sp, si, mine);
      if (mine !== seq) return;
      await drawOtherLines(mine);
    }

    // ---- (a) header card ----------------------------------------------------------------------

    function stat(label, value, sub, tooltip) {
      const node = h('div', { class: 'gx-stat' },
        h('div', { class: 'gx-stat-label' }, label),
        h('div', { class: 'gx-stat-value' }, value),
        sub ? h('div', { class: 'gx-stat-sub' }, sub) : null);
      if (tooltip) ui.bind(node, null, tooltip);
      return node;
    }

    function drawHeader(kd, gi, sp, si) {
      const line = state.line;
      const folds = kd.folds?.[state.gene] || [];
      const foldText = folds.map((fd) => {
        const m = /^s(\d+)/.exec(fd);
        return `seed ${m ? m[1] : '?'}: ${foldLabel(fd)}`;
      });
      let strength = null;
      let group = null;
      let depmap = null;
      if (sp && si >= 0) {
        const s = sp.strength?.[si];
        if (isNum(s)) {
          const below = sp.strength.filter((x) => isNum(x) && x < s).length;
          const n = sp.strength.filter(isNum).length;
          strength = { pct: Math.round((100 * below) / Math.max(1, n - 1)), value: s, n, raw: sp.strength_raw?.[si], noise: sp.strength_noise?.[si] };
        }
        const gid = sp.group?.[si];
        group = (sp.groups || []).find((g) => g.id === gid) || null;
        depmap = sp.depmap_mean?.[si];
      }
      const notInSet = 'Only for genes in the UMAP set (genes with all nine embeddings).';
      const title = h('div', { class: 'gx-title' },
        h('span', { class: 'gx-gene' }, state.gene),
        ui.entity({ type: 'line', line }, r.lineLabel(line), { class: 'gx-line-pill' }));
      header.replaceChildren(
        title,
        h('div', { class: 'gx-stats' },
          stat('Cells', f.int(kd.cells?.[gi]), 'in the screen'),
          stat('Test fold', foldText.length ? h('span', { class: 'gx-folds' }, foldText.map((t) => h('span', {}, t))) : f.dash,
            null, { title: 'Test fold per seed', note: 'In each split seed the knockdown is tested once, in one of the outer folds; every model is trained on the other folds.' }),
          stat('Response strength', strength ? `${ordinal(strength.pct)} percentile` : f.dash,
            strength ? `strength ${f.num(strength.value, 2)} above noise` : 'not in the UMAP set',
            strength
              ? { title: 'Response strength', rows: [['Strength (noise removed)', f.num(strength.value, 3)], ['Raw length', f.num(strength.raw, 3)], ['Noise level', f.num(strength.noise, 3)], ['Percentile', `${ordinal(strength.pct)} of ${f.int(strength.n)}`]], note: 'How strongly the knockdown changes the cells: the length of its delta with the expected sampling noise removed (0 = no response above the noise), ranked among the knockdowns of the UMAP set in this line.' }
              : { title: 'Response strength', note: notInSet }),
          stat('Response group',
            group ? (group.go_clear === false ? 'No clear GO theme' : group.name) : f.dash,
            group ? `group ${group.id} · ${f.int(group.size)} genes` : 'not in the UMAP set',
            group
              ? { title: group.go_clear === false ? 'No clear GO theme' : group.name, subtitle: `Response group ${group.id}`, rows: [['Genes', f.int(group.size)], ['Closest GO term', group.go_term], ['GO id', group.go_id], ['Silhouette', f.num(group.silhouette, 2)]], note: 'Groups are k-means clusters of the real responses, named by their most enriched GO Biological Process term.' }
              : { title: 'Response group', note: notInSet }),
          stat('DepMap gene effect', isNum(depmap) ? f.num(depmap, 2) : f.dash,
            isNum(depmap) ? 'mean over DepMap lines' : 'not in the UMAP set',
            { title: 'DepMap mean gene effect', note: isNum(depmap) ? 'Mean over the 1,178 DepMap cell lines of the CRISPR knockout gene effect, z-scored per line across genes; negative = more essential than the average gene of a line.' : notInSet }),
          stat('In UMAP set', si >= 0 ? 'Yes' : 'No', si >= 0 ? 'all nine embeddings' : 'an embedding is missing',
            { title: 'UMAP set', note: 'The neighbourhood views use only the genes that have all nine fusion embeddings.' }),
        ));
    }

    // ---- (b) how each model did ----------------------------------------------------------------

    function drawMetricPicker(kd) {
      const metricOpts = kd.metrics.map((m) => ({ value: m, label: r.metric(m)?.label ?? m, group: r.metric(m)?.groupLabel || null }));
      const metricSel = ui.select({
        label: 'Metric',
        options: metricOpts,
        value: state.metric,
        onChange: (v) => { state.metric = v; remember(); redrawModels(); },
      });
      const info = h('button', { type: 'button', class: 'icon-btn gx-info', 'aria-label': 'About this metric' }, ui.icon('info', 16));
      ui.bind(info, { type: 'metric', id: state.metric });
      const sortSeg = ui.segmented({
        label: 'Order',
        options: [{ value: 'group', label: 'By type' }, { value: 'value', label: 'By value' }],
        value: state.sort,
        onChange: (v) => { state.sort = v; remember(); redrawModels(); },
      });
      metricSlot.replaceChildren(h('div', { class: 'gx-metric' }, metricSel, info), sortSeg);
    }

    let lastModelArgs = null;
    function redrawModels() {
      if (lastModelArgs) {
        drawMetricPicker(lastModelArgs[0]);
        drawModels(...lastModelArgs);
      }
    }

    async function drawModels(kd, gi, mine) {
      lastModelArgs = [kd, gi, mine];
      const metric = state.metric;
      const md = r.metric(metric);
      const lower = md?.direction === 'lower';
      const settings = await settingsP;
      if (mine !== seq) return;

      // rows: every set of the knockdowns file, models.yaml order within the kinds
      const rows = kd.sets.map((id, order) => {
        const m = r.model(id);
        const arr = kd.values?.[id]?.[metric];
        const v = arr ? arr[gi] : null;
        return {
          id,
          order: m ? m.order : 1000 + order,
          kind: m?.kind || 'other',
          label: m?.label ?? id,
          short: m?.label ?? id, // rows always show the full label (UX review A6)
          colour: ctx.colours.model(id),
          value: isNum(v) ? v : null,
          seeds: kd.seeds?.[id]?.[metric] || [],
          fallback: kd.fallback?.[id]?.[state.gene] || null,
        };
      });
      const tm = rows.find((x) => x.id === 'train_mean');
      const tmValue = tm?.value ?? null;
      const values = rows.map((x) => x.value).filter(isNum);
      if (!values.length) {
        modelsBody.replaceChildren(ui.note([
          h('strong', {}, `No model has a ${md?.label ?? metric} value for ${state.gene} in ${r.lineLabel(state.line)}.`),
          md?.notes ? h('small', {}, ctx.md.text(md.notes).split(/(?<=\.)\s/).slice(0, 2).join(' ')) : null,
        ], 'info'));
        rowsByModel = new Map();
        return;
      }
      const ax = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4);
      const span = ax.hi - ax.lo || 1;
      const pos = (v) => ((v - ax.lo) / span) * 100;
      const zero = pos(0);
      const digits = tickDigits(ax.step);

      // best single's choice in this gene's test folds (settings.json)
      const folds = kd.folds?.[state.gene] || [];
      const chosen = (settings?.best_single?.[state.line] || []).filter((x) => folds.includes(x.fold));

      // order
      let ordered;
      if (state.sort === 'value') {
        ordered = [...rows].sort((a, b) => {
          if (a.value === null) return 1;
          if (b.value === null) return -1;
          return lower ? a.value - b.value : b.value - a.value;
        });
      } else {
        ordered = [...rows].sort((a, b) => {
          const ka = KIND_ORDER.indexOf(a.kind);
          const kb = KIND_ORDER.indexOf(b.kind);
          return (ka < 0 ? 99 : ka) - (kb < 0 ? 99 : kb) || a.order - b.order;
        });
      }

      const tmPos = isNum(tmValue) ? `${pos(tmValue)}%` : null;
      const chart = h('div', { class: 'gx-chart', role: 'list', style: tmPos ? { '--ref': tmPos } : null });
      // axis
      chart.append(h('div', { class: 'gx-axis', 'aria-hidden': 'true' },
        h('span'),
        h('div', { class: 'gx-axis-track' }, ax.ticks.map((t) => h('span', { class: 'gx-tick', style: { left: `${pos(t)}%` } }, f.num(t, digits)))),
        h('span')));

      rowsByModel = new Map();
      const pinned = new Set(ctx.state.pinned);
      let lastKind = null;
      for (const row of ordered) {
        if (state.sort === 'group' && row.kind !== lastKind) {
          chart.append(h('div', { class: 'gx-kind', role: 'presentation' }, KIND_LABELS[row.kind] || row.kind));
          lastKind = row.kind;
        }
        const single = row.seeds.length === 1;
        const isBest = row.id === 'best_single';
        const isTm = row.id === 'train_mean';
        let bar = null;
        let dot = null;
        if (row.value !== null) {
          const x = pos(row.value);
          bar = h('span', {
            class: ['gx-bar', row.fallback && 'is-fallback'],
            style: { left: `${Math.min(x, zero)}%`, width: `${Math.abs(x - zero)}%` },
          });
          dot = h('span', { class: ['gx-dot', single && 'is-single'], style: { left: `${x}%` } });
        }
        const node = h('div', {
          class: ['gx-row', isBest && 'is-best', isTm && 'is-tm', row.value === null && 'is-missing', pinned.has(row.id) && 'is-pinned'],
          role: 'listitem',
          style: { '--c': row.colour },
          'aria-label': `${row.label}: ${row.value === null ? 'no value' : f.metric(metric, row.value)}`,
        },
        h('span', { class: 'gx-label' }, h('span', { class: 'gx-sw' }), h('span', { class: 'gx-label-text', title: row.label }, row.label, ctx.ui.issueBadge ? ctx.ui.issueBadge(row.id) : null)),
        h('span', { class: 'gx-track' }, bar, dot, row.value === null ? h('span', { class: 'gx-none' }, 'no value') : null),
        h('span', { class: 'gx-val num' }, row.value === null ? f.dash : f.metric(metric, row.value),
          single && row.value !== null ? h('sup', { class: 'gx-seed', title: 'seed 0 only' }, '1') : null));

        ui.bind(node, { type: 'model', id: row.id }, () => {
          const tipRows = [
            [md?.label ?? metric, row.value === null ? 'no value' : f.metric(metric, row.value), { strong: true }],
          ];
          if (!isTm && isNum(tmValue) && row.value !== null) {
            tipRows.push(['Train Mean', f.metric(metric, tmValue), { swatch: ctx.colours.model('train_mean') }]);
            tipRows.push(['Difference', f.signed(row.value - tmValue, md?.digits ?? 3)]);
          }
          tipRows.push(['Seeds', row.seeds.length ? (single ? `seed ${row.seeds[0]} only` : `mean of ${row.seeds.length} seeds`) : f.dash]);
          if (isBest && chosen.length) {
            tipRows.push(['Picked', [...new Set(chosen.map((c) => r.label(c.chosen)))].join(', ')]);
          }
          const notes = [];
          if (row.fallback) notes.push(`No embedding for this gene - Train Mean used (seed${row.fallback.length > 1 ? 's' : ''} ${row.fallback.join(', ')}).`);
          if (isBest) notes.push('Best single: the embedding the training folds picked for this knockdown’s test fold.');
          return { title: row.label, subtitle: r.model(row.id)?.groupLabel || row.kind, colour: row.colour, rows: tipRows, note: notes.join(' ') || null };
        });
        chart.append(node);
        if (!rowsByModel.has(row.id)) rowsByModel.set(row.id, []);
        rowsByModel.get(row.id).push(node);
      }

      const tmColour = ctx.colours.model('train_mean');
      const legend = ui.legend([
        { label: lower ? 'Lower is better' : 'Higher is better', colour: 'transparent', kind: 'dot', tooltip: { title: md?.label ?? metric, note: lower ? 'For this metric a lower value is better.' : 'For this metric a higher value is better.' } },
        { label: 'Train Mean', colour: tmColour, kind: 'dash', entity: { type: 'model', id: 'train_mean' } },
        { label: 'Best single', colour: ctx.colours.model('best_single'), kind: 'square', entity: { type: 'model', id: 'best_single' } },
        { label: 'Train Mean fallback (no embedding)', colour: ctx.colours.token('--muted'), kind: 'hatch' },
        { label: 'mean of 3 seeds', colour: ctx.colours.token('--text-2'), kind: 'dot' },
        { label: 'seed 0 only (¹)', colour: 'transparent', kind: 'dot' },
      ], { class: 'gx-legend' });
      // the hollow-dot swatch is styled in genes.css
      legend.lastElementChild?.classList.add('gx-legend-hollow');
      legend.firstElementChild?.classList.add('gx-legend-dir');
      modelsBody.replaceChildren(chart, legend);
    }

    // ---- (c) neighbourhood -----------------------------------------------------------------------

    async function bestFusedSpace(sp) {
      const fused = sp.spaces.filter((s) => s.kind === 'fusion').map((s) => s.id);
      if (!fused.length) return null;
      const al = await alignmentP;
      const vals = new Map((al?.response || [])
        .filter((x) => x.line === state.line && x.metric === 'mutual_knn' && fused.includes(x.space))
        .map((x) => [x.space, x.value]));
      if (vals.size) return [...vals.entries()].sort((a, b) => b[1] - a[1])[0][0];
      // no alignment file: the fused space with most shared neighbours on average
      const avg = (id) => {
        const xs = sp.shared?.[id] || [];
        return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : -1;
      };
      return fused.sort((a, b) => avg(b) - avg(a))[0];
    }

    function spaceLabel(sp, id) {
      const s = sp.spaces.find((x) => x.id === id);
      if (r.model(id)) return r.label(id);
      return s?.label || id;
    }

    async function drawNeighbours(sp, si, mine) {
      purgePlots();
      if (!sp) {
        neighbourBody.replaceChildren(ui.note(`No UMAP data for ${r.lineLabel(state.line)}.`, 'info'));
        return;
      }
      if (si < 0) {
        neighbourBody.replaceChildren(ui.note([
          h('strong', {}, `${state.gene} is not in the UMAP set of ${r.lineLabel(state.line)}.`),
          h('small', {}, 'The neighbourhood views use only the genes that have all nine fusion embeddings; at least one of them has no vector for this gene.'),
        ], 'info'));
        return;
      }
      const best = await bestFusedSpace(sp);
      if (mine !== seq) return;
      const ids = (block.spaces || DEFAULT_SPACES)
        .map((id) => (id === 'best_fusion' ? best : id))
        .filter((id, i, a) => id && sp.umap?.[id] && a.indexOf(id) === i);

      const respN = new Set(sp.neighbours?.response?.[si] || []);
      const gid = sp.group?.[si];
      const groupName = (g) => {
        const grp = (sp.groups || []).find((x) => x.id === g);
        return grp ? (grp.go_clear === false ? 'no clear GO theme' : grp.name) : '';
      };

      const grid = h('div', { class: 'gx-umaps' });
      neighbourBody.replaceChildren(grid);
      const c = ctx.colours;
      const pointColour = c.mix(c.token('--surface'), c.token('--muted'), 0.45);
      const groupColour = c.mix(c.token('--surface'), c.token('--accent'), 0.55);
      const accent = c.token('--accent');
      const text2 = c.token('--text');
      const muted = c.token('--muted');

      for (const id of ids) {
        const xy = sp.umap[id];
        const neigh = sp.neighbours?.[id]?.[si] || [];
        const nset = new Set(neigh);
        const shared = id === 'response' ? null : sp.shared?.[id]?.[si];
        const isFused = sp.spaces.find((s) => s.id === id)?.kind === 'fusion';
        const titleBtn = h('button', { type: 'button', class: 'gx-umap-title' }, spaceLabel(sp, id),
          id === best && isFused ? h('span', { class: 'gx-tag' }, 'best fusion') : null);
        ui.bind(titleBtn, { type: 'space', line: state.line, space: id }, () => ({
          title: spaceLabel(sp, id),
          subtitle: `Space · ${r.lineLabel(state.line)}`,
          note: id === best && isFused ? 'The fused space that shares the most close neighbours with the real responses in this line.' : null,
        }));
        const sub = id === 'response'
          ? 'the real responses'
          : `${isNum(shared) ? shared : '?'} of ${sp.k || 10} neighbours shared`;
        const plotEl = h('div', { class: 'gx-umap-plot' });
        grid.append(h('figure', { class: 'gx-umap' },
          h('figcaption', {}, titleBtn, h('span', { class: 'gx-umap-sub' }, sub)), plotEl));

        // background: every other gene (same response group tinted); then neighbours; then the gene
        const bg = { x: [], y: [], c: [], i: [] };
        for (let j = 0; j < xy.length; j += 1) {
          if (j === si || nset.has(j) || !xy[j]) continue;
          bg.x.push(xy[j][0]); bg.y.push(xy[j][1]); bg.i.push(j);
          bg.c.push(sp.group?.[j] === gid ? groupColour : pointColour);
        }
        const ring = { x: [], y: [], i: [], fill: [] };
        for (const j of neigh) {
          if (!xy[j]) continue;
          ring.x.push(xy[j][0]); ring.y.push(xy[j][1]); ring.i.push(j);
          ring.fill.push(id !== 'response' && respN.has(j) ? accent : c.token('--surface'));
        }
        const traces = [
          { type: 'scatter', mode: 'markers', x: bg.x, y: bg.y, customdata: bg.i, hoverinfo: 'none', marker: { size: 4, color: bg.c } },
          { type: 'scatter', mode: 'markers', x: ring.x, y: ring.y, customdata: ring.i, hoverinfo: 'none', marker: { size: 8, color: ring.fill, line: { width: 1.6, color: text2 } } },
          { type: 'scatter', mode: 'markers', x: [xy[si][0]], y: [xy[si][1]], customdata: [si], hoverinfo: 'none', marker: { size: 13, color: accent, symbol: 'star', line: { width: 1.2, color: c.token('--surface') } } },
        ];
        const hidden = { visible: false, showgrid: false, zeroline: false, fixedrange: true };
        plots.add(plotEl);
        await ctx.plotly.plot(plotEl, traces, {
          margin: { l: 4, r: 4, t: 4, b: 4 },
          xaxis: hidden,
          yaxis: hidden,
          showlegend: false,
          dragmode: false,
          hovermode: 'closest',
          hoverdistance: 12,
        }, { displayModeBar: false, scrollZoom: false });
        if (mine !== seq) return;

        plotEl.on('plotly_hover', (ev) => {
          const p = ev.points?.[0];
          if (!p) return;
          const j = p.customdata;
          const g = sp.genes[j];
          const rows = [['Response group', groupName(sp.group?.[j]) || f.dash]];
          if (j !== si) {
            rows.push([`Near ${state.gene} here`, nset.has(j) ? 'yes (10 nearest)' : 'no']);
            rows.push([`Near ${state.gene} in the real response`, respN.has(j) ? 'yes' : 'no']);
          }
          ctx.tooltip.show(ev.event, {
            title: g,
            subtitle: `${spaceLabel(sp, id)} · ${r.lineLabel(state.line)}`,
            rows,
            hint: j === si ? 'The selected knockdown' : 'Click to explore this gene',
          });
          plotEl.style.cursor = j === si ? 'default' : 'pointer';
        });
        plotEl.on('plotly_unhover', () => { ctx.tooltip.hide(); plotEl.style.cursor = ''; });
        plotEl.on('plotly_click', (ev) => {
          const j = ev.points?.[0]?.customdata;
          if (j === undefined || j === si) return;
          ctx.tooltip.hide();
          selectGene(sp.genes[j], state.line);
          header.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      neighbourBody.append(ui.legend([
        { label: state.gene, colour: accent, kind: 'dot' },
        { label: '10 nearest in this space', colour: 'transparent', kind: 'dot' },
        { label: '…also nearest in the real response', colour: accent, kind: 'dot' },
        { label: 'same response group', colour: groupColour, kind: 'dot' },
        { label: 'other genes', colour: pointColour, kind: 'dot' },
      ], { class: 'gx-legend gx-umap-legend' }));
      neighbourBody.querySelectorAll('.gx-umap-legend .ui-legend-item')[1]?.classList.add('gx-legend-ring');
      neighbourBody.querySelectorAll('.gx-umap-legend .ui-legend-item')[2]?.classList.add('gx-legend-ring');
    }

    // ---- (d) same gene in other lines ------------------------------------------------------------

    async function drawOtherLines(mine) {
      const ls = linesOf(state.gene);
      const setIds = (block.compare_sets || DEFAULT_COMPARE_SETS).filter((id) => r.model(id));
      const metricIds = (block.compare_metrics || DEFAULT_COMPARE_METRICS).filter((id) => r.metric(id));
      ui.loading(linesBody, 'Loading the other cell lines…');
      const files = await Promise.all(ls.map((l) => ctx.data.knockdowns(l).catch(() => null)));
      if (mine !== seq) return;

      const intro = h('p', { class: 'gx-panel-intro gx-lines-intro' },
        ls.length > 1
          ? `${state.gene} was knocked down in ${ls.length} of ${lineOrder.length} cell lines. Bold = the best of the three models in that line. Hover a value for its seeds; click a model for its details.`
          : `${state.gene} was knocked down in ${r.lineLabel(ls[0])} only.`);
      const thead = h('thead', {}, h('tr', {},
        h('th', { scope: 'col' }, 'Line'),
        h('th', { scope: 'col' }, 'Model'),
        metricIds.map((m) => {
          const th = h('th', { scope: 'col', class: 'num' }, r.label(m));
          ui.bind(th, { type: 'metric', id: m });
          return th;
        })));
      const tbody = h('tbody');
      cellsByModel = new Map();
      const pinned = new Set(ctx.state.pinned);
      ls.forEach((l, li) => {
        const kd = files[li];
        const gi = kd ? kd.indexOf(state.gene) : -1;
        // best of the shown models in this line, per metric
        const best = {};
        for (const m of metricIds) {
          const lower = r.metric(m)?.direction === 'lower';
          const vals = setIds.map((s) => (gi >= 0 ? kd.values?.[s]?.[m]?.[gi] : null)).filter(isNum);
          best[m] = vals.length ? (lower ? Math.min(...vals) : Math.max(...vals)) : null;
        }
        setIds.forEach((s, k) => {
          const tr = h('tr', { class: [l === state.line && 'is-current', k === 0 && 'gx-line-start'] });
          if (k === 0) {
            const lineCell = h('th', { scope: 'rowgroup', rowspan: String(setIds.length), class: 'gx-line-cell' });
            if (l === state.line) {
              lineCell.append(h('span', { class: 'gx-line-name' }, r.lineLabel(l)), h('span', { class: 'gx-tag' }, 'shown'));
            } else {
              const btn = h('button', { type: 'button', class: 'link-btn gx-line-name' }, r.lineLabel(l));
              btn.addEventListener('click', () => {
                ctx.tooltip.hide();
                selectGene(state.gene, l);
                header.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              });
              ui.bind(btn, null, { title: `${state.gene} in ${r.lineLabel(l)}`, hint: 'Click to show this line above' });
              lineCell.append(btn);
            }
            tr.append(lineCell);
          }
          const modelCell = h('td', { class: ['gx-model-cell', pinned.has(s) && 'is-pinned'] },
            ui.entity({ type: 'model', id: s }, r.label(s)));
          if (!cellsByModel.has(s)) cellsByModel.set(s, []);
          cellsByModel.get(s).push(modelCell);
          tr.append(modelCell);
          for (const m of metricIds) {
            const v = gi >= 0 ? kd.values?.[s]?.[m]?.[gi] : null;
            const fb = gi >= 0 ? kd.fallback?.[s]?.[state.gene] : null;
            const seeds = kd?.seeds?.[s]?.[m] || [];
            const td = h('td', { class: ['num', isNum(v) && v === best[m] && 'is-best-val', fb && 'is-fallback'] },
              isNum(v) ? f.metric(m, v) : f.dash,
              fb ? h('span', { class: 'gx-fb-mark', 'aria-label': 'Train Mean fallback' }, '†') : null);
            ui.bind(td, { type: 'gene', gene: state.gene, line: l }, () => ({
              title: `${r.label(s)} · ${state.gene}`,
              subtitle: `${r.label(m)} · ${r.lineLabel(l)}`,
              colour: ctx.colours.model(s),
              rows: [
                ['Value', isNum(v) ? f.metric(m, v) : 'no value', { strong: true }],
                ['Seeds', seeds.length === 1 ? `seed ${seeds[0]} only` : seeds.length ? `mean of ${seeds.length} seeds` : f.dash],
              ],
              note: fb ? 'No embedding for this gene - Train Mean used.' : null,
            }));
            tr.append(td);
          }
          tbody.append(tr);
        });
      });
      const anyFallback = tbody.querySelector('.is-fallback');
      linesBody.replaceChildren(...[intro,
        h('div', { class: 'table-wrap gx-table-wrap' }, h('table', { class: 'ui-table gx-table' }, thead, tbody)),
        anyFallback ? h('p', { class: 'gx-foot' }, '† no embedding for this gene: the Train Mean prediction was used.') : null].filter(Boolean));
    }

    await show();
  },
});
