## How to read it

As on [[page:s2/embeddings|Every embedding]]: one row per run, grouped by where the embeddings are combined (early,
middle, late, learned - see [[page:s2/methods|How fusion works]]), darker = better within a metric, grey = no
value. The bars give the 4-line mean and the share of the gap between Train Mean and the Upper Bound that
is closed. The main runs are shown first; **show all** adds the secondary ones (the ridge heads and the
mean-trained versions).

## Main messages

- **Identity reaches STRING's level, not more.** The best fusion on [[metric:pds_cosine]] over the four
  lines, attention pooling with the kNN head ([[model:fusion_attention_knn]],
  {{v:fusion_attention_knn:pds_cosine:all}}), is level with STRING alone ({{v:string_functional:pds_cosine:all}}):
  below it in [[line:rpe1]] ({{d:fusion_attention_knn:string_functional:pds_cosine:rpe1}}), slightly above
  in [[line:hepg2]] ({{d:fusion_attention_knn:string_functional:pds_cosine:hepg2}}), level in [[line:k562]]
  and [[line:jurkat]]. Procrustes and CCA with the kNN head are just below it on average
  ({{v:fusion_procrustes_knn:pds_cosine:all}} and {{v:fusion_gcca_knn:pds_cosine:all}}) and the best fusions
  in RPE1, where they are level with STRING ({{v:fusion_procrustes_knn:pds_cosine:rpe1}} and
  {{v:fusion_gcca_knn:pds_cosine:rpe1}} against {{v:string_functional:pds_cosine:rpe1}}).
- **Stacking with the kNN head is the strongest fusion on the pattern, DE and combined scores** over the
  four lines. Its [[metric:delta_pearson]] ({{v:fusion_stacking_knn:delta_pearson:all}}) and DE direction
  ({{v:fusion_stacking_knn:de_wilcoxon_direction_match:all}}) are level with STRING's
  ({{v:string_functional:delta_pearson:all}} and {{v:string_functional:de_wilcoxon_direction_match:all}}).
  It is above STRING on the Cell Eval 2 score in every line ([[metric:ce2_score]]
  {{v:fusion_stacking_knn:ce2_score:all}} against {{v:string_functional:ce2_score:all}}), and on the VCC
  score only on average ([[metric:vcc_score]] {{v:fusion_stacking_knn:vcc_score:all}} against
  {{v:string_functional:vcc_score:all}}), because of [[line:rpe1]]
  ({{d:fusion_stacking_knn:string_functional:vcc_score:rpe1}}); in the other lines the two are level.
- **With the kNN head, or a head trained on pseudobulks, fusion lowers the error.** [[metric:pooled_r2]]
  rises from {{v:string_functional:pooled_r2:all}} (STRING alone) to {{v:fusion_attention_knn:pooled_r2:all}}
  for attention pooling with the kNN head and {{v:fusion_attention_mean_linear:pooled_r2:all}} for
  attention pooling trained on pseudobulk log-ratios ([[model:fusion_attention_mean_linear]], the lowest
  error on the site, in every line). Cell-trained ridge and linear fusions lower it only in [[line:k562]]
  and [[line:jurkat]], where STRING itself lowers the error little; over the four lines concatenation with
  the ridge head reaches only {{v:fusion_concat_ridge:pooled_r2:all}} and attention pooling with the linear
  head {{v:fusion_attention_linear:pooled_r2:all}}, below STRING alone - and below Train Mean in
  [[line:rpe1]] ({{v:fusion_attention_linear:pooled_r2:rpe1}}).
- **The head decides more than the technique.** The same attention network has a pattern correlation of
  {{v:fusion_attention_knn:delta_pearson:all}} with the kNN head but {{v:fusion_attention_linear:delta_pearson:all}}
  with the linear head, below Train Mean's {{v:train_mean:delta_pearson:all}} on average (about level with
  it in [[line:k562]] and [[line:jurkat]]); with the cell-trained ridge
  head, concatenation, CCA, Procrustes and stacking all land in about the same place. See
  [[page:s2/techniques|Techniques & heads]].

## Caveats

- DE metrics (and therefore the combined scores) exist for seed 0 only; everything else for 3 seeds,
  except pds L1, pds L2 and the normalised error of [[model:fusion_attention_knn]] (seed 0 only).
- The fusions combine nine fixed embeddings (one variant each), while [[model:best_single]] may pick any of
  the 20 embeddings and variants in each fold.
- Head comparisons on the DE metrics are partly confounded by what the heads emit: kNN heads return real
  cells, shift heads return scaled control cells with fractional counts, which affects the Wilcoxon test.
- The Upper Bound is an estimate and exists for pds, delta Pearson, DE overlap and DE direction only.
