## How to read it

As the single-embedding matrix: one row per run, grouped by where the embeddings are combined (early,
middle, late, learned - see [[page:fusion/methods|Methods]]), darker = better within a metric, grey = no
value. The bars give the 4-line mean and the share of the gap between Train Mean and the Upper Bound that
is closed. The main runs are shown first; **show all** adds the secondary ones (ridge heads, kernel
average, average of predictions, the mean-trained versions, gated fusion, DeepSets, concatenation + linear
head, the identity-loss test and SNF).

## Main messages

- **Identity improves only slightly.** The best fusion on [[metric:pds_cosine]], MKL with the kNN head
  ([[model:fusion_mkl_knn]], {{v:fusion_mkl_knn:pds_cosine:all}}), is 0.01 to 0.02 above STRING alone
  ({{v:string_functional:pds_cosine:all}}) in every line; most fusions stay at STRING's level. MKL (kNN) is
  also the best fusion on [[metric:delta_pearson]] ({{v:fusion_mkl_knn:delta_pearson:all}}), DE overlap
  ({{v:fusion_mkl_knn:de_wilcoxon_overlap:all}}, Best single {{v:best_single:de_wilcoxon_overlap:all}}),
  DE direction ({{v:fusion_mkl_knn:de_wilcoxon_direction_match:all}}) and both combined scores
  ([[metric:vcc_score]] {{v:fusion_mkl_knn:vcc_score:all}}, [[metric:ce2_score]]
  {{v:fusion_mkl_knn:ce2_score:all}}).
- **With the kNN head, or a head trained on pseudobulks, fusion lowers the error.** [[metric:pooled_r2]]
  rises from {{v:string_functional:pooled_r2:all}} (STRING alone) to {{v:fusion_attention_knn:pooled_r2:all}}
  for attention pooling with the kNN head and {{v:fusion_attention_mean_linear:pooled_r2:all}} for
  attention pooling trained on pseudobulk log-ratios ([[model:fusion_attention_mean_linear]], the lowest
  error on the site). Cell-trained ridge and linear fusions do not: concatenation with the ridge head
  reaches only {{v:fusion_concat_ridge:pooled_r2:all}} and attention pooling with the linear head
  {{v:fusion_attention_linear:pooled_r2:all}}, below STRING alone - and below Train Mean in
  [[line:rpe1]] ({{v:fusion_attention_linear:pooled_r2:rpe1}}).
- **The head decides more than the technique.** The cell-trained linear-head networks - attention
  pooling, the transformer, gated fusion, DeepSets and plain concatenation with a linear head - all land
  in about the same place, with a pattern correlation below Train Mean's: [[metric:delta_pearson]]
  {{v:fusion_attention_linear:delta_pearson:all}} for attention pooling with the linear head, against
  {{v:fusion_attention_knn:delta_pearson:all}} with the kNN head and {{v:train_mean:delta_pearson:all}} for
  Train Mean. See [[page:fusion/heads|Heads matter most]].

## Caveats

- DE metrics (and therefore the combined scores) exist for seed 0 only; everything else for 3 seeds,
  except pds L1, pds L2 and the normalised error of [[model:fusion_attention_knn]] and the identity-loss
  runs (seed 0 only).
- The fusions combine nine fixed embeddings (one variant each), while [[model:best_single]] may pick any of
  the 20 embeddings and variants in each fold.
- The identity-loss runs ([[model:fusion_attention_rank_linear]], [[model:fusion_attention_rank_knn]]) were
  run on [[line:k562]] only; their other lines are grey.
- Head comparisons on the DE metrics are partly confounded by what the heads emit: kNN heads return real
  cells, shift heads return scaled control cells with fractional counts, which affects the Wilcoxon test.
- The Upper Bound is an estimate and exists for pds, delta Pearson, DE overlap and DE direction only.
- [[model:fusion_snf_knn]] and [[model:fusion_snf_ridge]] were corrected and rerun on 9 Dec 2026 (the
  first SNF runs had collapsed to a single pattern and scored at chance); with the kNN head SNF now scores
  {{v:fusion_snf_knn:pds_cosine:all}} on [[metric:pds_cosine]].
