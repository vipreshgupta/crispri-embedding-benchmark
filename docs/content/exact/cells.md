<details>
<summary>Exact details - which cells are used</summary>

**Source.** The Arc Institute's combined Replogle–Nadig file: 643,413 cells × 6,642 genes, stored
log-normalised (log(1 + counts scaled to 10,000 per cell)). Knockdown label: the targeted gene's symbol;
batch: the GEM group; control label: "non-targeting". All four lines share the same 6,642 genes.

**Counts recovered from the stored values.** Per cell, counts = round(expm1(x) / the cell's smallest
non-zero expm1(x)). Two checks per line: every value lies within 0.05 of an integer (the largest deviation
is 0.0006-0.0013), and the recovered total is 50-100% of the screen's UMI count (median 92.7% K562, 86.4%
RPE1, 84.5% HepG2, 90.3% Jurkat - the file holds 6,642 genes, not the whole transcriptome). A cell's
**library** below always means its total over these 6,642 genes.

**Guides.** Each cell carries one dual-sgRNA construct: two guides against the same gene. A knockdown
pools every guide pair of its gene (15, 38, 37 and 31 knockdowns in K562, RPE1, HepG2 and Jurkat have more
than one pair).

**Knockdowns kept.** Every knockdown whose label parses and that has at least 20 cells. None was
excluded: the smallest has 30 cells.

**Evaluation cells.** One random generator per line (seed 0) draws, in this order: 2,000 cells for the
count check; then, for each knockdown in turn, min(50, n) of its n cells without replacement; then 4,000
control cells. A knockdown with fewer than 50 cells keeps all of them. These evaluation cells are what
every model is trained on and scored against.

| Line | Knockdowns | All cells | Control cells | Evaluation cells | Knockdowns with < 50 cells |
|---|---|---|---|---|---|
| K562 | 1,383 | 188,590 | 10,691 | 71,875 | 127 |
| RPE1 | 1,499 | 173,737 | 11,485 | 75,478 | 338 |
| HepG2 | 1,340 | 96,616 | 4,976 | 64,446 | 579 |
| Jurkat | 1,537 | 184,470 | 12,013 | 78,749 | 215 |

(Evaluation cells = the knockdowns' evaluation cells + 4,000 controls.) The mean-trained fusion heads
(form R2 of the observed response) use the evaluation cells too (since 11 Dec 2026; before, all cells). The
alignment analysis, the response maps and the response strength (form R5) instead use **all** of each
knockdown's cells and **all** control cells.

</details>
