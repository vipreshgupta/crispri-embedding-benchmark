Fusion combines several gene embeddings into one prediction. All fusions here use the same **nine
embeddings**: [[model:string_functional]], [[model:depmap_1178]], [[model:genept_scaled]], [[model:pops]],
[[model:wikicrow]], [[model:omics]], [[model:esm2_650m]] (canonical isoform, mean pooling),
[[model:gene2vec]] and [[model:hyenadna]] (full locus, mean pooling). Each is z-scored, reduced to 50
dimensions by PCA and scaled to the same mean squared length, refitted for every training set (each inner
and outer fold) on its knockdowns that have the embedding. How a gene missing from an embedding is handled
depends on the method: concatenation sets it to zero with a missing flag; CCA, Procrustes, stacking and
attention pooling leave that embedding out of their means and weights.

The question is *where* the embeddings are combined. The diagram below shows the four places; hover a box
for details, and the cards at the bottom describe every run.

## Early fusion - merge the embeddings

**Concatenation**: the nine tables side by side (with a flag for each missing embedding), reduced to 50
dimensions by PCA. The result is used like a single embedding.

## Middle fusion - align, then merge

- **CCA (generalised CCA, MAXVAR)** finds directions that all nine embeddings share; each gene's fused
  vector is the mean of its embeddings' projections onto them.
- **Procrustes** rotates every embedding onto STRING (the best orthogonal rotation, fitted on the training
  genes) and averages the rotated vectors.

## Late fusion - combine predictions

Each embedding makes its own prediction with its own head; the predictions are combined by **stacking**
(non-negative weights fitted on out-of-fold predictions of the training knockdowns). With the kNN head the
combination is a mixture of cells: each predicted cell comes from the neighbours of one embedding, picked by
its weight.

## Learned fusion - a neural network decides

**Attention pooling**: a network with one small encoder per embedding is trained on the training knockdowns'
mean shifts in the fold's 50-dimensional PCA space of cells (each cell minus a control cell of the same batch,
averaged per knockdown) and combines the encoded embeddings by a weighted sum with weights that depend on the
gene ([[page:fusion/attention|details]]). Its control without a network is concatenation with the
mean-trained ridge head ([[model:fusion_concat_mean_ridge]]): the same embeddings and the same pseudobulk
targets as the mean-trained network, fitted exactly.

## Heads

The early, middle and late fusions use the benchmark's **kNN** and **ridge** heads: on a fused table as for
a single embedding, and in late fusion one head per embedding, combined. Attention pooling has a **linear**
head that predicts the shift of control cells, and a **kNN** version that uses the network's fused vector as
the embedding. **Mean-trained** versions are fitted on each knockdown's pseudobulk log-ratio (its mean
expression over its evaluation cells against the evaluation control cells', the same cells every head sees)
instead of on its mean shift in the cell PCA space; for attention pooling the whole network is trained this
way. Settings (grids and head parameters) are chosen by the same inner cross-validation as for single
embeddings - by energy distance, or for the mean-trained versions by the squared error of the predicted
log-ratio. The number of training epochs comes from early stopping on the inner-validation knockdowns, with
the loss the network is trained on; the outer fit trains for the rounded mean of these epochs.
