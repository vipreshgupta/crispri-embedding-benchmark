/**
 * The page frame around the content: sticky top bar (site title, section tabs, search, pinned models,
 * theme, repository link), the left list of pages (with "On this page" links), the mobile menu and the
 * footer. Everything is built from site.yaml through ctx.registry; nothing here knows about results.
 *
 *   const shell = createShell(ctx, {onSearch});
 *   shell.pageHost              element the pages render into
 *   shell.setRoute(section, page, toc)   highlight the current section / page; toc = [{anchor, title}]
 *   shell.setManifest(manifest)          show "Data built: ..." in the footer
 *   shell.updatePins(), shell.updateTheme(), shell.closeMenu()
 */
import { el, icon, brandMark } from './ui.js';

const THEMES = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'auto', label: 'Auto', icon: 'auto', hint: 'follows your system' },
];

const isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');

export function createShell(ctx, { onSearch } = {}) {
  const { registry, router, state } = ctx;
  const site = ctx.config.site || {};
  const app = document.getElementById('app');
  const sections = registry.sections();
  // pages with `hidden: true` in site.yaml are reachable by link and search, but not listed
  const listed = (s) => s.pages.filter((p) => !p.hidden);

  // ---- top bar ---------------------------------------------------------------------------------
  const menuBtn = el('button', {
    class: 'icon-btn menu-btn', type: 'button', 'aria-label': 'Open the list of pages', 'aria-expanded': 'false', 'aria-controls': 'sidebar',
  }, icon('menu'));

  const home = registry.defaultPage();
  const brand = el('a', { class: 'brand', href: home ? router.href(home.section.id, home.page.id) : '#/', 'aria-label': `${site.title || 'Home'} - home` },
    brandMark(), el('span', { class: 'brand-title' }, site.title || ''));

  const tabs = el('nav', { class: 'tabs', 'aria-label': 'Sections' },
    sections.map((s) => el('a', {
      class: 'tab',
      href: listed(s)[0] ? router.href(s.id, listed(s)[0].id) : '#/',
      dataset: { section: s.id },
    }, s.label)));

  const searchBtn = el('button', {
    class: 'search-trigger', type: 'button', 'aria-label': 'Search pages, models, metrics and genes', 'aria-keyshortcuts': isMac ? 'Meta+K' : 'Control+K',
    onclick: () => onSearch && onSearch(),
  }, icon('search', 17), el('span', { class: 'label' }, 'Search pages, models, metrics, genes…'), el('kbd', {}, isMac ? '⌘ K' : 'Ctrl K'));

  const themeBtn = el('button', { class: 'icon-btn theme-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
  const repoLink = site.repo
    ? el('a', { class: 'icon-btn repo-link', href: site.repo, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Source code on GitHub', title: 'Source code on GitHub' }, icon('code'))
    : null;

  const pinChips = el('div', { class: 'pinbar-chips' });
  const pinbar = el('div', { class: 'pinbar', hidden: true, role: 'region', 'aria-label': 'Pinned models' },
    el('span', { class: 'pinbar-label' }, icon('pin', 14), 'Pinned'),
    pinChips,
    el('button', { class: 'pinbar-clear', type: 'button', onclick: () => state.set('pinned', []) }, 'Clear'));

  const header = el('header', { class: 'topbar' },
    el('div', { class: 'topbar-row' }, menuBtn, brand, tabs, el('div', { class: 'topbar-tools' }, searchBtn, themeBtn, repoLink)),
    pinbar);

  // ---- sidebar (desktop: pages of the current section; mobile: everything, as a slide-in menu) -----
  const closeMenuBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close the list of pages', onclick: () => closeMenu() }, icon('x'));
  const sidebar = el('nav', { class: 'sidebar', id: 'sidebar', 'aria-label': 'Pages' },
    el('div', { class: 'sidebar-head' }, el('span', {}, 'Contents'), closeMenuBtn),
    sections.map((s) => el('div', { class: 'nav-section', dataset: { section: s.id } },
      el('div', { class: 'nav-section-title' }, s.label),
      el('ul', { class: 'nav-list' }, listed(s).map((p) => {
        const link = el('a', { class: 'nav-link', href: router.href(s.id, p.id) }, p.label);
        if (p.summary) ctx.ui.bind(link, null, { title: p.label, note: p.summary });
        return el('li', { dataset: { page: p.id } }, link);
      })))));
  const scrim = el('div', { class: 'nav-scrim', hidden: true, onclick: () => closeMenu() });

  // ---- content + footer ----------------------------------------------------------------------------
  const pageHost = el('div', { class: 'page-host' });
  const built = el('span', { class: 'footer-built', hidden: true });
  const footer = el('footer', { class: 'site-footer' },
    el('div', { class: 'footer-title' }, site.title || ''),
    el('div', { class: 'footer-meta' },
      site.repo ? el('a', { href: site.repo, target: '_blank', rel: 'noopener noreferrer' }, 'Code and data on GitHub') : null,
      built,
      el('span', {}, 'Code: MIT · Results: shared for viewing; please ask before reuse.')));
  const main = el('main', { class: 'main', id: 'main', tabindex: '-1' }, pageHost, footer);

  app.replaceChildren(header, el('div', { class: 'shell' }, sidebar, main), scrim);

  // header height -> --header-h (sticky offsets, drawer top); it changes when the pinned bar shows
  const setHeaderHeight = () => document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
  if (typeof ResizeObserver === 'function') new ResizeObserver(setHeaderHeight).observe(header);
  setHeaderHeight();

  // ---- mobile menu -----------------------------------------------------------------------------------
  function openMenu() {
    document.body.classList.add('nav-open');
    scrim.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
    (sidebar.querySelector('.nav-link[aria-current="page"]') || closeMenuBtn).focus({ preventScroll: true });
  }
  function closeMenu() {
    if (!document.body.classList.contains('nav-open')) return;
    document.body.classList.remove('nav-open');
    scrim.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  }
  menuBtn.addEventListener('click', () => (document.body.classList.contains('nav-open') ? closeMenu() : openMenu()));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && document.body.classList.contains('nav-open')) {
      e.preventDefault();
      closeMenu();
      menuBtn.focus();
    }
  });
  sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) closeMenu(); });

  // ---- theme menu ------------------------------------------------------------------------------------
  const themeMenu = el('div', { class: 'menu', role: 'menu', hidden: true, 'aria-label': 'Theme' },
    THEMES.map((t) => el('button', {
      class: 'menu-item', type: 'button', role: 'menuitemradio', dataset: { value: t.value },
      onclick: () => { state.set('theme', t.value); closeThemeMenu(true); },
    }, icon(t.icon), el('span', {}, t.label, t.hint ? el('small', {}, ` · ${t.hint}`) : null), icon('check', 16))));
  document.body.append(themeMenu);

  function openThemeMenu() {
    const r = themeBtn.getBoundingClientRect();
    themeMenu.hidden = false;
    const w = themeMenu.offsetWidth;
    themeMenu.style.top = `${Math.round(r.bottom + 6)}px`;
    themeMenu.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)))}px`;
    themeBtn.setAttribute('aria-expanded', 'true');
    (themeMenu.querySelector('[aria-checked="true"]') || themeMenu.querySelector('.menu-item')).focus();
  }
  function closeThemeMenu(focusButton) {
    if (themeMenu.hidden) return;
    themeMenu.hidden = true;
    themeBtn.setAttribute('aria-expanded', 'false');
    if (focusButton) themeBtn.focus();
  }
  themeBtn.addEventListener('click', () => (themeMenu.hidden ? openThemeMenu() : closeThemeMenu()));
  themeMenu.addEventListener('keydown', (e) => {
    const items = [...themeMenu.querySelectorAll('.menu-item')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeThemeMenu(true); }
    else if (e.key === 'Tab') closeThemeMenu();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!themeMenu.hidden && !themeMenu.contains(e.target) && !themeBtn.contains(e.target)) closeThemeMenu();
  });
  window.addEventListener('resize', () => closeThemeMenu());

  function updateTheme() {
    const pref = state.get('theme');
    const t = THEMES.find((x) => x.value === pref) || THEMES[2];
    const resolved = document.documentElement.dataset.theme;
    themeBtn.replaceChildren(icon(t.icon));
    const label = `Theme: ${t.label}${pref === 'auto' ? ` (${resolved})` : ''}. Change theme`;
    themeBtn.setAttribute('aria-label', label);
    themeBtn.title = label.replace('. Change theme', '');
    themeMenu.querySelectorAll('.menu-item').forEach((n) => n.setAttribute('aria-checked', String(n.dataset.value === pref)));
  }

  // ---- pinned models ---------------------------------------------------------------------------------
  function updatePins() {
    const ids = state.get('pinned').filter((id) => registry.model(id));
    pinbar.hidden = ids.length === 0;
    pinChips.replaceChildren(...ids.map((id) => {
      const m = registry.model(id);
      const open = el('button', { class: 'chip-main', type: 'button', onclick: () => ctx.details.open({ type: 'model', id }) },
        el('span', { class: 'chip-dot' }), m.short || m.label);
      ctx.ui.bind(open, null, () => ({ ...ctx.ui.describe({ type: 'model', id }), hint: 'Click for details' }));
      return el('span', { class: 'chip', style: { '--dot': ctx.colours.model(id) } }, open,
        el('button', { class: 'chip-x', type: 'button', 'aria-label': `Unpin ${m.label}`, title: 'Unpin', onclick: () => state.unpin(id) }, icon('x', 13)));
    }));
    setHeaderHeight();
  }

  // The tab row scrolls sideways when it does not fit. Mark it so the CSS can fade its ends,
  // otherwise a hidden tab (Reference, on a narrow laptop) looks like a tab that does not exist.
  function markTabOverflow() {
    const over = tabs.scrollWidth > tabs.clientWidth + 1;
    tabs.classList.toggle('is-overflowing', over);
    tabs.classList.toggle('at-start', tabs.scrollLeft <= 1);
    tabs.classList.toggle('at-end', !over || tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 1);
  }
  tabs.addEventListener('scroll', markTabOverflow, { passive: true });
  window.addEventListener('resize', markTabOverflow);
  if (typeof ResizeObserver === 'function') new ResizeObserver(markTabOverflow).observe(tabs);
  markTabOverflow();

  // ---- current route ---------------------------------------------------------------------------------
  function setRoute(section, page, toc = []) {
    for (const tab of tabs.children) {
      const on = Boolean(section) && tab.dataset.section === section.id;
      if (on) tab.setAttribute('aria-current', 'true');
      else tab.removeAttribute('aria-current');
      if (on) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    for (const sec of sidebar.querySelectorAll('.nav-section')) {
      const current = Boolean(section) && sec.dataset.section === section.id;
      sec.classList.toggle('is-current', current);
      for (const li of sec.querySelectorAll('.nav-list > li')) {
        const link = li.querySelector('.nav-link');
        const active = current && page && li.dataset.page === page.id;
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
        li.querySelector('.nav-toc')?.remove();
        if (active && toc.length > 1) {
          li.append(el('ul', { class: 'nav-toc', 'aria-label': 'On this page' }, toc.map((t) => el('li', {},
            el('a', {
              href: router.href(section.id, page.id, router.params(), t.anchor),
              onclick: (e) => {
                e.preventDefault();
                closeMenu();
                document.getElementById(t.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                router.replace(section.id, page.id, router.params(), t.anchor);
              },
            }, t.title)))));
        }
      }
    }
    closeMenu();
  }

  function setManifest(manifest) {
    if (!manifest || !manifest.built) return;
    built.hidden = false;
    built.textContent = `Data built: ${ctx.format.dateTime(manifest.built)}`;
    built.title = manifest.built;
  }

  updateTheme();
  updatePins();

  return { header, main, pageHost, footer, setRoute, setManifest, updatePins, updateTheme, closeMenu, openMenu };
}
