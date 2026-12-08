/**
 * Theme-aware Plotly defaults (`ctx.plotly`). Plotly itself is the global `Plotly`
 * (assets/vendor/plotly-*.min.js, loaded by index.html).
 *
 *   Plotly.newPlot(el, traces, ctx.plotly.layout({xaxis: {title: {text: 'x'}}}), ctx.plotly.config())
 *   ctx.plotly.plot(el, traces, layoutOverrides, configOverrides)
 *       = Plotly.react with these defaults + resizing with its container; purged automatically when the
 *         block re-renders or the page changes
 *   ctx.plotly.axis(overrides), ctx.plotly.hoverlabel(), ctx.plotly.font()
 *
 * Colours come from the CSS tokens, so a theme change only needs a re-render (main.js does that).
 * Tooltips: either Plotly's own hover (styled by hoverlabel()) or ctx.tooltip from 'plotly_hover'
 * events (data.event is the mouse event).
 */

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Deep merge of plain objects; arrays and other values in `over` replace those in `base`. */
export function merge(base, over) {
  if (!isObject(over)) return over === undefined ? base : over;
  const out = isObject(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(over)) out[k] = isObject(v) && isObject(out[k]) ? merge(out[k], v) : v;
  return out;
}

export function createPlotly(ctx) {
  const t = (name) => ctx.colours.token(name);
  const fontFamily = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
  const monoFamily = "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";

  function font(overrides) {
    return merge({ family: fontFamily, size: 12, color: t('--text-2') }, overrides);
  }

  function hoverlabel(overrides) {
    return merge({
      bgcolor: t('--tip-bg'),
      bordercolor: t('--tip-border'),
      font: { family: fontFamily, size: 12, color: t('--tip-text') },
      align: 'left',
    }, overrides);
  }

  function axis(overrides) {
    return merge({
      automargin: true,
      gridcolor: t('--grid'),
      linecolor: t('--border-strong'),
      zerolinecolor: t('--border-strong'),
      tickcolor: t('--border-strong'),
      tickfont: { family: monoFamily, size: 11, color: t('--muted') },
      title: { font: { family: fontFamily, size: 12, color: t('--text-2') }, standoff: 10 },
    }, overrides);
  }

  function categorical() {
    return Array.from({ length: 10 }, (_, i) => ctx.colours.categorical(i));
  }

  function layout(overrides = {}) {
    const base = {
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      font: font(),
      colorway: categorical(),
      margin: { l: 56, r: 16, t: 16, b: 48, pad: 0 },
      hovermode: 'closest',
      hoverlabel: hoverlabel(),
      xaxis: axis(),
      yaxis: axis(),
      legend: { bgcolor: 'rgba(0,0,0,0)', font: { size: 12, color: t('--text-2') }, orientation: 'h', x: 0, y: -0.18 },
      modebar: { bgcolor: 'rgba(0,0,0,0)', color: t('--muted'), activecolor: t('--accent') },
      dragmode: 'zoom',
    };
    // axes passed as xaxis2, yaxis3, ... get the same styling
    for (const key of Object.keys(overrides || {})) {
      if (/^[xy]axis\d+$/.test(key) && !base[key]) base[key] = axis();
    }
    return merge(base, overrides);
  }

  function config(overrides = {}) {
    return merge({
      displaylogo: false,
      responsive: true,
      displayModeBar: 'hover',
      modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d', 'toggleSpikelines', 'hoverClosestCartesian', 'hoverCompareCartesian'],
      toImageButtonOptions: { format: 'svg', filename: 'crispri-embedding-benchmark', scale: 2 },
    }, overrides);
  }

  const observed = new WeakSet();

  /** Plotly.react with the site defaults; keeps the plot sized to its container. Returns the promise. */
  function plot(el, data, layoutOverrides, configOverrides) {
    if (!window.Plotly) throw new Error('Plotly is not loaded');
    const promise = window.Plotly.react(el, data, layout(layoutOverrides), config(configOverrides));
    if (!observed.has(el) && typeof ResizeObserver === 'function') {
      observed.add(el);
      let frame = 0;
      const ro = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (el.isConnected && el.classList.contains('js-plotly-plot')) window.Plotly.Plots.resize(el);
        });
      });
      ro.observe(el);
      el.__atlasResize = ro;
    }
    return promise;
  }

  /** Free a plot (and its resize observer). main.js calls this for every plot of a block it removes. */
  function purge(el) {
    if (el.__zoomLens) el.__zoomLens.destroy(); // magnifier of ctx.zoom.lens
    if (el.__atlasResize) {
      el.__atlasResize.disconnect();
      delete el.__atlasResize;
    }
    if (window.Plotly && el.classList.contains('js-plotly-plot')) window.Plotly.purge(el);
  }

  return { layout, config, hoverlabel, axis, font, plot, purge, merge, colorway: categorical };
}
