**S2 asks the other half of the question from [[page:s1/summary|S1]].** The cell line is one the model has already
seen: it was trained on other knockdowns of that very line. What is new is the **knockdown**. Every knockdown
of a line is predicted while it is held out, in a {{s1n:folds}}-fold cross-validation over the knockdowns, so
each one is scored by a model that never saw it.

Because the line is seen, a model can learn how that line responds in general. What it cannot know is how
*this* gene behaves, and that is what the gene embedding has to supply. The question is therefore the same as
in S1 — **does the embedding carry real information about the gene?** — but without the extra difficulty of an
unseen cell line.

The numbers below are the mean over the knockdowns of a line, then the mean over the three split seeds.
