"""S1 (seen knockdown, unseen cell line) -> docs/data/s1/scores.json.

S1 holds one cell line out at a time (leave one line out over K562, RPE1, HepG2 and Jurkat). A knockdown of the
held-out line is predicted from what the three training lines measured; the held-out line gives only its own
control cells. Every number here is copied from the S1 summary tables; nothing is recomputed:

* ``s1_tidy`` (paths.local.yaml): one row per line, test set, unit and metric - the mean over seeds 0-2 of the
  per-knockdown mean (SD over the seeds), DE overlap seed 0 only. Energy-distance selection only.
* ``s1_dir`` (paths.local.yaml): the S1 report folder - ``splits.csv`` (the folds), the chosen settings
  (``energy_vs_mse/alphas.csv`` for the ridge, ``ctx_2026-12-14/ctx_choices.csv`` for the control-expression
  models, ``knn_2026-12-13/knn_choices.csv`` for kNN; energy rows only) and ``checks/check_v2.log`` (the
  automatic checks).
* the grids of the run (``embpy_repro.genetic.crossline``: the ridge's lambda grid from configs/crossline/s1.yaml,
  the kNN grid ``KNN_K`` x ``KNN_POSTS``).

The overview rows are the units of ``s1_overview.csv`` (next to ``s1_tidy``): one fixed embedding per model, the
one with the best 4-line mean PDS (cosine) on the ``any`` test set.

Run: ``python -m build.sources.s1`` (or ``python build/build_data.py --only s1``) from the repository root.
"""
from __future__ import annotations

import csv
import re
from pathlib import Path

from build import common

OUT = "s1/scores.json"

# ---- labels: the same words as the S1 presentation (s1_tidy.py: METRICS, MODEL_LABEL, EMB_LABEL) -------------

#: id, label, source, direction, chance (None: no chance level), digits
METRICS = [
    ("pds_cosine", "PDS (cosine)", "Cell Eval", "higher", 0.5, 3),
    ("delta_pearson", "Delta Pearson", "Cell Eval", "higher", 0.0, 3),
    ("delta_mse", "Delta MSE", "Cell Eval", "lower", None, 4),
    ("pds_l1", "PDS (L1)", "VCC", "higher", 0.5, 3),
    ("delta_mae", "MAE", "VCC", "lower", None, 3),
    ("de_wilcoxon_overlap", "DE overlap (DES)", "VCC", "higher", 0.0, 3),
]
METRIC_QUESTION = {
    "pds_cosine": "Is the prediction closest to its own knockdown? (direction of the change)",
    "delta_pearson": "Do the right genes go up and down?",
    "delta_mse": "How large is the error per gene (squared)?",
    "pds_l1": "Is the prediction closest to its own knockdown, counting the size of the change too?",
    "delta_mae": "How large is the error per gene?",
    "de_wilcoxon_overlap": "Does the prediction find the genes that really change significantly?",
}

#: plain definitions for the site; "change" = a knockdown's mean expression against the line's control cells
METRIC_DEFINITION = {
    "pds_cosine": "The predicted change of a knockdown is compared with the measured change of every knockdown "
                  "in the same test set of the held-out line. 1 = its own measured change is the closest, 0.5 = it "
                  "lands in the middle, which is what a guess scores. The cosine distance looks only at the "
                  "direction of the change: which genes go up and which go down.",
    "delta_pearson": "The Pearson correlation, over the genes, between the predicted and the measured change of the "
                     "same knockdown. 1 = the same pattern, 0 = unrelated.",
    "delta_mse": "The mean, over the genes, of the squared difference between the predicted and the measured change. "
                 "0 = perfect; large misses on a few genes weigh heavily.",
    "pds_l1": "As PDS (cosine), but with the L1 distance (the summed absolute differences over the genes), so the "
              "size of the change counts too. This is the PDS of the Virtual Cell Challenge.",
    "delta_mae": "The mean, over the genes, of the absolute difference between the predicted and the measured "
                 "change. 0 = perfect. This is the MAE of the Virtual Cell Challenge.",
    "de_wilcoxon_overlap": "The predicted and the measured cells of a knockdown are each tested against the line's "
                           "control cells, gene by gene (Wilcoxon test). Of the genes that really change "
                           "significantly, the share that the prediction also names. 0 = none, 1 = all. This is the "
                           "DES of the Virtual Cell Challenge; computed for seed 0 only (the tests are slow).",
}

MODEL_LABEL = {"emb": "Ridge", "knn": "kNN", "emb_ctx": "Ridge + control",
               "emb_ctx_int": "Ridge + control × embedding", "ctx": "Control expression only",
               "train_mean": "Training average", "copy": "Cross-line mean"}

EMB_LABEL = {
    "depmap_1178": "DepMap", "depmap_1178-without_line": "DepMap without held-out line",
    "string_functional": "STRING", "wikicrow": "WikiCrow", "genept_scaled": "GenePT", "pops": "PoPS",
    "omics": "Omics", "esm2_650M": "ESM2", "gene2vec": "gene2vec", "hyenadna": "HyenaDNA",
    "random_view": "Random (control)", "shuffled-string_functional": "Shuffled STRING (control)",
}
CONTROL_EMBS = {"depmap_1178-without_line", "random_view", "shuffled-string_functional"}
#: embedding -> (site model group for the colour, the site's model id for its details, plain description)
EMB_INFO = {
    "depmap_1178": ("fitness", "depmap_1178", "How much knocking the gene out slows the growth of 1,178 cancer cell lines (DepMap CRISPR screens)."),
    "depmap_1178-without_line": ("control", None, "DepMap with the held-out line's own columns removed: checks that DepMap does not simply look up the held-out line's knockout profile."),
    "string_functional": ("network", "string_functional", "The gene's place in the STRING protein-interaction network (functional associations)."),
    "wikicrow": ("text", "wikicrow", "A language-model embedding of a written summary of the gene (WikiCrow)."),
    "genept_scaled": ("text", "genept_scaled", "A language-model embedding of the gene's text description (GenePT)."),
    "pops": ("other", "pops", "Gene features of the PoPS method (pathways, interactions, expression)."),
    "omics": ("other", "omics", "Gene features from expression and other omics data."),
    "esm2_650M": ("sequence", "esm2_650m", "A protein language model (ESM2, 650M parameters) run on the gene's protein sequence."),
    "gene2vec": ("other", "gene2vec", "Genes that are co-expressed across many datasets get similar vectors (gene2vec)."),
    "hyenadna": ("sequence", "hyenadna", "A DNA language model (HyenaDNA) run on the gene's DNA sequence."),
    "random_view": ("control", None, "Random numbers for every gene: no information about the gene. The floor for an embedding."),
    "shuffled-string_functional": ("control", None, "STRING with the genes shuffled: the same numbers attached to the wrong genes."),
}

MODEL_INFO = {
    "train_mean": ("baseline",
                   "The average change over all training knockdowns of the three training lines (each knockdown weighted "
                   "equally). The same prediction for every knockdown, so its PDS is 0.5 by construction."),
    "copy": ("reference",
             "The measured change of the same knockdown, averaged over the training lines that measured it. No "
             "embedding and no training; the reference to beat."),
    "copy_line": ("reference",
                  "The measured change of the same knockdown in one training line only (scored on the 638 knockdowns "
                  "measured in all four lines)."),
    "ctx": ("model",
            "A ridge regression on the held-out line's average control expression only (two numbers after a PCA of "
            "the training lines). The same prediction for every knockdown of a line, so PDS 0.5; it shows what the "
            "line's own baseline expression adds."),
    "emb": ("model",
            "A ridge regression from the knocked-down gene's embedding (z-scored, then PCA-50) to the change. One "
            "model for all lines: it predicts the same change in every line."),
    "emb_ctx": ("model",
                "The embedding plus the line's average control expression (two PCA numbers): adds a shift per line "
                "that is the same for every knockdown."),
    "emb_ctx_int": ("model",
                    "The embedding, the control expression and their products (each embedding feature times each "
                    "control number), so the effect of the embedding can change with the line."),
    "knn": ("model",
            "The average measured change (over the training lines) of the k training knockdowns nearest to the gene "
            "in the embedding, the knockdown itself excluded. No weights are learned."),
}
MODEL_ORDER = ["train_mean", "ctx", "emb", "emb_ctx", "emb_ctx_int", "knn", "copy", "copy_line"]
OVERVIEW_ORDER = ["train_mean", "ctx", "emb", "emb_ctx", "emb_ctx_int", "knn", "copy"]

SETS = [
    {"id": "any", "label": "Measured in at least one training line", "short": "any",
     "description": "Every knockdown of the held-out line that at least one of the three training lines measured."},
    {"id": "all4", "label": "Measured in all four lines", "short": "all 4",
     "description": "The 638 knockdowns measured in all four lines: the cross-line mean averages three lines for "
                    "each of them."},
]


def _paths() -> tuple[Path, Path]:
    p = common.paths()
    if "s1_tidy" not in p or "s1_dir" not in p:
        raise SystemExit("Set s1_tidy and s1_dir in build/paths.local.yaml (see build/paths.example.yaml) or "
                         "SITE_S1_TIDY / SITE_S1_DIR.")
    return p["s1_tidy"], p["s1_dir"]


def _read_csv(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def _float(x: str) -> float | None:
    return None if x in ("", "nan", "NaN", None) else float(x)


def _bool(x: str) -> bool:
    return str(x).strip().lower() in ("true", "1", "yes")


def unit_label(unit: str) -> str:
    model, _, emb = unit.partition("__")
    if model.startswith("copy_") and not emb:
        return f"One donor line: {_line_label(model[5:])}"
    if not emb:
        return MODEL_LABEL[model]
    return f"{MODEL_LABEL[model]} · {EMB_LABEL[emb]}"


def _line_label(line: str) -> str:
    return {ln["id"]: ln["label"] for ln in common.lines()}[line]


def post_label(post_id: str) -> str:
    """norm-l2__scale-none__pca-50 -> 'L2-normalised, PCA-50'."""
    parts = dict(p.split("-", 1) for p in post_id.split("__"))
    out = []
    if parts.get("norm") == "l2":
        out.append("L2-normalised")
    if parts.get("scale") == "zscore":
        out.append("z-scored")
    if parts.get("pca") not in (None, "none"):
        out.append(f"PCA-{parts['pca']}")
    return ", ".join(out) or "raw"


def _splits(s1_dir: Path) -> list[dict]:
    out = []
    for r in _read_csv(s1_dir / "splits.csv"):
        inner = []
        for part in r["inner"].split(";"):
            m = re.match(r"\s*(\w+): fit (\d+), validation (\d+)", part)
            if m:
                inner.append({"validation": m.group(1), "n_fit": int(m.group(2)), "n_validation": int(m.group(3))})
        out.append({"line": r["line"], "n_train": int(r["n_train"]), "n_test_any": int(r["n_test_any"]),
                    "n_test_all4": int(r["n_test_all4"]), "n_excluded": int(r["n_excluded"]), "inner": inner})
    return out


def _choices(s1_dir: Path) -> dict:
    ridge = []
    for r in _read_csv(s1_dir / "energy_vs_mse" / "alphas.csv"):
        if r["selection"] == "energy" and r["unit"].startswith("emb__"):
            ridge.append({"line": r["line"], "unit": r["unit"], "alpha": _float(r["alpha"]),
                          "at_grid_edge": _bool(r["at_grid_edge"]), "n_fallback": int(float(r["n_fallback"]))})
    ctx = []
    for r in _read_csv(s1_dir / "ctx_2026-12-14" / "ctx_choices.csv"):
        ev = [float(x) for x in re.findall(r"[-+]?\d*\.?\d+(?:e[-+]?\d+)?", r["context_explained_variance"])]
        ctx.append({"line": r["line"], "unit": r["unit"], "alpha": _float(r["alpha"]),
                    "at_grid_edge": _bool(r["at_grid_edge"]), "n_fallback": int(float(r["n_fallback"])),
                    "context_explained_variance": ev, "n_shared_features": int(float(r["n_shared_features"]))})
    knn = []
    for r in _read_csv(s1_dir / "knn_2026-12-13" / "knn_choices.csv"):
        if r["selection"] == "energy":
            knn.append({"line": r["line"], "unit": r["unit"], "k": int(float(r["k"])), "post_id": r["post_id"],
                        "post": post_label(r["post_id"]), "at_grid_edge": _bool(r["at_grid_edge"]),
                        "n_fallback": int(float(r["n_fallback"]))})
    for name, rows in (("ridge", ridge), ("ctx", ctx), ("knn", knn)):
        keys = [(r["line"], r["unit"]) for r in rows]
        if len(keys) != len(set(keys)):
            raise ValueError(f"{name} choices: more than one row per line and unit")
    return {"ridge": ridge, "ctx": ctx, "knn": knn}


def _grids() -> dict:
    from embpy_repro.genetic.crossline import KNN_K, KNN_POSTS, load_s1_config, post_key

    cfg = load_s1_config()
    return {"alpha": [float(a) for a in cfg.alphas], "k": [int(k) for k in KNN_K],
            "post": [{"id": post_key(p), "label": post_label(post_key(p))} for p in KNN_POSTS],
            "preprocess": dict(cfg.preprocess)}


#: the independent re-check of 12 Dec 2026 (verification_2026-12-12 of the S1 report folder; its section 10)
RECHECK = [
    {"id": "A", "check": "Independent rebuild",
     "what": "The targets, the folds, the embedding preprocessing and the ridge rebuilt with numpy and scikit-learn "
             "for 24 units.",
     "result": "Inner cross-validation scores and predictions reproduced (within 6e-8 and 3e-8); the same lambda "
               "chosen."},
    {"id": "B", "check": "Embedding neighbours",
     "what": "Do knockdowns that are neighbours in the embedding respond alike?",
     "result": "Yes for real embeddings (STRING 0.12–0.32 against 0.03–0.20 for random pairs); no for the "
               "shuffled and random controls."},
    {"id": "C", "check": "Positive control",
     "what": "The run's own model code given an informative input (the measured change itself).",
     "result": "PDS (cosine) 0.69–0.75, close to the cross-line mean: the pipeline can score a good input high."},
    {"id": "D", "check": "Preprocessing from raw counts",
     "what": "24 knockdowns and the control cells recomputed from the raw counts with scanpy.",
     "result": "Means within 2e-6, targets within 4e-6; every knocked-down gene on the panel is down."},
    {"id": "F", "check": "50 cells or all cells",
     "what": "Training targets from all cells of a knockdown instead of the 50 evaluation cells.",
     "result": "No difference (at most 0.01)."},
]


def _checks(s1_dir: Path, choices: dict) -> dict:
    text = (s1_dir / "checks" / "check_v2.log").read_text(encoding="utf-8")
    passed = sum(1 for ln in text.splitlines() if ln.startswith("PASS"))
    failed = sum(1 for ln in text.splitlines() if ln.startswith("FAIL"))
    if "ALL CHECKS PASSED" not in text or failed:
        raise ValueError("check_v2.log does not say that every check passed")
    grid_edge = {}
    for k, rows in choices.items():
        edge = [r for r in rows if r["at_grid_edge"]]
        by_model: dict[str, int] = {}
        values: dict[str, int] = {}
        for r in edge:
            m = r["unit"].split("__")[0]
            by_model[m] = by_model.get(m, 0) + 1
            v = str(r["k"] if k == "knn" else r["alpha"])
            values[v] = values.get(v, 0) + 1
        grid_edge[k] = {"edge": len(edge), "of": len(rows), "by_model": by_model, "values": values}
    return {"automatic": {"passed": passed, "failed": failed,
                          "what": "completeness of every unit, the baselines rebuilt with numpy, the selection rule "
                                  "and the independence of the choices from the seed"},
            "grid_edge": grid_edge,
            "flat_edges": "All lambda choices at the grid's lower edge (1e-5) sit on a flat curve: the inner score at "
                          "1e-4 and 1e-3 is at most 0.002% worse, so a wider grid would change nothing.",
            "recheck": RECHECK}


def build() -> Path:
    tidy_path, s1_dir = _paths()
    lines = [ln["id"] for ln in common.lines()]
    tidy = _read_csv(tidy_path)
    overview_rows = _read_csv(tidy_path.with_name("s1_overview.csv"))
    by_model = {r["row"]: r["unit"] for r in overview_rows}
    overview = [by_model[m] for m in OVERVIEW_ORDER]

    metric_ids = [m[0] for m in METRICS]
    units = sorted({r["unit"] for r in tidy})

    def unit_key(u: str):
        model, _, emb = u.partition("__")
        mk = "copy_line" if model.startswith("copy_") and not emb else model
        ek = list(EMB_LABEL).index(emb) if emb in EMB_LABEL else (lines.index(model[5:]) if mk == "copy_line" else -1)
        return MODEL_ORDER.index(mk), ek

    units.sort(key=unit_key)
    set_ids = [s["id"] for s in SETS]
    rows = []
    for r in tidy:
        if r["metric"] not in metric_ids:
            continue
        rows.append([units.index(r["unit"]), lines.index(r["line"]), set_ids.index(r["test_set"]),
                     metric_ids.index(r["metric"]), float(r["mean"]), _float(r["sd"]), int(r["n_seeds"])])
    rows.sort(key=lambda x: x[:4])
    keys = [tuple(x[:4]) for x in rows]
    if len(keys) != len(set(keys)):
        raise ValueError("s1_tidy.csv has more than one row per unit, line, test set and metric")

    splits = _splits(s1_dir)
    n = {s["line"]: {"any": s["n_test_any"], "all4": s["n_test_all4"]} for s in splits}
    sets = [{**s, "n": {line: n[line][s["id"]] for line in lines}} for s in SETS]

    unit_list = []
    for u in units:
        model, _, emb = u.partition("__")
        mk = "copy_line" if model.startswith("copy_") and not emb else model
        unit_list.append({"id": u, "model": mk, "embedding": emb or (model[5:] if mk == "copy_line" else None),
                          "label": unit_label(u)})

    choices = _choices(s1_dir)
    out = {
        "schema": 1,
        "lines": lines,
        "sets": sets,
        "metrics": [{"id": i, "label": lab, "source": src, "direction": d, "chance": ch, "digits": dg,
                     "question": METRIC_QUESTION[i], "definition": METRIC_DEFINITION[i]}
                    for i, lab, src, d, ch, dg in METRICS],
        "models": [{"id": m, "label": (MODEL_LABEL.get(m) or "One donor line"), "kind": MODEL_INFO[m][0],
                    "description": MODEL_INFO[m][1]} for m in MODEL_ORDER],
        "embeddings": [{"id": e, "label": lab, "group": EMB_INFO[e][0], "site_model": EMB_INFO[e][1],
                        "control": e in CONTROL_EMBS, "description": EMB_INFO[e][2]} for e, lab in EMB_LABEL.items()],
        "units": unit_list,
        "overview": overview,
        "rows": rows,
        "row_fields": ["unit", "line", "set", "metric", "mean", "sd", "n_seeds"],
        "choices": choices,
        "grids": _grids(),
        "splits": splits,
        "checks": _checks(s1_dir, choices),
        "method": {
            "values": "Mean over the held-out line's test knockdowns, then mean over the seeds 0, 1 and 2 "
                      "(the seeds only change which control cells the predicted change is applied to); SD over the "
                      "seeds. DE overlap: seed 0 only (the significance tests are slow).",
            "selection": "Every setting (ridge lambda, kNN k and post-processing) is chosen by an inner "
                         "cross-validation that leaves one training line out at a time, by the energy distance "
                         "between the predicted and the real cells of the left-out training line. The choice "
                         "does not depend on the seed.",
            "scoring": "Cell Eval 2: the predicted change is applied to the held-out line's own control cells and the "
                       "cells are scored against the line's real cells of the same knockdowns.",
            "overview": "One fixed embedding per model: the one with the best 4-line mean PDS (cosine) on the 'any' "
                        "test set (DepMap for the three ridge models, STRING for kNN).",
        },
    }
    path = common.write_json(OUT, out)
    print(f"  s1: {len(unit_list)} units, {len(rows)} values, {len(overview)} overview rows -> "
          f"{path.relative_to(common.REPO).as_posix()} ({path.stat().st_size / 1024:.0f} KB)", flush=True)
    return path


if __name__ == "__main__":
    build()
