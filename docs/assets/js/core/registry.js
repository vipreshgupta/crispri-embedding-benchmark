/**
 * Registries shared by the whole site.
 *
 * 1. Block components. Each file in assets/js/components/ registers one block type when it is loaded:
 *
 *      import { registerComponent } from '../core/registry.js';
 *      registerComponent('bar-chart', {
 *        async render(el, block, ctx) { ... },   // required: draw into `el`; throw Error('...') to show an error box
 *      });
 *
 *    Optional fields of a component definition:
 *      frame       'card' (default) draws the block as a card; 'plain' draws it without card chrome (text).
 *      rerenderOn  state changes that re-render the block; default ['theme', 'pinned'].
 *      update(el, block, ctx, change)   called instead of a re-render when the pinned models change
 *                  (change = {key: 'pinned', value: [ids]}).
 *    The `ctx` given to render() is the site ctx (DEVELOPER.md, "Front end") plus, per block:
 *      ctx.block, ctx.page, ctx.section   the block config and where it sits
 *      ctx.blockState   an object kept while the visitor stays on the site (remember picker choices here)
 *      ctx.onCleanup(fn)   run fn when the block is re-rendered or the page changes
 *      ctx.state.on(...)   listeners added through it are removed automatically with the block
 *
 * 2. The registry of rows, metrics, lines and pages (`ctx.registry`), built from docs/config/models.yaml,
 *    docs/config/metrics.yaml, docs/config/site.yaml and the cell lines of the data build. Components read
 *    them only through it, so adding an entry to a YAML file is enough to show it everywhere.
 */

const components = new Map();

/** Register (or replace) the component of a block type. */
export function registerComponent(type, def) {
  if (typeof type !== 'string' || !type) throw new Error('registerComponent: the block type must be a non-empty string');
  if (!def || typeof def.render !== 'function') {
    throw new Error(`registerComponent('${type}'): the definition needs a render(el, block, ctx) function`);
  }
  components.set(type, { frame: 'card', rerenderOn: ['theme', 'pinned'], ...def, type });
}

/** The component of a block type, or null. */
export function getComponent(type) {
  return components.get(type) || null;
}

/** All registered block types. */
export function componentTypes() {
  return [...components.keys()];
}

// -------------------------------------------------------------------------------------------------

const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** Fallback label of a cell line id when no label is configured. */
const lineFallbackLabel = (id) => String(id).toUpperCase();

const FILTER_KEYS = ['kind', 'kinds', 'group', 'groups', 'technique', 'head', 'base', 'flags',
  'exclude_flags', 'without_flags', 'line', 'secondary', 'where'];

export class Registry {
  /**
   * @param {object} cfg  {models: parsed models.yaml, metrics: parsed metrics.yaml, site: parsed site.yaml,
   *                      lines: [{id, label}] or ['k562', ...]}
   */
  constructor(cfg = {}) {
    this._groupMap = new Map();
    this._groupList = [];
    this._modelMap = new Map();
    this._modelList = [];
    this._metricGroupMap = new Map();
    this._metricMap = new Map();
    this._metricList = [];
    this._lineList = [];
    this._lineMap = new Map();
    this._sections = [];
    this.update(cfg);
  }

  /** Replace any of the registries (keys that are undefined are kept). */
  update({ models, metrics, site, lines } = {}) {
    if (models !== undefined) this._setModels(models || {});
    if (metrics !== undefined) this._setMetrics(metrics || {});
    if (site !== undefined) this._setSite(site || {});
    if (lines !== undefined) this.setLines(lines);
  }

  // ---- models ----------------------------------------------------------------------------------

  _setModels(doc) {
    this._groupMap = new Map();
    for (const g of asArray(doc.groups)) {
      if (!g || g.id === undefined) continue;
      const id = String(g.id);
      this._groupMap.set(id, { ...g, id, label: g.label ?? id });
    }
    this._groupList = [...this._groupMap.values()];

    this._modelMap = new Map();
    asArray(doc.models).forEach((m, order) => {
      if (!m || m.id === undefined) return;
      const id = String(m.id);
      if (this._modelMap.has(id)) console.warn(`[atlas] models.yaml: duplicate id "${id}" (the later entry is used)`);
      const group = this._groupMap.get(m.group);
      this._modelMap.set(id, {
        ...m,
        id,
        label: m.label ?? id,
        short: m.short ?? m.label ?? id,
        kind: m.kind ?? 'single',
        flags: asArray(m.flags).map(String),
        lines: m.lines ? asArray(m.lines).map(String) : null, // null = every line
        groupLabel: group?.label ?? m.group ?? '',
        groupColour: group?.colour ?? null,
        order,
      });
    });
    this._modelList = [...this._modelMap.values()];
  }

  /** Model entry (models.yaml fields + groupLabel, groupColour, flags[], lines[] | null) or null. */
  model(id) {
    return this._modelMap.get(id) || null;
  }

  /** Model group (models.yaml `groups`) or null. */
  group(id) {
    return this._groupMap.get(id) || null;
  }

  /** Model groups, optionally only those of one kind (or kinds). */
  groups(kind) {
    const kinds = asArray(kind);
    return this._groupList.filter((g) => !kinds.length || kinds.includes(g.kind));
  }

  /**
   * Models matching a selection. `spec` may be:
   *   undefined          every model, in models.yaml order
   *   'id' | ['a', 'b']  those models, in that order (unknown ids are skipped)
   *   {include: [...]}   those models, in that order
   *   {kind(s), group(s), technique, head, base, flags, exclude_flags, line, secondary: false, where}
   *                      models matching every given filter (models.yaml order), plus `include`d ids;
   *                      flags = required flags, exclude_flags = flags that hide a model,
   *                      secondary: false hides `secondary` models, line keeps models run on that line,
   *                      where = function(model) -> bool
   *   `exclude: [...]` removes ids in every form. This is the form of `sets:` in site.yaml blocks.
   */
  models(spec) {
    if (spec === null || spec === undefined) return [...this._modelList];
    if (typeof spec === 'string' || Array.isArray(spec)) return this._byIds(this._modelMap, asArray(spec), 'model');
    const include = asArray(spec.include ?? spec.ids);
    const filtered = FILTER_KEYS.some((k) => spec[k] !== undefined);
    let out;
    if (!filtered) {
      out = this._byIds(this._modelMap, include, 'model');
    } else {
      const extra = new Set(include.map(String));
      out = this._modelList.filter((m) => extra.has(m.id) || this._matches(m, spec));
      for (const id of extra) if (!this._modelMap.has(id)) console.warn(`[atlas] unknown model id "${id}"`);
    }
    const exclude = new Set(asArray(spec.exclude).map(String));
    return exclude.size ? out.filter((m) => !exclude.has(m.id)) : out;
  }

  /** Ids of models(spec). */
  ids(spec) {
    return this.models(spec).map((m) => m.id);
  }

  _matches(m, s) {
    const kinds = asArray(s.kinds ?? s.kind);
    if (kinds.length && !kinds.includes(m.kind)) return false;
    const groups = asArray(s.groups ?? s.group);
    if (groups.length && !groups.includes(m.group)) return false;
    for (const key of ['technique', 'head', 'base']) {
      const want = asArray(s[key]);
      if (want.length && !want.includes(m[key])) return false;
    }
    if (asArray(s.flags).some((f) => !m.flags.includes(f))) return false;
    if (asArray(s.exclude_flags ?? s.without_flags).some((f) => m.flags.includes(f))) return false;
    if (s.secondary === false && m.flags.includes('secondary')) return false;
    if (s.line && s.line !== 'all' && m.lines && !m.lines.includes(s.line)) return false;
    if (typeof s.where === 'function' && !s.where(m)) return false;
    return true;
  }

  _byIds(map, ids, what) {
    const out = [];
    for (const raw of ids) {
      const e = map.get(String(raw));
      if (e) out.push(e);
      else console.warn(`[atlas] unknown ${what} id "${raw}"`);
    }
    return out;
  }

  /** Does the model carry this flag (secondary, experimental, hidden_in_matrix, ...)? */
  hasFlag(id, flag) {
    return Boolean(this._modelMap.get(id)?.flags.includes(flag));
  }

  /** Was the model run on this line? ('all' -> true) */
  available(id, line) {
    const m = this._modelMap.get(id);
    if (!m) return false;
    return !line || line === 'all' || !m.lines || m.lines.includes(line);
  }

  // ---- metrics ---------------------------------------------------------------------------------

  _setMetrics(doc) {
    this._metricGroupMap = new Map();
    for (const g of asArray(doc.groups)) {
      if (!g || g.id === undefined) continue;
      const id = String(g.id);
      this._metricGroupMap.set(id, { ...g, id, label: g.label ?? id });
    }
    this._metricMap = new Map();
    asArray(doc.metrics).forEach((m, order) => {
      if (!m || m.id === undefined) return;
      const id = String(m.id);
      this._metricMap.set(id, {
        ...m,
        id,
        label: m.label ?? id,
        short: m.short ?? m.label ?? id,
        direction: m.direction === 'lower' ? 'lower' : 'higher',
        digits: Number.isInteger(m.digits) ? m.digits : 3,
        groupLabel: this._metricGroupMap.get(m.group)?.label ?? m.group ?? '',
        order,
      });
    });
    this._metricList = [...this._metricMap.values()];
  }

  /** Metric entry (metrics.yaml fields; direction and digits always set) or null. */
  metric(id) {
    return this._metricMap.get(id) || null;
  }

  /** Metric group (metrics.yaml `groups`) or null. */
  metricGroup(id) {
    return this._metricGroupMap.get(id) || null;
  }

  metricGroups() {
    return [...this._metricGroupMap.values()];
  }

  /**
   * Metrics matching a selection: undefined (all) | 'id' | ['a', 'b'] (that order) |
   * {group(s), in_matrix, vcc, ceiling, source, ids}.
   */
  metrics(spec) {
    if (spec === null || spec === undefined) return [...this._metricList];
    if (typeof spec === 'string' || Array.isArray(spec)) return this._byIds(this._metricMap, asArray(spec), 'metric');
    const groups = asArray(spec.groups ?? spec.group);
    const ids = spec.ids ? new Set(asArray(spec.ids)) : null;
    const flag = (m, key) => spec[key] === undefined || Boolean(m[key]) === Boolean(spec[key]);
    const sources = asArray(spec.source);
    return this._metricList.filter((m) => (!groups.length || groups.includes(m.group))
      && (!ids || ids.has(m.id))
      && (!sources.length || sources.includes(m.source))
      && flag(m, 'in_matrix') && flag(m, 'vcc') && flag(m, 'ceiling'));
  }

  // ---- cell lines --------------------------------------------------------------------------------

  /** Set the cell lines: ['k562', ...] or [{id, label}, ...] (display order). */
  setLines(list) {
    this._lineList = asArray(list).map((l) => {
      if (typeof l === 'string') return { id: l, label: lineFallbackLabel(l) };
      if (l && l.id !== undefined) return { ...l, id: String(l.id), label: l.label ?? lineFallbackLabel(l.id) };
      return null;
    }).filter(Boolean);
    this._lineMap = new Map(this._lineList.map((l) => [l.id, l]));
  }

  /** [{id, label}] in display order. */
  lines() {
    return this._lineList.map((l) => ({ ...l }));
  }

  /** {id, label} or null. */
  line(id) {
    return this._lineMap.get(id) || null;
  }

  /** Label of a line id; 'all' -> 'All lines'. */
  lineLabel(id) {
    if (id === 'all') return 'All lines';
    if (id === null || id === undefined) return '';
    return this._lineMap.get(id)?.label ?? lineFallbackLabel(id);
  }

  // ---- labels and colours of any id ------------------------------------------------------------------

  /** Display label of a model, metric, line, model group or metric group id (else the id itself). */
  label(id) {
    if (id === null || id === undefined) return '';
    if (id === 'all') return 'All lines';
    return this._modelMap.get(id)?.label
      ?? this._metricMap.get(id)?.label
      ?? this._lineMap.get(id)?.label
      ?? this._groupMap.get(id)?.label
      ?? this._metricGroupMap.get(id)?.label
      ?? String(id);
  }

  /** Short label of a model (else label()). */
  short(id) {
    return this._modelMap.get(id)?.short ?? this._metricMap.get(id)?.short ?? this.label(id);
  }

  /**
   * Raw colour from models.yaml of a model (its own `colour`, else its group's) or of a group id.
   * Components should prefer ctx.colours.model(id), which is theme-aware and knows the reference tokens.
   */
  colour(id) {
    const m = this._modelMap.get(id);
    if (m) return m.colour ?? m.groupColour ?? null;
    return this._groupMap.get(id)?.colour ?? null;
  }

  // ---- site sections and pages -------------------------------------------------------------------

  _setSite(site) {
    this._defaultRoute = typeof site.default === 'string' ? site.default : null;
    // old 'section/page' -> new 'section/page' (pages that moved keep their old addresses working)
    this._aliases = new Map(Object.entries(site.aliases && typeof site.aliases === 'object' ? site.aliases : {})
      .map(([k, v]) => [String(k).replace(/^\/+|\/+$/g, ''), String(v).replace(/^\/+|\/+$/g, '')]));
    // path entries: 'section/page' or a list of them (one step made of several pages)
    const clean = (p) => String(p).replace(/^\/+|\/+$/g, '');
    this._path = [];
    asArray(site.path).forEach((entry, step) => {
      for (const ref of asArray(entry)) this._path.push({ ref: clean(ref), step });
    });
    this._sections = asArray(site.sections).filter((s) => s && s.id !== undefined).map((s) => ({
      ...s,
      id: String(s.id),
      label: s.label ?? String(s.id),
      pages: asArray(s.pages).filter((p) => p && p.id !== undefined).map((p) => ({
        ...p,
        id: String(p.id),
        label: p.label ?? String(p.id),
        hidden: Boolean(p.hidden),
        blocks: asArray(p.blocks).filter((b) => b && typeof b === 'object'),
      })),
    }));
  }

  /** Sections of site.yaml (with normalised pages). */
  sections() {
    return this._sections;
  }

  section(id) {
    return this._sections.find((s) => s.id === id) || null;
  }

  /** {section, page} or null. */
  page(sectionId, pageId) {
    const section = this.section(sectionId);
    const page = section?.pages.find((p) => p.id === pageId);
    return page ? { section, page } : null;
  }

  /** The home page: site.yaml `default` ('section/page'), else the first page. {section, page} or null. */
  defaultPage() {
    if (this._defaultRoute) {
      const [s, p] = this._defaultRoute.split('/');
      const hit = p ? this.page(s, p) : (this.section(s)?.pages[0] ? { section: this.section(s), page: this.section(s).pages[0] } : null);
      if (hit) return hit;
      console.warn(`[atlas] site.yaml default "${this._defaultRoute}" is not a page; using the first page`);
    }
    const first = this._sections.find((s) => s.pages.length);
    return first ? { section: first, page: first.pages[0] } : null;
  }

  /**
   * Every page in site order: [{section, page, index}]. Pages with `hidden: true` are included (they are
   * reachable by link and search); pass {visible: true} to leave them out (page list, pager).
   */
  pages({ visible = false } = {}) {
    const out = [];
    for (const section of this._sections) {
      for (const page of section.pages) if (!visible || !page.hidden) out.push({ section, page, index: out.length });
    }
    return out;
  }

  /**
   * Where an old address now lives: alias('alignment', 'umap') -> {section, page} of site.yaml `aliases`
   * ('alignment/umap: genes/umap'), or null. An alias that points nowhere is ignored with a warning.
   */
  alias(sectionId, pageId) {
    const target = this._aliases?.get(`${sectionId}/${pageId}`) ?? (pageId ? null : this._aliases?.get(String(sectionId)));
    if (!target) return null;
    const [s, p] = target.split('/');
    const hit = p ? this.page(s, p) : (this.section(s)?.pages[0] ? { section: this.section(s), page: this.section(s).pages[0] } : null);
    if (!hit) console.warn(`[atlas] site.yaml alias "${sectionId}/${pageId}" -> "${target}" points to no page`);
    return hit;
  }

  /** page(), falling back to the aliases of moved pages. */
  resolvePage(sectionId, pageId) {
    return this.page(sectionId, pageId) || this.alias(sectionId, pageId);
  }

  /**
   * The "Start here" reading path (site.yaml `path`): [{section, page, step}] in reading order (unknown
   * entries skipped; `step` is 0-based, pages grouped in one path entry share it), and the position of a
   * page in it: pathIndex(section, page) -> 0-based index or -1. pathSteps() = number of steps.
   */
  path() {
    return (this._path || []).map(({ ref, step }) => {
      const [s, p] = ref.split('/');
      const hit = this.resolvePage(s, p);
      return hit ? { ...hit, step } : null;
    }).filter(Boolean);
  }

  pathSteps() {
    return (this._path || []).reduce((n, x) => Math.max(n, x.step + 1), 0);
  }

  pathIndex(sectionId, pageId) {
    return this.path().findIndex((x) => x.section.id === sectionId && x.page.id === pageId);
  }

  /** First page containing a block of this type: {section, page, block} or null. */
  findBlock(type) {
    for (const { section, page } of this.pages()) {
      const block = page.blocks.find((b) => b.type === type);
      if (block) return { section, page, block };
    }
    return null;
  }
}
