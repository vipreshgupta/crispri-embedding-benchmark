## What is compared

For each cell line, the knockdowns whose gene has all nine fusion embeddings ([[line:k562]] 1,156,
[[line:rpe1]] 1,239, [[line:hepg2]] 1,093, [[line:jurkat]] 1,290):

- the **real response** of each knockdown: the mean log-normalised expression of all its cells minus that of all control cells over the gene panel
  (each cell scaled to 10,000 counts, then log1p - the scanpy way), with the knocked-down genes' own columns removed, centred and reduced
  to 50 dimensions by PCA;
- each of the **nine embeddings**, z-scored and reduced to 50 dimensions by PCA - as the fusions see them;
- three **fused spaces**: concatenation, CCA (GCCA) and Procrustes onto STRING.

Distances are cosine distances. **Only real data are used** - no predictions, no training and no test split.

## How to read the heatmap

Each cell is one space in one cell line, for one measure. White = chance; darker = better, on one fixed
colour scale per measure. The three measures go from local to global:

- [[metric:mutual_knn]] (shared neighbours) - do the 10 nearest genes match? Purely local.
- [[metric:tsi]] - seen from each gene, are the other genes in the same order of distance?
- [[metric:qsi]] - is the overall map the same? Global.

## Main messages

- **STRING is the best locally.** It shares about 0.12 of each gene's 10 nearest neighbours with the real
  responses (mean of the four lines) - about 14 times chance (about 0.008). This matches the benchmark:
  the kNN head borrows cells from the nearest genes, and STRING is also the strongest single predictor
  ([[page:alignment/vs-prediction|Alignment vs prediction]]).
- **DepMap is the best on the ordinal global measures** (QSI 0.57 to 0.63, and TSI, in every line) but weak
  locally. Its large-scale layout follows partly how strongly a knockdown changes the cells - see
  [[page:alignment/depmap|Why DepMap is global]].
- **Sequence embeddings align weakly.** [[model:esm2_650m]] is a little above chance on these three
  measures (shared neighbours 0.025 to 0.034, TSI and QSI 0.506 to 0.511),
  [[model:hyenadna]] at or barely above chance - in line with their prediction results (ESM2 small but clear, HyenaDNA
  none).
- **The concatenation and Procrustes fused spaces combine both**: they keep 76 to 97% of STRING's shared
  neighbours and recover 30 to 58% of DepMap's lead over STRING on QSI. The CCA fused space keeps 91 to
  99% of STRING's shared neighbours but gains little global agreement (on QSI none in [[line:k562]] and
  [[line:jurkat]], 12 to 14% of DepMap's lead in [[line:rpe1]] and [[line:hepg2]]).

## Caveats

- Alignment uses the real responses of all knockdowns at once; it explains *why* embeddings predict well or
  badly but is not itself a prediction score.
- Only the nine fusion embeddings are included so far; the other single embeddings are planned.
- Nothing is sampled except held-out CCA, which fits on one random half of the genes and tests on the
  other (and the other way round); TSI and QSI are exact (QSI over every pair of gene pairs). The chance levels of CKA,
  Procrustes and CCA are means over 50 shuffles of the genes, one per space and line.
