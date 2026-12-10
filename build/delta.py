"""The real response of each knockdown, the scanpy way: log-normalise every cell, average, subtract the control.

Per cell: counts / total counts of the cell x 10,000, then log1p (as ``sc.pp.normalize_total(target_sum=1e4)``
+ ``sc.pp.log1p`` on the whole transcriptome; the cells' total counts are in ``obs["n_counts"]``, the stored
panel is a subset). This is the benchmark's own per-cell normalisation
(``embpy_repro.genetic.cellbench.CellData.from_singlecell``). Per knockdown: the mean of its cells'
log1p(CP10k) minus the mean of the control cells' log1p(CP10k), over the gene panel
(``scanpy.get.aggregate``). No pseudocount and no log of a ratio of means.

Used by the alignment-related sources (spaces, depmap_strength). The table is cached in
``build/cache/delta/<line>.npz`` (ids, genes, delta, n_cells, n_control); delete it to recompute.
"""
from __future__ import annotations

from types import SimpleNamespace

import numpy as np

from build import common

TARGET_SUM = 1e4
CACHE = common.CACHE / "delta"


def compute(line: dict) -> dict:
    import anndata as ad
    import pandas as pd
    import scanpy as sc
    from embpy_repro.genetic.cellbench import CellData

    a = ad.read_h5ad(common.line_dir(line) / "singlecell" / "cells.h5ad")
    cells = CellData.from_singlecell(SimpleNamespace(cells=a, genes=[str(g) for g in a.var_names]),
                                     target_sum=TARGET_SUM)
    log = ad.AnnData(X=cells.log, obs=pd.DataFrame(index=a.obs_names), var=a.var[[]])
    log.obs["group"] = np.where(cells.is_control, "__control__", cells.perturbation)
    agg = sc.get.aggregate(log, by="group", func="mean")
    means = pd.DataFrame(agg.layers["mean"], index=agg.obs_names.astype(str), columns=a.var_names.astype(str))
    ctrl = means.loc["__control__"]
    ids = sorted(i for i in means.index if i != "__control__")
    n = log.obs["group"].value_counts()
    out = {"ids": np.array(ids, dtype=str), "genes": np.array(means.columns, dtype=str),
           "delta": (means.loc[ids] - ctrl).to_numpy(), "n_cells": n.loc[ids].to_numpy(),
           "n_control": int(n.loc["__control__"])}
    CACHE.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(CACHE / f"{line['id']}.npz", **out)
    return out


def load(line: dict) -> dict:
    path = CACHE / f"{line['id']}.npz"
    if not path.is_file():
        return compute(line)
    with np.load(path, allow_pickle=False) as z:
        return {k: z[k] for k in z.files}


def response(line: dict, genes: list[str]) -> np.ndarray:
    """Knockdown x panel-gene delta for ``genes`` (rows in that order), the columns of every knocked-down gene
    removed."""
    d = load(line)
    pos = {str(p): i for i, p in enumerate(d["ids"])}
    targets = set(pos)
    keep = np.array([str(g) not in targets for g in d["genes"]])
    return d["delta"][[pos[g] for g in genes]][:, keep].astype(np.float64)
