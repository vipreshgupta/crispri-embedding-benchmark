/**
 * Hover zoom (`ctx.zoom`): enlarge what is under the pointer.
 *
 *   ctx.zoom.table(table, {cells: 'td.hm-cell', scale: 1.6})
 *       Heatmap tables. Hovering (or keyboard-focusing) a cell shows an enlarged copy of it floating
 *       above the table, and highlights its row and column (the other cells fade). The cells and the
 *       header cells of one column share a `data-zc` attribute (any column key); the row is the cell's
 *       <tr>. Cells with .is-empty or .is-na are not enlarged. Call once per table; nothing else to do.
 *       While the enlarged cell is shown it is checked on every frame, without relying on scroll or hover
 *       events (browsers do not always send them): it follows its cell, moves to the cell now under the
 *       mouse, and closes when its cell is gone, off screen, no longer under the mouse (or, if the keyboard
 *       showed it, no longer focused).
 *
 *   ctx.zoom.lens(gd, {magnification, label, selected})
 *       Plotly scatter plots (scatter or scattergl). A round magnifier above the pointer shows the
 *       area round the pointer enlarged, with the names of the points in it; a dashed circle on the
 *       plot marks the area. Points, colours, symbols and line/circle shapes are read from the plot on
 *       every frame, so the lens follows every redraw, zoom and hover ring.
 *         magnification()        current factor; 1 or less = off
 *         label(customdata, k, trace)   name of a point, or null for none
 *         selected()             customdata of a point whose name is always shown first (or null)
 *       Returns {destroy()}; ctx.plotly.purge(gd) calls it.
 *
 * Only for a mouse or other fine pointer that can hover; nothing changes on touch screens. The floating
 * parts ignore the pointer (pointer-events: none), so hover, click and drag work exactly as before.
 * Styles: `.zoom-chip`, `.zoom-lens`, `.zoom-area` and `.zt` in assets/css/site.css.
 */

const canHover = () => !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const TAU = Math.PI * 2;

export function createZoom(ctx) {
  const token = (name) => ctx.colours.token(name);

  // ==============================================================================================
  // Tables: enlarged cell + row/column highlight
  // ==============================================================================================

  let chip = null;
  let chipFor = null; // {td, scale} of the cell the chip shows
  let chipBox = ''; // the last size and position written to the chip

  function chipEl() {
    if (!chip || !chip.isConnected) {
      chip = document.createElement('div');
      chip.className = 'zoom-chip';
      chip.setAttribute('aria-hidden', 'true');
      chip.hidden = true;
      document.body.append(chip);
    }
    return chip;
  }

  function placeChip() {
    if (!chipFor) return;
    const { td, scale } = chipFor;
    if (!td.isConnected) {
      hideChip();
      return;
    }
    const c = chipEl();
    const cs = getComputedStyle(td);
    const r = td.getBoundingClientRect();
    const bl = parseFloat(cs.borderLeftWidth) || 0;
    const br = parseFloat(cs.borderRightWidth) || 0;
    const bt = parseFloat(cs.borderTopWidth) || 0;
    const bb = parseFloat(cs.borderBottomWidth) || 0;
    // the coloured part of the cell (its padding box)
    const x = r.left + bl;
    const y = r.top + bt;
    const w = Math.max(1, r.width - bl - br);
    const h = Math.max(1, r.height - bt - bb);
    const W = Math.max(w * scale, w + 26);
    const H = Math.max(h * scale, h + 16);
    const left = clamp(x + w / 2 - W / 2, 4, window.innerWidth - W - 4);
    const top = clamp(y + h / 2 - H / 2, 4, window.innerHeight - H - 4);
    const box = `${W}|${H}|${Math.round(left)}|${Math.round(top)}`;
    if (box === chipBox) return;
    chipBox = box;
    c.style.width = `${W}px`;
    c.style.height = `${H}px`;
    c.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  function showChip(td, scale) {
    const c = chipEl();
    const cs = getComputedStyle(td);
    const bg = cs.backgroundColor;
    const transparent = !bg || bg === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(bg);
    c.textContent = td.textContent.trim();
    c.style.background = transparent ? token('--surface') : bg;
    c.style.color = cs.color;
    c.style.fontFamily = cs.fontFamily;
    c.style.fontStyle = cs.fontStyle;
    c.style.fontSize = `${Math.round((parseFloat(cs.fontSize) || 12) * Math.min(scale, 1.7) * 10) / 10}px`;
    const fresh = c.hidden;
    chipFor = { td, scale };
    chipBox = '';
    placeChip();
    startWatch();
    if (fresh) {
      c.classList.remove('is-in');
      c.hidden = false;
      void c.offsetWidth; // restart the pop-in animation
      c.classList.add('is-in');
    }
  }

  function hideChip() {
    chipFor = null;
    chipBox = '';
    stopWatch();
    if (chip) chip.hidden = true;
  }

  // the frame-by-frame check of the shown enlarged cell (see the header)
  let watchId = 0;
  function watch() {
    watchId = 0;
    if (!activeTable || !chipFor) return;
    activeTable.recheck();
    if (activeTable && chipFor && !watchId) watchId = requestAnimationFrame(watch);
  }
  function startWatch() {
    if (!watchId) watchId = requestAnimationFrame(watch);
  }
  function stopWatch() {
    if (watchId) cancelAnimationFrame(watchId);
    watchId = 0;
  }

  // one table is active at a time
  let activeTable = null;
  let lastPointer = null; // the mouse's last position (viewport), for the frame-by-frame check

  function table(tbl, { cells = 'td', scale = 1.6 } = {}) {
    if (!tbl) return null;
    if (tbl.__zoom) return tbl.__zoom;
    tbl.classList.add('zt');
    let active = null;
    let via = null; // 'pointer' or 'focus': what showed the enlarged cell
    let marked = [];

    const zoomable = (td) => td && tbl.contains(td) && td.matches(cells)
      && !td.classList.contains('is-empty') && !td.classList.contains('is-na') && td.textContent.trim() !== '';

    function unmark() {
      for (const n of marked) n.classList.remove('is-zcol', 'is-zrow', 'is-zoomed');
      marked = [];
    }

    function clear() {
      if (!active) return;
      unmark();
      active = null;
      tbl.classList.remove('is-zooming');
      if (activeTable === api) activeTable = null;
      hideChip();
    }

    function activate(td, how = 'pointer') {
      via = how;
      if (td === active) return;
      if (activeTable && activeTable !== api) activeTable.clear();
      activeTable = api;
      unmark();
      active = td;
      const tr = td.parentElement;
      tr.classList.add('is-zrow');
      td.classList.add('is-zoomed');
      marked.push(tr, td);
      const key = td.dataset.zc;
      if (key !== undefined) {
        for (const n of tbl.querySelectorAll(`[data-zc="${CSS.escape(key)}"]`)) {
          n.classList.add('is-zcol');
          marked.push(n);
        }
      }
      tbl.classList.add('is-zooming');
      showChip(td, scale);
    }

    const onOver = (e) => {
      if ((e.pointerType && e.pointerType !== 'mouse') || !canHover()) return;
      lastPointer = { x: e.clientX, y: e.clientY };
      const td = e.target.closest?.(cells);
      if (zoomable(td)) activate(td);
      else clear();
    };
    const onFocusIn = (e) => {
      const td = e.target.closest?.(cells);
      if (zoomable(td) && td.matches(':focus-visible')) activate(td, 'focus');
    };
    const onFocusOut = (e) => {
      if (!tbl.contains(e.relatedTarget)) clear();
    };
    tbl.addEventListener('pointerover', onOver);
    tbl.addEventListener('pointerleave', clear);
    tbl.addEventListener('focusin', onFocusIn);
    tbl.addEventListener('focusout', onFocusOut);

    const api = {
      clear,
      owns: (node) => tbl.contains(node),
      /** The frame-by-frame check (also run on scroll and resize): its cell gone or off screen -> close;
       *  shown by the mouse and another cell (or none) is now under the mouse -> follow it (or close);
       *  shown by the keyboard and the cell lost the focus -> close; otherwise follow the cell. */
      recheck() {
        if (!active) return;
        const r = active.getBoundingClientRect();
        if (!active.isConnected || r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) {
          clear();
          return;
        }
        if (via === 'pointer') {
          if (lastPointer) {
            const hit = document.elementFromPoint(lastPointer.x, lastPointer.y);
            const td = hit && hit.closest ? hit.closest(cells) : null;
            if (td !== active) {
              if (zoomable(td)) activate(td);
              else clear();
              return;
            }
          }
        } else if (!active.contains(document.activeElement)) {
          clear();
          return;
        }
        placeChip();
      },
      destroy() {
        clear();
        tbl.removeEventListener('pointerover', onOver);
        tbl.removeEventListener('pointerleave', clear);
        tbl.removeEventListener('focusin', onFocusIn);
        tbl.removeEventListener('focusout', onFocusOut);
        tbl.classList.remove('zt');
        delete tbl.__zoom;
      },
    };
    tbl.__zoom = api;
    return api;
  }

  // ==============================================================================================
  // Plotly scatter plots: magnifier lens
  // ==============================================================================================

  let lensBox = null;
  let lensCanvas = null;
  let lensBadge = null;
  let areaRing = null;
  let lensOwner = null;

  function lensEls() {
    if (!lensBox || !lensBox.isConnected) {
      lensCanvas = document.createElement('canvas');
      lensBadge = document.createElement('span');
      lensBadge.className = 'zoom-lens-badge';
      lensBox = document.createElement('div');
      lensBox.className = 'zoom-lens';
      lensBox.setAttribute('aria-hidden', 'true');
      lensBox.hidden = true;
      lensBox.append(lensCanvas, lensBadge);
      areaRing = document.createElement('div');
      areaRing.className = 'zoom-area';
      areaRing.setAttribute('aria-hidden', 'true');
      areaRing.hidden = true;
      document.body.append(areaRing, lensBox);
    }
  }

  function hideLens(owner) {
    if (owner && lensOwner !== owner) return;
    lensOwner = null;
    if (lensBox) lensBox.hidden = true;
    if (areaRing) areaRing.hidden = true;
  }

  /** Path of a Plotly marker symbol of radius r at (x, y). */
  function symbolPath(g, symbol, x, y, r) {
    const name = String(symbol || 'circle').replace(/-(open|dot).*$/, '');
    g.beginPath();
    const poly = (pts) => {
      g.moveTo(x + pts[0][0] * r, y + pts[0][1] * r);
      for (let k = 1; k < pts.length; k += 1) g.lineTo(x + pts[k][0] * r, y + pts[k][1] * r);
      g.closePath();
    };
    switch (name) {
      case 'square': g.rect(x - 0.88 * r, y - 0.88 * r, 1.76 * r, 1.76 * r); break;
      case 'diamond': poly([[0, -1.25], [1.25, 0], [0, 1.25], [-1.25, 0]]); break;
      case 'triangle-up': poly([[0, -1.2], [1.2, 0.8], [-1.2, 0.8]]); break;
      case 'triangle-down': poly([[0, 1.2], [1.2, -0.8], [-1.2, -0.8]]); break;
      case 'cross': {
        const a = 0.38;
        const b = 1.15;
        poly([[-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]]);
        break;
      }
      case 'x': // the cross turned by 45°
        poly([[-0.38, -1.15], [0.38, -1.15], [0.38, -0.38], [1.15, -0.38], [1.15, 0.38], [0.38, 0.38], [0.38, 1.15], [-0.38, 1.15], [-0.38, 0.38], [-1.15, 0.38], [-1.15, -0.38], [-0.38, -0.38]]
          .map(([a, b]) => [(a - b) / Math.SQRT2, (a + b) / Math.SQRT2]));
        break;
      case 'star': {
        const pts = [];
        for (let k = 0; k < 10; k += 1) {
          const rr = k % 2 ? 0.52 : 1.3;
          const ang = -Math.PI / 2 + (k * Math.PI) / 5;
          pts.push([rr * Math.cos(ang), rr * Math.sin(ang) + 0.08]);
        }
        poly(pts);
        break;
      }
      default: g.arc(x, y, r, 0, TAU);
    }
  }

  const pick = (v, k, fallback) => (Array.isArray(v) ? (v[k] ?? fallback) : (v ?? fallback));

  function lens(gd, opts = {}) {
    if (!gd) return null;
    if (gd.__zoomLens) {
      gd.__zoomLens.opts = opts;
      return gd.__zoomLens;
    }
    const state = { opts, last: null, frame: 0, hovered: null, pressed: false };

    const schedule = () => {
      if (!state.frame) state.frame = requestAnimationFrame(render);
    };
    const onMove = (e) => {
      state.last = e;
      schedule();
    };
    const onLeave = () => {
      state.last = null;
      hideLens(gd);
    };
    const onDown = () => {
      state.pressed = true;
      hideLens(gd);
    };
    const onUp = () => {
      state.pressed = false;
    };
    const onScroll = () => hideLens(gd);
    gd.addEventListener('mousemove', onMove);
    gd.addEventListener('mouseleave', onLeave);
    gd.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    // the hover ring and the selection are layout shapes: redraw when they change
    const onHover = (ev) => {
      state.hovered = ev?.points?.[0]?.customdata ?? null;
      schedule();
    };
    const onUnhover = () => {
      state.hovered = null;
      schedule();
    };
    const bindPlotly = () => {
      if (typeof gd.on !== 'function' || gd.__zoomLensBound) return;
      gd.__zoomLensBound = true;
      gd.on('plotly_hover', onHover);
      gd.on('plotly_unhover', onUnhover);
      gd.on('plotly_relayout', schedule);
    };
    bindPlotly();

    function render() {
      state.frame = 0;
      bindPlotly();
      const e = state.last;
      const M = Number(state.opts.magnification ? state.opts.magnification() : 3);
      if (!e || !(M > 1) || state.pressed || e.buttons || !gd.isConnected || !canHover()) return hideLens(gd);
      if (e.target?.closest?.('.modebar')) return hideLens(gd);
      const fl = gd._fullLayout;
      const s = fl?._size;
      if (!fl || !s || !fl.xaxis?.range || !fl.yaxis?.range) return hideLens(gd);
      const rect = gd.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (mx < s.l || mx > s.l + s.w || my < s.t || my > s.t + s.h) return hideLens(gd);

      lensEls();
      lensOwner = gd;
      const R = window.innerWidth >= 1100 ? 118 : 96;
      const GAP = 26;
      const vw = window.innerWidth;
      // above the pointer; left of it near the top of the window; right of it in the top-left corner
      let cx = clamp(e.clientX, R + 6, vw - R - 6);
      let cy = e.clientY - R - GAP;
      if (cy - R < 6) {
        cx = e.clientX - R - GAP;
        cy = clamp(e.clientY, R + 6, window.innerHeight - R - 6);
        if (cx - R < 6) cx = e.clientX + R + GAP;
      }
      lensBox.style.width = `${2 * R}px`;
      lensBox.style.height = `${2 * R}px`;
      lensBox.style.transform = `translate(${Math.round(cx - R)}px, ${Math.round(cy - R)}px)`;
      const ar = R / M;
      areaRing.style.width = `${2 * ar}px`;
      areaRing.style.height = `${2 * ar}px`;
      areaRing.style.transform = `translate(${Math.round(e.clientX - ar)}px, ${Math.round(e.clientY - ar)}px)`;
      lensBadge.textContent = `${M}×`;

      // ---- draw ----
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = Math.round(2 * R * dpr);
      if (lensCanvas.width !== size) {
        lensCanvas.width = size;
        lensCanvas.height = size;
      }
      lensCanvas.style.width = `${2 * R}px`;
      lensCanvas.style.height = `${2 * R}px`;
      const g = lensCanvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, 2 * R, 2 * R);
      g.save();
      g.beginPath();
      g.arc(R, R, R, 0, TAU);
      g.clip();
      const surface = token('--surface');
      const text = token('--text');
      g.fillStyle = surface;
      g.fillRect(0, 0, 2 * R, 2 * R);

      const [x0, x1] = fl.xaxis.range.map(Number);
      const [y0, y1] = fl.yaxis.range.map(Number);
      const px = (x) => s.l + ((x - x0) / (x1 - x0)) * s.w;
      const py = (y) => s.t + ((y1 - y) / (y1 - y0)) * s.h;
      const U = (X) => R + (X - mx) * M;
      const V = (Y) => R + (Y - my) * M;
      const grow = (d) => clamp(d * (1 + 0.55 * (M - 1)), d, 26) / d;

      // centre mark: where the pointer is
      g.strokeStyle = ctx.colours.alpha(text, 0.35);
      g.lineWidth = 1;
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.moveTo(R + dx * 5, R + dy * 5);
        g.lineTo(R + dx * 11, R + dy * 11);
      }
      g.stroke();

      const labelled = [];
      let scaleUsed = 2;
      for (const trace of gd.data || []) {
        if (!trace || !/^scatter/.test(trace.type || 'scatter') || !String(trace.mode || 'markers').includes('markers')) continue;
        if (trace.visible === false || trace.visible === 'legendonly') continue;
        const xs = trace.x || [];
        const ys = trace.y || [];
        const mk = trace.marker || {};
        const outline = ctx.colours.alpha(surface, 0.9);
        for (let k = 0; k < xs.length; k += 1) {
          const x = Number(xs[k]);
          const y = Number(ys[k]);
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          const u = U(px(x));
          const v = V(py(y));
          const d0 = Number(pick(mk.size, k, 6)) || 6;
          const f = grow(d0);
          scaleUsed = f;
          const r = (d0 * f) / 2;
          const du = u - R;
          const dv = v - R;
          if (du * du + dv * dv > (R + r + 2) ** 2) continue;
          symbolPath(g, pick(mk.symbol, k, 'circle'), u, v, r);
          g.fillStyle = pick(mk.color, k, token('--accent'));
          g.fill();
          g.lineWidth = 1;
          g.strokeStyle = outline;
          g.stroke();
          const cd = pick(trace.customdata, k, k);
          labelled.push({ u, v, r, cd, k, trace, dist: Math.hypot(du, dv) });
        }
      }

      // shapes in data coordinates: neighbour lines, rings (hover and selection)
      for (const sh of gd.layout?.shapes || []) {
        if (sh.xref && sh.xref !== 'x') continue;
        const col = sh.line?.color || text;
        const lw = (sh.line?.width ?? 1.5) * 1.15;
        if (sh.type === 'line') {
          g.strokeStyle = col;
          g.lineWidth = lw;
          g.beginPath();
          g.moveTo(U(px(sh.x0)), V(py(sh.y0)));
          g.lineTo(U(px(sh.x1)), V(py(sh.y1)));
          g.stroke();
        } else if (sh.type === 'circle' && sh.xsizemode === 'pixel') {
          const rr = (Math.abs(sh.x1 - sh.x0) / 2) * scaleUsed;
          g.strokeStyle = col;
          g.lineWidth = lw;
          g.beginPath();
          g.arc(U(px(sh.xanchor)), V(py(sh.yanchor)), rr, 0, TAU);
          g.stroke();
        }
      }

      // names: the selected point first, then the hovered one, then the nearest to the centre
      if (state.opts.label) {
        const sel = state.opts.selected ? state.opts.selected() : null;
        const prio = (p) => (sel !== null && sel !== undefined && p.cd === sel ? -2 : p.cd === state.hovered ? -1 : p.dist);
        labelled.sort((a, b) => prio(a) - prio(b));
        g.font = `600 ${R > 100 ? 12 : 11}px Inter, system-ui, -apple-system, 'Segoe UI', sans-serif`;
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        const placed = [];
        const fits = (b) => {
          for (const [cx2, cy2] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) {
            if ((cx2 - R) ** 2 + (cy2 - R) ** 2 > (R - 4) ** 2) return false;
          }
          return !placed.some((q) => b.x < q.x + q.w + 2 && q.x < b.x + b.w + 2 && b.y < q.y + q.h + 1 && q.y < b.y + b.h + 1);
        };
        const maxLabels = 14;
        for (const p of labelled) {
          if (placed.length >= maxLabels) break;
          const name = state.opts.label(p.cd, p.k, p.trace);
          if (!name) continue;
          const w = g.measureText(name).width;
          const h = 14;
          const options = [
            { x: p.u + p.r + 4, y: p.v - h / 2 },
            { x: p.u - p.r - 4 - w, y: p.v - h / 2 },
            { x: p.u - w / 2, y: p.v - p.r - 3 - h },
            { x: p.u - w / 2, y: p.v + p.r + 3 },
          ];
          const at = options.map((o) => ({ ...o, w, h })).find(fits);
          if (!at) continue;
          placed.push(at);
          const strong = p.cd === state.hovered || (sel !== null && sel !== undefined && p.cd === sel);
          g.lineWidth = 3.5;
          g.strokeStyle = surface;
          g.strokeText(name, at.x, at.y + h / 2);
          g.fillStyle = strong ? token('--accent-strong') || text : text;
          g.fillText(name, at.x, at.y + h / 2);
        }
      }
      g.restore();
      lensBox.hidden = false;
      areaRing.hidden = false;
    }

    const api = {
      get opts() { return state.opts; },
      set opts(v) { state.opts = v || {}; },
      destroy() {
        cancelAnimationFrame(state.frame);
        gd.removeEventListener('mousemove', onMove);
        gd.removeEventListener('mouseleave', onLeave);
        gd.removeEventListener('mousedown', onDown);
        window.removeEventListener('mouseup', onUp);
        window.removeEventListener('scroll', onScroll, { capture: true });
        if (typeof gd.removeListener === 'function' && gd.__zoomLensBound) {
          gd.removeListener('plotly_hover', onHover);
          gd.removeListener('plotly_unhover', onUnhover);
          gd.removeListener('plotly_relayout', schedule);
        }
        delete gd.__zoomLensBound;
        hideLens(gd);
        delete gd.__zoomLens;
      },
    };
    gd.__zoomLens = api;
    return api;
  }

  // the enlarged cell follows its cell when the page or a table scrolls
  window.addEventListener('scroll', () => {
    if (activeTable) activeTable.recheck();
    else if (chipFor) placeChip();
  }, { passive: true, capture: true });
  window.addEventListener('resize', () => { if (chipFor) placeChip(); hideLens(); }, { passive: true });
  // An enlarged cell shown by keyboard focus (e.g. focus given back to the cell when its details panel
  // closes) gets no pointerleave if the mouse is elsewhere, and a table redrawn under the pointer gets none
  // either: the first mouse move outside the active table clears it. Leaving the window clears it too.
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    lastPointer = { x: e.clientX, y: e.clientY };
    if (!activeTable) return;
    if (!activeTable.owns(e.target)) activeTable.clear();
  }, { passive: true });
  window.addEventListener('blur', () => { if (activeTable) activeTable.clear(); });
  document.addEventListener('pointerout', (e) => { if (!e.relatedTarget && activeTable) activeTable.clear(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && activeTable) activeTable.clear(); });

  return { table, lens, hide: () => { hideChip(); hideLens(); } };
}
