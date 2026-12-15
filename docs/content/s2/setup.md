**{{s1n:folds}} folds per cell line.** The {{s1n:knockdowns}} knockdowns of a line are split into {{s1n:folds}} groups. Each group in turn is the test set, and the model is trained on the others — all inside the same line. Three split seeds (0, 1, 2) repeat the whole thing with different groups, so every method is fitted {{s1n:fold_fits}} times per line, and the tables show the mean over the seeds.

**What the model gets.** One vector per knocked-down gene (the embedding) and the training knockdowns of that
line with their measured change. Inside every fold a second, inner cross-validation picks the head (kNN or
ridge), its parameter and how the embedding is preprocessed, by the energy distance between the predicted and
the measured cells.

**What is predicted.** The change of every gene on the panel, turned back into cells by scaling the line's own
control cells, exactly as in S1. Cell Eval 2 then scores those cells.
