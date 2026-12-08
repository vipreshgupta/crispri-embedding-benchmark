# Gene embeddings × CRISPRi knockdowns - results atlas

An interactive, static website with the results of a benchmark that asks how well **gene embeddings**
predict the single-cell response to an **unseen CRISPRi knockdown** in a cell line seen during
training. It covers the Replogle–Nadig Perturb-seq screens of four human cell lines (K562, RPE1, HepG2,
Jurkat), 20 single gene embeddings, fusions of nine of them, baselines, and Cell Eval 2's data ceiling
(the Upper Bound). Every number on the site is read from generated data files, and every value, mark
and term can be hovered for a summary and clicked for its full details.

**Live site:** https://vipreshgupta.github.io/crispri-embedding-benchmark/

## View it locally

The website is plain HTML, CSS and JavaScript in `docs/` (no front-end build step). Browsers run its
ES modules only over http, so serve the folder instead of opening `index.html` as a file:

```bash
python -m http.server 8000 -d docs
# then open http://localhost:8000
```

## Rebuild the data

The numbers live in `docs/data/*.json`, written by the Python build from the benchmark's result files.

1. Use a Python environment with `embpy`, `embpy_repro` and `cell_eval2` installed.
2. Copy `build/paths.example.yaml` to `build/paths.local.yaml` (it is not committed) and set the
   locations of your local results there.
3. From the repository root:

```bash
python build/build_data.py                         # every regular source, then docs/data/manifest.json
python build/build_data.py --only scores settings  # just these sources
python build/build_data.py --heavy                 # also the heavy ones (Upper Bound, UMAP spaces)
python build/build_data.py --manifest              # only rewrite the manifest
```

## Add pages, models and metrics

Pages, rows and metrics are configuration, so most additions need no JavaScript:

| To add | Edit |
|---|---|
| a page or a section | `docs/config/site.yaml` (each page lists its blocks); texts go in `docs/content/` |
| a model, fusion run or control run | `docs/config/models.yaml`, then rebuild the scores |
| a metric | `docs/config/metrics.yaml` |
| a key finding | `docs/config/findings.yaml` |
| a new kind of view | `docs/assets/js/components/<type>.js`, listed in `components/index.js` |

Texts can use live values such as `{{v:best_single:pds_cosine:all}}`, gaps closed such as
`{{g:string_functional:pds_cosine:all}}` ("33%") and terms such as `[[model:string_functional]]`, so they
stay correct after a rebuild. A page that moves keeps its old address through `aliases:` in `site.yaml`;
a page with `hidden: true` is reachable by link and search only (as "Updating this site", linked from the
Data sources page). [DEVELOPER.md](DEVELOPER.md)
describes the registries, data formats, front-end services and conventions.

## Repository layout

```
docs/     the website (GitHub Pages serves this folder): index.html, assets/, config/, content/, data/
build/    the Python data build; build/sources/ has one module per family of data files
tests/    number checks, browser tests and the public-safety scan
```

## Checks

```bash
python tests/check_data.py     # numbers on the site against the result files
python tests/test_site.py      # every page in a headless browser (Playwright)
python tests/check_public.py   # no private paths, e-mail addresses, tokens or host names
```

## Licence

Code: MIT. Results: shared for viewing; please ask before reuse.

The third-party libraries in `docs/assets/vendor/` keep their own licences (listed in the README there).
