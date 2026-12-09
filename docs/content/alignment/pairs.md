**What this page shows.** The same six alignment measures, but between **pairs of embeddings** instead of
between an embedding and the real responses: which embeddings carry the same information as each other?
The comparison uses the 1,674 genes that have all nine fusion embeddings (all four screens together).

**How to read it.** Each cell is one pair of embeddings, for one measure. White = the shuffled-gene null
(the same measure after randomly permuting one embedding's genes); darker = more alike. Hover a cell for
its value.

## Main messages

- **The two text embeddings are the most alike pair** on every measure: [[model:genept_scaled]] and
  [[model:wikicrow]] both describe genes from written text.
- **STRING is close to the text embeddings and to PoPS**: networks and literature encode much of the same
  biology.
- **DepMap stands apart**: it shares few neighbours with any other embedding (its closest are STRING and
  [[model:omics]]: STRING on shared neighbours, QSI and CCA, Omics on TSI, CKA and Procrustes). Its
  information - how essential a gene is across the DepMap cell lines - is not in the others, which fits its
  distinct role in the [[page:alignment/depmap|response-strength analysis]].
- **HyenaDNA shares almost no neighbours with any other embedding.**

## Caveats

- These comparisons involve no responses at all; two embeddings can be alike and both useless for
  prediction, or different and both useful.
- The null of Procrustes and CCA comes from one permutation per pair; for TSI, QSI, linear CKA and shared
  neighbours it is the mean over three random pairs of embeddings.
