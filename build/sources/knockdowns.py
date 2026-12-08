"""Per-knockdown values of every model -> docs/data/knockdowns/<line>.json, and the search index docs/data/index.json.

One file per cell line (format: DEVELOPER.md, "knockdowns/<line>.json"):

* ``genes``: every benchmarked knockdown of the line, sorted = the perturbations of the Train Mean rows of
  ``cell_benchmark/stats/baselines.parquet``;
* ``cells``: per gene, the knockdown's number of cells in the screen (``singlecell/means.npz`` ``n_cells``: all
  of its cells; the benchmark scores a subsample of at most 50, see dataset.json ``evaluation``);
* ``folds``: per gene, its outer test fold in each split seed (``s<seed>-f<fold>``, from the Train Mean rows);
* ``sets``: every docs/config/models.yaml entry of a kind in ``KINDS`` (single, baseline, reference, fusion) that
  has per-knockdown results and runs in this line (entry ``lines``). Control runs and the Upper Bound are left
  out. The numbers are read where the entry's ``results`` points:

  - ``single_key``   rows of that ``embedding_key`` in ``cell_benchmark/stats/selected.parquet``;
  - ``baseline_key`` rows of that ``model`` in ``cell_benchmark/stats/baselines.parquet``;
  - ``random_keys``  rows of these keys in selected.parquet, averaged per knockdown and seed;
  - ``fusion_run``   ``fusion_benchmark/<run>/selected/s<seed>/metrics.parquet``;

* ``values[set][metric]``: per gene, the mean over the seeds where the knockdown has the metric; ``null`` when it
  has it in no seed (e.g. DE direction when the real knockdown has too few significant DE genes for Cell Eval 2
  to score it - fewer than 10 in v0.22 - or a seed-less run);
* ``seeds[set][metric]``: the seeds that have the metric. **Stored per set** (not per metric only, as first
  sketched in DEVELOPER.md) because they differ by set: single embeddings have pds L1 and the DE metrics on
  seed 0 only, the baselines have everything on 3 seeds, fusions have the DE metrics (and a few runs also
  pds L1) on seed 0 only, and a run that is still in progress may lack whole seeds.

Optional keys, present only when they have content:

* ``fallback[set][gene]``: the seeds in which the set predicted this knockdown with the Train Mean fallback
  (the benchmark's rule for a gene without an embedding; these rows count in every aggregate, as Train Mean);
* ``partial[set][metric][gene]``: the seeds a knockdown has, when they are fewer than ``seeds[set][metric]``;
* ``unavailable[set]``: why a set that should run in this line has no per-knockdown results.

``index.json`` (search index): ``{schema, genes: {gene: [line ids]}}`` over every configured line.

Numbers have 5 significant digits (``DIGITS``); whole numbers are written without ``.0`` (same value, smaller
file). The metric list is ``DEFAULT_METRICS`` unless build/config.yaml sets ``knockdown_metrics`` (any
per-knockdown column of the metrics tables works).
Memory: one line at a time; selected.parquet (~400k rows) is read in batches, keeping only the needed rows.

Run: ``python -m build.sources.knockdowns [line ...]`` from the repository root (embpy environment).
"""
from __future__ import annotations

import json
import sys
from collections.abc import Iterable, Sequence
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from build import common

#: metrics written per knockdown (Cell Eval 2 columns of the per-knockdown metrics tables)
DEFAULT_METRICS = ("pds_cosine", "delta_pearson", "delta_mse", "delta_mae", "pds_l1",
                   "de_wilcoxon_overlap", "de_wilcoxon_direction_match")
#: models.yaml kinds that get per-knockdown values (``control`` runs are left out to keep the files small)
KINDS = ("single", "baseline", "reference", "fusion")
#: ``results`` keys that point at per-knockdown tables (an entry with only ``ceiling`` has none)
RESULT_KEYS = ("single_key", "baseline_key", "random_keys", "fusion_run")
#: the Train Mean baseline defines the benchmarked knockdowns and their test folds
TRAIN_MEAN = "train_mean"
#: metric of the build's cross-check (the first written metric when the configured list does not include it)
CHECK_METRIC = "pds_cosine"
DIGITS = 5
_BATCH_ROWS = 65_536


# ---------------------------------------------------------------------------------------------------------------
# reading
# ---------------------------------------------------------------------------------------------------------------

def knockdown_metrics() -> list[str]:
    """Metrics written per knockdown: build/config.yaml ``knockdown_metrics`` or ``DEFAULT_METRICS``."""
    return list(common.config().get("knockdown_metrics") or DEFAULT_METRICS)


def stats_dir(line: dict) -> Path:
    return common.line_dir(line) / "cell_benchmark" / "stats"


def read_rows(path: Path, columns: Sequence[str], key_col: str | None = None,
              keys: Iterable[str] | None = None) -> pd.DataFrame:
    """``columns`` of a parquet table (columns the file lacks come back as NaN).

    With ``key_col`` and ``keys`` only the rows whose ``key_col`` is in ``keys`` are kept. The table is read
    in batches and filtered batch by batch, so a large table never sits in memory whole.
    """
    pf = pq.ParquetFile(path)
    names = set(pf.schema_arrow.names)
    wanted_cols = list(dict.fromkeys([*columns, *([key_col] if key_col else [])]))
    cols = [c for c in wanted_cols if c in names]
    wanted = None if keys is None else sorted({str(k) for k in keys})
    parts = []
    for batch in pf.iter_batches(batch_size=_BATCH_ROWS, columns=cols):
        table = pa.Table.from_batches([batch])
        if wanted is not None:
            col = table.column(key_col)
            kind = col.type.value_type if pa.types.is_dictionary(col.type) else col.type
            table = table.filter(pc.is_in(col, value_set=pa.array(wanted, type=kind)))
        if table.num_rows:
            parts.append(table.to_pandas())
    frame = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=cols)
    for c in wanted_cols:
        if c not in frame:
            frame[c] = np.nan
    return frame


def benchmarked_knockdowns(line: dict) -> pd.DataFrame:
    """The Train Mean rows of the line (``perturbation``, ``seed``, ``fold``): the benchmarked knockdowns and
    the test fold of each in every split seed."""
    rows = read_rows(stats_dir(line) / "baselines.parquet", ["perturbation", "seed", "fold"], "model", [TRAIN_MEAN])
    if rows.empty:
        raise ValueError(f"{line['id']}: no {TRAIN_MEAN} rows in baselines.parquet")
    rows = rows.assign(perturbation=rows["perturbation"].astype(str), seed=rows["seed"].astype(int),
                       fold=rows["fold"].astype(str))
    if rows.duplicated(["perturbation", "seed"]).any():
        raise ValueError(f"{line['id']}: duplicated {TRAIN_MEAN} rows for a knockdown and seed")
    return rows[["perturbation", "seed", "fold"]]


def cells_per_gene(line: dict, genes: Sequence[str]) -> list[int | None]:
    """Number of cells of each knockdown in the screen (``singlecell/means.npz``, aligned with ``mean_ids``)."""
    with np.load(common.line_dir(line) / "singlecell" / "means.npz", allow_pickle=False) as z:
        n = dict(zip((str(x) for x in z["mean_ids"]), z["n_cells"].tolist()))
    return [n.get(g) for g in genes]


def set_entries(line_id: str) -> list[dict]:
    """models.yaml entries that get per-knockdown values in this line, in registry order."""
    out = []
    for m in common.models()["models"]:
        if m.get("kind") not in KINDS:
            continue
        if m.get("lines") and line_id not in m["lines"]:
            continue  # the model does not run in this line (e.g. a K562-only test)
        if not any(k in (m.get("results") or {}) for k in RESULT_KEYS):
            continue  # no per-knockdown table (the Upper Bound has only the data ceiling)
        out.append(m)
    return out


def _fusion_rows(line: dict, run: str, columns: Sequence[str]) -> pd.DataFrame | None:
    """Rows of every seed of a fusion run; ``None`` when the run has no seed with a metrics table."""
    base = common.line_dir(line) / "fusion_benchmark" / run / "selected"
    parts = []
    for path in sorted(base.glob("s*/metrics.parquet")):
        try:
            part = read_rows(path, columns)
        except Exception as exc:  # noqa: BLE001 - e.g. a table that a running job is still writing
            print(f"  WARNING {line['id']} {run}/{path.parent.name}: unreadable ({exc}); seed left out", flush=True)
            continue
        if part["seed"].isna().all():  # tables without a seed column: the folder name (s<seed>) has it
            part["seed"] = int(path.parent.name.lstrip("s"))
        parts.append(part)
    return pd.concat(parts, ignore_index=True) if parts else None


def _flags(values: pd.Series) -> np.ndarray:
    """A bool / object / all-NaN column as booleans (missing = False)."""
    return np.array([bool(v) if pd.notna(v) else False for v in values], dtype=bool)


def _mean_over_keys(rows: pd.DataFrame, metrics: Sequence[str]) -> pd.DataFrame:
    """Average several embedding keys (the random embeddings) per knockdown and seed; NaN-aware."""
    rows = rows.assign(fallback=_flags(rows["fallback"]), fold=rows["fold"].astype(str))
    grouped = rows.groupby(["perturbation", "seed"], as_index=False, sort=False)
    if (grouped["fold"].nunique()["fold"] > 1).any():
        raise ValueError("the averaged keys disagree on a knockdown's test fold")
    agg = {m: "mean" for m in metrics} | {"fallback": "max", "fold": "first"}
    return grouped.agg(agg)


# ---------------------------------------------------------------------------------------------------------------
# per-set arrays
# ---------------------------------------------------------------------------------------------------------------

class SetArrays:
    """One set's per-knockdown table as arrays: ``values[metric]`` is genes x seeds (NaN = missing)."""

    def __init__(self, rows: pd.DataFrame, gpos: dict[str, int], seeds: Sequence[int], metrics: Sequence[str]):
        n_genes, n_seeds = len(gpos), len(seeds)
        spos = {int(s): j for j, s in enumerate(seeds)}
        gi = rows["perturbation"].astype(str).map(gpos)
        si = pd.to_numeric(rows["seed"], errors="coerce").map(lambda s: spos.get(int(s)) if pd.notna(s) else None)
        ok = (gi.notna() & si.notna()).to_numpy()
        self.n_outside = int((~ok).sum())  # rows of other knockdowns or seeds (left out, reported)
        gi = gi[ok].astype(int).to_numpy()
        si = si[ok].astype(int).to_numpy()
        if np.unique(gi * n_seeds + si).size != gi.size:
            raise ValueError("duplicated rows for a knockdown and seed")
        kept = rows.loc[ok]
        self.values: dict[str, np.ndarray] = {}
        for m in metrics:
            a = np.full((n_genes, n_seeds), np.nan)
            a[gi, si] = pd.to_numeric(kept[m], errors="coerce").to_numpy(np.float64)
            self.values[m] = a
        self.fallback = np.zeros((n_genes, n_seeds), dtype=bool)
        self.fallback[gi, si] = _flags(kept["fallback"])
        self.folds = np.full((n_genes, n_seeds), None, dtype=object)
        self.folds[gi, si] = kept["fold"].astype(str).to_numpy()


def compact(values: np.ndarray, digits: int = DIGITS) -> list[float | int | None]:
    """Round to ``digits`` significant digits; NaN -> None; whole numbers as ints (``0`` instead of ``0.0``:
    the same number in JSON, two bytes shorter - most DE overlaps are exactly 0)."""
    out: list[float | int | None] = []
    for v in values.tolist():
        if not np.isfinite(v):
            out.append(None)
            continue
        r = float(f"{v:.{digits}g}")
        out.append(int(r) if r.is_integer() else r)
    return out


def _summarise(arrays: SetArrays, genes: Sequence[str], seeds: Sequence[int]):
    """Per metric: the mean over the seeds present (per gene), the seeds the set has, and the partial genes."""
    values, seed_lists, partial = {}, {}, {}
    for m, a in arrays.values.items():
        finite = np.isfinite(a)
        count = finite.sum(axis=1)
        total = np.where(finite, a, 0.0).sum(axis=1)
        mean = np.full(a.shape[0], np.nan)
        np.divide(total, count, out=mean, where=count > 0)
        present = [int(seeds[j]) for j in range(len(seeds)) if finite[:, j].any()]
        values[m] = mean
        seed_lists[m] = present
        short = np.flatnonzero((count > 0) & (count < len(present)))
        if short.size:
            partial[m] = {genes[i]: [int(seeds[j]) for j in np.flatnonzero(finite[i])] for i in short}
    return values, seed_lists, partial


# ---------------------------------------------------------------------------------------------------------------
# one line
# ---------------------------------------------------------------------------------------------------------------

def build_line(line: dict, metrics: Sequence[str]) -> tuple[dict, dict[str, SetArrays]]:
    """The knockdowns/<line>.json content and the per-set arrays (for the checks)."""
    seeds = [int(s) for s in common.config()["seeds"]]
    lid = line["id"]
    tm = benchmarked_knockdowns(line)
    genes = sorted(tm["perturbation"].unique())
    gpos = {g: i for i, g in enumerate(genes)}
    ref_folds = SetArrays(tm.assign(fallback=False, **{m: np.nan for m in metrics}), gpos, seeds, metrics).folds
    cells = cells_per_gene(line, genes)
    if any(c is None for c in cells):
        print(f"  WARNING {lid}: {sum(c is None for c in cells)} knockdowns without a cell count", flush=True)

    entries = set_entries(lid)
    columns = ["perturbation", "seed", "fold", "fallback", *metrics]

    # selected.parquet: all needed embedding keys in one batched pass
    sel_keys = set()
    for m in entries:
        res = m["results"]
        sel_keys.update([res["single_key"]] if "single_key" in res else [])
        sel_keys.update(res.get("random_keys") or [])
    by_key: dict[str, pd.DataFrame] = {}
    if sel_keys:
        sel = read_rows(stats_dir(line) / "selected.parquet", columns, "embedding_key", sel_keys)
        by_key = {str(k): g.drop(columns="embedding_key") for k, g in sel.groupby("embedding_key", sort=False)}
        del sel
    base = read_rows(stats_dir(line) / "baselines.parquet", columns, "model")
    by_model = {str(k): g.drop(columns="model") for k, g in base.groupby("model", sort=False)}
    del base

    arrays: dict[str, SetArrays] = {}
    unavailable: dict[str, str] = {}
    for m in entries:
        res, sid = m["results"], m["id"]
        if "single_key" in res:
            rows, where = by_key.get(str(res["single_key"])), f"selected.parquet embedding_key {res['single_key']}"
        elif "baseline_key" in res:
            rows, where = by_model.get(str(res["baseline_key"])), f"baselines.parquet model {res['baseline_key']}"
        elif "random_keys" in res:
            parts = [by_key[k] for k in res["random_keys"] if k in by_key]
            rows = _mean_over_keys(pd.concat(parts, ignore_index=True), metrics) if parts else None
            where = "selected.parquet embedding_keys " + ", ".join(res["random_keys"])
            if parts and len(parts) < len(res["random_keys"]):
                print(f"  WARNING {lid} {sid}: only {len(parts)} of {len(res['random_keys'])} random keys found",
                      flush=True)
        else:
            rows = _fusion_rows(line, res["fusion_run"], columns)
            where = f"fusion_benchmark/{res['fusion_run']}/selected/s*/metrics.parquet"
        if rows is None or rows.empty:
            unavailable[sid] = f"no rows in {where}"
            print(f"  WARNING {lid} {sid}: {unavailable[sid]}", flush=True)
            continue
        a = SetArrays(rows, gpos, seeds, metrics)
        both = pd.notna(a.folds) & pd.notna(ref_folds)
        mismatch = int((a.folds[both] != ref_folds[both]).sum())
        if mismatch or a.n_outside:
            print(f"  WARNING {lid} {sid}: {mismatch} test folds differ from {TRAIN_MEAN}, "
                  f"{a.n_outside} rows outside the knockdowns/seeds", flush=True)
        arrays[sid] = a
    del by_key, by_model

    values, seed_lists, partial, fallback = {}, {}, {}, {}
    for sid, a in arrays.items():
        means, seed_lists[sid], part = _summarise(a, genes, seeds)
        values[sid] = {m: compact(v) for m, v in means.items()}
        if part:
            partial[sid] = part
        fb = {genes[i]: [int(seeds[j]) for j in np.flatnonzero(a.fallback[i])]
              for i in np.flatnonzero(a.fallback.any(axis=1))}
        if fb:
            fallback[sid] = fb

    folds = {g: [ref_folds[i, j] for j in range(len(seeds))] for i, g in enumerate(genes)}
    data = {
        "schema": 1, "line": lid, "genes": genes, "cells": cells, "folds": folds, "metrics": list(metrics),
        "sets": list(values), "values": values, "seeds": seed_lists,
        "method": {
            "values": "per knockdown: mean over the seeds where it has the metric (Cell Eval 2, per knockdown)",
            "seeds": "seeds[set][metric] = the seeds that went into the values (they differ by set)",
            "random_embedding": "mean of the random-embedding keys per knockdown and seed, then over seeds",
            "fallback": "fallback[set][gene] = seeds in which the knockdown was predicted by the Train Mean "
                        "fallback (no embedding for the gene)",
            "cells": "cells of the knockdown in the screen (singlecell/means.npz)",
            "digits": DIGITS,
        },
    }
    for key, obj in (("fallback", fallback), ("partial", partial), ("unavailable", unavailable)):
        if obj:
            data[key] = obj
    return data, arrays


def check_line(path: Path, arrays: dict[str, SetArrays], metric: str = CHECK_METRIC) -> list[dict]:
    """Cross-check of the written file: for each set, the mean over genes of the per-gene values against the
    mean over seeds of the per-seed means (computed from the unrounded rows). Equal (up to the rounding) when
    every knockdown has every seed of the set."""
    data = json.loads(path.read_text(encoding="utf-8"))
    out = []
    for sid, a in arrays.items():
        raw = a.values[metric]
        cols = [j for j in range(raw.shape[1]) if np.isfinite(raw[:, j]).any()]
        if not cols:
            continue
        written = np.array([np.nan if v is None else v for v in data["values"][sid][metric]], dtype=np.float64)
        gene_mean = float(np.nanmean(written))
        seed_mean = float(np.mean([np.nanmean(raw[:, j]) for j in cols]))
        out.append({"set": sid, "n_seeds": len(cols), "complete": bool(np.isfinite(raw[:, cols]).all()),
                    "gene_mean": gene_mean, "seed_mean": seed_mean, "diff": abs(gene_mean - seed_mean)})
    return out


# ---------------------------------------------------------------------------------------------------------------
# search index
# ---------------------------------------------------------------------------------------------------------------

def build_index() -> tuple[Path, int]:
    """docs/data/index.json: every benchmarked knockdown -> the lines it is benchmarked in (display order).

    Read from the Train Mean rows of every configured line (cheap), so the index always covers all lines even
    when only some knockdown files were rebuilt; a line without results falls back to its existing file."""
    genes: dict[str, list[str]] = {}
    for line in common.lines():
        try:
            kd = sorted(benchmarked_knockdowns(line)["perturbation"].unique())
        except (FileNotFoundError, OSError) as exc:
            existing = common.DATA / "knockdowns" / f"{line['id']}.json"
            if not existing.is_file():
                print(f"  WARNING index: {line['id']} left out ({exc})", flush=True)
                continue
            kd = common.read_json(f"knockdowns/{line['id']}.json")["genes"]
        for g in kd:
            genes.setdefault(g, []).append(line["id"])
    path = common.write_json("index.json", {"schema": 1, "genes": dict(sorted(genes.items()))})
    return path, len(genes)


# ---------------------------------------------------------------------------------------------------------------
# entry point
# ---------------------------------------------------------------------------------------------------------------

def build(only_lines: list[str] | None = None) -> list[str]:
    """Write knockdowns/<line>.json for every configured line (or ``only_lines``) and index.json."""
    metrics = knockdown_metrics()
    written = []
    for line in common.lines():
        if only_lines and line["id"] not in only_lines:
            continue
        data, arrays = build_line(line, metrics)
        path = common.write_json(f"knockdowns/{line['id']}.json", data, digits=DIGITS)
        written.append(str(path))
        summary = (f"{line['id']}: {len(data['genes'])} knockdowns x {len(data['sets'])} sets, "
                   f"{path.stat().st_size / 1e6:.2f} MB")
        # a configured metric list (build/config.yaml knockdown_metrics) may leave out the default check metric
        check_metric = CHECK_METRIC if CHECK_METRIC in metrics else metrics[0]
        checks = check_line(path, arrays, check_metric)
        if checks:
            worst = max(checks, key=lambda c: c["diff"])
            n_complete = sum(c["complete"] for c in checks)
            summary += (f"; check {check_metric} mean over genes vs mean of per-seed means: max |diff| "
                        f"{worst['diff']:.2g} ({worst['set']}); {n_complete}/{len(checks)} sets seed-complete")
        else:
            summary += f"; no set has {check_metric}, cross-check skipped"
        print(summary, flush=True)
        del data, arrays
    path, n_genes = build_index()
    written.append(str(path))
    print(f"index: {n_genes} genes, {path.stat().st_size / 1e3:.0f} kB", flush=True)
    return written


if __name__ == "__main__":
    build(sys.argv[1:] or None)
