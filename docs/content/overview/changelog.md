## 8 Dec 2026 - review update

- **Bottom line and Start-here path** on the [[page:overview/summary|Summary]], and a new
  [[page:overview/limitations|Limitations]] page.
- **New sections**: Start here, Setup, Single embeddings, Fusion, Why it works, Explore and Reference.
  The UMAP explorer moved to Explore; this page moved to Reference.
- **New analyses**: paired bootstrap intervals for key contrasts, alignment against the prediction results
  ([[page:alignment/vs-prediction|Alignment vs prediction]]) and results by response strength and response
  group ([[page:genes/groups|Predictable knockdowns]]).
- **Corrections**: [[model:best_single]] is now called "Best single (chosen per fold)" - it is chosen by
  energy distance and is not always the best embedding on pds; [[model:fusion_mkl_knn]] is shown as a main
  run (it is the best fusion on identity); the attention weights are described as they are (far from
  uniform); the identity-loss test is complete (it did not help).
- **Known issue**: the SNF fusions are flagged (implementation bug) and left out of rankings.

## 8 Dec 2026 - first version

The first public version of the results atlas. It contains:

- **Setup**: the task and pipeline, the four Replogle–Nadig screens, the nested splits, the 20 single
  embeddings, the prediction heads and the settings each model chose, every metric with its definition,
  and the baselines and the [[model:upper_bound]].
- **Single embeddings**: benchmark matrix (4 cell lines × the main metrics, with [[model:train_mean]],
  [[model:best_single]] and the Upper Bound), ranking on any metric, the Virtual Cell Challenge metrics and
  the combined scores, and the spread over knockdowns.
- **Fusion**: 28 fusion runs in 14 techniques (early, middle, late and learned fusion with kNN, ridge,
  linear and mean-trained heads), the effect of the head, the attention pooling network and its learned
  weights, the transformer, the control runs (leave-one-embedding-out, random and shuffled embeddings),
  and a table of every run.
- **Identity-loss test** ([[line:k562]] only): attention pooling trained with an extra identity term.
- **Alignment**: how well nine embeddings and three fused spaces match the geometry of the real responses
  (six measures), a UMAP explorer, embedding-versus-embedding comparisons, and why DepMap aligns globally.
- **Genes**: a gene explorer and a two-model comparison, one dot per knockdown.
- **Reference**: glossary, full methods, data sources and a guide to updating the site.

All numbers are read from data files built from the benchmark outputs; texts quote them live.
