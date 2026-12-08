"""Dataset numbers of every cell line and the overlap between the lines -> docs/data/dataset.json.

Per line (DEVELOPER.md, "dataset.json"), from the prepared single-cell data (``singlecell/``) and the benchmark:

* ``n_knockdowns``: benchmarked knockdowns (the Train Mean rows of ``cell_benchmark/stats/baselines.parquet``);
* ``n_cells``: every cell of the prepared screen, control cells included = the sum of ``singlecell/means.npz``
  ``n_cells`` over the benchmarked knockdowns and the pooled control (checked against ``report.json``);
* ``n_control_cells``: the control (non-targeting) cells among them;
* ``n_panel_genes``: genes measured = the gene panel of the prepared data (``means.npz`` ``genes``);
* ``cells_per_knockdown``: {min, median, max} cells per benchmarked knockdown in the screen (the same counts as
  ``knockdowns/<line>.json`` ``cells``);
* ``n_alignment_genes``: knockdowns whose gene has all nine fusion embeddings = the genes of
  ``docs/data/spaces/<line>.json`` when that file exists, else the intersection of the embedding tables of
  build/config.yaml ``fusion_views`` with the knockdowns (both are compared when both exist; ``null`` when
  neither is available, e.g. no embedding tables on this machine and no spaces file yet);

plus two blocks that explain those numbers:

* ``evaluation``: the subsample that predictions are scored against (``singlecell/cells.h5ad``): ``n_cells``,
  ``n_control_cells``, ``max_cells_per_knockdown`` and ``cells_per_knockdown`` {min, median, max}
  (``report.json`` and ``qc.csv``);
* ``panel``: how the gene panel was built (``report.json``): ``n_genes_screen`` (genes of the raw count matrix),
  ``n_hvg`` (most variable genes), ``n_targets_added`` (measured knockdown targets that were not among them).

``overlap`` across the lines: ``knockdowns_in_n_lines`` ({"1": .., "4": ..}: knockdowns by the number of lines
they are benchmarked in), ``panel_genes_shared_all`` (panel genes measured in every line), ``panel_genes_union``
(in any line) and ``lines`` (the lines counted). ``fields`` holds a plain-language definition of every number
(for headers and tooltips).

Cheap: no cell matrix is read. ``only_lines`` recomputes only those lines' entries (the others are kept from
the existing file); the overlap always uses every line with inputs.
Run: ``python -m build.sources.dataset [line ...]`` from the repository root (embpy environment).
"""
from __future__ import annotations

import csv
import json
import sys
from collections import Counter
from collections.abc import Sequence
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from build import common
from build.sources.knockdowns import benchmarked_knockdowns

#: plain-language definitions of the numbers (shown by the site next to them)
FIELDS = {
    "n_knockdowns": "Knockdowns in the benchmark; each one is a test knockdown once per split seed.",
    "n_cells": "All cells of the prepared screen: the cells of the benchmarked knockdowns plus the control cells.",
    "n_control_cells": "Control cells (non-targeting guides).",
    "n_panel_genes": "Genes measured (the gene panel): the most variable genes plus the knockdown targets measured "
                     "in the screen.",
    "cells_per_knockdown": "Cells per knockdown in the screen: smallest, median and largest.",
    "n_alignment_genes": "Knockdowns whose gene has all nine fusion embeddings (the gene set of the alignment "
                         "analysis and the UMAP explorer).",
    "evaluation": "The cells that predictions are scored against: a seeded subsample of at most "
                  "max_cells_per_knockdown cells of every knockdown, plus n_control_cells control cells.",
    "panel": "How the gene panel was built: the n_hvg most variable of the screen's n_genes_screen genes, plus "
             "n_targets_added knockdown targets that were measured but not among them.",
    "knockdowns_in_n_lines": "Knockdowns by the number of cell lines they are benchmarked in.",
    "panel_genes_shared_all": "Panel genes measured in every cell line.",
    "panel_genes_union": "Panel genes measured in at least one cell line.",
}


def _num(x: float) -> int | float:
    """Whole numbers as int (a median of 109.0 is written 109)."""
    x = float(x)
    return int(x) if x.is_integer() else x


def _spread(values: Sequence[float]) -> dict:
    a = np.asarray(values, dtype=np.float64)
    return {"min": _num(a.min()), "median": _num(np.median(a)), "max": _num(a.max())}


def _singlecell(line: dict) -> Path:
    return common.line_dir(line) / "singlecell"


def _means_index(line: dict) -> tuple[dict[str, int], str, list[str]]:
    """``means.npz`` without the expression matrix: cells per id, the control id and the panel genes."""
    with np.load(_singlecell(line) / "means.npz", allow_pickle=False) as z:
        n_cells = dict(zip((str(x) for x in z["mean_ids"]), (int(n) for n in z["n_cells"])))
        return n_cells, str(z["control_id"]), [str(g) for g in z["genes"]]


def fusion_view_genes() -> list[set[str]]:
    """Gene sets of the nine fusion embedding tables (only their stored index column is read)."""
    emb = common.paths()["embeddings_dir"]
    out = []
    for key in common.config()["fusion_views"].values():
        path = emb / f"{key}.parquet"
        pf = pq.ParquetFile(path)
        index_cols = [c for c in ((pf.schema_arrow.pandas_metadata or {}).get("index_columns") or [])
                      if isinstance(c, str)]
        if not index_cols:
            raise ValueError(f"{path.name}: no stored gene index column")
        out.append({str(g) for g in pq.read_table(path, columns=index_cols[:1]).column(0).to_pylist()})
    return out


def _alignment_genes(line: dict, knockdowns: Sequence[str], views: list[set[str]] | None) -> int | None:
    """Genes of spaces/<line>.json when present (the site's alignment set), else the intersection computed from
    the embedding tables (``views``; None = tables not available). None when neither is available."""
    computed = len(set(knockdowns).intersection(*views)) if views is not None else None
    path = common.DATA / "spaces" / f"{line['id']}.json"
    n = None
    if path.is_file():
        try:
            n = len(json.loads(path.read_text(encoding="utf-8"))["genes"])
        except (ValueError, KeyError) as exc:  # e.g. a file that is being written
            print(f"  WARNING {line['id']}: spaces/{line['id']}.json unreadable ({exc})", flush=True)
    if n is None:
        if computed is None:
            print(f"  WARNING {line['id']}: no spaces file and no embedding tables; n_alignment_genes left empty",
                  flush=True)
        else:
            print(f"  {line['id']}: alignment genes computed from the embedding tables ({computed}); "
                  f"spaces/{line['id']}.json not available", flush=True)
        return computed
    if computed is not None and n != computed:
        print(f"  WARNING {line['id']}: spaces file has {n} genes, the embedding tables give {computed}", flush=True)
    return n


def line_numbers(line: dict, knockdowns: Sequence[str], views: list[set[str]] | None) -> dict:
    """The dataset.json entry of one line."""
    lid = line["id"]
    sc = _singlecell(line)
    report = json.loads((sc / "report.json").read_text(encoding="utf-8"))
    n_cells, control, panel = _means_index(line)
    missing = [k for k in knockdowns if k not in n_cells]
    if missing:
        raise ValueError(f"{lid}: {len(missing)} benchmarked knockdowns have no cell count in means.npz")
    with open(sc / "qc.csv", encoding="utf-8", newline="") as fh:
        eval_cells = {r["perturbation"]: int(r["n_eval_cells"]) for r in csv.DictReader(fh)}

    entry = {
        "n_knockdowns": len(knockdowns),
        "n_cells": sum(n_cells.values()),  # the benchmarked knockdowns and the pooled control
        "n_control_cells": n_cells[control],
        "n_panel_genes": len(panel),
        "cells_per_knockdown": _spread([n_cells[k] for k in knockdowns]),
        "n_alignment_genes": _alignment_genes(line, knockdowns, views),
        "evaluation": {
            "n_cells": int(report["n_eval_cells"]),
            "n_control_cells": int(report["control"]["n_eval_cells"]),
            "max_cells_per_knockdown": int(report["settings"]["max_cells_per_perturbation"]),
            "cells_per_knockdown": _spread([eval_cells[k] for k in knockdowns if k in eval_cells]),
        },
        "panel": {
            "n_genes_screen": int(report["genes"]["n_raw"]),
            "n_hvg": int(report["genes"]["hvg"]["n_hvg"]),
            "n_targets_added": int(report["genes"]["hvg"]["n_targets_added"]),
        },
    }

    # consistency with the preparation report (printed; a difference does not stop the build)
    checks = {
        "knockdowns = report n_perturbations": (entry["n_knockdowns"], report["n_perturbations"]),
        "knockdowns = means.npz ids without control": (set(knockdowns), set(n_cells) - {control}),
        "cells = report n_cells_raw": (entry["n_cells"], report["n_cells_raw"]),
        "control cells = report": (entry["n_control_cells"], report["control"]["n_cells"]),
        "panel = report n_panel": (entry["n_panel_genes"], report["genes"]["n_panel"]),
        "panel = hvg + targets added": (entry["n_panel_genes"], entry["panel"]["n_hvg"] + entry["panel"]["n_targets_added"]),
        "eval cells = qc + control": (entry["evaluation"]["n_cells"],
                                      sum(eval_cells.values()) + entry["evaluation"]["n_control_cells"]),
        "every knockdown in qc.csv": (len([k for k in knockdowns if k in eval_cells]), len(knockdowns)),
    }
    bad = [name for name, (a, b) in checks.items() if a != b]
    print(f"  {lid}: {len(checks) - len(bad)}/{len(checks)} report checks agree"
          + (f"; DIFFER: {', '.join(bad)}" if bad else ""), flush=True)
    return entry


def build(only_lines: list[str] | None = None) -> list[str]:
    """Write docs/data/dataset.json (every line; ``only_lines`` recomputes just those entries)."""
    existing_file = common.DATA / "dataset.json"
    existing = (common.read_json("dataset.json").get("lines") or {}) if existing_file.is_file() else {}
    entries: dict[str, dict] = {}
    kd_sets: dict[str, set[str]] = {}
    panels: dict[str, set[str]] = {}
    views: list[set[str]] | None = None
    views_read = False  # the embedding tables are read once, and only when a line is recomputed
    for line in common.lines():
        lid = line["id"]
        try:
            knockdowns = sorted(benchmarked_knockdowns(line)["perturbation"].unique())
            panels[lid] = set(_means_index(line)[2])
        except (FileNotFoundError, OSError) as exc:
            print(f"WARNING {lid}: inputs missing ({exc}); left out of this build", flush=True)
            if lid in existing:
                entries[lid] = existing[lid]
            continue
        kd_sets[lid] = set(knockdowns)
        if only_lines and lid not in only_lines and lid in existing:
            entries[lid] = existing[lid]
            continue
        if not views_read:
            views_read = True
            try:
                views = fusion_view_genes()
            except (OSError, ValueError, KeyError) as exc:  # e.g. no embedding tables on this machine
                print(f"WARNING embedding tables unavailable ({exc}); n_alignment_genes from docs/data/spaces only",
                      flush=True)
        entries[lid] = line_numbers(line, knockdowns, views)

    counts = Counter(g for kd in kd_sets.values() for g in kd)
    overlap = {
        "knockdowns_in_n_lines": {str(n): sum(1 for c in counts.values() if c == n) for n in range(1, len(kd_sets) + 1)},
        "panel_genes_shared_all": len(set.intersection(*panels.values())) if panels else 0,
        "panel_genes_union": len(set.union(*panels.values())) if panels else 0,
        "lines": list(kd_sets),
    }
    path = common.write_json("dataset.json", {"schema": 1, "lines": entries, "overlap": overlap, "fields": FIELDS})
    for lid, e in entries.items():
        print(f"{lid}: {e['n_knockdowns']} knockdowns, {e['n_cells']} cells ({e['n_control_cells']} control), "
              f"{e['n_panel_genes']} panel genes, cells per knockdown {e['cells_per_knockdown']}, "
              f"{e['n_alignment_genes']} alignment genes", flush=True)
    print(f"overlap: {overlap}", flush=True)
    return [str(path)]


if __name__ == "__main__":
    build(sys.argv[1:] or None)
