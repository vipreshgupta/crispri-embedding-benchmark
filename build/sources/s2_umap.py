"""S2 UMAPs -> docs/data/s2/umap_<line>.json (marked heavy: it needs the result files, not only docs/data).

One map per cell line: every benchmarked knockdown of the line as a point, laid out by its measured
expression change (log of the knockdown's mean expression over the line's own control mean, the per-line rows
of ``embpy_repro.genetic.crossline`` - the same measured changes the S1 maps are built from, so an S1 and an
S2 map are directly comparable). The knocked-down genes themselves are left out of the genes (as PDS leaves
them out), so the knockdown of a gene does not pull its own points together through that gene's drop.

Map: PCA to 50 components without centring (scikit-learn ``TruncatedSVD``, what scanpy's ``pp.pca`` runs with
``zero_center=False``), then UMAP with 15 neighbours by cosine (umap-learn, random state 0) - the ``Map`` of
``build.sources.s1_umap``, unchanged.

S2 hides a knockdown, not a line, so there is nothing to place on the map that is not already on it: the
predictions of S2 are cells, scored by the energy distance in each fold's own basis, and the run does not keep
them. What the maps carry instead is what the run *did* keep per knockdown:

* which outer fold held each knockdown out, under each of the three split seeds (the split);
* the score of each method on each knockdown (``docs/data/knockdowns/<line>.json``, written by
  build/sources/knockdowns.py from the per-knockdown metrics tables of the run) - so the map shows *where* a
  method is right and where it is wrong, and the methods can be compared point by point.

No number is recomputed here: the scores are copied from ``knockdowns/<line>.json`` and tests/check_data.py
reads them back from that file. Only the two map coordinates and the size of each change are new.

Run from the repository root (embpy environment): ``python -m build.sources.s2_umap [line ...]`` with the
lines ``k562``, ``rpe1``, ``hepg2``, ``jurkat``; no line = all four.
"""
from __future__ import annotations

import sys
import time

import numpy as np

from build import common
from build.sources.s1_umap import N_NEIGHBOURS, N_PCS, SEED, Map, _rows
from build.sources.s2 import METRIC_LABEL

#: the methods offered on the scored map: (the set of knockdowns/<line>.json, the unit of s2/scores.json).
#: The labels are not written here - they are read from the S2 index, so the picker, the heatmaps and the
#: details of a method always say the same thing.
METHODS = [
    ("train_mean", "train_mean"),
    ("string_functional", "single__string_functional"),
    ("depmap_1178", "single__depmap_1178"),
    ("genept_scaled", "single__genept_scaled"),
    ("hyenadna", "single__hyenadna"),
    ("fusion_concat_knn", "fusion_knn__concat"),
    ("fusion_attention_knn", "fusion_knn__attention"),
    ("fusion_attention_linear", "fusion_head__attention"),
    ("best_single", "best_single"),
]
#: metrics offered as the colouring (per-knockdown columns; no MSE: nothing on the site is chosen by it)
METRICS = ["pds_cosine", "delta_pearson", "pds_l1", "de_wilcoxon_overlap"]


class Crossline:
    """The measured change of every knockdown of every line, and each line's gene panel."""

    def __init__(self) -> None:
        common.setup_embpy_env()
        from embpy_repro.config import load_profile
        from embpy_repro.genetic import crossline as xl

        t0 = time.time()
        self.cfg = xl.load_s1_config()
        self.cl = xl.load_crossline(load_profile(None), self.cfg.lines)
        print(f"  measured changes loaded in {time.time() - t0:.0f}s: {len(self.cl.pert)} (line, knockdown) "
              f"rows over {len(self.cl.genes)} union genes", flush=True)


def _metric_meta() -> list[dict]:
    """The offered metrics with the labels, direction and chance level the rest of the site uses."""
    by_id = {m["id"]: m for m in common.metrics()["metrics"]}
    out = []
    for mid in METRICS:
        m = by_id[mid]
        out.append({"id": mid, "label": METRIC_LABEL[mid], "digits": int(m.get("digits", 3)),
                    "higher": m.get("direction", "higher") == "higher", "chance": m.get("chance"),
                    "source": m.get("source")})
    return out


def _methods(kd: dict, metrics: list[dict]) -> list[dict]:
    """The offered methods with their per-knockdown values, copied from knockdowns/<line>.json."""
    n = len(kd["genes"])
    index = {g: i for i, g in enumerate(kd["genes"])}
    fallback = kd.get("fallback", {})
    label_of = {u["id"]: u["label"] for u in common.read_json("s2/scores.json")["units"]}
    out = []
    for run, unit in METHODS:
        label = label_of.get(unit)
        if label is None:
            raise KeyError(f"{unit} is not a unit of docs/data/s2/scores.json (run build.sources.s2 first)")
        values = kd["values"].get(run)
        if values is None:  # a run that did not happen in this line: the picker simply does not offer it
            print(f"    WARNING: no per-knockdown values for {run}; left off the map", flush=True)
            continue
        seeds = kd.get("seeds", {}).get(run, {})
        vals, have = {}, []
        for m in metrics:
            col = values.get(m["id"])
            if col is None or len(col) != n:
                continue
            vals[m["id"]] = col
            have.append({"metric": m["id"], "seeds": seeds.get(m["id"], []),
                         "scored": int(sum(v is not None for v in col))})
        fb = sorted(index[g] for g in fallback.get(run, {}) if g in index)
        out.append({"unit": unit, "run": run, "label": label, "values": vals, "metrics": have,
                    "fallback": fb})
    return out


def build_line(x: Crossline, line: dict) -> dict:
    cl = x.cl
    lid = line["id"]
    kd = common.read_json(f"knockdowns/{lid}.json")
    perts = list(kd["genes"])
    panel = set(cl.panels[lid])
    targets = set(perts)
    genes = [g for g in cl.genes if g in panel and g not in targets]
    cols = cl.cols(genes)
    X = np.asarray(cl.Y[_rows(cl, lid, perts)][:, cols], dtype=np.float64)

    t0 = time.time()
    mp = Map(X)
    xy = mp.xy
    nbs = mp.neighbours()
    k_nb = int(nbs.shape[1])
    size = np.sqrt(np.mean(X ** 2, axis=1))

    # the split: the outer test fold of every knockdown under each split seed, from the run's own fold ids
    fold_ids = [kd["folds"][g] for g in perts]
    pairs = [{int(f[1:].split("-f")[0]): int(f.split("-f")[1]) for f in ids} for ids in fold_ids]
    seeds = sorted({s for p in pairs for s in p})
    n_folds = 1 + max(f for p in pairs for f in p.values())
    if any(sorted(p) != seeds for p in pairs):
        raise ValueError(f"{lid}: a knockdown is not held out once under every split seed")
    folds = [[p[s] for p in pairs] for s in seeds]
    same_fold = [[int(np.sum(np.asarray(f)[nb] == f[i])) for i, nb in enumerate(nbs)] for f in folds]

    metrics = _metric_meta()
    methods = _methods(kd, metrics)
    out = {
        "schema": 1,
        "line": lid,
        "perts": perts,
        "x": xy[:, 0], "y": xy[:, 1],
        "size": size,
        "cells": kd["cells"],
        "n_genes_used": len(genes),
        "seeds": seeds, "n_folds": n_folds,
        "folds": folds,
        "same_fold": same_fold,
        "n_neighbours": k_nb,
        "metrics": metrics,
        "methods": methods,
        "summary": {
            "n_points": len(perts),
            "mean_same_fold_share": float(np.mean(np.asarray(same_fold[0]) / k_nb)),
            "chance_same_fold_share": 1.0 / n_folds,
            "median_size": float(np.median(size)),
        },
        "method": {
            "data": f"Measured change of each of the {len(perts):,} benchmarked knockdowns of the line (log of "
                    f"the knockdown's mean expression over the line's control mean) over the "
                    f"{len(genes):,} genes of its panel; the knocked-down genes themselves are left out.",
            "map": f"PCA to {N_PCS} components without centring, then UMAP with {N_NEIGHBOURS} neighbours by "
                   f"cosine (scikit-learn TruncatedSVD, umap-learn; random state {SEED}). The same recipe as "
                   "the S1 maps, so the two read alike. One point is one knockdown.",
            "folds": f"The split: which of the {n_folds} outer folds held the knockdown out, under each of the "
                     f"{len(seeds)} split seeds. A fold's knockdowns are drawn at random, so they are spread "
                     "over the whole map - the map itself is never used to split.",
            "scores": "The colour is the knockdown's own score, the mean over the split seeds that scored it "
                      "(docs/data/knockdowns/<line>.json, the per-knockdown metrics tables of the run). Every "
                      "knockdown is scored in the one fold that held it out, so no score on the map comes from "
                      "a knockdown the method had seen.",
            "fallback": "Marked points are knockdowns the embedding does not cover: the run predicts the "
                        "training average for them, and the row counts as that in every aggregate.",
        },
    }
    print(f"  umap_{lid}: {len(perts)} knockdowns, {len(genes)} genes, {len(methods)} methods, "
          f"{time.time() - t0:.0f}s; same-fold neighbours {out['summary']['mean_same_fold_share']:.1%} "
          f"(chance {1 / n_folds:.1%})", flush=True)
    common.write_json(f"s2/umap_{lid}.json", out, digits=5)  # 5: the scores must stay equal to knockdowns/<line>.json
    return out


def build(lines: list[str] | None = None) -> str:
    wanted = [l for l in common.lines() if not lines or l["id"] in lines]
    if not wanted:
        raise SystemExit(f"no such line: {lines}")
    x = Crossline()
    for line in wanted:
        build_line(x, line)
    return f"{len(wanted)} line map(s)"


if __name__ == "__main__":
    print(build(sys.argv[1:] or None))
