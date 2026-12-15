## How to read these tables

**0.5 is a guess** for the two PDS metrics, and 0 is a guess for Delta Pearson and the two composite scores.
The training average sits there by construction: it predicts the same change for every knockdown, so it can
never tell two knockdowns apart.

**The Upper Bound is not a model.** It is Cell Eval 2's data ceiling: the score a perfect prediction could
reach, given that the measured cells themselves are noisy. It is the distance still to go, not a competitor.
It is estimated from random half-splits of the real cells and is defined for PDS, Delta Pearson and DE overlap
only, so its row is blank for the two errors and the two composite scores.

**The two composite scores exist only here.** The VCC score and the Cell Eval 2 score rescale a set of metrics
so that the training average is 0 and a perfect prediction is 1. They need the Upper Bound, which S1 does not
have, which is why the S1 tab shows six metrics and this one eight.

## Where to go next

- [[page:s2/setup|Setup]] - the folds, the methods, the cell lines and what each fold chooses for itself.
- [[page:s2/embeddings|Every embedding]] - the full matrix of all 20, then one metric at a time with both
  controls; [[page:s2/ranking|Ranking & spread]] ranks them and opens up the knockdowns behind each mean.
- [[page:s2/fusion|Fusion runs]] - every fusion against STRING alone, with the paired key contrasts;
  [[page:s2/techniques|Techniques & heads]] arranges the same runs by technique and head, and
  [[page:s2/methods|How fusion works]] explains where each one combines the embeddings.
- [[page:s2/controls|Control runs]] - one view removed or added, so you can see what each embedding adds.
- [[page:s2/vcc|VCC & Cell Eval 2 scores]] - the challenge metrics and the two combined scores.
- [[page:s2/umap|UMAPs]] - where each method is right and where it is wrong, and how the folds are drawn.
- [[page:s2/choices|Settings & checks]] - the head and parameter every fold chose, and the run's own checks;
  [[page:s2/all-runs|All runs]] is the whole table, sortable.

## What S2 does not answer

A model can do well here by learning the line and leaning on knockdowns that are similar to the ones it
trained on in that same line. It says nothing about a **new cell line** — that is [[page:s1/summary|S1]] — and
nothing about a knockdown that no line has measured.
