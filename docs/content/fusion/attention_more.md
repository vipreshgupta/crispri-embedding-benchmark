## How attention pooling works

1. Each of the nine embeddings of a gene passes through its own small encoder (50 → 128 dimensions).
2. A small gated scoring layer gives every encoded embedding a score for this gene; one learned number per
   embedding is added as a global preference.
3. A softmax over the embeddings the gene has turns the scores into weights α that sum to 1.
4. The fused vector is the weighted sum of the encoded embeddings.
5. A linear layer turns the fused vector into the predicted shift of expression, which is applied to real
   control cells. In the **kNN version**, the fused vector instead replaces the embedding in the kNN head.

This is **attention pooling, not self-attention**: the embeddings never exchange information, they are only
weighted and added. Self-attention between embeddings is what the [[page:fusion/transformer|transformer]]
does. The network has about 82,000 parameters and is trained on the training knockdowns only, with the
settings chosen by the inner cross-validation.

## Main messages

- **The kNN version reaches STRING's level on identity**: [[metric:pds_cosine]]
  {{v:fusion_attention_knn:pds_cosine:all}}, against {{v:string_functional:pds_cosine:all}} for
  [[model:string_functional]] alone and {{v:fusion_attention_linear:pds_cosine:all}} for the linear head.
  The best fusion on identity is [[model:fusion_mkl_knn]] ({{v:fusion_mkl_knn:pds_cosine:all}}).
- **The weights are far from uniform** (one ninth, about 0.11, each would be uniform). DepMap
  ([[model:depmap_1178]]) gets the largest share in [[line:k562]], [[line:rpe1]] and [[line:hepg2]] (up to
  0.31 in RPE1), STRING in [[line:jurkat]]; HyenaDNA is almost switched off (0.03 or less).
- **Gated fusion stays close to uniform (0.09 to 0.13), but it does prefer embeddings.** Its one weight per
  embedding for all genes comes from a free number that starts at zero, and the optimiser (AdamW, learning
  rate 10⁻³, one step per epoch) can move it by at most about 0.001 per step. Over its 139 to 296 epochs the
  weights spread to a median 86% of the largest spread that allows, so the closeness to uniform reflects the
  step size, not the embeddings. The order is the same in all four lines: [[model:string_functional]]
  highest (about 0.13), then [[model:pops]] and [[model:genept_scaled]], and [[model:esm2_650m]],
  [[model:gene2vec]] and [[model:hyenadna]] lowest (0.09 to 0.10).
- **A hypothesis for the linear head.** The linear heads that shift control cells all reach about 0.61 to 0.63
  on pds, whether trained on cells or on pseudobulks (attention pooling:
  {{v:fusion_attention_linear:pds_cosine:all}} and {{v:fusion_attention_mean_linear:pds_cosine:all}}).
  The cell-trained versions (one PCA-50 shift per knockdown, applied as the same gene-by-gene factor to
  every emitted control cell) also lose the pattern: their [[metric:delta_pearson]]
  ({{v:fusion_attention_linear:delta_pearson:all}}) is below Train Mean's
  ({{v:train_mean:delta_pearson:all}}). Training the same network on pseudobulk log-ratios
  ([[model:fusion_attention_mean_linear]]) restores the pattern
  ({{v:fusion_attention_mean_linear:delta_pearson:all}}) and gives the lowest error on the site
  ([[metric:pooled_r2]] {{v:fusion_attention_mean_linear:pooled_r2:all}}), but not identity. Of this network's heads, only the kNN head reaches
  STRING-level identity. Why these heads stop there is not yet tested.

## The weights chart

One bar per embedding: its attention weight averaged over the genes and folds of a cell line, for
[[model:fusion_attention_linear]], [[model:fusion_attention_knn]] and, for comparison,
[[model:fusion_gated_linear]] (one global weight per embedding). Hover a bar for its value; click for
details.

## Caveats

- A weight shows how much an embedding enters the fused vector, not how useful it is - an embedding can
  receive weight and still add mostly noise. The leave-one-out runs on the
  [[page:fusion/controls|Control runs]] page measure usefulness directly.
- The weights are averages over genes and folds; a single gene's weights can differ.
- DE metrics of the fusion runs exist for seed 0 only.
