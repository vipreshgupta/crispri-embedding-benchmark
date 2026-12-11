<details>
<summary>Exact details - splits, seeds and shared random numbers</summary>

**Identity groups.** Each knockdown label is mapped to the screen's own Ensembl gene id (version
removed). The 2,023 labels of the four lines map to 2,023 different ids, so every knockdown is its own
group; the groups matter only for perturbations that share a target.

**Outer folds.** scikit-learn `KFold(n_splits=3, shuffle=True, random_state=split seed)` over the
groups, for split seeds 0, 1 and 2: nine outer folds per line, named s⟨seed⟩-f⟨fold⟩. Within one split
seed every knockdown is a test knockdown exactly once.

| Line | Test knockdowns per fold |
|---|---|
| K562 | 461 / 461 / 461 |
| RPE1 | 500 / 500 / 499 |
| HepG2 | 447 / 447 / 446 |
| Jurkat | 513 / 512 / 512 |

**Inner folds.** The same `KFold` with 3 folds and the outer split seed, over the outer training
knockdowns. Every setting (embedding variant, post-processing, head, k or α, fusion setting) is chosen
on these; the outer test knockdowns are never used for a choice.

**Which seeds each run has.** Single embeddings and the main fusion runs: seeds 0, 1 and 2.
Leave-one-embedding-out fusion runs: seed 0 only. The DE scores and the
two combined scores exist for seed 0 only for the embeddings and fusions (the three baselines have the
combined scores on all three seeds); see the scores for which metrics each run has on seeds 1-2.

**Shared random numbers.** For each test knockdown and split seed one generator,
`default_rng([split seed, crc32(knockdown name)])`, draws $n$ control indices (uniform, with replacement,
over the 4,000 evaluation controls), then $n$ uniforms $u_{\text{group}}$, then $n$ uniforms $u_{\text{cell}}$,
with $n$ = the knockdown's number of evaluation cells. Every model and embedding uses the same draws (also
in the inner cross-validation), so differences between models do not come from sampling. Other seeds:
the control pairing of the ridge targets (seed 0, once per line) and the PCA bases (randomised SVD,
seed 0).

</details>
