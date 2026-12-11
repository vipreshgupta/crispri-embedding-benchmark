"""The real response of each knockdown, the scanpy way: log-normalise every cell, average, subtract the control.

Per cell: counts / total counts of the cell x 10,000, then log1p, the total taken over every gene of the raw
matrix (as ``sc.pp.normalize_total(target_sum=1e4)`` + ``sc.pp.log1p``). Per knockdown: the mean of its cells'
log1p(CP10k) minus the mean of the control cells' log1p(CP10k), over the gene panel. No pseudocount and no
log of a ratio of means.

The cells are **all** the cells of every benchmarked knockdown and all control cells: the cells behind the
benchmark's ``singlecell/means.npz``, not only the evaluation cells of ``cells.h5ad`` (at most 50 per
knockdown and 4,000 controls in the published runs). The raw count matrix is streamed once with the
benchmark's own reader, cell table and per-cell normalisation (``embpy_repro.datasets.prepare``: ``RawH5ad``,
``build_cell_table``, ``normalise_block``), and the cells are grouped exactly as ``means.npz`` groups them.
Two checks guard this: every group's number of cells equals ``means.npz``'s, and the plain (unlogged) CP10k
means reproduce ``means.npz``'s means.

The same pass sums the squares of each group's log1p(CP10k), so each knockdown also gets the sampling noise of
its delta, ``noise2 = sum_g (var_kd,g / n_kd + var_ctrl,g / n_ctrl)`` over the columns ``response`` keeps (unbiased
per-gene variances within the knockdown's and the control cells). ``||delta||^2`` overestimates the squared length
of the true response by exactly this amount on average, so :func:`strength` subtracts it (10 Dec 2026 check, B2:
without it, the strength of weak knockdowns is mostly noise and follows their cell count).

The raw matrices are found in ``counts_dir`` (build/paths.local.yaml or ``SITE_COUNTS_DIR``), under the file
name of each dataset's ``raw_path``. Used by the alignment-related sources (spaces, depmap_strength). The
table is cached in ``build/cache/delta/<line>.npz`` (ids, genes, delta, n_cells, n_control, cells); delete it
to recompute.
"""
from __future__ import annotations

import numpy as np

from build import common

TARGET_SUM = 1e4
CACHE = common.CACHE / "delta"
CELLS = "all"  # which cells the cached tables hold (stored in each file; a cache of other cells is recomputed)


def compute(line: dict, chunk_size: int = 20_000) -> dict:
    import scipy.sparse as sp
    from embpy_repro.config import load_profile
    from embpy_repro.datasets.prepare import (RawH5ad, build_cell_table, gene_table, normalise_block, raw_file,
                                              required_obs_columns)
    from embpy_repro.datasets.spec import load_dataset_spec

    common.setup_embpy_env()
    counts_dir = common.paths().get("counts_dir")
    if counts_dir is None:
        raise SystemExit("Set counts_dir in build/paths.local.yaml (or SITE_COUNTS_DIR) to the folder with the "
                         "raw count matrices (<line>.h5ad) to compute the real response.")
    spec = load_dataset_spec(line["folder"], load_profile(None))
    raw = counts_dir / raw_file(spec).name

    with np.load(common.line_dir(line) / "singlecell" / "means.npz", allow_pickle=False) as z:
        mean_ids = [str(x) for x in z["mean_ids"]]
        control_id = str(z["control_id"])
        panel_genes = [str(g) for g in z["genes"]]
        n_ref = z["n_cells"].astype(np.int64)
        means_ref = z["means"].astype(np.float64)
    n_groups = len(mean_ids)
    ctrl_row = mean_ids.index(control_id)

    with RawH5ad(raw, layer=spec.expression.layer) as reader:
        cells = build_cell_table(spec, reader.read_obs(required_obs_columns(spec)))
        genes, _ = gene_table(spec, reader.read_var())
        column = {str(g): i for i, g in enumerate(genes.index)}
        panel = np.array([column[g] for g in panel_genes])
        # the groups of means.npz: one per benchmarked knockdown, and all control labels pooled in one
        code = {p: c for c, p in enumerate(cells.pert_ids)}
        group_of_code = np.full(len(cells.pert_ids), -1, dtype=np.int64)
        for g, p in enumerate(mean_ids):
            if g != ctrl_row:
                group_of_code[code[p]] = g
        group_of_code[np.flatnonzero(cells.pert_is_control)] = ctrl_row
        cell_group = np.where(cells.valid, group_of_code[np.maximum(cells.pert_code, 0)], -1)

        log_sum = np.zeros((n_groups, panel.size))
        log_sq_sum = np.zeros((n_groups, panel.size))
        cp10k_sum = np.zeros((n_groups, panel.size))
        n = np.zeros(n_groups, dtype=np.int64)
        for start, stop, block in reader.iter_chunks(chunk_size):
            grp = cell_group[start:stop]
            lib = np.asarray(block.sum(axis=1), dtype=np.float64).ravel()
            rows = np.flatnonzero((grp >= 0) & (lib > 0))  # cells with zero counts are left out, as in means.npz
            if not rows.size:
                continue
            x = sp.csr_matrix(normalise_block(block[rows], "normalize_log1p", TARGET_SUM))[:, panel]
            ind = sp.csr_matrix((np.ones(rows.size), (grp[rows], np.arange(rows.size))), shape=(n_groups, rows.size))
            log_sum += (ind @ x).toarray()
            log_sq_sum += (ind @ x.multiply(x)).toarray()
            x.data = np.expm1(x.data)
            cp10k_sum += (ind @ x).toarray()
            n += np.bincount(grp[rows], minlength=n_groups)

    if not np.array_equal(n, n_ref):
        raise ValueError(f"{line['id']}: cells per group differ from means.npz ({int((n != n_ref).sum())} groups)")
    cp10k = cp10k_sum / n[:, None]
    err = np.abs(cp10k - means_ref).max() / max(float(np.abs(means_ref).max()), 1.0)
    if err > 1e-5:
        raise ValueError(f"{line['id']}: CP10k means differ from means.npz (largest relative difference {err:.2e})")
    log_mean = log_sum / n[:, None]
    rows = {p: g for g, p in enumerate(mean_ids)}
    ids = sorted(p for p in mean_ids if p != control_id)
    # sampling noise of each delta over the columns `response` keeps (the knocked-down genes' columns removed)
    var = np.clip(log_sq_sum - n[:, None] * log_mean ** 2, 0.0, None) / np.maximum(n - 1, 1)[:, None]
    targets = set(ids)
    keep = np.array([g not in targets for g in panel_genes])
    sem2 = var[:, keep] / n[:, None]
    noise2 = sem2[[rows[p] for p in ids]].sum(axis=1) + sem2[ctrl_row].sum()
    out = {"ids": np.array(ids, dtype=str), "genes": np.array(panel_genes, dtype=str),
           "delta": log_mean[[rows[p] for p in ids]] - log_mean[ctrl_row], "noise2": noise2,
           "n_cells": n[[rows[p] for p in ids]], "n_control": int(n[ctrl_row]), "cells": np.array(CELLS)}
    CACHE.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(CACHE / f"{line['id']}.npz", **out)
    return out


def load(line: dict) -> dict:
    path = CACHE / f"{line['id']}.npz"
    if path.is_file():
        with np.load(path, allow_pickle=False) as z:
            d = {k: z[k] for k in z.files}
        if str(d.get("cells", "")) == CELLS and "noise2" in d:
            return d
    return compute(line)


def response(line: dict, genes: list[str]) -> np.ndarray:
    """Knockdown x panel-gene delta for ``genes`` (rows in that order), the columns of every knocked-down gene
    removed."""
    d = load(line)
    pos = {str(p): i for i, p in enumerate(d["ids"])}
    targets = set(pos)
    keep = np.array([str(g) not in targets for g in d["genes"]])
    return d["delta"][[pos[g] for g in genes]][:, keep].astype(np.float64)


def strength(line: dict, genes: list[str]) -> dict[str, np.ndarray]:
    """Response strength of ``genes``: the length of the delta over the columns :func:`response` keeps.

    ``raw`` = ``||delta||``; ``noise`` = the expected length of a delta made of sampling noise alone
    (``sqrt(noise2)``); ``corrected`` = ``sqrt(max(||delta||^2 - noise2, 0))``, an estimate of the length of the
    true response that does not grow with sampling noise (0 = no response above the noise).
    """
    d = load(line)
    pos = {str(p): i for i, p in enumerate(d["ids"])}
    raw2 = (response(line, genes) ** 2).sum(axis=1)
    noise2 = d["noise2"][[pos[g] for g in genes]].astype(np.float64)
    return {"raw": np.sqrt(raw2), "noise": np.sqrt(noise2), "corrected": np.sqrt(np.clip(raw2 - noise2, 0.0, None))}
