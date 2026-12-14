## Main messages

- **DepMap is the best embedding for ridge in every line** ({{s1v:emb__depmap_1178:pds_cosine:range}} on
  PDS (cosine)), STRING the best for kNN in three of the four lines
  ({{s1v:knn__string_functional:pds_cosine:range}}).
- **Text- and network-based embeddings follow.** WikiCrow, GenePT and PoPS reach
  {{s1v:emb__wikicrow,emb__genept_scaled,emb__pops:pds_cosine:range}} with ridge.
- **ESM2, gene2vec and HyenaDNA carry the least.** ESM2 (protein sequence) reaches
  {{s1v:emb__esm2_650M:pds_cosine:range}} with ridge and gene2vec (co-expression)
  {{s1v:emb__gene2vec:pds_cosine:range}}; HyenaDNA (DNA sequence) {{s1v:emb__hyenadna:pds_cosine:range}},
  the level of the random control ({{s1v:emb__random_view:pds_cosine:range}}).
- **kNN or ridge depends on the embedding.** With STRING the kNN is ahead of ridge
  ({{s1d:knn__string_functional:emb__string_functional:pds_cosine:range}} per line), with DepMap behind
  ({{s1d:knn__depmap_1178:emb__depmap_1178:pds_cosine:range}}).
- **DepMap does not help by looking up the held-out line.** DepMap with the held-out line's own columns
  removed differs from DepMap by {{s1d:*__depmap_1178-without_line:*__depmap_1178:pds_cosine:maxabs}}
  in PDS (cosine), for every model and line.
- **The controls stay at 0.5** without the control expression
  ({{s1v:emb__random_view,emb__shuffled-string_functional,knn__random_view,knn__shuffled-string_functional:pds_cosine:range}});
  with it they rise slightly, see [[page:s1/context|Control expression]].
