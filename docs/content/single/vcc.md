**What this page shows.** The three metrics of the Virtual Cell Challenge (VCC) - [[metric:de_wilcoxon_overlap]]
("DES"), [[metric:pds_l1]] ("PDS") and [[metric:delta_mae]] ("MAE") - and two combined scores for every
single embedding: the [[metric:vcc_score]] and the [[metric:ce2_score]].

**How to read it.** The combined scores answer one question: *how much of the way from
[[model:train_mean]] (0) to a perfect prediction (1) does a model get?* Each member metric is rescaled
against Train Mean of the same cell line and seed, then the members are averaged:

- **VCC score**: DE overlap, pds L1 and MAE; a member worse than Train Mean counts as 0.
- **Cell Eval 2 score**: Cell Eval 2's newer set of six - [[metric:pds_cosine]], [[metric:normalised_error]],
  [[metric:de_wilcoxon_lfc_nmae]], [[metric:de_wilcoxon_direction_fidelity_yield_raw]],
  [[metric:de_wilcoxon_direction_reach_raw]] and [[metric:de_wilcoxon_sig_jaccard]]; a member worse than Train
  Mean can count below 0.

Use the metric picker to look at any member on its own; hover or click a cell for its seeds and
knockdowns.

## Main messages

- **A perfect prediction is far away on every combined score.** [[model:string_node2vec]] reaches
  {{v:string_node2vec:vcc_score:all}} on the VCC score and {{v:string_node2vec:ce2_score:all}} on the Cell
  Eval 2 score, [[model:best_single]] {{v:best_single:vcc_score:all}} and {{v:best_single:ce2_score:all}};
  Train Mean is 0 by construction.
- **Fusion helps a little here.** The best fusion on these scores, stacking with the kNN head
  ([[model:fusion_stacking_knn]]), reaches {{v:fusion_stacking_knn:vcc_score:all}} on the VCC score and
  {{v:fusion_stacking_knn:ce2_score:all}} on the Cell Eval 2 score ([[page:fusion/matrix|Fusion matrix]], metric picker).
- **Naming the exact genes is the hardest part.** DE overlap stays low for every embedding (Best single
  {{v:best_single:de_wilcoxon_overlap:all}}, Train Mean {{v:train_mean:de_wilcoxon_overlap:all}}, Upper
  Bound {{v:upper_bound:de_wilcoxon_overlap:all}}: {{g:best_single:de_wilcoxon_overlap:all}} of the way),
  while the identity metrics are well above chance.
- **The combined scores mix different questions.** Two models with the same score can be good at different
  things; check the members before drawing conclusions.

## Caveats

- **Seed 0 only.** For single embeddings the DE metrics, pds L1 and the normalised error were computed for
  seed 0 only, so the combined scores have no ±.
- **Not leaderboard numbers.** The challenge scored against its own baseline and with older conventions of
  the metrics (for example a different rank denominator in PDS and the predicted control). Here every
  member uses Cell Eval 2's current conventions and Train Mean of the same line and seed, so the scores
  compare models within this site only.
- The challenge's MAE compares expression profiles directly; with the real control on both sides the
  control cancels, so it equals [[metric:delta_mae]] here.
