Terms used on this site, grouped by topic and alphabetical within each group. Metric and model names are
clickable for their full definitions.

## Data

- **Cell line** - a population of cultured human cells. Here: [[line:k562]] (leukaemia), [[line:rpe1]]
  (retinal pigment epithelium), [[line:hepg2]] (liver) and [[line:jurkat]] (T cell).
- **Change (response)** - a knockdown's pseudobulk minus the control pseudobulk, gene by gene. Most metrics
  compare the predicted change with the real one.
- **Control cells** - cells that received a non-targeting guide construct: the unperturbed reference.
- **CP10k, log1p** - counts per 10,000: each cell's counts scaled to a total of 10,000 over the 6,642
  measured genes; log1p is log(1 + x). The models work on log1p(CP10k) expression.
- **CRISPRi** - CRISPR interference: a catalytically dead Cas9 fused to a repressor is guided to a gene's
  promoter and switches the gene down without cutting the DNA.
- **Essential gene** - a gene that cells need to grow or survive; the screens here target such genes.
- **Gem group (batch)** - a sequencing batch of the screen. The ridge and linear heads pair each training
  cell with a control cell of the same gem group.
- **Gene panel** - the genes scored for a line: its 2,000 most variable genes plus the knocked-down genes
  that the screen measures (about 3,000 genes). All four screens measure the same 6,642 genes.
- **Knockdown** - one perturbed gene in one cell line, with all the cells that carry a guide against it.
  Also called a perturbation.
- **Log fold change (LFC)** - the log2 ratio of a gene's expression in a knockdown's cells to that in the
  control cells.
- **Perturb-seq** - a screen that combines CRISPR perturbations with single-cell RNA sequencing, so each
  cell's perturbation and its whole transcriptome are read out together.
- **Pseudobulk** - the cells of one knockdown (or the control cells) pooled into a single expression
  profile; in effect their mean expression. Cell Eval 2 builds it from the summed counts, scaled to a fixed
  total and log-transformed.
- **Replogle–Nadig screens** - the genome-scale CRISPRi Perturb-seq screens of essential genes in the four
  cell lines used here.
- **Response strength** - how far a knockdown's response is from the control: the length of its delta vector
  (mean log-normalised expression of all its cells minus that of all control cells) over the gene panel.

## Splits and training

- **Best single (chosen per fold)** - [[model:best_single]]: in each outer fold, the single embedding the
  training knockdowns prefer (lowest coverage-adjusted inner energy distance). Not always the best embedding
  on pds: it picks DepMap in most RPE1 folds, where STRING alone scores higher.
- **Common random numbers** - every random draw for a predicted cell (which training knockdown, neighbour,
  cell or control cell) comes from one generator per knockdown and seed, shared by all models, so
  differences between models are not due to luck of the draw.
- **Energy distance** - a distance between two sets of cells that is 0 only when they have the same
  distribution: 2·E‖X − Y‖ − E‖X − X*‖ − E‖Y − Y*‖, with X, X* drawn from one set and Y, Y* from the
  other. Used to choose settings.
- **Fallback** - a knockdown whose gene has no vector in an embedding is predicted by Train Mean.
- **Fold** - one part of a split. With 3 outer folds, each knockdown is in the test fold once per seed.
- **Gap closed** - where a model sits between [[model:train_mean]] (0%) and the [[model:upper_bound]]
  (100%): (model − Train Mean) / (Upper Bound − Train Mean). Written "X% of the way from Train Mean to the
  Upper Bound"; negative = below Train Mean.
- **Head** - the part of a model that turns an embedding into predicted cells: kNN, ridge or linear.
- **Inner cross-validation** - a second split *inside* the training knockdowns, used to choose settings
  without touching the test knockdowns.
- **kNN head** - predicts a knockdown from the real cells of the *k* training knockdowns whose genes are
  nearest in the embedding.
- **L2 normalisation, z-score, PCA** - preprocessing of an embedding: scale each vector to length 1;
  centre and scale each dimension; keep the 50 main axes of variation.
- **Linear head** - the last layer of a learned fusion: it predicts the shift of expression, which is
  applied to real control cells.
- **Mean ± SD** - the mean and sample standard deviation over the split seeds (3 for most values; a value
  from one seed has no ±).
- **Mean-trained** - a head (for attention pooling, the whole network) fitted on each knockdown's
  pseudobulk log-ratio - its mean expression over all its cells against the control cells' - instead of on
  its mean shift in the cell PCA space; its prediction scales control cells gene by gene.
- **Nested cross-validation** - outer folds for testing, inner folds for choosing settings.
- **Ridge head** - a regularised linear regression from the embedding to the knockdown's shift in a
  PCA-50 expression space, applied to real control cells.
- **S1, S2, S3** - generalisation settings: S1 seen knockdown in an unseen cell line, S2 unseen knockdown in
  a seen cell line (this site), S3 both unseen.
- **Seed** - the random number that fixes one split of the knockdowns into folds; 3 seeds = 3 splits.
- **Train Mean** - [[model:train_mean]]: each predicted cell is a real cell of a randomly chosen training
  knockdown. The baseline that knows nothing about the gene.
- **Upper Bound** - [[model:upper_bound]]: Cell Eval 2's data ceiling, an estimate of the best score the
  noise in the data allows.
- **Variant** - a version of an embedding: pooling of a language model (CLS, mean, max, min or last
  token; HyenaDNA has no CLS), protein isoform (canonical or the mean of all isoforms), DNA region (full
  locus, exons or introns).

## Embeddings

- **Control-cell PCA** - [[model:control_pca]]: a gene's loadings on the main axes of variation of the
  line's control cells.
- **DepMap** - [[model:depmap_1178]]: how much knocking out a gene affects the growth of each of 1,178 cell
  lines in the DepMap CRISPR screens, relative to the other genes (gene effects z-scored within each line).
- **Embedding** - a fixed-length vector for each gene, built so that similar genes get similar vectors.
- **ESM2** - [[model:esm2_650m]] and smaller versions: protein language models of the gene's protein
  sequence.
- **GenePT** - [[model:genept]]: language-model embeddings of written gene descriptions.
- **gene2vec** - [[model:gene2vec]]: an embedding learned from gene co-expression across many studies.
- **HyenaDNA** - [[model:hyenadna]]: a DNA language model of the gene's genomic sequence.
- **Omics** - [[model:omics]]: a 256-dimensional gene embedding whose origin is not documented.
- **PoPS** - [[model:pops]]: 256 principal components of the gene features of the Polygenic Priority Score.
- **STRING** - [[model:string_functional]]: the STRING protein-association network; the embedding places
  each gene by its network neighbourhood.
- **WikiCrow** - [[model:wikicrow]]: embeddings of machine-written gene articles.

## Metrics

- **Cell Eval 2** - the evaluation library (version 0.22.0) that scores predicted against real cells.
- **Cell Eval 2 score** - [[metric:ce2_score]]: six metrics, each scaled between Train Mean (0) and perfect
  (1), averaged.
- **DE (differential expression)** - a gene is significantly changed (DE) in a knockdown when a Wilcoxon
  test of its cells against the control cells gives a Benjamini–Hochberg-adjusted p below 0.05.
- **DE direction, DE overlap, DE Jaccard** - [[metric:de_wilcoxon_direction_match]],
  [[metric:de_wilcoxon_overlap]], [[metric:de_wilcoxon_sig_jaccard]]: right direction on the significant
  genes; right significant genes; overlap of the two significant-gene lists.
- **Delta MSE, delta MAE** - [[metric:delta_mse]], [[metric:delta_mae]]: squared and absolute error of the
  change, averaged over genes.
- **Delta Pearson** - [[metric:delta_pearson]]: correlation between predicted and real change over genes.
- **Direction fidelity yield, direction reach** - [[metric:de_wilcoxon_direction_fidelity_yield_raw]],
  [[metric:de_wilcoxon_direction_reach_raw]]: right genes in the right direction and number; how deep the
  prediction stays right about direction.
- **LFC nMAE** - [[metric:de_wilcoxon_lfc_nmae]]: error of the predicted fold changes on the significant
  genes, relative to their real size.
- **Normalised error** - [[metric:normalised_error]]: noise-corrected error summed over the knockdowns,
  relative to their summed real distance from the control.
- **pds** - perturbation discrimination score ([[metric:pds_cosine]], [[metric:pds_l1]],
  [[metric:pds_l2]]): how close the prediction is to its own knockdown compared with all others; 1 =
  closest, 0.5 = guess. A knockdown's pds also depends on how distinct its response is: weak responses
  and large clusters of near-identical knockdowns cap it, even for a good model.
- **Pooled R²** - [[metric:pooled_r2]]: 1 − the model's summed squared error / Train Mean's, per fold.
- **Spearman-Brown** - the formula r* = 2r / (1 + r) that corrects a score measured on half the cells to
  the full number of cells; used for the Upper Bound.
- **VCC** - the Virtual Cell Challenge (2025), whose score combines DE overlap ("DES"), pds L1 ("PDS") and
  MAE.
- **VCC score** - [[metric:vcc_score]]: those three metrics scaled between Train Mean (0) and perfect (1),
  clipped at 0, averaged.
- **Wilcoxon test, Benjamini–Hochberg** - a rank test comparing two groups of cells; a correction of
  p-values for testing many genes at once (controls the false discovery rate).

## Fusion

- **Attention pooling** - a learned fusion that gives each embedding a weight per gene (a softmax over
  learned scores) and sums the weighted embeddings. Weighting only: the embeddings do not exchange
  information. See [[page:fusion/attention|Attention pooling]].
- **CCA, GCCA** - canonical correlation analysis finds directions in two spaces that are as correlated as
  possible; generalised CCA (MAXVAR) does this for many spaces at once.
- **CLS token** - an extra learned token in a transformer whose output summarises the sequence.
- **Concatenation** - placing the embeddings side by side into one long vector (early fusion).
- **Cross-attention** - attention from one input to a *different* input. Not used anywhere here.
- **DeepSets** - a fusion that averages the encoded embeddings and passes the mean through a small network.
- **Dropout, view dropout, weight decay** - regularisation: randomly zeroing units; randomly hiding whole
  embeddings of a gene during training; shrinking the weights.
- **Early, middle, late, learned fusion** - combining the embeddings before the head, after aligning them,
  after each has made a prediction, or inside a trained network.
- **Early stopping** - stopping training when the error on held-out (inner-fold) knockdowns stops falling.
- **Gated fusion** - one learned weight per embedding, the same for every gene.
- **InfoNCE** - a contrastive loss that rewards a prediction for being more similar to its own target
  than to the other targets; used in the identity-loss test.
- **Kernel average, MKL, SNF** - fusions of the embeddings' gene-gene similarity matrices: a plain
  average; a weighted average (multiple kernel learning; with the kNN head the best fusion on identity);
  similarity network fusion of neighbour graphs (corrected and rerun on 9 Dec 2026).
- **Procrustes** - the best rotation of one space onto another. The Procrustes fusion rotates every
  embedding onto STRING and averages them.
- **Self-attention** - every element of a sequence (here: each embedding of a gene, and the CLS token)
  attends to every other element of the same sequence. Used in the transformer fusion.
- **Stacking** - a late fusion that combines the per-embedding predictions with non-negative weights
  fitted on out-of-fold predictions (non-negative least squares, NNLS).
- **Transformer** - a network of self-attention and feed-forward layers; here 1-2 pre-norm encoder layers
  with 4 heads. See [[page:fusion/transformer|Transformer]].

## Alignment

- **Alignment** - how similar the geometry of two spaces is, for example an embedding and the real
  responses. See [[page:alignment/overview|What alignment shows]].
- **Chance level, null** - the value a measure takes for unrelated spaces: a closed form (0.5 for TSI and
  QSI, 10/(n − 1) for shared neighbours) or a shuffled-gene null.
- **CKA** - [[metric:linear_cka]]: linear centred kernel alignment, the similarity of two spaces' overall
  similarity structures.
- **Procrustes similarity** - [[metric:procrustes]]: how well two spaces match after the best rotation.
- **QSI** - [[metric:qsi]]: quadruplet similarity index; for two pairs of genes, do both spaces agree
  which pair is further apart? Global.
- **Response group** - a cluster of knockdowns with similar real responses (k-means, 20 groups), named
  automatically after its most enriched GO term, or "no clear GO theme".
- **Shared neighbours (mutual kNN)** - [[metric:mutual_knn]]: the share of a gene's 10 nearest genes that
  are the same in both spaces. Local.
- **Silhouette** - how well a group is separated from the others (−1 to 1).
- **TSI** - [[metric:tsi]]: triplet similarity index; seen from each gene, are two others in the same
  order of distance in both spaces?
- **Top-10 CCA** - [[metric:cca_top10]]: the mean of the top 10 canonical correlations on held-out genes.
- **UMAP** - a method that draws high-dimensional data as a 2-D map that keeps neighbourhoods roughly
  intact. See [[page:genes/umap|UMAP explorer]].
