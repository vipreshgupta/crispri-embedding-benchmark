# Developer guide

This site is a **static, config-driven results atlas**. Three rules keep it easy to extend:

1. **Pages are configuration.** Sections, pages and the blocks on each page live in
   `docs/config/site.yaml`. Adding a page never needs JavaScript.
2. **Rows and metrics are registries.** Every model/baseline/control is an entry in
   `docs/config/models.yaml`; every metric in `docs/config/metrics.yaml`. Components read them;
   nothing is hard-coded in the UI.
3. **Numbers are data files.** `build/build_data.py` turns the benchmark outputs into JSON under
   `docs/data/`. The browser only reads those files. Re-run the build when results change.

```
docs/                    the website (GitHub Pages serves this folder)
  index.html             shell: loads CSS, vendor libraries, assets/js/main.js
  assets/css/site.css    all styles (theme tokens at the top)
  assets/js/main.js      boot: load configs, build navigation, route, render blocks
  assets/js/core/        shared services (registry, data, details, tooltip, state, router, ui, format, colours, markdown, plotly, zoom)
  assets/js/components/  one file per block type; index.js imports them all
  assets/vendor/         pinned third-party libraries (no CDN needed at run time)
  config/                site.yaml, models.yaml, metrics.yaml, findings.yaml, diagrams/*.yaml
  content/               markdown texts, one file per page section
  data/                  generated JSON (do not edit by hand)
build/                   Python data build (run in the embpy environment)
  build_data.py          runs the sources, writes docs/data/manifest.json
  common.py              paths, lines, registries, JSON writing
  config.yaml            lines, seeds, fusion views, analysis settings
  paths.example.yaml     copy to paths.local.yaml (not committed) and set local result locations
  sources/*.py           one module per data file family (scores, knockdowns, spaces, ceiling, ...)
tests/                   check_data.py (numbers), test_site.py (browser), check_public.py (safety)
```

## Running

```bash
# view locally (ES modules need http, not file://)
python -m http.server 8000 -d docs      # then open http://localhost:8000

# rebuild the data (embpy environment: embpy, embpy_repro, cell_eval2 installed)
python build/build_data.py                # every light source (incl. depmap_strength: a few minutes per line)
python build/build_data.py --only scores knockdowns
python build/build_data.py --heavy        # also the heavy sources: ceiling, spaces, s1_umap, s2_umap
python build/build_data.py --lines k562   # line-wise sources rebuild K562 and keep the other lines
python -m build.sources.ceiling [line ...]          # heavy: Cell Eval 2 data ceiling (one line at a time;
                                                    # cached in build/cache/ceiling, read by scores)
python -m build.sources.spaces [line ...]           # heavy: UMAPs + neighbours (minutes per line)
python -m build.sources.spaces --names-only [line]  # only (re)name the response groups by GO term
python -m build.sources.depmap_strength [line ...]  # moderately heavy, one line at a time
python -m build.sources.s1_umap [part ...]          # heavy: the S1 maps (lines|k562|rpe1|hepg2|jurkat|png)
python -m build.sources.s2_umap [line ...]          # the S2 maps (~30 s for all four; run after knockdowns)
# the real response of the alignment sources (scanpy-way delta) comes from build/delta.py,
# cached in build/cache/delta/<line>.npz (delete a file to recompute that line)

# checks
python tests/check_data.py                # numbers on the site vs the result files
python tests/test_site.py                 # every page in a headless browser (needs playwright)
python tests/check_public.py              # no private paths, e-mails, tokens, hostnames
```

## How to add things

| I want to add | Do this |
|---|---|
| a page | add it under a section in `docs/config/site.yaml` with its blocks; text goes in `docs/content/<section>/<page>.md` |
| a section (tab) | add a section with `id`, `label`, `pages` to `site.yaml` |
| a model / fusion run / control | add an entry to `models.yaml` with `results` pointing at its outputs; run `python build/build_data.py --only scores knockdowns settings` |
| a metric | add an entry to `metrics.yaml`; if it is a Cell Eval 2 column it is picked up by the scores source automatically, otherwise add its computation to `build/sources/scores.py` |
| a new cell line | add it to `build/config.yaml` `lines`, rebuild |
| a key finding | add a card to `docs/config/findings.yaml` |
| a diagram | add `docs/config/diagrams/<name>.yaml` and a `flow-diagram` block |
| a new kind of chart | add `docs/assets/js/components/<type>.js` (see "Components"), add `'<type>'` to `MODULES` in `components/index.js`, use `type: <type>` in `site.yaml` |
| a details view | call `registerDetails(type, render, {title, subtitle, kicker})` (core/details.js) in a module listed in `MODULES` |

---

## Registries

### `models.yaml`
`groups` (id, label, kind, colour) and `models` (id, label, short, kind, group, description, details,
source, dims, variants, technique, head, base, variant, results, alignment_space, lines, flags).
`kind` ∈ single | fusion | baseline | reference | control. `flags` may contain `secondary` (hidden by
default in matrices, shown with "show all"), `experimental`, `hidden_in_matrix`, `known_issue` (a small
"known issue" badge next to the name in matrices, bar charts, model cards, the gene explorer and the details
panel; its tooltip is the first sentence of `description`, which should say what the issue is). Rows show
`label`; `short` is only for tight axis ticks (chart axes, point labels, control runs under their base run).
`results` tells the build where numbers live:
`single_key` (embedding_key in `<line>/cell_benchmark/stats/selected.parquet`),
`baseline_key` (model in `stats/baselines.parquet`), `random_keys` (averaged),
`fusion_run` (folder in `<line>/fusion_benchmark/`), `ceiling: true` (Cell Eval 2 data ceiling).

### `metrics.yaml`
```yaml
groups:
  - {id: identity, label: "Identity", question: "Is the prediction closest to its own knockdown?"}
metrics:
  - id: pds_cosine            # = the Cell Eval 2 column name when there is one
    label: pds cosine
    short: Identity, cosine distance
    group: identity           # identity | pattern | error | de | composite | alignment
    direction: higher         # higher | lower
    range: [0, 1]
    chance: 0.5               # value of a random guess (null if not meaningful)
    digits: 3
    source: Cell Eval 2       # Cell Eval 2 | ours | VCC | embpy
    vcc: true                 # part of the Virtual Cell Challenge metrics
    in_matrix: true           # offered as a block in benchmark matrices
    ceiling: true             # Cell Eval 2 defines a data ceiling (Upper Bound) for it
    definition: |             # markdown, plain language first, then precise
    formula: '\mathrm{pds} = 1 - \frac{\mathrm{rank}}{N-1}'   # KaTeX, optional
    notes: |                  # caveats (seed availability, ...)
```
Metric ids used by the build and the site:

| group | ids |
|---|---|
| identity | `pds_cosine`, `pds_l1`, `pds_l2` |
| pattern | `delta_pearson` |
| error | `pooled_r2`, `delta_mse`, `delta_mae`, `normalised_error` |
| de | `de_wilcoxon_overlap`, `de_wilcoxon_direction_match`, `de_wilcoxon_lfc_nmae`, `de_wilcoxon_direction_fidelity_yield_raw`, `de_wilcoxon_direction_reach_raw`, `de_wilcoxon_sig_jaccard` |
| composite | `vcc_score`, `ce2_score` |
| alignment | `mutual_knn`, `tsi`, `qsi`, `linear_cka`, `procrustes`, `cca_top10` (in alignment.json, not scores.json) |

### `site.yaml`
```yaml
title: ...
subtitle: ...
repo: https://github.com/vipreshgupta/crispri-embedding-benchmark
default: overview/summary   # home page (section/page); else the first page
lines:                      # cell lines in display order (else manifest.json lines, else scores.json)
  - {id: k562, label: K562}
path: [overview/summary, [setup/task, setup/metrics], ...]   # "Start here" reading path: on these pages
                            # the pager follows the path and says "Next step k/N" (core/page.js); a list is one
                            # step of several pages ("Step 2/5 continued"); elsewhere it follows the page list
aliases:                    # old address -> new address of pages that moved; old links and bookmarks still work
  alignment/umap: genes/umap   # (page.js resolve, [[page:...]] links, findings links, the search)
details:                    # optional: headline metrics of the model details view
  main_metrics: [pds_cosine, delta_pearson, pooled_r2, de_wilcoxon_overlap, vcc_score]
sections:
  - id: s2
    label: S2 · unseen knockdown
    pages:
      - id: embeddings
        label: Every embedding
        summary: one line shown in the sidebar tooltip and page header
        hidden: false       # true: reachable by link and search, but not in the page list or the pager
        blocks:
          - type: benchmark-matrix
            title: ...
            intro: markdown (short)
            howto: markdown ("How to read this")
            source: text (where the numbers come from)
            ...component options...
```
Common block keys: `type`, `id` (anchor), `title`, `intro`, `howto`, `hint`, `source`, `width` (`full` | `half`).
`hint`: the muted one-line hint under the title; interactive block types (matrix, charts, heatmap, scatter,
tables, KPIs) get "Hover for numbers · click for details" by default, `hint: false` removes it.

Page layout rule (UX review 2026-12): a page starts with a short markdown lead (2–3 lines), then the main
chart (its "How to read this" goes in the block's `howto:`), then a second markdown block with the rest of
the text, `src: <same path>_more.md` (e.g. `s2/embeddings_more.md`). A missing file shows "Text coming soon".
When a markdown block comes before the first titled chart, the page header shows a "Skip to the chart" link.
The home page has no breadcrumbs and shows the data build date (manifest.json `built`) under the subtitle.
Each component documents its own options at the top of its file. `benchmark-matrix`: `sets`, `references`,
`metrics`, `metric_picker`, `show_all_toggle`, `sort` (`score` | `registry`), `summary` (`[overall, gap]`),
`planned_columns` (hatched, drawn in the first metric block only), `group_by` (bool: start grouped by model
group) and `view` (`values` | `rank` | `delta` = difference to Train Mean). Rows always show the model's
`label`; models flagged `hidden_in_matrix`, `secondary` or `experimental` are hidden unless listed in
`include` or "Show all runs" is on. On phones (≤ 640 px) the matrix starts compact (name, 4-line mean, gap
closed) with a "Per-line columns" toggle; then the name column is sticky and a fade + "swipe" caption show
that it scrolls. `kpis` items: `{label, set, metric, line, compare, gap}`; `gap: true` adds "X% of the way
from Train Mean to the Upper Bound" (same numbers as the matrices' "Gap closed").

### `findings.yaml`
`findings: [{id, title, text (markdown, may use macros), value: {set, metric, line}, link: "section/page", anchor}]`
`anchor` (optional): the block the "See the evidence" link jumps to - a block anchor of the `link` page (its
`id`, else its slugged title, e.g. `key-contrasts`) or a full `section/page/block`. Findings are also searchable.

### `diagrams/<name>.yaml`
```yaml
title: Attention pooling
columns: 5                       # layout grid
nodes:
  - {id: emb, label: "9 embeddings", sub: "50-d each", col: 0, row: 0, kind: input, info: "markdown shown on hover/click"}
edges:
  - {from: emb, to: enc, label: "per embedding"}
```

---

## Data files (`docs/data/`)

All files are compact UTF-8 JSON written by `build/common.py:write_json` (≤ 6 significant digits,
`null` for missing). Every file has `"schema": 1`. Lines are referenced by id (`k562`, `rpe1`, `hepg2`,
`jurkat`), models by `models.yaml` id, metrics by `metrics.yaml` id.

### `manifest.json`
`{schema, built (ISO time), files: {name: {path, bytes}}, sources: {name: text}, lines: [...]}`

### `scores.json` - aggregate numbers (one value per set × line × seed × metric)
```json
{"schema":1, "lines":["k562",...], "sets":["train_mean",...], "metrics":["pds_cosine",...],
 "rows":[[set_index, line_index, seed, metric_index, value, n_knockdowns], ...],
 "notes": {"<set>": "text"}}
```
* a value is the **mean over the line's test knockdowns** of that seed (9 folds → all knockdowns once);
* `pooled_r2` = mean over the seed's folds of `1 - Σ delta_mse(model) / Σ delta_mse(Train Mean)`
  (a knockdown the model lacks counts as Train Mean);
* `normalised_error` = `Σ expr_mse_unbiased_capped / Σ expr_distance_unbiased` over the knockdowns;
* `upper_bound`: seed = the ceiling's split seed; metrics without a Cell Eval 2 ceiling are absent;
* composite scores (`vcc_score`, `ce2_score`) are computed with Cell Eval 2's own scoring functions
  against Train Mean of the same line and seed;
* a metric missing for a seed (e.g. DE metrics of single embeddings exist for seed 0 only) has no row.

Client-side aggregation (core `Scores`, the only place this happens):
per line → mean ± SD over the seeds present; **all lines** → for each seed the mean over the set's
lines (only seeds present in every line), then mean ± SD over seeds. SD is `null` with one seed.
Comparisons pair the split seeds: differences, gap closed and ranks compare two sets on the seeds both have
(a seed-0-only run against the other's seed-0 value, not its 3-seed mean); the difference of the means is
used only without a shared seed or, for all lines, when the two cover different lines. The Upper Bound is
never paired (its seeds are random half-splits of the cells).

### `knockdowns/<line>.json` - one value per knockdown
```json
{"schema":1, "line":"k562", "genes":[...], "cells":[n per gene],
 "folds":{"<gene>":["s0-f2","s1-f0","s2-f1"]},
 "metrics":["pds_cosine","delta_pearson","delta_mse","delta_mae","pds_l1","de_wilcoxon_overlap","de_wilcoxon_direction_match"],
 "sets":[...], "values":{"<set>":{"<metric>":[v per gene or null]}},
 "seeds":{"<set>":{"<metric>":[0,1,2]}},
 "fallback":{"<set>":{"<gene>":[seeds]}}, "method":{...}}
```
Values are means over the seeds where the knockdown has the metric; `seeds[set][metric]` lists those seeds
(they differ by set, e.g. DE metrics of single embeddings: seed 0). `fallback[set][gene]` = the seeds in
which the knockdown was predicted by the Train Mean fallback (no embedding for the gene). `method`
describes each field. `ctx.data.knockdowns(line)` adds `indexOf(gene)` and `value(set, metric, gene)`.

### `spaces/<line>.json` - UMAPs and neighbours (genes with all nine fusion embeddings)
```json
{"schema":1, "line":"k562", "genes":[...], "k":10,
 "spaces":[{"id":"response","label":"Real response","kind":"response"}, {"id":"string_functional","label":"...","kind":"single"}, {"id":"fused_concat","kind":"fusion"}, ...],
 "umap":{"<space>":[[x,y],...]}, "neighbours":{"<space>":[[gene indices],...]},
 "shared":{"<space>":[number of the 10 neighbours also among the real-response 10]},
 "strength":[log response strength], "group":[response group id], "groups":[{"id","size","silhouette","name"}],
 "depmap_mean":[...], "n_cells":[...], "method":{...}}
```
Space ids: `response`, the nine model ids with `alignment_space`, `fused_concat`, `fused_cca`, `fused_procrustes`.
Each response group also has `go_term`, `go_id`, `go_overlap` (genes of the group in the term), `go_p`
(hypergeometric p) and `go_clear` (p < 1e-4 with ≥ 3 genes; `name` is the GO term then). The names are
added by the spaces build, or alone with `python -m build.sources.spaces --names-only`.

### `alignment.json`
```json
{"schema":1, "lines":["k562",...], "metrics":["mutual_knn","tsi","qsi","linear_cka","procrustes","cca_top10"],
 "spaces":[{"id","label","kind"}], "pair_spaces":[model ids], "n_genes":{"<line>":1156},
 "response":[{"line","space","metric","value","n","chance"}],  // space = model id or fused_* id
 "chance":{"<line>":{"mutual_knn":0.0087,"tsi":0.5,"qsi":0.5,"linear_cka":null,...}},
 "pairs":[{"metric","a","b","value","null"}], "n_pairs": 1674, "method": {..., "chance": text}}
```
`chance` of a response row is the chance level of that line, space and measure: 0.5 for TSI and QSI,
k / (n - 1) for shared neighbours, and for linear CKA, Procrustes and CCA (no closed form) the mean of the
measure over 50 shuffles of the genes. The per-line `chance` map has only the measures whose chance is the
same for every space (null for the others). `null` of a pair is its chance level, computed the same way.

### `settings.json` - what each model chose in each fold
```json
{"schema":1,
 "single":{"<set>":{"<line>":{"folds":[{"seed","fold","head","param","variant","energy"}], "summary":{"head":{"knn":0.97,"ridge":0.03},"param_mode":10,"variant_mode":"..."}}}},
 "best_single":{"<line>":[{"seed","fold","chosen"}]},
 "fusion":{"<set>":{"<line>":{"folds":[{"seed","fold","candidate":{...},"head_param","epochs","inner_energy"}], "summary":{...}}}}}
```

### `attention.json`
`{schema, views:[model ids], weights:{"<set>":{"<line>":{"mean":{view:w}, "folds":[{seed,fold,weights}]}}}, epochs:{...}, notes}`

### `dataset.json`
`{schema, lines:{"<line>":{n_knockdowns, n_cells, n_control_cells, n_panel_genes, cells_per_knockdown:{min,median,max}, n_alignment_genes,
evaluation:{n_cells, n_control_cells, max_cells_per_knockdown, cells_per_knockdown:{min,median,max}},
panel:{n_genes_screen, n_hvg, n_targets_added}}}, overlap:{knockdowns_in_n_lines:{"1":..}, panel_genes_shared_all, panel_genes_union, lines:[...]},
fields:{"<field>": plain-language explanation}}`
`evaluation` = the cells predictions are scored against (a seeded subsample); `fields` explains every key
(used for tooltips).

### `depmap_strength.json`
`{schema, lines:[...], n_genes:{"<line>":n}, rho:{"<line>":ρ}, cv:{"<model>":{"<line>":ρ}}, halves:[{line, half, metric, model, value, n}], method}`
`half` ∈ `all` | `strong` (response strength ≥ median) | `weak`; `n` = knockdowns compared.

### `index.json` - search index
`{schema, genes:{"<gene>":["k562",...]}}`

### `s1/scores.json` and `s2/scores.json` - one index per scenario

The `s1-*` blocks (heatmap, table, kpis, findings, markdown, umap) all read one index of this shape, named
by the block's `data:` key. S1 (unseen cell line) is written by `build/sources/s1.py`, S2 (unseen knockdown)
by `build/sources/s2.py`, which only reshapes `scores.json`, `settings.json` and `dataset.json` - it
recomputes nothing.
```json
{"schema":1, "scenario":"s2", "lines":[...], "sets":[...], "metrics":[{id,label,source,...}],
 "models":[{id,label,...}], "embeddings":[{id,label,kind}], "units":[{id,model,embedding,label}],
 "overview":[unit ids], "references":["train_mean","copy"|"upper_bound"], "compare_model":"emb",
 "rows":[[unit_index, line_index, set_index, metric_index, mean, sd, n_seeds], ...],
 "row_fields":["unit","line","set","metric","mean","sd","n_seeds"],
 "choices":{...}, "grids":{...}, "splits":{...}, "checks":{...}, "method":{...}}
```
`scenario` is absent in `s1/scores.json` (the loader defaults to `s1`); `grids` is S1 only.
A *unit* is one row of a heatmap: `<model>__<embedding>` (S1: `emb__depmap_1178`; S2: `single__string_functional`,
`fusion_knn__attention`, `ctrl_concat_knn__minus_string_functional`), or a plain id for a baseline or
reference. `scenario` changes the wording of the blocks; `references` names the rows drawn as dashed marks;
`compare_model` is the model the "Δ" view subtracts (absent = no such view).

### `s1/umap_lines.json`, `s1/umap_<line>.json`, `s2/umap_<line>.json` - the maps

PCA to 50 components without centring, then UMAP with 15 neighbours by cosine (`build/sources/s1_umap.py:Map`,
reused by `s2_umap.py`), over measured knockdown changes with the knocked-down genes left out.
S1 also places each method's predicted changes on the finished map with `UMAP.transform` (the map does not
move) and recomputes those predictions with the run's own code.
S2 hides a knockdown, not a line, and its predictions are cells the run does not keep, so its map carries
what the run recorded per knockdown instead:
```json
{"schema":1, "line":"k562", "perts":[...], "x":[...], "y":[...], "size":[RMS per knockdown], "cells":[...],
 "n_genes_used":1761, "seeds":[0,1,2], "n_folds":3, "folds":[[fold per knockdown] per seed],
 "same_fold":[[neighbours in the same fold] per seed], "n_neighbours":15,
 "metrics":[{id,label,digits,higher,chance,source}],
 "methods":[{unit, run, label, values:{"<metric>":[v per knockdown]},
             metrics:[{metric,seeds,scored}], fallback:[knockdown indexes]}],
 "summary":{...}, "method":{...}}
```
`perts`, `cells`, every value in `values` and every `fallback` index are **copied** from
`knockdowns/<line>.json` (which is why the file is written with 5 significant digits, as that one is);
`tests/check_data.py:check_s2_umap` reads them back from it, so the two can never drift apart.

---

## Front end

### Boot (`assets/js/main.js`)
1. load `config/site.yaml`, `models.yaml`, `metrics.yaml`, `findings.yaml` (js-yaml);
2. create `ctx` (below), apply the theme, build the top tabs (sections) and the left sub-page list;
3. route: `#/<section>/<page>?key=value` (default: first page of first section);
4. render each block: wrapper `<section class="block">` with header (title, ⓘ "How to read"
   toggle from `howto`), `intro`, body, footer (`source`); the component renders into the body;
   a component error shows a red box in that block only (the rest of the page still works).
5. on theme change or registry change, re-render the current page.

### `ctx` (passed to every component; also `window.atlas` for debugging)
```js
ctx.config        // {site, models, metrics, findings}
ctx.registry      // model(id), metric(id), group(id), models({kind, group, flags...}), metrics({group, in_matrix}),
                  // pages({visible}), resolvePage(s, p) (follows aliases), path(), pathIndex(s, p), findBlock(type),
                  // label(id), colour(id), lines() -> [{id,label}], line(id)
ctx.data          // json(relPath) (cached fetch from data/), scores(), knockdowns(line), spaces(line),
                  // alignment(), settings(), attention(), dataset(), depmapStrength(), index(), manifest(),
                  // has(relPath) (listed in the manifest?), text(path) / yaml(path) (any file under docs/;
                  // text resolves null when missing), clear()
ctx.details       // open(entity), close(), back(), forward(), current(), setTitle(title, subtitle),
                  // register(type, async (container, entity, ctx) => {...}, {title, subtitle, kicker})
ctx.tooltip       // show(event, content), move(event), hide(); content = {title, subtitle, rows:[[k,v]], note, hint} or HTML string
ctx.state         // get(key), set(key, value), on(key, fn); keys: pinned (array of set ids), theme
ctx.router        // go(section, page, params), params(), setParams(obj) (replaceState, no re-render), current()
                  // (main.js closes the details drawer whenever the section or page changes)
ctx.ui            // el(tag, attrs, children), select(...), segmented(...), checkbox(...), searchBox(...), issueBadge(id),
                  // legend(...), note(...), loading(el), empty(el, text), downloadCsv(name, rows)
ctx.format        // num(v, digits), metric(id, v), meanSd({mean, sd}, id), pct(v), signed(v, digits), int(v)
ctx.colours       // group(id), model(id), shade(hex, t), textOn(hex), token(name), sequential(t), diverging(t)
ctx.md            // render(el, markdownText) with macros (below) and KaTeX
ctx.plotly        // layout(overrides), config(overrides), hoverlabel() — theme-aware Plotly defaults
ctx.zoom          // hover zoom (core/zoom.js), mouse/trackpad only:
                  // table(tableEl, {cells: 'td.x', scale}) — enlarged copy of the hovered cell + its row and
                  //   column highlighted; give the cells and header cells of a column the same `data-zc`
                  // lens(plotEl, {magnification(), label(customdata), selected()}) — round magnifier with
                  //   point names for any Plotly scatter; ctx.plotly.purge removes it
```

`Scores` (from `ctx.data.scores()`):
`value(set, line, metric)` → `{mean, sd, nSeeds, seeds:[{seed, value, n}]}` or `null`;
`overall(set, metric)` → same shape plus `lines`; `has(set, metric)`; `sets()`; `metrics()`;
`rank(setIds, metric, line|'all')` → `Map(set → rank)` (1 = best, direction from metrics.yaml; 1 + the
number of sets better on the seeds the two share);
`pairedDelta(set, ref, metric, line|'all')` → `{mean, sd, nSeeds, seeds, paired, refAtSeeds, a, b, unpairedReason}`;
`delta(set, ref, metric, line|'all')` → its `mean` (seed-paired difference);
`gapInfo(set, metric, line|'all')` → `{value, lines, partial, paired, s, tm, ub}` or `{value: null, reason}`
(gap closed; set and Train Mean on their shared seeds); `gap(...)` → its `value`.

### Components
One file per block type in `assets/js/components/`, imported by `components/index.js`:
```js
import { registerComponent } from '../core/registry.js';
registerComponent('bar-chart', {
  async render(el, block, ctx) { /* draw into el; throw Error('message') to show an error box */ },
});
```
Optional fields of a definition: `frame: 'plain'` (no card chrome, for text), `rerenderOn` (state keys
that redraw the block; default `['theme', 'pinned']`), `update(el, block, ctx, change)` (called instead of a
redraw when the pinned models change), `stub: true` (placeholder while a component is being built).
The `ctx` given to `render` also has `ctx.block`, `ctx.page`, `ctx.section` (where the block sits),
`ctx.blockState` (an object kept while the visitor stays on the site, e.g. picker choices),
`ctx.onCleanup(fn)` (run when the block is redrawn or the page changes) and a `ctx.state.on` whose
listeners are removed with the block.

`components/index.js` lists every module in `MODULES`; adding a block type = adding its name there. Each
module is imported on its own, so a broken one only turns its blocks into error boxes. Modules that only
register details renderers (`details-entities`, `details-gene`) are optional: if one fails, a warning is
logged and the core's simple fallbacks are used.

Rules every component follows:
* **Hover** shows a tooltip (`ctx.tooltip.show`) with the item's essentials and "Click for details";
  **click** opens the details panel (`ctx.details.open(entity)`). Every mark, label and legend entry.
* Read everything from `ctx.registry` / `ctx.data`; never hard-code models, metrics or lines.
* Respect `ctx.state.pinned`: pinned models are highlighted.
* Colours from `ctx.colours` / CSS tokens only (light and dark themes).
* Missing data is shown, not hidden: grey cell / note with the reason (from metric or model notes).
* Keep the block responsive (works from 360 px wide); wide tables scroll inside the block.

### Details entities (`ctx.details.open`)
| type | fields | shows |
|---|---|---|
| `model` | `id` | description, flags, rank among the same kind (pds cosine, mean of the lines), headline numbers (all lines + per line, single-seed marked), control runs: seed-paired difference to the base run, chosen settings (settings.json), embedding weights (attention.json / settings.json), details, facts; actions pin, compare with Train Mean, show in matrix |
| `metric` | `id` | group question, plain and precise definition, formula, direction, range, chance, source, VCC / Upper Bound badges, models with values (by kind and seeds), top 5 (mean of the lines), Upper Bound per line, notes; alignment metrics: top spaces and chance per line from alignment.json |
| `cell` | `set, metric, line` (`all` for the 4-line mean) | mean ± SD, each seed, knockdowns, rank among the same kind, difference to Train Mean, Best single and Upper Bound, gap closed, notes (single seed, missing lines, Train Mean fallback count, scores.json note), the value on each line, links to the knockdown spread and the per-knockdown comparison |
| `gene` | `gene, line, space?` | cells, response strength, response group, DepMap effect, test folds, 10 nearest genes in the real response vs the space (shared marked), per-model results for this knockdown, links |
| `space` | `line, space` | what the space is, alignment values, method |
| `line` | `line` | dataset.json numbers in plain words (cells, scored subsample, gene panel, UMAP set), overlap with the other lines (index.json) |
| `html` | `title, html` | free content |

### Markdown macros (`ctx.md.render`)
* `{{v:SET:METRIC:LINE}}` → live value from scores.json, e.g. `{{v:best_single:pds_cosine:all}}` →
  "0.624 ± 0.004" (hover: tooltip, click: `cell` details). `LINE` = `all` or a line id. Optional fifth
  part: `:mean`, `:sd`, `:seeds` (number of seeds), `:n` (knockdowns), `:pct` (mean as a percentage).
* `{{d:SET:REF:METRIC:LINE}}` → live difference SET − REF, paired by split seed (`Scores.delta`), e.g. "+0.021".
* `{{g:SET:METRIC:LINE}}` → live gap closed as a percentage, (SET − Train Mean) / (Upper Bound − Train Mean),
  e.g. `{{g:string_functional:pds_cosine:all}}` → "33%". `all` uses the means over the lines where the set,
  Train Mean and the Upper Bound all have values; a line id uses that line. Direction-aware (positive = better
  than Train Mean, also for lower-is-better metrics); negative values are red. "n/a" when the Upper Bound is not
  defined or missing, with the reason in the tooltip. Hover: the three means and the lines used; click: the
  `cell` details. Same computation as the matrices and KPIs (`Scores.gapInfo` in core/data.js). Write it as
  "33% of the way from Train Mean to the Upper Bound".
* `[[metric:ID]]`, `[[model:ID]]`, `[[gene:SYMBOL@LINE]]`, `[[line:ID]]` → hoverable/clickable terms.
* `[[page:SECTION/PAGE|label]]` → link to a page (`SECTION/PAGE/ANCHOR` links to a block).
* Every term macro takes `|label`; inside a markdown table write `\|`.
* `$...$` and `$$...$$` → KaTeX.

### Search (core/palette.js)
Ctrl K / ⌘ K / "/". Items: pages (keywords: summary and the titles, measures and metrics of their blocks),
models, metrics, key findings (→ the evidence), glossary terms (list items of `reference/glossary.md` that start
with `**term**` → the glossary scrolled to `#term-<slug>`; md.js gives such items and all h2–h4 headings ids)
and genes. A cell line in the query ("STRING rpe1", "MYC k562") is used as the line (models open with it, genes
open in it, matching items say "in RPE1"); stop-words (how, is, the, what, of, in, …) are ignored.

### Look
* Fonts: Space Grotesk (headings), Inter (text), JetBrains Mono (numbers), with system fallbacks.
* CSS tokens on `:root` (light) and `[data-theme=dark]` / `prefers-color-scheme: dark`:
  `--bg --surface --surface-2 --border --text --text-2 --muted --accent --good --bad --warn --tm --ub`.
* Group colours come from `models.yaml` (`ctx.colours.group`). Train Mean = yellow (`--tm`),
  Upper Bound = cyan (`--ub`), Best single = grey (`--muted`, everywhere), unavailable = hatched grey.
* Layout: top bar (title, section tabs, search, theme toggle) · left sub-page list · content ·
  right details drawer (≥ 1280 px it pushes the content aside: `body.drawer-open .main` gets right padding;
  below that it overlays). Tooltips follow the pointer.
* Hover zoom: heatmap tables (alignment heatmaps, benchmark matrix) enlarge the hovered cell and fade
  everything but its row and column; the UMAP explorer has a magnifier (Off / 2× / 3× / 5×, kept in the
  browser as `pref.lens`). New tables or scatter plots opt in with one `ctx.zoom.table` / `ctx.zoom.lens` call.

## Writing style
Plain language, short sentences, British spelling. Say "knockdown" for a perturbation and
"pseudobulk" for the mean expression of a knockdown's cells (defined in the glossary). Numbers: three
decimals, "mean ± SD over 3 seeds". Every block has a "How to read this" and a source note. Prefer live
macros over typed numbers so text stays correct after a rebuild. No personal names, e-mail addresses,
machine paths or internal host names anywhere in the repository.

## Testing
* `tests/check_data.py` recomputes a sample of numbers straight from the result files with
  independent code and compares them with `docs/data`.
* `tests/test_site.py` serves `docs/`, opens every page of `site.yaml` in headless Edge/Chromium
  (Playwright), fails on console errors or error boxes, hovers and clicks the first mark of each
  interactive block, checks the hover zoom (enlarged heatmap cell, UMAP magnifier) and saves
  screenshots to `tests/screenshots/` (light and dark).
* `tests/check_public.py` scans the repository for absolute paths, e-mail addresses, tokens and
  host names.
* Playwright with Edge: `p.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])`
  (without `--no-proxy-server` a system proxy can make every local request hang). Wait for
  `window.atlas && document.querySelector('.page') && !document.querySelector('.block.is-busy')`; any
  details view can be opened from the console with `window.atlas.details.open({type: 'cell', ...})`.
