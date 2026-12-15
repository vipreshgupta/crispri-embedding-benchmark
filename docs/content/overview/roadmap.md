A model can be asked to generalise in two directions: to a **knockdown** it has not seen, and to a **cell
line** it has not seen. Crossing the two gives four settings (diagram below; hover a box for details).

## Done: S2 - unseen knockdown, seen cell line

The model learns from the other knockdowns of the same cell line and predicts a knockdown it has never
seen, using only the embedding of the knocked-down gene. This is the cleanest test of whether an embedding
carries information about a gene's effect, and it is what every tab but "S1 · unseen line" shows - the tab
[[page:s2/summary|S2 · unseen knockdown]] gathers it in one place.

Done so far for S2:

- 20 single embeddings with kNN and ridge heads, settings chosen in nested cross-validation
  ([[page:single/matrix|results]]);
- 13 fusion runs combining nine embeddings in five ways (concatenation, CCA, Procrustes, stacking and
  attention pooling), plus control runs ([[page:fusion/matrix|results]]);
- the alignment of nine embeddings and three fused spaces with the real responses, and how alignment
  relates to the prediction results ([[page:alignment/vs-prediction|results]]);
- results by response strength and response group ([[page:genes/groups|Predictable knockdowns]]).

## Next steps, and the finding behind each

| Finding | Next step |
|---|---|
| Settings are chosen by energy distance but scored on pds; this picks DepMap in RPE1, where STRING alone is better. | Also select on pds (or a mix of metrics) and compare the outcomes. |
| Training the attention network on pseudobulk log-ratios restores the pattern and gives the lowest error, but not identity. | A shift head trained on pseudobulk targets with a kNN-like read-out, to get the error of one and the identity of the other. |
| Per-knockdown pds rises with response strength, for Train Mean and the embeddings alike ([[page:genes/groups\|Predictable knockdowns]]). | Report metrics within strength strata, so that a gain is not read as a change in which knockdowns are easy. |

## Done since: S1

- **S1 - seen knockdown, unseen cell line.** Each line is held out in turn; the models learn from the other
  three lines and predict the knockdowns the held-out line shares with them. Gene embeddings carry a real
  signal, but copying the knockdown's measured change from the other lines (the cross-line mean) is still
  clearly better. See [[page:s1/summary|S1 · unseen line]].

## Planned

- **S3 - unseen knockdown and unseen cell line.** The hardest setting: transfer both the gene and the cell
  line.
- **More fusion techniques**, including DeepSets and gated fusion set up as in the lab's LINCS benchmark,
  and fusions trained on the responses.
- **Alignment for all 20 single embeddings** (today: the nine used in fusion).
- **More metrics** later; the site is built so that new metrics, models and pages can be added from
  configuration files (see [[page:reference/update|Updating this site]]).
