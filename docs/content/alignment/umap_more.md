## How to use it

- **Hover** a point for the gene and how many of its 10 nearest genes in the chosen space are also among
  its 10 nearest in the real responses.
- **Click** a point for the full record of that knockdown - number of cells, response strength, response
  group, DepMap effect, the folds in which it was tested, its 10 nearest genes in the space and in the real
  responses (shared ones marked), and every model's result for it.
- **Colour** the points by response group (the default), response strength or DepMap effect, where the menu
  offers them.
- Find a gene with the search (<kbd>Ctrl</kbd> + <kbd>K</kbd>), or open one directly, for example
  [[gene:SUPT5H@k562]].

## How to read it

Start with the real responses: the coloured groups are knockdowns with similar effects. Then switch to
[[model:string_functional]]: if the colours stay together, the embedding puts genes with similar effects
close together - which is what the kNN head needs. Compare with [[model:hyenadna]], which is at or barely above
chance on every alignment measure. For [[model:depmap_1178]], also try colouring by response strength (see
[[page:alignment/depmap|Why DepMap is global]]).

## How the map is made

- **Genes**: the knockdowns whose gene has all nine fusion embeddings (the alignment gene set).
- **Real response**: the mean log-normalised expression of all the knockdown's cells minus that of all control
  cells (each cell scaled to 10,000 counts, then log1p - the scanpy way), the knocked-down genes' own columns removed, centred, PCA to 50 dimensions.
- **Embeddings**: z-score and PCA to 50 dimensions, as the fusions see them; fused spaces as on
  [[page:alignment/overview|What alignment shows]].
- **UMAP**: `embpy.tl.compute_umap` on the L2-normalised rows (cosine geometry), 15 neighbours.
- **Neighbours**: `embpy.tl.nearest_neighbors_table`, cosine distance, 10 nearest genes.
- **Response groups**: k-means with 20 groups on the L2-normalised real responses. Each group is named
  after its most enriched GO Biological Process (2025) term: a one-sided hypergeometric test against the
  genes on the map as background, over terms with 5 to 300 of them. A group whose best term has p ≥ 10⁻⁴,
  or fewer than 3 of its genes in the term, is labelled "no clear GO theme". The silhouette of a group
  says how well it is separated (−1 to 1).
- **Response strength**: the length of the knockdown's delta vector with its expected sampling noise
  removed, sqrt(max(‖delta‖² − noise², 0)), where noise² is the sum over genes of the knockdown's and the
  control cells' variance divided by their number of cells. 0 = no response above the noise (about 2 to 4%
  of the knockdowns, 21 to 48 per line). Without the correction, weak knockdowns are ordered mostly by noise and cell count.

## Caveats

- UMAP keeps neighbourhoods roughly but distorts distances and sizes; use the
  [[page:alignment/measures|alignment measures]] for numbers.
- **Group names are automatic labels, not curated annotations.** The p-values are not corrected for the
  640 to 777 GO terms tested per line (the terms with 5 to 300 genes on the map), and the background is
  only the genes on the map (essential genes). Some
  names rest on a few genes of a large group: in [[line:rpe1]] a group of 64 knockdowns is named after a
  term that only 5 of them share, and the group itself is poorly separated (silhouette −0.05). A term
  describes only part of a group's genes. Hover a group name for how
  many of its genes are in the term.
