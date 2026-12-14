> **S1 asks: can a model predict what a knockdown does in a cell line it has never seen?** Every knockdown
> tested here was measured in at least one other cell line; the model has to carry it over to a new line.
> Each of the four lines is held out in turn: the models learn from the other three and predict the
> held-out one (*leave one line out*). The rest of this site is about S2, a new knockdown in a known line.
>
> **The answer: partly, and the cross-line mean is still better.** Gene embeddings carry a real signal: ridge with
> DepMap reaches a PDS (cosine) of {{s1v:emb__depmap_1178:pds_cosine:range}} in the four held-out lines and
> kNN with STRING {{s1v:knn__string_functional:pds_cosine:range}}, where a guess scores 0.5. But no model
> comes close to simply taking the knockdown's measured change from the other lines - this **cross-line
> mean** reaches {{s1v:copy:pds_cosine:range}}. Giving the models the held-out line's own control
> expression changes little.

Every number on these pages is the mean over the held-out line's test knockdowns, then over three seeds
(± SD over the seeds). Every setting of every model was chosen inside the three training lines, by the
energy distance between predicted and real cells; the held-out line is only used for scoring.
