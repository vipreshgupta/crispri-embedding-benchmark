Fusion puts several embeddings together instead of choosing one. The rows are the five techniques, the column
groups the kind of head that reads the fused space:

* **kNN head** — the prediction is the mean measured change of the nearest training knockdowns in the fused
  space.
* **Ridge / linear head** — a head is fitted on the fused space (ridge for the four fixed techniques, the
  network's own linear head for attention pooling).
* **Mean-trained** — the same head, but fitted on the mean change per knockdown instead of on single cells.
  Only concatenation and attention pooling were run this way.

A blank cell is a combination that was not run.
