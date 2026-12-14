**Leave one line out.** The four CRISPRi screens - [[line:k562]], [[line:rpe1]], [[line:hepg2]] and
[[line:jurkat]] - knocked down many of the same genes. For each line in turn, every model is trained on the
knockdowns of the other three lines and predicts the knockdowns of the held-out line, a line it has never
seen. The held-out line's own cells are used only for scoring.

**What is predicted.** The change a knockdown causes: the mean expression of its cells against the line's
control cells, gene by gene. The predicted change is applied to the held-out line's own control cells, and
these cells are scored against the real cells of the same knockdown with Cell Eval 2.

**Two test sets.** *any*: every knockdown of the held-out line that at least one training line measured
({{s1n:any:range}} per line). *all 4*: the {{s1n:all4:k562}} knockdowns measured in all four lines, so the
cross-line mean averages three lines for each of them. Knockdowns that no training line measured
({{s1n:excluded:range}} per line) cannot be carried over and are left out.

**Settings are chosen without the held-out line.** Ridge λ, kNN k and the kNN post-processing are chosen by
an inner cross-validation inside the three training lines: each training line is left out once, the
setting is fitted on the other two, and its predicted cells are compared with the real cells of the
left-out training line by the **energy distance**. The setting with the lowest distance wins.
