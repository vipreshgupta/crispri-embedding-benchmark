The site is built so that almost every change is an edit to a text or configuration file - no
programming. This page is a short guide; the full technical contract is `DEVELOPER.md` in the repository.

## Where things live

| To change | Edit |
|---|---|
| a text on a page | `docs/content/<section>/<page>.md` (Markdown) |
| pages, tabs and the charts on each page | `docs/config/site.yaml` |
| models, baselines, fusion runs and control runs (names, descriptions, colours) | `docs/config/models.yaml` |
| metrics (names, definitions, formulas, caveats) | `docs/config/metrics.yaml` |
| the key-finding cards | `docs/config/findings.yaml` |
| a diagram | `docs/config/diagrams/<name>.yaml` |
| the numbers | nothing by hand: re-run the data build (below) |

## Look at your change

The site needs a small local web server (opening the HTML file directly does not work):

```bash
python -m http.server 8000 -d docs
```

Then open `http://localhost:8000` and reload after each edit.

## Common tasks

**Edit a text.** Open the page's Markdown file and write. Prefer live values to typed numbers, so the text
stays right after a rebuild:

| Write | Shows |
|---|---|
| `{{v:best_single:pds_cosine:all}}` | the live value (mean ± SD); hover and click work |
| `{{v:string_functional:delta_pearson:k562}}` | one cell line instead of the 4-line mean |
| `{{g:string_functional:pds_cosine:all}}` | how far the model gets from Train Mean (0%) to the Upper Bound (100%) |
| `[[model:string_functional]]`, `[[metric:pds_cosine]]` | a model or metric name with hover and details |
| `[[line:rpe1]]`, `[[gene:SUPT5H@k562]]` | a cell line; a gene in a cell line |
| `[[page:s2/techniques\|Techniques & heads]]` | a link to another page |
| `$1 - r/(N-1)$` | a formula |

The ids are those in `models.yaml` and `metrics.yaml`; cell lines are `k562`, `rpe1`, `hepg2`, `jurkat`
or `all`. Inside a Markdown table, write `\|` instead of `|` before a label.

**Add a page.** In `site.yaml`, add an entry under a section with an `id`, a `label`, a one-line
`summary` and its `blocks`, for example a text and a chart:

```yaml
- id: my-page
  label: My page
  summary: One line for the sidebar and the page header.
  blocks:
    - {type: markdown, src: single/my-page.md}
    - type: bar-chart
      title: Ranking on delta Pearson
      sets: {kinds: [single]}
      metric: delta_pearson
      metric_picker: true
      lines: both
```

Then create the Markdown file named in `src`. A new **tab** is a new section with `id`, `label` and
`pages`.

**Add new results** (a new fusion run, a rerun, a new control). Add an entry to `models.yaml` that says
where the results are (`results: {fusion_run: <folder name>}` for a fusion run), with a label, a short
label, a kind, a group and a one-line description. Then rebuild the numbers:

```bash
python build/build_data.py --only scores knockdowns settings
```

**Add a metric.** Add an entry to `metrics.yaml` (id, label, group, direction, range, digits, source,
definition, notes). If it is a Cell Eval 2 column of the benchmark outputs, the next build picks it up;
otherwise its computation has to be added to `build/sources/scores.py`.

**Add a cell line.** Add it to `lines` in `build/config.yaml` and rebuild.

**Add a key finding.** Add a card to `findings.yaml`: a title, one to three sentences (live values
welcome), the number to show (`value: {set, metric, line}`), the page with the evidence (`link`) and,
optionally, the id of the block that holds it (`anchor`). Keep at most six cards, ordered by importance.

**Add a diagram.** Write `docs/config/diagrams/<name>.yaml` - a grid of boxes (`nodes` with a label, a
column, a row and an `info` text shown on hover) and arrows (`edges`) - and add a block
`{type: flow-diagram, src: diagrams/<name>.yaml}` to a page.

**A new kind of chart** is the one change that needs JavaScript: one new file in
`docs/assets/js/components/` (see "Components" in `DEVELOPER.md`).

## Rebuilding the numbers

In the Python environment of the benchmark (embpy, the benchmark code and Cell Eval 2 installed), from
the repository root:

```bash
python build/build_data.py                          # every light data file
python build/build_data.py --heavy                  # also the Upper Bound and the UMAP maps (slow)
python build/build_data.py --only scores --lines k562   # one source, one cell line
```

## Before publishing

```bash
python tests/check_data.py      # numbers on the site against the result files
python tests/test_site.py       # every page in a headless browser
python tests/check_public.py    # no private paths, e-mail addresses, tokens or host names
```

Writing style: plain language, British spelling, "knockdown" and "pseudobulk", and no personal names,
e-mail addresses or machine paths anywhere in the repository.
