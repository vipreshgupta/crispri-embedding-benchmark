## How the maps are made

- **Measured changes only.** Each map is computed from measured changes: the knockdown's mean expression
  against the line's control mean, over the genes measured in all lines of the map. The knocked-down genes
  themselves are left out, so a point cannot sit somewhere just because its own gene went down.
- **PCA, then UMAP.** A PCA to 50 components (without centring), then UMAP with 15 neighbours and the cosine
  distance - the direction of the change, as for PDS (cosine).
- **Predictions are placed, not mapped.** The predicted changes are put on the finished map with the same
  PCA and UMAP transform; they do not move the map.
- **Neighbours kept** says how faithful the positions are: the share of a point's 15 most similar
  knockdowns (before the map) that are also among its 15 nearest points on the map.

## Reading the maps with care

- Distances on a UMAP are not measured distances: only the local neighbourhoods are meaningful, and only
  partly (see *neighbours kept*).
- The training average and the control expression give the same prediction for every knockdown: one
  point each (a diamond).
- Knockdowns whose gene has no vector in the embedding are predicted by the training average in the run;
  they are not drawn for the embedding methods.
