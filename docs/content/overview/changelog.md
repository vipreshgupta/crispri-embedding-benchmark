## 15 Dec 2026 - one tab for S2: an unseen knockdown in a familiar cell line

- **S2 · unseen knockdown.** The benchmark this site started from, now with its own tab. Each cell line is
  run on its own: its knockdowns are split into three folds, each fold is predicted by a model trained on
  the others, and the whole split is repeated with three seeds. The tab has the headline numbers, all eight
  metrics at a glance, every single embedding, the five fusion techniques with each kind of head and the
  view controls, and what every fold chose with the checks of the run
  ([[page:s2/summary|S2 · Summary]]).
- **S2 UMAPs.** Every knockdown of a line as a point, laid out by its measured change: colour it by the
  score one method got on that knockdown to see where the method works and where it does not, or by the
  outer fold that held it out to see how the split is drawn ([[page:s2/umap|S2 · UMAPs]]).
- **The "Single embeddings" and "Fusion" tabs are now part of it.** They showed the same runs as the new
  tab, so they have been folded into it rather than left beside it: the full matrix, the ranking and the
  per-knockdown spread sit with the embeddings, and the fusion matrix, the key contrasts, the heads, the
  attention weights, the control runs and the table of every run sit with the fusion pages. Old links and
  bookmarks still work - they are redirected to the page the content moved to.
- **Main result.** The embedding carries real information even when the cell line is familiar, network
  embeddings lead, and fusing nine embeddings does not beat picking the right one - but everything is still
  far from Cell Eval 2's Upper Bound.
- **Ridge on control expression × embedding removed.** The S1 model that multiplied every embedding
  component by every control-expression component is no longer part of the analysis. Ridge with the control
  expression and control expression alone are unchanged.

## 14 Dec 2026 - new tab: S1, a seen knockdown in an unseen cell line

- **S1 · unseen line.** Each of the four lines is held out in turn; ridge (with and without the line's
  control expression) and kNN learn from the other three lines and predict the knockdowns the held-out
  line shares with them. Every setting is chosen inside the training lines by the energy distance. The tab
  has the headline numbers, every metric at a glance, all 12 embeddings, what the control expression adds,
  UMAPs of the measured and predicted changes, and every setting chosen with the checks of the run
  ([[page:s1/summary|S1 · Summary]]).
- **Main result.** Gene embeddings carry a real signal in the held-out lines, but copying the knockdown's
  measured change from the other lines (the cross-line mean) is clearly better.

## 11 Dec 2026 - corrections after a full check of code and results

- **Ridge heads of the fusions: a wider grid.** The four ridge fusions now choose α from 10⁻⁴ to 10⁴
  (nine values). Before, the grid stopped at 0.1, and all four chose 0.1, its edge, in every fold. All four
  were rerun. Concatenation, Procrustes and CCA now choose 10⁻⁴ and stacking mostly 0.1, but below 0.1 the
  inner energy hardly changes except for CCA: only [[model:fusion_gcca_ridge]] changed, and it improved in
  every line ([[metric:pds_cosine]] +0.025 to +0.027, [[metric:delta_pearson]] +0.008 to +0.010), to about
  the level of [[model:fusion_concat_ridge]].
- **Mean-trained heads learn from the evaluation cells.** The three mean-trained fusions
  ([[model:fusion_concat_mean_knn]], [[model:fusion_concat_mean_ridge]] and
  [[model:fusion_attention_mean_linear]]) now learn from each knockdown's pseudobulk over its evaluation
  cells (at most 50) against the 4,000 evaluation controls - the cells the other heads learn from and every
  model is scored on. Before, the pseudobulks were over every cell of the screen. All three were rerun:
  [[metric:pds_cosine]] moved by at most 0.007 and [[metric:delta_pearson]] by at most 0.004, in both
  directions, and [[metric:delta_mse]] by at most 0.0005. The two concatenation heads lost on the DE metrics
  in [[line:k562]] and [[line:jurkat]] (DE overlap in Jurkat 0.044 to 0.026 with kNN, 0.040 to 0.023 with
  ridge), and with them on the combined scores (by up to 0.035); the attention network hardly changed. It
  still chooses the larger of its two dropout values in 35 of 36 folds
  ([[page:overview/limitations|Limitations]]).
- **A control without a network.** [[model:fusion_attention_mean_linear]] is now set against ridge on the
  same concatenated embeddings and the same targets ([[model:fusion_concat_mean_ridge]]), fitted exactly, in
  the texts and in a new key contrast on the [[page:s2/fusion|Fusion runs]]: only the difference
  between the two is the network's own gain. That gain is a lower error ([[metric:delta_mse]] lower in all
  four lines); on identity the network is level with ridge in [[line:k562]], behind it in [[line:rpe1]] and
  [[line:hepg2]] and ahead only in [[line:jurkat]]. Three more key contrasts set Procrustes, CCA and stacking
  with the kNN head against STRING.
- **Response strength without sampling noise.** The strength of a knockdown is now the length of its delta
  vector with its expected sampling noise removed, √max(‖delta‖² − noise², 0); before it was the log of the
  raw length, which for weak knockdowns is mostly noise. 21 to 48 knockdowns per line (1.7 to 4.4%) have no
  response above the noise (strength 0). It changes the UMAP colouring and details, the results by response
  strength and the DepMap analysis, which now predicts the rank of the strength: DepMap's correlation with
  strength changes little (HepG2 −0.50 to −0.53), and STRING predicts strength a little better than before
  (cross-validated Spearman 0.10 to 0.18, before 0.01 to 0.17).
- **Chance levels and QSI.** The chance level of CKA, Procrustes and CCA is now each space's (and each
  pair's) own: the mean over 50 shuffles of its genes. Before, every space had one value per line, taken
  from the comparison of two embeddings, which was off by up to 8× for CKA (it depends on each space's
  dimension); the rankings do not change. Shared neighbours' chance is exact, 10/(n − 1). QSI is now
  computed exactly instead of on 20,000 sampled quadruplets: values move by at most 0.007, and DepMap still
  leads QSI in every line.
- **No gap closed for DE direction.** Its Upper Bound covers fewer knockdowns than the models (those with
  10 significant genes at half depth), so a gap closed would divide by a gap measured on other knockdowns.
- **Texts corrected**: statements about averages over the four lines now say where single lines differ
  (for example, the cell-trained shift heads have a higher [[metric:pooled_r2]] than STRING alone in
  [[line:k562]] and [[line:jurkat]] but a lower one in [[line:rpe1]] and [[line:hepg2]], and in RPE1
  Procrustes and CCA with the kNN head are ahead of attention pooling on identity); [[page:alignment/pairs|DepMap's closest embeddings]] and
  the alignment measures ([[page:alignment/measures|which space leads where]]; QSI 0.57 to 0.63); fused
  spaces on the alignment overview; the cells behind the real responses and the mean-trained heads in the
  exact details; the attention diagram (its weights are far from uniform; the kNN head's identity is clearly
  higher than the linear head's in three lines, about the same in RPE1); weak responses cap pds
  ([[page:genes/groups|Predictable knockdowns]]).
- **Limitations added**: the plain (V-statistic) energy used for choosing settings, the gene panel chosen on
  all cells of a line, and the few dropout and weight-decay values of the attention networks.

## 10 Dec 2026 - real response from all cells, paired comparisons

- **New real response for the alignment pages.** The real response of a knockdown is now computed the
  scanpy way: every cell scaled to 10,000 counts and log1p-transformed, then the mean over all the
  knockdown's cells minus the mean over all control cells (before: the log-ratio of the mean counts of the
  same cells, pseudocount 0.1). It is used for every alignment measure, the UMAP explorer (response map,
  response groups and response strength), the DepMap response-strength analysis, the results by response
  strength and group, and alignment vs prediction. The alignment values change little (median 0.005, at
  most 0.052, on held-out CCA); the leading space of every measure in every line stays the same, among the
  single embeddings and among all twelve spaces, while some spaces further down a ranking swap places.
  The response groups are recomputed (similar biology, other names and sizes), and DepMap's correlation
  with response strength is a little stronger (Spearman −0.45 to −0.60, before −0.41 to −0.59). The
  prediction results and the mean-trained heads do not change. A first version of this update, online for
  a few hours, averaged only the evaluation cells (at most 50 per knockdown and 4,000 controls); its
  values differ from the final ones by at most 0.023.
- **Differences and ranks paired by split seed.** Every difference between two models (the "Compared
  with", "vs Train Mean" and "vs Best single" rows, the "Δ Train Mean" view of the matrices, the bar
  charts and the numbers in the texts and cards), every rank and the gap closed now compare the two on the
  split seeds both have. Before, a value that exists for seed 0 only - every DE score of the embeddings and
  fusions, for example - was set against the other model's mean over three seeds. The Upper Bound is never
  paired: its three values come from half-splits of the cells, not from split seeds.
- **Texts corrected**: the statistics details ([[page:reference/computation|How it is computed]]) describe
  the pairing; the two combined scores exist on all three seeds for the three baselines (seed 0 only for
  the embeddings and fusions); the UMAP caveats give the number of GO terms tested (640 to 777 per line, not thousands); the exact details list
  the five forms of the real response and which cells each uses.

## 9 Dec 2026 - exact details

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
  energy distance and is not always the best embedding on pds; the attention weights are described as
  they are (far from uniform).

## 8 Dec 2026 - first version

The first public version of the results atlas. It contains:

- **Setup**: the task and pipeline, the four Replogle–Nadig screens, the nested splits, the 20 single
  embeddings, the prediction heads and the settings each model chose, every metric with its definition,
  and the baselines and the [[model:upper_bound]].
- **Single embeddings**: benchmark matrix (4 cell lines × the main metrics, with [[model:train_mean]],
  [[model:best_single]] and the Upper Bound), ranking on any metric, the Virtual Cell Challenge metrics and
  the combined scores, and the spread over knockdowns.
- **Fusion**: concatenation, CCA, Procrustes, stacking and attention pooling (early, middle, late and
  learned fusion with kNN, ridge, linear and mean-trained heads), the effect of the head, the attention
  pooling network and its learned weights, the control runs (leave-one-embedding-out, random and shuffled
  embeddings), and a table of every run.
- **Alignment**: how well nine embeddings and three fused spaces match the geometry of the real responses
  (six measures), a UMAP explorer, embedding-versus-embedding comparisons, and why DepMap aligns globally.
- **Genes**: a gene explorer and a two-model comparison, one dot per knockdown.
- **Reference**: glossary, full methods, data sources and a guide to updating the site.

All numbers are read from data files built from the benchmark outputs; texts quote them live.
