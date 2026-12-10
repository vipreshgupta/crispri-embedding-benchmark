<details>
<summary>Exact details - the observed (real) response, in its five forms</summary>

A knockdown's real response appears in five forms. The scores compare predictions in form R1; the heads
are trained on R3 (cell-level heads) or R2 (mean-trained heads); the alignment pages use R5.

**R1 - Cell Eval 2's change (every score except DE).** For a group of cells (one knockdown's evaluation
cells, or the 4,000 evaluation controls) let $P_g$ be the counts of panel gene $g$ summed over the group.
Its pseudobulk is $\mu_g = \ln\!\big(1 + 5 \cdot 10^4 \, P_g / \textstyle\sum_{g'} P_{g'}\big)$, the sum running over the
panel genes. The change of knockdown $p$ is $\delta_p = \mu_p - \mu_{\text{ctrl}}$; for a prediction,
$\hat\delta_p = \hat\mu_p - \mu_{\text{ctrl}}$ with $\hat\mu_p$ from the predicted cells. Both use the **real**
evaluation controls. Used by pds, delta Pearson and the error scores. The DE scores run their own test on
the cells (see the differential-expression scores).

**R2 - log-ratio of means.** $y_{pg} = \ln\!\big((m_{pg} + 0.1) / (m_{\text{ctrl},g} + 0.1)\big)$, with $m_p$
the mean over **all** the knockdown's cells of counts per 10,000 (6,642-gene library) and $m_{\text{ctrl}}$
the same over all control cells (the means file, under normalisation). Used by the mean-trained fusion
heads. The alignment pages used it until 10 Dec 2026; they now use R5.

**R3 - mean residual in the fold's cell space (training target of ridge and the learned fusions).**
$r_p = \frac{1}{n_p} \sum_i \big(z_i - z_{\text{pair}(i)}\big)$ over the knockdown's evaluation cells $i$, where
$z$ are a cell's coordinates in the fold's 50-dimensional PCA basis of log(1 + counts per 10,000), fitted on
the control and training evaluation cells (randomised SVD, seed 0), and pair$(i)$ is a random evaluation
control from the same GEM group (any control if the group has none), drawn once per line (seed 0). One row
per training knockdown.

**R4 - cell-free view (a diagnostic, not shown on this site).** $R_p = b(S_p) - b(S_{\text{ctrl}})$,
with $S_p$ the counts summed over the knockdown's evaluation cells, $S_{\text{ctrl}}$ the same over all
evaluation controls and $b(s) = \ln(1 + 5 \cdot 10^4 \, s / \textstyle\sum s)$: the space of R1, but
predicted directly, without drawing cells.

**R5 - the delta the scanpy way (alignment pages).** Each cell is log-normalised,
$\ell_{cg} = \ln(1 + 10^4\,x_{cg}/N_c)$ with $N_c$ its total count over all 6,642 genes, and
$y_{pg} = \bar\ell_{pg} - \bar\ell_{\text{ctrl},g}$ with $\bar\ell_p$ the mean over **all** the knockdown's cells
and $\bar\ell_{\text{ctrl}}$ the same over all control cells, over the panel (as `sc.pp.normalize_total`,
`sc.pp.log1p` and `sc.get.aggregate`; the same cells as R2, no pseudocount other than log1p's 1). Used by
the alignment analysis and the response maps (the knocked-down genes' own columns removed, centred, top 50
principal components) and by the response strength (the length of $y_p$ over the panel, the same columns removed, not
centred).

**Not used for choosing settings.** The inner cross-validation compares predicted and real **cells** by the
energy distance (see choosing settings), not any of these five forms.

</details>
