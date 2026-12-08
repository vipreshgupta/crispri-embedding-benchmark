A model can be asked to generalise in two directions: to a **knockdown** it has not seen, and to a **cell
line** it has not seen. Crossing the two gives four settings (diagram below; hover a box for details).

## Done: S2 - unseen knockdown, seen cell line

Everything on this site is for **S2**. The model learns from the other knockdowns of the same cell line
and predicts a knockdown it has never seen, using only the embedding of the knocked-down gene. This is
the cleanest test of whether an embedding carries information about a gene's effect.

Done so far for S2:

- 20 single embeddings with kNN and ridge heads, settings chosen in nested cross-validation
  ([[page:single/matrix|results]]);
- 28 fusion runs combining nine embeddings in 14 different ways, plus control runs
  ([[page:fusion/matrix|results]]);
- the alignment of nine embeddings and three fused spaces with the real responses, and how alignment
  relates to the prediction results ([[page:alignment/vs-prediction|results]]);
- results by response strength and response group ([[page:genes/groups|Predictable knockdowns]]);
- an identity-loss test of attention pooling on [[line:k562]]: it did not help
  ([[page:fusion/attention|results]]).

## Next steps, and the finding behind each

| Finding | Next step |
|---|---|
| The SNF runs score at chance because of an implementation bug ([[page:overview/limitations\|Limitations]]). | Fix the renormalisation, add a check that the fused similarity is not degenerate, and rerun SNF. |
| Settings are chosen by energy distance but scored on pds; this picks DepMap in RPE1, where STRING alone is better. | Also select on pds (or a mix of metrics) and compare the outcomes. |
| [[model:fusion_mkl_knn]], a weighted kernel average with the kNN head, is the best fusion on identity. | Learn the kernels (or the kernel weights) directly for the kNN head. |
| Training the attention network on pseudobulk log-ratios restores the pattern and gives the lowest error, but not identity. | A shift head trained on pseudobulk targets with a kNN-like read-out, to get the error of one and the identity of the other. |
| The identity term in the loss made the linear head worse and left the kNN version about unchanged. | Drop it, or try it on the embedding the kNN head uses rather than on the shift. |
| Per-knockdown pds rises with response strength, for Train Mean and the embeddings alike ([[page:genes/groups\|Predictable knockdowns]]). | Report metrics within strength strata, so that a gain is not read as a change in which knockdowns are easy. |

## Planned

- **S1 - seen knockdown, unseen cell line.** Predict a knockdown measured in other lines for a line where it
  was not measured. The four screens share 1,537 measured genes and 638 knockdowns appear in all four.
- **S3 - unseen knockdown and unseen cell line.** The hardest setting: transfer both the gene and the cell
  line.
- **More fusion techniques**, including DeepSets and gated fusion set up as in the lab's LINCS benchmark,
  and fusions trained on the responses.
- **Alignment for all 20 single embeddings** (today: the nine used in fusion).
- **More metrics** later; the site is built so that new metrics, models and pages can be added from
  configuration files (see [[page:reference/update|Updating this site]]).
