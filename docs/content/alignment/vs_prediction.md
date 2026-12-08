Does an embedding that is arranged like the real responses also predict them better? The scatter below
puts the two side by side: each point is an embedding (or a fused space), with its alignment on the x-axis
and the benchmark result of the model built on it on the y-axis.

## What the scatter shows

- **Shared neighbours predict the benchmark almost perfectly.** Across the nine embeddings, the ranking on
  [[metric:mutual_knn]] (shared neighbours) matches the ranking on [[metric:pds_cosine]] closely: Spearman
  ρ = 0.88 in [[line:k562]], 0.98 in [[line:rpe1]], 0.98 in [[line:hepg2]] and 0.88 in [[line:jurkat]]
  (0.94 on the mean of the lines when the three fused spaces are added). This is what the kNN head
  needs: it borrows cells from the nearest genes, so an embedding is useful when its nearest genes are
  the right ones.
- **The global measures agree less well.** With [[metric:qsi]] the correlation is 0.75 to 0.92 across the
  lines, with [[metric:linear_cka]] 0.65 to 0.95 (single embeddings).
- **DepMap is the outlier.** [[model:depmap_1178]] has the highest QSI and TSI in every line (and the highest
  CKA in RPE1 and HepG2), but only middling shared neighbours and a middling benchmark result
  ({{v:depmap_1178:pds_cosine:all}}, against {{v:string_functional:pds_cosine:all}} for STRING). Its global
  layout follows partly how strongly a knockdown changes the cells, which does not tell knockdowns apart
  ([[page:alignment/depmap|Why DepMap is global]]).

**So**: local alignment - having the right nearest genes - is what makes an embedding useful for this
task. Global agreement can come from other things, such as response strength.

## How to read it

Pick the alignment measure (x), the benchmark metric (y) and the cell line. Points are coloured by model
group; diamonds are the fused spaces, each paired with the kNN fusion run on the same space. The chips give
Spearman ρ per line for the current pair, for the single embeddings alone and with the fused spaces.
Hover a point for its numbers; click it for the model.

## Caveats

- Nine embeddings (twelve with the fused spaces) are few points; one embedding can move ρ a lot.
- Alignment uses the genes with all nine fusion embeddings and real data only; the benchmark uses every
  knockdown and the model's chosen settings. The two are related, not the same measurement.
