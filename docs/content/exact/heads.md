<details>
<summary>Exact details - baselines, heads, and how a prediction becomes cells</summary>

Every model returns, for a test knockdown with $n$ evaluation cells, $n$ predicted cells built from the
shared random numbers (see splits): control indices $c_1..c_n$ and uniforms $u_{\text{group}}, u_{\text{cell}}$.
A uniform picks item $\min(\lfloor u \cdot N \rfloor, N - 1)$ of $N$ items.

| Model | Predicted cells |
|---|---|
| Train Mean | a training knockdown picked uniformly by $u_{\text{group}}$ (all outer training knockdowns), then one of its evaluation cells by $u_{\text{cell}}$ |
| Perturb Mean | cell $\lfloor u_{\text{cell}} \cdot N \rfloor$ of the pool of all training knockdowns' evaluation cells (a knockdown weighs min(n, 50) / pool size: only those with 30-49 cells weigh less) |
| Control | the $n$ drawn real control cells |
| kNN head | as Train Mean, but among the $k$ nearest covered training knockdowns (nearest first): real cells |
| Ridge head | the drawn control cells' counts multiplied gene by gene by a predicted factor (below) |
| Mean-trained heads (fusion) | the drawn control cells' counts multiplied by $\hat m / m_{\text{ctrl}}$ (below) |

**kNN.** Squared Euclidean distance on the post-processed embedding, stable order over the covered
training knockdowns; $k \in \{1, 2, 3, 5, 10, 20, 50\}$ (at most the number of covered training knockdowns).

**Ridge.** Target: each training knockdown's mean residual $r_p$ in the fold's 50-dimensional cell PCA
space (form R3 of the observed response). Fit: embeddings $E$ and residuals $R$ centred, coefficients from
the SVD of $E$ with shrinkage $s/(s^2 + \alpha)$, the intercept restoring the means;
$\alpha \in \{0.1, 1, 10, 100, 1000, 10000\}$ (for the fusions and the mean-trained ridge
$10^{-4}$ to $10^{4}$, nine values; see the fusion details). Weighting every cell by $1/n_p$ gives exactly this
per-knockdown fit. Prediction: a shift $\hat s$ (50 values) gives the per-gene factor
$\exp(\hat s \cdot P^\top)$, with $P$ the fold's PCA loadings; it multiplies the drawn control cells' raw
counts. The emitted counts are fractional (not rounded), and a gene with zero counts stays zero - the
head works multiplicatively, not additively. When such cells are scored inside the inner
cross-validation, each emitted cell's library is $\max(\text{library} - \text{panel total} + \sum \text{emitted}, 1)$.

**Mean-trained heads** (fusion only). Target: the log-ratio $y_p$ (form R2). Mean-kNN averages the $k$
nearest training knockdowns' $y$; mean-ridge is ridge on $y$; the mean-trained linear head trains the
whole network on $y$. Their settings are chosen by the log-ratio MSE. Emission:
$\hat m = \max\!\big((m_{\text{ctrl}} + 0.1)\, e^{\hat y} - 0.1,\ 0\big)$, scale $= \hat m / m_{\text{ctrl}}$
(0 where $m_{\text{ctrl}} = 0$), cells = drawn control cells × scale - also for mean-kNN, which therefore
emits scaled control cells, not real cells.

**Fallbacks.** A test knockdown without a vector is predicted by Train Mean and flagged. kNN and ridge
fall back to Train Mean when fewer than 3 training knockdowns have a vector.

**Scoring a run.** Per split seed, the three test folds' predictions (every knockdown once) are put
together with the real evaluation controls and scored in one Cell Eval 2 run against the real evaluation
cells.

</details>
