## The question

In a CRISPRi Perturb-seq screen, each cell receives guide RNAs (in these screens a pair against the same
gene) that switch down (knock down) one gene, and the whole transcriptome of the cell is then measured.
Comparing a knockdown's cells with unperturbed control cells shows which genes respond and how strongly.

The task here: **predict the cells of a knockdown that no model has seen, in a cell line whose other
knockdowns have been seen** (setting S2 on the [[page:overview/roadmap|Roadmap]]). The only information
about the new gene is its **embedding** - a vector built from outside knowledge such as protein networks,
text, fitness screens or the gene's sequence.

## What a model does

1. It receives the embedding of the knocked-down gene and the cells of the training knockdowns.
2. A **prediction head** turns this into cells:
   - **kNN** finds the training knockdowns whose genes are most similar in the embedding and returns real
     cells drawn from them;
   - **ridge** predicts the knockdown's shift in expression and applies it to real control cells.
3. The output is a set of single cells - as many as the real knockdown's evaluation cells (at most 50) -
   not one average profile.

All settings (head, number of neighbours or ridge strength, preprocessing of the embedding) are chosen
inside the training knockdowns only; see [[page:setup/splits|Splits]] and
[[page:setup/training|Prediction heads & settings]].

## How it is scored

Cell Eval 2 compares, knockdown by knockdown, the predicted cells with the real cells, both relative to the
control cells. It asks four kinds of question (details on [[page:setup/metrics|Metrics]]):

| Question | Main metric |
|---|---|
| Is the prediction closest to its own knockdown? | [[metric:pds_cosine]] |
| Do the right genes go up and down? | [[metric:delta_pearson]] |
| How large is the error, relative to a baseline? | [[metric:pooled_r2]] |
| Are the significantly changed genes the right ones? | [[metric:de_wilcoxon_overlap]] |

Every score is compared with [[model:train_mean]], which returns cells of randomly chosen training
knockdowns - in effect the average knockdown - and knows nothing about the new gene, and with the
[[model:upper_bound]], an estimate of the best score the noise in the data allows.

The diagram below follows one knockdown through the pipeline. Hover a box for what happens there.
