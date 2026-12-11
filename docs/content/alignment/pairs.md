**What this page shows.** The same six alignment measures, but between **pairs of embeddings** instead of
between an embedding and the real responses: which embeddings carry the same information as each other?
The comparison uses the 1,674 genes that have all nine fusion embeddings (all four screens together).

**How to read it.** Each cell is one pair of embeddings, for one measure. White = the pair's chance level
(0.5 for TSI and QSI, 10/(n − 1) for shared neighbours; for CKA, Procrustes and CCA the mean of the measure
over 50 shuffles of one embedding's genes); darker = more alike. Hover a cell for
its value.

## Main messages

- **The two text embeddings are the most alike pair** on every measure: [[model:genept_scaled]] and
  [[model:wikicrow]] both describe genes from written text.
- **STRING is close to the text embeddings and to PoPS**: networks and literature encode much of the same
  biology.
- **DepMap stands apart on the global measures**: on TSI, QSI, CKA and Procrustes its closest embedding is
  less alike to it than any other embedding's closest one. Its closest are STRING and [[model:omics]]:
  STRING on shared neighbours and CCA, Omics on TSI, QSI, CKA and Procrustes (on TSI and Procrustes by
  0.001 or less). Its information - how essential a gene is across the DepMap cell lines - is not in the
  others, which fits its distinct role in the [[page:alignment/depmap|response-strength analysis]].
- **HyenaDNA shares almost no neighbours with any other embedding.**

## Caveats

- These comparisons involve no responses at all; two embeddings can be alike and both useless for
  prediction, or different and both useful.
- The chance level of TSI, QSI (0.5) and shared neighbours (10/(n − 1), about 0.006 for the 1,674 genes)
  is exact. For CKA, Procrustes and CCA it is the mean of the measure over 50 shuffles of the second
  embedding's genes, computed for each pair, so it carries a little sampling noise.
