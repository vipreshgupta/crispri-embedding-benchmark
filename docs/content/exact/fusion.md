<details>
<summary>Exact details - how every fusion is computed</summary>

**Preparing the nine embeddings (every fit).** A fit is the training part of an outer fold, or of one inner
fold. For each embedding, on the fit's training knockdowns that have it: z-score every dimension, keep the
first 50 principal components, then divide by the root mean squared row norm of those training knockdowns,
so that each embedding weighs the same (a 4,096-dimensional table would otherwise dominate). The same
transformation is applied to every other knockdown. A knockdown without an embedding gets zeros there and
is marked missing; an embedding that fewer than 3 training knockdowns have is left out of that fit.
Knockdowns with no embedding at all are predicted by Train Mean. No response of a validation or test
knockdown is used anywhere.

**Early fusion.**

- *Concatenation*: the nine 50-dimensional blocks side by side plus one missing flag per embedding
  (459 columns), centred and reduced to 50 principal components on the training knockdowns.

**Middle fusion** (a fused table, or a gene-by-gene similarity for the kNN head and a kernel for ridge).

- *Kernel average*: per embedding the cosine similarity between knockdowns. The kNN head uses the mean
  over the embeddings two knockdowns share; kernel ridge uses the plain mean of the nine kernels (missing
  rows are zero vectors), which is positive semi-definite.
- *MKL*: the same with one weight $w_v$ per embedding: the centred kernel-target alignment (Cortes et al.
  2012) $\langle H K_v H, H Y Y^\top H\rangle_F / (\lVert H K_v H\rVert_F \lVert H Y Y^\top H\rVert_F)$ on the
  training knockdowns, with $K_v$ the embedding's cosine kernel, $Y$ their mean residuals in the fold's
  50-dimensional cell PCA space (form R3 of the observed response) and
  $H = I - \tfrac{1}{n}\mathbf{1}\mathbf{1}^\top$; negative values set to 0. The inner cross-validation chooses
  between these weights, their squares and equal weights.
- *Procrustes*: every embedding is rotated onto STRING with $R_v = U V^\top$ from the SVD
  $X_v^\top X_{\mathrm{STRING}} = U \Sigma V^\top$ on the training knockdowns that have both (no centring); a knockdown is the
  mean of its rotated embeddings. Without STRING (leave-one-embedding-out) the best-covered embedding
  is the anchor.
- *Generalised CCA (MAXVAR)*: on the training knockdowns that have all nine embeddings, with centred $X_v$,
  $H = \sum_v X_v (X_v^\top X_v + \lambda_v I)^{-1} X_v^\top$ and
  $\lambda_v = \mathrm{reg}\cdot \operatorname{tr}(X_v^\top X_v)/d$, reg $\in \{0.1, 1\}$. The 50 leading
  eigenvectors $G$ of $H$ are the shared directions; embedding $v$ is projected with the loadings
  $(X_v^\top X_v + \lambda_v I)^{-1} X_v^\top G$, and a knockdown is the mean of its embeddings' projections.
- *SNF* (Wang et al. 2014). Per embedding the paper's affinity
  $W(i,j) = \exp\!\big(-\rho_{ij}^2 / (\mu\, \varepsilon_{ij})\big)$, $\varepsilon_{ij} = (\bar\rho_i + \bar\rho_j + \rho_{ij})/3$,
  with $\rho$ the Euclidean distance, $\bar\rho_i$ the mean distance to the 20 nearest neighbours and
  $\mu = 0.5$, computed on every knockdown that has the embedding (vectors only, no responses). Then the
  steps of the authors' SNFtool 2.3: each matrix is normalised (off-diagonal row sums ½, diagonal ½) and
  symmetrised, giving $P_v$; $S_v$ keeps the 20 largest entries of each row of $P_v$ (the diagonal
  included), row-normalised, built once. Then 20 times:
  $P_v \leftarrow S_v \big(\tfrac{1}{V-1}\sum_{u\ne v} P_u\big) S_v^\top$, normalised and symmetrised - each
  embedding passes the average of the other embeddings' matrices through its own strongest neighbours.
  The fused similarity $F$ is the normalised mean of the $P_v$, then $(F + F^\top + I)/2$. A pair of
  knockdowns that lacks an embedding takes the mean affinity of the embeddings both have (0 if none).
  Kernel ridge uses this similarity with its diagonal replaced by the smallest constant that makes it
  positive semi-definite (constant shift embedding, Roth et al. 2003), divided by that constant.

**Late fusion** (each embedding predicts on its own; the predictions are combined).

- *Average*: equal weights, renormalised over the embeddings a knockdown has. With the kNN head each
  predicted cell is drawn from a mixture: first an embedding by its weight, then one of that embedding's
  k nearest training knockdowns. With the ridge head the embeddings' predicted shifts are averaged.
- *Stacking*: weights from non-negative least squares of the training knockdowns' out-of-fold predictions
  against their responses (knockdowns with every embedding), scaled to sum to 1.

**Learned fusion** (trained end to end with the benchmark's cell-level loss: the squared error of each
training knockdown's mean shift in the fold's 50-dimensional cell PCA space, one row per knockdown).
Missing embeddings are masked or flagged: softmax over the embeddings present (gated, attention), mean
over those present (DeepSets), a padding mask (transformer), zeros plus a missing flag (concatenation +
linear head). Each training step hides each present embedding of a knockdown with probability 0.2 (never
all of them). Hidden size 128 (the transformer has 4 attention heads), AdamW with learning rate 10⁻³, full
batch, up to 400 epochs, early stopping after 30 epochs without improvement of the MSE on the inner
validation knockdowns (the best state is kept); the grid setting (and k for the kNN head) is chosen by the
inner energy distance, and the outer fit trains for the rounded mean of the three inner best epochs.
Grids: dropout {0.1, 0.3} × weight decay {10⁻⁴, 10⁻²} (gated, DeepSets, attention), layers {1, 2} ×
dropout {0.1, 0.3} (transformer), weight decay {10⁻⁴, 10⁻³, 10⁻², 10⁻¹} (concatenation + linear head).
The identity-loss test (K562 only) adds $\lambda \times$ InfoNCE with $\lambda \in \{0.5, 2\}$ chosen in the
inner cross-validation and temperature 0.1, on predictions and targets centred on the training mean and
L2-normalised; its early stopping uses the combined loss, and its weight decay is fixed at 10⁻⁴.

**Heads.** kNN: k $\in \{1, 2, 3, 5, 10, 20, 50\}$ nearest covered training knockdowns (Euclidean on a fused
table, most similar on a fused similarity); every predicted cell is a real cell of one of them, drawn with
the benchmark's shared random numbers. Ridge: $\alpha \in \{0.1, 1, 10, 100, 1000, 10000\}$, ridge with an
intercept on a fused table, or kernel ridge with an intercept on a fused kernel (centred on the training
knockdowns; with a linear kernel it equals ridge); the predicted shift $\hat s$ (in the fold's
50-dimensional cell PCA space, loadings $P$) multiplies each drawn control cell's counts gene by gene by
$\exp(\hat s \cdot P^\top)$. Every
combination of a fusion setting and a head setting is scored in the inner cross-validation, and the outer
prediction uses the one with the lowest energy distance (as for the single embeddings).

**Health check.** Before a simple fusion is used it is checked on the knockdowns it covers: the
off-diagonal entries of a fused similarity or kernel must vary (standard deviation at least 10⁻³ of their
mean), a fused table must not collapse to one direction (second singular value at least 10⁻³ of the
first), and with 100 or more knockdowns no knockdown may be the nearest neighbour of more than 20% of
them. A fusion that fails stops its run with an error instead of producing scores. The check covers the
early and middle fusions (concatenation, kernel average, MKL, Procrustes, generalised CCA, SNF) and is part
of the current code, so it ran for the corrected SNF runs; the other fusion runs predate it, and their
scores show no sign of a collapse.

</details>
