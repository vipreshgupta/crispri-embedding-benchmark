**What this page shows.** The same two fusions - concatenation and attention pooling - with different
heads: kNN, ridge, linear, and the mean-trained versions. The chart starts on [[metric:delta_pearson]];
pick any metric above it. Each bar is the mean ± SD over 3 seeds, per cell line and for all lines, with
[[model:train_mean]] as the reference line.

**How to read it.** Compare bars *within* a fusion technique: the embeddings are identical, only the head
changes. Then compare across techniques with the same head.

## Main messages

- **The head matters more than the fusion method.** Attention pooling gives
  {{v:fusion_attention_knn:delta_pearson:all}} on delta Pearson with the kNN head and
  {{v:fusion_attention_linear:delta_pearson:all}} with the linear head; on identity
  ([[metric:pds_cosine]]) {{v:fusion_attention_knn:pds_cosine:all}} against
  {{v:fusion_attention_linear:pds_cosine:all}}.
- **Concatenation shows the same pattern on delta Pearson.** kNN {{v:fusion_concat_knn:delta_pearson:all}},
  ridge {{v:fusion_concat_ridge:delta_pearson:all}}. On identity the heads are closer together - switch the
  chart to pds cosine to see it.
- **Training on pseudobulks changes the picture for the shift heads.** Compare the mean-trained versions
  with their cell-trained counterparts: {{v:fusion_concat_mean_ridge:delta_pearson:all}} vs
  {{v:fusion_concat_ridge:delta_pearson:all}} (concatenation, ridge) and
  {{v:fusion_attention_mean_linear:delta_pearson:all}} vs {{v:fusion_attention_linear:delta_pearson:all}}
  (attention pooling, linear).
- **Cell-trained shift heads lose the pattern.** The ridge and linear heads trained on single cells reach
  at most about Train Mean's [[metric:delta_pearson]] ({{v:train_mean:delta_pearson:all}} on average):
  they are clearly below it in [[line:rpe1]] and [[line:hepg2]] and about level with it in [[line:k562]]
  and [[line:jurkat]]. Their error depends on the line: their [[metric:pooled_r2]] is below STRING alone's
  in RPE1 and HepG2 (in RPE1 even below Train Mean, {{v:fusion_attention_linear:pooled_r2:rpe1}} for
  attention pooling with the linear head) but above it in K562 and Jurkat, where STRING itself lowers the
  error little ({{v:string_functional:pooled_r2:k562}} and {{v:string_functional:pooled_r2:jurkat}}). On
  average over the lines they stay below STRING ({{v:string_functional:pooled_r2:all}}):
  {{v:fusion_concat_ridge:pooled_r2:all}} for concatenation with the ridge head and
  {{v:fusion_attention_linear:pooled_r2:all}} for attention pooling with the linear head.
- **A hypothesis.** Heads that shift control cells stay below STRING alone on identity whether trained on
  cells or on pseudobulks (for example {{v:fusion_concat_ridge:pds_cosine:all}} and
  {{v:fusion_attention_mean_linear:pds_cosine:all}}, against {{v:string_functional:pds_cosine:all}}). Training on pseudobulk log-ratios restores the pattern and gives the lowest
  error on the site ([[model:fusion_attention_mean_linear]], pooled R²
  {{v:fusion_attention_mean_linear:pooled_r2:all}}), but not identity. Of these heads, only kNN reaches
  STRING-level identity, perhaps because it returns real cells of the most similar training knockdowns.
  This has not been tested directly. More on [[page:fusion/attention|Attention pooling]].

## The heads

- **kNN**: real cells of the *k* training knockdowns nearest to the gene (in the fused table, in each
  embedding's own table for stacking, or in the network's fused vector).
- **ridge**: a linear prediction of the shift in a PCA-50 expression space, applied to real control cells.
- **linear**: the attention network's own last layer predicts the same kind of shift, applied the same way.
- **mean-trained**: the head (for attention pooling, the whole network) is fitted on each knockdown's
  pseudobulk log-ratio (its mean expression over its evaluation cells against the evaluation control cells',
  the same cells every head sees) instead of on its mean shift in the cell PCA space, with settings chosen by its squared error. The prediction scales
  control cells gene by gene - also for the mean-trained kNN, which averages its neighbours' log-ratios and
  so returns scaled control cells, not real cells.

## Caveats

- The mean-trained versions are secondary runs; they answer whether training on cells or on pseudobulks
  matters, not which head is best overall.
- DE metrics exist for seed 0 only. On the DE metrics, head comparisons are partly confounded by what the
  heads emit: kNN returns real cells, the shift heads scaled control cells with fractional counts, which
  affects the Wilcoxon test.
