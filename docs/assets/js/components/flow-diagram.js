/**
 * `flow-diagram` block: a box-and-arrow diagram from docs/config/<src> (DEVELOPER.md, "diagrams").
 *
 *   - {type: flow-diagram, title: The pipeline, src: diagrams/pipeline.yaml}
 *
 * The YAML gives a grid (`columns`; each node has `col` and `row`), node `kind`s and `edges`:
 *   nodes: [{id, label, sub, col, row, kind, info (markdown)}]     kind: input | process | model | output |
 *                                                                  data | metric | note | done | planned
 *   edges: [{from, to, label}]
 *
 * Layout: the boxes sit in a CSS grid (so their text wraps naturally); the arrows are drawn in an SVG layer
 * on top, measured from the boxes and redrawn whenever the block changes size. Arrows run straight when two
 * boxes share a row or column, otherwise as a rounded elbow through the gap in front of the target box.
 * On narrow screens a diagram that is wider than tall is turned by 90° (columns become rows), so it reads
 * top to bottom; if it still does not fit it scrolls sideways inside the block.
 *
 * Hover (or keyboard focus on) a box: tooltip with its `info`, and its arrows are highlighted. Click or
 * Enter: the details panel with the full text.
 */
import { registerComponent } from '../core/registry.js';

// ---- shared stylesheet of this group of blocks (added once) ------------------------------------
const CSS_HREF = new URL('../../css/components/blocks.css', import.meta.url).href;
function blocksCss() {
  let link = document.querySelector('link[data-blocks-css]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS_HREF;
    link.dataset.blocksCss = '';
    link.ready = new Promise((resolve) => { link.onload = resolve; link.onerror = resolve; });
    document.head.append(link);
  }
  return link.ready || Promise.resolve();
}

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  return node;
};

/** Names of the node kinds in the legend. */
const KIND_LABELS = {
  input: 'Input',
  data: 'Data',
  process: 'Step',
  model: 'Model',
  output: 'Output',
  metric: 'Metric',
  note: 'Note',
  done: 'Done',
  planned: 'Planned',
};
const KINDS = Object.keys(KIND_LABELS);

// sizes (px) used to decide the layout; the boxes themselves are sized by CSS
const MIN_NODE = 104;        // narrowest box before a wide diagram is turned (or scrolls)
const MIN_NODE_COMPACT = 92; // narrowest box on small screens
const MAX_NODE = 300;        // diagrams with few columns do not stretch further than this per column
const GAP_LANE = 26;         // gap between boxes across the flow
const GAP_FLOW_MIN = 36;     // gap between boxes along the flow (arrows live here)
const GAP_FLOW_MAX = 80;

let measureCanvas = null;
/** Width of an edge label in px (canvas text metrics; close enough to place the label). */
function textWidth(text) {
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  const c = measureCanvas.getContext('2d');
  c.font = '500 11.5px Inter, system-ui, sans-serif';
  return c.measureText(String(text)).width;
}

/** Polyline with rounded corners as an SVG path. */
function roundedPath(points, radius = 9) {
  if (points.length < 2) return '';
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const l1 = Math.hypot(x1 - x0, y1 - y0);
    const l2 = Math.hypot(x2 - x1, y2 - y1);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 0.5) { d += ` L${x1},${y1}`; continue; }
    const ax = x1 - ((x1 - x0) / l1) * r;
    const ay = y1 - ((y1 - y0) / l1) * r;
    const bx = x1 + ((x2 - x1) / l2) * r;
    const by = y1 + ((y2 - y1) / l2) * r;
    d += ` L${ax},${ay} Q${x1},${y1} ${bx},${by}`;
  }
  const last = points[points.length - 1];
  return `${d} L${last[0]},${last[1]}`;
}

function parseSpec(spec, src) {
  const nodes = (spec?.nodes || []).filter((n) => n && n.id !== undefined).map((n) => ({
    ...n,
    id: String(n.id),
    col: Number.isFinite(Number(n.col)) ? Number(n.col) : 0,
    row: Number.isFinite(Number(n.row)) ? Number(n.row) : 0,
    kind: KINDS.includes(n.kind) ? n.kind : 'process',
  }));
  if (!nodes.length) throw new Error(`${src} has no nodes.`);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (spec.edges || []).filter((e) => e && ids.has(String(e.from)) && ids.has(String(e.to)))
    .map((e) => ({ ...e, from: String(e.from), to: String(e.to), label: e.label === undefined || e.label === null ? '' : String(e.label) }));
  const skipped = (spec.edges || []).length - edges.length;
  if (skipped) console.warn(`[atlas] ${src}: ${skipped} edge(s) point to unknown nodes and are not drawn.`);
  const cols = Math.max(Number(spec.columns) || 0, ...nodes.map((n) => n.col + 1));
  const rows = Math.max(...nodes.map((n) => n.row + 1));
  return { title: spec.title, nodes, edges, cols, rows };
}

registerComponent('flow-diagram', {
  rerenderOn: [], // colours come from CSS tokens; nothing depends on pins

  async render(el, block, ctx) {
    const { ui } = ctx;
    if (!block.src) throw new Error('flow-diagram needs `src`: a file under docs/config/, e.g. diagrams/pipeline.yaml.');
    const [, raw] = await Promise.all([blocksCss(), ctx.data.yaml(`config/${String(block.src).replace(/^\/+/, '')}`)]);
    const spec = parseSpec(raw, block.src);

    const root = ui.el('div', { class: 'fd', role: 'group', 'aria-label': spec.title || block.title || 'Diagram' });
    const scroller = ui.el('div', { class: 'bk-scroll fd-scroll' });
    const canvas = ui.el('div', { class: 'fd-canvas' });
    const layer = svg('svg', { class: 'fd-edges', 'aria-hidden': 'true' });
    scroller.append(canvas);
    root.append(scroller);

    // legend of the kinds used, plus a hint
    const used = KINDS.filter((k) => spec.nodes.some((n) => n.kind === k));
    root.append(ui.el('div', { class: 'bk-toolbar fd-legend' },
      ui.legend(used.map((k) => ({ label: KIND_LABELS[k], colour: `var(--fd-${k})` }))),
      ui.el('span', { class: 'fd-hint' }, 'Hover a box for its explanation · click to open it')));
    el.append(root);

    // ---- boxes ------------------------------------------------------------------------------------
    const boxes = new Map();
    const linked = new Map(spec.nodes.map((n) => [n.id, new Set([n.id])]));
    for (const e of spec.edges) { linked.get(e.from).add(e.to); linked.get(e.to).add(e.from); }
    let edgeNodes = [];

    const focus = (id) => {
      root.classList.toggle('is-focus', Boolean(id));
      for (const [nid, box] of boxes) box.classList.toggle('is-on', Boolean(id) && linked.get(id).has(nid));
      for (const g of edgeNodes) g.el.forEach((x) => x.classList.toggle('is-on', Boolean(id) && (g.edge.from === id || g.edge.to === id)));
    };

    for (const n of spec.nodes) {
      const box = ui.el('button', { type: 'button', class: ['fd-node', `fd-node--${n.kind}`], style: { '--k': `var(--fd-${n.kind})` } },
        ui.el('span', { class: 'fd-node-label' }, n.label ?? n.id),
        n.sub ? ui.el('span', { class: 'fd-node-sub' }, n.sub) : null);
      const info = n.info ? String(n.info).trim() : '';
      const entity = {
        type: 'html',
        kicker: spec.title || block.title || 'Diagram',
        title: n.label ?? n.id,
        subtitle: n.sub || '',
        markdown: info || '_No further explanation for this step._',
      };
      ui.bind(box, entity, () => {
        const note = info ? ctx.md.render(ui.el('div', { class: 'prose prose--sm' }), info) : null;
        return { title: n.label ?? n.id, subtitle: [KIND_LABELS[n.kind], n.sub].filter(Boolean).join(' · '), note, hint: 'Click for details' };
      });
      box.addEventListener('mouseenter', () => focus(n.id));
      box.addEventListener('mouseleave', () => focus(null));
      box.addEventListener('focus', () => focus(n.id));
      box.addEventListener('blur', () => focus(null));
      boxes.set(n.id, box);
    }

    // the longest label on an arrow between columns decides how wide the gaps along the flow are
    const colOf = (id) => spec.nodes.find((n) => n.id === id).col;
    const longest = Math.max(0, ...spec.edges.map((e) => (e.label && colOf(e.from) !== colOf(e.to) ? textWidth(e.label) : 0)));
    const gapFlow = Math.round(Math.min(GAP_FLOW_MAX, Math.max(GAP_FLOW_MIN, longest + 16)));

    // labelled arrows that run across the flow (same column) need a taller gap for their label
    const crossLabels = spec.edges.some((e) => e.label && colOf(e.from) === colOf(e.to));
    const crossLabelWidth = Math.max(0, ...spec.edges.map((e) => (e.label && colOf(e.from) === colOf(e.to) ? textWidth(e.label) : 0)));

    let mode = null; // 'flow-x' (columns left to right) | 'flow-y' (turned: columns top to bottom)

    /** Choose the orientation for the available width and place the boxes in the grid. */
    function layout() {
      const width = el.clientWidth || 800;
      const needX = spec.cols * MIN_NODE + (spec.cols - 1) * gapFlow;
      const needY = spec.rows * MIN_NODE_COMPACT + (spec.rows - 1) * GAP_LANE;
      let next = 'flow-x';
      if (width < needX && spec.rows < spec.cols) next = 'flow-y';
      // smaller type when the boxes get narrow (small screens, or many columns)
      const perBox = next === 'flow-x' ? (width - (spec.cols - 1) * gapFlow) / spec.cols : (width - (spec.rows - 1) * GAP_LANE) / spec.rows;
      const compact = width < 720 || perBox < 128;
      root.classList.toggle('fd--compact', compact);
      if (next === mode && canvas.childElementCount) return false;
      mode = next;
      const lanes = mode === 'flow-x' ? spec.rows : spec.cols;
      const tracks = mode === 'flow-x' ? spec.cols : spec.rows;
      const minNode = compact ? MIN_NODE_COMPACT : MIN_NODE;
      if (mode === 'flow-x') {
        canvas.style.gridTemplateColumns = `repeat(${spec.cols}, minmax(${minNode}px, 1fr))`;
        canvas.style.gridTemplateRows = `repeat(${spec.rows}, auto)`;
        canvas.style.setProperty('--fd-gap-x', `${gapFlow}px`);
        canvas.style.setProperty('--fd-gap-y', `${crossLabels ? 46 : compact ? 30 : 34}px`);
        canvas.style.minWidth = `${spec.cols * minNode + (spec.cols - 1) * gapFlow + 8}px`;
        canvas.style.maxWidth = `${spec.cols * MAX_NODE + (spec.cols - 1) * gapFlow}px`;
      } else {
        // turned: the lanes share the width; boxes may get as narrow as 70 px before the block scrolls
        // the gaps between lanes now carry the labels of arrows within a column
        const gapLane = Math.max(width < 480 ? 18 : GAP_LANE, crossLabelWidth ? Math.min(72, crossLabelWidth + 14) : 0);
        const minLane = 92; // narrower boxes would split words: the block scrolls sideways instead
        const lane = Math.max(minLane, Math.min(minNode, Math.floor((width - 8 - (spec.rows - 1) * gapLane) / spec.rows)));
        canvas.style.gridTemplateColumns = `repeat(${spec.rows}, minmax(${lane}px, 1fr))`;
        canvas.style.gridTemplateRows = `repeat(${spec.cols}, auto)`;
        canvas.style.setProperty('--fd-gap-x', `${gapLane}px`);
        canvas.style.setProperty('--fd-gap-y', '36px');
        canvas.style.minWidth = `${spec.rows * lane + (spec.rows - 1) * gapLane + 8}px`;
        canvas.style.maxWidth = '';
      }
      root.dataset.mode = mode;
      root.dataset.lanes = String(lanes);
      root.dataset.tracks = String(tracks);
      canvas.replaceChildren();
      for (const n of spec.nodes) {
        const box = boxes.get(n.id);
        const [c, r] = mode === 'flow-x' ? [n.col, n.row] : [n.row, n.col];
        box.style.gridColumn = String(c + 1);
        box.style.gridRow = String(r + 1);
        canvas.append(box);
      }
      canvas.append(layer);
      return true;
    }

    /** Measure the boxes and draw every arrow with its label. */
    function drawEdges() {
      const origin = canvas.getBoundingClientRect();
      if (!origin.width) return;
      layer.setAttribute('viewBox', `0 0 ${origin.width} ${origin.height}`);
      layer.replaceChildren();
      const markerId = `fd-arrow-${block.src}`.replace(/[^a-z0-9-]/gi, '-');
      const defs = svg('defs');
      for (const [suffix, cls] of [['', 'fd-arrow'], ['-on', 'fd-arrow fd-arrow-on']]) {
        const marker = svg('marker', { id: markerId + suffix, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse' });
        marker.setAttribute('markerWidth', '8');
        marker.setAttribute('markerHeight', '8');
        marker.append(svg('path', { d: 'M0,0.8 L10,5 L0,9.2 z', class: cls }));
        defs.append(marker);
      }
      layer.append(defs);
      const rect = (id) => {
        const r = boxes.get(id).getBoundingClientRect();
        return { l: r.left - origin.left, t: r.top - origin.top, r: r.right - origin.left, b: r.bottom - origin.top };
      };
      // in "flow space": f = along the flow, l = across it (x/y swap when the diagram is turned)
      const fx = mode === 'flow-x';
      const toF = (b) => (fx ? { f0: b.l, f1: b.r, l0: b.t, l1: b.b } : { f0: b.t, f1: b.b, l0: b.l, l1: b.r });
      const pt = (f, l) => (fx ? [f, l] : [l, f]);
      const gapAlong = parseFloat(getComputedStyle(canvas).getPropertyValue(fx ? 'column-gap' : 'row-gap')) || gapFlow;
      const labels = [];
      edgeNodes = [];

      for (const e of spec.edges) {
        const A = spec.nodes.find((n) => n.id === e.from);
        const B = spec.nodes.find((n) => n.id === e.to);
        const a = toF(rect(e.from));
        const b = toF(rect(e.to));
        const fa = A.col;
        const fb = B.col;
        const la = A.row;
        const lb = B.row;
        let points;
        let labelAt;
        let side = false;
        if (fa === fb) {
          // same column: straight across the flow
          const f = (Math.max(a.f0, b.f0) + Math.min(a.f1, b.f1)) / 2;
          const down = lb > la;
          points = [pt(f, down ? a.l1 : a.l0), pt(f, down ? b.l0 - 1 : b.l1 + 1)];
          side = true; // label beside the arrow, not on it
        } else if (la === lb) {
          // same row: straight along the flow
          const l = (Math.max(a.l0, b.l0) + Math.min(a.l1, b.l1)) / 2;
          const fwd = fb > fa;
          points = [pt(fwd ? a.f1 : a.f0, l), pt(fwd ? b.f0 - 1 : b.f1 + 1, l)];
        } else {
          // elbow through the gap in front of the target
          const fwd = fb > fa;
          const lMidA = (a.l0 + a.l1) / 2;
          const lMidB = (b.l0 + b.l1) / 2;
          const g = fwd ? b.f0 - gapAlong / 2 : b.f1 + gapAlong / 2;
          points = [pt(fwd ? a.f1 : a.f0, lMidA), pt(g, lMidA), pt(g, lMidB), pt(fwd ? b.f0 - 1 : b.f1 + 1, lMidB)];
          labelAt = [(points[1][0] + points[2][0]) / 2, (points[1][1] + points[2][1]) / 2];
        }
        if (!labelAt) labelAt = [(points[0][0] + points[points.length - 1][0]) / 2, (points[0][1] + points[points.length - 1][1]) / 2];
        const path = svg('path', { class: 'fd-edge', d: roundedPath(points), 'marker-end': `url(#${markerId})` });
        layer.append(path);
        const group = { edge: e, el: [path], path };
        if (e.label) {
          const g = svg('g', { class: 'fd-elabel' });
          const w = textWidth(e.label) + 10;
          // centred on the line; beside a vertical arrow (right of it) or above a horizontal one
          let [x, y] = labelAt;
          if (side && fx && x + w + 3 <= origin.width) x += w / 2 + 3; // right of the arrow (on it when there is no room)
          x = Math.max(w / 2, Math.min(origin.width - w / 2, x)); // never outside the diagram
          // turned: the label sits on the horizontal arrow itself (the lane gap is sized for it)
          g.append(svg('rect', { class: 'fd-label-bg', x: x - w / 2, y: y - 9, width: w, height: 18, rx: 5 }));
          const t = svg('text', { class: 'fd-label', x, y: y + 4, 'text-anchor': 'middle' });
          t.textContent = e.label;
          g.append(t);
          labels.push(g);
          group.el.push(g);
        }
        edgeNodes.push(group);
      }
      // labels above all lines
      for (const g of labels) layer.append(g);
      // highlighted arrows use the accent arrowhead
      for (const g of edgeNodes) {
        const obs = new MutationObserver(() => g.path.setAttribute('marker-end', `url(#${markerId}${g.path.classList.contains('is-on') ? '-on' : ''})`));
        obs.observe(g.path, { attributes: true, attributeFilter: ['class'] });
        ctx.onCleanup(() => obs.disconnect());
      }
    }

    layout();
    drawEdges();
    // redraw when the block (or the fonts) change size
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!el.isConnected) return;
        layout();
        drawEdges();
      });
    });
    ro.observe(el);
    ro.observe(canvas);
    ctx.onCleanup(() => { ro.disconnect(); cancelAnimationFrame(frame); });
    if (document.fonts?.ready) document.fonts.ready.then(() => { if (el.isConnected) drawEdges(); });
  },
});
