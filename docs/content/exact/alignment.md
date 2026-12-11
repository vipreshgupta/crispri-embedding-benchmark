<details>
<summary>Exact details - how the six alignment measures are computed</summary>

**Which knockdowns.** Per line, the knockdowns whose gene has all nine fusion embeddings (K562 1,156,
RPE1 1,239, HepG2 1,093, Jurkat 1,290). Embedding versus embedding uses the 1,674 genes that have all nine
(the four screens together).

**The real responses** (the delta the scanpy way, as `sc.pp.normalize_total(target_sum=1e4)`,
`sc.pp.log1p` and `sc.get.aggregate`). Each cell $c$ is log-normalised,
$\ell_{cg} = \ln(1 + 10^4\,x_{cg}/N_c)$, with $x_{cg}$ its counts and $N_c$ its total count over all 6,642 genes
(the same normalisation the models see). For each knockdown $p$ the delta $y_{pg} = \bar\ell_{pg} - \bar\ell_{\mathrm{ctrl},g}$ over
the gene panel, where $\bar\ell_p$ is the mean of $\ell$ over **all** the knockdown's cells and
$\bar\ell_{\mathrm{ctrl}}$ the same over all control cells - not only the evaluation cells (K562: a median of
108 cells per compared knockdown and 10,691 control cells, against at most 50 and 4,000). No pseudocount other than
log1p's 1 and no log of a ratio of means (the log-ratio of means, form R2, used until 10 Dec 2026, gives
values that differ by 0.005 in the median and 0.052 at most, held-out CCA moving most, with the same
leader of every measure in every line, among the single embeddings and among all twelve spaces).
The columns of every knocked-down gene are removed; the table is centred over the knockdowns and reduced
to 50 dimensions by PCA (the scores $U_{:50} S_{:50}$).

**The spaces.** The nine embeddings as the fusions see them (z-score, PCA 50, balanced scale, fitted on
these knockdowns), and three fused spaces fitted on the same knockdowns: concatenation + PCA 50, generalised
CCA (with the ridge the line's CCA runs chose most often) and Procrustes onto STRING.

**The measures** (cosine distance $d$ wherever a distance is needed):

- *Shared neighbours* (`embpy.tl.mutual_knn`, $k = 10$): $\frac{1}{n}\sum_i |N_X(i) \cap N_Y(i)| / k$, with
  $N(i)$ the 10 nearest knockdowns of $i$. Chance $10/(n-1)$.
- *TSI* (`embpy.tl.tsi`, exact): over all triplets $(i, j, l)$, the share where both spaces agree on
  whether $j$ or $l$ is closer to the anchor $i$. Chance 0.5.
- *QSI* (`embpy.tl.qsi`, exact): over all pairs of knockdown pairs $\{(i,j), (k,l)\}$, the share where both
  spaces agree on which pair is further apart (computed exactly through a Kendall-tau count). Chance 0.5.
- *Linear CKA* (`embpy.tl.linear_cka`): with column-centred $\tilde X, \tilde Y$,
  $\lVert \tilde Y^\top \tilde X \rVert_F^2 / (\lVert \tilde X^\top \tilde X \rVert_F\, \lVert \tilde Y^\top \tilde Y \rVert_F)$.
- *Procrustes similarity*: $X$ and $Y$ centred and scaled to unit Frobenius norm, then
  $s = \lVert X^\top Y \rVert_*$ (the sum of the singular values); $s = 1$ when the spaces are equal up to
  a rotation, and the residual after the best rotation is $\sqrt{2 - 2s}$.
- *Held-out CCA*: the knockdowns are split at random into two halves (seed 0). On the first half the
  covariances are whitened with $(C + 0.1\,\bar\lambda I)^{-1/2}$ ($\bar\lambda$: mean eigenvalue of $C$) and
  the canonical directions taken from the SVD of $W_X C_{XY} W_Y$; on the second half the correlation of each
  of the top 10 pairs of projections is computed and averaged. Done both ways and averaged.

**Chance levels.** TSI and QSI 0.5 and shared neighbours $k/(n-1)$: the exact expected values when one
space's knockdowns are shuffled. CKA, Procrustes and CCA have no closed form, and their chance depends on
the dimensions and spectrum of the two tables; so each value gets its own: the mean of the same measure
over 50 random shuffles of the response's knockdowns (the same 50 shuffles for every space of a line), and
for a pair of embeddings over 50 shuffles of the second embedding's genes.

**Software.** All six measures are embpy's functions (module `embpy.tl.alignment`), called directly.
Shared neighbours, TSI, QSI and CKA come from embpy's main version. Procrustes similarity (`procrustes_similarity`) and
held-out CCA (`cca_sharing` with 10 components, ridge 0.1, no extra PCA and the two halves above as its two
folds) come from embpy's branch `feat/alignment-sharing`, not yet merged into main. They give the same values
as the NumPy code used before (largest difference 4 × 10⁻¹⁴).

</details>
