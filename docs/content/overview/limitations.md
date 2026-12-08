Every result on this site holds under the conditions below. Read them before quoting a number.

## What was tested

- **One setting only.** Everything is for **S2**: an unseen knockdown in a cell line whose other
  knockdowns were seen. Transfer to an unseen cell line (S1, S3) is not tested yet
  ([[page:overview/roadmap|Roadmap]]).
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
- **Fixed variants in fusion.** The fusions use one fixed variant of each of nine embeddings, while
  Best single may pick any of the 20 embeddings and their variants in each fold.
- **Heads emit different kinds of cells.** kNN and Train Mean return real cells; heads that shift control
  cells return scaled control cells with fractional counts. This can change the Wilcoxon-based DE
  metrics, so head comparisons on DE metrics are partly confounded by the kind of cells emitted.

## Seeds and missing values

- **Some metrics have one seed.** For single embeddings, the DE metrics, [[metric:pds_l1]],
  [[metric:pds_l2]], the [[metric:normalised_error]] and the two combined scores exist for seed 0 only;
  for fusions, the DE metrics and combined scores. These values have no ±.
- **Leave-one-out control runs** exist for seed 0 only ([[page:fusion/controls|Control runs]]).
- **Train Mean fallback.** A knockdown whose gene has no vector in an embedding is predicted by
  [[model:train_mean]]. Coverage differs: in [[line:k562]], [[model:wikicrow]] lacks 113 of the 1,383
  knockdown genes and [[model:genept_dedup]] 232. Low coverage pulls an embedding towards Train Mean.
- **The identity-loss test** ran on [[line:k562]] only.

## The reference points

- **The Upper Bound is an estimate.** It comes from three random half-splits of the real cells, with at
  most 25 cells per half, corrected to full depth. It exists for six metrics only (pds cosine, L1, L2,
  delta Pearson, DE overlap and DE direction).
- **pds depends on the knockdown.** A knockdown whose response is weak, or that sits in a large cluster
  of near-identical knockdowns, gets a low pds even from a good model
  ([[page:genes/groups|Predictable knockdowns]]).

## Alignment and maps

- Alignment, the UMAPs and the DepMap analysis use only the genes that have all nine fusion embeddings
  (for example 1,156 of the 1,383 knockdowns in K562) and real data only - no predictions.
- Response-group names are automatic GO labels, not curated annotations
  ([[page:genes/umap|UMAP explorer]]).

## Known issue

- **SNF fusion.** The two SNF runs ([[model:fusion_snf_knn]], [[model:fusion_snf_ridge]]) score at chance
  because of an implementation bug: the SNF iteration was not renormalised, so the fused similarity
  collapsed to a single pattern. Their numbers are not a result, are hidden from the matrices and are left
  out of every ranking. A rerun is pending.
