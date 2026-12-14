## The words used on these pages

- **Held-out line** - the cell line that is predicted. No model sees any of its knockdowns before scoring.
- **Training average** - the average change over all training knockdowns of the three training lines. It is
  the same prediction for every knockdown, so its PDS is 0.5, the value of a guess.
- **Cross-line mean** - the measured change of the same knockdown, averaged over the training lines that
  measured it. It needs no embedding and no training: the reference to beat.
- **Control expression** - the held-out line's average expression in its control cells (cells without a
  knockdown), reduced to two numbers. It is the only thing a model can know about the new line.
- **Ridge and kNN** - the two ways to predict from a gene's embedding: a linear (ridge) regression from the
  embedding to the change, or the average change of the training knockdowns nearest to the gene in the
  embedding (kNN).
- **Test sets** - *any*: every knockdown of the held-out line that at least one training line measured
  ({{s1n:any:range}} per line); *all 4*: the {{s1n:all4:k562}} knockdowns measured in all four lines.

## Where to go next

- [[page:s1/setup|Setup]] - the splits, the methods, the embeddings, how the settings are chosen, the metrics.
- [[page:s1/embeddings|Every embedding]] - the 12 embeddings with every model, line and metric.
- [[page:s1/context|Control expression]] - what the line's own baseline adds, and why the controls gain too.
- [[page:s1/umap|UMAPs]] - the same knockdown in four lines, and where the predictions land.
- [[page:s1/choices|Settings & checks]] - every λ and k chosen, one donor line instead of the mean, the checks.
