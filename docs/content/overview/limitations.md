Every result on this site holds under the conditions below. Read them before quoting a number.

## What was tested

- **Two settings.** Everything outside the tab "S1 · unseen line" is for **S2**: an unseen knockdown in a
  cell line whose other knockdowns were seen. Each has its own tab
  ([[page:s1/summary|S1 · unseen line]], [[page:s2/summary|S2 · unseen knockdown]]); the other tabs show
  the same S2 runs grouped by question instead of by setting. An unseen knockdown in an unseen line (S3)
  is not tested yet ([[page:overview/roadmap|Roadmap]]).
- **Essential genes only.** The screens target essential genes. The 1,093 to 1,290 genes per line used for
  alignment and the UMAPs are not a sample of the whole genome, so the results may not hold for
  non-essential genes.
- **Four cell lines, one screen family.** All data come from the Replogle–Nadig screens.

## How models were chosen and scored

- **Chosen on one measure, scored on others.** Settings are chosen by the energy distance between
  predicted and real cells on the training knockdowns; results are reported on pds, delta Pearson, the
  error and the DE metrics. The two do not always agree: [[model:best_single]] picks DepMap in most
  [[line:rpe1]] folds and ends below STRING alone there ({{v:best_single:pds_cosine:rpe1}} against
  {{v:string_functional:pds_cosine:rpe1}}). The energy distance may also favour heads that return real
  cells (kNN).
- **The selection energy is the plain (V-statistic) form.** It keeps each cell's zero distance to itself,
  and kNN draws its cells with replacement. This tilts the choice towards ridge and large *k* by about
  0.01 to 0.02 in energy, about the size of the ridge-versus-kNN margin in [[line:k562]], so close choices
  can tip. The unbiased form would favour kNN further.
- **The gene panel is chosen on all cells of a line.** Its 2,000 highly variable genes come from 50,000
  random cells of the line, test knockdowns' cells included - chosen once, before any split, without the
  cells' knockdown labels or the embeddings (every knocked-down gene is then added to the panel).
- **Fixed variants in fusion.** The fusions use one fixed variant of each of nine embeddings, while
  Best single may pick any of the 20 embeddings and their variants in each fold.
- **Few settings for the attention networks.** The three attention runs choose dropout from 0.1 and 0.3
  and weight decay from 10⁻⁴ and 10⁻², four settings fixed before the runs. The mean-trained network
  ([[model:fusion_attention_mean_linear]]) picked the larger dropout in 35 of 36 folds, with its inner error
  still about 0.5 to 1% lower there than at 0.1, so a larger dropout might lower its error a little. The
  networks trained on cells are split between the two values (0.3 in 19 and 25 of 36 folds for the linear
  and kNN heads).
- **Heads emit different kinds of cells.** kNN and Train Mean return real cells; heads that shift control
  cells return scaled control cells with fractional counts. This can change the Wilcoxon-based DE
  metrics, so head comparisons on DE metrics are partly confounded by the kind of cells emitted.

## Seeds and missing values

- **Some metrics have one seed.** For single embeddings, the DE metrics, [[metric:pds_l1]],
  [[metric:pds_l2]], the [[metric:normalised_error]] and the two combined scores exist for seed 0 only;
  for fusions, the DE metrics and combined scores (for [[model:fusion_attention_knn]] also pds L1, pds L2
  and the normalised error). These values have no ±. The fusion control runs have
  no DE metrics at all.
- **Leave-one-out control runs** exist for seed 0 only ([[page:fusion/controls|Control runs]]).
- **Train Mean fallback.** A knockdown whose gene has no vector in an embedding is predicted by
  [[model:train_mean]]. Coverage differs: in [[line:k562]], [[model:wikicrow]] lacks 113 of the 1,383
  knockdown genes and [[model:genept_dedup]] 232. Low coverage pulls an embedding towards Train Mean.

## The reference points

- **The Upper Bound is an estimate.** It comes from three random half-splits of the real cells, with at
  most 25 cells per half, corrected to full depth. It exists for six metrics only (pds cosine, L1, L2,
  delta Pearson, DE overlap and DE direction). For DE direction it averages over fewer knockdowns than the
  models - those that still have the 10 significant genes the metric needs at half depth, which respond
  more strongly - so no gap closed is shown for it.
- **pds depends on the knockdown.** A knockdown whose response is weak, or that sits in a large cluster
  of near-identical knockdowns, gets a low pds even from a good model
  ([[page:genes/groups|Predictable knockdowns]]).

## Alignment and maps

- Alignment, the UMAPs and the DepMap analysis use only the genes that have all nine fusion embeddings
  (for example 1,156 of the 1,383 knockdowns in K562) and real data only - no predictions.
- Response-group names are automatic GO labels, not curated annotations
  ([[page:genes/umap|UMAP explorer]]).
