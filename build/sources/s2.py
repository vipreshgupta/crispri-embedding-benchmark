"""S2 (unseen knockdown, seen cell line) in the shape the S1 blocks read -> docs/data/s2/scores.json.

The S2 benchmark is the site's original one: every knockdown of a line is predicted while the line itself is
seen (three outer folds over the knockdowns of each line, redrawn under three split seeds: nine fits per run
and line). This source does not run anything and does
not recompute a single number: it reshapes files the site already has so that the S2 pages can use the same
blocks as the S1 pages (s1-heatmap, s1-table, s1-kpis, s1-findings), which read one index.

  docs/data/scores.json     every run's mean per line, split seed and metric (build/sources/scores.py)
  docs/data/settings.json   what each outer fold chose (head, parameter, preprocessing, variant)
  docs/data/dataset.json    knockdowns per line
  docs/config/models.yaml   labels, groups and descriptions of the 67 runs
  docs/config/metrics.yaml  labels, direction, chance level and digits of the metrics

The S1 index is (model x embedding) -> unit. S2 is mapped onto it as:

  single__<embedding>        one embedding, its head chosen per fold        (rows of the embeddings tab)
  fusion_<head>__<technique> one fusion technique with one kind of head     (rows of the fusion tab)
  ctrl_<base>__<change>      a fusion control: one view removed or added    (rows of the controls table)
  train_mean, perturb_mean, control_cells, best_single, upper_bound         (baselines and references)

so "embedding" means an embedding, a fusion technique or a view change, depending on its ``kind``.

Values are the mean over the split seeds of the per-knockdown mean, with the SD over the seeds; the DE metric
and the two composite scores exist for seed 0 only (as in the benchmark matrix).

Run: ``python -m build.sources.s2`` from the repository root (embpy environment).
"""
from __future__ import annotations

import sys

from build import common
from build.sources.s1 import METRIC_DEFINITION, METRIC_QUESTION

#: the six metrics of the S1 pages, then the two composite scores that only S2 has (they need the Upper Bound)
METRIC_IDS = ["pds_cosine", "delta_pearson", "delta_mse", "pds_l1", "delta_mae", "de_wilcoxon_overlap",
              "vcc_score", "ce2_score"]

#: labels of the six shared metrics, so an S1 and an S2 heatmap read the same (metrics.yaml is terser)
METRIC_LABEL = {"pds_cosine": "PDS (cosine)", "delta_pearson": "Delta Pearson", "delta_mse": "Delta MSE",
                "pds_l1": "PDS (L1)", "delta_mae": "MAE", "de_wilcoxon_overlap": "DE overlap (DES)",
                "vcc_score": "VCC score", "ce2_score": "Cell Eval 2 score"}

METRIC_QUESTION_S2 = {
    "vcc_score": "How far from the training average towards a perfect prediction, on the three metrics of the "
                 "Virtual Cell Challenge?",
    "ce2_score": "The same question on Cell Eval 2's own set of metrics.",
}
METRIC_DEFINITION_S2 = {
    "vcc_score": "The Virtual Cell Challenge's three metrics (MAE, PDS L1 and DE overlap) are each rescaled so "
                 "that the training average = 0 and a perfect prediction = 1 (worse than the training average "
                 "counts as 0), and the three are averaged. Seed 0 only.",
    "ce2_score": "The same rescaling and averaging on Cell Eval 2's own metric set instead of the three above. "
                 "Seed 0 only.",
}

#: the five fusion techniques: technique id -> (label, the runs that belong to it, by head column)
TECHNIQUES = [
    ("concat", "Concatenation", "early"),
    ("gcca", "CCA (GCCA)", "middle"),
    ("procrustes", "Procrustes", "middle"),
    ("stacking", "Stacking", "late"),
    ("attention", "Attention pooling", "learned"),
]
#: the head columns of the fusion tab: model id -> (label, the run suffixes it accepts, description)
FUSION_HEADS = [
    ("fusion_knn", "kNN head", ("knn",),
     "The fused space with a kNN head: the prediction is the mean measured change of the k nearest training "
     "knockdowns in that space."),
    ("fusion_head", "Ridge / linear head", ("ridge", "linear"),
     "The fused space with a learned head: ridge for the four fixed techniques, the network's own linear head "
     "for attention pooling."),
    ("fusion_mean_knn", "Mean-trained · kNN", ("mean_knn",),
     "The kNN head trained on the mean change per knockdown instead of on single cells."),
    ("fusion_mean_head", "Mean-trained · ridge / linear", ("mean_ridge", "mean_linear"),
     "The learned head trained on the mean change per knockdown instead of on single cells."),
]
#: the two bases of the control runs (one view removed or added), as columns of the controls table
CTRL_BASES = [
    ("ctrl_concat_knn", "Concatenation · kNN", "ctrl_concat_knn__",
     "Every embedding concatenated, kNN head: the base of the view controls."),
    ("ctrl_attention_linear", "Attention pooling · linear", "ctrl_attention_linear__",
     "Attention pooling with the linear head: the base of the view controls."),
]

#: baselines and references, in the order they are shown; id -> (label, kind, description)
PLAIN = {
    "train_mean": ("Training average", "baseline",
                   "The mean change over the training knockdowns of the same line. The same prediction for every "
                   "knockdown, so its PDS is 0.5 by construction."),
    "perturb_mean": ("Perturbation mean", "baseline",
                     "The mean change over the training knockdowns, computed per knockdown group."),
    "control_cells": ("Control cells", "baseline",
                      "The line's own control cells as the prediction: no change at all."),
    "best_single": ("Best single (chosen per fold)", "reference",
                    "The single embedding that the inner cross-validation picks in each outer fold, scored on "
                    "that fold's knockdowns."),
    "upper_bound": ("Upper Bound", "reference",
                    "Cell Eval 2's data ceiling: the score a perfect model could reach given the noise of the "
                    "measured cells themselves."),
}

#: single-embedding runs that are controls, not candidate embeddings
CONTROL_SINGLES = {"random_embedding", "control_pca"}

#: runs the registry calls a baseline but that belong with the single embeddings here: they are one
#: vector per gene read by the same heads, so they are the row every real embedding is read against
EXTRA_SINGLES = {"random_embedding"}

#: view changes that add something carrying no information about the gene (the capacity checks)
CONTROL_CHANGES = {"plus_random", "plus_shuffled_string_functional"}


def _fusion_runs(runs: list[str]) -> dict[str, tuple[str, str]]:
    """run id -> (technique, head model id), for the fusion runs that exist in the result table."""
    have = set(runs)
    out = {}
    for tech, _label, _group in TECHNIQUES:
        for model, _lab, suffixes, _desc in FUSION_HEADS:
            for suffix in suffixes:
                run = f"fusion_{tech}_{suffix}"
                if run in have:
                    out[run] = (tech, model)
    return out


def _ctrl_change(run: str, prefix: str) -> str:
    """The view change of a control run: ``minus_depmap_1178`` and so on."""
    return run[len(prefix):]


def build() -> "object":
    scores = common.read_json("scores.json")
    settings = common.read_json("settings.json")
    dataset = common.read_json("dataset.json")
    registry = {m["id"]: m for m in common.models()["models"]}
    metric_reg = {m["id"]: m for m in common.metrics()["metrics"]}

    lines = [ln["id"] for ln in common.lines()]
    runs = scores["sets"]
    raw_metrics = [m["id"] if isinstance(m, dict) else m for m in scores["metrics"]]
    cols = scores["columns"]
    i_set, i_line, i_seed = cols.index("set"), cols.index("line"), cols.index("seed")
    i_metric, i_value, i_n = cols.index("metric"), cols.index("value"), cols.index("n")

    fusion = _fusion_runs(runs)
    collisions = {}
    for run, (tech, model) in fusion.items():
        collisions.setdefault(f"{model}__{tech}", []).append(run)
    clashing = {u: rs for u, rs in collisions.items() if len(rs) > 1}
    if clashing:
        raise ValueError(f"two fusion runs would share one unit (their values would be averaged): {clashing}")

    # ---- which run becomes which unit ------------------------------------------------------------------
    unit_of: dict[str, str] = {}
    embeddings: list[dict] = []
    seen_emb: set[str] = set()

    def add_emb(eid: str, label: str, kind: str, group: str, control: bool, description: str,
                site_model: str | None) -> None:
        if eid in seen_emb:
            return
        seen_emb.add(eid)
        embeddings.append({"id": eid, "label": label, "kind": kind, "group": group, "site_model": site_model,
                           "control": control, "description": description})

    for run in runs:
        reg = registry.get(run, {})
        if run in PLAIN:
            unit_of[run] = run
        elif run in fusion:
            tech, model = fusion[run]
            unit_of[run] = f"{model}__{tech}"
        elif run.startswith("ctrl_"):
            for model, _lab, prefix, _desc in CTRL_BASES:
                if run.startswith(prefix):
                    unit_of[run] = f"{model}__{_ctrl_change(run, prefix)}"
                    break
        elif reg.get("kind") == "single" or run in EXTRA_SINGLES:
            unit_of[run] = f"single__{run}"

    for tech, label, group in TECHNIQUES:
        add_emb(tech, label, "fusion", group, False,
                f"The {label.lower()} fusion of the nine embeddings.", None)
    for run, unit in unit_of.items():
        model, _, emb = unit.partition("__")
        if model == "single":
            reg = registry[run]
            add_emb(emb, reg.get("short") or reg["label"], "single", reg.get("group", "other"),
                    run in CONTROL_SINGLES, reg.get("description", ""), run)
        elif model.startswith("ctrl_"):
            # the labels and the wording are the registry's own (models.yaml), not invented here
            reg = registry[run]
            short = reg.get("short") or reg["label"]
            add_emb(emb, short[0].upper() + short[1:], "ablation",
                    "control" if emb in CONTROL_CHANGES else "view",
                    emb in CONTROL_CHANGES, reg.get("description", ""), None)

    # ---- models (the column groups) ---------------------------------------------------------------------
    models = [{"id": "single", "label": "One embedding", "kind": "model",
               "description": "One embedding. Which head is used (kNN or ridge) and how the embedding is "
                              "preprocessed is chosen by an inner cross-validation inside each outer fold."}]
    models += [{"id": mid, "label": lab, "kind": "model", "description": desc}
               for mid, lab, _suffixes, desc in FUSION_HEADS]
    # the two full fusions the view changes are measured against: a reference, not a control
    models += [{"id": mid, "label": lab, "kind": "reference", "description": desc}
               for mid, lab, _prefix, desc in CTRL_BASES]
    models += [{"id": mid, "label": lab, "kind": kind, "description": desc}
               for mid, (lab, kind, desc) in PLAIN.items()]
    model_order = [m["id"] for m in models]

    # ---- the values -------------------------------------------------------------------------------------
    units = sorted(set(unit_of.values()), key=lambda u: (
        model_order.index(u.partition("__")[0]),
        [e["id"] for e in embeddings].index(u.partition("__")[2]) if u.partition("__")[2] else -1))
    metric_ids = [m for m in METRIC_IDS if m in raw_metrics]
    per: dict[tuple[str, str, str], list[tuple[float, int]]] = {}
    for row in scores["rows"]:
        run = runs[row[i_set]]
        unit = unit_of.get(run)
        metric = raw_metrics[row[i_metric]]
        if unit is None or metric not in metric_ids:
            continue
        per.setdefault((unit, lines[row[i_line]], metric), []).append((float(row[i_value]), int(row[i_n])))

    rows = []
    for (unit, line, metric), vals in per.items():
        xs = [v for v, _n in vals]
        mean = sum(xs) / len(xs)
        sd = None if len(xs) < 2 else (sum((x - mean) ** 2 for x in xs) / (len(xs) - 1)) ** 0.5
        rows.append([units.index(unit), lines.index(line), 0, metric_ids.index(metric), mean, sd, len(xs),
                     max(n for _v, n in vals)])
    rows.sort(key=lambda r: r[:4])

    # ---- the overview rows: the best single and the best fusion head, by the 4-line mean PDS -------------
    def mean4(unit: str, metric: str = "pds_cosine") -> float:
        vals = [per[(unit, ln, metric)] for ln in lines if (unit, ln, metric) in per]
        if len(vals) < len(lines):
            return float("-inf")
        return sum(sum(v for v, _n in x) / len(x) for x in vals) / len(vals)

    best_single = max((u for u in units if u.startswith("single__")
                       and u.partition("__")[2] not in CONTROL_SINGLES), key=mean4)
    best_fusion = max((u for u in units if u.partition("__")[0].startswith("fusion_")), key=mean4)
    overview = ["train_mean", "control_cells", best_single, best_fusion, "best_single", "upper_bound"]
    overview = [u for u in overview if u in units]

    n_per_line = {ln: d.get("n_knockdowns") for ln, d in (dataset.get("lines") or {}).items()}
    sets = [{"id": "all", "label": "Every knockdown of the line", "short": "all",
             "description": "Every knockdown of the cell line: each one is predicted in the outer fold that "
                            "holds it out, while the line itself is seen in training.",
             "n": {ln: n_per_line.get(ln) for ln in lines}}]

    out = {
        "schema": 1,
        "scenario": "s2",
        "lines": lines,
        "sets": sets,
        "metrics": [{"id": mid, "label": METRIC_LABEL[mid], "source": metric_reg[mid].get("source", "Cell Eval 2"),
                     "direction": metric_reg[mid]["direction"], "chance": metric_reg[mid].get("chance"),
                     "digits": metric_reg[mid].get("digits", 3),
                     "question": METRIC_QUESTION.get(mid) or METRIC_QUESTION_S2[mid],
                     "definition": METRIC_DEFINITION.get(mid) or METRIC_DEFINITION_S2[mid]}
                    for mid in metric_ids],
        "models": models,
        "embeddings": embeddings,
        "units": [{"id": u, "model": u.partition("__")[0], "embedding": u.partition("__")[2] or None,
                   "label": _unit_label(u, embeddings, models)} for u in units],
        "overview": overview,
        "references": [u for u in ("train_mean", "upper_bound") if u in units],
        "rows": [r[:7] for r in rows],
        "row_fields": ["unit", "line", "set", "metric", "mean", "sd", "n_seeds"],
        "choices": _choices(settings, unit_of, lines),
        "splits": _splits(dataset, settings, lines),
        "checks": _checks(settings, lines),
        "method": {
            "values": "Mean over the knockdowns of the line, then mean over the split seeds 0, 1 and 2; SD over "
                      "the seeds. DE overlap and the two composite scores: seed 0 only.",
            "selection": "Inside every outer fold an inner cross-validation chooses the head (kNN or ridge), its "
                         "parameter and how the embedding is preprocessed, by the energy distance.",
        },
    }
    return common.write_json("s2/scores.json", out)


def _unit_label(unit: str, embeddings: list[dict], models: list[dict]) -> str:
    model, _, emb = unit.partition("__")
    mlab = next((m["label"] for m in models if m["id"] == model), model)
    if not emb:
        return mlab
    elab = next((e["label"] for e in embeddings if e["id"] == emb), emb)
    return elab if model == "single" else f"{elab} · {mlab}"


def _post_words(post: str) -> str:
    """``norm-l2__scale-zscore__pca-50`` as words: "L2 · z-score · PCA 50"."""
    words = []
    for part in str(post).split("__"):
        key, _, val = part.partition("-")
        if val in ("none", ""):
            continue
        words.append({"norm": {"l2": "L2"}, "scale": {"zscore": "z-score"},
                      "pca": {}}.get(key, {}).get(val) or (f"PCA {val}" if key == "pca" else val))
    return " · ".join(words) or "raw"


def _choices(settings: dict, unit_of: dict, lines: list[str]) -> dict:
    """What every outer fold chose, per unit and line (settings.json, single runs and fusions).

    The two groups record different things: a single run records the head, its parameter and how the
    embedding was preprocessed; a fusion run records the candidate (the fusion's own setting) and the
    parameter of its head, whose kind is fixed by the run itself.
    """
    out: list[dict] = []
    for group in ("single", "fusion"):
        for run, by_line in (settings.get(group) or {}).items():
            unit = unit_of.get(run)
            if unit is None:
                continue
            for line, info in by_line.items():
                if line not in lines:
                    continue
                folds = info.get("folds") or []
                heads = sorted({str(f["head"]) for f in folds if f.get("head")})
                posts = sorted({_post_words(f["post"]) for f in folds if f.get("post")})
                cands = sorted({", ".join(f"{k} {v}" for k, v in (f.get("candidate") or {}).items())
                                for f in folds if f.get("candidate")})
                params = [f.get("param") if f.get("param") is not None else f.get("head_param")
                          for f in folds]
                params = [p for p in params if p is not None]
                views = info.get("views") or []
                out.append({"unit": unit, "line": line, "group": group, "n_folds": len(folds),
                            "seeds": sorted({f["seed"] for f in folds if f.get("seed") is not None}),
                            "heads": heads, "posts": posts, "candidates": cands, "n_views": len(views),
                            "param_min": min(params) if params else None,
                            "param_max": max(params) if params else None})
    return {"folds": out, "best_single": _best_single(settings, lines)}


def _best_single(settings: dict, lines: list[str]) -> list[dict]:
    """Which embedding "best single" picked, per cell line: every choice and how often it was made."""
    out = []
    for line in lines:
        folds = (settings.get("best_single") or {}).get(line) or []
        counts: dict[str, int] = {}
        for f in folds:
            counts[str(f.get("chosen"))] = counts.get(str(f.get("chosen")), 0) + 1
        out.append({"line": line, "n_folds": len(folds),
                    "chosen": [{"embedding": e, "n": n}
                               for e, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))]})
    return out


#: The automatic checks of the run, in the order the page shows them: id, what was checked, the count
#: field, and the field that counts the disagreements (``None``: the row is a count, not a check).
CHECKS = [
    ("compared", "Chosen settings read back: every embedding variant × outer fold whose chosen head, "
                 "parameter and preprocessing was read from the run's inner energy distances.", None),
    ("manifest_mismatches", "Does each of those agree with what the run itself recorded while it ran "
                            "(its manifest)?", "compared"),
    ("selection_argmin_mismatches", "Is each of those the setting with the lowest inner energy distance "
                                    "of the whole grid?", "compared"),
    ("nested_choices", "Per-fold choices of which embedding to use (the \"best single\" model).", None),
    ("nested_energy_mismatches", "Does the energy distance recorded for each of those match the one of "
                                 "the setting it chose?", "nested_choices"),
]


def _checks(settings: dict, lines: list[str]) -> dict:
    """The automatic checks, per cell line (settings.json ``checks``)."""
    by_line = settings.get("checks") or {}
    rows = []
    for field, what, of in CHECKS:
        rows.append({"id": field, "what": what, "is_check": of is not None,
                     "by_line": {ln: by_line.get(ln, {}).get(field) for ln in lines},
                     "of": {ln: by_line.get(ln, {}).get(of) for ln in lines} if of else None})
    totals = {f: sum((by_line.get(ln, {}).get(f) or 0) for ln in lines) for f, _w, _o in CHECKS}
    failed = sum(totals[f] for f, _w, of in CHECKS if of)
    return {"rows": rows, "totals": totals, "failed": failed,
            "note": "Every check compares two records of the same run that were written independently; "
                    "a mismatch would mean the page shows a setting the run did not use."}


def _fold_shape(settings: dict) -> dict:
    """How many outer folds a split seed has and how many seeds were run (from the fold ids)."""
    ids, seeds = set(), set()
    for group in ("single", "fusion"):
        for by_line in (settings.get(group) or {}).values():
            for info in by_line.values():
                for f in info.get("folds") or []:
                    if f.get("fold"):
                        ids.add(str(f["fold"]))
                    if f.get("seed") is not None:
                        seeds.add(f["seed"])
    per_seed = sorted({i.partition("-")[2] for i in ids})
    return {"folds_per_seed": len(per_seed), "seeds": sorted(seeds)}


def _splits(dataset: dict, settings: dict, lines: list[str]) -> list[dict]:
    """One row per cell line: its knockdowns, cells and the number of outer folds."""
    by_id = dataset.get("lines") or {}
    shape = _fold_shape(settings)
    out = []
    for line in lines:
        d = by_id.get(line, {})
        out.append({"line": line, "n_knockdowns": d.get("n_knockdowns"), "n_cells": d.get("n_cells"),
                    "n_control_cells": d.get("n_control_cells"), "n_panel_genes": d.get("n_panel_genes"),
                    "n_eval_cells": (d.get("evaluation") or {}).get("n_cells"),
                    "folds": shape["folds_per_seed"], "seeds": len(shape["seeds"]),
                    "fold_fits": shape["folds_per_seed"] * len(shape["seeds"])})
    return out


if __name__ == "__main__":
    sys.exit(0 if build() else 1)
