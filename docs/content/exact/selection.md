<details>
<summary>Exact details - choosing settings inside each fold</summary>

**Stage 1 - within one embedding table, per outer fold.** Candidates: 8 post-processing options ×
(7 values of k + 6 values of α), leaving out k larger than the number of covered training knockdowns. Each
candidate predicts the inner validation knockdowns of the 3 inner folds. An inner fold is skipped if it has
fewer than 3 covered training knockdowns or no covered validation knockdown. Each inner fold has its own
50-dimensional PCA basis of log(1 + counts per 10,000), fitted on the control and inner-training
evaluation cells.

**Energy distance** between the predicted cells $X$ and the real evaluation cells $Y$ of a validation
knockdown, Euclidean in the inner fold's PCA space:
$E = 2\,\overline{\lVert X - Y \rVert} - \overline{\lVert X - X' \rVert} - \overline{\lVert Y - Y' \rVert}$, each bar the
mean over all pairs (self-pairs included). The candidate with the lowest mean energy over the covered
validation knockdowns of all three inner folds wins (ties: post-processing, head, parameter).

**Ridge candidates as actually scored.** The final runs score ridge on the cells it emits. They were
updated from an earlier scoring that used additive shifts: ridge was rescored on emitted cells only in the
fold choices where that earlier scoring had picked ridge (K562 194, RPE1 44, HepG2 136, Jurkat 102 of 702
per line). In the other fold choices kNN, which had won, was kept: a check over 52 folds had found that
rescoring never makes ridge score better than before (the check was not repeated for every fold).

**The lower edge of the α grid.** The smallest α, 0.1, was the best ridge setting in 13 of the 684
model fold choices, all of them won by kNN. A check on 11 Dec 2026 rescored, with α down to 10⁻⁴, the 55
variant fold choices in which a smaller α could have changed a choice: below 0.1 the inner energy was the
same or higher in 53 of them, and lower by at most 0.002 in the other 2, where kNN stayed ahead by more
than 0.15. No choice changed.

**Stage 2 - the variant of each model**, per outer fold: the variant (for example the ESM2 pooling or
the HyenaDNA region) with the lowest coverage-adjusted inner energy,
$(E_{\text{covered}} \cdot n_{\text{covered}} + \sum_{\text{uncovered}} E_{\text{Train Mean}}) / n_{\text{all}}$, so a variant
that covers fewer knockdowns is charged Train Mean's energy for the rest. **Best single** is the same choice
over every model's variants (random sets and control PCA excluded; ties broken by name).

**What was chosen.** kNN in 661 of the 684 fold choices of the 19 models (96.6%). All 23 ridge choices
are DepMap: in K562 DepMap 1,178 (9 of 9 folds) and DepMap 205 (8 of 9), in Jurkat DepMap 1,178 (6 of 9).
Best single picked, per line (folds): K562 STRING node2vec 8, STRING functional 1; RPE1 DepMap 205 6,
DepMap 1,178 2, STRING node2vec 1; HepG2 STRING node2vec 8, STRING functional 1; Jurkat STRING
functional 4, STRING node2vec 5.

**Fusion** uses the same energy distance for every fusion setting and head setting; the attention network's
training length comes from early stopping on the validation MSE instead (see the fusion details).

</details>
