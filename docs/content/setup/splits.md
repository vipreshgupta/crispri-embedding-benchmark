## Every knockdown is tested once per seed

The knockdowns of a cell line are shuffled and cut into **3 outer folds**. Each fold is the test set once,
while the other two folds are the training set. So every knockdown is predicted exactly once, by a model
that never saw it - not its cells, and not any choice made with them.

This is repeated with **3 random seeds** (0, 1, 2), each giving a different split. The "± SD" next to a
number is the spread over these three seeds; it shows how much a result depends on which knockdowns
happened to be in which fold. A few metrics exist for seed 0 only (for example the DE metrics); their
values have no ±.

## Settings are chosen inside the training set

Each model has options: the head (kNN or ridge), the number of neighbours *k* or the ridge strength α,
the preprocessing of the embedding (L2 normalisation, z-score, PCA to 50 dimensions) and, for some models,
the variant (for example the pooling of a language model). These are chosen by a second, **inner**
cross-validation:

1. the outer training knockdowns are split into **3 inner folds**;
2. every candidate setting predicts each inner fold from the other two;
3. the predicted cells are compared with the real cells by the **energy distance** - a distance between
   two sets of cells that is 0 only when they have the same distribution;
4. the setting with the lowest mean energy distance wins and is applied to the whole outer training set.

The test knockdowns are never used for any choice. The diagram below shows the full scheme; hover a box
for details.

## Details

- The split follows the lab's LINCS benchmark (`embpy.tl.benchmark`): a shuffled K-fold over identity
  groups. Knockdowns naming the same gene would share a group and stay in the same fold; in these screens
  every knockdown is its own group.
- All random draws of cells (which training knockdown, which neighbour, which control cell) come from one
  generator per knockdown and seed, shared by every model. Differences between models are therefore not
  due to different random draws.
- [[model:best_single]] is chosen the same way: in each outer fold, the single embedding with the lowest
  inner energy distance. Because the choice is made on energy distance and the results are scored on other
  metrics, it is not always the best embedding on those metrics
  ([[page:setup/training|Prediction heads & settings]]).
