**What this page shows.** All six alignment measures for every space and cell line. Each asks the same
question - *is this embedding arranged like the real responses?* - at a different scale, from the nearest
neighbours to the whole map.

| Measure | What it asks | Scale | Chance |
|---|---|---|---|
| [[metric:mutual_knn]] | Are a gene's 10 nearest genes the same? | local | 0.008 to 0.009 (10/(n − 1)) |
| [[metric:tsi]] | Seen from each gene, are the others in the same order of distance? | mostly global | 0.5 |
| [[metric:qsi]] | For two pairs of genes, which pair is further apart? | global | 0.5 |
| [[metric:linear_cka]] | Are the overall similarity structures alike? | global | per space (50 gene shuffles) |
| [[metric:procrustes]] | How well do the spaces match after the best rotation? | global | per space (50 gene shuffles) |
| [[metric:cca_top10]] | Are there shared linear directions that hold on new genes? | linear | per space (50 gene shuffles) |

**How to read it.** One fixed colour scale per measure: white = chance (for CKA, Procrustes and CCA the
space's own chance level), dark = the best value of that measure. Compare rows within a measure; the levels of different measures are not comparable (QSI stays
close to its chance of 0.5 even for good embeddings, at most 0.63, while CCA rises from a chance of about 0
to as much as 0.58). Hover a cell for the
value and the number of genes; click for details.

## Main messages

- The **local** measure (shared neighbours) is led by [[model:string_functional]] in every line. The
  ordinal **global** measures (QSI, TSI) are led by [[model:depmap_1178]] in every line. On CKA and
  Procrustes DepMap leads in [[line:rpe1]] and [[line:hepg2]], but not in [[line:k562]] and
  [[line:jurkat]]: there STRING is ahead of it (K562: CKA 0.212 vs 0.152, Procrustes 0.363 vs 0.286;
  Jurkat: 0.184 vs 0.146, 0.328 vs 0.279), and so are the three fused spaces and, on Procrustes,
  [[model:pops]] (in K562 also [[model:genept_scaled]] and [[model:wikicrow]] on Procrustes, and PoPS
  narrowly on CKA); the fused Procrustes space leads both measures in these two lines. An embedding can be good at one scale
  and weak at the other.
- **TSI** is anchored on single genes but counts every other gene, so far-away genes dominate it: in
  practice it behaves like a global measure here.
- **Procrustes** and **CCA** measure the kinds of agreement that the Procrustes and CCA fusions exploit
  between embeddings - here measured against the responses. The fused CCA space leads on CCA in every line; among the
  single embeddings [[model:pops]] is ahead of STRING there (0.517 vs 0.472, mean of the lines).
- **Sequence embeddings are among the weakest**: [[model:hyenadna]] is at chance on QSI and TSI (within
  0.001 of 0.5) and barely above its own chance level on the others (CCA by at most 0.04, where
  [[model:esm2_650m]] reaches 0.21 to 0.26); ESM2 650M is only a little above chance on most measures.

## Caveats

- Linear CKA, Procrustes and CCA have no closed-form chance level, and it depends on the space's dimensions
  and spectrum. Each space therefore has its own: the mean of the measure over 50 shuffles of the genes,
  per line. Hover a cell to see it.
- CKA is sensitive to a few extreme genes; the ordinal measures (TSI, QSI) are not.
