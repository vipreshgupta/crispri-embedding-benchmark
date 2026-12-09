Most metrics come from Cell Eval 2 (version 0.22.0); one is ours ([[metric:pooled_r2]]); two combine
several metrics into one score. Click a card, or any metric name on the site, for its details.

## The building block: the change

Almost every metric starts from the **change**: for each gene, the knockdown's pseudobulk (its cells pooled
into one profile) minus the pseudobulk of the real control cells. It is computed once from the real cells
and once from the predicted cells, with the same real control for both. (The DE metrics instead test the
cells themselves; see question 4.) A toy example with three genes:

| Gene | Real change | Predicted change |
|---|---|---|
| A | +1.0 | +1.0 |
| B | +2.5 | +1.0 |
| C | 0.0 | −0.3 |

The metrics ask four questions about two such columns.

## Four questions

**1. Identity - is the prediction closest to its own knockdown?** [[metric:pds_cosine]] compares the
predicted change with the real change of *every* knockdown of the line. If the knockdown's own real change
is the nearest, the score is 1; a guess scores 0.5. Cosine distance looks at the direction of the change
only; [[metric:pds_l1]] and [[metric:pds_l2]] also count its size. The target genes themselves are left
out, so a model cannot win just by lowering the knocked-down gene.

**2. Pattern - do the right genes go up and down?** [[metric:delta_pearson]] is the correlation, over all
genes, between the predicted and the real change (1 = same pattern, 0 = unrelated).

**3. Error - how far off is the change, gene by gene?** [[metric:delta_mse]] and [[metric:delta_mae]] are
the mean squared and absolute differences (in the toy example: MSE = (0² + 1.5² + 0.3²)/3 = 0.78 and
MAE = (0 + 1.5 + 0.3)/3 = 0.60). Their size depends on the cell line, so [[metric:pooled_r2]] puts the
squared error on a fixed scale: 0 = as good as [[model:train_mean]], 1 = no error.
[[metric:normalised_error]] first removes the error that comes from having only a few dozen cells (the
sampling noise of both pseudobulks), then divides the error summed over all knockdowns by their summed real
distance from the control (0 = perfect, about 1 = no better than predicting "no change").

**4. Significant genes - are the right genes called, in the right direction?** For every gene expressed in
the control cells (mean above 5 counts per million), a Wilcoxon test compares the knockdown's cells with
the control cells, on counts per million; p-values are corrected for testing thousands of genes
(Benjamini–Hochberg, within each knockdown) and genes with adjusted p below 0.05 count as significantly
changed (**DE**). This is done for the real and for the predicted cells, both against the same real
control cells.

- [[metric:de_wilcoxon_overlap]]: do the prediction's top significant genes (as many as really change,
  ranked by fold change) include the real ones?
- [[metric:de_wilcoxon_direction_match]]: do the truly changed genes move the right way? (0.5 = coin flip)
- [[metric:de_wilcoxon_lfc_nmae]]: on those genes, how wrong is the size of the change? (1 = as wrong as
  predicting no change)
- [[metric:de_wilcoxon_direction_fidelity_yield_raw]]: right genes, right direction, right number.
- [[metric:de_wilcoxon_direction_reach_raw]]: the deepest point in the prediction's ranking of the real DE
  genes at which at least 90% of the genes so far go the right way.
- [[metric:de_wilcoxon_sig_jaccard]]: overlap of the two lists of significant genes.

## Combined scores

[[metric:vcc_score]] applies the Virtual Cell Challenge's scoring formula to its three metrics: DE overlap,
[[metric:pds_l1]] and the MAE (which equals [[metric:delta_mae]] here), each rescaled so that Train Mean = 0
and a perfect prediction = 1, values below 0 set to 0, then averaged. Its values are not the challenge's
own scores, which used the older cell-eval conventions. [[metric:ce2_score]] does the same
with Cell Eval 2's newer set of six metrics, but five of them are not cut at 0 (LFC nMAE stops at −6) and
the normalised error is kept between 0 and 1. Both are computed with Cell Eval 2's own scoring functions
against Train Mean of the same line and seed. More on the [[page:single/vcc|VCC & Cell Eval 2 scores]]
page.

## Reading them together

| Question | Metrics | Guess / baseline | Perfect |
|---|---|---|---|
| Right knockdown? | pds cosine, L1, L2 | 0.5 | 1 |
| Right pattern? | delta Pearson | 0 (Train Mean is higher) | 1 |
| Right size? | pooled R² | 0 = Train Mean | 1 |
| | normalised error | about 1 = "no change" | 0 |
| Right genes? | DE overlap, direction fidelity yield | Train Mean | 1 |
| Right direction? | DE direction, direction reach | 0.5 for DE direction | 1 |

No single metric tells the whole story. Always compare with [[model:train_mean]] in the same cell line.

- **A baseline can look good.** Train Mean, which knows nothing about the knocked-down gene, already
  scores {{v:train_mean:de_wilcoxon_direction_match:all}} on [[metric:de_wilcoxon_direction_match]],
  because many knockdowns move the same genes the same way. The best single embeddings reach about
  {{v:string_functional:de_wilcoxon_direction_match:all}} and the [[model:upper_bound]] is
  {{v:upper_bound:de_wilcoxon_direction_match:all}}.
- **Identity and pattern can disagree.** A model can pick the right knockdown and still get the pattern or
  the size of the change wrong. The fusions with a shift head trained on single cells reach
  {{v:fusion_attention_linear:pds_cosine:all}} on pds cosine (above Train Mean), but their
  [[metric:delta_pearson]] is below Train Mean's ({{v:fusion_attention_linear:delta_pearson:all}} against
  {{v:train_mean:delta_pearson:all}} for attention pooling with the linear head).
- **pds depends on the knockdown.** A knockdown's pds depends on how distinct its response is: a weak
  response, or one that sits in a large cluster of near-identical knockdowns, gets a low pds even from a
  good model, because the prediction cannot be closer to its own knockdown than to all the similar ones.
  Compare models on the same knockdowns ([[page:genes/groups|Predictable knockdowns]]).
- **DE metrics depend on what a head emits.** kNN and Train Mean return real cells; shift heads return
  scaled control cells with fractional counts, which changes the Wilcoxon test. Compare DE metrics across
  heads with care.

## Which seeds have which metric

Most metrics are available for all 3 seeds. The slow ones were computed for seed 0 only: for **single
embeddings**, [[metric:pds_l1]], [[metric:pds_l2]], [[metric:normalised_error]] and all DE metrics; for
**fusions**, the DE metrics (and, for [[model:fusion_attention_knn]] and the identity-loss runs, also
pds L1, pds L2 and the normalised error). The combined scores need these, so they are seed 0 only as well.
[[model:train_mean]], [[model:perturb_mean]] and [[model:control_cells]] have every metric on all 3
seeds; the [[model:random_embedding]] is treated like a single embedding. A value from one seed has no ±.

## Upper Bound

Cell Eval 2 estimates a data ceiling for [[metric:pds_cosine]], [[metric:pds_l1]], [[metric:pds_l2]],
[[metric:delta_pearson]], [[metric:de_wilcoxon_overlap]] and [[metric:de_wilcoxon_direction_match]]: the
[[model:upper_bound]]. Other metrics have none - see [[page:setup/baselines|Baselines & Upper Bound]].
