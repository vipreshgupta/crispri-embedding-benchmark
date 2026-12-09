<details>
<summary>Exact details - how the differential-expression scores are computed</summary>

**The test** (Cell Eval 2 through pdex, on CPU, for every run). Each cell is scaled to counts per million
over the panel genes. Only genes whose mean in the real control cells is above 5 counts per million are
tested (one gene set for every knockdown and both sides). For knockdown $p$, its real cells are tested
against the real control cells, and its **predicted** cells against the **same real** control cells:
Mann-Whitney U on log(1 + CPM), two-sided, normal approximation with tie and continuity corrections.
p-values are corrected by Benjamini-Hochberg within each knockdown; a gene is significant if the adjusted
p-value is below 0.05 (no fold-change threshold). Log fold change:
$\text{LFC} = \log_2\!\big((\overline{\text{CPM}}_p + 10^{-9}) / (\overline{\text{CPM}}_{\text{ctrl}} + 10^{-9})\big)$.

With $R$ = the genes significant in the real cells, $P$ = those significant in the predicted cells, and
"own" = the knocked-down gene:

- **DE overlap** $= |R \cap \text{top}_{|R|}(P)| / |R|$, where $\text{top}_{|R|}(P)$ are the $|R|$ predicted
  significant genes with the largest $|\text{LFC}|$; 0 if $R$ or $P$ is empty (such knockdowns count in
  the mean). Own gene included.
- **DE direction** = the share of $R$ whose predicted LFC has the same sign as the real one (a missing or
  zero predicted LFC counts as wrong). Own gene included. Only knockdowns with at least 10 genes in $R$
  have a value.
- **DE LFC nMAE** $= \sum |\widehat{\text{LFC}} - \text{LFC}| / \sum |\text{LFC}|$ over $R$ without the own gene;
  only knockdowns with at least 10 such genes. Lower is better.
- **DE Jaccard** $= |R \cap P| / |R \cup P|$, own gene removed from both; 1 when both are empty.
- **Fidelity yield** $= k / \max(n, N)$: $N = |R|$ without the own gene; $n$ = the genes the prediction calls
  significant whose real LFC is defined and non-zero (real significance not required); $k$ = those of the
  $n$ with the right sign.
- **Reach** $= k^*/N$. The genes of $R$ (own gene removed) are ordered by the prediction: called
  significant first, then by predicted adjusted p-value, p-value and $|\text{LFC}|$. $k^*$ is the deepest
  depth at which the share of correct signs is at least 0.9 (the share may dip and recover); 0 if never.

**Seeds.** The DE scores are computed for split seed 0 only. Shift heads emit scaled control cells with
fractional counts, while kNN heads return real cells; this can affect the Wilcoxon test, so head
comparisons on the DE scores are partly confounded by what the heads emit.

</details>
