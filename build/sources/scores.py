"""Aggregate numbers of every model -> docs/data/scores.json (one value per set x line x seed x metric).

Which rows exist is decided by ``docs/config/models.yaml``: every model with ``results`` is a *set*, read
from the benchmark outputs of each cell line (``build/config.yaml`` ``lines``; a model's ``lines`` field
restricts it):

* ``single_key``   rows of ``embedding_key`` in ``<line>/cell_benchmark/stats/selected.parquet``;
* ``baseline_key`` rows of ``model`` in ``<line>/cell_benchmark/stats/baselines.parquet``;
* ``random_keys``  several ``selected.parquet`` keys: every value below is computed per key and the
  keys are then averaged per split seed (``n`` = mean number of knockdowns per key, rounded);
* ``fusion_run``   ``<line>/fusion_benchmark/<run>/selected/s<seed>/metrics.parquet`` (all seeds found);
* ``ceiling``      Cell Eval 2's data ceiling cached by ``build/sources/ceiling.py`` in
  ``build/cache/ceiling/<line>_s<seed>_agg.csv`` (columns ``metric, ceiling``) - rows appear as soon
  as those files exist; ``n`` = knockdowns with a finite value of that metric in
  ``<line>_s<seed>_results.parquet``. Metrics without a Cell Eval 2 ceiling get no row.

Values per (set, line, split seed), each seed covering every test knockdown of the line once:

* Cell Eval 2 columns (``CE2_COLUMNS`` plus any extra metrics.yaml id that is a column of the
  per-knockdown tables): mean over the seed's knockdowns with a finite value; ``n`` = their number.
* ``pooled_r2`` (Cole et al.): per outer fold ``1 - sum delta_mse / sum delta_mse(Train Mean)`` over
  the fold's knockdowns, a knockdown the set lacks counting as Train Mean, averaged over the seed's
  folds - the same code as the validated results page of 2026-12-07. ``n`` = knockdowns in the sums.
* ``normalised_error``: ``sum expr_mse_unbiased_capped / sum expr_distance_unbiased`` over the
  knockdowns where both are finite. This is Cell Eval 2's derived metric
  ``expr_mse_unbiased_capped_norm`` (catalog ``DerivedAgg``, ratio of sums over finite pairs); the
  build checks that both computations agree. ``n`` = number of pairs.
* ``vcc_score``: ``cell_eval2.compat.score_agg_metrics`` (the cell-eval compatible scorer: each
  member scaled against the baseline - lower-is-better ``1 - u/b``, higher-is-better
  ``(u - b)/(1 - b)`` - clipped at 0, then averaged) on the members of Cell Eval 2's ``vcc`` profile
  (``expr_mae`` = MAE, ``pds_l1`` = PDS, ``de_wilcoxon_overlap`` = DES).
* ``ce2_score``: ``cell_eval2.score.score_metrics`` (native policies of the catalog: the four bounded
  members ``(u - b)/(1 - b)``, not clipped below 0; ``de_wilcoxon_lfc_nmae`` ``1 - u/b``, linear down
  to -6; ``expr_mse_unbiased_capped_norm`` ``1 - u/b`` clamped to [0, 1]; no Box-Cox penalty acts on
  these six) on ``cell_eval2.competition.competition_members()``; its
  ``expr_mse_unbiased_capped_norm`` member is derived exactly from the two per-knockdown columns by
  ``aggregate_metrics_wide``. This is the ``from_baseline`` average against Train Mean, not the
  replicate-anchored competition score.

For both composites the aggregates of the set and of the baseline are built with
``cell_eval2.run.aggregate_metrics_wide`` (mean over the seed's knockdowns, NaN dropped) and the baseline
is **Train Mean of the same line and seed**. ``n`` = the set's knockdowns in that seed. A seed where any
input column has no finite value (e.g. the DE metrics of single embeddings on seeds 1 and 2) gets no
composite row.

``notes`` maps a set id OR a metric id to a sentence: per set, which seeds each metric has (derived
from the rows); per computed metric, how it was computed. Re-run with
``python -m build.sources.scores [line ...]`` (a subset of lines is merged into the existing file).
"""
from __future__ import annotations

import gc
import logging
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

from build import common

log = logging.getLogger(__name__)

#: Cell Eval 2 per-knockdown columns shown on the site (metric id = column name), in display order
CE2_COLUMNS = [
    "pds_cosine", "pds_l1", "pds_l2", "delta_pearson", "delta_mse", "delta_mae",
    "de_wilcoxon_overlap", "de_wilcoxon_direction_match", "de_wilcoxon_lfc_nmae",
    "de_wilcoxon_direction_fidelity_yield_raw", "de_wilcoxon_direction_reach_raw", "de_wilcoxon_sig_jaccard",
]
POOLED_R2 = "pooled_r2"
NORMALISED_ERROR = "normalised_error"
VCC_SCORE = "vcc_score"
CE2_SCORE = "ce2_score"
#: order of the metrics in scores.json (extra metrics.yaml columns are appended after the CE2 columns)
COMPUTED = [POOLED_R2, NORMALISED_ERROR, VCC_SCORE, CE2_SCORE]
#: the two per-knockdown columns of normalised_error (Cell Eval 2: expr_mse_unbiased_capped_norm)
NE_NUM, NE_DEN = "expr_mse_unbiased_capped", "expr_distance_unbiased"
#: columns that identify a row of a per-knockdown table
KEY_COLUMNS = ["seed", "fold", "perturbation"]
#: baseline every pooled R2 and composite score is measured against (``baseline_key`` in models.yaml)
TRAIN_MEAN = "train_mean"

CEILING_DIR = common.CACHE / "ceiling"
OUT = "scores.json"

METRIC_NOTES = {
    POOLED_R2: ("Per outer fold 1 - sum delta MSE(model) / sum delta MSE(Train Mean) over the fold's test "
                "knockdowns (a knockdown without a prediction counts as Train Mean), averaged over the seed's "
                "3 folds; n = knockdowns in the sums."),
    NORMALISED_ERROR: ("Sum of expr_mse_unbiased_capped / sum of expr_distance_unbiased over the knockdowns "
                       "where both are finite = Cell Eval 2's derived metric expr_mse_unbiased_capped_norm "
                       "(ratio of sums, not a mean of ratios); n = knockdowns in the sums."),
}


# --------------------------------------------------------------------------------------------- inputs

#: metrics.yaml groups that are never per-knockdown columns (alignment.json; computed composites)
NOT_COLUMNS = {"alignment", "composite"}


def metric_columns() -> list[str]:
    """Per-knockdown columns averaged directly: CE2_COLUMNS + extra metrics.yaml ids (when that file exists).

    An extra id is used only where it is a column of a per-knockdown table (checked per table), so a
    new Cell Eval 2 metric needs nothing but its metrics.yaml entry (id = column name).
    """
    cols = list(CE2_COLUMNS)
    path = common.CONFIG / "metrics.yaml"
    if path.is_file():
        reg = common.load_yaml(path) or {}
        for m in reg.get("metrics") or []:
            mid = str(m.get("id", ""))
            if mid and mid not in cols and mid not in COMPUTED and m.get("group") not in NOT_COLUMNS:
                cols.append(mid)
    return cols


def _read_parquet(path: Path, columns: Iterable[str], filters: list | None = None) -> pd.DataFrame:
    """Read the existing ``columns`` of a parquet file (string keys as categories to save memory)."""
    names = pq.ParquetFile(path).schema_arrow.names
    cols = [c for c in dict.fromkeys(columns) if c in names]
    table = pq.read_table(path, columns=cols, filters=filters)
    df = table.to_pandas(strings_to_categorical=True)
    del table
    for c in ("perturbation", "fold"):
        if c in df:
            df[c] = df[c].astype(str)
    if "seed" in df:
        df["seed"] = df["seed"].astype(int)
    return df


class LineInputs:
    """The per-knockdown tables of one cell line, read once and shared by all sets of the line.

    ``columns``: every per-knockdown column any metric needs; only those present in a file are read.
    """

    def __init__(self, line: dict, columns: list[str], single_keys: set[str]):
        self.line = line
        stats = common.line_dir(line) / "cell_benchmark" / "stats"
        self.fusion_dir = common.line_dir(line) / "fusion_benchmark"
        self.need = [*KEY_COLUMNS, *columns]
        self.baselines = (_read_parquet(stats / "baselines.parquet", ["model", *self.need])
                          if (stats / "baselines.parquet").is_file() else pd.DataFrame())
        sel = stats / "selected.parquet"
        self.selected = (_read_parquet(sel, ["embedding_key", *self.need],
                                       filters=[("embedding_key", "in", sorted(single_keys))])
                         if sel.is_file() and single_keys else pd.DataFrame())

    def train_mean(self) -> pd.DataFrame:
        b = self.baselines
        return b[b["model"] == TRAIN_MEAN] if len(b) else b

    def frames(self, results: dict) -> list[pd.DataFrame]:
        """One per-knockdown table per draw of a set (several only for ``random_keys``)."""
        if "single_key" in results:
            s = self.selected
            return [s[s["embedding_key"] == results["single_key"]]] if len(s) else []
        if "baseline_key" in results:
            b = self.baselines
            return [b[b["model"] == results["baseline_key"]]] if len(b) else []
        if "random_keys" in results:
            s = self.selected
            return [s[s["embedding_key"] == k] for k in results["random_keys"]] if len(s) else []
        if "fusion_run" in results:
            return [self.fusion(results["fusion_run"])]
        return []

    def fusion(self, run: str) -> pd.DataFrame:
        parts = []
        for path in sorted((self.fusion_dir / run / "selected").glob("s*/metrics.parquet")):
            try:
                parts.append(_read_parquet(path, self.need))
            except Exception as exc:  # e.g. a unit still being written by a running job
                log.warning("%s: skipped unreadable %s (%s)", self.line["id"], path.name, exc)
        return pd.concat(parts, ignore_index=True) if parts else pd.DataFrame()


# --------------------------------------------------------------------------------------- statistics

def _finite(values: pd.Series) -> np.ndarray:
    v = pd.to_numeric(values, errors="coerce").to_numpy(dtype=float)
    return v[np.isfinite(v)]


def pooled_r2(rows: pd.DataFrame, tm: pd.DataFrame) -> tuple[float, int] | None:
    """Per fold ``1 - sum MSE / sum MSE(Train Mean)``; a knockdown the set lacks counts as Train Mean.

    Identical to ``pooled_r2`` of the validated results page (2026-12-07); ``rows`` and ``tm`` are one seed.
    """
    if "delta_mse" not in rows or not len(_finite(rows["delta_mse"])):
        return None
    out, n = [], 0
    for fold, t in tm.groupby("fold", sort=True):
        t = t.set_index("perturbation")["delta_mse"]
        a = rows[rows["fold"] == fold].set_index("perturbation")["delta_mse"].reindex(t.index)
        a = a.where(a.notna(), t)
        out.append(1.0 - a.sum() / t.sum())
        n += int(t.notna().sum())
    return (float(np.mean(out)), n) if out else None


def normalised_error(rows: pd.DataFrame) -> tuple[float, int] | None:
    """``sum expr_mse_unbiased_capped / sum expr_distance_unbiased`` over finite pairs (Cell Eval 2 DerivedAgg)."""
    if NE_NUM not in rows or NE_DEN not in rows:
        return None
    num = pd.to_numeric(rows[NE_NUM], errors="coerce").to_numpy(float)
    den = pd.to_numeric(rows[NE_DEN], errors="coerce").to_numpy(float)
    ok = np.isfinite(num) & np.isfinite(den)
    if not ok.any() or not den[ok].sum() > 0:
        return None
    return float(num[ok].sum() / den[ok].sum()), int(ok.sum())


class CellEval2Scores:
    """``vcc_score`` and ``ce2_score`` computed with Cell Eval 2's own aggregation and scoring functions."""

    def __init__(self) -> None:
        import cell_eval2
        import polars as pl
        from cell_eval2.catalog import CATALOG, PROFILES
        from cell_eval2.compat import score_agg_metrics
        from cell_eval2.competition import competition_members
        from cell_eval2.run import aggregate_metrics_wide
        from cell_eval2.score import score_metrics

        self.pl, self.catalog = pl, CATALOG
        self.version = str(getattr(cell_eval2, "__version__", "?"))
        self.aggregate_wide = aggregate_metrics_wide
        # the members of each composite and the scorer that combines them
        self.members = {VCC_SCORE: tuple(PROFILES["vcc"]), CE2_SCORE: tuple(competition_members())}
        self.scorer = {VCC_SCORE: score_agg_metrics, CE2_SCORE: score_metrics}
        self.inputs = {k: self._inputs(v) for k, v in self.members.items()}
        self._base: dict[tuple, Any] = {}
        self.errors: list[str] = []

    def _inputs(self, members: tuple[str, ...]) -> list[str]:
        """Per-knockdown columns a composite needs (a derived member needs its numerator and denominator)."""
        cols = []
        for m in members:
            spec = self.catalog[m]
            cols += [spec.derived.numerator, spec.derived.denominator] if spec.derived is not None else [m]
        return list(dict.fromkeys(cols))

    def columns(self) -> list[str]:
        return list(dict.fromkeys(c for cols in self.inputs.values() for c in cols))

    def _wide(self, rows: pd.DataFrame, kind: str):
        """Cell Eval 2's wide aggregate of one seed's knockdowns, or None if an input column has no value."""
        cols = self.inputs[kind]
        if any(c not in rows or not len(_finite(rows[c])) for c in cols):
            return None
        perts = rows["perturbation"].astype(str).to_numpy()
        tidy = self.pl.DataFrame({
            "perturbation": np.tile(perts, len(cols)),
            "metric": np.repeat(np.asarray(cols, dtype=object), len(perts)),
            "value": np.concatenate([pd.to_numeric(rows[c], errors="coerce").to_numpy(float) for c in cols]),
        })
        members = list(self.members[kind])
        return self.aggregate_wide(tidy, metrics=members).select(["statistic", *members])

    def score(self, kind: str, rows: pd.DataFrame, tm: pd.DataFrame, key: tuple) -> float | None:
        """avg_score of the set against Train Mean of the same line and seed (``key`` caches the baseline)."""
        if (kind, key) not in self._base:
            self._base[(kind, key)] = self._wide(tm, kind)
        base = self._base[(kind, key)]
        user = self._wide(rows, kind)
        if base is None or user is None:
            return None
        try:
            out = self.scorer[kind](user, base)
        except ValueError as exc:  # Cell Eval 2 refuses a degenerate baseline: report, do not invent
            self.errors.append(f"{kind} {key}: {exc}")
            return None
        # every member must have been scored: Cell Eval 2 may warn and leave a member out of avg_score,
        # which would silently turn the composite into a different average
        scored = dict(zip(out["metric"].to_list(), out["from_baseline"].to_list()))
        unscored = [m for m in self.members[kind] if scored.get(m) is None or not np.isfinite(scored[m])]
        if unscored:
            self.errors.append(f"{kind} {key}: member(s) not scored: {', '.join(unscored)}")
            return None
        avg = scored.get("avg_score")
        return float(avg) if avg is not None else None

    def derived_normalised_error(self, rows: pd.DataFrame) -> float | None:
        """``expr_mse_unbiased_capped_norm`` as Cell Eval 2 aggregates it (cross-check of normalised_error)."""
        wide = self._wide(rows, CE2_SCORE)
        name = "expr_mse_unbiased_capped_norm"
        if wide is None or name not in wide.columns:
            return None
        return float(wide.filter(self.pl.col("statistic") == "mean")[name][0])


def seed_values(rows: pd.DataFrame, tm: pd.DataFrame, columns: list[str], ce2: CellEval2Scores | None,
                key: tuple, checks: dict) -> dict[tuple[int, str], tuple[float, int]]:
    """{(seed, metric): (value, n)} of one per-knockdown table against Train Mean of the same line."""
    out: dict[tuple[int, str], tuple[float, int]] = {}
    if rows is None or not len(rows):
        return out
    for seed, g in rows.groupby("seed", sort=True):
        seed = int(seed)
        t = tm[tm["seed"] == seed]
        for m in columns:
            if m in g:
                v = _finite(g[m])
                if len(v):
                    out[(seed, m)] = (float(v.mean()), int(len(v)))
        if len(t):
            r2 = pooled_r2(g, t)
            if r2 is not None:
                out[(seed, POOLED_R2)] = r2
        ne = normalised_error(g)
        if ne is not None:
            out[(seed, NORMALISED_ERROR)] = ne
        if ce2 is not None and len(t):
            n = int(g["perturbation"].nunique())
            for kind in (VCC_SCORE, CE2_SCORE):
                v = ce2.score(kind, g, t, (*key[:1], seed))
                if v is not None and np.isfinite(v):
                    out[(seed, kind)] = (v, n)
            if ne is not None:  # normalised_error must equal Cell Eval 2's derived aggregate
                d = ce2.derived_normalised_error(g)
                if d is not None:
                    checks["ne_vs_cell_eval2"] = max(checks.get("ne_vs_cell_eval2", 0.0), abs(d - ne[0]))
    return out


def average_draws(draws: list[dict]) -> dict[tuple[int, str], tuple[float, int]]:
    """Mean over the draws of a ``random_keys`` set, per (seed, metric); n = mean n, rounded."""
    acc: dict[tuple[int, str], list[tuple[float, int]]] = defaultdict(list)
    for d in draws:
        for k, v in d.items():
            acc[k].append(v)
    return {k: (float(np.mean([v for v, _ in vs])), int(round(np.mean([n for _, n in vs])))) for k, vs in acc.items()}


# ------------------------------------------------------------------------------------------ ceiling

def _canonical(name: str) -> str:
    """Cell Eval 2's canonical spelling of a metric name (v1 names and aliases accepted)."""
    try:
        from cell_eval2.catalog import resolve_metrics

        available, _ = resolve_metrics([name])
        return available[0] if available else name
    except Exception:
        return name


def ceiling_values(line: dict, metric_ids: set[str]) -> dict[tuple[int, str], tuple[float, int | None]]:
    """{(split seed, metric): (ceiling, n)} from build/cache/ceiling (empty when not computed yet)."""
    out: dict[tuple[int, str], tuple[float, int | None]] = {}
    for agg in sorted(CEILING_DIR.glob(f"{line['id']}_s*_agg.csv")):
        match = re.fullmatch(rf"{re.escape(line['id'])}_s(\d+)_agg\.csv", agg.name)
        if not match:
            continue
        seed = int(match.group(1))
        table = pd.read_csv(agg)
        counts: dict[str, int] = {}
        res = agg.with_name(f"{line['id']}_s{seed}_results.parquet")
        if res.is_file():
            r = pd.read_parquet(res)
            if {"metric", "value"} <= set(r.columns):  # tidy (perturbation, metric, value)
                r = r[np.isfinite(pd.to_numeric(r["value"], errors="coerce"))]
                counts = {_canonical(str(m)): int(g["perturbation"].nunique()) for m, g in r.groupby("metric")}
            else:  # wide: one column per metric
                counts = {_canonical(str(c)): int(len(_finite(r[c]))) for c in r.columns if c != "perturbation"}
        for name, value in zip(table["metric"].astype(str), pd.to_numeric(table["ceiling"], errors="coerce")):
            mid = _canonical(name)
            if mid in metric_ids and np.isfinite(value):
                out[(seed, mid)] = (float(value), counts.get(mid))
    return out


# ------------------------------------------------------------------------------------------ build

def _sets(models: list[dict]) -> list[dict]:
    return [m for m in models if m.get("results")]


def compute(only_lines: list[str] | None = None) -> dict:
    """Full-precision scores: {'rows': [(set, line, seed, metric, value, n)], 'checks': {...}, ...}."""
    models = _sets(common.models()["models"])
    lines = [ln for ln in common.lines() if not only_lines or ln["id"] in only_lines]
    columns = metric_columns()
    try:
        ce2 = CellEval2Scores()
    except Exception as exc:  # composites need cell_eval2; everything else does not
        log.warning("cell_eval2 not available, no composite scores: %s", exc)
        ce2 = None
    single_keys = {m["results"]["single_key"] for m in models if "single_key" in m["results"]}
    single_keys |= {k for m in models for k in m["results"].get("random_keys", [])}
    # every per-knockdown column needed: the averaged metrics, normalised error, the composites' inputs
    read = list(dict.fromkeys([*columns, NE_NUM, NE_DEN, *(ce2.columns() if ce2 else [])]))
    rows: list[tuple] = []
    checks: dict[str, Any] = {}
    metric_ids = set(columns) | set(COMPUTED)
    for line in lines:
        print(f"  scores: {line['id']} ...", flush=True)
        inputs = LineInputs(line, read, single_keys)
        tm = inputs.train_mean()
        if not len(tm):
            log.warning("%s: no Train Mean rows; pooled R2 and composite scores are skipped", line["id"])
        for model in models:
            res = model["results"]
            if model.get("lines") and line["id"] not in model["lines"]:
                continue
            if res.get("ceiling"):
                values = ceiling_values(line, metric_ids)
            else:
                draws = [seed_values(f, tm, columns, ce2, (line["id"],), checks) for f in inputs.frames(res)]
                values = average_draws([d for d in draws if d])
            for (seed, metric), (value, n) in values.items():
                rows.append((model["id"], line["id"], seed, metric, value, n))
        del inputs, tm
        gc.collect()
    if ce2 is not None:
        checks["cell_eval2"] = ce2.version
        checks["composite_members"] = {k: list(v) for k, v in ce2.members.items()}
        checks["composite_errors"] = ce2.errors
    return {"rows": rows, "checks": checks, "columns": columns, "lines": [ln["id"] for ln in lines]}


def _merge_existing(rows: list[tuple], rebuilt: list[str]) -> list[tuple]:
    """Keep the rows of the lines that were not rebuilt from the current scores.json."""
    try:
        old = common.read_json(OUT)
    except (OSError, ValueError):
        return rows
    kept = [(old["sets"][s], old["lines"][li], seed, old["metrics"][mi], v, n)
            for s, li, seed, mi, v, n in old.get("rows", []) if old["lines"][li] not in rebuilt]
    return kept + rows


def _metric_labels() -> dict[str, str]:
    """Metric id -> label from docs/config/metrics.yaml (ids are used when it does not exist yet)."""
    path = common.CONFIG / "metrics.yaml"
    if not path.is_file():
        return {}
    reg = common.load_yaml(path) or {}
    return {str(m["id"]): str(m.get("label") or m["id"]) for m in reg.get("metrics") or [] if m.get("id")}


def _seed_note(set_rows: list[tuple], labels: dict[str, str], order: list[str], expected: set[int]) -> str | None:
    """Seeds of a set (when fewer than ``expected``) and metrics with fewer seeds than the set (from the rows)."""
    seeds: dict[str, set[int]] = defaultdict(set)
    for _s, _l, seed, metric, _v, _n in set_rows:
        seeds[metric].add(seed)
    if not seeds:
        return None
    full = set().union(*seeds.values())
    groups: dict[tuple[int, ...], list[str]] = defaultdict(list)
    for metric in sorted(seeds, key=lambda m: order.index(m) if m in order else len(order)):
        if seeds[metric] != full:
            groups[tuple(sorted(seeds[metric]))].append(labels.get(metric, metric))
    if not groups and full >= expected:
        return None
    text = f"Split seeds with results: {', '.join(map(str, sorted(full)))}"
    if not full >= expected:
        text += f" (of {', '.join(map(str, sorted(expected)))}{'; one seed, so no SD' if len(full) == 1 else ''})"
    text += "."
    if groups:
        text += " " + "; ".join(f"{', '.join(ms)}: seed{'s' if len(ss) > 1 else ''} {', '.join(map(str, ss))} only"
                                for ss, ms in sorted(groups.items()))
        text += " (the other seeds were scored with a reduced metric set)."
    return text


def _notes(models: list[dict], rows: list[tuple], checks: dict, line_labels: dict[str, str],
           metric_order: list[str]) -> dict[str, str]:
    """Notes keyed by metric id (how a computed metric was computed) and by set id (availability)."""
    notes: dict[str, str] = dict(METRIC_NOTES)
    labels = _metric_labels()
    members = checks.get("composite_members") or {}
    version = checks.get("cell_eval2", "?")
    if VCC_SCORE in members:
        notes[VCC_SCORE] = (
            f"Cell Eval 2 {version} compat.score_agg_metrics (cell-eval compatible) on the 'vcc' profile "
            f"({', '.join(members[VCC_SCORE])}): per split seed the mean over the seed's knockdowns "
            "(aggregate_metrics_wide) of the model and of Train Mean of the same line and seed; each member "
            "scaled against Train Mean (lower is better: 1 - u/b; higher is better: (u - b)/(1 - b)), clipped "
            "at 0, then averaged. Train Mean scores 0. expr_mae (the MAE between the predicted and real "
            "pseudobulks) equals delta_mae here up to rounding: delta_mae subtracts the same real control "
            "pseudobulk on both sides, so the control cancels.")
    if CE2_SCORE in members:
        notes[CE2_SCORE] = (
            f"Cell Eval 2 {version} score.score_metrics on competition_members() "
            f"({', '.join(members[CE2_SCORE])}) against Train Mean of the same line and seed, with the "
            "catalog's own scoring policies: pds_cosine, de_wilcoxon_direction_fidelity_yield_raw, "
            "de_wilcoxon_direction_reach_raw and de_wilcoxon_sig_jaccard scaled as (u - b)/(1 - b), not "
            "clipped below 0; de_wilcoxon_lfc_nmae as 1 - u/b, linear down to -6; "
            "expr_mse_unbiased_capped_norm as 1 - u/b, clamped to [0, 1]; no Box-Cox penalty acts on these "
            "six. expr_mse_unbiased_capped_norm = normalised error, derived exactly by "
            "aggregate_metrics_wide from expr_mse_unbiased_capped and expr_distance_unbiased. This is the "
            "average scaled score against Train Mean (from_baseline), not the replicate-anchored "
            "competition score. Train Mean scores 0.")
    by_set: dict[str, list[tuple]] = defaultdict(list)
    for r in rows:
        by_set[r[0]].append(r)
    for model in models:
        sid, res = model["id"], model["results"]
        text = []
        lines_with = sorted({r[1] for r in by_set.get(sid, [])}, key=list(line_labels).index)
        if res.get("ceiling"):
            if lines_with:
                text.append("Cell Eval 2 data ceiling (cell_eval2.ceiling.compute_ceiling): the real cells split "
                            "into two random halves, one scored as the prediction of the other, Spearman-Brown "
                            "corrected to full depth; seed = the half-split seed. Defined only for the metrics "
                            "Cell Eval 2 verified for it.")
            else:
                text.append("Not computed yet: run `python -m build.sources.ceiling`, then rebuild the scores.")
        if "random_keys" in res:
            text.append(f"Mean of {len(res['random_keys'])} random embeddings ({', '.join(res['random_keys'])}) "
                        "per split seed; n = mean knockdowns per embedding.")
        if not by_set.get(sid):
            if not res.get("ceiling"):
                text.append("No results found.")
        elif len(lines_with) < len(line_labels):
            text.append(f"Results for {', '.join(line_labels[l] for l in lines_with)} only.")
        expected = set(common.config()["ceiling_seeds" if res.get("ceiling") else "seeds"])
        seed_text = _seed_note(by_set.get(sid, []), labels, metric_order, expected)
        if seed_text:
            text.append(seed_text)
        if text:
            notes[sid] = " ".join(text)
    return notes


def write(data: dict, only_lines: list[str] | None = None) -> Path:
    """Write docs/data/scores.json from ``compute()``'s result (rows of other lines kept when ``only_lines``)."""
    models = _sets(common.models()["models"])
    rows = data["rows"]
    if only_lines:
        rows = _merge_existing(rows, data["lines"])
    line_ids = [ln["id"] for ln in common.lines()]
    labels = {ln["id"]: ln["label"] for ln in common.lines()}
    set_ids = [m["id"] for m in models]
    order = [*data["columns"], *COMPUTED]
    present = {r[3] for r in rows}
    metrics = [m for m in order if m in present] + sorted(present - set(order))
    s_ix, l_ix, m_ix = ({k: i for i, k in enumerate(x)} for x in (set_ids, line_ids, metrics))
    rows = [r for r in rows if r[0] in s_ix and r[1] in l_ix]
    rows.sort(key=lambda r: (s_ix[r[0]], l_ix[r[1]], r[2], m_ix[r[3]]))
    out = {
        "schema": 1,
        "lines": line_ids,
        "sets": set_ids,
        "metrics": metrics,
        "columns": ["set", "line", "seed", "metric", "value", "n"],
        "rows": [[s_ix[s], l_ix[l], int(seed), m_ix[m], v, n] for s, l, seed, m, v, n in rows],
        "notes": _notes(models, rows, data["checks"], labels, metrics),
    }
    path = common.write_json(OUT, out)
    ch = data["checks"]
    print(f"  scores: {len(out['rows'])} rows, {len(set_ids)} sets, {len(metrics)} metrics -> {path.name}"
          f" (normalised_error vs Cell Eval 2 max |diff| {ch.get('ne_vs_cell_eval2', float('nan')):.2e})", flush=True)
    for err in ch.get("composite_errors", []):
        print("  scores: composite not computed:", err, flush=True)
    return path


def build(only_lines: list[str] | None = None) -> list[str]:
    """Compute and write docs/data/scores.json (``only_lines``: rebuild these lines, keep the others)."""
    return [str(write(compute(only_lines), only_lines))]


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    build(sys.argv[1:] or None)
