## How to read it

One row per embedding, grouped by type (network, text, fitness, other, sequence) and sorted by the 4-line
mean within each metric block. Darker = better within a metric. The bars on the right give the 4-line
mean - the bar's length is the value itself, from the metric's chance level (else 0), so for the error
metrics a shorter bar is better; the dashed line is Train Mean - and the share of the gap between Train Mean (0) and the Upper Bound
(1) that the model closes. Hover a cell for its numbers; click it for every seed, the rank, the
differences to Train Mean and Best single, and its knockdowns. Use the metric picker to swap in any other
metric. The grey column on the right is the planned setting S3 ([[page:overview/roadmap|Roadmap]]); S1
has its own tab, [[page:s1/summary|S1 · unseen line]].

## Main messages

- **Function beats sequence.** Network, text and fitness embeddings sit clearly above Train Mean in every
  line. The protein-sequence model [[model:esm2_650m]] carries a small but clear signal
  ({{v:esm2_650m:pds_cosine:all}} on pds cosine, {{g:esm2_650m:pds_cosine:all}} of the way from Train Mean
  to the Upper Bound, against {{g:string_functional:pds_cosine:all}} for STRING). The DNA model
  [[model:hyenadna]] is at chance ({{v:hyenadna:pds_cosine:all}}; Train Mean
  {{v:train_mean:pds_cosine:all}}). Co-expression ([[model:gene2vec]], {{v:gene2vec:pds_cosine:all}}) and
  [[model:control_pca]] ({{v:control_pca:pds_cosine:all}}) are as weak as the sequence models.
- **STRING leads on identity.** [[model:string_functional]] reaches {{v:string_functional:pds_cosine:all}},
  [[model:string_node2vec]] {{v:string_node2vec:pds_cosine:all}}.
- **Best single is a choice, not the best embedding.** [[model:best_single]] takes, in each fold, the
  embedding with the lowest inner energy distance on the training knockdowns. Choosing by inner energy
  distance does not always pick the embedding that is best on pds: STRING functional alone scores
  {{v:string_functional:pds_cosine:all}}, higher than Best single ({{v:best_single:pds_cosine:all}}),
  mainly because Best single picks DepMap in [[line:rpe1]] ({{v:best_single:pds_cosine:rpe1}} vs
  {{v:string_functional:pds_cosine:rpe1}}). In RPE1 the training folds mostly pick DepMap, usually the
  205-line version ([[model:depmap_205]]); in the other lines mostly STRING node2vec.
- **Much room is left.** Even the best embeddings close only part of the gap to the Upper Bound: STRING
  gets {{g:string_functional:pds_cosine:all}} of the way on identity and
  {{g:string_functional:delta_pearson:all}} on the pattern.

## How the cell lines differ

Always compare models within a line; the lines differ in ways that move every model.

- **RPE1 has the strongest shared response.** Many RPE1 knockdowns change the same genes, so even Train
  Mean gets the pattern partly right there ([[metric:delta_pearson]] {{v:train_mean:delta_pearson:rpe1}},
  against {{v:train_mean:delta_pearson:k562}} in [[line:k562]]). The Upper Bound on the pattern is also
  highest in RPE1 ({{v:upper_bound:delta_pearson:rpe1}}).
- **Identity is hardest in RPE1.** STRING reaches {{v:string_functional:pds_cosine:rpe1}} there
  ({{g:string_functional:pds_cosine:rpe1}} of the way to the Upper Bound) and
  {{v:string_functional:pds_cosine:k562}} in K562 ({{g:string_functional:pds_cosine:k562}}). Best single
  gets only {{g:best_single:pds_cosine:rpe1}} of the way in RPE1.
- **In RPE1 and [[line:hepg2]] the heads that shift control cells come close to STRING on identity**: for
  example [[model:fusion_concat_ridge]] {{v:fusion_concat_ridge:pds_cosine:rpe1}} and
  [[model:fusion_attention_linear]] {{v:fusion_attention_linear:pds_cosine:rpe1}} in RPE1, against STRING
  with the kNN head ({{v:string_functional:pds_cosine:rpe1}}), while they are clearly below it in K562 and
  [[line:jurkat]].
- **The lines have different numbers of cells per knockdown** in the full screens (median 109 in K562, 78
  in RPE1, 53 in HepG2, 88 in Jurkat; [[page:setup/data|Data]]). The scored cells are capped at 50 per
  knockdown in every line.

## Caveats

- [[metric:de_wilcoxon_overlap]] (and the other DE metrics, [[metric:pds_l1]], [[metric:pds_l2]] and
  [[metric:normalised_error]]) exist for seed 0 only for single embeddings, so they have no ±.
- The Upper Bound is an estimate from random half-splits of the real cells, defined for pds, delta Pearson,
  DE overlap and DE direction only; error metrics show no Upper Bound and no gap bar.
- A knockdown whose gene is missing from an embedding is predicted by Train Mean, so low coverage pulls
  an embedding towards Train Mean.
- [[metric:pooled_r2]] is relative to Train Mean in the same fold; 0 means "no better than the average
  knockdown".
- More in [[page:overview/limitations|Limitations]].
