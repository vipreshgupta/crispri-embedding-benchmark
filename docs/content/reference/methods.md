The complete methods behind every number on this site, in the order of the pipeline. Plain-language
versions are on the [[page:setup/task|Setup]] pages; terms are in the [[page:reference/glossary|Glossary]].

## 1. Data

**Screens.** The Replogle–Nadig genome-scale CRISPRi Perturb-seq screens of essential genes in four human
cell lines: [[line:k562]], [[line:rpe1]], [[line:hepg2]] and [[line:jurkat]]. Each cell carries one
dual-guide construct (two guide RNAs against the same gene); a knockdown pools all guide pairs of its gene
(15 to 38 knockdowns per line have more than one pair). Cells with non-targeting guides are the control
cells.

**Cells.** Per line, up to 50 cells per knockdown and 4,000 control cells are kept as evaluation cells (a
seeded random subsample). A knockdown needs at least 20 cells; every benchmarked knockdown has at least 30.
K562 has 1,383 benchmarked knockdowns; the other lines are on the [[page:setup/data|Data]] page.

**Genes.** All four screens measure the same 6,642 genes. The gene panel of a line is its 2,000 most highly
variable genes (Seurat method) plus every knocked-down gene measured in the screen, about 3,000 genes per
line (union of the four panels: 4,579 genes; in all four panels: 1,537). Knockdowns by number of lines
they appear in: 638 in four, 710 in three, 402 in two, 273 in one.

**Expression.** The source, the Arc Institute's combined file of the four screens, stores log-normalised
values; integer counts are recovered from them. The models work on log1p(CP10k): each cell's counts scaled
to 10,000 in total over the 6,642 genes, then log(1 + x). Cell Eval 2 receives counts (the real cells'
counts; for the shift heads, the emitted counts) and normalises them itself, over the panel genes.

## 2. Task

Setting **S2**: predict the single cells of a knockdown that is not in the training set, in a cell line
whose other knockdowns are, from the embedding of the knocked-down gene. For a test knockdown with *n*
real evaluation cells, every model outputs *n* predicted cells.

## 3. Splits

- **Outer folds.** A shuffled K-fold over identity groups (as `embpy.tl.benchmark`, the lab's LINCS
  benchmark): 3 folds, repeated for split seeds 0, 1 and 2. Every knockdown is in the test fold exactly
  once per seed. Identity groups join knockdowns naming the same gene (resolved through Ensembl gene
  ids); in these screens every knockdown is its own group.
- **Inner folds.** Inside each outer training set, 3 inner folds made the same way choose every setting.
- **Common random numbers.** Every draw for a predicted cell (which training knockdown, neighbour, cell or
  control cell) comes from one generator per knockdown and seed, shared by all models and embeddings. The
  control cell paired with each training cell (ridge head, learned fusions) is drawn once per line.

## 4. Single-embedding prediction

**Embeddings.** Twenty embeddings in five groups (network, text, fitness, other gene priors, sequence; see
[[page:setup/embeddings|The 20 embeddings]]). Variants - the pooling of language models (CLS, mean, max,
min, last; HyenaDNA has no CLS token), the protein isoform (canonical or the mean of all isoforms) and the
DNA region (full locus, exons, introns) - are chosen per outer fold by the inner cross-validation, as is
the post-processing: all eight combinations of L2 normalisation (or not), z-scoring (or not) and PCA to 50
dimensions (or not), fitted on the outer training knockdowns that have a vector (also inside the inner
cross-validation, which therefore sees the inner-validation knockdowns' vectors, never their responses).
The choice has two stages (see Selection).

**Coverage.** A knockdown whose gene has no vector in an embedding is predicted by Train Mean (flagged as a
fallback), so every set is scored on every knockdown.

**kNN head.** The training knockdowns are ranked by squared Euclidean distance to the test gene in the
post-processed embedding. Each predicted cell is drawn by picking one of the *k* nearest training
knockdowns uniformly at random, then one of its real cells. *k* ∈ {1, 2, 3, 5, 10, 20, 50}.

**Ridge head.** A PCA basis (50 components) of log1p(CP10k) is fitted on the outer fold's training and
control cells. Each training cell's target is its PCA coordinates minus those of a randomly paired control
cell of the same gem group; the input is the knockdown's embedding; each cell is weighted 1/*n* for a
knockdown with *n* cells, which reduces exactly to ridge regression (with intercept) on each knockdown's
mean residual. α ∈ {0.1, 1, 10, 100, 1,000, 10,000}. To predict, real control cells are emitted with
their counts scaled gene by gene by exp(shift · Pᵀ), so genes a cell does not express stay at zero.

**Selection.** Every combination of head, *k* or α, post-processing and variant predicts each inner fold
from the other two. Its predicted cells are compared with the real cells of each inner-validation
knockdown by the energy distance in the inner fold's PCA space,

$$E(X, Y) = 2\,\mathbb{E}\lVert X - Y \rVert - \mathbb{E}\lVert X - X' \rVert - \mathbb{E}\lVert Y - Y' \rVert.$$

The choice has two stages: within each variant, the head, *k* or α and post-processing with the lowest
mean energy over the inner-validation knockdowns the variant covers win; then, across variants, the one
with the lowest coverage-adjusted energy (defined under Best single below). The ridge candidates are scored
on the cells they emit. The published selection was moved to this scoring from an earlier one (control
cells plus the shift, in PCA space) by rescoring only the fold choices where the earlier scoring had picked
ridge; where it had picked kNN, kNN was kept, because an earlier check over 52 folds had found emitted
ridge never scoring better than the best additively scored ridge (the check was not repeated for every
fold). kNN was chosen in 841 of the 864 fold choices (97%; 661 of 684 without the
random embeddings, control-cell PCA and Best single, which always chose kNN). All 23 ridge choices are
DepMap: both versions in K562 (DepMap 1,178 in 9 of 9 folds, DepMap 205 in 8) and DepMap 1,178 in Jurkat
(6 of 9).

**Best single.** In each outer fold, among all single embedding sets (every model and variant; the random
embeddings and control-cell PCA excluded), the one with the lowest coverage-adjusted inner energy - the
mean over all inner-validation knockdowns, counting Train Mean's energy for those the embedding does not
cover. Because the choice is made on energy distance and the results are scored on pds and the other
metrics, Best single is not always the best embedding on them: it picks DepMap (mostly the 205-line
version) in most RPE1 folds, where STRING functional alone scores higher.

## 5. Baselines

- **Train Mean**: for a test knockdown with *n* evaluation cells (at most 50), each predicted cell is a
  real cell of a training knockdown chosen uniformly at random.
- **Perturb Mean**: real cells drawn uniformly from all training knockdowns' evaluation cells pooled.
- **Control cells**: real control cells (a prediction of no change).
- **Random embedding**: a Gaussian random 128-dimensional embedding with the same heads and selection; three
  independent draws, averaged per split seed.

## 6. Evaluation

**Cell Eval 2** version 0.22.0 with its default (v2) configuration: count input (fractional counts allowed
for the emitted cells), the real control cells as the reference for both the real and the predicted change,
and pseudobulks built from the summed counts of each group, scaled to 50,000 over the panel genes and
log-transformed. Per split seed, the predictions of the three test folds are assembled - every knockdown of
the line once - and scored in one run against the line's real evaluation cells (at most 50 per knockdown,
and the 4,000 control cells).

**Metrics** (definitions on [[page:setup/metrics|Metrics]] and in each metric's details):

- pds cosine, L1 and L2: rank of the knockdown's own real change among the real changes of all *N*
  knockdowns of the line by distance to the predicted change, with every knocked-down target gene removed
  from the gene space, ties at the average rank:

$$\mathrm{pds}_p = 1 - \frac{r_p}{N - 1};$$

- delta Pearson, delta MSE, delta MAE over the gene panel;
- DE metrics: a two-sided Wilcoxon rank-sum test of each gene between the group's cells and the real
  control cells (for the predicted cells too), on per-cell counts per million, only for genes with a mean
  above 5 counts per million in the control cells; Benjamini–Hochberg within each knockdown, significant at
  adjusted p < 0.05; log2 fold change of the mean counts per million. Metrics: DE overlap (predicted genes
  ranked by absolute log2 fold change), DE direction, LFC nMAE, direction fidelity yield, direction reach
  (predicted genes ranked by significance, then adjusted p), DE Jaccard; the knockdown's own gene is left
  out of LFC nMAE, DE Jaccard, fidelity yield and reach, not out of DE overlap and DE direction;
- normalised error = Σ bias-corrected capped squared error / Σ bias-corrected distance of the real
  knockdown from the control (Cell Eval 2's `expr_mse_unbiased_capped_norm`);
- pooled R² (ours, after Cole et al.), per outer fold *f*:

$$R^2_{\mathrm{pooled}} = \frac{1}{3}\sum_{f}\Big(1 - \frac{\sum_{p\in f}\mathrm{MSE}_\delta(\mathrm{model},p)}{\sum_{p\in f}\mathrm{MSE}_\delta(\mathrm{Train\ Mean},p)}\Big),$$

  a knockdown without a prediction counting as Train Mean;
- VCC score: Cell Eval 2's `compat.score_agg_metrics` on its `vcc` profile (MAE, pds L1, DE overlap),
  each member scaled against Train Mean of the same line and seed and clipped at 0, then averaged;
- Cell Eval 2 score: Cell Eval 2's `score_metrics` on its 2026 competition members (pds cosine,
  normalised error, LFC nMAE, direction fidelity yield, direction reach, DE Jaccard) against Train Mean of
  the same line and seed, with the library's scoring policies.

**Seeds.** All metrics for all 3 seeds, except: for single embeddings (including the random embedding),
pds L1, pds L2, the normalised error and all DE metrics on seed 0 only; for fusions, the DE metrics on
seed 0 only (and, for the attention-pooling kNN run and the identity-loss runs, also pds L1, pds L2 and the
normalised error). Composite scores need these and follow them. Train Mean, Perturb Mean and the control cells
have every metric on all 3 seeds.

**Aggregation.** Per line and seed, the mean over the knockdowns with a finite value (pooled R², the
normalised error and the composite scores as defined above). The site shows the mean ± SD over the seeds
present; for all four lines, the mean over the lines within each seed (seeds present in every line), then
mean ± SD over seeds.

## 7. Upper Bound

Cell Eval 2's data ceiling (`cell_eval2.ceiling.compute_ceiling`) with the benchmark's metric settings,
computed from the real data alone. Each knockdown's evaluation cells and the control cells are split at
random into two disjoint halves of ⌊*n*/2⌋ cells; one half is scored as the prediction of the other, each
half against its own half of the control cells; each metric's mean *r* over the knockdowns is corrected
from half to full depth by Spearman-Brown,

$$r' = \frac{2r}{1 + r}\quad (r > 0).$$

Three random half-splits (seeds 0, 1, 2) give the "seeds" of the Upper Bound. Cell Eval 2 applies the
correction only to the metrics whose implementation it checked against the original cell-eval metrics on
which the correction was validated (under cell-eval's older conventions; it is applied to the current ones
on the same empirical footing); of the metrics here: pds cosine, L1 and L2, delta Pearson, DE overlap and
DE direction. It is an empirical estimate, not a proven bound: a model that removes noise better than half
of the real data could score above it. For DE direction it averages over fewer knockdowns than the models:
the metric needs at least 10 significant genes, which fewer knockdowns reach at half depth (seed 0: 570 of
1,383 in K562 and 602 of 1,340 in HepG2, against 825 of 1,340 for the HepG2 models), and these respond
more strongly.

## 8. Fusion

**Views.** Nine embeddings with one fixed variant each: STRING functional, DepMap (1,178 lines), GenePT
scaled, PoPS, WikiCrow, Omics, ESM2 650M (canonical isoform, mean pooling), gene2vec and HyenaDNA (full
locus, mean pooling). Each is z-scored and reduced to 50 dimensions by PCA fitted on the training genes of
each fit (inner or outer) that have the view, then scaled to the same mean squared norm. A missing view is
handled per technique: left out of softmaxes and means (attention, gated fusion, DeepSets, Procrustes,
GCCA, the kNN similarity of the kernel average and MKL; late fusions renormalise their weights), masked by
padding (transformer), set to zeros plus a missing flag (concatenation, concatenation + linear head),
counted as zero rows in the kernel-ridge kernels of the kernel average and MKL, and in SNF replaced by the
mean affinity of the views both genes share.

**Techniques.**

- *Early* - concatenation: the nine views side by side with a missing flag per view, PCA to 50 on the
  training genes.
- *Middle* - generalised CCA (MAXVAR), fitted on the training genes that have all nine views: shared
  directions *G* = the leading eigenvectors of Σᵥ Pᵥ (maximising Σᵥ tr(GᵀPᵥG) with GᵀG = I), with the ridge
  hat matrix Pᵥ = Xᵥ(XᵥᵀXᵥ + λI)⁻¹Xᵥᵀ, λ = reg × trace / dimension, reg ∈ {0.1, 1}, 50 dimensions (at most
  *n* − 1), each gene the mean of its views' projections; Procrustes: every view rotated onto STRING with
  R = UVᵀ (orthogonal Procrustes on the training genes that have both), then averaged; kernel average of the
  views' cosine similarities; SNF (similarity network fusion, Wang et al. 2014: per view the scaled
  exponential affinity of the paper's equation 1, with 20 neighbours and μ = 0.5; then the steps of the
  SNFtool 2.3 reference code: each view's status matrix Pᵥ normalised to rows of ½ off the diagonal and ½
  on it, and symmetrised; Sᵥ = the 20 largest entries of each row of Pᵥ (the diagonal included),
  row-normalised and built once; 20 iterations of Pᵥ ← Sᵥ (mean of the other views' P) Sᵥᵀ, renormalised
  and symmetrised after every iteration; then averaged, normalised once more and symmetrised with the
  identity, F ← (F + Fᵀ + I)/2;
  the kNN head uses this similarity, kernel ridge the same with its diagonal replaced by the smallest
  constant that makes it positive semi-definite, then divided by that constant (constant shift embedding,
  Roth et al. 2003) - corrected and rerun on 9 Dec 2026, the first runs skipped the per-iteration
  renormalisation and had collapsed); MKL: a kernel average weighted by each view's centred kernel-target
  alignment with the training knockdowns' mean residuals in the fold's PCA-50 cell space (the ridge head's
  targets; alignment, squared alignment or uniform weights, chosen by the inner cross-validation).
- *Late* - average of the single-view predictions (with the kNN head a mixture of their cells; see Heads),
  or stacking with non-negative weights fitted by non-negative least squares on out-of-fold predictions of
  the training genes.
- *Learned* - attention pooling, transformer, gated fusion, DeepSets, and concatenation + linear head (a
  control without a fusion network); the identity-loss test (section 10).

**Heads.** kNN (Euclidean on a fused table, or by similarity for the similarity fusions; for late fusions
each predicted cell picks a view by its weight, then one of that view's *k* nearest), ridge (ridge on a
fused table; for the similarity fusions kernel ridge on a positive semi-definite kernel that differs from
the kNN head's similarity: the sum of the nine cosine kernels divided by 9, missing views as zero rows, for
the kernel average; the weighted mean of the kernels for MKL; the shifted similarity for SNF; or per view
and combined by weight for late fusions), and the learned fusions' linear head. Attention pooling also has
a kNN version: its fused vector (the input of the linear head) replaces the embedding in the kNN head. The
network is trained with its linear head as usual (epochs by early stopping on the inner-validation loss);
*k* is chosen together with the grid by inner energy. Mean-trained versions (concatenation with the kNN or
ridge head; attention pooling and concatenation + linear head, each trained as a whole) are fitted on each
knockdown's log-ratio of means over the panel, log((m + 0.1)/(m_control + 0.1)), with m the mean CP10k
over all the knockdown's cells and m_control the same over all control cells (not only the evaluation
cells); mean-kNN averages its neighbours' log-ratios. They choose settings, and stop training early, by the
inner-CV squared error of that log-ratio, and emit control cells scaled gene by gene by m̂/m_control (0
where m_control = 0), with m̂ = max((m_control + 0.1)·exp(ŷ) − 0.1, 0).

**Training of the learned fusions.** The loss is the ridge head's cell-level squared error (each training
cell's PCA-50 state minus a same-gem-group control cell's, weighted 1/*n* per knockdown), computed as the
squared error on each training knockdown's mean residual (one row per training knockdown), which equals it
up to an additive constant (the spread of the cells around their knockdown's mean) and a constant factor,
so both have the same minimiser. Full batch, AdamW, learning rate 0.001, hidden size 128, view dropout 0.2
(each present view of a gene hidden with probability 0.2 per step, never all), at most 400 epochs, early
stopping with patience 30 on the inner-validation loss. Grids (four candidates each): attention, gated
fusion and DeepSets - dropout {0.1, 0.3} × weight decay {10⁻⁴, 10⁻²}; transformer - layers {1, 2} × dropout
{0.1, 0.3}; concatenation + linear head - weight decay {10⁻⁴, 10⁻³, 10⁻², 10⁻¹}. The candidate with the
lowest inner energy distance of its emitted cells wins; the outer model is trained for the rounded mean of
its best epochs in the three inner folds. The linear head's bias starts at the training knockdowns' mean
residual.

**Attention pooling** (about 82,000 parameters). One encoder per view, Linear(50 → 128) + ReLU, giving
*e*ᵥ. Gated attention score per gene and view, sᵥ = w · [tanh(A *e*ᵥ) ⊙ sigmoid(B *e*ᵥ)] + bᵥ, with A, B:
128 → 64, w: 64 → 1 and one learned global logit bᵥ per view; α = masked softmax of s over the views the
gene has; fused vector z = Σᵥ αᵥ *e*ᵥ (128-d); dropout; linear head 128 → 50. Attention pooling, not
self-attention: the views are weighted and summed but never attend to each other.

**Transformer** (about 332,000 parameters with two layers). Each view → Linear(50 → 128) plus a learned
view-type vector = one token; a learned CLS token in front (10 tokens); a pre-norm transformer encoder
(4 heads, feed-forward 256, dropout 0.1 or 0.3, 1 or 2 layers - 2 chosen in 34 of 36 folds) with a
key-padding mask for missing views; the CLS output → LayerNorm → linear head 128 → 50. About 75 epochs.
Self-attention among the views of one gene; no cross-attention anywhere.

**Gated fusion**: per-view encoders and one learned weight per view (softmax over the views present), the
same for every gene. **DeepSets**: per-view two-layer encoders, the mean over the views present, then a
128 → 128 layer with ReLU and dropout. **Concatenation + linear head**: the concatenated views and missing
flags straight into a zero-initialised linear head.

**Seeds.** The fusion runs use all 3 split seeds, with the DE metrics on seed 0 only (section 6), except
the leave-one-view-out control runs (seed 0 only) and the identity-loss runs (K562 only). The control runs
have no DE metrics; the attention-pooling kNN run and the identity-loss runs also have pds L1, pds L2 and
the normalised error on seed 0 only.

## 9. Control runs

For concatenation + kNN and attention pooling + linear head: leave one view out (each of the nine; seed 0
only); without HyenaDNA and gene2vec; DepMap without the screened line's own columns (for K562 also a
K562-derived line; for RPE1, which has no plain entry, its five derived clones in the table); plus MiniLM as
a tenth view; plus a random view; plus STRING with its genes shuffled. For concatenation + ridge and
concatenation + linear head: without HyenaDNA and gene2vec, plus MiniLM, plus a random view and plus
shuffled STRING. All control runs use the fast metric set (no DE metrics).

## 10. Identity-loss test (K562, 8 Dec 2026)

Attention pooling trained with loss = MSE + λ · InfoNCE: each prediction and each target are centred on the
training mean, and each prediction must be closer by cosine similarity to its own target than to the other
training knockdowns' targets (temperature 0.1). λ ∈ {0.5, 2} and dropout {0.1, 0.3} chosen by the inner
cross-validation, weight decay fixed at 10⁻⁴; early stopping on the combined loss. Linear and kNN heads.
[[line:k562]] only, 3 seeds. Result: the identity term did not help. With the linear head, pds cosine fell
from {{v:fusion_attention_linear:pds_cosine:k562}} to {{v:fusion_attention_rank_linear:pds_cosine:k562}},
delta Pearson from {{v:fusion_attention_linear:delta_pearson:k562:mean}} to
{{v:fusion_attention_rank_linear:delta_pearson:k562:mean}}, pooled R² from
{{v:fusion_attention_linear:pooled_r2:k562:mean}} to {{v:fusion_attention_rank_linear:pooled_r2:k562:mean}}
and DE overlap (seed 0) from {{v:fusion_attention_linear:de_wilcoxon_overlap:k562}} to
{{v:fusion_attention_rank_linear:de_wilcoxon_overlap:k562}}. With the kNN head the changes were within or
close to seed noise (pds cosine {{v:fusion_attention_knn:pds_cosine:k562}} →
{{v:fusion_attention_rank_knn:pds_cosine:k562}}; delta Pearson
{{v:fusion_attention_knn:delta_pearson:k562:mean}} → {{v:fusion_attention_rank_knn:delta_pearson:k562:mean}};
pooled R² {{v:fusion_attention_knn:pooled_r2:k562:mean}} → {{v:fusion_attention_rank_knn:pooled_r2:k562:mean}}).

## 11. Alignment

Per line, on the knockdowns whose gene has all nine fusion views (K562 1,156, RPE1 1,239, HepG2 1,093,
Jurkat 1,290): the real response = the delta the scanpy way: each cell scaled to 10,000 counts (its total count
over all 6,642 genes) and log1p-transformed, then the mean over all the knockdown's cells minus the
mean over all control cells (not Cell Eval 2's pseudobulks of the evaluation cells), over the gene panel with the knocked-down genes' columns removed, centred over the
knockdowns and reduced to 50 dimensions by PCA; the nine views as the fusions see them (z-score, PCA 50,
same scale) and three fused spaces (concatenation + PCA 50; GCCA with the ridge most often chosen in the
line's CCA runs; Procrustes onto STRING), all fitted on these knockdowns. Measures, with cosine distance
where a distance is needed: shared neighbours (`embpy.tl.mutual_knn`, *k* = 10, chance 10/(*n* − 1)); TSI
(`embpy.tl.tsi`, exact, every gene as anchor); QSI (`embpy.tl.qsi`, 20,000 sampled pairs of gene pairs,
seed 0); linear CKA
(`embpy.tl.linear_cka`) - all through `embpy_repro.analysis.unsupervised.compare_embeddings`; Procrustes
similarity (embpy's `procrustes_similarity`: sum of the singular values of X̃ᵀỸ for centred,
unit-Frobenius-norm tables); held-out CCA (embpy's `cca_sharing`: mean of the top 10 canonical correlations
on one random half of the genes, fitted on the other, both ways, covariance ridge 0.1 × the mean
eigenvalue). These two come from embpy's branch `feat/alignment-sharing`. Embedding versus embedding: the
same measures on the 1,674 genes with all nine views (the four screens together), each with a shuffled-gene
null. Real data only.

**UMAP and neighbours.** `embpy.tl.compute_umap` on the L2-normalised rows of each space (15 neighbours);
`embpy.tl.nearest_neighbors_table` with cosine distance and 10 neighbours; response groups by k-means
(20 groups) on the L2-normalised real responses. Each group is named after its most enriched GO Biological
Process (2025) term: one-sided hypergeometric test with the genes on the map as background, terms with 5
to 300 of them; a group whose best term has p ≥ 10⁻⁴ or fewer than 3 of its genes in the term is labelled
"no clear GO theme". The p-values are not corrected for the number of terms tested, and some names rest on
4 or 5 genes of a group of 30 to 65, some with a negative silhouette (for example RPE1: 5 of 63 genes,
silhouette −0.07).

## 12. DepMap response-strength analysis

Same genes and preprocessing as the alignment. Response strength = the L2 norm of the uncentred delta
(target columns removed). (1) Spearman correlation between the gene's mean over the 1,178 columns of the
DepMap embedding (gene effects z-scored per cell line, so not the raw gene effect) and the response
strength: −0.483 (K562), −0.595 (RPE1), −0.518 (HepG2), −0.454 (Jurkat).
(2) For each view, ridge regression (penalty 10 × the number of training knockdowns) to log response
strength, 5-fold cross-validation with the same folds for every view; Spearman correlation of the
out-of-fold predictions: DepMap about 0.47, STRING 0.12, GenePT and omics 0.09, the others lower (means over the
lines). (3) QSI, TSI and shared neighbours of STRING and DepMap with the response on all knockdowns, the
stronger half (strength at or above the median) and the weaker half: DepMap still leads STRING on both QSI and
TSI in 5 of the 8 line × half cells, including the weaker half of all four lines; it loses the lead in the
stronger half of K562 and Jurkat, and on TSI in the stronger half of HepG2. Response strength explains part of DepMap's global alignment, not
all of it.

## 13. Software

Cell Eval 2 0.22.0 (evaluation, data ceiling, composite scores); embpy (alignment measures, UMAP,
neighbour tables); the lab's benchmark code for splits, heads, fusions and training (PyTorch for the learned
fusions, scikit-learn for K-fold splits and PCA, NumPy and SciPy). The site's data files are built from the
benchmark outputs by the scripts in `build/` ([[page:reference/sources|Data sources & build]]).
