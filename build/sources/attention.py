"""Learned per-embedding weights and training epochs of the fusion networks -> docs/data/attention.json.

Read from every fold record of ``<line>/fusion_benchmark/<run>/selected/s<seed>/choices.jsonl`` of the
models.yaml fusions (``kind: fusion``; control runs are left out):

* ``weights``: runs whose records carry ``view_weights`` (attention pooling with any head, the
  identity-loss test, gated fusion). As embpy_repro's fusion runner records it, a fold's value is the
  mean weight of each embedding over the fold's test knockdowns that have embeddings, from the fold's
  final network (``learned.view_weights``, 4 decimals): attention pooling = the per-gene attention
  weights averaged; gated fusion = the learned global weights given the embeddings present, averaged.
  Per line: the folds and the mean (and SD) over the folds. Embedding names are mapped to models.yaml
  ids with ``build/config.yaml`` ``fusion_view_models``.
* ``epochs``: runs whose records carry ``epochs`` (every learned fusion, transformer included): the
  number of epochs the fold's final network was trained for - the rounded mean, over the inner folds,
  of the early-stopping best epoch of the chosen candidate - with the chosen candidate (dropout,
  weight decay, layers, identity-loss weight, ...) and per line the counts of each candidate value.

New runs with these fields appear automatically once they are in models.yaml.
Run: ``python -m build.sources.attention [line ...]`` (a subset of lines is merged into the existing file).
"""
from __future__ import annotations

import statistics
import sys

from build import common
from build.sources.settings import candidate, counts, map_views, num, read_choices, view_ids

OUT = "attention.json"
#: models.yaml kinds whose runs are read (control runs would repeat the same networks with one view less)
KINDS = ("fusion",)


def _weights_entry(folds: list[dict]) -> dict:
    views = list(dict.fromkeys(v for f in folds for v in f["weights"]))
    per_view = {v: [f["weights"][v] for f in folds if f["weights"].get(v) is not None] for v in views}
    return {
        "n_folds": len(folds),
        "mean": {v: statistics.fmean(x) for v, x in per_view.items() if x},
        "sd": {v: (statistics.stdev(x) if len(x) > 1 else None) for v, x in per_view.items() if x},
        "folds": folds,
    }


def _epochs_entry(folds: list[dict]) -> dict:
    eps = [f["epochs"] for f in folds]
    cand: dict[str, list] = {}
    for f in folds:
        for k, v in f["candidate"].items():
            cand.setdefault(k, []).append(v)
    return {
        "n_folds": len(folds),
        "mean": statistics.fmean(eps), "min": min(eps), "max": max(eps),
        "candidate": {k: counts(v) for k, v in cand.items()},
        "folds": folds,
    }


def compute(only_lines: list[str] | None = None) -> dict:
    vmap = view_ids()
    models = [m for m in common.models()["models"]
              if m.get("kind") in KINDS and "fusion_run" in (m.get("results") or {})]
    weights: dict[str, dict] = {}
    epochs: dict[str, dict] = {}
    for line in common.lines():
        if only_lines and line["id"] not in only_lines:
            continue
        for model in models:
            if model.get("lines") and line["id"] not in model["lines"]:
                continue
            recs = read_choices(line, model["results"]["fusion_run"])
            w = [{"seed": int(r["seed"]), "fold": str(r["fold"]), "weights": map_views(r["view_weights"], vmap)}
                 for r in recs if r.get("view_weights")]
            e = [{"seed": int(r["seed"]), "fold": str(r["fold"]), "epochs": num(r["epochs"]), "candidate": candidate(r)}
                 for r in recs if r.get("epochs") is not None]
            if w:
                weights.setdefault(model["id"], {})[line["id"]] = _weights_entry(w)
            if e:
                epochs.setdefault(model["id"], {})[line["id"]] = _epochs_entry(e)
    return {"weights": weights, "epochs": epochs}


def _merge_existing(data: dict, rebuilt: list[str]) -> dict:
    """Keep the entries of the lines that were not rebuilt from the current attention.json."""
    try:
        old = common.read_json(OUT)
    except (OSError, ValueError):
        return data
    for section in ("weights", "epochs"):
        for sid, by_line in (old.get(section) or {}).items():
            for lid, entry in by_line.items():
                if lid not in rebuilt:
                    data[section].setdefault(sid, {})[lid] = entry
    return data


def build(only_lines: list[str] | None = None) -> list[str]:
    data = compute(only_lines)
    if only_lines:
        data = _merge_existing(data, list(only_lines))
    order = [ln["id"] for ln in common.lines()]
    for section in ("weights", "epochs"):
        data[section] = {sid: {lid: v[lid] for lid in order if lid in v} for sid, v in data[section].items()}
    # every embedding that has a weight, in the fusion_view_models order (others after it)
    known = list(dict.fromkeys(view_ids().values()))
    seen = {v for by_line in data["weights"].values() for e in by_line.values() for v in e["mean"]}
    views = [v for v in known if v in seen] + sorted(seen - set(known))
    out = {
        "schema": 1,
        "views": views,
        "weights": data["weights"],
        "epochs": data["epochs"],
        "notes": {
            "weights": ("Mean weight of each embedding over the fold's test knockdowns that have embeddings, from "
                        "the fold's final network, as recorded in the run's choices.jsonl (4 decimals). Attention "
                        "pooling: per-gene attention weights, averaged. Gated fusion: the learned global weights "
                        "given the embeddings present, averaged. mean/sd: over the line's folds."),
            "epochs": ("Epochs of the fold's final network: the rounded mean, over the inner folds, of the "
                       "early-stopping best epoch of the chosen candidate. candidate: how often each value of "
                       "each training setting was chosen."),
        },
    }
    path = common.write_json(OUT, out)
    n_w = sum(len(v) for v in data["weights"].values())
    n_e = sum(len(v) for v in data["epochs"].values())
    print(f"  attention: weights for {len(data['weights'])} runs ({n_w} run-lines), epochs for "
          f"{len(data['epochs'])} runs ({n_e} run-lines) -> {path.name}", flush=True)
    return [str(path)]


if __name__ == "__main__":
    build(sys.argv[1:] or None)
