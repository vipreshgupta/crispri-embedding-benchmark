A score only means something next to what you get *without* knowing the gene, and next to the best score
the data allow. These rows give that frame. The chart below shows them on any metric (pick one above the
chart) for all four lines.

## Baselines - no information about the gene

- [[model:train_mean]] - **the main reference.** For a test knockdown with *n* real cells, each predicted
  cell is a real cell of a randomly chosen training knockdown. In effect it predicts the average knockdown,
  the same for every test gene. Its random draws are shared with every model (the same seed and gene give
  the same draws), so comparisons with it are paired. [[metric:pooled_r2]] and the combined scores are 0
  for Train Mean by definition.
- [[model:perturb_mean]] - real cells drawn from all training knockdowns' cells pooled together, so
  knockdowns with many cells count more.
- [[model:control_cells]] - unperturbed cells: a prediction of "no change".
- [[model:random_embedding]] - a random 128-dimensional embedding with the same heads and settings search
  as the real embeddings (mean of three random draws). It shows what the heads achieve with an embedding
  that carries no information.

Train Mean scores about 0.5 on [[metric:pds_cosine]] ({{v:train_mean:pds_cosine:all}}) but above 0 on
[[metric:delta_pearson]] ({{v:train_mean:delta_pearson:all}}) and above 0.5 on
[[metric:de_wilcoxon_direction_match]] ({{v:train_mean:de_wilcoxon_direction_match:all}}): many knockdowns
share part of their response, so the average knockdown is already partly right. That is why every result
on this site is read against Train Mean rather than against the theoretical chance level.

## References

- [[model:best_single]] - in each outer fold, the single embedding that the training knockdowns preferred
  (lowest inner energy distance). It is what a user would get by choosing an embedding without seeing the
  test knockdowns. It is not always the best embedding: choosing by inner energy distance does not always
  pick the embedding that is best on pds. STRING functional alone scores
  {{v:string_functional:pds_cosine:all}}, higher than Best single, mainly because Best single picks DepMap
  in [[line:rpe1]] ({{v:best_single:pds_cosine:rpe1}} vs {{v:string_functional:pds_cosine:rpe1}}). Fusions
  are therefore compared with both Best single and [[model:string_functional]].
- [[model:upper_bound]] - **an estimate of the best score the noise in the data allows.**

## The Upper Bound

A knockdown has only a few dozen cells, so even a perfect model could not reproduce the real cells
exactly: a second batch of real cells would not match the first either. Cell Eval 2's data ceiling
measures this from the real data alone:

1. each knockdown's real cells, and the control cells, are split at random into two halves;
2. one half is scored as if it were the "prediction" of the other, with the benchmark's metrics and
   settings (each half against its own half of the control cells);
3. because each half has only half the cells, the score is corrected to full depth with the
   Spearman-Brown formula, r' = 2r / (1 + r).

Caveats:

- It is an **estimate, not a proof**: it comes from random half-splits (three here, one per seed), and a
  model that removes noise better than half of the real data could in principle score above it.
- It is defined only for the metrics where Cell Eval 2 has validated the correction: [[metric:pds_cosine]],
  [[metric:pds_l1]], [[metric:pds_l2]], [[metric:delta_pearson]], [[metric:de_wilcoxon_overlap]] and
  [[metric:de_wilcoxon_direction_match]]. Other metrics show no Upper Bound (grey cells).
- "Gap closed" bars place a model between Train Mean (0) and the Upper Bound (1).

For pds cosine the Upper Bound is {{v:upper_bound:pds_cosine:all}} (all lines), against
{{v:string_functional:pds_cosine:all}} for the best single embedding, [[model:string_functional]], and
{{v:train_mean:pds_cosine:all}} for Train Mean: STRING gets {{g:string_functional:pds_cosine:all}} of the
way from Train Mean to the Upper Bound.
