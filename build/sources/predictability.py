"""Which knockdowns are predictable: results by response group and response strength -> docs/data/predictability.json.

A summary of numbers the site already has: it reads ``docs/data/knockdowns/<line>.json`` (one value per knockdown,
mean over the seeds) and ``docs/data/spaces/<line>.json`` (response groups, GO names, response strength). No model
runs. **Gene set**: the knockdowns of ``spaces/<line>.json`` only (genes with all nine fusion embeddings), because the
response groups and strengths are defined there; knockdowns that a set predicted with the Train Mean fallback are
left out of that set's numbers (there are none in this gene set for the default sets, the count is stored).

Per line, for each of ``SETS`` and each of ``METRICS``:

* ``quartiles``: response-strength quartiles (Q1 = weakest; strength = the length of the knockdown's delta
  response with its expected sampling noise removed, from spaces.json): mean per-knockdown value, n, and the paired difference to Train Mean
  (mean of value − Train Mean over the knockdowns both have) with a 95% percentile bootstrap interval
  (``embpy_repro.prediction.stratify.bootstrap_mean_ci``, 2,000 resamples, fixed seed);
* ``groups``: the same per response group (k-means groups of the real responses, with their GO names);
* ``rho``: Spearman correlation over the knockdowns of response strength with Train Mean's value, and with each
  set's gain over Train Mean (``scipy.stats.spearmanr``).

Run: ``python -m build.sources.predictability`` from the repository root (embpy environment).
"""
from __future__ import annotations

import sys

import numpy as np
from scipy.stats import spearmanr

from build import common

SETS = ["train_mean", "string_functional", "best_single", "fusion_attention_knn"]
METRICS = ["pds_cosine", "delta_pearson"]
REFERENCE = "train_mean"
N_BOOT = 2000
SEED = 20261208
LEVEL = 0.95
OUT = "predictability.json"


def _arr(values: list) -> np.ndarray:
    return np.array([np.nan if v is None else float(v) for v in values], dtype=float)


def _summary(idx: np.ndarray, vals: dict, gains: dict, cis: dict) -> dict:
    """Numbers of one gene subset (row indices into the line's gene list)."""
    out = {}
    for s in SETS:
        out[s] = {}
        for m in METRICS:
            v = vals[s][m][idx]
            fin = np.isfinite(v)
            entry = {"mean": float(v[fin].mean()) if fin.any() else None, "n": int(fin.sum())}
            if s != REFERENCE:
                g = gains[s][m][idx]
                gf = np.isfinite(g)
                lo, hi = cis(g)
                entry.update({"gain": float(g[gf].mean()) if gf.any() else None, "gain_lo": lo, "gain_hi": hi,
                              "n_paired": int(gf.sum())})
            out[s][m] = entry
    return out


def build_line(line: dict) -> dict:
    from embpy_repro.prediction.stratify import bootstrap_mean_ci

    lid = line["id"]
    kd = common.read_json(f"knockdowns/{lid}.json")
    sp = common.read_json(f"spaces/{lid}.json")
    pos = {g: i for i, g in enumerate(kd["genes"])}
    genes = [g for g in sp["genes"] if g in pos]
    if len(genes) != len(sp["genes"]):
        print(f"  {lid}: {len(sp['genes']) - len(genes)} spaces genes not among the knockdowns (left out)")
    keep = np.array([sp["genes"].index(g) for g in genes])
    rows = np.array([pos[g] for g in genes])
    strength = _arr(sp["strength"])[keep]
    group = np.array(sp["group"])[keep]

    missing = [s for s in SETS if s not in kd["sets"]]
    if missing:
        raise ValueError(f"{lid}: sets {missing} have no per-knockdown values")
    vals, excluded = {}, {}
    for s in SETS:
        fb = kd.get("fallback", {}).get(s, {})
        mask = np.array([g in fb for g in genes], dtype=bool)
        excluded[s] = int(mask.sum())
        vals[s] = {}
        for m in METRICS:
            v = _arr(kd["values"][s][m])[rows]
            v[mask] = np.nan
            vals[s][m] = v
    gains = {s: {m: vals[s][m] - vals[REFERENCE][m] for m in METRICS} for s in SETS if s != REFERENCE}

    def ci(g: np.ndarray) -> tuple[float | None, float | None]:
        if np.isfinite(g).sum() < 2:
            return None, None
        lo, hi = bootstrap_mean_ci(g, n_boot=N_BOOT, rng=np.random.default_rng(SEED), level=LEVEL)
        return float(lo[0]), float(hi[0])

    # strength quartiles (Q1 = weakest)
    fin = np.isfinite(strength)
    edges = np.quantile(strength[fin], [0, 0.25, 0.5, 0.75, 1.0])
    q = np.full(len(genes), -1)
    q[fin] = np.clip(np.searchsorted(edges[1:-1], strength[fin], side="right"), 0, 3)
    quartiles = []
    for k in range(4):
        idx = np.where(q == k)[0]
        quartiles.append({"id": f"Q{k + 1}", "label": f"Q{k + 1}" + (" (weakest)" if k == 0 else " (strongest)" if k == 3 else ""),
                          "lo": float(edges[k]), "hi": float(edges[k + 1]), "n": int(idx.size),
                          **_summary(idx, vals, gains, ci)})

    groups = []
    for g in sp["groups"]:
        idx = np.where(group == g["id"])[0]
        if not idx.size:
            continue
        info = {k: g.get(k) for k in ("id", "name", "size", "silhouette", "go_term", "go_id", "go_overlap", "go_p", "go_clear")}
        info["genes"] = [genes[i] for i in idx]
        info["strength"] = float(np.nanmean(strength[idx]))
        groups.append({**info, "n": int(idx.size), **_summary(idx, vals, gains, ci)})

    rho = {}
    for m in METRICS:
        ok = fin & np.isfinite(vals[REFERENCE][m])
        r = spearmanr(strength[ok], vals[REFERENCE][m][ok])
        rho[f"{REFERENCE}:{m}"] = {"rho": float(r.statistic), "n": int(ok.sum())}
        for s in gains:
            okg = fin & np.isfinite(gains[s][m])
            r = spearmanr(strength[okg], gains[s][m][okg])
            rho[f"{s}-gain:{m}"] = {"rho": float(r.statistic), "n": int(okg.sum())}
    return {"n_genes": len(genes), "n_knockdowns": len(kd["genes"]), "quartiles": quartiles, "groups": groups,
            "rho": rho, "excluded_fallback": excluded}


def build() -> list[str]:
    lines = common.lines()
    out = {
        "schema": 1,
        "lines": [ln["id"] for ln in lines],
        "sets": SETS, "metrics": METRICS, "reference": REFERENCE,
        "by_line": {},
        "n_boot": N_BOOT, "seed": SEED, "level": LEVEL,
        "method": {
            "genes": "Only the knockdowns in spaces/<line>.json (genes with all nine fusion embeddings), where the "
                     "response groups and strengths are defined; n_genes of n_knockdowns per line.",
            "values": "Per-knockdown values are means over the split seeds (knockdowns/<line>.json). Knockdowns a set "
                      "predicted with the Train Mean fallback are left out of that set (excluded_fallback).",
            "strength": "Response strength = length of the knockdown's delta (log1p(CP10k) mean minus control) with "
                        "its expected sampling noise removed, sqrt(max(||delta||^2 - noise^2, 0)) (spaces.json). "
                        "Quartiles over the line's gene set; Q1 = weakest.",
            "groups": "Response groups = k-means (k = 20) of the L2-normalised real responses (spaces.json), named by "
                      "the most enriched GO term when clear (go_clear: p < 1e-4 with >= 3 genes).",
            "gain": "gain = mean over the knockdowns of (set − Train Mean), paired; 95% percentile bootstrap over "
                    "knockdowns (embpy_repro.prediction.stratify.bootstrap_mean_ci, 2,000 resamples, fixed seed).",
            "rho": "Spearman correlation over the knockdowns (scipy.stats.spearmanr): '<set>:<metric>' = strength vs "
                   "the set's value; '<set>-gain:<metric>' = strength vs the set's gain over Train Mean.",
        },
    }
    for ln in lines:
        out["by_line"][ln["id"]] = build_line(ln)
        r = out["by_line"][ln["id"]]["rho"]
        print(f"  {ln['id']}: {out['by_line'][ln['id']]['n_genes']} genes, rho(strength, TM pds) = "
              f"{r['train_mean:pds_cosine']['rho']:.3f}", flush=True)
    path = common.write_json(OUT, out)
    print(f"  {OUT} -> {path.relative_to(common.REPO).as_posix()}")
    return [OUT]


if __name__ == "__main__":
    build()
    sys.exit(0)
