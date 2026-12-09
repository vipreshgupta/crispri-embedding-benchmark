## Identity-loss test (K562)

**Why.** Trained only on the squared error, the attention network's linear head stays below STRING on
identity. This test asks whether adding an **identity term** to the loss helps: the network is rewarded
when each prediction is more similar to its own knockdown's real response than to the other knockdowns'
responses.

**What was changed.** The loss is the squared error plus λ times an InfoNCE term: each prediction must be
closer (cosine similarity, with predictions and real shifts both centred on the training knockdowns' mean
shift) to its own real shift than to the shifts of the other training knockdowns, with temperature 0.1.
The weight λ is 0.5 or 2, chosen by the inner cross-validation together with dropout; weight decay is
fixed at 10⁻⁴, and early stopping uses the combined loss. Everything else - embeddings, network, splits,
selection - is unchanged, and both the linear and the kNN head were run, on [[line:k562]] only, for all 3
seeds.

**Result: the identity term did not help.** It made the linear head worse on every metric, including
identity, and left the kNN version about where it was: identity unchanged within seed noise, a small
gain on delta Pearson and a small loss on pooled R².

| Head | Metric | Unchanged (MSE only) | With identity term |
|---|---|---|---|
| linear | [[metric:pds_cosine]] | {{v:fusion_attention_linear:pds_cosine:k562}} | {{v:fusion_attention_rank_linear:pds_cosine:k562}} |
| linear | [[metric:delta_pearson]] | {{v:fusion_attention_linear:delta_pearson:k562}} | {{v:fusion_attention_rank_linear:delta_pearson:k562}} |
| linear | [[metric:pooled_r2]] | {{v:fusion_attention_linear:pooled_r2:k562}} | {{v:fusion_attention_rank_linear:pooled_r2:k562}} |
| linear | [[metric:de_wilcoxon_overlap]] (seed 0) | {{v:fusion_attention_linear:de_wilcoxon_overlap:k562}} | {{v:fusion_attention_rank_linear:de_wilcoxon_overlap:k562}} |
| kNN | [[metric:pds_cosine]] | {{v:fusion_attention_knn:pds_cosine:k562}} | {{v:fusion_attention_rank_knn:pds_cosine:k562}} |
| kNN | [[metric:delta_pearson]] | {{v:fusion_attention_knn:delta_pearson:k562}} | {{v:fusion_attention_rank_knn:delta_pearson:k562}} |
| kNN | [[metric:pooled_r2]] | {{v:fusion_attention_knn:pooled_r2:k562}} | {{v:fusion_attention_rank_knn:pooled_r2:k562}} |

(K562, mean ± SD over 3 seeds; DE overlap seed 0 only.) With the identity term, the network also shifts its
weights: DepMap's share in K562 roughly halves (0.167 → 0.081) and STRING's rises (0.146 → 0.156).

**How to read the chart below.** It shows K562 only. Compare each test run with its unchanged twin;
[[model:string_functional]] alone ({{v:string_functional:pds_cosine:k562}}) and [[model:best_single]]
({{v:best_single:pds_cosine:k562}}) give the level to beat; the dashed line is [[model:train_mean]].
Switch the metric to [[metric:pooled_r2]] or [[metric:delta_pearson]] to see that the error did not
improve either. Differences smaller than the ± between seeds are not meaningful.
