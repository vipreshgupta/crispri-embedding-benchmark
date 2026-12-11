"""UMAP positions and nearest neighbours of every gene in every space -> docs/data/spaces/<line>.json.

Per cell line, on the knockdowns whose gene has all nine fusion embeddings (the alignment gene set):

* ``response``: mean log1p(CP10k) of the knockdown's cells minus that of the control cells over the gene
  panel (build/delta.py), the knockdown targets' own columns removed, centred, PCA 50 - the same response
  table as the alignment analysis;
* the nine fusion embeddings: z-score + PCA 50 (+ balance), fitted on these knockdowns
  (``embpy_repro.genetic.fusion.views.build_viewset``);
* three unsupervised fused spaces (``embpy_repro.genetic.fusion.fusers``): concatenation + PCA 50, GCCA
  (ridge as most often chosen in the fusion runs), Procrustes onto STRING;
* UMAP: ``embpy.tl.compute_umap`` on the L2-normalised rows (cosine geometry), 15 neighbours;
* neighbours: ``embpy.tl.nearest_neighbors_table``, cosine, k = 10 (self excluded);
* per gene: response strength (``build.delta.strength``: the length of the uncentred delta with its expected
  sampling noise removed, sqrt(max(||delta||^2 - noise^2, 0)); 0 = no response above the noise), with the raw
  length and the noise level; response group (k-means, k = 20, on the L2-normalised response; silhouette per
  group), DepMap mean gene effect, number of cells.

Run: ``python -m build.sources.spaces [line ...]`` from the repository root (embpy environment).
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter

import numpy as np
import pandas as pd

from build import common


def _gcca_reg(line: dict) -> float:
    regs = []
    run = common.line_dir(line) / "fusion_benchmark" / "fusion__gcca__knn" / "selected"
    for path in run.glob("s*/choices.jsonl"):
        for rec in map(json.loads, path.read_text(encoding="utf-8").splitlines()):
            regs.append(json.loads(rec["candidate"]).get("reg"))
    return float(pd.Series(regs).mode().iloc[0]) if regs else 0.1


def _group_name(members: list[str]) -> str:
    """The commonest gene-symbol stem (letters before the first digit) when it covers >= 30 % of the group."""
    stems = Counter(re.match(r"[A-Z]+", g).group(0) if re.match(r"[A-Z]+", g) else g for g in members)
    stem, k = stems.most_common(1)[0]
    if k >= max(3, 0.3 * len(members)) and len(stem) >= 2:
        return f"mostly {stem}… genes"
    return ", ".join(sorted(members)[:3]) + ", …"


def build_line(line: dict, views: dict[str, pd.DataFrame]) -> dict:
    import anndata as ad
    import embpy.tl as etl
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_samples

    from build import delta
    from embpy_repro.genetic.fusion import fusers
    from embpy_repro.genetic.fusion.views import build_viewset

    cfg = common.config()
    z = np.load(common.line_dir(line) / "singlecell" / "means.npz", allow_pickle=False)
    ids = [str(x) for x in z["mean_ids"]]
    control = str(z["control_id"])
    perts = set(ids) - {control}
    genes = sorted(perts.intersection(*[set(t.index) for t in views.values()]))
    pos = {p: i for i, p in enumerate(ids)}

    # response table (scanpy-way delta, build/delta.py) and its noise-corrected strength
    y = delta.response(line, genes)
    strength = delta.strength(line, genes)
    yc = y - y.mean(axis=0)
    u, s, _vt = np.linalg.svd(yc, full_matrices=False)
    response = u[:, :50] * s[:50]

    # embeddings as the fusion sees them, and the fused spaces
    vs = build_viewset({k: t.loc[genes] for k, t in views.items()}, genes, genes, preprocess=cfg["preprocess"])
    vgenes = [str(g) for g in vs.genes]
    if vgenes != genes:
        raise ValueError(f"{line['id']}: view set reorders the genes")
    fit = np.arange(len(genes))
    spaces: dict[str, tuple[str, str, np.ndarray]] = {"response": ("Real response", "response", response)}
    for j, name in enumerate(vs.names):
        model = cfg["fusion_view_models"][name]
        spaces[model] = (name, "single", vs.data[:, j, :])
    spaces["fused_concat"] = ("Concatenation", "fusion", np.asarray(fusers.fuse("concat", vs, fit, {"pca": 50}).table))
    spaces["fused_cca"] = ("CCA (GCCA)", "fusion",
                           np.asarray(fusers.fuse("gcca", vs, fit, {"dims": 50, "reg": _gcca_reg(line)}).table))
    spaces["fused_procrustes"] = ("Procrustes onto STRING", "fusion",
                                  np.asarray(fusers.fuse("procrustes", vs, fit, {"anchor": "string_functional"}).table))

    k = int(cfg["neighbours_k"])
    gidx = {g: i for i, g in enumerate(genes)}
    umap, nbrs = {}, {}
    for sid, (_label, _kind, X) in spaces.items():
        X = np.asarray(X, dtype=np.float64)
        norms = np.linalg.norm(X, axis=1, keepdims=True)
        Xn = X / np.where(norms > 0, norms, 1.0)
        a = ad.AnnData(obs=pd.DataFrame(index=genes))
        a.obsm["space"] = Xn
        a = etl.compute_umap(a, "space", n_neighbors=int(cfg["umap"]["n_neighbors"]))
        umap[sid] = np.round(a.obsm["X_umap_space"], 4).tolist()
        t = etl.nearest_neighbors_table(X, genes, k=k, metric="cosine")
        t = t[t["query_id"] != t["neighbor_id"]].sort_values(["query_id", "rank"])
        lists = {q: [gidx[n] for n in g["neighbor_id"].tolist()[:k]] for q, g in t.groupby("query_id", sort=False)}
        nbrs[sid] = [lists.get(g, []) for g in genes]
        print(f"  {line['id']}: {sid} done", flush=True)
    shared = {sid: [len(set(a) & set(b)) for a, b in zip(nbrs[sid], nbrs["response"])] for sid in spaces}

    # response groups
    kk = int(cfg["response_groups_k"])
    Rn = response / np.linalg.norm(response, axis=1, keepdims=True)
    lab = KMeans(kk, n_init=10, random_state=0).fit_predict(Rn)
    sil = silhouette_samples(response, lab, metric="cosine")
    groups = []
    for c in range(kk):
        members = [g for g, l in zip(genes, lab) if l == c]
        groups.append({"id": c, "size": len(members), "silhouette": float(sil[lab == c].mean()) if members else None,
                       "name": _group_name(members) if members else ""})

    dep = views["depmap_1178"].loc[genes].mean(axis=1).to_numpy()
    n_cells = z["n_cells"][[pos[g] for g in genes]] if "n_cells" in z else np.full(len(genes), np.nan)
    return {
        "schema": 1, "line": line["id"], "genes": genes,
        "spaces": [{"id": sid, "label": lab_, "kind": kind} for sid, (lab_, kind, _X) in spaces.items()],
        "umap": umap, "neighbours": nbrs, "shared": shared, "k": k,
        "strength": strength["corrected"], "strength_raw": strength["raw"], "strength_noise": strength["noise"],
        "group": lab.tolist(), "groups": groups,
        "depmap_mean": dep, "n_cells": n_cells,
        "method": {"umap": "embpy.tl.compute_umap (scanpy), L2-normalised rows, n_neighbors 15",
                   "neighbours": "embpy.tl.nearest_neighbors_table, cosine", "groups": f"k-means k={kk}",
                   "preprocess": cfg["preprocess"],
                   "response": "mean log1p(CP10k) of the knockdown's cells minus the control cells'",
                   "strength": "sqrt(max(||delta||^2 - noise^2, 0)) over the panel without the knocked-down "
                               "genes' columns; noise^2 = sum over genes of the knockdown's and the control "
                               "cells' variance / number of cells (the expected ||delta||^2 of sampling noise)"},
    }


GO_LIBRARY = "GO_Biological_Process_2025.txt"


def _genesets_dir():
    """Folder of the Enrichr GO library: paths.local.yaml genesets_dir, else the embpy_repro profile cache."""
    p = common.paths().get("genesets_dir")
    if p is None:
        from embpy_repro.config import load_profile

        p = common.Path(load_profile(None).cache_root) / "genesets"
    return p


def go_names(genes: list[str], labels: list[int], groups: list[dict], *, min_size: int = 5, max_size: int = 300,
             min_overlap: int = 3, max_p: float = 1e-4) -> list[dict]:
    """Name every response group by its most enriched GO Biological Process term.

    Library: Enrichr GO_Biological_Process_2025, read with embpy_repro.genetic.figure4.read_enrichr_library.
    Universe = the genes of this file; terms with 5-300 genes in the universe; one-sided hypergeometric test
    per term; the term with the smallest p (at least 3 genes of the group) names the group if p < 1e-4,
    otherwise the group is marked "no clear GO theme". Not available in embpy itself (agreed with the owner).
    """
    import re as _re

    from scipy.stats import hypergeom

    from embpy_repro.genetic.figure4 import read_enrichr_library

    lib = read_enrichr_library(_genesets_dir() / GO_LIBRARY)
    universe = set(genes)
    terms = {t: g & universe for t, g in lib.items()}
    terms = {t: g for t, g in terms.items() if min_size <= len(g) <= max_size}
    lab = np.asarray(labels)
    garr = np.asarray(genes)
    out = []
    for g in groups:
        members = set(garr[lab == g["id"]])
        best = (1.0, None, 0)
        for t, tg in terms.items():
            k = len(members & tg)
            if k < min_overlap:
                continue
            p = float(hypergeom.sf(k - 1, len(universe), len(tg), len(members)))
            if p < best[0]:
                best = (p, t, k)
        p, term, k = best
        clear = term is not None and p < max_p
        g = dict(g)
        g["go_term"] = _re.sub(r"\s*\(GO:\d+\)", "", term) if term else None
        g["go_id"] = (_re.search(r"GO:\d+", term).group(0) if term and _re.search(r"GO:\d+", term) else None)
        g["go_overlap"] = k
        g["go_p"] = p if term else None
        g["go_clear"] = bool(clear)
        g["name"] = g["go_term"] if clear else "no clear GO theme"
        out.append(g)
    return out


def annotate_existing(only: list[str] | None = None) -> None:
    """Add GO names to the groups of already written docs/data/spaces/<line>.json (no UMAP recomputation)."""
    for line in common.lines():
        if only and line["id"] not in only:
            continue
        path = common.DATA / "spaces" / f"{line['id']}.json"
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        data["groups"] = go_names(data["genes"], data["group"], data["groups"])
        data.setdefault("method", {})["group_names"] = ("most enriched GO Biological Process 2025 term "
                                                        "(hypergeometric, p < 1e-4, >= 3 genes)")
        common.write_json(f"spaces/{line['id']}.json", data, digits=5)
        print(f"{line['id']}: groups named", flush=True)


def build(only: list[str] | None = None) -> list[str]:
    common.setup_embpy_env()
    cfg = common.config()
    emb = common.paths()["embeddings_dir"]
    views = {}
    for name, key in cfg["fusion_views"].items():
        t = pd.read_parquet(emb / f"{key}.parquet")
        t.index = t.index.astype(str)
        views[name] = t.astype(np.float64)
    out = []
    for line in common.lines():
        if only and line["id"] not in only:
            continue
        data = build_line(line, views)
        data["groups"] = go_names(data["genes"], data["group"], data["groups"])
        data["method"]["group_names"] = "most enriched GO Biological Process 2025 term (hypergeometric, p < 1e-4, >= 3 genes)"
        out.append(str(common.write_json(f"spaces/{line['id']}.json", data, digits=5)))
        print(f"{line['id']}: {len(data['genes'])} genes written", flush=True)
    return out


if __name__ == "__main__":
    args = sys.argv[1:]
    if args and args[0] == "--names-only":
        annotate_existing(args[1:] or None)
    else:
        build(args or None)
