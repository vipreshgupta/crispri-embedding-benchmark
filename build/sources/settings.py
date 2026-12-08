"""What every model chose in every outer fold -> docs/data/settings.json.

Single embeddings (models.yaml ``single_key`` / ``random_keys``), per cell line and outer fold (3 seeds x
3 folds; the fold id ``s<seed>-f<k>`` is the benchmark's):

* the **variant** (model options such as pooling, isoform, DNA region): for ``nested__<model>`` keys the
  variant with the lowest coverage-adjusted inner energy in that fold, from
  ``cell_benchmark/stats/nested_model_choice.csv``; for ``best_single`` the embedding chosen in that fold,
  from ``stats/best_single.csv``; otherwise the key itself;
* the **head** (``knn`` | ``ridge``), its **parameter** (k or alpha) and the **post-processing** (``post``:
  L2 norm x z-score x PCA) the inner cross-validation chose for that variant, from
  ``stats/inner_energy.parquet``. That table is the argmin of the inner energy over the candidates in
  ``<variant>/selection.parquet``, and ``manifest.jsonl`` records the configuration each unit was run with
  ("chosen configuration per fold", latest record per unit); the build compares all three and reports
  the comparison under ``checks``;
* ``energy``: the coverage-adjusted inner energy (the criterion that chose the variant and the best single;
  knockdowns without an embedding are scored with the Train Mean fallback), ``energy_covered``: the inner
  energy over the knockdowns the embedding covers (the criterion that chose head, parameter and post).

Fusion runs (``fusion_run``, fusions and control runs): every record of
``fusion_benchmark/<run>/selected/s<seed>/choices.jsonl`` - the chosen candidate (fusion parameters), the
head parameter, epochs (learned fusions), the inner energy and MSE (the selection criterion; mean-trained
heads are selected on the MSE and have no energy) and the per-embedding weights the method recorded
(learned view weights, kernel/MKL weights, or the stacking weights of the chosen head parameter), mapped
to models.yaml ids through ``build/config.yaml`` ``fusion_view_models``.

``summary`` blocks count the choices: head shares, the most common parameter (of the most common head),
variant and post-processing (ties: the first in fold order). ``counts`` gives how often kNN was chosen.
Run: ``python -m build.sources.settings [line ...]`` (a subset of lines is merged into the existing file).
"""
from __future__ import annotations

import json
import math
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import pandas as pd

from build import common

OUT = "settings.json"
NESTED = "nested__"
BEST_SINGLE = "best_single"

#: readable names of the variant options in an embedding key (embpy_repro EmbeddingVariant.variant_id)
OPTION_NAMES = {"region": "region", "iso": "isoform", "pool": "pooling", "layer": "layer"}
OPTION_VALUES = {("iso", "mean_all"): "mean of all", ("layer", "m1"): "last"}
#: post-processing tokens (embpy_repro PostprocessSpec.post_id = norm-<n>__scale-<s>__pca-<p>)
POST_VALUES = {("norm", "l2"): "L2 norm", ("norm", "none"): "no norm", ("scale", "zscore"): "z-score",
               ("scale", "none"): "no scaling", ("pca", "none"): "no PCA"}
HEADS = {"knn": "kNN", "ridge": "ridge", "train_mean": "Train Mean fallback"}
#: record fields of choices.jsonl handled explicitly; any other scalar field is kept under ``extra``
KNOWN_FIELDS = {"seed", "fold", "candidate", "head_param", "inner_energy", "inner_mse", "fallback_genes",
                "epochs", "view_weights", "weights", "stacking", "views", "relative_error", "top_eigenvalues"}


# ------------------------------------------------------------------------------------------- helpers

def num(value: Any) -> Any:
    """'10' -> 10, 10.0 -> 10, 0.1 -> 0.1, NaN/None/'' -> None (head parameters and counts)."""
    if value is None or isinstance(value, bool):
        return value
    try:
        f = float(value)
    except (TypeError, ValueError):
        return value
    if not math.isfinite(f):
        return None
    return int(f) if f.is_integer() else f


def num_f(value: Any) -> float | None:
    """A finite float or None (energies, MSEs)."""
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def key_text(value: Any) -> str:
    """Stable dictionary key for a counted value (numbers without a trailing .0)."""
    v = num(value)
    return json.dumps(v, sort_keys=True) if isinstance(v, (dict, list)) else str(v)


def fold_seed(fold: str) -> int:
    """'s1-f2' -> 1."""
    return int(str(fold).split("-")[0].lstrip("s"))


def read_manifest(path: Path) -> dict[str, dict]:
    """Latest record per unit of an append-only manifest.jsonl (the rule of embpy_repro.io.Manifest)."""
    out: dict[str, dict] = {}
    if not path.is_file():
        return out
    for raw in path.read_text(encoding="utf-8").splitlines():
        raw = raw.strip()
        if not raw:
            continue
        try:
            rec = json.loads(raw)
        except json.JSONDecodeError:
            continue  # a torn last line of a killed job
        out[str(rec.get("unit"))] = rec
    return out


def variant_parts(key: str) -> tuple[str, dict[str, str]]:
    """Embedding key -> (model id, options), as embpy_repro.genetic.representatives._parse splits it.

    'gene__protein__esm2_650M__iso-canonical__pool-mean__layer-m1' ->
    ('gene__protein__esm2_650M', {'iso': 'canonical', 'pool': 'mean', 'layer': 'm1'}).
    """
    parts = str(key).split("__")
    if len(parts) < 3 or "+" in key or "=" in key:
        return str(key), {}
    opts = {}
    for part in parts[3:]:
        name, _, value = part.partition("-")
        opts[name] = value
    return "__".join(parts[:3]), opts


def variant_label(key: str) -> str:
    """Readable options of a variant: 'isoform mean of all · pooling mean · layer last' ('' if none)."""
    _model, opts = variant_parts(key)
    return " · ".join(f"{OPTION_NAMES.get(k, k)} {OPTION_VALUES.get((k, v), v)}" for k, v in opts.items())


def post_label(post_id: str) -> str:
    """'norm-l2__scale-none__pca-50' -> 'L2 norm · no scaling · PCA 50'."""
    out = []
    for part in str(post_id).split("__"):
        name, _, value = part.partition("-")
        out.append(POST_VALUES.get((name, value), f"PCA {value}" if name == "pca" else f"{name} {value}"))
    return " · ".join(out)


def view_ids() -> dict[str, str]:
    """Fusion view name -> models.yaml id (build/config.yaml ``fusion_view_models``)."""
    return dict(common.config().get("fusion_view_models") or {})


def map_views(weights: dict | None, vmap: dict[str, str]) -> dict[str, float] | None:
    if not weights:
        return None
    return {vmap.get(k, k): num(v) for k, v in weights.items()}


def read_choices(line: dict, run: str) -> list[dict]:
    """Every fold record of a fusion run (all seeds found), sorted by fold id."""
    recs = []
    for path in sorted((common.line_dir(line) / "fusion_benchmark" / run / "selected").glob("s*/choices.jsonl")):
        for raw in path.read_text(encoding="utf-8").splitlines():
            raw = raw.strip()
            if raw:
                try:
                    recs.append(json.loads(raw))
                except json.JSONDecodeError:
                    continue  # a unit still being written
    return sorted(recs, key=lambda r: (fold_seed(r.get("fold", "s0")), str(r.get("fold"))))


def candidate(rec: dict) -> dict:
    c = rec.get("candidate")
    if isinstance(c, str):
        try:
            c = json.loads(c)
        except json.JSONDecodeError:
            return {"value": c}
    return {k: num(v) for k, v in (c or {}).items()}


def mode(values: list) -> Any:
    """Most common value (ties: the first in order); None for an empty list."""
    values = [v for v in values if v is not None]
    if not values:
        return None
    counts = Counter(key_text(v) for v in values)
    best = max(counts.values())
    return next(v for v in values if counts[key_text(v)] == best)


def counts(values: list) -> dict[str, int]:
    return dict(Counter(key_text(v) for v in values if v is not None))


# ------------------------------------------------------------------------------- single embeddings

class LineChoices:
    """The benchmark's choice tables of one cell line."""

    def __init__(self, line: dict):
        bench = common.line_dir(line) / "cell_benchmark"
        stats = bench / "stats"
        self.line = line
        ie = pd.read_parquet(stats / "inner_energy.parquet") if (stats / "inner_energy.parquet").is_file() \
            else pd.DataFrame(columns=["embedding_key", "fold"])
        self.config = {(str(r.embedding_key), str(r.fold)): r._asdict() for r in ie.itertuples(index=False)}
        nested = pd.read_csv(stats / "nested_model_choice.csv") if (stats / "nested_model_choice.csv").is_file() \
            else pd.DataFrame(columns=["model_id", "fold", "embedding_key", "energy"])
        self.nested = {(str(r.model_id), str(r.fold)): (str(r.embedding_key), float(r.energy))
                       for r in nested.itertuples(index=False)}
        best = pd.read_csv(stats / "best_single.csv") if (stats / "best_single.csv").is_file() \
            else pd.DataFrame(columns=["fold", "embedding_key", "energy"])
        self.best = {str(r.fold): (str(r.embedding_key), float(r.energy)) for r in best.itertuples(index=False)}
        self.manifest = read_manifest(bench / "manifest.jsonl")
        self.folds = sorted({f for _k, f in self.config}, key=lambda f: (fold_seed(f), f))

    def chosen(self, variant: str, fold: str) -> dict | None:
        """Head, parameter and post-processing of ``variant`` in ``fold`` (inner_energy.parquet; manifest as fallback)."""
        c = self.config.get((variant, fold))
        if c is not None:
            return {"head": str(c["model"]), "param": num(c["param"]), "post": str(c["post_id"]),
                    "energy": num_f(c.get("energy")), "energy_covered": num_f(c.get("energy_covered"))}
        rec = self.manifest.get(f"{variant}/selected/s{fold_seed(fold)}") or {}
        ch = (rec.get("choices") or {}).get(fold)
        if not ch:
            return None
        return {"head": str(ch.get("model")), "param": num(ch.get("param")), "post": ch.get("post_id"),
                "energy": None, "energy_covered": num_f(ch.get("inner_energy"))}

    def check(self) -> dict[str, int]:
        """Agreement of the three records of the chosen configuration (and of the variant energies)."""
        n = bad_manifest = bad_selection = bad_nested = 0
        selections: dict[str, pd.DataFrame | None] = {}
        bench = common.line_dir(self.line) / "cell_benchmark"
        for (key, fold), c in self.config.items():
            n += 1
            rec = self.manifest.get(f"{key}/selected/s{fold_seed(fold)}") or {}
            ch = (rec.get("choices") or {}).get(fold) or {}
            if (ch.get("model"), ch.get("post_id"), num(ch.get("param"))) != (c["model"], c["post_id"], num(c["param"])):
                bad_manifest += 1
            if key not in selections:
                p = bench / key / "selection.parquet"
                selections[key] = pd.read_parquet(p) if p.is_file() else None
            sel = selections[key]
            if sel is not None:
                best = sel[sel["fold"].astype(str) == fold].sort_values(["energy", "post_id", "model", "param"])
                if len(best) and (best.iloc[0]["model"], best.iloc[0]["post_id"], num(best.iloc[0]["param"])) != \
                        (c["model"], c["post_id"], num(c["param"])):
                    bad_selection += 1
        for (_model, fold), (variant, energy) in self.nested.items():
            c = self.config.get((variant, fold))
            if c is None or not math.isclose(float(c["energy"]), energy, rel_tol=1e-9):
                bad_nested += 1
        return {"compared": n, "manifest_mismatches": bad_manifest, "selection_argmin_mismatches": bad_selection,
                "nested_choices": len(self.nested), "nested_energy_mismatches": bad_nested}


def single_folds(model: dict, lc: LineChoices, ids_of_model: dict[str, str]) -> list[dict]:
    """Per-fold choices of one single-embedding set (all draws for ``random_keys``)."""
    res = model["results"]
    out = []
    if "random_keys" in res:
        plan = [(key, fold, key) for key in res["random_keys"] for fold in lc.folds]
    elif str(res.get("single_key", "")).startswith(NESTED):
        base = res["single_key"][len(NESTED):]
        plan = [(lc.nested[(base, f)][0], f, None) for f in lc.folds if (base, f) in lc.nested]
    elif res.get("single_key") == BEST_SINGLE:
        plan = [(lc.best[f][0], f, None) for f in lc.folds if f in lc.best]
    elif res.get("single_key"):
        plan = [(res["single_key"], f, None) for f in lc.folds if (res["single_key"], f) in lc.config]
    else:
        plan = []
    own = None if res.get("single_key") == BEST_SINGLE else model["id"]  # the best single names other models
    for variant, fold, draw in plan:
        c = lc.chosen(variant, fold)
        if c is None:
            continue
        rec = {"seed": fold_seed(fold), "fold": fold, **c, "variant": variant,
               "model": ids_of_model.get(variant_parts(variant)[0]) or ids_of_model.get(variant) or own}
        if draw:
            rec["draw"] = draw
        out.append(rec)
    return out


def single_summary(folds: list[dict]) -> dict:
    """Head shares and counts, parameter counts per head, the most common parameter/variant/post-processing."""
    heads = [f["head"] for f in folds]
    hc = Counter(heads)
    top = mode(heads)
    params: dict[str, dict[str, int]] = {}
    for f in folds:
        params.setdefault(f["head"], {}).setdefault(key_text(f["param"]), 0)
        params[f["head"]][key_text(f["param"])] += 1
    return {
        "n_folds": len(folds),
        "head": {h: round(n / len(folds), 6) for h, n in hc.items()},
        "head_counts": dict(hc),
        "param_mode": mode([f["param"] for f in folds if f["head"] == top]),
        "param_mode_head": top,
        "params": params,
        "variant_mode": mode([f["variant"] for f in folds]),
        "variants": counts([f["variant"] for f in folds]),
        "post_mode": mode([f["post"] for f in folds]),
        "posts": counts([f["post"] for f in folds]),
        "models": counts([f.get("model") for f in folds]),
    }


# ------------------------------------------------------------------------------------------- fusion

def fusion_fold(rec: dict, vmap: dict[str, str]) -> dict:
    """One choices.jsonl record; fields without a value (no head parameter, no epochs, ...) are left out."""
    out = {"seed": int(rec.get("seed", fold_seed(rec.get("fold", "s0")))), "fold": str(rec.get("fold")),
           "candidate": candidate(rec), "head_param": num(rec.get("head_param")),
           "epochs": num(rec.get("epochs")), "inner_energy": num_f(rec.get("inner_energy")),
           "inner_mse": num_f(rec.get("inner_mse")), "n_fallback": len(rec.get("fallback_genes") or []) or None}
    out = {k: v for k, v in out.items() if v is not None}
    if rec.get("view_weights"):
        out["weights"], out["weights_kind"] = map_views(rec["view_weights"], vmap), "learned"
    elif rec.get("weights"):
        out["weights"], out["weights_kind"] = map_views(rec["weights"], vmap), "kernel"
    elif rec.get("stacking"):
        stack = rec["stacking"]
        hp = next((k for k in stack if num(k) == out.get("head_param")), None)
        if hp is not None:
            out["weights"], out["weights_kind"] = map_views(stack[hp], vmap), "stacking"
    extra = {k: num(v) if not isinstance(v, str) else v for k, v in rec.items()
             if k not in KNOWN_FIELDS and isinstance(v, (int, float, str)) and not isinstance(v, bool)}
    if extra:
        out["extra"] = extra
    return out


def fusion_summary(folds: list[dict]) -> dict:
    out: dict[str, Any] = {"n_folds": len(folds)}
    cand: dict[str, list] = {}
    for f in folds:
        for k, v in f["candidate"].items():
            cand.setdefault(k, []).append(v)
    out["candidate"] = {k: counts(v) for k, v in cand.items()}
    out["candidate_mode"] = mode([f["candidate"] for f in folds])
    hps = [f["head_param"] for f in folds if f.get("head_param") is not None]
    if hps:
        out["head_param"] = counts(hps)
        out["head_param_mode"] = mode(hps)
    eps = [f["epochs"] for f in folds if f.get("epochs") is not None]
    if eps:
        out["epochs"] = {"mean": sum(eps) / len(eps), "min": min(eps), "max": max(eps)}
    ws = [f["weights"] for f in folds if f.get("weights")]
    if ws:
        views = list(dict.fromkeys(v for w in ws for v in w))
        out["weights_mean"] = {v: sum(w.get(v, 0.0) or 0.0 for w in ws) / len(ws) for v in views}
    return out


# -------------------------------------------------------------------------------------------- build

def compute(only_lines: list[str] | None = None) -> dict:
    models = [m for m in common.models()["models"] if m.get("results")]
    vmap = view_ids()
    # embedding model id (``gene__static__pops``) or key -> models.yaml id, to name the best single's choices
    ids_of_model: dict[str, str] = {}
    for m in models:
        key = m["results"].get("single_key")
        if key and key != BEST_SINGLE:
            ids_of_model[key[len(NESTED):] if key.startswith(NESTED) else key] = m["id"]
    single: dict[str, dict] = {}
    fusion: dict[str, dict] = {}
    best: dict[str, list] = {}
    checks: dict[str, dict] = {}
    by_line: dict[str, dict] = {}
    for line in common.lines():
        if only_lines and line["id"] not in only_lines:
            continue
        lc = LineChoices(line)
        checks[line["id"]] = lc.check()
        # kNN among the chosen configurations of every variant (random draws excluded), as in the facts sheet
        variants = {k: c for k, c in lc.config.items() if not k[0].startswith("random-gaussian-")}
        knn = by_line[line["id"]] = {
            "variant_folds_knn": sum(c["model"] == "knn" for c in variants.values()),
            "variant_folds": len(variants), "variant_keys": len({k for k, _f in variants}),
            "single_embedding_folds_knn": 0, "single_embedding_folds": 0}
        for model in models:
            res = model["results"]
            if model.get("lines") and line["id"] not in model["lines"]:
                continue
            if "single_key" in res or "random_keys" in res:
                folds = single_folds(model, lc, ids_of_model)
                if folds:
                    single.setdefault(model["id"], {})[line["id"]] = {"folds": folds, "summary": single_summary(folds)}
                    if model.get("kind") == "single":
                        knn["single_embedding_folds"] += len(folds)
                        knn["single_embedding_folds_knn"] += sum(f["head"] == "knn" for f in folds)
            elif "fusion_run" in res:
                recs = read_choices(line, res["fusion_run"])
                if recs:
                    folds = [fusion_fold(r, vmap) for r in recs]
                    views = [vmap.get(v, v) for v in (recs[0].get("views") or {})]
                    fusion.setdefault(model["id"], {})[line["id"]] = {"views": views, "folds": folds,
                                                                     "summary": fusion_summary(folds)}
        best[line["id"]] = [{"seed": fold_seed(f), "fold": f, "chosen": ids_of_model.get(variant_parts(k)[0], k),
                             "variant": k, "energy": e}
                            for f, (k, e) in sorted(lc.best.items(), key=lambda x: (fold_seed(x[0]), x[0]))]
    return {"single": single, "fusion": fusion, "best_single": best, "checks": checks,
            "counts": {"by_line": by_line}}


def _totals(by_line: dict[str, dict]) -> dict[str, int]:
    """Sum of the per-line kNN counts (variant_keys: the largest per-line number of variants)."""
    keys = ("variant_folds_knn", "variant_folds", "single_embedding_folds_knn", "single_embedding_folds")
    out = {k: sum(int(v.get(k, 0)) for v in by_line.values()) for k in keys}
    out["variant_keys"] = max((int(v.get("variant_keys", 0)) for v in by_line.values()), default=0)
    return out


def _labels(data: dict) -> dict:
    variants = {f["variant"] for by_line in data["single"].values() for v in by_line.values() for f in v["folds"]}
    posts = {f["post"] for by_line in data["single"].values() for v in by_line.values() for f in v["folds"]}
    return {"head": HEADS, "param": {"knn": "k", "ridge": "alpha"},
            "variant": {k: variant_label(k) for k in sorted(variants)},
            "post": {p: post_label(p) for p in sorted(p for p in posts if p)}}


def _merge_existing(data: dict, rebuilt: list[str]) -> dict:
    """Keep the entries of the lines that were not rebuilt from the current settings.json."""
    try:
        old = common.read_json(OUT)
    except (OSError, ValueError):
        return data
    for section in ("single", "fusion"):
        for sid, by_line in (old.get(section) or {}).items():
            for lid, entry in by_line.items():
                if lid not in rebuilt:
                    data[section].setdefault(sid, {})[lid] = entry
    for section in ("best_single", "checks"):
        for lid, entry in (old.get(section) or {}).items():
            if lid not in rebuilt:
                data[section][lid] = entry
    for lid, entry in ((old.get("counts") or {}).get("by_line") or {}).items():
        if lid not in rebuilt:
            data["counts"]["by_line"][lid] = entry
    return data


def build(only_lines: list[str] | None = None) -> list[str]:
    data = compute(only_lines)
    if only_lines:
        data = _merge_existing(data, [ln["id"] for ln in common.lines() if ln["id"] in only_lines])
    order = [ln["id"] for ln in common.lines()]
    for section in ("single", "fusion"):
        for sid in data[section]:
            data[section][sid] = {lid: data[section][sid][lid] for lid in order if lid in data[section][sid]}
    for section in ("best_single", "checks"):
        data[section] = {lid: data[section][lid] for lid in order if lid in data[section]}
    data["counts"]["by_line"] = {lid: data["counts"]["by_line"][lid] for lid in order if lid in data["counts"]["by_line"]}
    data["counts"]["total"] = _totals(data["counts"]["by_line"])
    out = {"schema": 1, **data, "labels": _labels(data),
           "notes": {
               "single": ("Per outer fold: the variant (nested_model_choice.csv / best_single.csv), then the head, "
                          "parameter (k or alpha) and post-processing chosen for it by the lowest inner energy "
                          "distance (inner_energy.parquet = argmin of <variant>/selection.parquet, as recorded in "
                          "manifest.jsonl). energy: coverage-adjusted inner energy; energy_covered: over the "
                          "knockdowns the embedding covers."),
               "fusion": ("Per outer fold, the record of fusion_benchmark/<run>/selected/s<seed>/choices.jsonl: chosen "
                          "candidate, head parameter, epochs of the final network, inner energy and MSE, and the "
                          "per-embedding weights (learned: mean view weight of the network; kernel: kernel/MKL "
                          "weights; stacking: weights of the chosen head parameter)."),
               "counts": ("variant_folds: every embedding variant (random draws excluded) x outer fold x line; "
                          "single_embedding_folds: the models.yaml single embeddings (their per-fold variant)."),
           }}
    path = common.write_json(OUT, out)
    c = data["counts"]["total"]
    print(f"  settings: kNN chosen in {c['variant_folds_knn']} of {c['variant_folds']} variant fold choices "
          f"({c['variant_keys']} variants), {c['single_embedding_folds_knn']} of {c['single_embedding_folds']} for "
          f"the single embeddings; checks {data['checks']} -> {path.name}", flush=True)
    return [str(path)]


if __name__ == "__main__":
    build(sys.argv[1:] or None)
