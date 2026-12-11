## How attention pooling works

1. Each of the nine embeddings of a gene passes through its own small encoder (50 → 128 dimensions).
2. A small gated scoring layer gives every encoded embedding a score for this gene; one learned number per
   embedding is added as a global preference.
3. A softmax over the embeddings the gene has turns the scores into weights α that sum to 1.
4. The fused vector is the weighted sum of the encoded embeddings.
5. A linear layer turns the fused vector into the predicted shift of expression, which is applied to real
   control cells. In the **kNN version**, the fused vector instead replaces the embedding in the kNN head.

This is **attention pooling, not self-attention**: the embeddings never exchange information, they are only
weighted and added. The network has about 82,000 parameters and is trained on the training knockdowns only, with the
settings chosen by the inner cross-validation.

## Main messages

- **The kNN version reaches STRING's level on identity**: [[metric:pds_cosine]]
  {{v:fusion_attention_knn:pds_cosine:all}}, against {{v:string_functional:pds_cosine:all}} for
  [[model:string_functional]] alone and {{v:fusion_attention_linear:pds_cosine:all}} for the linear head.
  It is the best fusion on identity over the four lines; Procrustes and CCA with the kNN head are just
  below ({{v:fusion_procrustes_knn:pds_cosine:all}} and {{v:fusion_gcca_knn:pds_cosine:all}}), and ahead of
  it in [[line:rpe1]] ({{v:fusion_procrustes_knn:pds_cosine:rpe1}} and {{v:fusion_gcca_knn:pds_cosine:rpe1}}
  against {{v:fusion_attention_knn:pds_cosine:rpe1}}).
- **The weights are far from uniform** (one ninth, about 0.11, each would be uniform). DepMap
  ([[model:depmap_1178]]) gets the largest share in [[line:k562]], [[line:rpe1]] and [[line:hepg2]] (up to
  0.31 in RPE1), STRING in [[line:jurkat]]; HyenaDNA is almost switched off (0.03 or less).
- **A hypothesis for the linear head.** The linear heads that shift control cells stay below STRING alone
  on pds, whether trained on cells or on pseudobulks (attention pooling:
  {{v:fusion_attention_linear:pds_cosine:all}} and {{v:fusion_attention_mean_linear:pds_cosine:all}}).
  The cell-trained versions (one PCA-50 shift per knockdown, applied as the same gene-by-gene factor to
  every emitted control cell) also lose the pattern: their [[metric:delta_pearson]]
  ({{v:fusion_attention_linear:delta_pearson:all}}) is below Train Mean's
  ({{v:train_mean:delta_pearson:all}}) on average - clearly in [[line:rpe1]] and [[line:hepg2]], about level
  in [[line:k562]] and [[line:jurkat]]. Training the same network on pseudobulk log-ratios
  ([[model:fusion_attention_mean_linear]]) restores the pattern
  ({{v:fusion_attention_mean_linear:delta_pearson:all}}) and gives the lowest error on the site
  ([[metric:pooled_r2]] {{v:fusion_attention_mean_linear:pooled_r2:all}}), but not identity. The
  control without a network - ridge on the same concatenated embeddings and the same log-ratios
  ([[model:fusion_concat_mean_ridge]]) - reaches {{v:fusion_concat_mean_ridge:pooled_r2:all}}, so only
  the difference between the two is the network's own gain. That gain is a lower error: the network's
  [[metric:delta_mse]] is lower in all four lines (key contrasts on the
  [[page:fusion/matrix|Fusion matrix]]). On identity it is level with the ridge control in [[line:k562]],
  behind it in [[line:rpe1]] and [[line:hepg2]] and ahead only in [[line:jurkat]]. Of this network's
  heads, only the kNN head reaches STRING-level identity. Why these heads stop there is not yet tested.

## The weights chart

One bar per embedding: its attention weight averaged over the genes and folds of a cell line, for
[[model:fusion_attention_linear]] and [[model:fusion_attention_knn]]. Hover a bar for its value; click for
details.

## Caveats

- A weight shows how much an embedding enters the fused vector, not how useful it is - an embedding can
  receive weight and still add mostly noise. The leave-one-out runs on the
  [[page:fusion/controls|Control runs]] page measure usefulness directly.
- The weights are averages over genes and folds; a single gene's weights can differ.
- DE metrics of the fusion runs exist for seed 0 only.
