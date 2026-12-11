"""Alignment of every embedding and fused space with the real responses -> docs/data/alignment.json.

Reads the two tables of the alignment analysis from ``alignment_dir`` (build/paths.local.yaml):

* ``alignment_response.csv`` (line, space, metric, value, n, null): per cell line, each of the nine fusion
  embeddings and the three unsupervised fused spaces against the real response of the line's knockdowns
  whose gene has all nine embeddings, with the chance level of that line, space and measure;
* ``alignment_views.csv`` (metric, a, b, value, null, n): every pair of the nine embeddings on the genes
  that have all nine, each with its chance level;
* ``alignment_meta.json``: gene counts and the settings checked against ``ANALYSIS``.

The analysis called embpy's alignment measures (``embpy.tl.alignment``) directly: TSI and QSI (both exact),
linear CKA and mutual kNN from embpy main, and Procrustes similarity and held-out CCA
(``procrustes_similarity``, ``cca_sharing``) from embpy's branch feat/alignment-sharing. Chance levels
("null"): TSI and QSI 0.5 and mutual kNN k / (n - 1), the exact expectations when one table's genes are
shuffled; linear CKA, Procrustes and CCA have no closed form, so theirs is the mean of the measure over
``n_perm`` shuffles of the genes, separately for every line and space (and every embedding pair).
``ANALYSIS`` and ``method()`` below document every setting. This module renames
the spaces to site ids, carries the chance level of every value and writes the JSON described in
DEVELOPER.md ("alignment.json"). It also checks the shared-neighbour values against the neighbour lists
of docs/data/spaces/<line>.json (written independently by build/sources/spaces.py) when those exist.

Run: ``python -m build.sources.alignment`` from the repository root.
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from build import common

OUT = "alignment.json"

# The three unsupervised fused spaces of alignment_response.csv -> (site id, label). Same ids and labels
# as docs/data/spaces/<line>.json (build/sources/spaces.py).
FUSED_SPACES = {
    "fused: concatenation": ("fused_concat", "Concatenation"),
    "fused: CCA (GCCA)": ("fused_cca", "CCA (GCCA)"),
    "fused: Procrustes": ("fused_procrustes", "Procrustes onto STRING"),
}

# Display order of the measures (as in DEVELOPER.md); measures not listed here follow in file order.
METRIC_ORDER = ("mutual_knn", "tsi", "qsi", "linear_cka", "procrustes", "cca_top10")

# Settings with which the alignment analysis computed the two tables (they are not stored in the files).
ANALYSIS = {
    "distance": "cosine",  # inside TSI, QSI and mutual kNN (CKA, Procrustes and CCA use inner products)
    "k": 10,               # neighbours of mutual kNN (embpy_repro MUTUAL_KNN_K)
    "tsi_qsi": "exact",    # every gene as anchor (TSI), every pair of gene pairs (QSI); embpy's Kendall-tau form
    "n_perm": 50,          # gene shuffles behind each chance level of linear CKA, Procrustes and CCA
    "cca_top": 10,         # canonical correlations averaged
    "cca_ridge": 0.1,      # covariance ridge, times the mean eigenvalue
    "response_pcs": 50,    # PCA dimensions of the response table
}

# Chance levels with a closed form; mutual kNN's is k / (n - 1) (see chance_levels).
THEORETICAL_CHANCE = {"tsi": 0.5, "qsi": 0.5}


def read_tables() -> tuple[pd.DataFrame, pd.DataFrame]:
    """The two input tables of the alignment analysis (settings checked against ``ANALYSIS``)."""
    folder = common.paths().get("alignment_dir")
    if folder is None:
        raise SystemExit("Set alignment_dir in build/paths.local.yaml (or SITE_ALIGNMENT_DIR) to the folder "
                         "with alignment_response.csv and alignment_views.csv.")
    meta = json.loads((folder / "alignment_meta.json").read_text(encoding="utf-8"))
    wrong = {key: meta.get(key) for key in ("k", "tsi_qsi", "n_perm") if meta.get(key) != ANALYSIS[key]}
    if wrong:
        raise ValueError(f"alignment_meta.json settings {wrong} differ from ANALYSIS: rerun the analysis or "
                         f"update ANALYSIS and the texts")
    response = pd.read_csv(folder / "alignment_response.csv")
    views = pd.read_csv(folder / "alignment_views.csv")
    for name, table, cols in (("alignment_response.csv", response, ("line", "space", "metric", "value", "n", "null")),
                              ("alignment_views.csv", views, ("metric", "a", "b", "value", "null", "n"))):
        missing = [c for c in cols if c not in table.columns]
        if missing:
            raise ValueError(f"{name}: missing columns {missing}")
        if not np.isfinite(table[["value", "null"]].to_numpy(dtype=float)).all():
            raise ValueError(f"{name}: non-finite values or chance levels")
        # the closed-form chance levels must be what the site states
        k = ANALYSIS["k"]
        closed = {"tsi": lambda n: 0.5, "qsi": lambda n: 0.5, "mutual_knn": lambda n: k / (n - 1)}
        for m, f in closed.items():
            rows = table[table["metric"] == m]
            if len(rows) and not np.allclose(rows["null"], rows["n"].map(f), rtol=0, atol=1e-12):
                raise ValueError(f"{name}: chance of {m} is not its closed form")
    return response, views


def space_mapper(cfg: dict, models: dict):
    """A function: space name of the analysis -> site id (model id or fused_* id)."""
    view_models = dict(cfg["fusion_view_models"])
    model_ids = {m["id"] for m in models["models"]}

    def site_id(name: str) -> str:
        if name in view_models:
            return view_models[name]
        if name in FUSED_SPACES:
            return FUSED_SPACES[name][0]
        if name in model_ids:  # already a site id (e.g. a single embedding added to the analysis later)
            return name
        raise ValueError(f"alignment space {name!r} is neither a fusion view (build/config.yaml "
                         f"fusion_view_models), a fused space (FUSED_SPACES) nor a models.yaml id")

    return site_id


def ordered(values, order) -> list:
    """Unique ``values`` sorted by ``order``; values not in ``order`` follow in their first-seen order."""
    seen = list(dict.fromkeys(values))
    rank = {v: i for i, v in enumerate(order)}
    return sorted(seen, key=lambda v: (rank.get(v, len(rank)), seen.index(v)))


def space_entries(space_ids: list[str], models: dict) -> list[dict]:
    """[{id, label, kind}] of every space, labels from models.yaml (singles) or FUSED_SPACES."""
    by_id = {m["id"]: m for m in models["models"]}
    fused = {sid: label for sid, label in FUSED_SPACES.values()}
    out = []
    for sid in space_ids:
        if sid in fused:
            out.append({"id": sid, "label": fused[sid], "kind": "fusion"})
            continue
        model = by_id[sid]
        if model.get("alignment_space") != sid:
            print(f"  note: models.yaml entry {sid!r} has no alignment_space: {sid} (the site links spaces "
                  f"to models through that field)", flush=True)
        out.append({"id": sid, "label": model["label"], "kind": model["kind"]})
    return out


def chance_levels(response: pd.DataFrame, metrics: list[str]) -> dict:
    """Chance level of every measure per line where it is the same for every space: TSI and QSI 0.5, mutual
    kNN k / (n - 1). Linear CKA, Procrustes and CCA: None here - their chance depends on the space and is
    carried by each response row ("chance")."""
    out = {}
    for line, rows in response.groupby("line", sort=False):
        levels = {}
        for m in metrics:
            vals = rows.loc[rows["metric"] == m, "null"].unique()
            levels[m] = float(vals[0]) if m in ("tsi", "qsi", "mutual_knn") and len(vals) == 1 else None
        out[line] = levels
    return out


def method(cfg: dict, n_genes: dict[str, int], n_pairs: int, metrics: list[str]) -> dict:
    """Everything needed to read the numbers (shown in the site's details panels)."""
    a = ANALYSIS
    pre = cfg["preprocess"]
    per_line = ", ".join(f"{line['label']} {n_genes[line['id']]:,}" for line in common.lines()
                         if line["id"] in n_genes)
    shuffled_null = (f"no closed form: the mean of the measure over {a['n_perm']} shuffles of the genes, computed "
                     "for every line and space separately (it depends on the space's dimensions and spectrum).")
    chance = {"mutual_knn": f"k / (n - 1) with k = {a['k']} and n the genes compared.",
              **{m: f"{v} (an order agrees by chance half of the time)." for m, v in THEORETICAL_CHANCE.items()}}
    return {
        "summary": "How well the geometry of each embedding (or fused space) matches the geometry of the real "
                   "knockdown responses. Real data only: no predictions and no train/test split.",
        "genes": f"Per cell line, its knockdowns whose gene has all nine fusion embeddings ({per_line}). "
                 f"Embedding vs embedding: the {n_pairs:,} genes (union of the four screens) with all nine.",
        "response": "Delta the scanpy way: each cell normalised to 10,000 counts and log1p-transformed, then the "
                    "mean over the knockdown's cells minus the mean over the control cells, over the screen's "
                    f"gene panel (build/delta.py), the columns of the knocked-down genes removed, centred over the knockdowns, PCA to "
                    f"{a['response_pcs']} dimensions.",
        "embeddings": f"Each embedding z-scored and reduced to {pre['pca']} dimensions by PCA, then divided by "
                      "its root-mean-square row norm (embpy_repro.genetic.fusion.views.build_viewset), fitted "
                      "on the compared genes - the embeddings as the fusion methods see them.",
        "fused": {
            "fused_concat": f"The nine preprocessed embeddings side by side, then PCA to {pre['pca']} dimensions.",
            "fused_cca": f"Generalised CCA (MAXVAR), {pre['pca']} dimensions, ridge as most often chosen in the "
                         "line's CCA (kNN) fusion run; each gene is the mean of its embeddings' projections.",
            "fused_procrustes": "Every embedding rotated onto STRING (orthogonal Procrustes), then averaged.",
            "fitted_on": "the compared genes of the line (embpy_repro.genetic.fusion.fusers)",
        },
        "measures": {
            "mutual_knn": f"Shared neighbours: for each gene, the share of its {a['k']} nearest genes in one "
                          f"space that are also among its {a['k']} nearest in the other; mean over genes.",
            "tsi": "Triplet similarity index: over triplets (i, j, k), the share where both spaces agree whether "
                   "j or k is closer to i; every gene is an anchor once.",
            "qsi": "Quadruplet similarity index: over all pairs of gene pairs (exact), the share where both "
                   "spaces agree which pair is further apart; compares the whole distance matrices.",
            "linear_cka": "Linear centred kernel alignment of the two centred tables (1 = equal up to rotation "
                          "and scale).",
            "procrustes": "Procrustes similarity s: nuclear norm of X^T Y for centred tables scaled to unit "
                          "Frobenius norm (1 = equal up to a rotation); the residual after the best rotation is "
                          "sqrt(2 - 2s).",
            "cca_top10": f"Mean of the top {a['cca_top']} canonical correlations on held-out genes: fitted on a "
                         f"random half of the genes, scored on the other half, both ways (covariance ridge "
                         f"{a['cca_ridge']} x mean eigenvalue).",
        },
        # how each chance level in "chance" was obtained, per measure
        "chance": {m: chance.get(m, shuffled_null) for m in metrics},
        "pairs_null": "Chance level of each pair: TSI and QSI 0.5, shared neighbours k / (n - 1); linear CKA, "
                      f"Procrustes and CCA the mean of the measure over {a['n_perm']} shuffles of the second "
                      "embedding's genes, for that pair.",
        "distance": a["distance"],
        "k": a["k"],
        "tsi_qsi": a["tsi_qsi"],
        "n_perm": a["n_perm"],
        "preprocess": pre,
        "response_form": "log1p(CP10k) mean minus control mean",
        "software": "embpy.tl.alignment, called directly: TSI and QSI (exact), linear CKA and mutual kNN (embpy "
                    "main); Procrustes similarity and held-out CCA (procrustes_similarity and cca_sharing, embpy "
                    "branch feat/alignment-sharing).",
    }


def check_against_spaces(response_rows: list[dict], n_genes: dict[str, int], tol: float = 1e-3) -> list[dict]:
    """Compare mutual kNN with the neighbour lists of docs/data/spaces/<line>.json (when the file exists).

    spaces.py stores, per gene and space, how many of its k nearest genes are also among its k nearest in the
    real response; their mean / k is the same quantity as mutual kNN. Prints the comparison, returns it.
    """
    value = {(r["line"], r["space"]): r["value"] for r in response_rows if r["metric"] == "mutual_knn"}
    rows = []
    for line in common.lines():
        path = common.DATA / "spaces" / f"{line['id']}.json"
        if not path.is_file() or line["id"] not in n_genes:
            continue
        spaces = json.loads(path.read_text(encoding="utf-8"))
        if len(spaces["genes"]) != n_genes[line["id"]]:
            print(f"  {line['id']}: spaces file has {len(spaces['genes'])} genes, alignment {n_genes[line['id']]}",
                  flush=True)
        for sid, shared in spaces["shared"].items():
            if (line["id"], sid) not in value:
                continue  # the response itself, or a space the alignment analysis does not have
            theirs = float(np.mean(shared)) / spaces["k"]
            rows.append({"line": line["id"], "space": sid, "alignment": value[(line["id"], sid)],
                         "spaces": theirs, "diff": value[(line["id"], sid)] - theirs})
        del spaces
    if not rows:
        print("  no docs/data/spaces/<line>.json yet: shared-neighbour check skipped", flush=True)
        return rows
    table = pd.DataFrame(rows)
    print("  shared neighbours vs docs/data/spaces (mean shared / k):", flush=True)
    print(table.to_string(index=False, float_format=lambda x: f"{x:.6f}"), flush=True)
    worst = table["diff"].abs().max()
    print(f"  max |difference| {worst:.2e} over {len(table)} line x space values "
          f"({'OK' if worst <= tol else 'CHECK: above ' + str(tol)})", flush=True)
    return rows


def build() -> list[str]:
    cfg = common.config()
    models = common.models()
    response, views = read_tables()
    site_id = space_mapper(cfg, models)

    line_ids = [line["id"] for line in common.lines()]
    unknown = sorted(set(response["line"]) - set(line_ids))
    if unknown:
        raise ValueError(f"alignment_response.csv: lines {unknown} are not in build/config.yaml")
    lines_present = [lid for lid in line_ids if lid in set(response["line"])]

    response = response.assign(space=response["space"].map(site_id))
    views = views.assign(a=views["a"].map(site_id), b=views["b"].map(site_id))
    if response.duplicated(["line", "space", "metric"]).any():
        raise ValueError("alignment_response.csv: duplicated (line, space, metric) rows")

    # genes per line: one n per line in the response table
    n_by_line = response.groupby("line")["n"].unique()
    if any(len(v) != 1 for v in n_by_line):
        raise ValueError(f"alignment_response.csv: several gene counts within a line: {n_by_line.to_dict()}")
    n_genes = {lid: int(n_by_line[lid][0]) for lid in lines_present}
    # genes of the embedding-vs-embedding comparison
    n_views = views["n"].dropna().unique()
    if len(n_views) != 1:
        raise ValueError(f"alignment_views.csv: expected one gene count, found {list(n_views)}")
    n_pairs = int(n_views[0])

    metrics = ordered(list(response["metric"]) + list(views["metric"]), METRIC_ORDER)
    space_ids = ordered(response["space"], [])  # analysis order: nine embeddings, then the fused spaces
    pair_ids = ordered(list(views["a"]) + list(views["b"]), [])

    # long rows in a stable order: line, space, metric
    response["_l"] = response["line"].map(line_ids.index)
    response["_s"] = response["space"].map(space_ids.index)
    response["_m"] = response["metric"].map(metrics.index)
    response = response.sort_values(["_l", "_s", "_m"])
    response_rows = [{"line": r.line, "space": r.space, "metric": r.metric, "value": float(r.value), "n": int(r.n),
                      "chance": float(r.null)} for r in response.itertuples(index=False)]
    views["_m"] = views["metric"].map(metrics.index)
    views = views.sort_values("_m", kind="stable")
    pair_rows = [{"metric": r.metric, "a": r.a, "b": r.b, "value": float(r.value), "null": float(r.null)}
                 for r in views.itertuples(index=False)]

    data = {
        "schema": 1,
        "lines": lines_present,
        "metrics": metrics,
        "spaces": space_entries(space_ids, models),
        "pair_spaces": pair_ids,
        "n_genes": n_genes,
        "response": response_rows,
        "chance": chance_levels(response, metrics),
        "pairs": pair_rows,
        "n_pairs": n_pairs,
        "method": method(cfg, n_genes, n_pairs, metrics),
    }
    path = common.write_json(OUT, data)
    print(f"alignment: {len(response_rows)} response rows ({len(lines_present)} lines x {len(space_ids)} spaces x "
          f"{len(metrics)} measures), {len(pair_rows)} embedding pairs on {n_pairs} genes -> {path.name} "
          f"({path.stat().st_size:,} bytes)", flush=True)
    check_against_spaces(response_rows, n_genes)
    return [str(path)]


if __name__ == "__main__":
    build()
