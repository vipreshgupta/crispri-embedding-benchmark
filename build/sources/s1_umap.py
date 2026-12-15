"""S1 UMAPs -> docs/data/s1/umap_lines.json and docs/data/s1/umap_<line>.json (heavy: run once, a part at a time).

Two maps of the measured expression change of a knockdown (log of the knockdown's mean expression over the
line's own control mean, the S1 union means of ``embpy_repro.genetic.crossline``):

* ``umap_lines.json`` - the same knockdown in four lines: the 638 knockdowns measured in all four lines, each
  line's measured change over the genes measured in all four lines, in one map coloured by line;
* ``umap_<line>.json`` - measured vs predicted in the held-out line: the measured changes of the line's test
  knockdowns (test set ``any``) over the line's gene panel, and the predictions of the S1 models for the same
  knockdowns placed on that map.

The knocked-down genes themselves are left out of the genes (as PDS leaves them out), so the knockdown of a
gene does not pull its own points together through that gene's drop.

Map: PCA to 50 components without centring (scikit-learn ``TruncatedSVD``, what scanpy's ``pp.pca`` runs with
``zero_center=False``; the cosine then compares the direction of the change, as PDS (cosine) does), then UMAP
with 15 neighbours by cosine (umap-learn, random state 0). Predictions are placed on the finished map with the
same PCA and umap-learn's ``UMAP.transform``; the map does not change when they are added. Not scanpy: its
``pp.neighbors`` fails in this environment (scanpy 1.12.5 with umap-learn 0.6.0: a numba type error on a
non-contiguous neighbour array), and ``scanpy.tl.ingest`` places points with the same ``UMAP.transform``.
embpy.tl.compute_umap wraps scanpy (no cosine metric, no placement of new points).

The predictions are recomputed with the S1 code (``embpy_repro.genetic.crossline``: ``train_average``,
``copy_predictions``, ``predict_rows``, ``knn_neighbours`` + ``knn_average``) and the settings each unit chose in
the S1 run (energy selection; the choice tables of the S1 report folder, read by ``build.sources.s1``). Only
the embedding tables come from ``crossline._Target.table`` on a target without the line's cells (the cells are
not needed for predictions and hold ~6 GB). Checks against the run, stored in each file and printed:

* the cross-line mean, the training average and the one-donor-line copies against the run's
  ``units/<line>/<unit>/s0/predictions.npz`` (where the file is present locally);
* the control-expression models against the smoke units ``units_smoke_ctx/<line>`` with each unit's own lambda;
* every recomputed unit's number of knockdowns without the embedding, its number of features and the control
  PCA's explained variance against the choice tables, and the kNN's training knockdowns against
  ``knn_2026-12-13/inner_curves_s0.txt``.

Run from the repository root (embpy environment): ``python -m build.sources.s1_umap [part ...]`` with the parts
``lines`` (the four-line map), ``k562``, ``rpe1``, ``hepg2``, ``jurkat`` (one held-out line each) and ``png``
(the two presentation figures from the written files, saved next to ``s1_tidy``); no part = all of them.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

from build import common
from build.sources import s1 as s1src

N_PCS = 50
N_NEIGHBOURS = 15
SEED = 0
#: max |difference| of a recomputed prediction vs the run's float32 predictions.npz that counts as equal
TOLERANCE = 1e-5

#: the methods of the held-out line's map (the at-a-glance rows): model id -> label (s1_tidy.py words)
METHOD_LABEL = {
    "train_mean": "Training average", "ctx": "Control expression only", "emb": "Ridge · DepMap",
    "emb_ctx": "Ridge + control · DepMap",
    "knn": "kNN · STRING", "copy": "Cross-line mean",
}
#: light-theme colours of the presentation (the site derives the dark ones)
METHOD_COLOUR = {"train_mean": "#8C949E", "ctx": "#B08D57", "emb": "#2A78D6", "emb_ctx": "#8E7CF0",
                 "knn": "#16A27A", "copy": "#E0A100"}
LINE_COLOUR = ["#2a78d6", "#eb6834", "#1baf7a", "#6250d6"]  # --cat-0..3 of the site (light theme)


# ------------------------------------------------------------------------------------------------ inputs
class S1Data:
    """What the maps need from the S1 run: the union means, the folds, the embedding tables and the choices."""

    def __init__(self) -> None:
        common.setup_embpy_env()
        from embpy_repro.config import load_profile, repo_root
        from embpy_repro.datasets.spec import load_dataset_spec
        from embpy_repro.genetic import crossline as xl
        from embpy_repro.genetic.fusion import load_fusion_config
        from embpy_repro.genetic.fusion.views import TableSource, fold_view_keys

        t0 = time.time()
        self.xl = xl
        self.profile = load_profile(None)
        self.cfg = xl.load_s1_config()
        self.cl = xl.load_crossline(self.profile, self.cfg.lines)
        self.splits = xl.s1_splits(self.cl, seed=self.cfg.split_seed)
        self.fcfg = load_fusion_config(repo_root() / self.cfg.views_from)
        self.source = TableSource(load_dataset_spec(xl.UNION, self.profile), self.profile, self.cl.knockdowns)
        bases = sorted({b for b in map(xl._base_view, self.cfg.embeddings) if b})
        self.view_keys = fold_view_keys(self.fcfg, bases, "s1", nested=None, source_keys=self.source.keys())
        self.root = xl.crossline_dir(self.profile)
        tidy, self.s1_dir = s1src._paths()
        self.overview = {r["row"]: r["unit"] for r in s1src._read_csv(tidy.with_name("s1_overview.csv"))}
        ch = s1src._choices(self.s1_dir)
        self.choice = {(r["line"], r["unit"]): r for rows in ch.values() for r in rows}
        self.inner_n_fit = {}
        for ln in (self.s1_dir / "knn_2026-12-13" / "inner_curves_s0.txt").read_text(encoding="utf-8").splitlines():
            f = ln.split()
            if len(f) > 5 and f[0] == self.cfg.units_dir:
                self.inner_n_fit[(f[1], f"knn__{f[2]}")] = int(f[5])
        print(f"  S1 inputs loaded in {time.time() - t0:.0f}s: {len(self.cl.pert)} (line, knockdown) rows, "
              f"{len(self.cl.genes)} union genes", flush=True)

    def target(self, line: str):
        """``crossline._Target`` without the held-out line's cells: ``parse`` and ``table`` need only these."""
        tg = object.__new__(self.xl._Target)
        tg.cfg, tg.profile, tg.line, tg.cl, tg.split = self.cfg, self.profile, line, self.cl, self.splits[line]
        tg.fcfg, tg.source, tg.view_keys, tg.tables = self.fcfg, self.source, self.view_keys, {}
        return tg


def _rows(cl, line: str, perts: list[str]) -> np.ndarray:
    pos = {(str(a), str(b)): i for i, (a, b) in enumerate(zip(cl.line, cl.pert))}
    return np.array([pos[(line, p)] for p in perts], dtype=np.int64)


# ------------------------------------------------------------------------------------------- predictions
def unit_predictions(d: S1Data, line: str, unit: str, *, alpha: float | None = None) -> dict:
    """The unit's prediction of every test knockdown (``any``) on the line's panel, as the run computes it:
    {"full": rows x genes (fallback rows = the training average), "covered": mask, "info": fit details}.
    ``alpha``: the ridge's lambda (default: the one the unit chose in the S1 run)."""
    xl, cl = d.xl, d.cl
    s = d.splits[line]
    tg = d.target(line)
    Y = cl.Y[:, cl.cols(cl.panels[line])].astype(np.float64)
    perts = [str(p) for p in cl.pert[s.test]]
    tm = xl.train_average(cl, Y, s.train)
    full = np.repeat(tm[None, :], len(perts), axis=0)
    covered = np.ones(len(perts), dtype=bool)
    info: dict = {}
    model, emb = tg.parse(unit)
    if model == "train_mean":
        pass
    elif model == "copy":
        cp = xl.copy_predictions(cl, Y, s.train, perts)
        full = np.vstack([cp[p] for p in perts])
    elif model.startswith("copy_"):
        src = model[5:]
        rows = s.train[cl.line[s.train] == src]
        all4 = [str(p) for p in cl.pert[s.all4]]
        cp = xl.copy_predictions(cl, Y, rows, all4)
        return {"perts": all4, "full": np.vstack([cp[p] for p in all4]), "covered": np.ones(len(all4), bool),
                "info": {}, "model": model}
    elif model == xl.KNN:
        ch = d.choice[(line, unit)]
        pp = [p for p in xl.KNN_POSTS if xl.post_key(p) == ch["post_id"]]
        train, covered, nb = xl.knn_neighbours(cl, s.train, perts, tg.table(emb), posts=pp)
        P = xl.knn_average(cl, Y, s.train, train, nb, ks=[ch["k"]])[(ch["post_id"], ch["k"])]
        full[covered] = P
        info = {"k": ch["k"], "post_id": ch["post_id"], "n_fit_knockdowns": len(train)}
    else:
        a = float(d.choice[(line, unit)]["alpha"] if alpha is None else alpha)
        table = tg.table(emb) if emb is not None else None
        preds, covered, info = xl.predict_rows(cl, Y, model, s.train, s.test, [a], table=table,
                                               preprocess=d.cfg.preprocess, context_pcs=d.cfg.context_pcs)
        full[covered] = preds[a]
        info = {**info, "alpha": a}
    return {"perts": perts, "full": full, "covered": covered, "info": info, "model": model, "tm": tm}


def _npz(path: Path) -> tuple[list[str], np.ndarray, list[str]]:
    with np.load(path, allow_pickle=False) as z:
        return ([str(p) for p in z["perturbations"]], np.asarray(z["y_hat"], dtype=np.float64),
                [str(g) for g in z["genes"]])


def _compare(pred: dict, path: Path, panel: list[str]) -> dict:
    """max |recomputed - stored| over every knockdown and gene of a run's predictions.npz."""
    perts, y_hat, genes = _npz(path)
    if genes != panel:
        raise ValueError(f"{path}: other genes than the line's panel")
    pos = {p: i for i, p in enumerate(pred["perts"])}
    if sorted(perts) != sorted(pos):
        raise ValueError(f"{path}: other knockdowns than the recomputed unit")
    mine = pred["full"][[pos[p] for p in perts]].astype(np.float32).astype(np.float64)
    diff = float(np.max(np.abs(mine - y_hat)))
    return {"n_knockdowns": len(perts), "n_genes": len(genes), "max_abs_diff": diff, "ok": diff <= TOLERANCE}


def validate(d: S1Data, line: str, computed: dict[str, dict]) -> list[dict]:
    """Recomputed predictions vs the run (see the module docstring)."""
    out = []
    panel = d.cl.panels[line]
    # 1. the baselines against the run's predictions.npz
    units = ["copy", "train_mean"] + [f"copy_{x}" for x in d.cfg.lines if x != line]
    for unit in units:
        path = d.root / "units" / line / unit / "s0" / "predictions.npz"
        if not path.is_file():
            out.append({"check": f"{unit} vs the run's predictions", "line": line, "unit": unit, "status": "no local file"})
            continue
        pred = computed.get(unit) or unit_predictions(d, line, unit)
        out.append({"check": f"{unit} vs the run's predictions", "line": line, "unit": unit, **_compare(pred, path, panel)})
    # 2. the control-expression smoke units, each with its own lambda
    smoke = d.root / "units_smoke_ctx" / line
    for folder in sorted(smoke.glob("*/s0")) if smoke.is_dir() else []:
        unit = folder.parent.name
        if unit.split("__")[0] not in METHOD_LABEL:  # emb_ctx_int, dropped from the analysis 15 Dec
            continue
        ch = json.loads((folder / "choices.json").read_text(encoding="utf-8"))
        pred = unit_predictions(d, line, unit, alpha=float(ch["alpha"]))
        rec = {"check": f"{unit} vs the smoke unit (its own lambda {ch['alpha']:g})", "line": line, "unit": unit,
               **_compare(pred, folder / "predictions.npz", panel)}
        same = {k: pred["info"].get(k) == ch.get(k) for k in ("n_fit", "n_shared_features")}
        same["context_explained_variance"] = (pred["info"].get("context_explained_variance") ==
                                              ch.get("context_explained_variance"))
        same["fallback"] = int((~pred["covered"]).sum()) == len(ch.get("fallback", []))
        rec["details_equal"] = same
        rec["ok"] = rec["ok"] and all(same.values())
        out.append(rec)
    # 3. the recomputed units against the choice tables
    for unit, pred in computed.items():
        ch = d.choice.get((line, unit))
        if ch is None:
            continue
        rec = {"check": f"{unit} vs the choice table", "line": line, "unit": unit}
        eq = {"n_fallback": int((~pred["covered"]).sum()) == ch["n_fallback"]}
        if "n_shared_features" in ch:
            eq["n_shared_features"] = pred["info"].get("n_shared_features") == ch["n_shared_features"]
            eq["context_explained_variance"] = (pred["info"].get("context_explained_variance") ==
                                                ch["context_explained_variance"])
        if (line, unit) in d.inner_n_fit:
            eq["n_fit_knockdowns"] = pred["info"].get("n_fit_knockdowns") == d.inner_n_fit[(line, unit)]
        local = d.root / d.cfg.units_dir / line / unit / "s0" / "choices.json"
        if local.is_file():  # a local copy of the unit's choices (some ridge units): the same fit
            lc = json.loads(local.read_text(encoding="utf-8"))
            if lc.get("alpha") == pred["info"].get("alpha"):
                eq["local_unit_n_fit"] = lc.get("n_fit") == pred["info"].get("n_fit")
                eq["local_unit_fallback"] = len(lc.get("fallback", [])) == int((~pred["covered"]).sum())
        rec.update(details_equal=eq, ok=all(eq.values()))
        out.append(rec)
    return out


# ------------------------------------------------------------------------------------------------- maps
class Map:
    """PCA without centring (TruncatedSVD, 50) -> UMAP (15 neighbours, cosine), and the placement of new rows."""

    def __init__(self, X: np.ndarray) -> None:
        import umap
        from sklearn.decomposition import TruncatedSVD

        n = min(N_PCS, min(X.shape) - 1)
        self.svd = TruncatedSVD(n_components=n, random_state=SEED).fit(X)
        self.Z = self.svd.transform(X)
        self.umap = umap.UMAP(n_neighbors=N_NEIGHBOURS, metric="cosine", random_state=SEED).fit(self.Z)
        self.xy = np.asarray(self.umap.embedding_, dtype=np.float64)

    def place(self, X: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Positions of new rows on the finished map (the same PCA, then UMAP.transform), and their PCA rows."""
        Z = self.svd.transform(X)
        return np.asarray(self.umap.transform(Z), dtype=np.float64), Z

    def kept(self, Z: np.ndarray | None = None, xy: np.ndarray | None = None) -> np.ndarray:
        """Per point: the share of its 15 nearest map points in the PCA space (cosine) that are also among its 15
        nearest map points in the 2-D map. Without arguments: the map's own points (each without itself)."""
        from sklearn.neighbors import NearestNeighbors

        k = N_NEIGHBOURS
        a = NearestNeighbors(n_neighbors=k, metric="cosine", algorithm="brute").fit(self.Z)
        b = NearestNeighbors(n_neighbors=k).fit(self.xy)
        ia = a.kneighbors(Z, return_distance=False) if Z is not None else a.kneighbors(return_distance=False)
        ib = b.kneighbors(xy, return_distance=False) if xy is not None else b.kneighbors(return_distance=False)
        return np.array([len(set(x) & set(y)) / k for x, y in zip(ia, ib)])

    def neighbours(self) -> np.ndarray:
        """Each row's 15 nearest other rows in the PCA space by cosine (exact; the map's own neighbourhoods)."""
        from sklearn.neighbors import NearestNeighbors

        nn = NearestNeighbors(n_neighbors=N_NEIGHBOURS, metric="cosine", algorithm="brute").fit(self.Z)
        return nn.kneighbors(return_distance=False)


def build_lines(d: S1Data) -> dict:
    cl, lines = d.cl, list(d.cfg.lines)
    all4 = sorted(set.intersection(*[set(cl.pert[cl.line == ln].astype(str).tolist()) for ln in lines]))
    for ln in lines:
        if len(d.splits[ln].all4) != len(all4):
            raise ValueError(f"{ln}: {len(d.splits[ln].all4)} all4 test knockdowns, {len(all4)} measured in all lines")
    in_all = set.intersection(*[set(cl.panels[ln]) for ln in lines])
    targets = set(all4)
    genes = [g for g in cl.genes if g in in_all and g not in targets]
    cols = cl.cols(genes)
    rows = np.concatenate([_rows(cl, ln, all4) for ln in lines])
    X = np.asarray(cl.Y[rows][:, cols], dtype=np.float64)
    names = [f"{ln}|{p}" for ln in lines for p in all4]
    t0 = time.time()
    mp = Map(X)
    xy = mp.xy
    n = len(all4)
    line_of = np.repeat(np.arange(len(lines)), n)
    gene_of = np.tile(np.arange(n), len(lines))
    nbs = mp.neighbours()
    same_kd = np.array([int(np.sum(gene_of[nb] == gene_of[i])) for i, nb in enumerate(nbs)])
    same_line = np.array([int(np.sum(line_of[nb] == line_of[i])) for i, nb in enumerate(nbs)])
    k_nb = int(nbs.shape[1])
    # agreement of a knockdown across lines: mean cosine of its six line pairs; reference: two different
    # knockdowns of the same line (every pair)
    U = X / np.maximum(np.linalg.norm(X, axis=1, keepdims=True), 1e-12)
    blocks = [U[i * n:(i + 1) * n] for i in range(len(lines))]
    pair = [(i, j) for i in range(len(lines)) for j in range(i + 1, len(lines))]
    agree = np.mean([np.sum(blocks[i] * blocks[j], axis=1) for i, j in pair], axis=0)
    within = []
    for B in blocks:
        S = B @ B.T
        within.append(S[np.triu_indices(n, 1)])
    within = np.concatenate(within)
    size = np.sqrt(np.mean(X ** 2, axis=1))
    out = {
        "schema": 1,
        "lines": lines,
        "genes": all4,
        "n_genes_used": len(genes),
        "x": xy[:, 0], "y": xy[:, 1],
        "same_kd": same_kd, "same_line": same_line, "size": size, "agreement": agree,
        "summary": {
            "n_points": len(names), "n_neighbours": k_nb,
            "share_with_same_kd_neighbour": float(np.mean(same_kd > 0)),
            "mean_same_line_share": float(np.mean(same_line / k_nb)),
            "median_agreement": float(np.median(agree)),
            "median_within_line_pair": float(np.median(within)),
            "share_agreement_above_within_p95": float(np.mean(agree > np.quantile(within, 0.95))),
        },
        "method": {
            "data": f"Measured change of each of the {n} knockdowns measured in all four lines, in each line (log of "
                    f"the knockdown's mean expression over the line's control mean), over the {len(genes):,} genes "
                    "measured in all four lines; the knocked-down genes themselves are left out.",
            "map": f"PCA to {N_PCS} components without centring, then UMAP with {N_NEIGHBOURS} neighbours by cosine "
                   "(scikit-learn TruncatedSVD, umap-learn; random state 0). Each point is one knockdown in one line.",
            "neighbours": f"Neighbours: the {k_nb} nearest other points of each point in the PCA space (cosine), "
                          "the neighbourhoods the UMAP is drawn from.",
            "agreement": "Agreement: the mean cosine similarity of a knockdown's measured change between the six "
                         "pairs of lines (1 = the same direction in every line, 0 = unrelated).",
        },
    }
    common.write_json("s1/umap_lines.json", out, digits=4)
    s = out["summary"]
    print(f"  umap_lines: {len(names)} points, {len(genes)} genes, {time.time() - t0:.0f}s; points with a "
          f"same-knockdown neighbour {s['share_with_same_kd_neighbour']:.1%}, same-line neighbours "
          f"{s['mean_same_line_share']:.1%}, agreement median {s['median_agreement']:.3f} vs different "
          f"knockdowns of one line {s['median_within_line_pair']:.3f}", flush=True)
    return out


def build_line(d: S1Data, line: str) -> dict:
    cl = d.cl
    s = d.splits[line]
    t0 = time.time()
    perts = [str(p) for p in cl.pert[s.test]]
    order = np.argsort(perts)  # alphabetical in the file
    panel = cl.panels[line]
    Y = np.asarray(cl.Y[s.test][:, cl.cols(panel)], dtype=np.float64)
    targets = set(perts)
    keep = np.array([g not in targets for g in panel])
    genes = [g for g, k in zip(panel, keep) if k]

    units = {m: d.overview[m] for m in METHOD_LABEL}
    computed = {u: unit_predictions(d, line, u) for u in units.values()}
    for u, p in computed.items():
        if p["perts"] != perts:
            raise ValueError(f"{line} {u}: other knockdowns than the test set")
    checks = validate(d, line, computed)
    bad = [c for c in checks if c.get("ok") is False]
    for c in checks:
        diff = f"max |diff| {c['max_abs_diff']:.2e}" if "max_abs_diff" in c else ""
        print(f"    {'OK  ' if c.get('ok') else ('--  ' if 'status' in c else 'FAIL')} {c['check']} {diff} "
              f"{c.get('status', '')} {c.get('details_equal', '')}", flush=True)
    if bad:
        raise ValueError(f"{line}: {len(bad)} validation checks failed")

    mp = Map(Y[:, keep][order])
    ref_xy = mp.xy
    kept_measured = float(np.mean(mp.kept()))

    rank = np.empty(len(perts), dtype=np.int64)
    rank[order] = np.arange(len(perts))  # test-row position -> position in the file
    methods, stacks = [], []
    for m, unit in units.items():
        p = computed[unit]
        single = m in ("train_mean", "ctx")
        P = p["full"][:, keep]
        if single:
            if not np.allclose(P, P[0], atol=1e-9, rtol=0):
                raise ValueError(f"{line} {unit}: expected the same prediction for every knockdown")
            rows = np.array([0])
        else:
            rows = np.flatnonzero(p["covered"])
            rows = rows[np.argsort(rank[rows])]
        stacks.append(P[rows])
        methods.append({"id": m, "unit": unit, "label": METHOD_LABEL[m], "single": single,
                        "idx": None if single else rank[rows],
                        "n_points": int(len(rows)), "n_fallback": int((~p["covered"]).sum()),
                        "choice": {k: v for k, v in p["info"].items()
                                   if k in ("alpha", "k", "post_id", "n_fit", "n_fit_knockdowns")}})
    xy, Z = mp.place(np.vstack(stacks))
    kept = mp.kept(Z, xy)
    at = 0
    for meth, P in zip(methods, stacks):
        meth["x"], meth["y"] = xy[at:at + len(P), 0], xy[at:at + len(P), 1]
        meth["neighbours_kept"] = float(np.mean(kept[at:at + len(P)]))
        at += len(P)
        if meth["idx"] is None:
            del meth["idx"]

    all4 = set(str(p) for p in cl.pert[s.all4])
    n_lines = pd.Series(cl.line[s.train]).groupby(cl.pert[s.train].astype(str)).nunique()
    sorted_perts = [perts[i] for i in order]
    out = {
        "schema": 1,
        "line": line,
        "set": "any",
        "n_genes_used": len(genes),
        "perts": sorted_perts,
        "all4": [int(p in all4) for p in sorted_perts],
        "n_lines": [int(n_lines.get(p, 0)) for p in sorted_perts],
        "measured": {"x": ref_xy[:, 0], "y": ref_xy[:, 1]},
        "methods": methods,
        "placement": {"method": "umap-learn UMAP.transform", "neighbours_kept_measured": kept_measured},
        "validation": checks,
        "method": {
            "data": f"Measured change of the {len(perts):,} test knockdowns of the held-out line (measured in at "
                    f"least one training line) over the line's {len(genes):,} panel genes (the test knockdowns' "
                    "own genes left out).",
            "map": f"PCA to {N_PCS} components without centring, then UMAP with {N_NEIGHBOURS} neighbours by cosine "
                   "(scikit-learn TruncatedSVD, umap-learn; random state 0), on the measured changes only.",
            "placement": "Predictions are placed on the finished map with the same PCA and umap-learn's "
                         "UMAP.transform (the transform scanpy's ingest uses); the map does not move.",
            "predictions": "Recomputed with the S1 code and the settings each model chose in the S1 run (energy "
                           "selection). Knockdowns without the embedding get the training average in the run; "
                           "they are not drawn for the embedding models.",
            "neighbours_kept": f"How faithful a position is: the share of a point's {N_NEIGHBOURS} most similar "
                               "measured knockdowns (PCA space, cosine) that are also among its "
                               f"{N_NEIGHBOURS} nearest measured points on the map.",
        },
    }
    common.write_json(f"s1/umap_{line}.json", out, digits=4)
    print(f"  umap_{line}: {len(perts)} knockdowns, {len(genes)} genes, {time.time() - t0:.0f}s; neighbours kept: "
          f"measured {kept_measured:.2f}, " + ", ".join(f"{m['id']} {m['neighbours_kept']:.2f}" for m in methods),
          flush=True)
    return out


# ----------------------------------------------------------------------------------------- presentation
def _png_dir() -> Path:
    tidy, _ = s1src._paths()
    return tidy.parent


def _style(ax) -> None:
    ax.set_xticks([])
    ax.set_yticks([])
    for side in ax.spines.values():
        side.set_color("#d9d5cc")
    ax.set_facecolor("#ffffff")


def png_lines(data: dict, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    labels = {ln["id"]: ln["label"] for ln in common.lines()}
    n = len(data["genes"])
    x, y = np.asarray(data["x"]), np.asarray(data["y"])
    fig, ax = plt.subplots(figsize=(10, 8.4), dpi=180, facecolor="#ffffff")
    idx = np.random.default_rng(0).permutation(len(x))  # no line hidden under another
    col = np.repeat(np.array(LINE_COLOUR[:len(data["lines"])]), n)
    ax.scatter(x[idx], y[idx], s=8, c=col[idx], alpha=0.75, linewidths=0)
    for i, ln in enumerate(data["lines"]):
        ax.scatter([], [], s=44, c=LINE_COLOUR[i], label=labels[ln])
    ax.legend(loc="best", frameon=False, fontsize=11, title="Cell line", title_fontsize=11)
    _style(ax)
    ax.set_xlabel("UMAP 1", color="#6b707a", fontsize=10)
    ax.set_ylabel("UMAP 2", color="#6b707a", fontsize=10)
    s = data["summary"]
    fig.suptitle(f"The same knockdown in four cell lines ({n} knockdowns × 4 lines)", x=0.02, ha="left",
                 fontsize=15, color="#1b1d22")
    fig.text(0.02, 0.915, f"Each point: the measured change of one knockdown in one line, over the "
             f"{data['n_genes_used']:,} genes measured in all four lines (knocked-down genes left out).\n"
             f"Points sit mostly next to the same line: {s['mean_same_line_share']:.0%} of a point's "
             f"{s['n_neighbours']} nearest neighbours are from its own line (25% if the lines mixed).",
             fontsize=9.5, color="#6b707a", va="top", linespacing=1.5)
    fig.tight_layout(rect=(0, 0, 1, 0.86))
    fig.savefig(path, facecolor="#ffffff")
    plt.close(fig)


def png_predicted(per_line: dict[str, dict], path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.lines import Line2D

    labels = {ln["id"]: ln["label"] for ln in common.lines()}
    lines = [ln for ln in (x["id"] for x in common.lines()) if ln in per_line]
    fig, axes = plt.subplots(2, 2, figsize=(12, 11), dpi=170, facecolor="#ffffff")
    clouds = ["copy", "knn", "emb"]  # drawing order; the website shows every model
    for ax, line in zip(axes.ravel(), lines):
        dd = per_line[line]
        ax.scatter(dd["measured"]["x"], dd["measured"]["y"], s=6, c="#c3c7cd", alpha=0.95, linewidths=0, zorder=1)
        by = {m["id"]: m for m in dd["methods"]}
        for z, m in enumerate(clouds):
            ax.scatter(by[m]["x"], by[m]["y"], s=6, c=METHOD_COLOUR[m], alpha=0.6, linewidths=0, zorder=2 + z)
        tm = by["train_mean"]
        ax.scatter(tm["x"], tm["y"], s=150, c=METHOD_COLOUR["train_mean"], marker="D", edgecolors="#1b1d22",
                   linewidths=1.0, zorder=20)
        _style(ax)
        ax.set_title(f"{labels[line]} held out · {len(dd['perts']):,} test knockdowns", loc="left", fontsize=12,
                     color="#1b1d22")
    handles = [Line2D([], [], ls="", marker="o", ms=7, color="#c3c7cd", label="Measured change")]
    handles += [Line2D([], [], ls="", marker="o", ms=7, color=METHOD_COLOUR[m], label=METHOD_LABEL[m])
                for m in ("copy", "emb", "knn")]
    handles += [Line2D([], [], ls="", marker="D", ms=8, color=METHOD_COLOUR["train_mean"], markeredgecolor="#1b1d22",
                       label="Training average (one point)")]
    fig.legend(handles=handles, loc="lower center", ncol=5, frameon=False, fontsize=10.5)
    fig.suptitle("Measured vs predicted change in the held-out line", x=0.012, ha="left", fontsize=15,
                 color="#1b1d22")
    fig.text(0.012, 0.935, "Grey: the measured changes of the held-out line's test knockdowns (UMAP, cosine). "
             "Coloured: the predictions for the same knockdowns,\nplaced on the same map. The cross-line mean "
             "spreads like the measured changes; the embedding models gather in a few dense areas.",
             fontsize=10, color="#6b707a", va="top", linespacing=1.5)
    fig.tight_layout(rect=(0, 0.05, 1, 0.9))
    fig.savefig(path, facecolor="#ffffff")
    plt.close(fig)


def build_png() -> list[str]:
    out = []
    folder = _png_dir()
    if (common.DATA / "s1" / "umap_lines.json").is_file():
        p = folder / "umap_four_lines.png"
        png_lines(common.read_json("s1/umap_lines.json"), p)
        out.append(str(p))
    per_line = {ln["id"]: common.read_json(f"s1/umap_{ln['id']}.json") for ln in common.lines()
                if (common.DATA / "s1" / f"umap_{ln['id']}.json").is_file()}
    if per_line:
        p = folder / "umap_measured_vs_predicted.png"
        png_predicted(per_line, p)
        out.append(str(p))
    for p in out:
        print(f"  png: {p}", flush=True)
    return out


def build(only: list[str] | None = None) -> list[str]:
    parts = list(only) if only else ["lines", *[ln["id"] for ln in common.lines()], "png"]
    known = {"lines", "png", *[ln["id"] for ln in common.lines()]}
    unknown = [p for p in parts if p not in known]
    if unknown:
        raise SystemExit(f"unknown parts {unknown}; known: {sorted(known)}")
    d = S1Data() if any(p != "png" for p in parts) else None
    out = []
    for p in parts:
        if p == "lines":
            build_lines(d)
            out.append("s1/umap_lines.json")
        elif p == "png":
            out += build_png()
        else:
            build_line(d, p)
            out.append(f"s1/umap_{p}.json")
    return out


if __name__ == "__main__":
    build(sys.argv[1:] or None)
