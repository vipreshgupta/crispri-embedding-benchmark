/**
 * Boot of the results atlas (DEVELOPER.md, "Front end"):
 *   1. load config/site.yaml, models.yaml, metrics.yaml and findings.yaml (js-yaml);
 *   2. create `ctx` (also `window.atlas` for debugging), apply the theme, build the shell
 *      (top bar with sections, search, pinned models and theme; page list; footer);
 *   3. route  #/<section>/<page>[/<block>]?key=value  (default: site.yaml `default`, else the first page);
 *   4. render the blocks of the page (core/page.js) with the components of components/index.js;
 *   5. re-render on theme, pinned-model and registry changes.
 * Nothing in here knows about particular pages, models, metrics or lines: they all come from the YAML
 * files and docs/data/.
 */
import { Registry } from './core/registry.js';
import { createData } from './core/data.js';
import { createDetails } from './core/details.js';
import { createTooltip } from './core/tooltip.js';
import { createState } from './core/state.js';
import { createRouter } from './core/router.js';
import { createUi, el } from './core/ui.js';
import { createFormat } from './core/format.js';
import { createColours } from './core/colours.js';
import { createMarkdown } from './core/md.js';
import { createPlotly } from './core/plotly.js';
import { createZoom } from './core/zoom.js';
import { createShell } from './core/shell.js';
import { createPages } from './core/page.js';
import { createPalette } from './core/palette.js';
import { loadComponents } from './components/index.js';

const VERSION = '1.0.0';

const CONFIGS = [
  { key: 'site', path: 'config/site.yaml', required: true },
  { key: 'models', path: 'config/models.yaml', required: true },
  { key: 'metrics', path: 'config/metrics.yaml', required: false },
  { key: 'findings', path: 'config/findings.yaml', required: false },
];

/** Fetch and parse one YAML config. Optional files that are missing or broken become {}. */
async function loadConfig({ path, required }) {
  let res;
  try {
    res = await fetch(path, { cache: 'no-cache' });
  } catch (err) {
    throw new Error(`${path} could not be fetched (${err.message}).`);
  }
  if (!res.ok) {
    if (!required) {
      console.warn(`[atlas] ${path} is missing (HTTP ${res.status}); continuing without it.`);
      return {};
    }
    throw new Error(`${path} could not be loaded (HTTP ${res.status}).`);
  }
  const text = await res.text();
  try {
    return window.jsyaml.load(text) || {};
  } catch (err) {
    if (!required) {
      console.error(`[atlas] ${path} is not valid YAML; continuing without it:`, err.message);
      return {};
    }
    throw new Error(`${path} is not valid YAML: ${err.message}`);
  }
}

// ---- theme -----------------------------------------------------------------------------------------

const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function resolveTheme(pref) {
  return pref === 'dark' || (pref !== 'light' && darkQuery && darkQuery.matches) ? 'dark' : 'light';
}

function applyTheme(ctx) {
  const pref = ctx.state.get('theme');
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(pref);
  root.dataset.themePref = pref;
  ctx.colours.refresh();
  ctx.colours.applyGroups();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ctx.colours.token('--bg'));
}

// ---- boot ------------------------------------------------------------------------------------------

function showBootError(err) {
  console.error('[atlas] the site could not start:', err);
  const app = document.getElementById('app');
  if (!app) return;
  app.replaceChildren(el('div', { class: 'boot boot--error', role: 'alert' },
    el('h1', {}, 'The site could not start'),
    el('p', {}, err && err.message ? err.message : String(err)),
    el('p', {}, 'Reloading the page may help. When running the site yourself, serve the docs/ folder over http (python -m http.server -d docs).')));
}

async function boot() {
  const missing = ['jsyaml', 'marked', 'DOMPurify', 'katex', 'Plotly'].filter((name) => !window[name]);
  if (missing.includes('jsyaml')) throw new Error('The YAML library did not load (assets/vendor/js-yaml-4.1.0.min.js).');
  if (missing.length) console.warn(`[atlas] libraries not loaded: ${missing.join(', ')} - some views may not work.`);

  const loaded = await Promise.all(CONFIGS.map(loadConfig));
  const config = Object.fromEntries(CONFIGS.map((c, i) => [c.key, loaded[i]]));

  // ctx: the services every component receives (DEVELOPER.md, "ctx")
  const ctx = { config, version: VERSION };
  ctx.registry = new Registry({ site: config.site, models: config.models, metrics: config.metrics, lines: [] });
  ctx.state = createState();
  ctx.router = createRouter();
  ctx.format = createFormat(ctx.registry);
  ctx.colours = createColours(ctx.registry);
  ctx.data = createData(ctx);
  ctx.tooltip = createTooltip();
  ctx.ui = createUi(ctx);
  ctx.md = createMarkdown(ctx);
  ctx.details = createDetails(ctx);
  ctx.plotly = createPlotly(ctx);
  ctx.zoom = createZoom(ctx);
  ctx.refresh = () => {}; // replaced below once the pages exist
  window.atlas = ctx;

  applyTheme(ctx);

  // cell lines: site.yaml `lines`, else the data build's manifest, else (later) scores.json - see core/data.js
  const manifest = await ctx.data.manifest();
  ctx.registry.setLines(config.site.lines || manifest?.lines || []);

  const failedModules = await loadComponents();

  let palette = null;
  const shell = createShell(ctx, { onSearch: () => palette && palette.open() });
  shell.setManifest(manifest);
  const pages = createPages(ctx, { shell, failedModules });
  palette = createPalette(ctx);
  ctx.search = palette;

  /** Re-render everything that depends on the registries (e.g. after the lines became known). */
  ctx.refresh = () => {
    palette.refresh();
    shell.updatePins();
    pages.rerender('all');
  };

  const onTheme = () => {
    applyTheme(ctx);
    shell.updateTheme();
    shell.updatePins();
    palette.refresh(); // its colour dots are resolved for the current theme
    pages.rerender('theme');
  };
  ctx.state.on('theme', onTheme);
  if (darkQuery) darkQuery.addEventListener('change', () => { if (ctx.state.get('theme') === 'auto') onTheme(); });
  ctx.state.on('pinned', (value) => {
    shell.updatePins();
    pages.rerender('pinned', { key: 'pinned', value });
  });
  ctx.router.onChange((route, previous) => {
    // a new section or page closes the details drawer (parameter and anchor changes keep it open)
    if (previous && (route.section !== previous.section || route.page !== previous.page)) ctx.details.close();
    pages.render(route, previous).catch((err) => console.error('[atlas] the page could not be rendered:', err));
  });

  // Ctrl K / ⌘ K or "/" opens the search
  document.addEventListener('keydown', (e) => {
    const typing = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]');
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      if (palette.isOpen()) palette.close();
      else palette.open();
    } else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      palette.open();
    }
  });

  // "Skip to content": focus the content instead of changing the route
  document.querySelector('.skip-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    shell.main.focus();
  });

  await pages.render(ctx.router.current(), null);
}

boot().catch(showBootError);
