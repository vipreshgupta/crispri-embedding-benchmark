Fusion combines several gene embeddings into one prediction. All fusions here use the same **nine
embeddings**: [[model:string_functional]], [[model:depmap_1178]], [[model:genept_scaled]], [[model:pops]],
[[model:wikicrow]], [[model:omics]], [[model:esm2_650m]] (canonical isoform, mean pooling),
[[model:gene2vec]] and [[model:hyenadna]] (full locus, mean pooling). Each is z-scored, reduced to 50
dimensions by PCA and scaled to the same mean squared length, refitted for every training set (each inner
and outer fold) on its knockdowns that have the embedding. How a gene missing from an embedding is handled
depends on the method: most leave that embedding out of their weights and means, concatenation sets it to
zero with a missing flag, the kernel average and MKL count it as zero in their kernel-ridge kernels, and
SNF gives the gene the mean similarity of the embeddings it shares with the other gene.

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
- **Kernel average** averages the embeddings' gene-gene cosine-similarity matrices.
- **SNF** (similarity network fusion) merges the embeddings' neighbour graphs step by step: in each of 20
  iterations, the average similarity of the other embeddings is passed through each embedding's own
  sparse graph (each gene's 20 strongest similarities) and renormalised, as in the reference SNFtool
  code. The first SNF runs skipped that renormalisation and collapsed to a single pattern; they were
  corrected and rerun on 9 Dec 2026. The fusion code now checks every early and middle fusion for a
  collapsed similarity or table before it is used; of the published runs, only the SNF reruns went
  through this check.
- **MKL** (multiple kernel learning) is a weighted kernel average; the weights can follow how well each
  embedding's similarities match the training knockdowns' responses. With the kNN head it is the best fusion on identity
  ([[model:fusion_mkl_knn]]).

## Late fusion - combine predictions

Each embedding makes its own prediction with its own head; the predictions are combined by an
**average** or by **stacking** (non-negative weights fitted on out-of-fold predictions of the training
knockdowns). With the kNN head the combination is a mixture of cells: each predicted cell comes from the
neighbours of one embedding, picked by its weight.

## Learned fusion - a neural network decides

A network with one small encoder per embedding is trained on the training knockdowns' mean shifts in the
fold's 50-dimensional PCA space of cells (each cell minus a control cell of the same batch, averaged per
knockdown) and learns how to combine them:

- **attention pooling** - a weighted sum with weights that depend on the gene
  ([[page:fusion/attention|details]]);
- **transformer** - the embeddings exchange information by self-attention
  ([[page:fusion/transformer|details]]);
- **gated fusion** - one learned weight per embedding, the same for every gene;
- **DeepSets** - the mean of the encoded embeddings, then a small network;
- **concatenation + linear head** - a control without any fusion network.

## Heads

The early, middle and late fusions use the benchmark's **kNN** and **ridge** heads: on a fused table as
for a single embedding, on a fused similarity as similarity-based kNN and kernel ridge, and in late fusion
one head per embedding, combined. The learned fusions have a **linear** head that predicts the shift of
control cells; attention pooling also has a **kNN** version that uses the network's fused vector as the
embedding. **Mean-trained** versions are fitted on each knockdown's pseudobulk log-ratio (its mean
expression over all its cells against the control cells') instead of on its mean shift in the cell PCA
space; for attention pooling the whole network is trained this way. Settings (grids and head parameters)
are chosen by the same inner cross-validation as for single embeddings - by energy distance, or for the
mean-trained versions by the squared error of the predicted log-ratio. The number of training epochs comes
from early stopping on the inner-validation knockdowns, with the loss the network is trained on; the
outer fit trains for the rounded mean of these epochs.
