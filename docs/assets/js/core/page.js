/**
 * Renders a page of site.yaml: the page header, one wrapper per block (title, "How to read this",
 * intro, body, source note), previous / next links, and an error box inside any block whose component
 * fails - the rest of the page keeps working. Also re-renders blocks when the theme, the pinned models
 * or the registries change.
 *
 *   const pages = createPages(ctx, {shell, failedModules});
 *   pages.render(route, previousRoute)    called by main.js on every navigation
 *   pages.rerender('theme' | 'pinned' | 'all', change?)
 *
 * Block wrapper (see DEVELOPER.md, "Boot"):
 *   <section class="block block--card" id="<anchor>">
 *     <header class="block-head"> h2 title · "How to read this" toggle · link button </header>
 *     <div class="block-howto">  <div class="block-intro">  <div class="block-body">  <footer class="block-source">
 * Half-width blocks (width: half) that follow each other share a row; width: full spans the window.
 */
import { el, icon, copyText } from './ui.js';
import { getComponent } from './registry.js';

const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

const sameParams = (a = {}, b = {}) => {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
};

/** Block types whose marks hover to numbers and click to details: they get a one-line hint under the title. */
const HINT_TYPES = new Set(['benchmark-matrix', 'bar-chart', 'heatmap', 'scatter-explorer', 'distribution', 'weights-chart',
  'xy-scatter', 'contrast-table', 'group-table', 'compare-models', 'kpis']);
const DEFAULT_HINT = 'Hover for numbers · click for details';

/** The muted hint line of a block: `hint:` (text, or false for none), else the default for interactive types. */
function blockHint(block, def) {
  if (block.hint === false || block.hint === null) return null;
  if (typeof block.hint === 'string' && block.hint.trim()) return block.hint.trim();
  return def && HINT_TYPES.has(block.type) ? DEFAULT_HINT : null;
}

export function createPages(ctx, { shell, failedModules = new Map() }) {
  const host = shell.pageHost;
  const site = ctx.config.site || {};
  const memo = new Map(); // block key -> object kept across re-renders (ctx.blockState)
  let current = null;     // {section, page, records, route}
  let token = 0;

  function resolve(route) {
    const r = ctx.registry;
    if (!route.section) return r.defaultPage();
    const section = r.section(route.section);
    if (!section) return route.page ? r.alias(route.section, route.page) : r.alias(route.section);
    if (!route.page) return section.pages[0] ? { section, page: section.pages[0] } : null;
    return r.resolvePage(route.section, route.page); // moved pages: site.yaml `aliases`
  }

  // ---- per-block context, lifetime and errors -----------------------------------------------------

  function blockContext(rec, scope) {
    const bctx = Object.create(ctx);
    if (!memo.has(rec.key)) memo.set(rec.key, {});
    const state = Object.create(ctx.state);
    state.on = (key, fn) => {
      const off = ctx.state.on(key, fn);
      scope.cleanups.push(off);
      return off;
    };
    Object.assign(bctx, {
      block: rec.block,
      page: rec.page,
      section: rec.section,
      anchor: rec.anchor,
      blockState: memo.get(rec.key),
      onCleanup: (fn) => { if (typeof fn === 'function') scope.cleanups.push(fn); },
      state,
    });
    return bctx;
  }

  function disposeBlock(rec) {
    const scope = rec.scope;
    if (!scope) return;
    scope.alive = false;
    for (const fn of scope.cleanups.splice(0)) {
      try {
        fn();
      } catch (err) {
        console.error('[atlas] a block cleanup failed:', err);
      }
    }
    for (const node of rec.body.querySelectorAll('.js-plotly-plot')) {
      try {
        ctx.plotly.purge(node);
      } catch {
        /* already gone */
      }
    }
    rec.scope = null;
  }

  function missingComponent(type) {
    const failure = failedModules.get(type);
    if (failure) return new Error(`The "${type}" component did not load: ${failure.message || failure}`);
    return new Error(`Unknown block type "${type}". Add docs/assets/js/components/${type}.js and list it in components/index.js.`);
  }

  function showError(body, err) {
    const message = err && err.message ? err.message : String(err);
    body.replaceChildren(el('div', { class: 'block-error', role: 'alert' },
      icon('alert', 20),
      el('div', {},
        el('strong', {}, 'This view could not be shown.'),
        el('p', {}, message),
        err && err.stack ? el('details', {}, el('summary', {}, 'Technical details'), el('pre', {}, err.stack)) : null)));
  }

  async function renderBlock(rec, reason) {
    disposeBlock(rec);
    const scope = { alive: true, cleanups: [] };
    rec.scope = scope;
    const def = getComponent(rec.block.type);
    const bctx = blockContext(rec, scope);
    rec.ctx = bctx;
    const { body, root } = rec;
    // keep the page from jumping while a block redraws
    if (reason && body.offsetHeight) body.style.minHeight = `${body.offsetHeight}px`;
    body.replaceChildren();
    root.classList.add('is-busy');
    body.setAttribute('aria-busy', 'true');
    try {
      if (!def) throw missingComponent(rec.block.type);
      await def.render(body, rec.block, bctx);
    } catch (err) {
      if (scope.alive) {
        console.error(`[atlas] block "${rec.block.title || rec.block.type}" on ${rec.key} failed:`, err);
        showError(body, err);
      }
    } finally {
      if (scope.alive) {
        root.classList.remove('is-busy');
        body.removeAttribute('aria-busy');
        body.style.minHeight = '';
      }
    }
  }

  // ---- building the page ------------------------------------------------------------------------------

  function createBlock(section, page, block, index, anchors) {
    const def = getComponent(block.type);
    let anchor = slug(block.id || block.title) || `block-${index + 1}`;
    if (anchors.has(anchor)) anchor = `${anchor}-${index + 1}`;
    anchors.add(anchor);
    const key = `${section.id}/${page.id}#${index}`;
    const root = el('section', {
      class: ['block', def && def.frame === 'plain' ? 'block--plain' : 'block--card', block.width === 'full' && 'block--full', block.width === 'half' && 'block--half'],
      id: anchor,
      dataset: { type: block.type, key },
      'aria-labelledby': block.title ? `${anchor}-title` : null,
    });

    const tools = el('div', { class: 'block-tools' });
    let howto = null;
    if (block.howto) {
      howto = el('div', { class: 'block-howto prose prose--sm', id: `${anchor}-howto`, hidden: true });
      ctx.md.render(howto, String(block.howto));
      const btn = el('button', { class: 'howto-btn', type: 'button', 'aria-expanded': 'false', 'aria-controls': howto.id },
        icon('info', 16), el('span', { class: 'label' }, 'How to read this'));
      btn.addEventListener('click', () => {
        const open = howto.hidden;
        howto.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
      });
      tools.append(btn);
    }
    if (block.title) {
      const link = el('a', {
        class: 'icon-btn block-anchor',
        href: ctx.router.href(section.id, page.id, {}, anchor),
        'aria-label': `Copy a link to “${block.title}”`,
        title: 'Copy a link to this view',
      }, icon('link', 16));
      link.addEventListener('click', async (e) => {
        e.preventDefault();
        ctx.router.replace(section.id, page.id, ctx.router.params(), anchor);
        const ok = await copyText(window.location.href);
        ctx.tooltip.show(link, ok ? 'Link copied' : 'The link is in the address bar');
        setTimeout(() => ctx.tooltip.hide(), 1400);
      });
      tools.append(link);
    }
    if (block.title || tools.children.length) {
      root.append(el('header', { class: ['block-head', !block.title && 'block-head--tools-only'] },
        block.title ? el('h2', { class: 'block-title', id: `${anchor}-title` }, String(block.title)) : null,
        tools.children.length ? tools : null));
    }
    if (howto) root.append(howto);
    const hint = blockHint(block, def);
    if (hint) root.append(el('p', { class: 'block-hint' }, hint));
    if (block.intro) root.append(ctx.md.render(el('div', { class: 'block-intro prose prose--sm' }), String(block.intro)));
    const body = el('div', { class: 'block-body' });
    root.append(body);
    if (block.source) {
      root.append(el('footer', { class: 'block-source' },
        el('span', { class: 'block-source-label' }, 'Source'),
        ctx.md.render(el('span', { class: 'prose' }), String(block.source), { inline: true })));
    }
    return { block, root, body, anchor, index, key, section, page, scope: null, ctx: null };
  }

  function pageHeader(section, page, isHome, skipTo) {
    // "Skip to the chart": when text comes before the first chart of the page
    const skip = skipTo ? el('a', {
      class: 'skip-chart',
      href: ctx.router.href(section.id, page.id, ctx.router.params(), skipTo.anchor),
      onclick: (e) => {
        e.preventDefault();
        scrollToAnchor(skipTo.anchor, true);
        ctx.router.replace(section.id, page.id, ctx.router.params(), skipTo.anchor);
      },
    }, icon('arrow-down', 15), `Skip to the chart: ${skipTo.title}`) : null;
    if (isHome && site.title) {
      // home: no breadcrumbs; the data build date under the subtitle
      const built = el('p', { class: 'page-built', hidden: true });
      ctx.data.manifest().then((m) => {
        if (!m || !m.built) return;
        built.textContent = `Data built ${ctx.format.date(m.built)}`;
        built.title = m.built;
        built.hidden = false;
      }).catch(() => {});
      return el('header', { class: 'page-head page-head--hero' },
        el('h1', { class: 'page-title', id: 'page-title' }, site.title),
        site.subtitle ? el('p', { class: 'page-summary' }, site.subtitle) : null,
        built);
    }
    const crumbs = el('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' },
      el('a', { href: ctx.router.href(section.id, section.pages.find((p) => !p.hidden)?.id ?? section.pages[0]?.id) }, section.label),
      el('span', { class: 'sep', 'aria-hidden': 'true' }, '/'),
      el('span', { 'aria-current': 'page' }, page.label));
    return el('header', { class: 'page-head' }, crumbs,
      el('h1', { class: 'page-title', id: 'page-title' }, page.label),
      page.summary ? el('p', { class: 'page-summary' }, page.summary) : null,
      skip);
  }

  /**
   * Previous / next links. On the "Start here" path (site.yaml `path`) they follow the path and the next
   * link says "Next step k/N"; elsewhere they follow the page list (hidden pages are skipped).
   */
  function pager(section, page) {
    const r = ctx.registry;
    const all = r.pages({ visible: true });
    const path = r.path();
    const k = r.pathIndex(section.id, page.id);
    const link = (p, dir, caption) => el('a', { class: [`pager-${dir}`, caption && 'pager--path'], href: ctx.router.href(p.section.id, p.page.id) },
      dir === 'prev' ? icon('arrow-left') : null,
      el('span', { class: 'pager-text' },
        el('small', {}, caption || `${dir === 'prev' ? 'Previous' : 'Next'}${p.section.id !== section.id ? ` · ${p.section.label}` : ''}`),
        el('strong', {}, p.page.label)),
      dir === 'next' ? icon('arrow-right') : null);
    const i = all.findIndex((p) => p.section.id === section.id && p.page.id === page.id);
    let prev = i >= 0 ? all[i - 1] : null;
    let next = i >= 0 ? all[i + 1] : null;
    let prevCaption = null;
    let nextCaption = null;
    const steps = r.pathSteps();
    if (k >= 0 && path.length > 1) {
      // grouped entries: the next page may belong to the same step ("Step 2/5 continued")
      const cap = (p, dir) => (p.step === path[k].step
        ? (dir === 'Next' ? `Step ${p.step + 1}/${steps} continued` : `Previous · step ${p.step + 1}/${steps}`)
        : `${dir} step ${p.step + 1}/${steps}`);
      if (k > 0) { prev = path[k - 1]; prevCaption = cap(prev, 'Previous'); }
      if (k < path.length - 1) { next = path[k + 1]; nextCaption = cap(next, 'Next'); }
      else nextCaption = next ? `Path done · next${next.section.id !== section.id ? ` · ${next.section.label}` : ''}` : null;
    }
    if (!prev && !next) return null;
    return el('nav', { class: 'pager', 'aria-label': 'Previous and next page' },
      prev ? link(prev, 'prev', prevCaption) : el('span'),
      next ? link(next, 'next', nextCaption) : null);
  }

  function notFound() {
    teardown();
    current = null;
    document.title = `Page not found · ${site.title || ''}`;
    const home = ctx.registry.defaultPage();
    host.replaceChildren(el('article', { class: 'page' },
      el('div', { class: 'not-found' },
        el('h1', { class: 'page-title', id: 'page-title' }, 'Page not found'),
        el('p', {}, 'There is no page at this address. It may have moved; the sections are:'),
        el('ul', {}, ctx.registry.sections().map((s) => el('li', {}, el('a', { href: ctx.router.href(s.id, s.pages[0]?.id) }, s.label)))),
        home ? el('p', {}, el('a', { href: ctx.router.href(home.section.id, home.page.id) }, 'Go to the start page')) : null)));
    shell.setRoute(null, null);
  }

  function teardown() {
    if (!current) return;
    for (const rec of current.records) disposeBlock(rec);
  }

  function scrollToAnchor(anchor, smooth) {
    const target = anchor && document.getElementById(anchor);
    if (!target) return;
    // a heading inside closed "exact details" (<details>): open them first, or there is nothing to see
    for (let d = target.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  }

  async function render(route, previous) {
    // same page and parameters, only the block anchor changed: scroll there
    if (current && previous && route.section === previous.section && route.page === previous.page
      && sameParams(route.params, previous.params) && route.anchor !== previous.anchor && route.anchor) {
      scrollToAnchor(route.anchor, true);
      return;
    }
    const mine = ++token;
    teardown();
    ctx.tooltip.hide();
    const hit = resolve(route);
    if (!hit) {
      notFound();
      return;
    }
    const { section, page } = hit;
    // default page, first page of a section, or an old address of a moved page: show the real address
    if (route.section !== section.id || route.page !== page.id) ctx.router.replace(section.id, page.id, route.params, route.anchor);
    const home = ctx.registry.defaultPage();
    const isHome = Boolean(home) && home.section.id === section.id && home.page.id === page.id;
    document.title = isHome ? (site.title || page.label) : `${page.label} · ${site.title || ''}`;

    const article = el('article', { class: ['page', isHome && 'page--home'], 'aria-labelledby': 'page-title', dataset: { page: `${section.id}/${page.id}` } });
    const records = [];
    const anchors = new Set();
    const header = el('div');
    article.append(header);
    let row = null;
    page.blocks.forEach((block, index) => {
      const rec = createBlock(section, page, block, index, anchors);
      records.push(rec);
      if (block.width === 'half') {
        if (!row) {
          row = el('div', { class: 'block-row' });
          article.append(row);
        }
        row.append(rec.root);
        if (row.children.length === 2) row = null;
      } else {
        row = null;
        article.append(rec.root);
      }
    });
    // "Skip to the chart" when text blocks come before the first titled chart / table
    const firstChart = records.find((rec) => rec.block.type !== 'markdown' && rec.block.title);
    const textFirst = firstChart && records.indexOf(firstChart) > 0 && records[0].block.type === 'markdown';
    header.replaceWith(pageHeader(section, page, isHome, textFirst ? { anchor: firstChart.anchor, title: String(firstChart.block.title) } : null));
    if (!page.blocks.length) article.append(ctx.ui.note('This page has no content yet.', 'soon'));
    const nav = pager(section, page);
    if (nav) article.append(nav);
    host.replaceChildren(article);
    current = { section, page, records, route };
    shell.setRoute(section, page, records.filter((r) => r.block.title).map((r) => ({ anchor: r.anchor, title: String(r.block.title) })));
    if (!route.anchor) window.scrollTo(0, 0);
    await Promise.all(records.map((rec) => renderBlock(rec)));
    if (mine === token && route.anchor) scrollToAnchor(route.anchor, false);
  }

  /** Re-render the blocks of the current page that depend on `reason` ('theme' | 'pinned' | 'all'). */
  function rerender(reason, change) {
    if (!current) return;
    for (const rec of current.records) {
      const def = getComponent(rec.block.type);
      if (reason === 'pinned' && def && typeof def.update === 'function' && rec.scope?.alive) {
        try {
          def.update(rec.body, rec.block, rec.ctx, change);
        } catch (err) {
          console.error(`[atlas] update of block "${rec.block.title || rec.block.type}" failed:`, err);
        }
        continue;
      }
      const on = def ? def.rerenderOn || [] : ['theme', 'pinned'];
      if (reason === 'all' || on.includes(reason)) renderBlock(rec, reason);
    }
  }

  return { render, rerender, current: () => current };
}
