"""Key contrasts between models with paired bootstrap 95% intervals -> docs/data/contrasts.json.

A summary of numbers the site already has: it reads only ``docs/data/knockdowns/<line>.json`` (one value per
knockdown, the mean over the seeds) and needs no model run. For every contrast "A − B" and metric:

* **per line**: the knockdowns both sets have, minus the knockdowns that either set predicted with the Train Mean
  fallback in any seed (``fallback`` in the knockdowns file; their difference to Train Mean is 0 by construction).
  The estimate is the mean over those knockdowns of ``value(A) − value(B)``; the 95% interval is the percentile
  bootstrap over knockdowns (2,000 resamples, fixed seed) of that paired difference, computed with
  ``embpy_repro.prediction.stratify.bootstrap_mean_ci`` (all metrics of a line share the resamples);
* **pooled** (``line: "all"``): the mean of the line estimates (each line weighs the same, as the site's
  4-line means), with a stratified bootstrap: knockdowns are resampled within each line, the line means
  averaged (plain numpy). Only when the contrast exists in at least two lines (``lines`` lists them).

The DE metric (``de_wilcoxon_overlap``) of single embeddings and fusions exists for split seed 0 only. A contrast
on it is computed on seed 0 for both sets: when one set (e.g. Train Mean) has more seeds in the knockdowns file,
its seed-0 values are read from the benchmark's per-knockdown tables (``results_root`` in
build/paths.local.yaml). Without them the contrast is left out for that metric (reason in ``skipped``).

The contrast list is ``DEFAULT_CONTRASTS`` below, or ``docs/config/contrasts.yaml`` when that file exists
(``contrasts: [{id, a, b, label?, lines?}]``, ``metrics: [...]``). No p-values are computed on purpose: the
intervals show size and uncertainty.

Run: ``python -m build.sources.contrasts`` from the repository root (embpy environment).
"""
from __future__ import annotations

import sys
import numpy as np

from build import common

#: contrasts computed when docs/config/contrasts.yaml does not exist: (id, A, B, lines or None = every line)
DEFAULT_CONTRASTS: list[dict] = [
    {"id": "string_vs_tm", "a": "string_functional", "b": "train_mean"},
    {"id": "best_vs_tm", "a": "best_single", "b": "train_mean"},
    {"id": "attention_knn_vs_string", "a": "fusion_attention_knn", "b": "string_functional"},
    {"id": "procrustes_knn_vs_string", "a": "fusion_procrustes_knn", "b": "string_functional"},
    {"id": "gcca_knn_vs_string", "a": "fusion_gcca_knn", "b": "string_functional"},
    {"id": "stacking_knn_vs_string", "a": "fusion_stacking_knn", "b": "string_functional"},
    {"id": "concat_knn_vs_string", "a": "fusion_concat_knn", "b": "string_functional"},
    {"id": "attention_mean_vs_string", "a": "fusion_attention_mean_linear", "b": "string_functional"},
    # the mean-trained network against ridge on the same concatenated embeddings and log-ratios (no network)
    {"id": "attention_mean_vs_concat_mean_ridge", "a": "fusion_attention_mean_linear", "b": "fusion_concat_mean_ridge"},
]
#: metrics of every contrast (any per-knockdown metric of the knockdowns files)
DEFAULT_METRICS = ["pds_cosine", "delta_pearson", "delta_mse", "de_wilcoxon_overlap"]
#: metrics that are compared on split seed 0 only (single embeddings and fusions have them for seed 0 only)
SEED0_METRICS = {"de_wilcoxon_overlap", "de_wilcoxon_direction_match"}
N_BOOT = 2000
SEED = 20261208
LEVEL = 0.95
OUT = "contrasts.json"
OPTIONAL_CONFIG = common.CONFIG / "contrasts.yaml"


def contrast_config() -> tuple[list[dict], list[str], str]:
    """(contrasts, metrics, where they come from)."""
    if OPTIONAL_CONFIG.is_file():
        cfg = common.load_yaml(OPTIONAL_CONFIG) or {}
        return list(cfg.get("contrasts") or DEFAULT_CONTRASTS), list(cfg.get("metrics") or DEFAULT_METRICS), \
            "docs/config/contrasts.yaml"
    return DEFAULT_CONTRASTS, DEFAULT_METRICS, "build/sources/contrasts.py DEFAULT_CONTRASTS"


def _arr(values: list) -> np.ndarray:
    return np.array([np.nan if v is None else float(v) for v in values], dtype=float)


class LineData:
    """One line's knockdowns file, plus seed-0 values read on demand from the benchmark tables."""

    def __init__(self, line: dict):
        self.line = line
        self.d = common.read_json(f"knockdowns/{line['id']}.json")
        self.genes = list(self.d["genes"])
        self.sets = set(self.d["sets"])
        self._seed0: dict[tuple[str, str], np.ndarray | None] = {}

    def seeds(self, s: str, m: str) -> list[int]:
        return list(self.d.get("seeds", {}).get(s, {}).get(m) or [])

    def fallback_mask(self, s: str) -> np.ndarray:
        fb = self.d.get("fallback", {}).get(s, {})
        return np.array([g in fb for g in self.genes], dtype=bool)

    def values(self, s: str, m: str, seed0: bool = False) -> tuple[np.ndarray | None, str]:
        """Per-gene values (NaN = missing) and a note on the seeds used; None when unavailable."""
        if s not in self.sets or m not in self.d["values"].get(s, {}):
            return None, f"{s} has no {m} in this line"
        seeds = self.seeds(s, m)
        if not seed0 or seeds == [0]:
            return _arr(self.d["values"][s][m]), f"seeds {seeds}"
        if 0 not in seeds:
            return None, f"{s} has no seed 0 for {m}"
        v = self._raw_seed0(s, m)
        if v is None:
            return None, f"{s} has {m} for seeds {seeds}; seed-0 values need the benchmark tables (results_root)"
        return v, "seed 0 (benchmark tables)"

    def _raw_seed0(self, s: str, m: str) -> np.ndarray | None:
        key = (s, m)
        if key in self._seed0:
            return self._seed0[key]
        out = None
        try:
            from build.sources import knockdowns as kd
            entry = next((e for e in common.models()["models"] if e["id"] == s), None)
            bkey = (entry or {}).get("results", {}).get("baseline_key")
            if bkey:
                rows = kd.read_rows(kd.stats_dir(self.line) / "baselines.parquet", ["perturbation", "seed", m],
                                    "model", [bkey])
                rows = rows[rows["seed"].astype(int) == 0]
                mp = dict(zip(rows["perturbation"].astype(str), rows[m].astype(float)))
                out = np.array([mp.get(g, np.nan) for g in self.genes], dtype=float)
        except (SystemExit, Exception) as exc:  # noqa: BLE001 - no local results: leave the metric out
            print(f"  {self.line['id']} {s} {m}: seed-0 values unavailable ({exc})", flush=True)
            out = None
        self._seed0[key] = out
        return out


def _boot_means(diff: np.ndarray, rng: np.random.Generator, n_boot: int) -> np.ndarray:
    """(n_boot,) means of resampled differences (finite values only)."""
    n = diff.size
    idx = rng.integers(0, n, size=(n_boot, n))
    return diff[idx].mean(axis=1)


def build() -> list[str]:
    from embpy_repro.prediction.stratify import bootstrap_mean_ci

    contrasts, metrics, origin = contrast_config()
    lines = common.lines()
    data = {ln["id"]: LineData(ln) for ln in lines}
    results, skipped = [], []
    for c in contrasts:
        a, b = c["a"], c["b"]
        want_lines = c.get("lines") or [ln["id"] for ln in lines]
        per_metric_diffs: dict[str, dict[str, np.ndarray]] = {m: {} for m in metrics}
        for lid in want_lines:
            ld = data[lid]
            if a not in ld.sets or b not in ld.sets:
                continue
            excl = ld.fallback_mask(a) | ld.fallback_mask(b)
            cols, info = [], []
            for m in metrics:
                va, na = ld.values(a, m, seed0=m in SEED0_METRICS)
                vb, nb = ld.values(b, m, seed0=m in SEED0_METRICS)
                if va is None or vb is None:
                    skipped.append({"contrast": c["id"], "metric": m, "line": lid, "reason": na if va is None else nb})
                    cols.append(np.full(len(ld.genes), np.nan))
                    info.append(None)
                    continue
                ok = np.isfinite(va) & np.isfinite(vb) & ~excl
                d = np.where(ok, va - vb, np.nan)
                cols.append(d)
                info.append({"mean_a": float(np.nanmean(np.where(ok, va, np.nan))) if ok.any() else None,
                             "mean_b": float(np.nanmean(np.where(ok, vb, np.nan))) if ok.any() else None,
                             "seeds_a": na, "seeds_b": nb,
                             "excluded_fallback": int((excl & np.isfinite(va) & np.isfinite(vb)).sum())})
            mat = np.column_stack(cols)
            lo, hi = bootstrap_mean_ci(mat, n_boot=N_BOOT, rng=np.random.default_rng(SEED), level=LEVEL)
            for j, m in enumerate(metrics):
                if info[j] is None:
                    continue
                d = mat[:, j]
                fin = d[np.isfinite(d)]
                if fin.size < 2:
                    continue
                per_metric_diffs[m][lid] = fin
                results.append({"contrast": c["id"], "metric": m, "line": lid, "diff": float(fin.mean()),
                                "lo": float(lo[j]), "hi": float(hi[j]), "n": int(fin.size),
                                **info[j]})
        # pooled: equal-weight mean of the line means, knockdowns resampled within each line
        for m in metrics:
            by_line = per_metric_diffs[m]
            if len(by_line) < 2:
                continue
            rng = np.random.default_rng(SEED)
            reps = np.mean([_boot_means(by_line[lid], rng, N_BOOT) for lid in by_line], axis=0)
            q = np.percentile(reps, [100 * (1 - LEVEL) / 2, 100 * (1 + LEVEL) / 2])
            line_rows = [r for r in results if r["contrast"] == c["id"] and r["metric"] == m and r["line"] != "all"]
            results.append({"contrast": c["id"], "metric": m, "line": "all",
                            "diff": float(np.mean([by_line[lid].mean() for lid in by_line])),
                            "lo": float(q[0]), "hi": float(q[1]), "n": int(sum(v.size for v in by_line.values())),
                            "lines": list(by_line),
                            "mean_a": float(np.mean([r["mean_a"] for r in line_rows])),
                            "mean_b": float(np.mean([r["mean_b"] for r in line_rows])),
                            "excluded_fallback": int(sum(r["excluded_fallback"] for r in line_rows))})
    out = {
        "schema": 1,
        "lines": [ln["id"] for ln in lines],
        "metrics": metrics,
        "contrasts": [{"id": c["id"], "a": c["a"], "b": c["b"], **({"label": c["label"]} if c.get("label") else {}),
                       **({"lines": c["lines"]} if c.get("lines") else {})} for c in contrasts],
        "results": results,
        "skipped": skipped,
        "n_boot": N_BOOT, "seed": SEED, "level": LEVEL,
        "method": {
            "estimate": "Mean over the knockdowns of value(A) − value(B), where a knockdown's value is its mean over "
                        "the split seeds. Positive = A higher.",
            "pairing": "Only knockdowns both sets scored; knockdowns that either set predicted with the Train Mean "
                       "fallback (no embedding for the gene) in any seed are left out (they would measure the fallback, not the embedding).",
            "interval": f"{int(LEVEL * 100)}% percentile bootstrap over knockdowns ({N_BOOT:,} resamples, fixed "
                        "seed), resampling the paired differences, so A and B always share the knockdowns.",
            "pooled": "Pooled: the mean of the line estimates (each line weighs the same); the bootstrap resamples "
                      "knockdowns within each line. Only for contrasts present in two or more lines.",
            "seed0": "DE overlap exists for split seed 0 only for single embeddings and fusions; contrasts on it use "
                     "seed 0 of both sets (Train Mean's seed-0 values from the benchmark tables).",
            "no_tests": "No p-values: an interval that excludes 0 marks a difference larger than the knockdown-to-"
                        "knockdown noise of this benchmark; it does not cover the variation between split seeds.",
            "config": origin,
            "tools": "per-line intervals: embpy_repro.prediction.stratify.bootstrap_mean_ci; pooled: numpy",
        },
    }
    path = common.write_json(OUT, out)
    print(f"  {OUT}: {len(results)} results, {len(skipped)} skipped -> {path.relative_to(common.REPO).as_posix()}")
    return [OUT]


if __name__ == "__main__":
    build()
    sys.exit(0)
