Every number on this site is read from JSON files in `docs/data/`. They are built by the Python scripts in
`build/` from the outputs of the benchmark runs; the browser does no modelling, only averaging over seeds
and lines. The table below (from `manifest.json`) lists every data file, its size and the script that
wrote it; the date of the build is in the manifest.

> **Reproducibility at a glance**
>
> - **Data**: the Replogle–Nadig genome-scale CRISPRi Perturb-seq screens of essential genes in K562,
>   RPE1, HepG2 and Jurkat (Replogle et al., Cell 2022: K562, RPE1; Nadig et al., Nature Genetics 2025:
>   HepG2, Jurkat). The gene embeddings come from
>   their public sources (STRING via the SPACE project, GenePT, DepMap CRISPR gene effect, PoPS, ESM2,
>   HyenaDNA and the others; source and version on each model card,
>   [[page:setup/embeddings|The 20 embeddings]]).
> - **Evaluation**: Cell Eval 2, version 0.22.0 (metrics, data ceiling and combined scores).
> - **Splits**: 3 random seeds (0, 1, 2), each with 3 outer and 3 inner folds.
> - **Build date**: see the footer of every page (from `docs/data/manifest.json`).
> - **Rebuild**: `python build/build_data.py` from the repository root, in an environment with embpy,
>   the benchmark code and Cell Eval 2 (commands below).
> - **Check**: `python tests/check_data.py` recomputes a sample of about 300 numbers straight from the
>   result files with independent code and compares them with the site's data files; the last check
>   found no mismatches.

## Inputs

Paths are relative to the results folder of the benchmark. `<line>` is a cell line's folder
(`replogle_nadig_k562`, `replogle_nadig_rpe1`, `replogle_nadig_hepg2`, `replogle_nadig_jurkat`).

| Input | What it holds | Used for |
|---|---|---|
| `<line>/singlecell/` (`cells.h5ad`, `means.npz`, `report.json`, `qc.csv`) | the prepared Perturb-seq data: evaluation cells, pseudobulks and cell counts per knockdown, the gene panel and how it was built | data numbers, responses, alignment |
| `<line>/cell_benchmark/stats/selected.parquet` | per knockdown and seed, the Cell Eval 2 metrics of every single-embedding set after the inner-CV selection, including Best single and the random embeddings | single-embedding scores and per-knockdown values |
| `<line>/cell_benchmark/stats/baselines.parquet` | the same for Train Mean, Perturb Mean and the control cells | baselines; reference for pooled R² and the combined scores |
| `<line>/cell_benchmark/stats/best_single.csv`, `nested_model_choice.csv`, `inner_energy.parquet`; `<line>/cell_benchmark/<embedding>/selection.parquet`; `<line>/cell_benchmark/manifest.jsonl` | what each embedding and Best single chose in each fold, with the inner energy distances | chosen settings |
| `<line>/fusion_benchmark/<run>/selected/s<seed>/metrics.parquet` | per knockdown, the Cell Eval 2 metrics of a fusion or control run for one split seed | fusion scores and per-knockdown values |
| `<line>/fusion_benchmark/<run>/selected/s<seed>/choices.jsonl` | per fold, the chosen candidate, head parameter, epochs and learned per-embedding weights | fusion settings, attention weights |
| `replogle_nadig/embeddings/*.parquet` | the gene embedding tables (one per embedding and variant) | UMAPs, neighbours, alignment, DepMap analysis |
| `alignment_response.csv`, `alignment_views.csv` | the alignment analysis: each space against the real responses, and embedding against embedding | alignment pages |
| `counts/k562.h5ad`, `rpe1.h5ad`, `hepg2.h5ad`, `jurkat.h5ad` | the raw counts of every cell of the four screens | the real response of the alignment pages (the delta over all cells), response maps and strength |

The local locations of these inputs - the results folder, the embeddings folder, the folder of the raw
counts and the folder of the alignment analysis - are set in `build/paths.local.yaml` (not part of the
repository; copy `build/paths.example.yaml`).

## Data files and the scripts that build them

| File | Built by | Contents |
|---|---|---|
| `scores.json` | `build/sources/scores.py` | one value per model, cell line, split seed and metric (mean over the knockdowns), pooled R², normalised error, the combined scores and the Upper Bound |
| `knockdowns/<line>.json`, `index.json` | `build/sources/knockdowns.py` | one value per knockdown, model and metric (mean over the seeds that have it); the gene search index |
| `settings.json` | `build/sources/settings.py` | head, parameter, variant and preprocessing chosen in every fold; fusion choices |
| `attention.json` | `build/sources/attention.py` | learned per-embedding weights and training epochs of the fusion networks |
| `dataset.json` | `build/sources/dataset.py` | knockdowns, cells and genes of each line, and their overlap |
| `alignment.json` | `build/sources/alignment.py` | alignment measures of every space with the real responses, and between embeddings, with chance levels |
| `depmap_strength.json` | `build/sources/depmap_strength.py` | DepMap gene effect against response strength, and how well each embedding predicts response strength |
| `spaces/<line>.json` | `build/sources/spaces.py` | UMAP positions, nearest neighbours, response groups and strength of every knockdown in every space |
| (cache) `build/cache/ceiling/` | `build/sources/ceiling.py` | Cell Eval 2's data ceiling per line and half-split seed, read by `scores.py` for the Upper Bound |
| (cache) `build/cache/delta/` | `build/delta.py` | the real response of every knockdown (the delta over all its cells and all control cells), checked against `means.npz`, read by `spaces.py` and `depmap_strength.py` |
| `manifest.json` | `build/build_data.py` | build time, files and sizes, a description of every source |

## Software

- **Cell Eval 2, version 0.22.0** (the version pinned for the benchmark): the per-knockdown metrics
  (`compute_metrics`, default v2 configuration), the data ceiling (`ceiling.compute_ceiling`), the VCC
  score (`compat.score_agg_metrics` on the `vcc` profile) and the Cell Eval 2 score
  (`score.score_metrics` on `competition.competition_members()`), both on aggregates from
  `run.aggregate_metrics_wide`.
- **embpy**: the alignment measures `embpy.tl.mutual_knn`, `embpy.tl.tsi`, `embpy.tl.qsi` and
  `embpy.tl.linear_cka` (module `embpy.tl.alignment`), and `procrustes_similarity` and `cca_sharing` from
  embpy's branch `feat/alignment-sharing` (not yet merged into main); `embpy.tl.compute_umap` and
  `embpy.tl.nearest_neighbors_table` for the UMAP explorer; the split scheme of `embpy.tl.benchmark`.
- **The lab's benchmark code** (`embpy_repro`): the prediction pipeline, the fusion methods
  (`embpy_repro.genetic.fusion`: `views.build_viewset` for the embedding preprocessing, `fusers` for the
  fused spaces), the targets of the mean-trained heads (`embpy_repro.genetic.emission.log_ratio_targets`)
  and the reader, cell table and per-cell normalisation behind the real responses of the alignment pages
  (`embpy_repro.datasets.prepare`: `RawH5ad`, `build_cell_table`, `normalise_block`).
- NumPy, SciPy, pandas and scikit-learn for the rest; the site itself uses Plotly, KaTeX, marked,
  DOMPurify and js-yaml, bundled in `docs/assets/vendor/`.

## Rebuilding and checking

From the repository root, in a Python environment with embpy, the benchmark code and Cell Eval 2:

```bash
python build/build_data.py              # every light source, then manifest.json
python build/build_data.py --heavy      # also the Cell Eval 2 ceiling and the UMAP spaces (slow)
python tests/check_data.py              # recompute a sample of numbers independently and compare
```

How to add results or pages: [[page:reference/update|Updating this site]].
