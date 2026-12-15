## How the map is made

- **Measured changes only.** The layout comes from the measured change of each knockdown - its mean
  expression against the line's own control mean - over the genes of that line's panel. Every knocked-down
  gene is left out of those genes, exactly as the benchmark's own scoring leaves them out, so a point cannot
  sit somewhere just because its own gene went down.
- **PCA, then UMAP.** A PCA to 50 components (without centring), then UMAP with 15 neighbours and the cosine
  distance - the direction of the change, as for PDS (cosine). The same recipe as the S1 maps, so the two
  tabs read alike.
- **The colours are not recomputed.** Each score is the knockdown's own value from the run's per-knockdown
  metrics tables, averaged over the split seeds that scored it (the same numbers the gene pages show). Every
  knockdown is scored in the one fold that held it out, so no colour on the map comes from a knockdown the
  method had already seen.

## Reading the maps with care

- Distances on a UMAP are not measured distances: only the local neighbourhoods mean much, and only partly.
- A knockdown's score depends on how distinct its response is, not only on the model. Weak responses, and
  large groups of near-identical knockdowns, score low on PDS even under a good model - which is why it is
  worth comparing two methods on the same points rather than reading one map alone.
- **Diamonds** are knockdowns whose gene has no vector in that embedding. The run predicts the training
  average for them and the row still counts in every average, so a fused method with better coverage can be
  ahead for that reason alone.
- The folds are drawn at random over the knockdowns of the line, never from this map; the caption under the
  second map compares how often a point's neighbours share its fold with what a blind split would give.
