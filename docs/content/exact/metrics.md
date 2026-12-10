<details>
<summary>Exact details - the definition of every score</summary>

**The run.** Cell Eval 2 version 0.22.0 (a pinned commit) with its default (version 2) settings, except:
the knockdown column, the control label, fractional predicted counts allowed, all CPU threads, and a
cache of the real side. All scores except DE live in the space of form R1 of the observed response:
pseudobulk $\mu$ and change $\delta = \mu - \mu_{\text{ctrl}}$, the real controls on both sides.

**Genes.** Delta and expression errors: every panel gene, the knockdown's own gene included. pds: the panel
minus every gene that is knocked down in the line (K562 1,761, RPE1 1,647, HepG2 1,750, Jurkat 1,736
genes left). Unbiased expression errors: the own gene is left out of the squared distance only. DE: the
genes with a control mean above 5 counts per million (see the DE details).

**Errors** (per knockdown $p$, over the panel genes $g$): expression MAE
$= \operatorname{mean}_g |\hat\mu_{pg} - \mu_{pg}|$, expression MSE $= \operatorname{mean}_g (\hat\mu_{pg} - \mu_{pg})^2$;
delta MAE and delta MSE are the same on $\hat\delta - \delta$ and, because both sides use the real control,
equal the expression errors.

**Delta Pearson** $=$ Pearson correlation of $\hat\delta_p$ and $\delta_p$ over the panel genes. No value
when the real change is constant, not finite or has fewer than 2 genes; a constant or missing predicted
change scores −1.

**pds** (perturbation discrimination). The predicted change $\hat\delta_p$ is compared with the real change
$\delta_j$ of every knockdown $j$ of the line (all $N$): distance $d_j$ = cosine distance $1 - \cos$ (clipped
to [0, 2]), L1 (a sum) or L2 (Euclidean). With the midrank $r = \#\{d_j < d_p\} + (\#\{d_j = d_p\} - 1)/2$,
$\text{pds} = 1 - r/(N - 1)$: 1 when the knockdown's own real change is the closest, 0.5 on average for a
prediction that is the same for every knockdown.

**Normalised error.** First a noise estimate $\hat C$ for each pseudobulk (delete-one jackknife over its
cells, summed over the genes; 0 for fewer than 2 cells). Then, on the genes $G_p$ (own gene left out):
capped unbiased error
$= \big[\sum_{G_p} (\hat\mu - \mu)^2 - \rho \min(\hat C_{\text{pred}}, \hat C_{\text{real}}) - \hat C_{\text{real}}\big] / |G_p|$,
with $\rho \le 1$ a budget set by the prediction's own spread across knockdowns; and the real distance to
control $= \big[\sum_{G_p} (\mu - \mu_{\text{ctrl}})^2 - \hat C_{\text{real}} - \hat C_{\text{ctrl}}\big] / |G_p|$.
Normalised error $= \sum_p$ capped error $/ \sum_p$ distance, over the knockdowns where both exist - a ratio
of sums, not a mean of ratios.

**Computed by this site from the per-knockdown values.**

- *Value of a run*: per model, line and split seed, the mean over the knockdowns with a finite value.
- *Pooled R² (Cole et al.)*: per outer fold
  $1 - \sum_p \text{delta MSE}_p(\text{model}) / \sum_p \text{delta MSE}_p(\text{Train Mean})$, a knockdown the
  model lacks counted as Train Mean; then the mean over the seed's three folds.
- *VCC score*: Cell Eval 2's `vcc` profile on expression MAE, pds L1 and DE overlap. Each member against
  Train Mean $b$ of the same line and seed: $1 - u/b$ for an error, $(u - b)/(1 - b)$ otherwise; a missing
  score counts 0, negative scores are set to 0; then the mean of the three. Not the challenge's own numbers
  (the challenge was scored with the earlier cell-eval conventions).
- *Cell Eval 2 score*: Cell Eval 2's `score_metrics` against Train Mean on pds cosine, normalised error,
  DE LFC nMAE, fidelity yield, reach and DE Jaccard. pds, yield, reach and Jaccard: $(u - b)/(1 - b)$,
  not cut at 0; LFC nMAE: $1 - u/b$, at least −6; normalised error: $1 - u/b$ kept within [0, 1]. Then the
  mean of the six. No Box-Cox step acts on any member.
- The two combined scores exist only where every member exists: for the embeddings and fusions on seed 0
  only, for the three baselines on all three seeds.

**Which seeds have which scores.** Seed 0: all 18 Cell Eval 2 scores (the fusion control runs: the 12
non-DE scores). Seeds 1 and 2: the single embeddings and the attention-kNN and identity-loss fusions
have 6 (pds cosine, delta Pearson, delta MSE, delta MAE, expression MAE, expression MSE); the other
fusion runs have the 12 non-DE scores. Every value's tooltip lists its seeds.

</details>
