**What this page shows.** All six alignment measures for every space and cell line. Each asks the same
question - *is this embedding arranged like the real responses?* - at a different scale, from the nearest
neighbours to the whole map.

| Measure | What it asks | Scale | Chance |
|---|---|---|---|
| [[metric:mutual_knn]] | Are a gene's 10 nearest genes the same? | local | about 0.008 (10/(n − 1)) |
| [[metric:tsi]] | Seen from each gene, are the others in the same order of distance? | mostly global | 0.5 |
| [[metric:qsi]] | For two pairs of genes, which pair is further apart? | global | 0.5 |
| [[metric:linear_cka]] | Are the overall similarity structures alike? | global | shuffled-gene null |
| [[metric:procrustes]] | How well do the spaces match after the best rotation? | global | shuffled-gene null |
| [[metric:cca_top10]] | Are there shared linear directions that hold on new genes? | linear | shuffled-gene null |

**How to read it.** One fixed colour scale per measure: white = chance, dark = the best value of that
measure. Compare rows within a measure; the levels of different measures are not comparable (QSI barely
moves away from 0.5 even for good embeddings, while CCA reaches much higher values). Hover a cell for the
value and the number of genes; click for details.

## Main messages

- The **local** measure (shared neighbours) is led by [[model:string_functional]] in every line. The
  ordinal **global** measures (QSI, TSI) are led by [[model:depmap_1178]] in every line. On CKA and
  Procrustes DepMap leads in [[line:rpe1]] and [[line:hepg2]], but STRING is ahead of it in [[line:k562]]
  (CKA 0.212 vs 0.152; Procrustes 0.363 vs 0.286) and [[line:jurkat]] (0.184 vs 0.146; 0.328 vs 0.279).
  An embedding can be good at one scale and weak at the other.
- **TSI** is anchored on single genes but counts every other gene, so far-away genes dominate it: in
  practice it behaves like a global measure here.
- **Procrustes** and **CCA** measure the kinds of agreement that the Procrustes and CCA fusions exploit
  between embeddings - here measured against the responses. The fused spaces lead on CCA; among the
  single embeddings [[model:pops]] is ahead of STRING there (0.517 vs 0.472, mean of the lines).
- **Sequence embeddings are among the weakest**: [[model:hyenadna]] is at chance on every measure,
  [[model:esm2_650m]] only a little above it on most.

## Caveats

- Linear CKA, Procrustes and CCA have no closed-form chance level. Their "chance" is a shuffled-gene null
  from the embedding-versus-embedding comparison (the same measure with one embedding's genes permuted),
  the same value for every line.
- CKA is sensitive to a few extreme genes; the ordinal measures (TSI, QSI) are not.
