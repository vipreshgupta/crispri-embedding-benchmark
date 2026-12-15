"""Build the website's data files: run the source modules, then write docs/data/manifest.json.

Usage (from the repository root, in the embpy environment):

    python build/build_data.py                         # every light source
    python build/build_data.py --only scores settings  # just these sources (in the fixed order)
    python build/build_data.py --heavy                 # also the Cell Eval 2 ceiling and the UMAP spaces
    python build/build_data.py --lines k562            # line-wise sources rebuild K562 and keep the others
    python build/build_data.py --manifest              # only rewrite the manifest

Each source is a module ``build/sources/<name>.py`` with ``build(only_lines=None)`` (or ``build()``).
Sources run one after the other in one process (the machine running the build may have little memory).
A source that does not exist yet is skipped with a message; a source that fails is reported and the
others still run (exit code 1 at the end). To add a source: write the module and add one line to
``SOURCES`` below with its output files and a one-line description (shown in manifest.json).
"""
from __future__ import annotations

import argparse
import datetime as dt
import fnmatch
import gc
import importlib
import importlib.util
import inspect
import json
import sys
import time
import traceback
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:  # so that "python build/build_data.py" finds the ``build`` package
    sys.path.insert(0, str(REPO))

from build import common  # noqa: E402

#: name, heavy?, output files (under docs/data, glob), description. Run in this order. The ceiling runs
#: first because scores.json reads its cache (the Upper Bound rows); spaces is independent and slow.
SOURCES: list[tuple[str, bool, list[str], str]] = [
    ("ceiling", True, [],
     "Cell Eval 2 data ceiling (Upper Bound) of every line, cached in build/cache/ceiling for the scores"),
    ("dataset", False, ["dataset.json"],
     "Knockdowns, cells and gene panel of each cell line and their overlap"),
    ("scores", False, ["scores.json"],
     "Mean over knockdowns per model, line, split seed and metric, incl. pooled R2, normalised error, "
     "VCC and Cell Eval 2 scores against Train Mean and the Upper Bound"),
    ("knockdowns", False, ["knockdowns/*.json", "index.json"],
     "One value per knockdown, model and metric (mean over seeds) for every line"),
    ("settings", False, ["settings.json"],
     "What each model chose in each outer fold: variant, head, parameter, post-processing, fusion settings"),
    ("attention", False, ["attention.json"],
     "Learned per-embedding weights and training epochs of the fusion networks"),
    ("alignment", False, ["alignment.json"],
     "Alignment of each embedding and fused space with the real responses, and between embeddings"),
    ("depmap_strength", False, ["depmap_strength.json"],
     "DepMap gene effect vs response strength and how well each embedding predicts response strength"),
    ("spaces", True, ["spaces/*.json"],
     "UMAP positions and nearest neighbours of every knockdown in the real-response and embedding spaces"),
    # analyses on top of the files above (run after knockdowns, spaces, alignment and scores)
    ("contrasts", False, ["contrasts.json"],
     "Paired bootstrap 95% intervals over knockdowns for key model contrasts, per line and pooled"),
    ("predictability", False, ["predictability.json"],
     "Gain over Train Mean by response-strength quartile and response group (spaces gene set)"),
    ("alignment_vs_prediction", False, ["alignment_vs_prediction.json"],
     "Alignment with the real responses vs benchmark result per embedding and fused space, with Spearman rho"),
    # S1: seen knockdown, unseen cell line (leave one line out)
    ("s1", False, ["s1/scores.json"],
     "S1 (unseen line): mean over seeds per model, embedding, held-out line, test set and metric, the chosen "
     "settings, the splits and the checks"),
    ("s1_umap", True, ["s1/umap_*.json"],
     "S1 UMAPs: the same knockdown in four lines, and measured vs predicted changes in each held-out line"),
    # S2: unseen knockdown, seen cell line - the site's original benchmark, reshaped for the S1 blocks
    ("s2", False, ["s2/scores.json"],
     "S2 (unseen knockdown, seen line): every run per line and metric, the chosen heads and the splits, in the "
     "shape the S1 blocks read"),
    ("s2_umap", True, ["s2/umap_*.json"],
     "S2 UMAPs: every knockdown of a line by its measured change, with the outer folds that held it out and "
     "each method's score on it"),
]
MANIFEST = "manifest.json"


def _run(name: str, lines: list[str] | None) -> tuple[str, float, str]:
    """Run one source; returns (status, seconds, message)."""
    module_name = f"build.sources.{name}"
    if importlib.util.find_spec(module_name) is None:
        return "skipped", 0.0, f"build/sources/{name}.py does not exist yet"
    t0 = time.time()
    try:
        module = importlib.import_module(module_name)
        fn = getattr(module, "build", None)
        if fn is None:
            return "skipped", 0.0, f"{module_name} has no build() function"
        if inspect.signature(fn).parameters:
            fn(lines)          # build(only_lines=None): None = every line
        else:
            if lines:
                print(f"  {name}: builds every line (no line selection)", flush=True)
            fn()
        return "ok", time.time() - t0, ""
    except Exception as exc:  # report and continue with the other sources
        traceback.print_exc()
        return "failed", time.time() - t0, f"{type(exc).__name__}: {exc}"
    finally:
        gc.collect()


def _file_source(rel: str) -> str | None:
    """Which source writes docs/data/<rel> (from the SOURCES globs)."""
    if rel == MANIFEST:
        return "manifest"
    for name, _heavy, patterns, _text in SOURCES:
        if any(fnmatch.fnmatch(rel, p) for p in patterns):
            return name
    return None


def _now() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()


def previous_runs() -> dict[str, dict]:
    """The last recorded run of each source (from the current manifest), so a partial build keeps them."""
    try:
        runs = common.read_json(MANIFEST).get("runs") or {}
    except (OSError, ValueError):
        return {}
    names = {s[0] for s in SOURCES}
    return {k: v for k, v in runs.items() if k in names}


def write_manifest(runs: dict[str, dict]) -> Path:
    """docs/data/manifest.json: every file under docs/data (path relative to docs/, bytes), build time, sources.

    ``runs``: the last run of each source (status, seconds, time). The manifest lists itself too; its own
    size is settled by rewriting it until the size no longer changes.
    """
    built = _now()
    files = {}
    for path in sorted(p for p in common.DATA.rglob("*") if p.is_file()):
        rel = path.relative_to(common.DATA).as_posix()
        if rel == MANIFEST:
            continue
        stat = path.stat()
        files[rel] = {"path": path.relative_to(common.DOCS).as_posix(), "bytes": stat.st_size,
                      "modified": dt.datetime.fromtimestamp(stat.st_mtime, dt.timezone.utc).replace(microsecond=0).isoformat(),
                      "source": _file_source(rel)}
    manifest = {
        "schema": 1,
        "built": built,
        "files": files,
        "sources": {name: text for name, _heavy, _patterns, text in SOURCES},
        "runs": runs,
        "lines": [ln["id"] for ln in common.lines()],
    }
    out = common.DATA / MANIFEST
    size = None
    for _ in range(5):  # converge on the manifest's own byte size
        manifest["files"][MANIFEST] = {"path": f"data/{MANIFEST}", "bytes": size, "modified": built,
                                       "source": "manifest"}
        path = common.write_json(MANIFEST, manifest)
        if path.stat().st_size == size:
            break
        size = path.stat().st_size
    return out


def main(argv: list[str] | None = None) -> int:
    names = [s[0] for s in SOURCES]
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--only", nargs="+", metavar="SOURCE", choices=names, help="run only these sources")
    ap.add_argument("--heavy", action="store_true", help="also run the heavy sources (ceiling, spaces)")
    ap.add_argument("--lines", nargs="+", metavar="LINE", help="line ids for line-wise sources (default: all)")
    ap.add_argument("--manifest", action="store_true", help="only rewrite docs/data/manifest.json")
    args = ap.parse_args(argv)

    known = {ln["id"] for ln in common.lines()}
    if args.lines and set(args.lines) - known:
        ap.error(f"unknown line(s) {sorted(set(args.lines) - known)}; known: {sorted(known)}")
    selected = [] if args.manifest else [
        (name, heavy) for name, heavy, _p, _t in SOURCES
        if (name in args.only if args.only else (args.heavy or not heavy))]
    runs = previous_runs()
    failed = []
    t_all = time.time()
    for name, _heavy in selected:
        print(f"[{name}]", flush=True)
        status, seconds, msg = _run(name, args.lines)
        runs[name] = {"status": status, "seconds": round(seconds, 1), "time": _now(),
                      **({"message": msg} if msg else {}), **({"lines": args.lines} if args.lines else {})}
        print(f"[{name}] {status} ({seconds:.0f} s){': ' + msg if msg else ''}", flush=True)
        if status == "failed":
            failed.append(name)
    runs = {name: runs[name] for name, *_rest in SOURCES if name in runs}  # in the build order
    path = write_manifest(runs)
    n_files = len(json.loads(path.read_text(encoding="utf-8"))["files"])
    print(f"manifest: {n_files} files -> {path.relative_to(REPO).as_posix()} ({time.time() - t_all:.0f} s in total)")
    if failed:
        print(f"FAILED: {', '.join(failed)}", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
