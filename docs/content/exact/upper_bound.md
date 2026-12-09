<details>
<summary>Exact details - how the Upper Bound is estimated</summary>

**Split halves.** Cell Eval 2's `compute_ceiling` on the evaluation cells, once per split seed (0, 1, 2).
Every group - each knockdown and the controls - is shuffled (seed = the split seed) and split into two
halves of $\lfloor n/2 \rfloor$ cells (an odd cell left over is dropped): at most 25 cells per knockdown
half and 2,000 controls per half.

**Scoring.** Half B is scored as a "prediction" of half A, with each half measured against its own control
half (the main runs use the real controls on both sides). Only six scores are computed: pds cosine, L1 and
L2, delta Pearson, DE overlap and DE direction. The site therefore shows no Upper Bound for the error
scores and the combined scores.

**Correction to full depth.** Each score's mean over the knockdowns, $r$, is raised to the full number of
cells with the Spearman-Brown formula $r' = 2r/(1 + r)$, only when $r > 0$ (otherwise no value). Example:
HepG2 pds cosine, half-split mean 0.8168 → 0.8992. Cell Eval 2 checked these six metrics' implementations
one-to-one against cell-eval; the correction itself was validated under cell-eval's earlier conventions
and is applied to version 2 on the same footing.

**DE direction covers fewer knockdowns.** At half depth fewer knockdowns reach the 10 significant genes
that DE direction needs, so the Upper Bound averages over a different, stronger set: K562 570 of 1,383
knockdowns, HepG2 602 of 1,340 (seed 0), against 825 of 1,340 for the HepG2 models.

**Gap closed** (bars and tooltips): (model − Train Mean) / (Upper Bound − Train Mean); see the statistics
details for how it is combined over lines.

</details>
