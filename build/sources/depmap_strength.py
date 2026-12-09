"""Why DepMap aligns best globally: knockdown response strength -> docs/data/depmap_strength.json.

DepMap (CRISPR knockout gene effects in 1,178 cell lines, z-scored per line across genes) is the best
embedding on the global alignment measures (QSI, TSI) but weak on the local one (shared neighbours).
Hypothesis: the large-scale structure of the response space is mostly "how strongly does the knockdown
change the cells", and DepMap's essentiality signal encodes exactly that.

Per cell line, on the knockdowns whose gene has all nine fusion embeddings (the alignment gene set):

1. ``rho``: Spearman correlation between DepMap's mean gene effect (mean of the z-scored effects over its
   cell lines; negative = more essential than a line's average gene) and the response strength = L2 norm
   of the knockdown's log-ratio to the control pseudobulk over the gene panel (pseudocount from
   build/config.yaml, knockdown target columns removed, not centred);
2. ``cv``: how well each of the nine embeddings predicts log response strength. Ridge regression on the
   embedding as the fusion sees it (z-score + PCA 50 + balance, ``build_viewset`` fitted on the line's
   knockdowns), k-fold cross-validation with the same folds for every embedding; the value is the Spearman
   correlation between the out-of-fold predictions and the truth;
3. ``halves``: QSI, TSI and shared neighbours (``embpy.tl.alignment`` through
   ``embpy_repro.analysis.unsupervised.compare_embeddings``, cosine distance) of STRING and DepMap against
   the real response (centred log-ratio, PCA 50) on all knockdowns, the stronger half (strength >= median)
   and the weaker half. Embeddings and response are fitted on all the line's knockdowns and then subset, so
   the "all" values are those of docs/data/alignment.json (checked at the end of a run).

Run: ``python -m build.sources.depmap_strength [line ...]`` from the repository root (embpy environment).
Moderately heavy (a few minutes per line on a laptop). Lines are processed one at a time. With line ids,
only those lines are recomputed; the other lines are kept from the existing docs/data/depmap_strength.json.
"""
from __future__ import annotations

import gc
import json
import sys
import time

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

from build import common

OUT = "depmap_strength.json"

# Analysis settings; the defaults reproduce the original analysis. build/config.yaml may override any of
# them in an optional mapping ``depmap_strength: {...}``.
DEFAULTS = {
    "effect_view": "depmap_1178",                          # view whose mean gene effect is compared with strength
    "cv_folds": 5,
    "cv_alpha": 10.0,                                      # ridge penalty = cv_alpha x number of training genes
    "cv_seed": 0,                                          # one permutation of the genes = the same folds for all
    "halves_views": ["string_functional", "depmap_1178"],  # views compared with the response on the halves
    "halves_metrics": ["qsi", "tsi", "mutual_knn"],
    "distance": "cosine",                                  # inside the alignment measures
    "max_n": 3000,                                         # compare_embeddings subsample cap (never reached)
    "seed": 0,                                             # seed of compare_embeddings (subsample, QSI sampling)
    "response_pcs": 50,                                    # PCA dimensions of the response table
}
HALVES = ("all", "strong", "weak")


def settings(cfg: dict) -> dict:
    st = {**DEFAULTS, **(cfg.get("depmap_strength") or {})}
    unknown = set(st) - set(DEFAULTS)
    if unknown:
        raise ValueError(f"build/config.yaml depmap_strength: unknown settings {sorted(unknown)}")
    return st


# --------------------------------------------------------------------------------------------- inputs
def load_views(cfg: dict) -> dict[str, pd.DataFrame]:
    """The nine fusion embeddings (float32 as stored, to save memory) on the genes that have all nine.

    ``build_viewset`` converts each table to float64 before preprocessing, so the numbers are the same as
    with float64 tables.
    """
    emb = common.paths()["embeddings_dir"]
    tables = {}
    for name, key in cfg["fusion_views"].items():
        t = pd.read_parquet(emb / f"{key}.parquet")
        t.index = t.index.astype(str)
        tables[name] = t
    genes = sorted(set.intersection(*(set(t.index) for t in tables.values())))
    out = {name: t.loc[genes] for name, t in tables.items()}
    del tables
    gc.collect()
    return out


def line_inputs(line: dict, views: dict[str, pd.DataFrame], cfg: dict, st: dict):
    """Genes, response table (centred log-ratio, PCA) and response strength of one line.

    Same definitions as the alignment analysis and build/sources/spaces.py.
    """
    from embpy_repro.genetic.emission import log_ratio_targets

    with np.load(common.line_dir(line) / "singlecell" / "means.npz", allow_pickle=False) as z:
        ids = [str(x) for x in z["mean_ids"]]
        control = str(z["control_id"])
        perts = set(ids) - {control}
        # every view has the same genes (load_views): the line's knockdowns with all nine embeddings
        genes = sorted(perts.intersection(next(iter(views.values())).index))
        pos = {p: i for i, p in enumerate(ids)}
        means = z["means"]
        ctrl = means[pos[control]].astype(np.float64)
        M = means[[pos[g] for g in genes]].astype(np.float64)
        keep = np.array([str(g) not in perts for g in z["genes"]])  # the knockdown targets' columns removed
        del means
    y = log_ratio_targets(M, ctrl, float(cfg["pseudocount"]))[:, keep]
    del M
    strength = np.linalg.norm(y, axis=1)
    y -= y.mean(axis=0)
    u, s, _vt = np.linalg.svd(y, full_matrices=False)
    pcs = int(st["response_pcs"])
    response = u[:, :pcs] * s[:pcs]
    del y, u, s, _vt
    gc.collect()
    return genes, response, strength


def preprocessed(views: dict[str, pd.DataFrame], genes: list[str], cfg: dict) -> dict[str, np.ndarray]:
    """Every view as the fusion sees it (z-score + PCA 50 + balance), fitted on ``genes``."""
    from embpy_repro.genetic.fusion.views import build_viewset

    vs = build_viewset({k: t.loc[genes] for k, t in views.items()}, genes, genes, preprocess=cfg["preprocess"])
    if [str(g) for g in vs.genes] != genes:
        raise ValueError("build_viewset reordered the genes")
    return {name: np.ascontiguousarray(vs.data[:, j, :]) for j, name in enumerate(vs.names)}


# ------------------------------------------------------------------------------------------- analyses
def cv_spearman(X: np.ndarray, t: np.ndarray, folds: int, alpha: float, seed: int) -> float:
    """Spearman correlation between ``t`` and its out-of-fold ridge predictions from ``X``.

    Folds: one seeded permutation of the rows, every ``folds``-th row per fold. Ridge with an intercept
    (centred on the training rows) and penalty ``alpha * n_train``.
    """
    rng = np.random.default_rng(seed)
    idx = rng.permutation(len(t))
    pred = np.empty(len(t))
    for f in range(folds):
        te = idx[f::folds]
        tr = np.setdiff1d(idx, te)
        mu, tm = X[tr].mean(0), t[tr].mean()
        A = X[tr] - mu
        w = np.linalg.solve(A.T @ A + alpha * len(tr) * np.eye(A.shape[1]), A.T @ (t[tr] - tm))
        pred[te] = (X[te] - mu) @ w + tm
    return float(spearmanr(pred, t).statistic)


def halves_rows(line_id: str, pre: dict[str, np.ndarray], response: np.ndarray, strength: np.ndarray,
                genes: list[str], st: dict, view_models: dict[str, str]) -> list[dict]:
    """QSI / TSI / shared neighbours of the chosen views vs the response on all, strong and weak knockdowns.

    One ``compare_embeddings`` call per view and subset: each pair's value does not depend on the other
    tables of a call (deterministic TSI, seeded QSI sampling) as long as no gene is dropped as invalid.
    """
    from embpy_repro.analysis.unsupervised import compare_embeddings

    med = float(np.median(strength))
    masks = {"all": np.ones(len(genes), dtype=bool), "strong": strength >= med, "weak": strength < med}
    rows = []
    for half in HALVES:
        m = masks[half]
        sub = [g for g, keep in zip(genes, m) if keep]
        R = pd.DataFrame(response[m], index=sub)
        for view in st["halves_views"]:
            res = compare_embeddings({"embedding": pd.DataFrame(pre[view][m], index=sub), "response": R},
                                     metrics=tuple(st["halves_metrics"]), distance=st["distance"],
                                     max_n=int(st["max_n"]), seed=int(st["seed"]))
            for metric, df in res.items():
                if df.attrs["n"] != len(sub) or df.attrs["n_invalid"]:
                    print(f"  warning {line_id} {half} {view}: {df.attrs['n']} of {len(sub)} genes used "
                          f"({df.attrs['n_invalid']} invalid)", flush=True)
                rows.append({"line": line_id, "half": half, "metric": metric, "model": view_models[view],
                             "value": float(df.loc["embedding", "response"]), "n": int(df.attrs["n"])})
    return rows


def build_line(line: dict, views: dict[str, pd.DataFrame], cfg: dict, st: dict) -> dict:
    t0 = time.time()
    view_models = cfg["fusion_view_models"]
    genes, response, strength = line_inputs(line, views, cfg, st)
    effect = views[st["effect_view"]].loc[genes].astype(np.float64).mean(axis=1).to_numpy()
    rho = float(spearmanr(effect, strength).statistic)
    pre = preprocessed(views, genes, cfg)
    log_strength = np.log(strength)
    cv = {view_models[v]: cv_spearman(X, log_strength, int(st["cv_folds"]), float(st["cv_alpha"]),
                                      int(st["cv_seed"]))
          for v, X in pre.items()}
    halves = halves_rows(line["id"], pre, response, strength, genes, st, view_models)
    del pre, response
    gc.collect()
    print(f"{line['id']}: {len(genes)} knockdowns, rho {rho:+.3f}, CV "
          + ", ".join(f"{k} {v:+.3f}" for k, v in cv.items()) + f" ({time.time() - t0:.0f}s)", flush=True)
    return {"n": len(genes), "rho": rho, "cv": cv, "halves": halves}


# ---------------------------------------------------------------------------------------------- output
def method(cfg: dict, st: dict, n_effect_columns: int) -> dict:
    from embpy_repro.analysis.unsupervised import MUTUAL_KNN_K  # the k compare_embeddings uses

    pc = cfg["pseudocount"]
    pre = cfg["preprocess"]
    return {
        "summary": "Is DepMap's lead on the global alignment measures explained by response strength? Real "
                   "data only: no predictions and no train/test split.",
        "genes": "Per cell line, its knockdowns whose gene has all nine fusion embeddings (the alignment gene set).",
        "strength": f"Response strength: L2 norm of log((pseudobulk + {pc}) / (control pseudobulk + {pc})) over the "
                    "screen's gene panel, the columns of the knocked-down genes removed, not centred.",
        "rho": f"Spearman correlation between DepMap's mean gene effect (mean over its {n_effect_columns:,} cell "
               "lines; more negative = more essential) and the response strength.",
        "cv": f"For each embedding: ridge regression from the embedding (z-score + PCA {pre['pca']} + balance, "
              f"fitted on the line's knockdowns) to log response strength; {st['cv_folds']}-fold cross-validation "
              f"(the same random folds for every embedding, seed {st['cv_seed']}); penalty {st['cv_alpha']:g} x "
              "number of training knockdowns; value = Spearman correlation between the out-of-fold predictions "
              "and the truth.",
        "halves": "QSI, TSI and shared neighbours between the embedding and the real response (centred log-ratio, "
                  f"PCA {st['response_pcs']}), on all knockdowns ('all'), the stronger half ('strong': strength >= "
                  "median) and the weaker half ('weak'). Embeddings and response are fitted on all knockdowns, "
                  "then subset; the 'all' values equal the alignment page's.",
        "chance": "TSI and QSI 0.5; shared neighbours k / (n - 1) with n the knockdowns compared (column n).",
        "distance": st["distance"],
        "k": int(MUTUAL_KNN_K),
        "max_n": st["max_n"],
        "seed": st["seed"],
        "cv_folds": st["cv_folds"],
        "cv_alpha": st["cv_alpha"],
        "cv_seed": st["cv_seed"],
        "preprocess": pre,
        "pseudocount": pc,
        "response_pcs": st["response_pcs"],
        "software": "embpy_repro.genetic.fusion.views.build_viewset (preprocessing); embpy.tl.alignment through "
                    "embpy_repro.analysis.unsupervised.compare_embeddings (QSI, TSI, shared neighbours); "
                    "NumPy ridge; SciPy Spearman.",
    }


def consistency_checks(data: dict, tol: float = 1e-3) -> None:
    """Print how the results agree with the independently built alignment.json and spaces/<line>.json."""
    try:
        aln = common.read_json("alignment.json")
    except FileNotFoundError:
        aln = None
    if aln:
        ref = {(r["line"], r["space"], r["metric"]): r["value"] for r in aln["response"]}
        diffs = [abs(r["value"] - ref[(r["line"], r["model"], r["metric"])]) for r in data["halves"]
                 if r["half"] == "all" and (r["line"], r["model"], r["metric"]) in ref]
        if diffs:
            print(f"check: 'all' values vs alignment.json: max |difference| {max(diffs):.2e} over {len(diffs)} "
                  f"values ({'OK' if max(diffs) <= tol else 'CHECK'})", flush=True)
    for line_id, rho in data["rho"].items():
        path = common.DATA / "spaces" / f"{line_id}.json"
        if not path.is_file():
            continue
        sp = json.loads(path.read_text(encoding="utf-8"))
        theirs = float(spearmanr(sp["depmap_mean"], sp["strength"]).statistic)
        print(f"check: {line_id} rho {rho:+.6f} vs spaces/{line_id}.json (depmap_mean, strength) {theirs:+.6f}, "
              f"difference {rho - theirs:+.1e}", flush=True)
        del sp


def build(only: list[str] | None = None) -> list[str]:
    common.setup_embpy_env()
    cfg = common.config()
    st = settings(cfg)
    lines = [line for line in common.lines() if not only or line["id"] in only]
    if only and len(lines) != len(set(only)):
        raise SystemExit(f"unknown line ids in {only}; known: {[line['id'] for line in common.lines()]}")

    # earlier results of the lines not recomputed in this run
    previous = {}
    if only and (common.DATA / OUT).is_file():
        old = common.read_json(OUT)
        for lid in old.get("lines", []):
            if lid not in only:
                previous[lid] = {"n": old["n_genes"][lid], "rho": old["rho"][lid],
                                 "cv": {m: v[lid] for m, v in old["cv"].items() if lid in v},
                                 "halves": [r for r in old["halves"] if r["line"] == lid]}

    views = load_views(cfg)
    n_effect_columns = int(views[st["effect_view"]].shape[1])
    results = dict(previous)
    for line in lines:
        results[line["id"]] = build_line(line, views, cfg, st)
    del views
    gc.collect()

    order = [line["id"] for line in common.lines() if line["id"] in results]
    models = [cfg["fusion_view_models"][v] for v in cfg["fusion_views"]]
    data = {
        "schema": 1,
        "lines": order,
        "n_genes": {lid: results[lid]["n"] for lid in order},
        "rho": {lid: results[lid]["rho"] for lid in order},
        "cv": {m: {lid: results[lid]["cv"][m] for lid in order if m in results[lid]["cv"]} for m in models},
        "halves": [r for lid in order for r in results[lid]["halves"]],
        "method": method(cfg, st, n_effect_columns),
    }
    path = common.write_json(OUT, data)
    print(f"depmap_strength: {len(order)} lines -> {path.name} ({path.stat().st_size:,} bytes)", flush=True)

    # summary: mean CV Spearman over the lines, best first
    cv = pd.DataFrame(data["cv"]).T[order]
    cv["mean"] = cv.mean(axis=1)
    print(cv.sort_values("mean", ascending=False).round(3).to_string(), flush=True)
    halves = pd.DataFrame(data["halves"]).pivot_table(index=["metric", "model"], columns=["half", "line"],
                                                      values="value")
    print(halves.round(3).to_string(), flush=True)
    consistency_checks(data)
    return [str(path)]


if __name__ == "__main__":
    build(sys.argv[1:] or None)
