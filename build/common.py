"""Shared helpers of the data build: paths, cell lines, registries and JSON output.

Every source module in ``build/sources`` uses these so that all data files follow the same conventions
(see DEVELOPER.md, "Data files"):

* local input locations come from ``build/paths.local.yaml`` (not committed; copy ``paths.example.yaml``)
  or the environment variables ``SITE_RESULTS_ROOT``, ``SITE_EMBEDDINGS_DIR``, ``SITE_ALIGNMENT_DIR``,
  ``SITE_GENESETS_DIR``, ``SITE_COUNTS_DIR``, ``SITE_S1_TIDY``, ``SITE_S1_DIR``;
* numbers are written with at most 6 significant digits, ``NaN``/``inf`` become ``null``;
* JSON is compact (no spaces) and UTF-8.
"""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
from typing import Any

import numpy as np
import yaml

REPO = Path(__file__).resolve().parents[1]
DOCS = REPO / "docs"
DATA = DOCS / "data"
CONFIG = DOCS / "config"
CACHE = REPO / "build" / "cache"
BUILD = REPO / "build"

_ENV = {"results_root": "SITE_RESULTS_ROOT", "embeddings_dir": "SITE_EMBEDDINGS_DIR",
        "alignment_dir": "SITE_ALIGNMENT_DIR", "genesets_dir": "SITE_GENESETS_DIR", "counts_dir": "SITE_COUNTS_DIR",
        "s1_tidy": "SITE_S1_TIDY", "s1_dir": "SITE_S1_DIR"}


def load_yaml(path: str | Path) -> Any:
    with open(path, encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def paths() -> dict[str, Path]:
    """Local input locations (results of the benchmark runs). Environment variables win over the file."""
    local = BUILD / "paths.local.yaml"
    cfg = load_yaml(local) if local.is_file() else {}
    out = {}
    for key, env in _ENV.items():
        value = os.environ.get(env) or cfg.get(key)
        if value:
            out[key] = Path(os.path.expandvars(str(value))).expanduser()
    if "results_root" not in out:
        raise SystemExit("Set results_root in build/paths.local.yaml (copy build/paths.example.yaml) "
                         "or the SITE_RESULTS_ROOT environment variable.")
    out.setdefault("embeddings_dir", out["results_root"] / "replogle_nadig" / "embeddings")
    return out


def config() -> dict:
    return load_yaml(BUILD / "config.yaml")


def lines() -> list[dict]:
    """[{id, label, folder}] in display order."""
    return list(config()["lines"])


def line_dir(line: dict) -> Path:
    return paths()["results_root"] / line["folder"]


def models() -> dict:
    return load_yaml(CONFIG / "models.yaml")


def metrics() -> dict:
    return load_yaml(CONFIG / "metrics.yaml")


def setup_embpy_env() -> None:
    """embpy_repro finds the benchmark outputs through its profile; point it at the results root."""
    os.environ["EMBPY_REPRO_OUT"] = str(paths()["results_root"])
    os.environ.setdefault("PYTHONUTF8", "1")


def clean(v: Any, digits: int = 6) -> Any:
    """Round floats to ``digits`` significant digits; NaN/inf -> None; numpy scalars -> Python."""
    if v is None:
        return None
    if isinstance(v, (bool, np.bool_)):
        return bool(v)
    if isinstance(v, (int, np.integer)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        f = float(v)
        if not math.isfinite(f):
            return None
        if f == 0.0:
            return 0.0
        return float(f"{f:.{digits}g}")
    if isinstance(v, dict):
        return {str(k): clean(x, digits) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [clean(x, digits) for x in v]
    if isinstance(v, np.ndarray):
        return [clean(x, digits) for x in v.tolist()]
    return v


def write_json(relpath: str, obj: Any, digits: int = 6) -> Path:
    """Write ``docs/data/<relpath>`` (compact UTF-8 JSON, cleaned numbers) and return its path."""
    path = DATA / relpath
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(clean(obj, digits), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    path.write_text(text, encoding="utf-8")
    return path


def read_json(relpath: str) -> Any:
    return json.loads((DATA / relpath).read_text(encoding="utf-8"))
