"""Upper Bound rows: Cell Eval 2's data ceiling of every cell line -> build/cache/ceiling/.

``cell_eval2.ceiling.compute_ceiling`` estimates, from the REAL data only, how high any model could score:
each knockdown's cells (and the control cells) are split into two disjoint halves, one half is scored as
the "prediction" of the other with the benchmark's own Cell Eval 2 configuration, and each metric's mean
is corrected from half depth to full depth with the Spearman-Brown formula r' = 2r / (1 + r). It is defined
for Cell Eval 2's verified reliability metrics (pds cosine / L1 / L2, delta Pearson, DE overlap, DE
direction, ...); every other metric gets no ceiling (NaN).

One run per line and split seed (``ceiling_seeds`` in build/config.yaml); the per-knockdown self-split
scores and the corrected aggregate are cached as
``build/cache/ceiling/<line>_s<seed>_results.parquet`` and ``<line>_s<seed>_agg.csv``.
``build/sources/scores.py`` turns them into the ``upper_bound`` rows of docs/data/scores.json.

Heavy (loads the line's single cells and runs the DE tests on both halves): run one line at a time.
Run: ``python -m build.sources.ceiling [line ...]`` from the repository root (embpy environment).
"""
from __future__ import annotations

import sys
import time

import pandas as pd

from build import common

OUT = common.CACHE / "ceiling"


def run_line(line: dict, seeds: list[int], threads: int) -> None:
    from cell_eval2.ceiling import compute_ceiling

    from embpy_repro.config import load_profile
    from embpy_repro.datasets.spec import load_dataset_spec
    from embpy_repro.genetic.evaluate import cell_eval2_config
    from embpy_repro.genetic.settings import load_genetic_settings
    from embpy_repro.genetic.singlecell import load_singlecell

    profile = load_profile(None)
    spec = load_dataset_spec(line["folder"], profile)
    data = load_singlecell(spec, profile)
    settings = load_genetic_settings(profile)
    ce = settings.benchmark.cell_eval2
    metrics = list(dict.fromkeys([*ce.metrics, *ce.de_metrics]))
    cfg = cell_eval2_config(metrics, control=data.control_label, num_threads=threads)
    label_of = dict(zip(data.cells.obs["target"].astype(str), data.cells.obs["perturbation"].astype(str)))
    OUT.mkdir(parents=True, exist_ok=True)
    for seed in seeds:
        agg_path = OUT / f"{line['id']}_s{seed}_agg.csv"
        if agg_path.is_file():
            print(f"{line['id']} seed {seed}: cached", flush=True)
            continue
        t0 = time.time()
        results, agg = compute_ceiling(data.cells, config=cfg, seed=seed)
        res = results.to_pandas()
        if "perturbation" in res:
            res["perturbation"] = [label_of.get(str(p), str(p)) for p in res["perturbation"]]
        res.to_parquet(OUT / f"{line['id']}_s{seed}_results.parquet", index=False)
        agg.to_pandas().to_csv(agg_path, index=False)
        print(f"{line['id']} seed {seed}: done in {time.time() - t0:.0f}s", flush=True)


def build(only: list[str] | None = None) -> None:
    common.setup_embpy_env()
    cfg = common.config()
    for line in common.lines():
        if only and line["id"] not in only:
            continue
        run_line(line, list(cfg["ceiling_seeds"]), int(cfg.get("ceiling_threads", 4)))


if __name__ == "__main__":
    build(sys.argv[1:] or None)
