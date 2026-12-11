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

**Middle fusion** (a fused table).

- *Procrustes*: every embedding is rotated onto STRING with $R_v = U V^\top$ from the SVD
  $X_v^\top X_{\mathrm{STRING}} = U \Sigma V^\top$ on the training knockdowns that have both (no centring); a knockdown is the
  mean of its rotated embeddings. Without STRING (leave-one-embedding-out) the best-covered embedding
  is the anchor.
- *Generalised CCA (MAXVAR)*: on the training knockdowns that have all nine embeddings, with centred $X_v$,
  $H = \sum_v X_v (X_v^\top X_v + \lambda_v I)^{-1} X_v^\top$ and
  $\lambda_v = \mathrm{reg}\cdot \operatorname{tr}(X_v^\top X_v)/d$, reg $\in \{0.1, 1\}$. The 50 leading
  eigenvectors $G$ of $H$ are the shared directions; embedding $v$ is projected with the loadings
  $(X_v^\top X_v + \lambda_v I)^{-1} X_v^\top G$, and a knockdown is the mean of its embeddings' projections.

**Late fusion** (each embedding predicts on its own; the predictions are combined).

- *Stacking*: weights from non-negative least squares of the training knockdowns' out-of-fold predictions
  against their responses (knockdowns with every embedding), scaled to sum to 1 and renormalised over the
  embeddings a knockdown has. With the kNN head each predicted cell is drawn from a mixture: first an
  embedding by its weight, then one of that embedding's k nearest training knockdowns. With the ridge head
  the embeddings' predicted shifts are combined with the same weights.

**Learned fusion** (attention pooling, trained end to end with the benchmark's cell-level loss: the
squared error of each training knockdown's mean shift in the fold's 50-dimensional cell PCA space, one row
per knockdown). Missing embeddings are masked: the softmax runs over the embeddings present. Each training
step hides each present embedding of a knockdown with probability 0.2 (never all of them). Hidden size 128,
AdamW with learning rate 10⁻³, full batch, up to 400 epochs, early stopping after 30 epochs without
improvement of the MSE on the inner validation knockdowns (the best state is kept); the grid setting (and k
for the kNN head) is chosen by the inner energy distance, and the outer fit trains for the rounded mean of
the three inner best epochs. Grid: dropout {0.1, 0.3} × weight decay {10⁻⁴, 10⁻²}.

**Heads.** kNN: k $\in \{1, 2, 3, 5, 10, 20, 50\}$ nearest covered training knockdowns (Euclidean on the fused
table); every predicted cell is a real cell of one of them, drawn with the benchmark's shared random
numbers. Ridge: $\alpha \in \{10^{-4}, 10^{-3}, \dots, 10^{4}\}$ (nine values), the same grid for the
mean-trained ridge (which chooses 10 or 100). Until 11 Dec 2026 the grid was 0.1 to 10,000, and the four
ridge fusions chose 0.1, its edge, in all 36 folds. With the wider grid, concatenation, Procrustes and CCA
choose 10⁻⁴ in all 36 folds and stacking mostly 0.1; below 0.1 the inner energy changes by at most 0.2%,
except for CCA, whose energy is 2.5 to 3.7% lower at 10⁻⁴ (and flat below it), so only CCA's results
changed. Ridge has an intercept on the fused table; the predicted shift $\hat s$ (in the fold's
50-dimensional cell PCA space, loadings $P$) multiplies each drawn control cell's counts gene by gene by
$\exp(\hat s \cdot P^\top)$. Every combination of a fusion setting and a head setting is scored in the inner
cross-validation, and the outer prediction uses the one with the lowest energy distance (as for the single
embeddings).

**Health check.** Before an early or middle fusion (concatenation, Procrustes, generalised CCA) is used it
is checked on the knockdowns it covers: the fused table must not collapse to one direction (second singular
value at least 10⁻³ of the first), and with 100 or more knockdowns no knockdown may be the nearest
neighbour of more than 20% of them. A fusion that fails stops its run with an error instead of producing
scores. The check is part of the current code, so it ran for the runs redone on 11 Dec 2026 (the ridge and
mean-trained heads); the kNN runs predate it, and their scores show no sign of a collapse.

</details>
