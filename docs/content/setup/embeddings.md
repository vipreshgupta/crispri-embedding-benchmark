A **gene embedding** is a fixed-length vector of numbers for each gene, built from some source of
knowledge about the gene. Genes that are alike in that source get similar vectors. The embeddings come from
external resources - networks, text, other screens, sequences; only control-cell PCA is computed from the
screen's own (control) cells. The cards below give each one's source, size and options - click a card for
its results.

## Five kinds of embedding

- **Network** - where the gene sits in the STRING protein-association network:
  [[model:string_functional]] and [[model:string_node2vec]] (random walks on the network).
- **Text** - language-model embeddings of written descriptions of the gene: [[model:genept]] and its
  variants ([[model:genept_scaled]] is the version used in fusion; the "dedup" versions drop genes that
  share another gene's vector), [[model:wikicrow]] (machine-written gene articles), and two general
  language models run on the gene's text, [[model:bert_base]] and [[model:minilm]].
- **Fitness** - how much knocking out the gene hurts the growth of cancer cell lines in DepMap CRISPR
  screens: [[model:depmap_1178]] (1,178 cell lines) and [[model:depmap_205]].
- **Other gene priors** - [[model:pops]] (gene features of the Polygenic Priority Score),
  [[model:omics]] (multi-omics gene features), [[model:gene2vec]] (co-expression across many expression
  studies) and [[model:control_pca]] (the gene's loadings on the main axes of variation of this line's
  control cells).
- **Sequence** - language models of the gene's protein sequence ([[model:esm2_650m]],
  [[model:esm2_150m]], [[model:esm2_35m]], [[model:esm2_8m]]) or DNA sequence ([[model:hyenadna]]).

## Options chosen per fold

Several embeddings come in variants: how a language model's token vectors are pooled into one vector
(CLS token, mean, max, min or last token), which protein isoform is used (the canonical one or the mean of
all), and which part of the gene's DNA is read (the full locus, exons or introns). Each embedding is also
optionally L2-normalised, z-scored and reduced to 50 dimensions by PCA. All of these are chosen in every
outer fold by the inner cross-validation ([[page:setup/splits|Splits]]), so the result of "ESM2 650M" is
the result of whichever variant the training knockdowns preferred in each fold.

The fusions use one fixed variant of each of nine embeddings (ESM2 650M: canonical isoform, mean pooling;
HyenaDNA: full locus, mean pooling) - see [[page:fusion/methods|Fusion methods]].

## Genes without an embedding

Not every knocked-down gene is covered by every embedding. A knockdown whose gene has no vector is
predicted by [[model:train_mean]] (the average training knockdown), so every model is scored on every
knockdown and models with low coverage are not flattered by skipping hard genes.
