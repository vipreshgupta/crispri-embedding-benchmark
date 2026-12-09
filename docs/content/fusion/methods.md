Fusion combines several gene embeddings into one prediction. All fusions here use the same **nine
embeddings**: [[model:string_functional]], [[model:depmap_1178]], [[model:genept_scaled]], [[model:pops]],
[[model:wikicrow]], [[model:omics]], [[model:esm2_650m]] (canonical isoform, mean pooling),
[[model:gene2vec]] and [[model:hyenadna]] (full locus, mean pooling). Each is z-scored and reduced to 50
dimensions by PCA on the training knockdowns of the fold. A gene missing from an embedding has that
embedding masked - never filled in with made-up values.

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
- **SNF** (similarity network fusion) merges the embeddings' neighbour graphs step by step: each
  embedding's similarities are repeatedly passed through the other embeddings' 20 nearest neighbours
  (20 iterations) and renormalised after every step, as in the reference SNFtool code. The first SNF
  runs skipped that renormalisation and collapsed to a single pattern; they were corrected and rerun on
  9 Dec 2026, and every fusion is now checked for a collapsed similarity before it is used.
- **MKL** (multiple kernel learning) is a weighted kernel average; the weights can follow how well each
  embedding's similarities match the training knockdowns' responses. With the kNN head it is the best fusion on identity
  ([[model:fusion_mkl_knn]]).

## Late fusion - combine predictions

Each embedding makes its own prediction with its own head; the predictions are combined by an
**average** or by **stacking** (non-negative weights fitted on out-of-fold predictions of the training
knockdowns).

## Learned fusion - a neural network decides

A network with one small encoder per embedding is trained on the training knockdowns' pseudobulk shifts
and learns how to combine them:

- **attention pooling** - a weighted sum with weights that depend on the gene
  ([[page:fusion/attention|details]]);
- **transformer** - the embeddings exchange information by self-attention
  ([[page:fusion/transformer|details]]);
- **gated fusion** - one learned weight per embedding, the same for every gene;
- **DeepSets** - the mean of the encoded embeddings, then a small network;
- **concatenation + linear head** - a control without any fusion network.

## Heads

The early, middle and late fusions use the benchmark's **kNN** and **ridge** heads. The learned fusions
have a **linear** head that predicts the shift of control cells; attention pooling also has a **kNN**
version that uses the network's fused vector as the embedding. **Mean-trained** versions fit the head on
each knockdown's pseudobulk log-ratio instead of on single cells. Settings (grids, epochs, head
parameters) are chosen by the same inner cross-validation as for single embeddings - by energy distance,
or for the mean-trained versions by the squared error of the predicted log-ratio.
