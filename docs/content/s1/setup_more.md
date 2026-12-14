## The six metrics

Three metrics of Cell Eval 2 and three of the Virtual Cell Challenge (VCC); all six are computed with
Cell Eval 2. The "change" is a knockdown's mean expression against the control cells of the line.

- **[[metric:pds_cosine|PDS (cosine)]]** (Cell Eval, higher is better) - is the prediction closer to its own
  knockdown than to the other knockdowns of the test set? 1 = always the closest, 0.5 = a guess. It looks at
  the direction of the change only: which genes go up and which go down.
- **[[metric:delta_pearson|Delta Pearson]]** (Cell Eval, higher is better) - do the right genes go up and down?
  The correlation between the predicted and the real change.
- **[[metric:delta_mse|Delta MSE]]** (Cell Eval, lower is better) - how large is the error per gene, squared?
- **[[metric:pds_l1|PDS (L1)]]** (VCC, higher is better) - as PDS (cosine), but the size of the change counts too.
- **[[metric:delta_mae|MAE]]** (VCC, lower is better) - how large is the error per gene?
- **[[metric:de_wilcoxon_overlap|DE overlap (DES)]]** (VCC, higher is better) - does the prediction find the
  genes that really change significantly? Computed for seed 0 only, because the tests are slow.

PDS ranks a prediction among the knockdowns of the same test set: the *all 4* values are ranked among
{{s1n:all4:k562}} knockdowns, the *any* values among all test knockdowns of the line.

## Embeddings and their preprocessing

Before the ridge regression each embedding is z-scored and reduced to 50 principal components, both fitted
on the training knockdowns only. The kNN chooses its own post-processing together with k (see
[[page:s1/choices|Settings & checks]]). A knockdown whose gene has no vector in an embedding is predicted
by the training average. Three controls: random vectors and STRING with the genes shuffled show what an
embedding without useful information scores; DepMap without the held-out line's own columns checks that
DepMap's signal does not come from the held-out line itself.

## Seeds

The split needs no seed: each line is held out once. The three seeds only change which control cells
the predicted change is applied to, so the SDs are small.
