/**
 * Data access (`ctx.data`): cached fetches of the generated JSON files in docs/data/ (written by
 * build/build_data.py) and the `Scores` class - the only place where per-seed numbers are aggregated.
 *
 *   ctx.data.json('scores.json')     any file under docs/data/ (rejects with a DataError if missing)
 *   ctx.data.scores()                -> Scores (see below)
 *   ctx.data.knockdowns(line), spaces(line), alignment(), settings(), attention(), dataset(),
 *   depmapStrength(), index()        the files described in DEVELOPER.md, "Data files"
 *   ctx.data.manifest()              manifest.json, or null when the data have not been built
 *   ctx.data.has('index.json')       -> true / false / null (null = no manifest to tell)
 *   ctx.data.text('content/x.md')    any text file under docs/ (resolves null when it does not exist)
 *   ctx.data.yaml('config/x.yaml')   a parsed YAML file under docs/ (rejects if missing)
 *
 * Aggregation rules (DEVELOPER.md): a stored value is the mean over a line's test knockdowns for one
 * seed. Per line: mean ± SD over the seeds present. All lines: for each seed, the mean over the lines
 * the set has for that metric (only seeds present in every one of those lines), then mean ± SD over
 * those seeds. SD is the sample standard deviation (n - 1) and null with a single seed.
 */

export class DataError extends Error {
  constructor(path, problem) {
    super(`Data file ${path} ${problem}.`);
    this.name = 'DataError';
    this.path = path;
  }
}

const FETCH_OPTIONS = { cache: 'no-cache' }; // revalidate, so a rebuilt site shows new numbers at once

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Sample standard deviation (n - 1); null for fewer than two values. */
export function sampleSd(xs) {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

function summarise(seedRows) {
  const values = seedRows.map((r) => r.value);
  return {
    mean: mean(values),
    sd: sampleSd(values),
    nSeeds: values.length,
    seeds: seedRows.map((r) => ({ ...r })),
  };
}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

export class Scores {
  /**
   * @param {object} raw       parsed scores.json: {lines, sets, metrics, rows: [[set, line, seed, metric, value, n]], notes}
   * @param {object} registry  ctx.registry (metric directions)
   */
  constructor(raw, registry) {
    this.raw = raw;
    this.registry = registry;
    this._sets = (raw.sets || []).map(String);
    this._lines = (raw.lines || []).map(String);
    this._metrics = (raw.metrics || []).map(String);
    this.notes = raw.notes || {};
    this._overallCache = new Map();
    // index: set -> metric -> line -> [{seed, value, n}] sorted by seed
    this._index = new Map();
    for (const row of raw.rows || []) {
      const [si, li, seed, mi, value, n] = row;
      if (!isNumber(value)) continue;
      const set = this._sets[si];
      const line = this._lines[li];
      const metric = this._metrics[mi];
      if (set === undefined || line === undefined || metric === undefined) continue;
      let byMetric = this._index.get(set);
      if (!byMetric) this._index.set(set, (byMetric = new Map()));
      let byLine = byMetric.get(metric);
      if (!byLine) byMetric.set(metric, (byLine = new Map()));
      let list = byLine.get(line);
      if (!list) byLine.set(line, (list = []));
      list.push({ seed, value, n: isNumber(n) ? n : null });
    }
    for (const byMetric of this._index.values()) {
      for (const byLine of byMetric.values()) for (const list of byLine.values()) list.sort((a, b) => a.seed - b.seed);
    }
  }

  /** Set ids present in the file (file order). */
  sets() { return [...this._sets]; }

  /** Metric ids present in the file. */
  metrics() { return [...this._metrics]; }

  /** Line ids present in the file. */
  lines() { return [...this._lines]; }

  /** Note of a set from scores.json `notes` (or ''). */
  note(set) { return this.notes[set] || ''; }

  /** Does the set have any value for this metric? */
  has(set, metric) {
    const byLine = this._index.get(set)?.get(metric);
    return Boolean(byLine && byLine.size);
  }

  /** Lines (file order) where the set has this metric. */
  linesOf(set, metric) {
    const byLine = this._index.get(set)?.get(metric);
    return byLine ? this._lines.filter((l) => byLine.has(l)) : [];
  }

  /**
   * Mean ± SD over the seeds of one line: {mean, sd, nSeeds, seeds: [{seed, value, n}], line} or null.
   * line = 'all' (or null) gives overall().
   */
  value(set, line, metric) {
    if (line === 'all' || line === null || line === undefined) return this.overall(set, metric);
    const list = this._index.get(set)?.get(metric)?.get(line);
    if (!list || !list.length) return null;
    return { ...summarise(list), line };
  }

  /**
   * All lines: per seed the mean over the set's lines for this metric (seeds present in every one of
   * those lines only), then mean ± SD over the seeds.
   * -> {mean, sd, nSeeds, seeds: [{seed, value, n, nLines}], lines: [ids], missingLines: [ids], line: 'all'} or null
   * `missingLines`: lines where the set has other metrics but not this one.
   */
  overall(set, metric) {
    const key = `${set}\u0000${metric}`;
    if (this._overallCache.has(key)) return this._overallCache.get(key);
    let result = null;
    const byLine = this._index.get(set)?.get(metric);
    if (byLine && byLine.size) {
      const lines = this._lines.filter((l) => byLine.has(l));
      let common = null;
      for (const l of lines) {
        const seeds = new Set(byLine.get(l).map((r) => r.seed));
        common = common ? new Set([...common].filter((s) => seeds.has(s))) : seeds;
      }
      const perSeed = [...(common || [])].sort((a, b) => a - b).map((seed) => {
        const rows = lines.map((l) => byLine.get(l).find((r) => r.seed === seed));
        const ns = rows.map((r) => r.n);
        return {
          seed,
          value: mean(rows.map((r) => r.value)),
          n: ns.every(isNumber) ? ns.reduce((a, b) => a + b, 0) : null,
          nLines: rows.length,
        };
      });
      if (perSeed.length) {
        const anyLines = new Set();
        for (const m of this._index.get(set).values()) for (const l of m.keys()) anyLines.add(l);
        result = {
          ...summarise(perSeed),
          lines,
          missingLines: this._lines.filter((l) => anyLines.has(l) && !byLine.has(l)),
          line: 'all',
        };
      }
    }
    this._overallCache.set(key, result);
    return result;
  }

  /** 'higher' | 'lower' (metrics.yaml; default higher). */
  direction(metric) {
    return this.registry?.metric(metric)?.direction === 'lower' ? 'lower' : 'higher';
  }

  /** Is value a better than value b for this metric? */
  better(metric, a, b) {
    return this.direction(metric) === 'lower' ? a < b : a > b;
  }

  /**
   * Ranks of the given sets on a metric: Map(set -> rank), 1 = best (direction from metrics.yaml),
   * ties share a rank. Sets without a value are left out.
   */
  rank(setIds, metric, line = 'all') {
    const lower = this.direction(metric) === 'lower';
    const values = [];
    for (const id of setIds) {
      const v = this.value(id, line, metric);
      if (v && isNumber(v.mean)) values.push([id, v.mean]);
    }
    const out = new Map();
    for (const [id, x] of values) out.set(id, 1 + values.filter(([, y]) => (lower ? y < x : y > x)).length);
    return out;
  }

  /** Difference of means set - ref (null if either is missing). */
  delta(set, ref, metric, line = 'all') {
    const a = this.value(set, line, metric);
    const b = this.value(ref, line, metric);
    return a && b ? a.mean - b.mean : null;
  }

  /**
   * Share of the gap between a low reference (0) and a high reference (1) that the set closes:
   * (set - low) / (high - low). Defaults: Train Mean and the Upper Bound. null if anything is missing.
   */
  /**
   * Gap closed with the reason when it cannot be measured (used by the matrices, the KPI cards and the
   * {{g:...}} macro, so they all agree). line = 'all': the means over the lines where the set, Train Mean
   * and the Upper Bound all have values; a line id: that line only. Direction-aware by construction
   * ((model - TM) / (UB - TM) is positive when the model is better, whichever way the metric points).
   * -> {value, lines, partial, s, tm, ub} or {value: null, reason}
   */
  gapInfo(set, metric, line = 'all', low = 'train_mean', high = 'upper_bound') {
    const m = this.registry?.metric(metric);
    const lineLabel = (l) => this.registry?.lineLabel(l) ?? l;
    let ubLines = this.linesOf(high, metric);
    if (!ubLines.length) {
      return {
        value: null,
        reason: m && !m.ceiling
          ? 'Upper Bound not defined for this metric: Cell Eval 2 has no data ceiling for it, so the gap cannot be measured.'
          : 'Upper Bound not computed yet for this metric, so the gap cannot be measured.',
      };
    }
    const tmLines = new Set(this.linesOf(low, metric));
    let setLines = this.linesOf(set, metric);
    if (!setLines.length) return { value: null, reason: 'No value for this model and metric.' };
    if (line && line !== 'all') {
      if (!setLines.includes(line)) return { value: null, reason: `No value for ${lineLabel(line)}.` };
      if (!ubLines.includes(line)) return { value: null, reason: `The Upper Bound is not available for ${lineLabel(line)}.` };
      setLines = [line];
      ubLines = [line];
    }
    const common = setLines.filter((l) => tmLines.has(l) && ubLines.includes(l));
    if (!common.length) {
      return { value: null, reason: `The Upper Bound exists for ${ubLines.map(lineLabel).join(', ')} only, where this model has no value.` };
    }
    const avg = (id) => mean(common.map((l) => this.value(id, l, metric).mean));
    const sv = avg(set);
    const tm = avg(low);
    const ub = avg(high);
    if (ub === tm) return { value: null, reason: 'Upper Bound equals Train Mean here, so the gap is not defined.' };
    return { value: (sv - tm) / (ub - tm), lines: common, partial: common.length < setLines.length, s: sv, tm, ub };
  }

  gap(set, metric, line = 'all', low = 'train_mean', high = 'upper_bound') {
    const s = this.value(set, line, metric);
    const lo = this.value(low, line, metric);
    const hi = this.value(high, line, metric);
    if (!s || !lo || !hi || hi.mean === lo.mean) return null;
    return (s.mean - lo.mean) / (hi.mean - lo.mean);
  }
}

/** Add lookup helpers to a parsed knockdowns/<line>.json (non-enumerable, the raw fields stay as they are). */
function withKnockdownHelpers(raw) {
  const position = new Map((raw.genes || []).map((g, i) => [g, i]));
  Object.defineProperties(raw, {
    indexOf: { value: (gene) => (position.has(gene) ? position.get(gene) : -1) },
    /** value(set, metric, gene) -> number or null */
    value: {
      value: (set, metric, gene) => {
        const i = position.get(gene);
        const arr = raw.values?.[set]?.[metric];
        return i === undefined || !arr ? null : (arr[i] ?? null);
      },
    },
  });
  return raw;
}

/** Is `name` listed in the manifest's files (by key or path)? */
function manifestLists(manifest, name) {
  const files = manifest?.files;
  if (!files) return null;
  const want = String(name).replace(/^data\//, '');
  const entries = Array.isArray(files) ? files.map((f) => [f?.name ?? f?.path, f]) : Object.entries(files);
  return entries.some(([key, f]) => {
    const p = String((f && f.path) || '').replace(/^(docs\/)?data\//, '');
    return key === want || p === want || key === want.replace(/\.json$/, '');
  });
}

export function createData(ctx) {
  const cache = new Map();
  const once = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  };

  async function fetchText(path, { optional = false } = {}) {
    let res;
    try {
      res = await fetch(path, FETCH_OPTIONS);
    } catch (err) {
      if (optional) return null;
      throw new DataError(path, `could not be fetched (${err.message})`);
    }
    if (res.status === 404 && optional) return null;
    if (!res.ok) throw new DataError(path, res.status === 404 ? 'does not exist yet (run the data build: python build/build_data.py)' : `could not be loaded (HTTP ${res.status})`);
    return res.text();
  }

  async function fetchJson(path) {
    const text = await fetchText(path);
    try {
      return JSON.parse(text);
    } catch (err) {
      throw new DataError(path, `is not valid JSON (${err.message})`);
    }
  }

  const api = {
    DataError,

    /** Parsed JSON of docs/data/<rel>, cached. */
    json(rel) {
      return once(`json:${rel}`, () => fetchJson(`data/${rel}`));
    },

    /** Text of any file under docs/ (path relative to docs/), cached; null when it does not exist. */
    text(path) {
      return once(`text:${path}`, () => fetchText(path, { optional: true }));
    },

    /** Parsed YAML of a file under docs/ (path relative to docs/), cached. */
    yaml(path) {
      return once(`yaml:${path}`, async () => {
        const text = await fetchText(path);
        try {
          return window.jsyaml.load(text) ?? {};
        } catch (err) {
          throw new DataError(path, `is not valid YAML (${err.message})`);
        }
      });
    },

    scores() {
      return once('scores', async () => {
        const raw = await api.json('scores.json');
        const scores = new Scores(raw, ctx.registry);
        // Without configured lines (no manifest yet) take them from the scores file and redraw.
        if (ctx.registry && !ctx.registry.lines().length && scores.lines().length) {
          ctx.registry.setLines(scores.lines());
          if (typeof ctx.refresh === 'function') queueMicrotask(() => ctx.refresh());
        }
        return scores;
      });
    },

    knockdowns(line) {
      return once(`knockdowns:${line}`, async () => withKnockdownHelpers(await api.json(`knockdowns/${line}.json`)));
    },
    spaces(line) { return api.json(`spaces/${line}.json`); },
    alignment() { return api.json('alignment.json'); },
    settings() { return api.json('settings.json'); },
    attention() { return api.json('attention.json'); },
    dataset() { return api.json('dataset.json'); },
    depmapStrength() { return api.json('depmap_strength.json'); },
    index() { return api.json('index.json'); },

    /** manifest.json or null (not built yet). */
    manifest() {
      return once('manifest', () => fetchText('data/manifest.json', { optional: true })
        .then((t) => (t ? JSON.parse(t) : null))
        .catch((err) => {
          console.warn('[atlas] data/manifest.json could not be read:', err.message);
          return null;
        }));
    },

    /** Is a data file listed in the manifest? true / false, or null when there is no manifest. */
    async has(rel) {
      return manifestLists(await api.manifest(), rel);
    },

    /** Forget every cached file (the next call fetches again). */
    clear() {
      cache.clear();
    },
  };
  return api;
}
