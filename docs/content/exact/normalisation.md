<details>
<summary>Exact details - normalisation and the gene panel</summary>

**What the models see.** Each cell as $\log\!\big(1 + 10^4 \cdot \text{counts} / \text{library}\big)$, with the
library = the cell's total count over all 6,642 genes (not only the panel).

**Gene panel.** The 2,000 highly variable genes (scanpy, Seurat flavour) found on log(1 + counts per 10,000)
of 50,000 cells drawn at random (seed 1) from all cells of the line, controls and test knockdowns
included (once per line, before any split; scanpy's `highly_variable_genes` without a batch key); plus every
knocked-down gene that is among the 6,642 measured genes; kept in the file's gene order.

| Line | Panel genes | Targeted genes in the panel | Added beyond the 2,000 | Knockdowns whose gene is not measured |
|---|---|---|---|---|
| K562 | 3,075 | 1,314 | 1,075 | 69 |
| RPE1 | 3,100 | 1,453 | 1,100 | 46 |
| HepG2 | 3,003 | 1,253 | 1,003 | 87 |
| Jurkat | 3,175 | 1,439 | 1,175 | 98 |

Across the lines the panels' union has 4,579 genes and their intersection 1,537; every one of the 6,642
genes is measured in all four lines. A knockdown whose gene is not measured has no own-gene column, so
nothing is removed for it below.

**Three different totals.** The scores do not reuse the models' normalisation:

| Where | Normalised by |
|---|---|
| Models (input cells, PCA spaces) | each cell's total over the 6,642 genes, scaled to 10,000 |
| Cell Eval 2 pseudobulks (all scores except DE) | the group's summed counts over the panel genes, scaled to 50,000 |
| Cell Eval 2 DE tests | each cell's total over the panel genes, scaled to 10⁶ (CPM) |

**Means of the mean-trained heads.** For the log-ratio response (form R2): per knockdown, the mean over its
evaluation cells of $10^4 \cdot \text{counts} / \text{library}$ on the panel genes, without a log; the control
row is the mean over the 4,000 evaluation controls. Until 11 Dec 2026 these were the means file's, over
**all** cells and all control cells (for example 10,691 in K562).

</details>
