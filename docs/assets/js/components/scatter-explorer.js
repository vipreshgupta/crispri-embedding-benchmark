/**
 * `scatter-explorer` block: the UMAP explorer of docs/data/spaces/<line>.json.
 *
 *   - type: scatter-explorer
 *     line: k562          # starting cell line (default: the first line with a spaces file)
 *     space: response     # starting space: response | a model id with alignment_space | fused_*
 *     colour: group       # group | strength | depmap | shared | score | cells
 *     groups: 8           # response groups coloured at the start: 3 | 8 | all (all with a clear GO theme)
 *
 * Every knockdown of the line that has all nine fusion embeddings is a point on the UMAP of one space.
 * Controls: line, space, colour (response group / response strength / DepMap effect / shared neighbours /
 * a model's per-knockdown score / number of cells), "Compare with real response" (two linked panels),
 * gene search (zooms to the gene and selects it), magnifier (Off / 2× / 3× / 5×, remembered in this browser:
 * a round lens above the pointer shows the area under it enlarged, with gene names; ctx.zoom.lens).
 * Hover a point: tooltip. Click: lines to its 10 nearest genes in the space, rings round its 10 nearest in
 * the real response, and the `gene` details panel (components/details-gene.js).
 * The view is mirrored in the URL (line, space, colour, gene, compare) so it can be shared.
 *
 * Drawing: one scattergl trace per panel holds the points (rebuilt only when line, space or colouring
 * change); the selection and the hover marker are layout shapes, so hovering never redraws the points.
 */
import { registerComponent } from '../core/registry.js';

// ---- stylesheet (once) ----------------------------------------------------------------------------

const CSS_HREF = new URL('../../css/components/scatter-explorer.css', import.meta.url).href;
function ensureCss() {
  if (document.querySelector('link[data-css="scatter-explorer"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = CSS_HREF;
  link.dataset.css = 'scatter-explorer';
  document.head.append(link);
}

// ---- fixed vocabulary -----------------------------------------------------------------------------

/** Labels of spaces that are not models (spaces.json carries raw view names for the single ones). */
const FIXED_SPACE_LABELS = {
  response: 'Real response',
  fused_concat: 'Concatenation',
  fused_cca: 'CCA (GCCA)',
  fused_procrustes: 'Procrustes onto STRING',
};

const SPACE_GROUPS = { response: 'Real response', single: 'Single embeddings', fusion: 'Fused spaces' };

/** The eight marker symbols (Plotly scattergl names) used with the eight group colours. */
const SYMBOLS = ['circle', 'square', 'diamond', 'triangle-up', 'triangle-down', 'cross', 'x', 'star'];

/** Colourings. `info` is shown when the colour scale is clicked. */
const COLOURINGS = [
  {
    value: 'group', label: 'Response group',
    info: 'Knockdowns grouped by their real response (k-means, 20 groups, on the L2-normalised responses). '
      + 'Each group is named after its most enriched GO Biological Process term. The tightest groups '
      + '(highest silhouette) with a clear GO theme and at least 10 knockdowns get a colour and a symbol; '
      + 'other groups are grey, groups without a clear GO theme light grey.',
  },
  {
    value: 'strength', label: 'Response strength',
    info: "**Response strength**: the length of the knockdown's delta vector (mean log-normalised expression of "
      + 'its cells minus that of the control cells, over the gene panel) with its expected sampling noise removed; '
      + '0 = no response above the noise. Colour by rank. Light: weak response, dark: strong response.',
  },
  {
    value: 'depmap', label: 'DepMap mean gene effect',
    info: "**DepMap mean gene effect**: the gene's mean knockout effect over the 1,178 DepMap cell lines. "
      + 'Below 0 (red): cells grow worse without the gene; around 0: no fitness effect. The scale is centred on 0.',
  },
  {
    value: 'shared', label: 'Shared neighbours with real response',
    info: '**Shared neighbours**: how many of the 10 nearest genes of a knockdown in the chosen space are also '
      + 'among its 10 nearest genes in the real response (cosine distance), from 0 to 10.',
  },
  { value: 'score', label: "A model's score", info: null },
  {
    value: 'cells', label: 'Number of cells',
    info: '**Number of cells** of the knockdown in the screen (log scale): knockdowns with few cells have '
      + 'noisier pseudobulks.',
  },
];

const GROUP_COUNTS = [
  { value: '3', label: '3' },
  { value: '8', label: '8' },
  { value: 'all', label: 'All with GO', title: 'Every group with a clear GO theme and at least 10 knockdowns' },
];

const MIN_GROUP_SIZE = 10;

/** Magnifier factors (ctx.zoom.lens); the choice is kept in the browser as `pref.lens`. */
const LENS_LEVELS = [
  { value: 'off', label: 'Off' },
  { value: '2', label: '2×' },
  { value: '3', label: '3×' },
  { value: '5', label: '5×' },
];
const LUT_STEPS = 64;

// ---- small helpers ------------------------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

/** Label of a space entry of spaces.json: models.yaml label for single embeddings. */
function spaceLabel(ctx, sp) {
  if (!sp) return '';
  if (FIXED_SPACE_LABELS[sp.id] && sp.kind !== 'single') return FIXED_SPACE_LABELS[sp.id];
  const m = ctx.registry.model(sp.id);
  if (m) return m.label;
  return sp.label || sp.id;
}

/** SVG of one marker symbol (for legends), drawn in `colour`. */
function symbolSvg(symbol, colour) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-6 -6 12 12');
  svg.setAttribute('class', 'sx-sym');
  svg.setAttribute('aria-hidden', 'true');
  let shape;
  const poly = (pts) => {
    const p = document.createElementNS(ns, 'polygon');
    p.setAttribute('points', pts);
    return p;
  };
  switch (symbol) {
    case 'square':
      shape = document.createElementNS(ns, 'rect');
      Object.entries({ x: -4.2, y: -4.2, width: 8.4, height: 8.4 }).forEach(([k, v]) => shape.setAttribute(k, v));
      break;
    case 'diamond': shape = poly('0,-5.6 5.6,0 0,5.6 -5.6,0'); break;
    case 'triangle-up': shape = poly('0,-5.2 5.4,4.4 -5.4,4.4'); break;
    case 'triangle-down': shape = poly('0,5.2 5.4,-4.4 -5.4,-4.4'); break;
    case 'cross': shape = poly('-1.7,-5.4 1.7,-5.4 1.7,-1.7 5.4,-1.7 5.4,1.7 1.7,1.7 1.7,5.4 -1.7,5.4 -1.7,1.7 -5.4,1.7 -5.4,-1.7 -1.7,-1.7'); break;
    case 'x':
      shape = poly('-1.7,-5.4 1.7,-5.4 1.7,-1.7 5.4,-1.7 5.4,1.7 1.7,1.7 1.7,5.4 -1.7,5.4 -1.7,1.7 -5.4,1.7 -5.4,-1.7 -1.7,-1.7');
      shape.setAttribute('transform', 'rotate(45)');
      break;
    case 'star': {
      const pts = [];
      for (let k = 0; k < 10; k += 1) {
        const r = k % 2 ? 2.4 : 5.8;
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        pts.push(`${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a) + 0.4).toFixed(2)}`);
      }
      shape = poly(pts.join(' '));
      break;
    }
    case 'ring':
      shape = document.createElementNS(ns, 'circle');
      shape.setAttribute('r', '4.3');
      shape.setAttribute('fill', 'none');
      shape.setAttribute('stroke', colour);
      shape.setAttribute('stroke-width', '1.8');
      svg.append(shape);
      return svg;
    case 'line':
      shape = document.createElementNS(ns, 'line');
      Object.entries({ x1: -6, y1: 3, x2: 6, y2: -3 }).forEach(([k, v]) => shape.setAttribute(k, v));
      shape.setAttribute('stroke', colour);
      shape.setAttribute('stroke-width', '1.6');
      svg.append(shape);
      return svg;
    default:
      shape = document.createElementNS(ns, 'circle');
      shape.setAttribute('r', '4.6');
  }
  shape.setAttribute('fill', colour);
  svg.append(shape);
  return svg;
}

// ---- data preparation ----------------------------------------------------------------------------

/** Per-file lookups computed once per spaces file. */
const prepared = new WeakMap();
function prepare(sp) {
  if (prepared.has(sp)) return prepared.get(sp);
  const n = sp.genes.length;
  const index = new Map(sp.genes.map((g, i) => [g, i]));
  // percentile rank of the response strength (0 = weakest, 100 = strongest)
  const order = [...Array(n).keys()].sort((a, b) => sp.strength[a] - sp.strength[b]);
  const strengthPct = new Array(n);
  order.forEach((gi, r) => { strengthPct[gi] = n > 1 ? Math.round((100 * r) / (n - 1)) : 100; });
  const groupById = new Map(sp.groups.map((g) => [g.id, g]));
  const out = { n, index, strengthPct, groupById, spaceById: new Map(sp.spaces.map((s) => [s.id, s])) };
  prepared.set(sp, out);
  return out;
}

// ---- the component --------------------------------------------------------------------------------

registerComponent('scatter-explorer', {
  rerenderOn: ['theme'], // pins only change labels: handled by update()

  update(el) {
    if (typeof el.__sxOnPinned === 'function') el.__sxOnPinned();
  },

  async render(root, block, ctx) {
    ensureCss();
    const { el } = ctx.ui;
    const r = ctx.registry;
    const Plotly = window.Plotly;
    if (!Plotly) throw new Error('Plotly is not loaded.');

    // lines that have a spaces file (all configured lines when there is no manifest to tell)
    const allLines = r.lines();
    const has = await Promise.all(allLines.map((l) => ctx.data.has(`spaces/${l.id}.json`)));
    const lines = allLines.filter((_, i) => has[i] !== false);
    if (!lines.length) {
      ctx.ui.empty(root, 'No UMAP data yet: run python -m build.sources.spaces.');
      return;
    }

    // ---- state: URL params > what the visitor chose before > block options ----
    const params = ctx.router.params();
    const mem = ctx.blockState;
    const pick = (key, fallback) => params[key] ?? mem[key] ?? block[key] ?? fallback;
    const st = {
      line: pick('line', lines[0].id),
      space: pick('space', 'response'),
      colour: pick('colour', 'group'),
      groups: String(mem.groups ?? block.groups ?? '8'),
      compare: params.compare !== undefined ? params.compare === '1' : Boolean(mem.compare ?? block.compare),
      gene: params.gene ?? mem.gene ?? null,
      isolate: null,
      scoreSet: mem.scoreSet ?? null,
      scoreMetric: mem.scoreMetric ?? 'pds_cosine',
    };
    if (!lines.some((l) => l.id === st.line)) st.line = lines[0].id;
    if (!COLOURINGS.some((c) => c.value === st.colour)) st.colour = 'group';
    if (!GROUP_COUNTS.some((g) => g.value === st.groups)) st.groups = '8';

    /** Remember the view and mirror it in the URL. */
    function persist() {
      Object.assign(mem, {
        line: st.line, space: st.space, colour: st.colour, groups: st.groups, compare: st.compare,
        gene: st.gene, scoreSet: st.scoreSet, scoreMetric: st.scoreMetric,
      });
      ctx.router.setParams({ line: st.line, space: st.space, colour: st.colour, gene: st.gene || null, compare: st.compare ? '1' : null });
    }

    // ---- skeleton ----
    const ctlLine = el('span');
    const ctlSpace = el('span');
    const ctlColour = el('span');
    const ctlSub = el('span', { class: 'sx-sub' });
    const controls = el('div', { class: 'sx-controls' }, ctlLine, ctlSpace, ctlColour, ctlSub);

    const search = ctx.ui.searchBox({
      placeholder: 'Find a gene…',
      label: 'Find a knockdown on the map',
      suggest: (q) => suggestGenes(q),
      onSubmit: (value) => findGene(value),
    });
    const compareBox = ctx.ui.checkbox({
      label: 'Compare with real response',
      checked: st.compare,
      onChange: (on) => {
        st.compare = on;
        persist();
        draw();
      },
    });
    const resetBtn = ctx.ui.button({ label: 'Reset view', icon: 'grid', small: true, kind: 'ghost', title: 'Zoom out to the whole map and show every group', onClick: () => resetView() });
    let lensLevel = String(ctx.state.get('pref.lens') ?? '3');
    if (!LENS_LEVELS.some((o) => o.value === lensLevel)) lensLevel = '3';
    const lensCtl = el('span', { class: 'sx-lens' },
      el('span', { class: 'sx-lens-label', 'aria-hidden': 'true' }, 'Magnifier'),
      ctx.ui.segmented({
        title: 'Magnifier: hover the map to see the area under the pointer enlarged, with gene names',
        options: LENS_LEVELS,
        value: lensLevel,
        onChange: (v) => {
          lensLevel = v;
          ctx.state.set('pref.lens', v);
        },
      }));
    const tools = el('div', { class: 'sx-tools' }, search, compareBox, lensCtl, el('span', { class: 'spacer' }), resetBtn);
    const msg = el('div', { class: 'sx-msg', 'aria-live': 'polite' });

    const legend = el('div', { class: 'sx-legend' });

    const makePanel = () => {
      const title = el('div', { class: 'sx-panel-title', hidden: true });
      const plot = el('div', { class: 'sx-plot', role: 'img' });
      const box = el('div', { class: 'sx-panel' }, title, plot);
      return { box, title, plot, space: null, bound: false, lastEvent: null, hover: null };
    };
    const panels = [makePanel(), makePanel()];
    const panelHost = el('div', { class: 'sx-panels' }, panels[0].box);

    const selBar = el('div', { class: 'sx-sel', hidden: true });
    const caption = el('p', { class: 'sx-caption' });

    const wrap = el('div', { class: 'sx' }, controls, tools, msg, legend, panelHost, selBar, caption);
    root.replaceChildren(wrap);
    ctx.ui.loading(legend, 'Loading the map…');

    // ---- data ----
    let sp = null;       // spaces/<line>.json
    let prep = null;     // lookups of sp
    let kd = null;       // knockdowns/<line>.json (only for the score colouring)
    let dataset = null;
    try {
      dataset = await ctx.data.dataset();
    } catch {
      dataset = null; // the caption then leaves out the total
    }

    async function loadLine() {
      sp = await ctx.data.spaces(st.line);
      prep = prepare(sp);
      if (!prep.spaceById.has(st.space)) st.space = 'response';
      if (st.gene && !prep.index.has(st.gene)) st.gene = null;
      kd = null;
      if (st.colour === 'score') await loadKnockdowns();
    }

    async function loadKnockdowns() {
      if (kd && kd.line === st.line) return kd;
      ctx.ui.loading(legend, 'Loading the per-knockdown scores…');
      kd = await ctx.data.knockdowns(st.line);
      return kd;
    }

    // ---- controls ----
    function buildControls() {
      ctlLine.replaceChildren(ctx.ui.select({
        label: 'Cell line',
        options: lines.map((l) => ({ value: l.id, label: l.label })),
        value: st.line,
        onChange: async (v) => {
          st.line = v;
          st.isolate = null;
          await guard(loadLine);
          buildControls();
          persist();
          draw();
        },
      }));
      const pinned = new Set(ctx.state.get('pinned') || []);
      const spaceOptions = sp.spaces.map((s) => {
        const kind = s.id === 'response' ? 'response' : s.kind;
        const label = spaceLabel(ctx, s);
        return { value: s.id, label: pinned.has(s.id) ? `${label} (pinned)` : label, group: SPACE_GROUPS[kind] || 'Other' };
      });
      ctlSpace.replaceChildren(ctx.ui.select({
        label: 'Space',
        options: spaceOptions,
        value: st.space,
        onChange: (v) => {
          st.space = v;
          persist();
          syncCompareBox();
          draw();
        },
      }));
      ctlColour.replaceChildren(ctx.ui.select({
        label: 'Colour by',
        options: COLOURINGS.map((c) => ({ value: c.value, label: c.label })),
        value: st.colour,
        onChange: async (v) => {
          st.colour = v;
          st.isolate = null;
          if (v === 'score') await guard(loadKnockdowns);
          persist();
          buildSub();
          draw();
        },
      }));
      buildSub();
      syncCompareBox();
    }

    /** The options that belong to a colouring (how many groups; model and metric). */
    function buildSub() {
      if (st.colour === 'group') {
        ctlSub.replaceChildren(ctx.ui.segmented({
          label: 'Groups coloured',
          options: GROUP_COUNTS,
          value: st.groups,
          onChange: (v) => {
            st.groups = v;
            st.isolate = null;
            persist();
            draw();
          },
        }));
      } else if (st.colour === 'score' && kd) {
        const pinned = ctx.state.get('pinned') || [];
        const sets = kd.sets.filter((id) => kd.values?.[id]);
        if (!st.scoreSet || !sets.includes(st.scoreSet)) st.scoreSet = pinned.find((id) => sets.includes(id)) || (sets.includes('best_single') ? 'best_single' : sets[0]);
        if (!kd.metrics.includes(st.scoreMetric)) st.scoreMetric = kd.metrics[0];
        const kindGroup = { single: 'Single embeddings', fusion: 'Fusions', baseline: 'Baselines', reference: 'References', control: 'Control runs' };
        const setOptions = sets.map((id) => {
          const m = r.model(id);
          const label = r.label(id);
          return { value: id, label: pinned.includes(id) ? `${label} (pinned)` : label, group: kindGroup[m?.kind] || 'Other' };
        }).sort((a, b) => Object.values(kindGroup).indexOf(a.group) - Object.values(kindGroup).indexOf(b.group));
        ctlSub.replaceChildren(
          ctx.ui.select({ label: 'Model', options: setOptions, value: st.scoreSet, onChange: (v) => { st.scoreSet = v; persist(); draw(); } }),
          ctx.ui.select({ label: 'Metric', options: kd.metrics.map((id) => ({ value: id, label: r.label(id) })), value: st.scoreMetric, onChange: (v) => { st.scoreMetric = v; persist(); draw(); } }),
        );
      } else {
        ctlSub.replaceChildren();
      }
    }

    function syncCompareBox() {
      const off = st.space === 'response';
      compareBox.input.disabled = off;
      compareBox.title = off ? 'Choose a space other than the real response to compare the two.' : 'Show this space and the real response side by side; hovering a gene highlights it in both.';
      compareBox.classList.toggle('is-disabled', off);
      compareBox.style.opacity = off ? '0.5' : '';
    }

    root.__sxOnPinned = () => {
      if (!sp || !root.isConnected) return;
      buildControls();
      if (st.colour === 'score') draw();
    };

    /** Run an async step; show a problem in the message line instead of breaking the block. */
    async function guard(fn) {
      try {
        msg.replaceChildren();
        await fn();
        return true;
      } catch (err) {
        console.error('[atlas] UMAP explorer:', err);
        msg.replaceChildren(ctx.ui.note(err.message || String(err), 'warn'));
        return false;
      }
    }

    // ---- colouring -----------------------------------------------------------------------------

    /** A colour look-up table from a colour function on [0, 1] (mixing is cheap but not free). */
    function lut(fn) {
      return Array.from({ length: LUT_STEPS }, (_, i) => fn(i / (LUT_STEPS - 1)));
    }

    /**
     * The colouring of the current view: per point colour and symbol (by gene index), the order in which
     * points are drawn (last on top), a tooltip row and a legend.
     */
    function colouring() {
      const n = prep.n;
      const C = ctx.colours;
      const na = C.token('--na');
      const fade = (c) => C.alpha(c, 0.13);
      const colours = new Array(n);
      const symbols = new Array(n).fill('circle');
      let rank = new Array(n).fill(0); // draw order key (higher = on top)
      const out = { colours, symbols, rank, row: null, legend: null };

      if (st.colour === 'group') {
        const eligible = sp.groups.filter((g) => g.go_clear && g.size >= MIN_GROUP_SIZE)
          .sort((a, b) => (b.silhouette ?? -Infinity) - (a.silhouette ?? -Infinity));
        const count = st.groups === 'all' ? eligible.length : Math.min(Number(st.groups), eligible.length);
        const style = new Map();
        eligible.slice(0, count).forEach((g, k) => {
          // eight colours x eight symbols; past eight groups the symbol shifts so every pair stays unique
          style.set(g.id, { colour: C.categorical(k % 8), symbol: SYMBOLS[(k + Math.floor(k / 8)) % 8], k });
        });
        const other = C.mix(C.token('--surface'), C.token('--muted'), 0.85);
        const noGo = C.mix(C.token('--surface'), C.token('--muted'), 0.4);
        const keyOf = (g) => (style.has(g.id) ? `g${g.id}` : g.go_clear ? 'other' : 'nogo');
        for (let i = 0; i < n; i += 1) {
          const g = prep.groupById.get(sp.group[i]);
          const s = g && style.get(g.id);
          let c = s ? s.colour : g?.go_clear ? other : noGo;
          if (s) symbols[i] = s.symbol;
          const key = g ? keyOf(g) : 'nogo';
          const isolated = st.isolate && st.isolate !== key;
          if (isolated) c = fade(c);
          colours[i] = c;
          rank[i] = isolated ? -1 : s ? 2 : g?.go_clear ? 1 : 0;
        }
        out.row = null; // the group is in the tooltip anyway
        out.legend = groupLegend(eligible, style, other, noGo, keyOf);
        return out;
      }

      // continuous colourings: values -> t in [0, 1] -> colour
      let values;
      let toT;
      let table;
      let ends;
      let caption;
      let fmt;
      let entity = null;
      let note = null;
      const valid = (arr) => arr.filter(isNum).sort((a, b) => a - b);

      if (st.colour === 'strength') {
        values = sp.strength;
        const v = valid(values);
        const lo = v[0];
        const hi = v[v.length - 1];
        toT = (x) => (x - lo) / (hi - lo || 1);
        table = lut((t) => C.sequential(0.12 + 0.88 * t));
        fmt = (x) => ctx.format.num(x, 2);
        ends = [`${fmt(lo)} weak`, `${fmt(hi)} strong`];
        caption = 'Response strength (log of the delta length)';
      } else if (st.colour === 'depmap') {
        values = sp.depmap_mean;
        const v = valid(values.map((x) => (isNum(x) ? Math.abs(x) : null)));
        const m = quantile(v, 0.98) || 1;
        toT = (x) => (clamp(x / m, -1, 1) + 1) / 2;
        // negative effects (essential genes) on the red side, positive on the blue side
        table = lut((t) => C.diverging(t * 2 - 1));
        fmt = (x) => ctx.format.signed(x, 2);
        ends = [`${fmt(-m)} essential`, `${fmt(m)}`];
        caption = 'DepMap mean gene effect, centred on 0 (values beyond the ends are clipped)';
      } else if (st.colour === 'shared') {
        values = sp.shared[st.space] || [];
        toT = (x) => x / (sp.k || 10);
        table = lut((t) => C.sequential(0.1 + 0.9 * t));
        fmt = (x) => `${x}/${sp.k || 10}`;
        ends = ['0 shared', `${sp.k || 10} shared`];
        caption = `Of the ${sp.k || 10} nearest genes in this space, how many are also nearest in the real response`;
        if (st.space === 'response') note = 'In the real response itself every gene shares all its neighbours; choose another space.';
      } else if (st.colour === 'cells') {
        values = sp.n_cells;
        const v = valid(values).map(Math.log10);
        const lo = v[0];
        const hi = v[v.length - 1];
        toT = (x) => (Math.log10(x) - lo) / (hi - lo || 1);
        table = lut((t) => C.sequential(0.12 + 0.88 * t));
        fmt = (x) => ctx.format.int(x);
        ends = [ctx.format.int(10 ** lo), ctx.format.int(10 ** hi)];
        caption = 'Cells of the knockdown in the screen (log scale)';
      } else {
        // a model's per-knockdown score
        const metric = r.metric(st.scoreMetric);
        const lower = metric?.direction === 'lower';
        values = sp.genes.map((g) => (kd ? kd.value(st.scoreSet, st.scoreMetric, g) : null));
        const v = valid(values);
        if (!v.length) {
          note = `${r.label(st.scoreSet)} has no ${r.label(st.scoreMetric)} values in ${r.lineLabel(st.line)}.`;
        }
        const lo = quantile(v, 0.02) ?? 0;
        const hi = quantile(v, 0.98) ?? 1;
        // t = 1 is always the better end: dark = better, whatever the metric's direction
        toT = (x) => {
          const t = (x - lo) / (hi - lo || 1);
          return lower ? 1 - t : t;
        };
        table = lut((t) => C.sequential(0.12 + 0.88 * t));
        fmt = (x) => ctx.format.metric(st.scoreMetric, x);
        ends = lower ? [`${fmt(hi)} worse`, `${fmt(lo)} better`] : [`${fmt(lo)} worse`, `${fmt(hi)} better`];
        const seeds = kd?.seeds?.[st.scoreSet]?.[st.scoreMetric];
        caption = `${r.label(st.scoreSet)} · ${r.label(st.scoreMetric)} per knockdown (${lower ? 'lower' : 'higher'} is better; mean over ${seeds ? ctx.format.seeds(seeds.length) : 'the seeds'}; 2nd to 98th percentile)`;
        entity = { type: 'metric', id: st.scoreMetric };
        const fb = kd?.fallback?.[st.scoreSet];
        const nFb = fb ? sp.genes.filter((g) => fb[g]).length : 0;
        if (nFb) note = `${nFb} of these knockdowns were predicted by the Train Mean fallback in at least one seed (the gene lacks this model's embedding).`;
      }

      rank = new Array(n);
      for (let i = 0; i < n; i += 1) {
        const x = values[i];
        if (!isNum(x)) {
          colours[i] = na;
          rank[i] = -2;
          continue;
        }
        const t = clamp(toT(x), 0, 1);
        colours[i] = table[Math.round(t * (LUT_STEPS - 1))];
        rank[i] = st.colour === 'depmap' ? Math.abs(t - 0.5) : t;
      }
      out.rank = rank;
      const label = COLOURINGS.find((c) => c.value === st.colour).label;
      out.row = (i) => [st.colour === 'score' ? `${r.label(st.scoreMetric)} (${r.short(st.scoreSet)})` : label, isNum(values[i]) ? fmt(values[i]) : 'no value'];
      out.legend = scaleLegend(table, ends, caption, entity, note, values.some((x) => !isNum(x)));
      return out;
    }

    /** Clickable legend of the coloured response groups (click isolates a group). */
    function groupLegend(eligible, style, other, noGo, keyOf) {
      const items = [];
      const sizeOf = (pred) => sp.groups.filter(pred).reduce((a, g) => a + g.size, 0);
      for (const g of eligible) {
        const s = style.get(g.id);
        if (!s) continue;
        items.push({ key: keyOf(g), label: g.name, n: g.size, colour: s.colour, symbol: s.symbol, group: g });
      }
      const nOther = sizeOf((g) => g.go_clear && !style.has(g.id));
      const nNoGo = sizeOf((g) => !g.go_clear);
      if (nOther) items.push({ key: 'other', label: style.size ? 'Other groups' : 'Groups with a GO theme', n: nOther, colour: other, symbol: 'circle' });
      if (nNoGo) items.push({ key: 'nogo', label: 'No clear GO theme', n: nNoGo, colour: noGo, symbol: 'circle' });

      const list = el('div', { class: 'sx-legend-items', role: 'group', 'aria-label': 'Response groups' });
      for (const it of items) {
        const on = st.isolate === it.key;
        const btn = el('button', {
          type: 'button',
          class: ['sx-leg', on && 'is-on', st.isolate && !on && 'is-faded'],
          'aria-pressed': String(on),
        }, symbolSvg(it.symbol, it.colour), el('span', { class: 'sx-leg-name' }, it.label), el('span', { class: 'sx-leg-n' }, String(it.n)));
        const tip = () => {
          const g = it.group;
          const rows = [['Knockdowns', ctx.format.int(it.n)]];
          if (g) {
            rows.push(['Silhouette', ctx.format.num(g.silhouette, 2)]);
            if (g.go_id) rows.push(['GO term', g.go_id]);
            if (isNum(g.go_overlap)) rows.push(['Genes in the term', ctx.format.int(g.go_overlap)]);
            if (isNum(g.go_p)) rows.push(['Enrichment p', g.go_p.toExponential(1).replace('-', '−')]);
          }
          return {
            title: it.label,
            colour: it.colour,
            subtitle: g ? `Response group ${g.id + 1} · ${r.lineLabel(st.line)}` : it.key === 'nogo' ? 'Groups whose genes share no clear GO term' : 'Groups not coloured at this setting',
            rows,
            hint: on ? 'Click to show every group again' : 'Click to show only this group',
          };
        };
        btn.addEventListener('mouseenter', (e) => ctx.tooltip.show(e, tip()));
        btn.addEventListener('mousemove', (e) => ctx.tooltip.move(e));
        btn.addEventListener('mouseleave', () => ctx.tooltip.hide());
        btn.addEventListener('focus', (e) => { if (btn.matches(':focus-visible')) ctx.tooltip.show(e, tip()); });
        btn.addEventListener('blur', () => ctx.tooltip.hide());
        btn.addEventListener('click', () => {
          ctx.tooltip.hide();
          st.isolate = on ? null : it.key;
          draw({ keepView: true });
        });
        list.append(btn);
      }
      const head = el('div', { class: 'sx-legend-head' },
        st.isolate ? 'Showing one group - click it again (or Reset view) to show all.' : 'Response groups, tightest first, named by their most enriched GO term · click one to show only it');
      return [head, list];
    }

    /** Legend of a continuous colouring: gradient bar with its two ends. */
    function scaleLegend(table, ends, caption, entity, note, hasMissing) {
      const stops = table.filter((_, i) => i % 8 === 0 || i === table.length - 1).map((c, i, a) => `${c} ${Math.round((100 * i) / (a.length - 1))}%`);
      const btn = el('button', { type: 'button', class: 'sx-scale' },
        el('span', { class: 'sx-scale-end' }, ends[0]),
        el('span', { class: 'sx-scale-bar', style: { background: `linear-gradient(90deg, ${stops.join(', ')})` } }),
        el('span', { class: 'sx-scale-end' }, ends[1]),
        el('span', { class: 'sx-scale-cap' }, caption));
      const info = COLOURINGS.find((c) => c.value === st.colour)?.info;
      const tip = () => ({ title: COLOURINGS.find((c) => c.value === st.colour).label, subtitle: caption, hint: 'Click for details' });
      btn.addEventListener('mouseenter', (e) => ctx.tooltip.show(e, tip()));
      btn.addEventListener('mousemove', (e) => ctx.tooltip.move(e));
      btn.addEventListener('mouseleave', () => ctx.tooltip.hide());
      btn.addEventListener('click', () => {
        ctx.tooltip.hide();
        if (entity) ctx.details.open(entity);
        else if (info) ctx.details.open({ type: 'html', title: COLOURINGS.find((c) => c.value === st.colour).label, kicker: 'Colour scale', markdown: info });
      });
      const parts = [btn];
      if (hasMissing) parts.push(el('span', { class: 'sx-na' }, ctx.ui.swatch(ctx.colours.token('--na'), 'dot'), 'no value'));
      const rowEl = el('div', { class: 'sx-legend-items' }, parts);
      return note ? [rowEl, ctx.ui.note(note, 'info')] : [rowEl];
    }

    // ---- plotting ---------------------------------------------------------------------------------

    const narrow = () => root.clientWidth < 560;

    function pointTrace(space, col) {
      const xy = sp.umap[space];
      const order = [...Array(prep.n).keys()].sort((a, b) => col.rank[a] - col.rank[b]);
      const C = ctx.colours;
      return {
        type: 'scattergl',
        mode: 'markers',
        x: order.map((i) => xy[i][0]),
        y: order.map((i) => xy[i][1]),
        customdata: order,
        hoverinfo: 'none',
        marker: {
          color: order.map((i) => col.colours[i]),
          symbol: order.map((i) => col.symbols[i]),
          size: narrow() ? 6 : 7.5,
          line: { width: 0.6, color: C.alpha(C.token('--surface'), 0.85) },
        },
        showlegend: false,
      };
    }

    /** Layout shapes and label of the selected gene in a panel showing `space`. */
    function selectionShapes(space, otherSpace) {
      if (!st.gene) return { shapes: [], annotations: [] };
      const i = prep.index.get(st.gene);
      if (i === undefined) return { shapes: [], annotations: [] };
      const xy = sp.umap[space];
      const C = ctx.colours;
      const lineCol = C.alpha(C.token('--text'), 0.6);
      const ringCol = C.token('--accent');
      const [x0, y0] = xy[i];
      const shapes = [];
      for (const j of sp.neighbours[space][i] || []) {
        shapes.push({ type: 'line', xref: 'x', yref: 'y', x0, y0, x1: xy[j][0], y1: xy[j][1], line: { color: lineCol, width: 1.3 }, layer: 'above' });
      }
      // rings only add information when they come from another space than the lines
      for (const j of otherSpace !== space ? sp.neighbours[otherSpace][i] || [] : []) {
        shapes.push(ring(xy[j][0], xy[j][1], 7, ringCol, 2));
      }
      shapes.push(ring(x0, y0, 9, C.token('--text'), 2.6));
      const annotations = [{
        x: x0, y: y0, xref: 'x', yref: 'y', text: `<b>${st.gene}</b>`, showarrow: true, arrowhead: 0, arrowwidth: 1,
        arrowcolor: C.token('--text-2'), ax: 0, ay: -30, font: { size: 12.5, color: C.token('--text') },
        bgcolor: C.alpha(C.token('--surface'), 0.9), bordercolor: C.token('--border-strong'), borderpad: 3,
      }];
      return { shapes, annotations };
    }

    function ring(x, y, radius, colour, width) {
      return {
        type: 'circle', xref: 'x', yref: 'y', xsizemode: 'pixel', ysizemode: 'pixel', xanchor: x, yanchor: y,
        x0: -radius, x1: radius, y0: -radius, y1: radius, line: { color: colour, width }, fillcolor: 'rgba(0,0,0,0)', layer: 'above',
      };
    }

    /** Spaces shown: [main] or [main, response]. */
    const shownSpaces = () => (st.compare && st.space !== 'response' ? [st.space, 'response'] : [st.space]);

    /** The other space whose neighbours are ringed in a panel. */
    const ringSpaceFor = (space) => (space === 'response' ? (st.compare && st.space !== 'response' ? st.space : 'response') : 'response');

    function panelOverlay(p) {
      const sel = selectionShapes(p.space, ringSpaceFor(p.space));
      const shapes = [...sel.shapes];
      if (p.hover !== null && p.hover !== undefined) {
        const [x, y] = sp.umap[p.space][p.hover];
        shapes.push(ring(x, y, 8, ctx.colours.token('--accent'), 2.4));
      }
      return { shapes, annotations: sel.annotations };
    }

    function relayoutOverlay(p) {
      if (!p.bound || !p.plot.isConnected) return;
      Plotly.relayout(p.plot, panelOverlay(p));
    }

    let drawToken = 0;
    async function draw({ keepView = false } = {}) {
      if (!sp) return;
      const mine = ++drawToken;
      const col = colouring();
      legend.replaceChildren(...col.legend);
      const spaces = shownSpaces();
      wrap.classList.toggle('is-compare', spaces.length > 1);
      panelHost.replaceChildren(...spaces.map((_, k) => panels[k].box));
      for (let k = spaces.length; k < panels.length; k += 1) {
        if (panels[k].bound) {
          ctx.plotly.purge(panels[k].plot);
          panels[k].bound = false;
        }
      }
      const C = ctx.colours;
      await Promise.all(spaces.map(async (space, k) => {
        const p = panels[k];
        p.space = space;
        p.hover = null;
        const label = spaceLabel(ctx, prep.spaceById.get(space));
        p.title.hidden = spaces.length < 2;
        p.title.replaceChildren(ctx.ui.link({ type: 'space', line: st.line, space }, label));
        p.plot.setAttribute('aria-label', `UMAP of ${label} in ${r.lineLabel(st.line)}: ${prep.n} knockdowns`);
        const overlay = panelOverlay(p);
        const axis = { showgrid: false, zeroline: false, showticklabels: false, ticks: '', showline: false, title: { text: '' } };
        await ctx.plotly.plot(p.plot, [pointTrace(space, col)], {
          margin: { l: 6, r: 6, t: 6, b: 6 },
          xaxis: axis,
          yaxis: axis,
          dragmode: narrow() ? 'pan' : 'zoom',
          // zoom survives a change of colour; a new line or space starts from the whole map
          uirevision: keepView ? `${st.line}|${space}|${k}` : `${st.line}|${space}|${k}|${st.colour}`,
          shapes: overlay.shapes,
          annotations: overlay.annotations,
          hoverlabel: ctx.plotly.hoverlabel(),
          plot_bgcolor: C.token('--surface'),
        }, { scrollZoom: false, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d', 'toggleSpikelines', 'hoverClosestCartesian', 'hoverCompareCartesian', 'toImage'] });
        if (mine !== drawToken) return;
        bindPanel(p, k);
      }));
      if (mine !== drawToken) return;
      renderSelection();
      renderCaption();
    }

    // ---- interaction ------------------------------------------------------------------------------------

    function tooltipFor(i, col, space) {
      const g = prep.groupById.get(sp.group[i]);
      const rows = [
        ['Response group', g ? (g.go_clear ? g.name : 'no clear GO theme') : '—'],
        ['Response strength', `${ordinal(prep.strengthPct[i])} percentile`],
      ];
      if (space !== 'response') rows.push([`Shared neighbours`, `${sp.shared[space][i]}/${sp.k || 10}`]);
      else if (st.compare && st.space !== 'response') rows.push([`Shared with ${spaceLabel(ctx, prep.spaceById.get(st.space))}`, `${sp.shared[st.space][i]}/${sp.k || 10}`]);
      if (col.row) rows.push(col.row(i));
      let note = null;
      if (st.gene && st.gene !== sp.genes[i]) {
        const s = prep.index.get(st.gene);
        const inSpace = (sp.neighbours[space][s] || []).includes(i);
        const inOther = (sp.neighbours[ringSpaceFor(space)][s] || []).includes(i);
        const where = [inSpace && 'this space', inOther && ringSpaceFor(space) !== space && (ringSpaceFor(space) === 'response' ? 'the real response' : spaceLabel(ctx, prep.spaceById.get(ringSpaceFor(space))))].filter(Boolean);
        if (where.length) note = `One of the 10 nearest genes of ${st.gene} in ${where.join(' and in ')}.`;
      }
      return { title: sp.genes[i], subtitle: `Knockdown in ${r.lineLabel(st.line)}`, rows, note, hint: 'Click for details' };
    }

    let currentColouring = null;
    function bindPanel(p, k) {
      currentColouring = null; // recomputed lazily for tooltips
      // magnifier: idempotent, so it is (re)attached after a purge of the panel too
      ctx.zoom.lens(p.plot, {
        magnification: () => (lensLevel === 'off' ? 0 : Number(lensLevel)),
        label: (i) => (sp ? sp.genes[i] : null),
        selected: () => (st.gene && prep?.index.has(st.gene) ? prep.index.get(st.gene) : null),
      });
      if (p.bound) return;
      p.bound = true;
      p.plot.addEventListener('mousemove', (e) => {
        p.lastEvent = e;
        ctx.tooltip.move(e);
      });
      p.plot.addEventListener('mouseleave', (e) => {
        // A press on the plot makes Plotly put a full-page drag cover over it, which fires mouseleave.
        // Relayouting the hover overlay then can drop Plotly's hover data before mouseup, so the click
        // opened nothing (intermittently). Only a real leave (no button pressed) clears the hover.
        if (e.buttons || e.relatedTarget?.classList?.contains('dragcover')) return;
        ctx.tooltip.hide();
        setHover(null);
      });
      p.plot.on('plotly_hover', (ev) => {
        const pt = ev?.points?.[0];
        if (!pt) return;
        const i = pt.customdata;
        if (!currentColouring) currentColouring = colouring();
        ctx.tooltip.show(ev.event || p.lastEvent || p.plot, tooltipFor(i, currentColouring, p.space));
        setHover(i);
      });
      p.plot.on('plotly_unhover', () => {
        ctx.tooltip.hide();
        setHover(null);
      });
      p.plot.on('plotly_click', (ev) => {
        const pt = ev?.points?.[0];
        if (!pt) return;
        selectGene(sp.genes[pt.customdata], { open: true });
      });
      p.plot.on('plotly_doubleclick', () => {
        if (st.isolate) {
          st.isolate = null;
          draw({ keepView: true });
        }
      });
      void k;
    }

    /** Hovering a gene marks it in every visible panel (linked views). */
    function setHover(i) {
      for (const p of panels) {
        if (!p.bound || !p.box.isConnected) continue;
        if (p.hover === i) continue;
        p.hover = i;
        relayoutOverlay(p);
      }
    }

    function selectGene(gene, { open = false, zoom = false } = {}) {
      st.gene = gene;
      persist();
      for (const p of panels) if (p.bound && p.box.isConnected) relayoutOverlay(p);
      if (zoom && gene) zoomTo(gene);
      renderSelection();
      if (open && gene) ctx.details.open({ type: 'gene', gene, line: st.line, space: st.space });
    }

    function zoomTo(gene) {
      const i = prep.index.get(gene);
      if (i === undefined) return;
      for (const p of panels) {
        if (!p.bound || !p.box.isConnected) continue;
        const pts = sp.umap[p.space];
        const xs = pts.map((q) => q[0]);
        const ys = pts.map((q) => q[1]);
        const w = (Math.max(...xs) - Math.min(...xs)) * 0.18;
        const h = (Math.max(...ys) - Math.min(...ys)) * 0.18;
        const [x, y] = pts[i];
        Plotly.relayout(p.plot, { 'xaxis.range': [x - w, x + w], 'yaxis.range': [y - h, y + h] });
      }
    }

    function resetView() {
      st.isolate = null;
      for (const p of panels) {
        if (p.bound && p.box.isConnected) Plotly.relayout(p.plot, { 'xaxis.autorange': true, 'yaxis.autorange': true });
      }
      draw({ keepView: true });
    }

    function suggestGenes(q) {
      if (!sp) return [];
      const Q = q.toUpperCase();
      const starts = [];
      const contains = [];
      for (const g of sp.genes) {
        const G = g.toUpperCase();
        if (G.startsWith(Q)) starts.push(g);
        else if (G.includes(Q)) contains.push(g);
      }
      return [...starts.sort(), ...contains.sort()].slice(0, 12).map((g) => {
        const grp = prep.groupById.get(sp.group[prep.index.get(g)]);
        return { value: g, label: g, hint: grp?.go_clear ? grp.name : '' };
      });
    }

    async function findGene(value) {
      const q = String(value || '').trim();
      if (!q) return;
      const hit = sp.genes.find((g) => g.toUpperCase() === q.toUpperCase());
      msg.replaceChildren();
      if (hit) {
        search.value = hit;
        selectGene(hit, { zoom: true });
        return;
      }
      // not on the map: say why, and still offer the knockdown's details when it exists
      let inLine = false;
      try {
        const k = await ctx.data.knockdowns(st.line);
        inLine = k.indexOf(q.toUpperCase()) >= 0 || k.indexOf(q) >= 0;
      } catch {
        inLine = false;
      }
      const gene = q.toUpperCase();
      msg.replaceChildren(ctx.ui.note(inLine
        ? [el('span', {}, `${gene} is a knockdown of ${r.lineLabel(st.line)} but not on the map: its gene lacks at least one of the nine embeddings. `), ctx.ui.link({ type: 'gene', gene, line: st.line, space: st.space }, 'Show its details')]
        : `No knockdown called “${q}” in ${r.lineLabel(st.line)}.`, 'info'));
    }

    /** The bar under the plot that explains the marks of the selected gene. */
    function renderSelection() {
      if (!st.gene || !prep.index.has(st.gene)) {
        selBar.hidden = true;
        selBar.replaceChildren();
        return;
      }
      const i = prep.index.get(st.gene);
      const C = ctx.colours;
      const main = st.space;
      const ringSpace = ringSpaceFor(main);
      const a = sp.neighbours[main][i] || [];
      const b = new Set(sp.neighbours[ringSpace][i] || []);
      const shared = a.filter((j) => b.has(j)).length;
      const mainLabel = spaceLabel(ctx, prep.spaceById.get(main));
      const ringLabel = ringSpace === 'response' ? 'the real response' : spaceLabel(ctx, prep.spaceById.get(ringSpace));
      selBar.hidden = false;
      const k = sp.k || 10;
      const parts = [
        el('span', {}, el('strong', {}, st.gene), ' selected'),
        el('span', { class: 'sx-sel-key' }, symbolSvg('line', C.alpha(C.token('--text'), 0.7)), `${k} nearest in ${main === 'response' ? 'the real response' : mainLabel}`),
      ];
      if (main !== ringSpace) {
        parts.push(
          el('span', { class: 'sx-sel-key' }, symbolSvg('ring', C.token('--accent')), `${k} nearest in ${ringLabel}`),
          el('span', {}, `${shared} of ${k} shared`),
        );
      }
      selBar.replaceChildren(
        ...parts,
        el('span', { class: 'spacer', style: { flex: '1' } }),
        ctx.ui.link({ type: 'gene', gene: st.gene, line: st.line, space: st.space }, 'Details'),
        ctx.ui.button({ label: 'Clear', small: true, kind: 'ghost', icon: 'x', onClick: () => { search.value = ''; selectGene(null); } }),
      );
    }

    function renderCaption() {
      const total = dataset?.lines?.[st.line]?.n_knockdowns;
      caption.replaceChildren(el('span', {},
        el('span', { class: 'num' }, ctx.format.int(prep.n)),
        total ? [' of N = ', el('span', { class: 'num' }, ctx.format.int(total))] : null,
        ` knockdowns of ${r.lineLabel(st.line)} shown: genes with all nine embeddings`,
        total ? ` (N = the line's benchmarked knockdowns).` : '.'));
    }

    // ---- start ----
    const ok = await guard(loadLine);
    if (!ok) {
      legend.replaceChildren();
      return;
    }
    buildControls();
    persist();
    await draw();
  },
});
