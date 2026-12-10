## 10 Dec 2026 - real response as a scanpy-style delta

- **New real response for the alignment pages.** The real response of a knockdown is now computed the
  scanpy way: every cell scaled to 10,000 counts and log1p-transformed, then the mean over the knockdown's
  cells minus the mean over the control cells (before: the log-ratio of the mean counts, pseudocount 0.1).
  It is used for every alignment measure, the UMAP explorer (response map, response groups and response
  strength), the DepMap response-strength analysis, the results by response strength and group, and
  alignment vs prediction. The alignment values change little (median 0.004, at most 0.036, on held-out CCA
  and CKA); the leading single embedding of every measure in every line stays the same (among all spaces,
  only K562's TSI changes leader: the Procrustes fusion now just passes DepMap), while some neighbours in
  the middle of a ranking swap places. The response groups are recomputed (similar biology, other names and sizes), and DepMap's
  correlation with response strength is a little stronger (Spearman −0.45 to −0.60). The prediction
  results and the mean-trained heads do not change.

## 9 Dec 2026 - SNF corrected, exact details

- **SNF corrected and rerun.** The first SNF runs skipped the renormalisation after each step and
  collapsed to a single pattern. SNF now uses the paper's affinity and then the steps of the authors'
  reference code (SNFtool 2.3); all 24 SNF runs (4 lines × 2 heads × 3 split seeds) were rerun, and both
  SNF fusions are back in the matrices and rankings ([[model:fusion_snf_knn]]:
  {{v:fusion_snf_knn:pds_cosine:all}} on [[metric:pds_cosine]]). The fusion code now checks every early and
  middle fusion for a collapsed similarity before it is used; the SNF reruns went through this check.
- **Alignment with embpy's own functions**: Procrustes similarity and held-out CCA now come from embpy
  (`procrustes_similarity`, `cca_sharing`); the values are unchanged.
- **Texts checked against the code.** More than 100 statements were corrected or made exact, among them:
  1,537 genes are the overlap of the four gene panels (all four screens measure the same 6,642 genes); the
  Cell Eval 2 score applies no Box-Cox penalty; the DepMap values are gene effects z-scored per cell line;
  the shift heads scale control cells gene by gene; the networks' epochs come from early stopping; and
  every page now says which metrics exist for which seeds.
- **How it is computed** ([[page:reference/computation|new page]]): every step from the cells to the
  scores - observed response, preprocessing, splits, embeddings, heads, selection, every score, the
  Upper Bound, fusion, statistics and alignment - with the exact values, formulas and rules of the code.
  Each step is closed until clicked; the same details sit, closed, on the Setup, Fusion and Alignment pages.
- **Hover zoom**: the heatmaps and the benchmark matrix enlarge the hovered cell and highlight its row and
  column; the UMAP explorer has a magnifier (Off / 2x / 3x / 5x).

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
