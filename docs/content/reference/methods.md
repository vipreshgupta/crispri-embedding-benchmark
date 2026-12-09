The complete methods behind every number on this site, in the order of the pipeline. Plain-language
versions are on the [[page:setup/task|Setup]] pages; terms are in the [[page:reference/glossary|Glossary]].

## 1. Data

**Screens.** The Replogle–Nadig genome-scale CRISPRi Perturb-seq screens of essential genes in four human
cell lines: [[line:k562]], [[line:rpe1]], [[line:hepg2]] and [[line:jurkat]]. Each cell carries one guide
RNA; cells with non-targeting guides are the control cells.

**Cells.** Per line, up to 50 cells per knockdown and 4,000 control cells are kept as evaluation cells (a
seeded random subsample). A knockdown needs at least 20 cells; every benchmarked knockdown has at least 30.
K562 has 1,383 benchmarked knockdowns; the other lines are on the [[page:setup/data|Data]] page.

**Genes.** The gene panel of a line is its 2,000 most highly variable genes (Seurat method) plus every
knocked-down gene measured in the screen, about 3,000 genes per line (union of the four panels: 4,579
genes; measured in all four: 1,537). Knockdowns by number of lines they appear in: 638 in four, 710 in
three, 402 in two, 273 in one.

**Expression.** The models work on log1p(CP10k): each cell's counts scaled to 10,000 in total, then
log(1 + x). Cell Eval 2 receives counts (the real cells' counts; for the shift heads, the emitted counts).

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
- **Common random numbers.** Every random draw (which training knockdown, neighbour, cell or control cell)
  comes from one generator per knockdown and seed, shared by all models and embeddings.

## 4. Single-embedding prediction

**Embeddings.** Twenty embeddings in five groups (network, text, fitness, other gene priors, sequence; see
[[page:setup/embeddings|The 20 embeddings]]). Variants - the pooling of language models (CLS, mean, max,
min, last), the protein isoform (canonical or the mean of all isoforms) and the DNA region (full locus,
exons, introns) - are chosen per outer fold by the inner cross-validation, together with the
post-processing: all eight combinations of L2 normalisation (or not), z-scoring (or not) and PCA to 50
dimensions (or not), fitted on the outer training knockdowns.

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

$$E(X, Y) = 2\,\mathbb{E}\lVert X - Y \rVert - \mathbb{E}\lVert X - X' \rVert - \mathbb{E}\lVert Y - Y' \rVert,$$

averaged over the inner-validation knockdowns; the lowest wins. The ridge candidates are scored on the
cells they emit. kNN was chosen in 841 of the 864 fold choices of the single embeddings (97%); the
exception is DepMap, which mostly picks ridge in K562 and Jurkat.

**Best single.** In each outer fold, among all single embedding sets (every model and variant; the random
embeddings and control-cell PCA excluded), the one with the lowest coverage-adjusted inner energy - the
mean over all inner-validation knockdowns, counting Train Mean's energy for those the embedding does not
cover. Because the choice is made on energy distance and the results are scored on pds and the other
metrics, Best single is not always the best embedding on them: it picks DepMap (mostly the 205-line
version) in most RPE1 folds, where STRING functional alone scores higher.

## 5. Baselines

- **Train Mean**: for a test knockdown with *n* real cells, each predicted cell is a real cell of a
  training knockdown chosen uniformly at random.
- **Perturb Mean**: real cells drawn uniformly from all training knockdowns' cells pooled.
- **Control cells**: real control cells (a prediction of no change).
- **Random embedding**: a Gaussian random 128-dimensional embedding with the same heads and selection; three
  independent draws, averaged per split seed.

## 6. Evaluation

**Cell Eval 2** version 0.22.0 with its default (v2) configuration: count input (fractional counts allowed
for the emitted cells), the real control cells as the reference for both the real and the predicted change,
and pseudobulks built from the summed counts of each group, scaled to 50,000 and log-transformed. Per split
seed, the predictions of the three test folds are assembled - every knockdown of the line once - and scored
in one run against all real cells of the line.

**Metrics** (definitions on [[page:setup/metrics|Metrics]] and in each metric's details):

- pds cosine, L1 and L2: rank of the knockdown's own real change among the real changes of all *N*
  knockdowns of the line by distance to the predicted change, with every knocked-down target gene removed
  from the gene space, ties at the average rank:

$$\mathrm{pds}_p = 1 - \frac{r_p}{N - 1};$$

- delta Pearson, delta MSE, delta MAE over the gene panel;
- DE metrics: Wilcoxon rank-sum test of each gene between the group's cells and the control cells,
  Benjamini–Hochberg within each knockdown, significant at adjusted p < 0.05, genes ranked by absolute log2
  fold change: DE overlap, DE direction, LFC nMAE, direction fidelity yield, direction reach, DE Jaccard;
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
half against its own half of the control cells; each metric's mean *r* is corrected from half to full depth
by Spearman-Brown,

$$r' = \frac{2r}{1 + r}\quad (r > 0).$$

Three random half-splits (seeds 0, 1, 2) give the "seeds" of the Upper Bound. The correction is defined only
for the metrics Cell Eval 2 verified it for; of the metrics here: pds cosine, L1 and L2, delta Pearson, DE
overlap and DE direction. It is an empirical estimate, not a proven bound: a model that removes noise better
than half of the real data could score above it.

## 8. Fusion

**Views.** Nine embeddings with one fixed variant each: STRING functional, DepMap (1,178 lines), GenePT
scaled, PoPS, WikiCrow, Omics, ESM2 650M (canonical isoform, mean pooling), gene2vec and HyenaDNA (full
locus, mean pooling). Each is z-scored and reduced to 50 dimensions by PCA fitted on the training genes of
each fit (inner or outer), then scaled to the same mean squared norm. Missing views are masked: never
filled in, excluded from softmaxes and means.

**Techniques.**

- *Early* - concatenation: the nine views side by side with a missing flag per view, PCA to 50 on the
  training genes.
- *Middle* - generalised CCA (MAXVAR): shared directions *G* maximising Σᵥ ‖Pᵥ G‖², with the ridge hat
  matrix Pᵥ = Xᵥ(XᵥᵀXᵥ + λI)⁻¹Xᵥᵀ, λ = reg × trace / dimension, reg ∈ {0.1, 1}, 50 dimensions, each gene the
  mean of its views' projections; Procrustes: every view rotated onto STRING with R = UVᵀ (orthogonal
  Procrustes on the training genes that have both), then averaged; kernel average of the views' cosine
  similarities; SNF (similarity network fusion, Wang et al. 2014, following the SNFtool 2.3 reference
  code: per view the scaled exponential affinity with 20 neighbours and μ = 0.5, each status matrix
  normalised to rows of ½ off the diagonal and ½ on it, 20 iterations of
  Pᵥ ← Sᵥ (mean of the other views' P) Sᵥᵀ with Sᵥ the row-normalised 20-nearest-neighbour graph,
  renormalised and symmetrised after every iteration, then averaged and normalised once more; the kNN head
  uses this similarity, kernel ridge a positive semi-definite version of it, made by a constant shift of
  the diagonal (Roth et al. 2003) - corrected and rerun on 9 Dec 2026, the first runs skipped the
  per-iteration renormalisation and had collapsed); MKL: a kernel average weighted
  by each view's centred kernel-target alignment with the training responses (alignment, squared alignment
  or uniform weights, chosen by the inner cross-validation).
- *Late* - average of the single-view predictions, or stacking with non-negative weights fitted by
  non-negative least squares on out-of-fold predictions of the training genes.
- *Learned* - attention pooling, transformer, gated fusion, DeepSets, and concatenation + linear head (a
  control without a fusion network); the identity-loss test (section 10).

**Heads.** kNN (Euclidean on a fused table, or by similarity for the similarity fusions; for late fusions
each predicted cell picks a view by its weight, then one of that view's *k* nearest), ridge (ridge on a
fused table, kernel ridge on a fused similarity, or per view and combined by weight for late fusions), and
the learned fusions' linear head. Attention pooling also has a kNN version: its fused vector (the input of
the linear head) replaces the embedding in the kNN head, with *k* chosen together with the epoch and the
grid. Mean-trained versions fit kNN, ridge or linear heads on each knockdown's pseudobulk log-ratio over the
panel, log((m + 0.1)/(m_control + 0.1)), choose settings by the inner-CV squared error of that log-ratio,
and emit control cells scaled gene by gene by the predicted ratio.

**Training of the learned fusions.** The loss is the ridge head's cell-level squared error (each training
cell's PCA-50 state minus a same-gem-group control cell's, weighted 1/*n* per knockdown), computed exactly
as the squared error on each training knockdown's mean residual: one row per training knockdown. Full
batch, AdamW, learning rate 0.001, hidden size 128, view dropout 0.2 (each present view of a gene hidden
with probability 0.2 per step, never all), at most 400 epochs, early stopping with patience 30 on the
inner-validation loss. Grids (four candidates each): attention, gated fusion and DeepSets - dropout
{0.1, 0.3} × weight decay {10⁻⁴, 10⁻²}; transformer - layers {1, 2} × dropout {0.1, 0.3}; concatenation +
linear head - weight decay {10⁻⁴, 10⁻³, 10⁻², 10⁻¹}. The candidate with the lowest inner energy distance of
its emitted cells wins; the outer model is trained for the mean of its best inner epochs. The linear head's
bias starts at the training knockdowns' mean residual.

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

**Seeds.** Every fusion run on all 3 split seeds (DE metrics on seed 0).

## 9. Control runs

For concatenation + kNN and attention pooling + linear head: leave one view out (each of the nine; seed 0
only); without HyenaDNA and gene2vec; DepMap without the screened line's own columns (for RPE1, the
RPE1-derived lines in the table); plus MiniLM as a tenth view; plus a random view; plus STRING with its genes
shuffled. For concatenation + ridge and concatenation + linear head: without HyenaDNA and gene2vec, plus
MiniLM, plus a random view and plus shuffled STRING. All control runs use the fast metric set (no DE
metrics).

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
Jurkat 1,290): the real response = log((pseudobulk + 0.1) / (control pseudobulk + 0.1)) over the gene
panel with the knocked-down genes' columns removed, centred over the knockdowns and reduced to 50 dimensions
by PCA; the nine views as the fusions see them (z-score, PCA 50, same scale) and three fused spaces
(concatenation + PCA 50; GCCA with the ridge most often chosen in the line's CCA runs; Procrustes onto
STRING), all fitted on these knockdowns. Measures, with cosine distance where a distance is needed:
shared neighbours (`embpy.tl.mutual_knn`, *k* = 10, chance 10/(*n* − 1)); TSI (`embpy.tl.tsi`, exact,
every gene as anchor); QSI (`embpy.tl.qsi`, 20,000 sampled pairs of gene pairs, seed 0); linear CKA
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
4 or 5 genes of a group of 40 to 80 with a negative silhouette (for example K562: 4 of 58 genes,
silhouette −0.09).

## 12. DepMap response-strength analysis

Same genes and preprocessing as the alignment. Response strength = the L2 norm of the uncentred log-ratio
(target columns removed). (1) Spearman correlation between DepMap's mean gene effect over its 1,178 cell
lines and the response strength: −0.456 (K562), −0.591 (RPE1), −0.447 (HepG2), −0.407 (Jurkat).
(2) For each view, ridge regression (penalty 10 × the number of training knockdowns) to log response
strength, 5-fold cross-validation with the same folds for every view; Spearman correlation of the
out-of-fold predictions: DepMap about 0.43, STRING 0.10, GenePT 0.08, the others lower (means over the
lines). (3) QSI, TSI and shared neighbours of STRING and DepMap with the response on all knockdowns, the
stronger half (strength at or above the median) and the weaker half: DepMap still leads STRING on QSI and
TSI in 6 of the 8 line × half cells, including the weaker half of all four lines; its lead disappears only
in the stronger half of K562 and Jurkat. Response strength explains part of DepMap's global alignment, not
all of it.

## 13. Software

Cell Eval 2 0.22.0 (evaluation, data ceiling, composite scores); embpy (alignment measures, UMAP,
neighbour tables); the lab's benchmark code for splits, heads, fusions and training (PyTorch for the learned
fusions, scikit-learn for K-fold splits and PCA, NumPy and SciPy). The site's data files are built from the
benchmark outputs by the scripts in `build/` ([[page:reference/sources|Data sources & build]]).
