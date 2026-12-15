Nothing on this tab is a setting someone picked by hand. Inside every outer fold a second, inner
cross-validation chooses the head, its parameter and how the embedding is preprocessed, by the **energy
distance** between the predicted and the measured cells of the inner validation knockdowns. The held-out
knockdowns of the outer fold are never used for a choice.

The first table shows what those folds ended up choosing, so a method that always lands on the same head is
easy to tell from one that keeps switching. The second is the run checking itself: the chosen settings were
read back from three records written independently while the run was going, and compared.
