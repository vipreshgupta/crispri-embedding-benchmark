<details>
<summary>Exact details - software, machines, and what comes from embpy</summary>

**Versions.** Python 3.12, NumPy 2.5.4, SciPy 1.18.1, scikit-learn 1.9.1, scanpy 1.12.5, pandas 3.1.1,
anndata 0.13.4, PyTorch 2.15.0 (CPU), transformers 5.22.2, Cell Eval 2 0.22.0 (a pinned commit), pdex
0.3.0, numba 0.68.1, numba-mwu 0.2.0, embpy 0.1.2 (development version). The cluster environment is pinned
to the same versions.

**Machines.** The cells were prepared and the embeddings computed on a laptop. Most fusion runs ran on a
CPU cluster on the same prepared cells (identical data fingerprints); the attention-kNN fusion and the
fusion runs redone on 11 Dec 2026 (the ridge and mean-trained heads) ran on the laptop with the cluster's
settings. Cell Eval 2's DE tests
ran through pdex on CPU everywhere.

**What comes from embpy.**

| Step | embpy code |
|---|---|
| Static embedding tables | embpy's static embedding store over its Hugging Face dataset |
| BERT, MiniLM, ESM2 and HyenaDNA embeddings | embpy's model wrappers; gene texts from its gene resolver (MyGene.info), proteins from its protein resolver (MyGene.info, UniProt) |
| Shared neighbours, TSI, QSI, linear CKA | `embpy.tl.alignment` (embpy main) |
| Procrustes similarity, held-out CCA | `procrustes_similarity`, `cca_sharing` (embpy branch `feat/alignment-sharing`) |
| UMAP and nearest genes (Explore) | `embpy.tl.compute_umap`, `embpy.tl.nearest_neighbors_table` |
| Outer and inner folds | the scheme of `embpy.tl.benchmark` (same folds) |

**The benchmark's own code, and why.**

- *Cells and the observed response*: embpy's `preprocess_counts` normalises over the genes it is given
  (here the panel), while the benchmark divides by each cell's total over all 6,642 genes; embpy has no
  log-ratio of means. DNA sequences come from the benchmark's reader of the Ensembl genome.
- *Fusion*: embpy's fusion operators keep only the genes that have every embedding (16-18% of the
  knockdowns lack at least one of the nine), use randomised solvers for PCA and generalised CCA at these
  sizes, and return float32. Stacking with non-negative least squares and the attention network have no
  embpy counterpart. Every fusion therefore uses the benchmark's code.
- *Heads, cells and selection*: embpy's benchmark uses the same scikit-learn kNN and ridge estimators on
  mean targets, but it does not emit cells or choose settings by the energy distance.
- *Scores*: Cell Eval 2 (embpy wraps the earlier cell-eval).
- *Statistics*: embpy has no paired bootstrap, signed-rank test or false-discovery correction across
  comparisons.

</details>
