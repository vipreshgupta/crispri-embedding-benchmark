## Finding your way

- **Tabs** along the top are the sections: **Start here** (summary, limitations, this guide, roadmap),
  **Setup** (task, metrics, baselines, embeddings, data, splits, heads), **Single embeddings**,
  **Fusion**, **Why it works** (alignment of the embeddings with the real responses), **Explore** (gene
  explorer, UMAP explorer, predictable knockdowns, model comparison) and **Reference** (glossary, full
  methods, data sources, what's new).
- **Sub-pages** of the current section are listed on the left. Hover a page name for a one-line summary.
- **Search** with <kbd>Ctrl</kbd> + <kbd>K</kbd> (or the search box in the top bar) finds pages, models,
  metrics and genes.
- **Light or dark**: the theme switch in the top bar.
- Every page has its own address, so a link from the browser bar opens the same view for someone else.

## Hover for a quick look, click for everything

- **Hover** any number, bar, dot, matrix cell, label or legend entry: a small box shows its essentials.
- **Click** it: the details panel opens on the right with everything behind it - each seed's value, the
  rank, the difference to [[model:train_mean]] and to [[model:best_single]], the [[model:upper_bound]], how
  far the model gets from Train Mean to the Upper Bound,
  the value in each cell line, notes on what is missing and why, and links to related pages.
- Highlighted terms in the texts work the same way: models such as [[model:string_functional]], metrics
  such as [[metric:pds_cosine]], cell lines such as [[line:k562]], and live numbers such as
  {{v:string_functional:pds_cosine:all}}. The numbers in the texts are read from the data files, so they are
  always those of the current build.
- **ⓘ How to read this** next to a block title opens a short reading guide for that chart.

## Pinning models

Pin the models you care about to follow them everywhere: open a model's details (click its name) and
press **Pin**. Pinned models are highlighted in every matrix, chart and table as you move between pages,
and this browser remembers them for your next visit. Press **Pinned** to unpin.

## What the numbers mean

- A value is the **mean over the test knockdowns** of a cell line. Each of the 3 random splits (seeds)
  tests every knockdown exactly once, by a model that never saw it.
- **mean ± SD** is over the 3 seeds. "All lines" is the mean of the four cell lines within each seed,
  then mean ± SD over the seeds.
- Some metrics exist for one seed only - for example the significance-test (DE) metrics of the single
  embeddings, which were computed for seed 0. Those values have no ±.
- Three decimals throughout. Whether higher or lower is better is given with every metric.

## Colours and missing values

- In the matrices, **darker = better** within each metric. Rows are coloured by the type of embedding or
  fusion.
- [[model:train_mean]] is shown in **yellow**: the floor any useful model must beat. The
  [[model:upper_bound]] is shown in **cyan**: an estimate of the best score the noise in the data allows.
  "Gap closed" bars place a model between the two (Train Mean = 0, Upper Bound = 1); in the texts this reads
  "X% of the way from Train Mean to the Upper Bound". A negative value means below Train Mean.
- **Grey, hatched cells** have no value. The tooltip gives the reason - for example, Cell Eval 2 defines no
  Upper Bound for error metrics, and the identity-loss test was run on [[line:k562]] only.
- Runs with a **known issue** would be hidden from the matrices and left out of every ranking; there are
  none at present (the SNF fusions were corrected and rerun on 9 Dec 2026).

## Where to start

Follow the numbered path on the [[page:overview/summary|Summary]] page; the "Next step" link at the bottom
of each page leads to the next one:

1. [[page:overview/summary|Summary]] - the answer and the key findings.
2. [[page:setup/task|Task & pipeline]] and [[page:setup/metrics|Metrics]] - what is predicted and how it is
   scored.
3. [[page:single/matrix|Single-embedding matrix]] - the results for the 20 embeddings.
4. [[page:fusion/matrix|Fusion matrix]] - the results for every fusion.
5. [[page:alignment/overview|What alignment shows]] and [[page:alignment/vs-prediction|Alignment vs prediction]] -
   why some embeddings work better than others.

Before quoting a number, read the [[page:overview/limitations|Limitations]]. Unsure about a term? See the
[[page:reference/glossary|Glossary]].
