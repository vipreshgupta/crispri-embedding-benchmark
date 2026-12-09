<details>
<summary>Exact details - how the numbers are aggregated and compared</summary>

**One value per line and split seed.** Within one split seed every knockdown of a line is a test
knockdown exactly once (in one of the three outer folds). A score for a model, line and seed is the mean
over that seed's knockdowns that have a finite value.

**Mean ± SD.** Per line: the mean and the sample standard deviation ($n - 1$) of the per-seed values over
the split seeds (0, 1 and 2; some metrics exist for seed 0 only - the tooltip of every value lists its
seeds). Four-line value: per seed the mean over the lines that have the metric (each line weighs the same;
only seeds present in all of them), then the mean ± SD of those over the seeds. The identity-loss test,
for example, has K562 only.

**Gap closed.** $(\text{model} - \text{Train Mean}) / (\text{Upper Bound} - \text{Train Mean})$, oriented so
that a better model gives a larger number, each value being the line's mean over seeds. Over the lines it
is a ratio of means: the model's, Train Mean's and the Upper Bound's means over the lines where all three
exist go into the same formula (not the mean of the per-line gaps).

**Pooled R²** (Cole et al.). Per outer fold
$1 - \sum_p \mathrm{MSE}_p(\text{model}) / \sum_p \mathrm{MSE}_p(\text{Train Mean})$ over the fold's
knockdowns, with $\mathrm{MSE}_p$ the delta MSE of knockdown $p$ and a knockdown the model lacks counted as
Train Mean; then the mean over the seed's three folds.

**Paired differences with 95% intervals** (the paired-difference tables, e.g. on the
[[page:overview/summary|Summary]]).
Per line, on the knockdowns that both models have and that neither predicted with the Train Mean fallback in
any seed: the mean over knockdowns of value(A) − value(B), each value being the knockdown's mean over
its seeds. The interval is the 2.5th-97.5th percentile of 2,000 bootstrap resamples of the knockdowns
(fixed seed; all metrics of a line share the resamples). Over the four
lines: the mean of the line estimates, with knockdowns resampled within each line. A DE metric that
models have on seed 0 only is compared on seed 0 for both.

**No p-values on this site.** The intervals show the size of a difference and its uncertainty. (The
benchmark's own reports also test each comparison: a two-sided Wilcoxon signed-rank test on the paired
differences averaged within identity groups, with the Benjamini-Hochberg false discovery rate over the
models compared with one reference on one metric; pooled R² is tested there with a paired bootstrap over
the identity groups instead. Those tests are not shown here.)

</details>
