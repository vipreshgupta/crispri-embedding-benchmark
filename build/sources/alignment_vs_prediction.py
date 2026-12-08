"""Does alignment with the real responses predict benchmark performance? -> docs/data/alignment_vs_prediction.json.

A summary of numbers the site already has: x = alignment of a space with the real responses
(``docs/data/alignment.json``, ``response`` rows: mutual kNN, QSI, TSI, linear CKA), y = the benchmark result of the
model that uses that space (``docs/data/scores.json``: per line the mean over the split seeds; ``all`` = for each
seed the mean over the lines, then the mean over seeds, as on the rest of the site). No model runs.

Points: the nine fusion embeddings (space id = model id) and the three unsupervised fused spaces, mapped to the
kNN fusion run built on the same space (``FUSED_SETS``). The alignment ``all`` value is the mean of the four lines.

``rho``: Spearman correlation per line and x/y pair (``scipy.stats.spearmanr``), over the nine single embeddings
(``singles``) and over all twelve points (``with_fused``). With 9-12 points these are descriptive; no p-values.

Run: ``python -m build.sources.alignment_vs_prediction`` from the repository root (embpy environment).
"""
from __future__ import annotations

import sys
from collections import defaultdict

import numpy as np
from scipy.stats import spearmanr

from build import common

X_METRICS = ["mutual_knn", "qsi", "tsi", "linear_cka"]
Y_METRICS = ["pds_cosine", "delta_pearson"]
#: fused alignment space -> the scores set (kNN fusion run on that space)
FUSED_SETS = {"fused_concat": "fusion_concat_knn", "fused_cca": "fusion_gcca_knn",
              "fused_procrustes": "fusion_procrustes_knn"}
OUT = "alignment_vs_prediction.json"


def score_table() -> dict:
    """{(set, line, metric): {seed: value}} from scores.json."""
    sc = common.read_json("scores.json")
    out: dict = defaultdict(dict)
    for si, li, seed, mi, value, _n in sc["rows"]:
        if value is None:
            continue
        out[(sc["sets"][si], sc["lines"][li], sc["metrics"][mi])][int(seed)] = float(value)
    return out


def y_value(tab: dict, s: str, line: str, m: str, lines: list[str]) -> tuple[float | None, int]:
    """(mean, number of seeds): per line mean over seeds; 'all' = per seed mean over lines, then over seeds."""
    if line != "all":
        v = tab.get((s, line, m))
        return (float(np.mean(list(v.values()))), len(v)) if v else (None, 0)
    per_line = [tab.get((s, ln, m)) or {} for ln in lines]
    if not all(per_line):
        return None, 0
    seeds = set.intersection(*(set(d) for d in per_line))
    if not seeds:
        return None, 0
    return float(np.mean([np.mean([d[sd] for d in per_line]) for sd in sorted(seeds)])), len(seeds)


def build() -> list[str]:
    al = common.read_json("alignment.json")
    tab = score_table()
    lines = list(al["lines"])
    models = {m["id"]: m for m in common.models()["models"]}
    by_space = {m.get("alignment_space"): mid for mid, m in models.items() if m.get("alignment_space")}
    xval = {(r["line"], r["space"], r["metric"]): r["value"] for r in al["response"]}

    points = []
    for sp in al["spaces"]:
        sid = sp["id"]
        set_id = FUSED_SETS.get(sid) or by_space.get(sid) or sid
        if set_id not in models:
            print(f"  space {sid}: no model {set_id} in models.yaml (left out)")
            continue
        p = {"space": sid, "set": set_id, "kind": "fusion" if sid in FUSED_SETS else "single",
             "label": sp.get("label") or models[set_id].get("label"), "x": {}, "y": {}, "seeds": {}}
        for ln in [*lines, "all"]:
            xs = {}
            for m in X_METRICS:
                if ln == "all":
                    vs = [xval.get((l2, sid, m)) for l2 in lines]
                    xs[m] = float(np.mean(vs)) if all(v is not None for v in vs) else None
                else:
                    xs[m] = xval.get((ln, sid, m))
            ys, ns = {}, {}
            for m in Y_METRICS:
                ys[m], ns[m] = y_value(tab, set_id, ln, m, lines)
            p["x"][ln], p["y"][ln], p["seeds"][ln] = xs, ys, ns
        points.append(p)

    rho = {}
    for ln in [*lines, "all"]:
        rho[ln] = {}
        for xm in X_METRICS:
            for ym in Y_METRICS:
                key = f"{xm}|{ym}"
                rho[ln][key] = {}
                for scope, pts in (("singles", [p for p in points if p["kind"] == "single"]), ("with_fused", points)):
                    pairs = [(p["x"][ln][xm], p["y"][ln][ym]) for p in pts
                             if p["x"][ln][xm] is not None and p["y"][ln][ym] is not None]
                    if len(pairs) >= 4:
                        r = spearmanr([a for a, _ in pairs], [b for _, b in pairs]).statistic
                        rho[ln][key][scope] = {"rho": float(r), "n": len(pairs)}
                    else:
                        rho[ln][key][scope] = {"rho": None, "n": len(pairs)}
    out = {
        "schema": 1, "lines": lines, "x_metrics": X_METRICS, "y_metrics": Y_METRICS,
        "points": points, "rho": rho, "chance": al.get("chance"), "n_genes": al.get("n_genes"),
        "fused_sets": FUSED_SETS,
        "method": {
            "x": "Alignment of the space with the real responses on the line's alignment gene set (alignment.json); "
                 "for the mean of the lines, the mean of the four line values.",
            "y": "Benchmark result of the model on that space: per line the mean over the split seeds; for the mean "
                 "of the lines, per seed the mean over the lines, then the mean over the seeds.",
            "fused": "Fused spaces are paired with the kNN fusion run on the same space: "
                     + ", ".join(f"{k} -> {v}" for k, v in FUSED_SETS.items()) + ".",
            "rho": "Spearman correlation over the points: the nine single embeddings alone, and with the three fused "
                   "spaces. Descriptive (9 to 12 points), no p-values.",
            "caveat": "Alignment is measured on the genes with all nine embeddings; the benchmark scores every "
                      "knockdown of the line (genes without an embedding use the Train Mean fallback).",
        },
    }
    path = common.write_json(OUT, out)
    for ln in [*lines, "all"]:
        r = rho[ln]["mutual_knn|pds_cosine"]
        print(f"  {ln}: rho(mutual kNN, pds cosine) singles {r['singles']['rho']:.2f}, with fused {r['with_fused']['rho']:.2f}")
    print(f"  {OUT}: {len(points)} points -> {path.relative_to(common.REPO).as_posix()}")
    return [OUT]


if __name__ == "__main__":
    build()
    sys.exit(0)
