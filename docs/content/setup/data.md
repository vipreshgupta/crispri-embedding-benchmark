## Four CRISPRi screens

The data are the Replogle–Nadig genome-scale CRISPRi Perturb-seq screens of **essential genes** in four
human cell lines:

- [[line:k562]] - a leukaemia cell line;
- [[line:rpe1]] - retinal pigment epithelium;
- [[line:hepg2]] - a liver cell line;
- [[line:jurkat]] - a T-cell line.

In each screen, every cell carries one guide construct - two guide RNAs against the same gene - that knocks
down that gene, and its transcriptome is measured by single-cell RNA sequencing. Cells with non-targeting
guides are the **control cells**. K562 has 1,383 benchmarked knockdowns; the table below gives the numbers
for every line - all cells of the screen, and the evaluation subsample described next.

## What is kept

- **Cells.** Up to 50 cells per knockdown (a seeded random subsample) and 4,000 control cells per line.
  Every benchmarked knockdown has at least 30 cells.
- **Genes.** The gene panel of a line is its 2,000 most variable genes plus every knocked-down gene that
  the screen measures - about 3,000 genes per line.
- **Expression.** The source file stores the 6,642 measured genes of every cell as log-normalised values,
  from which the integer counts are recovered. The models work on log-normalised expression: counts per
  10,000 of the cell's total over these 6,642 genes, then log(1 + x). Cell Eval 2 builds its own
  pseudobulks from the counts, normalised over the panel genes (see [[page:setup/metrics|Metrics]]).

## How the four lines overlap

All four screens measure the same 6,642 genes. The panels of the four lines together contain 4,579 genes;
1,537 are in all four panels. Of the knockdowns, 638 appear in all four lines, 710 in three, 402 in two and
273 in one. Outside the S1 tab each line is benchmarked on its own (unseen knockdown, seen cell line). The
overlap is what the setting S1 uses, which transfers knockdowns between lines
([[page:s1/summary|S1 · unseen line]]).

## Words used for the data

- **Knockdown**: one perturbed gene in one cell line, with all its cells.
- **Pseudobulk**: the cells of one knockdown pooled into a single expression profile - their counts
  summed, scaled to a fixed total and log-transformed; in effect their mean expression, with cells
  weighted by their total counts.
- **Change** (or response): the knockdown's pseudobulk minus the control pseudobulk.

More terms in the [[page:reference/glossary|Glossary]].
