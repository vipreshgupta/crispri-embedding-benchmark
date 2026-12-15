"""Recompute a random sample of the numbers on the site straight from the result files and compare.

Independent of the build: this file uses its own pandas/numpy code (it imports nothing from ``build/``
except the location of the result files, read from ``build/paths.local.yaml`` or the ``SITE_*``
environment variables as DEVELOPER.md describes). Checked, for a random sample (``--seed``):

* scores.json: Cell Eval 2 per-knockdown means, ``pooled_r2``, ``normalised_error`` and their ``n``, for
  single embeddings, baselines (incl. the random-embedding average), Best single, fusion and control
  runs, and the Upper Bound (``build/cache/ceiling``); Train Mean's composite scores are 0;
* knockdowns/<line>.json: per-knockdown values (mean over seeds), cells, test folds, fallback seeds;
* settings.json: kNN share and parameter counts of single embeddings, fusion head parameters;
* attention.json: mean learned weight per embedding;
* alignment.json: values and chance levels against the alignment CSVs, the closed-form chance levels
  (TSI and QSI 0.5, mutual kNN 10/(n - 1));
* dataset.json: knockdowns, cells, control cells, panel genes, cells per knockdown, overlap;
* the Upper Bound: Spearman-Brown 2r/(1+r) of the mean half-split value, recomputed from the cached
  per-knockdown half-split scores;
* the 4-line aggregation of the site (DEVELOPER.md, "Client-side aggregation"), the differences to Train
  Mean paired by split seed and the gap closed, re-implemented here and, with ``--browser``, compared with
  what ``window.atlas`` computes in a real browser.
* s1/scores.json (the S1 tab): every value (mean, SD, seeds) against the S1 result table (``s1_tidy``), the
  ridge / control-expression / kNN settings against the energy-selected choice tables and the splits
  against ``splits.csv`` (``s1_dir``), and the labels against the label lists of the S1 tables' script
  (``s1_tidy.py`` next to the table). ``--s1-only`` runs just this check.

A stored number passes when it equals the recomputed one rounded to the digits the file keeps (6
significant digits; 5 in knockdowns/<line>.json), with a relative slack of 1e-6.

Run (embpy environment, needs pandas, numpy, pyarrow, pyyaml):
    python tests/check_data.py [--n 80] [--seed 0] [--browser [PYTHON_WITH_PLAYWRIGHT]]
Exit code 0 when every sampled number matches, 1 otherwise.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
DOCS = REPO / "docs"
DATA = DOCS / "data"


# ------------------------------------------------------------------------------------------ helpers

def load(rel: str):
    return json.loads((DATA / rel).read_text(encoding="utf-8"))


def same(stored, mine, digits: int = 6) -> bool:
    """``stored`` equals ``mine`` rounded to ``digits`` significant digits (relative slack 1e-6)."""
    if stored is None or mine is None:
        return stored is None and (mine is None or (isinstance(mine, float) and not math.isfinite(mine)))
    if isinstance(stored, (int, float)) and isinstance(mine, (int, float)):
        mine = float(mine)
        if not math.isfinite(mine):
            return False
        if mine == 0:
            return abs(stored) < 1e-12
        unit = 10 ** (math.floor(math.log10(abs(mine))) - digits + 1)
        return abs(stored - mine) <= 0.5 * unit + 1e-6 * abs(mine)
    return stored == mine


class Report:
    def __init__(self):
        self.rows: list[tuple[str, str, object, object, bool]] = []

    def add(self, kind: str, what: str, stored, mine, ok: bool | None = None, digits: int = 6):
        if ok is None:
            ok = same(stored, mine, digits)
        self.rows.append((kind, what, stored, mine, bool(ok)))

    def print(self) -> int:
        bad = [r for r in self.rows if not r[4]]
        by_kind = defaultdict(lambda: [0, 0])
        for k, *_rest, ok in self.rows:
            by_kind[k][0] += 1
            by_kind[k][1] += (not ok)
        print()
        print(f"{'check':36s} {'numbers':>7s} {'mismatch':>8s}")
        print("-" * 54)
        for k, (n, b) in by_kind.items():
            print(f"{k:36s} {n:7d} {b:8d}")
        print("-" * 54)
        print(f"{'total':36s} {len(self.rows):7d} {len(bad):8d}")
        for k, what, s, m, _ in bad:
            print(f"MISMATCH {k}: {what}: site {s!r} vs recomputed {m!r}")
        return 1 if bad else 0


def fmt(v):
    return f"{v:.6g}" if isinstance(v, float) else str(v)


# ------------------------------------------------------------------------------------------ inputs

def local_paths() -> dict[str, Path]:
    import yaml

    cfg = {}
    f = REPO / "build" / "paths.local.yaml"
    if f.is_file():
        cfg = yaml.safe_load(f.read_text(encoding="utf-8")) or {}
    env = {"results_root": "SITE_RESULTS_ROOT", "alignment_dir": "SITE_ALIGNMENT_DIR",
           "s1_tidy": "SITE_S1_TIDY", "s1_dir": "SITE_S1_DIR"}
    out = {}
    for k, e in env.items():
        v = os.environ.get(e) or cfg.get(k)
        if v:
            out[k] = Path(os.path.expandvars(str(v))).expanduser()
    return out


class Raw:
    """Lazy, cached reads of the raw per-knockdown tables."""

    def __init__(self, root: Path, folders: dict[str, str]):
        self.root, self.folders = root, folders
        self._cache: dict = {}

    def stats(self, line: str) -> Path:
        return self.root / self.folders[line] / "cell_benchmark" / "stats"

    def table(self, line: str, results: dict, columns: list[str]):
        """Per-knockdown rows (one DataFrame per draw) of a models.yaml ``results`` entry."""
        import pandas as pd

        cols = ["seed", "fold", "perturbation", *columns]
        key = (line, json.dumps(results, sort_keys=True), tuple(cols))
        if key in self._cache:
            return self._cache[key]
        st = self.stats(line)
        if "single_key" in results or "random_keys" in results:
            keys = [results["single_key"]] if "single_key" in results else list(results["random_keys"])
            df = pd.read_parquet(st / "selected.parquet", columns=["embedding_key", *cols],
                                 filters=[("embedding_key", "in", keys)])
            out = [df[df["embedding_key"] == k].drop(columns="embedding_key") for k in keys]
        elif "baseline_key" in results:
            df = pd.read_parquet(st / "baselines.parquet", columns=["model", *cols],
                                 filters=[("model", "==", results["baseline_key"])])
            out = [df.drop(columns="model")]
        elif "fusion_run" in results:
            run = self.root / self.folders[line] / "fusion_benchmark" / results["fusion_run"] / "selected"
            parts = []
            for p in sorted(run.glob("s*/metrics.parquet")):
                import pyarrow.parquet as pq

                names = pq.ParquetFile(p).schema_arrow.names
                parts.append(pd.read_parquet(p, columns=[c for c in cols if c in names]))
            out = [pd.concat(parts, ignore_index=True)] if parts else []
        else:
            out = []
        for d in out:
            d["seed"] = d["seed"].astype(int)
            d["perturbation"] = d["perturbation"].astype(str)
            d["fold"] = d["fold"].astype(str)
        self._cache[key] = out
        return out


# ------------------------------------------------------------------------------------------ scores

def my_seed_value(df, tm, seed: int, metric: str):
    """(value, n) of one draw, one split seed, one metric - own implementation of DEVELOPER.md's rules."""
    import numpy as np

    g = df[df["seed"] == seed]
    if metric == "pooled_r2":
        t = tm[tm["seed"] == seed]
        if not len(g) or not np.isfinite(g["delta_mse"].to_numpy(float)).any():
            return None
        r2s, n = [], 0
        for fold in sorted(t["fold"].unique()):
            tf = t[t["fold"] == fold][["perturbation", "delta_mse"]]
            mf = g[g["fold"] == fold][["perturbation", "delta_mse"]].rename(columns={"delta_mse": "m"})
            j = tf.merge(mf, on="perturbation", how="left")
            m = j["m"].to_numpy(float)
            tv = j["delta_mse"].to_numpy(float)
            m = np.where(np.isnan(m), tv, m)            # missing prediction = Train Mean
            r2s.append(1.0 - np.nansum(m) / np.nansum(tv))
            n += int(np.isfinite(tv).sum())
        return float(np.mean(r2s)), n
    if metric == "normalised_error":
        if "expr_mse_unbiased_capped" not in g:
            return None
        a = g["expr_mse_unbiased_capped"].to_numpy(float)
        b = g["expr_distance_unbiased"].to_numpy(float)
        ok = np.isfinite(a) & np.isfinite(b)
        if not ok.any():
            return None
        return float(a[ok].sum() / b[ok].sum()), int(ok.sum())
    if metric not in g:
        return None
    v = g[metric].to_numpy(float)
    v = v[np.isfinite(v)]
    return (float(v.mean()), int(len(v))) if len(v) else None


def check_scores(rep: Report, rng: random.Random, raw: Raw, models: dict, n_target: int):
    import numpy as np
    import pandas as pd

    sc = load("scores.json")
    S, L, M = sc["sets"], sc["lines"], sc["metrics"]
    by_id = {m["id"]: m for m in models["models"]}

    def cat(set_id):
        m = by_id[set_id]
        r = m.get("results") or {}
        if r.get("ceiling"):
            return "upper_bound"
        if "random_keys" in r:
            return "random"
        if set_id == "best_single":
            return "best_single"
        return m["kind"]

    def mclass(metric):
        return metric if metric in ("pooled_r2", "normalised_error", "vcc_score", "ce2_score") else "column"

    strata = defaultdict(list)
    for row in sc["rows"]:
        s, l, seed, m, v, n = row
        if mclass(M[m]) in ("vcc_score", "ce2_score"):
            continue
        strata[(cat(S[s]), mclass(M[m]))].append(row)
    keys = sorted(strata)
    per = max(2, n_target // max(1, len(keys)))
    sample = []
    for k in keys:
        rows = strata[k]
        sample += rng.sample(rows, min(per, len(rows)))
    needed = ["delta_mse", "expr_mse_unbiased_capped", "expr_distance_unbiased"]
    for s, l, seed, m, v, n in sample:
        set_id, line, metric = S[s], L[l], M[m]
        what = f"{set_id} {line} s{seed} {metric}"
        res = by_id[set_id]["results"]
        if res.get("ceiling"):
            agg = pd.read_csv(REPO / "build" / "cache" / "ceiling" / f"{line}_s{seed}_agg.csv")
            mine = float(agg.loc[agg["metric"] == metric, "ceiling"].iloc[0])
            r = pd.read_parquet(REPO / "build" / "cache" / "ceiling" / f"{line}_s{seed}_results.parquet")
            r = r[(r["metric"] == metric) & np.isfinite(r["value"].astype(float))]
            rep.add("scores: upper_bound", what, v, mine)
            rep.add("scores: n", what + " n", n, int(r["perturbation"].nunique()), ok=n == int(r["perturbation"].nunique()))
            half = float(r["value"].astype(float).mean())  # independent of the cached aggregate
            rep.add("scores: upper_bound 2r/(1+r)", what, v, 2 * half / (1 + half))
            continue
        cols = [metric] if mclass(metric) == "column" else []
        draws = raw.table(line, res, [*dict.fromkeys(cols + needed)])
        tm = raw.table(line, {"baseline_key": "train_mean"}, ["delta_mse"])[0]
        vals = [my_seed_value(d, tm, seed, metric) for d in draws]
        vals = [x for x in vals if x is not None]
        if not vals:
            rep.add(f"scores: {cat(set_id)}", what, v, None, ok=False)
            continue
        mine = float(np.mean([x[0] for x in vals]))
        my_n = int(round(np.mean([x[1] for x in vals])))
        kind = f"scores: {cat(set_id)}" + ("" if mclass(metric) == "column" else f" {metric}")
        rep.add(kind, what, v, mine)
        rep.add("scores: n", what + " n", n, my_n, ok=n == my_n)
    # Train Mean is the reference of both composite scores: it must score 0 everywhere
    tm_i = S.index("train_mean")
    comp = [r for r in sc["rows"] if r[0] == tm_i and M[r[3]] in ("vcc_score", "ce2_score")]
    for s, l, seed, m, v, n in rng.sample(comp, min(4, len(comp))):
        rep.add("scores: composite (TM = 0)", f"train_mean {L[l]} s{seed} {M[m]}", v, 0.0, ok=abs(v) < 1e-9)
    return sc


# ------------------------------------------------------------------------------------------ knockdowns

def check_knockdowns(rep: Report, rng: random.Random, raw: Raw, models: dict, lines: list[str], n_target: int):
    import numpy as np

    by_id = {m["id"]: m for m in models["models"]}
    for i in range(n_target):
        line = lines[i % len(lines)]
        kd = load(f"knockdowns/{line}.json")
        set_id = rng.choice(kd["sets"])
        metric = rng.choice(kd["metrics"])
        gi = rng.randrange(len(kd["genes"]))
        gene = kd["genes"][gi]
        stored = kd["values"][set_id][metric][gi]
        draws = raw.table(line, by_id[set_id]["results"], [metric])
        per_seed = defaultdict(list)
        for d in draws:
            g = d[d["perturbation"] == gene]
            for seed, x in zip(g["seed"], g[metric].astype(float)):
                if np.isfinite(x):
                    per_seed[int(seed)].append(float(x))
        mine = float(np.mean([np.mean(v) for v in per_seed.values()])) if per_seed else None
        rep.add("knockdowns: value", f"{line} {set_id} {metric} {gene}", stored, mine, digits=5)
    # cells, folds and fallback seeds of a few genes per line
    for line in lines:
        kd = load(f"knockdowns/{line}.json")
        z = np.load(raw.root / raw.folders[line] / "singlecell" / "means.npz", allow_pickle=True)
        ncells = dict(zip(map(str, z["mean_ids"]), map(int, z["n_cells"])))
        tm = raw.table(line, {"baseline_key": "train_mean"}, ["delta_mse"])[0]
        rep.add("knockdowns: genes", f"{line} genes = Train Mean perturbations", len(kd["genes"]),
                tm["perturbation"].nunique(), ok=sorted(kd["genes"]) == sorted(tm["perturbation"].unique()))
        for gi in rng.sample(range(len(kd["genes"])), 2):
            g = kd["genes"][gi]
            rep.add("knockdowns: cells", f"{line} {g} cells", kd["cells"][gi], ncells.get(g), ok=kd["cells"][gi] == ncells.get(g))
            t = tm[tm["perturbation"] == g].sort_values("seed")
            folds = list(t["fold"])
            rep.add("knockdowns: folds", f"{line} {g} folds", kd["folds"].get(g), folds, ok=kd["folds"].get(g) == folds)
        # fallback seeds of one single embedding
        fb_sets = [s for s in kd.get("fallback", {}) if (by_id[s].get("results") or {}).get("single_key")]
        if fb_sets:
            s = rng.choice(fb_sets)
            d = raw.table(line, by_id[s]["results"], ["fallback"])[0]
            mine = defaultdict(list)
            for gene, seed, f in zip(d["perturbation"], d["seed"], d["fallback"]):
                if bool(f):
                    mine[gene].append(int(seed))
            mine = {k: sorted(v) for k, v in mine.items()}
            stored = {k: sorted(v) for k, v in kd["fallback"][s].items()}
            rep.add("knockdowns: fallback", f"{line} {s} fallback seeds ({len(stored)} genes)", len(stored), len(mine), ok=stored == mine)


# ------------------------------------------------------------------------------------------ settings, attention

def check_settings(rep: Report, rng: random.Random, raw: Raw, models: dict, lines: list[str]):
    import pandas as pd

    st = load("settings.json")
    by_id = {m["id"]: m for m in models["models"]}
    singles = [s for s in st["single"] if (by_id.get(s, {}).get("results") or {}).get("single_key")]
    for s in rng.sample(singles, min(6, len(singles))):
        line = rng.choice([l for l in lines if l in st["single"][s]])
        stats = raw.stats(line)
        ie = pd.read_parquet(stats / "inner_energy.parquet")
        key = by_id[s]["results"]["single_key"]
        if key == "best_single":
            ch = pd.read_csv(stats / "best_single.csv")[["fold", "embedding_key"]]
        elif key.startswith("nested__"):
            ch = pd.read_csv(stats / "nested_model_choice.csv")
            ch = ch[ch["model_id"] == key[len("nested__"):]][["fold", "embedding_key"]]
        else:
            ch = pd.DataFrame({"fold": sorted(ie[ie["embedding_key"] == key]["fold"].unique()), "embedding_key": key})
        j = ch.merge(ie, on=["fold", "embedding_key"], how="left")
        heads = list(j["model"])
        share = heads.count("knn") / len(heads)
        summ = st["single"][s][line]["summary"]
        rep.add("settings: kNN share", f"{s} {line} kNN share ({len(heads)} folds)", summ["head"].get("knn", 0.0), share)
        params = defaultdict(lambda: defaultdict(int))
        for h, p in zip(j["model"], j["param"]):
            params[h][str(int(float(p))) if float(p).is_integer() else str(p)] += 1
        stored = {h: dict(v) for h, v in (summ.get("params") or {}).items()}
        mine = {h: dict(v) for h, v in params.items()}
        rep.add("settings: parameters", f"{s} {line} parameter counts", stored, mine, ok=_norm_counts(stored) == _norm_counts(mine))
    fus = list(st["fusion"])
    for s in rng.sample(fus, min(4, len(fus))):
        line = rng.choice(list(st["fusion"][s]))
        run = raw.root / raw.folders[line] / "fusion_benchmark" / by_id[s]["results"]["fusion_run"] / "selected"
        counts = defaultdict(int)
        for p in sorted(run.glob("s*/choices.jsonl")):
            for ln in p.read_text(encoding="utf-8").splitlines():
                if ln.strip():
                    rec = json.loads(ln)
                    hp = rec.get("head_param")
                    if hp is not None:
                        counts[_pstr(hp)] += 1
        stored = st["fusion"][s][line]["summary"].get("head_param") or {}
        rep.add("settings: fusion head", f"{s} {line} head parameter counts", stored, dict(counts),
                ok=_norm_counts(stored) == _norm_counts(counts))


def _pstr(v) -> str:
    try:
        f = float(v)
        return str(int(f)) if f.is_integer() else repr(f)
    except (TypeError, ValueError):
        return str(v)


def _norm_counts(d) -> dict:
    def norm(x):
        if isinstance(x, dict):
            return {_pstr(k): norm(v) for k, v in x.items()}
        return x
    return norm(dict(d))


def check_attention(rep: Report, rng: random.Random, raw: Raw, models: dict, cfg: dict):
    att = load("attention.json")
    by_id = {m["id"]: m for m in models["models"]}
    vmap = cfg["fusion_view_models"]
    for s in list(att["weights"])[:3]:
        line = rng.choice(list(att["weights"][s]))
        run = raw.root / raw.folders[line] / "fusion_benchmark" / by_id[s]["results"]["fusion_run"] / "selected"
        acc = defaultdict(list)
        for p in sorted(run.glob("s*/choices.jsonl")):
            for ln in p.read_text(encoding="utf-8").splitlines():
                if ln.strip():
                    w = json.loads(ln).get("view_weights") or {}
                    for k, v in w.items():
                        acc[vmap.get(k, k)].append(float(v))
        view = rng.choice(sorted(acc))
        mine = sum(acc[view]) / len(acc[view])
        rep.add("attention: mean weight", f"{s} {line} {view} ({len(acc[view])} folds)", att["weights"][s][line]["mean"].get(view), mine)


# ------------------------------------------------------------------------------------------ alignment

def check_alignment(rep: Report, rng: random.Random, adir: Path, cfg: dict, n_target: int):
    import pandas as pd

    al = load("alignment.json")
    resp = pd.read_csv(adir / "alignment_response.csv")
    views = pd.read_csv(adir / "alignment_views.csv")
    fused = {"fused: concatenation": "fused_concat", "fused: CCA (GCCA)": "fused_cca", "fused: Procrustes": "fused_procrustes"}
    vmap = {**cfg["fusion_view_models"], **fused}
    site = {(r["line"], r["space"], r["metric"]): r for r in al["response"]}
    rows = resp.to_dict("records")
    for r in rng.sample(rows, min(n_target, len(rows))):
        key = (r["line"], vmap.get(r["space"], r["space"]), r["metric"])
        s = site.get(key)
        rep.add("alignment: response", " ".join(key), s and s["value"], float(r["value"]))
        rep.add("alignment: response chance", " ".join(key) + " chance", s and s.get("chance"), float(r["null"]))
        closed = {"tsi": 0.5, "qsi": 0.5, "mutual_knn": 10 / (int(r["n"]) - 1)}.get(r["metric"])
        if closed is not None:
            rep.add("alignment: closed-form chance", " ".join(key), s and s.get("chance"), closed)
    pairs = {(p["metric"], frozenset((p["a"], p["b"]))): p for p in al["pairs"]}
    prow = views.to_dict("records")
    for r in rng.sample(prow, min(max(4, n_target // 2), len(prow))):
        key = (r["metric"], frozenset((vmap.get(r["a"], r["a"]), vmap.get(r["b"], r["b"]))))
        p = pairs.get(key)
        rep.add("alignment: pairs", f"{r['metric']} {r['a']} vs {r['b']}", p and p["value"], float(r["value"]))
        rep.add("alignment: pair null", f"{r['metric']} {r['a']} vs {r['b']} null", p and p["null"], float(r["null"]))
    for line, n in al["n_genes"].items():
        rep.add("alignment: chance", f"{line} mutual kNN chance = 10/(n-1)", al["chance"][line]["mutual_knn"], 10 / (n - 1))


# ------------------------------------------------------------------------------------------ dataset

def check_dataset(rep: Report, raw: Raw, lines: list[str]):
    import numpy as np

    ds = load("dataset.json")
    sets = {}
    for line in lines:
        d = ds["lines"][line]
        z = np.load(raw.root / raw.folders[line] / "singlecell" / "means.npz", allow_pickle=True)
        ids = list(map(str, z["mean_ids"]))
        nc = dict(zip(ids, map(int, z["n_cells"])))
        tm = raw.table(line, {"baseline_key": "train_mean"}, ["delta_mse"])[0]
        kds = sorted(tm["perturbation"].unique())
        sets[line] = set(kds)
        control = str(z["control_id"])
        cells = [nc[g] for g in kds]
        rep.add("dataset", f"{line} n_knockdowns", d["n_knockdowns"], len(kds), ok=d["n_knockdowns"] == len(kds))
        rep.add("dataset", f"{line} n_control_cells", d["n_control_cells"], nc.get(control), ok=d["n_control_cells"] == nc.get(control))
        rep.add("dataset", f"{line} n_cells", d["n_cells"], sum(cells) + nc[control], ok=d["n_cells"] == sum(cells) + nc[control])
        rep.add("dataset", f"{line} n_panel_genes", d["n_panel_genes"], len(z["genes"]), ok=d["n_panel_genes"] == len(z["genes"]))
        cpk = {"min": min(cells), "median": float(np.median(cells)), "max": max(cells)}
        rep.add("dataset", f"{line} cells_per_knockdown", d["cells_per_knockdown"], cpk,
                ok=all(same(d["cells_per_knockdown"][k], cpk[k]) for k in cpk))
        sp = DATA / "spaces" / f"{line}.json"
        if sp.is_file():
            n_al = len(json.loads(sp.read_text(encoding="utf-8"))["genes"])
            rep.add("dataset", f"{line} n_alignment_genes", d["n_alignment_genes"], n_al, ok=d["n_alignment_genes"] == n_al)
    counts = defaultdict(int)
    for g in set().union(*sets.values()):
        counts[str(sum(g in s for s in sets.values()))] += 1
    stored = ds["overlap"]["knockdowns_in_n_lines"]
    rep.add("dataset", "overlap knockdowns_in_n_lines", stored, dict(counts), ok=stored == dict(counts))
    idx = load("index.json")["genes"]
    mine = {g: sorted(l for l in lines if g in sets[l]) for g in set().union(*sets.values())}
    rep.add("dataset", "index.json genes -> lines", len(idx), len(mine),
            ok={g: sorted(v) for g, v in idx.items()} == mine)


# ------------------------------------------------------------------------------------------ aggregation

def seed_values(sc: dict, set_id: str, metric: str, line: str) -> tuple[dict, list, dict]:
    """({seed: value}, lines, {line: largest n}) of a set: per line its seeds; 'all' = per seed the mean over the
    set's lines that have the metric (seeds present in every one of them)."""
    S, L, M = sc["sets"], sc["lines"], sc["metrics"]
    s_i, m_i = S.index(set_id), M.index(metric)
    by_line, n_of = defaultdict(dict), {}
    for s, l, seed, m, v, n in sc["rows"]:
        if s == s_i and m == m_i and v is not None:
            by_line[L[l]][seed] = v
            if isinstance(n, (int, float)):
                n_of[L[l]] = max(n_of.get(L[l], n), n)
    lines = [l for l in L if l in by_line]
    if line != "all":
        return dict(by_line.get(line, {})), [line] if line in by_line else [], n_of
    if not lines:
        return {}, [], n_of
    common = set.intersection(*(set(by_line[l]) for l in lines))
    return {k: sum(by_line[l][k] for l in lines) / len(lines) for k in sorted(common)}, lines, n_of


def aggregate(sc: dict, set_id: str, metric: str, line: str):
    """DEVELOPER.md: per line mean ± SD over seeds; 'all' = per seed the mean over the set's lines (seeds
    present in every one of them), then mean ± SD over those seeds. SD = sample SD, null with one seed."""
    vals = list(seed_values(sc, set_id, metric, line)[0].values())
    if not vals:
        return None
    mu = sum(vals) / len(vals)
    sd = math.sqrt(sum((x - mu) ** 2 for x in vals) / (len(vals) - 1)) if len(vals) > 1 else None
    return {"mean": mu, "sd": sd, "nSeeds": len(vals)}


def paired(sc: dict, set_id: str, ref: str, metric: str, line: str):
    """set - ref paired by split seed (DEVELOPER.md): mean over the seeds both have of the per-seed differences
    (for 'all' only when both cover the same lines; never with the Upper Bound), else the difference of the means.
    -> (difference, ref's mean on those seeds, set's mean, ref's mean) or None"""
    a, la, _ = seed_values(sc, set_id, metric, line)
    b, lb, _ = seed_values(sc, ref, metric, line)
    if not a or not b:
        return None
    mean = lambda xs: sum(xs) / len(xs)  # noqa: E731
    common = sorted(set(a) & set(b)) if "upper_bound" not in (set_id, ref) and la == lb else []
    if common:
        return mean([a[k] - b[k] for k in common]), mean([b[k] for k in common]), mean(list(a.values())), mean(list(b.values()))
    return mean(list(a.values())) - mean(list(b.values())), mean(list(b.values())), mean(list(a.values())), mean(list(b.values()))


def gap(sc: dict, set_id: str, metric: str, line: str):
    """Gap closed (set - Train Mean) / (Upper Bound - Train Mean) on the lines all three have; None where the Upper
    Bound is missing or covers fewer knockdowns than the set (DE direction)."""
    _, ub_lines, ub_n = seed_values(sc, "upper_bound", metric, "all")
    _, tm_lines, _ = seed_values(sc, "train_mean", metric, "all")
    _, set_lines, set_n = seed_values(sc, set_id, metric, "all")
    if not ub_lines or not set_lines:
        return None
    if line != "all":
        if line not in set_lines or line not in ub_lines:
            return None
        set_lines = ub_lines = [line]
    common = [l for l in set_lines if l in tm_lines and l in ub_lines]
    if not common or any(l in ub_n and l in set_n and ub_n[l] < set_n[l] for l in common):
        return None
    per = [paired(sc, set_id, "train_mean", metric, l) for l in common]
    sv = sum(d + r for d, r, _a, _b in per) / len(per)
    tm = sum(r for _d, r, _a, _b in per) / len(per)
    ub = sum(aggregate(sc, "upper_bound", metric, l)["mean"] for l in common) / len(common)
    return None if ub == tm else (sv - tm) / (ub - tm)


def aggregation_cells(sc: dict, rng: random.Random, n: int = 12):
    cells = []
    sets = list(sc["sets"])
    for _ in range(n * 3):
        s = rng.choice(sets)
        m = rng.choice(sc["metrics"])
        line = rng.choice(["all", "all", *sc["lines"]])
        exp = aggregate(sc, s, m, line)
        if exp is not None:
            cells.append({"set": s, "metric": m, "line": line, "expected": exp})
        if len(cells) >= n:
            break
    # always include the headline cells
    for s, m in (("best_single", "pds_cosine"), ("upper_bound", "pds_cosine"), ("fusion_attention_knn", "pds_cosine"),
                 ("fusion_attention_mean_linear", "pooled_r2"), ("fusion_stacking_knn", "de_wilcoxon_direction_match"),
                 ("string_functional", "pds_cosine")):
        if s in sets:
            exp = aggregate(sc, s, m, "all")
            if exp:
                cells.append({"set": s, "metric": m, "line": "all", "expected": exp})
    for c in cells:  # the difference to Train Mean and the gap closed of the same cells
        d = paired(sc, c["set"], "train_mean", c["metric"], c["line"])
        c["delta"] = d[0] if d else None
        c["gap"] = gap(sc, c["set"], c["metric"], c["line"])
    return cells


BROWSER_SNIPPET = r'''
import json, socket, subprocess, sys, time, contextlib
from playwright.sync_api import sync_playwright
docs, cells = sys.argv[1], json.loads(open(sys.argv[2], encoding="utf-8").read())
with contextlib.closing(socket.socket()) as s:
    s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "-d", docs],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    time.sleep(1.0)
    with sync_playwright() as p:
        try:
            b = p.chromium.launch(channel="msedge", headless=True, args=["--no-proxy-server"])
        except Exception:
            b = p.chromium.launch(headless=True, args=["--no-proxy-server"])
        pg = b.new_page()
        pg.route("**/*", lambda r, q: r.continue_() if r.request.url.startswith(f"http://127.0.0.1:{port}") else r.fulfill(status=200, body=""))
        pg.goto(f"http://127.0.0.1:{port}/#/reference/glossary", wait_until="domcontentloaded")
        pg.wait_for_function("() => window.atlas && document.querySelector('.page') && !document.querySelector('.block.is-busy')", timeout=60000)
        out = pg.evaluate("""async (cells) => { const sc = await window.atlas.data.scores();
          return cells.map(c => { const v = sc.value(c.set, c.line, c.metric); const d = sc.pairedDelta(c.set, 'train_mean', c.metric, c.line);
            return v ? {mean: v.mean, sd: v.sd, nSeeds: v.nSeeds, delta: d ? d.mean : null, gap: sc.gap(c.set, c.metric, c.line)} : null; }); }""", cells)
        b.close()
    print(json.dumps(out))
finally:
    srv.terminate()
'''


def check_aggregation(rep: Report, sc: dict, rng: random.Random, browser: str | None):
    cells = aggregation_cells(sc, rng)
    if not browser:
        print("  (aggregation in the browser not checked: run with --browser [python with playwright])")
        return
    tmp = Path(os.environ.get("TEMP", "/tmp")) / "check_data_cells.json"
    tmp.write_text(json.dumps([{k: c[k] for k in ("set", "metric", "line")} for c in cells]), encoding="utf-8")
    script = Path(os.environ.get("TEMP", "/tmp")) / "check_data_browser.py"
    script.write_text(BROWSER_SNIPPET, encoding="utf-8")
    try:
        out = subprocess.run([browser, str(script), str(DOCS), str(tmp)], capture_output=True, text=True, timeout=300)
        got = json.loads(out.stdout.strip().splitlines()[-1])
    except Exception as exc:  # noqa: BLE001
        rep.add("aggregation: browser", f"browser run failed: {exc}", None, None, ok=False)
        return
    finally:
        with_suppress(lambda: tmp.unlink())
        with_suppress(lambda: script.unlink())
    for c, g in zip(cells, got):
        e = c["expected"]
        what = f"{c['set']} {c['metric']} {c['line']}"
        if g is None:
            rep.add("aggregation: browser", what, None, e["mean"], ok=False)
            continue
        rep.add("aggregation: browser", what + " mean", g["mean"], e["mean"], ok=abs(g["mean"] - e["mean"]) <= 1e-9 * max(1, abs(e["mean"])))
        ok_sd = (g["sd"] is None and e["sd"] is None) or (g["sd"] is not None and e["sd"] is not None and abs(g["sd"] - e["sd"]) <= 1e-9)
        rep.add("aggregation: browser", what + " sd", g["sd"], e["sd"], ok=ok_sd)
        rep.add("aggregation: browser", what + " seeds", g["nSeeds"], e["nSeeds"], ok=g["nSeeds"] == e["nSeeds"])
        for k in ("delta", "gap"):  # paired difference to Train Mean, gap closed
            mine_k, theirs = c[k], g.get(k)
            ok_k = (mine_k is None and theirs is None) or (
                mine_k is not None and theirs is not None and abs(theirs - mine_k) <= 1e-9 * max(1, abs(mine_k)))
            rep.add(f"aggregation: browser {k}", f"{what} {k}", theirs, mine_k, ok=ok_k)


def with_suppress(fn):
    try:
        fn()
    except Exception:  # noqa: BLE001
        pass


# ------------------------------------------------------------------------------------------ S1

def check_s1(rep: Report, tidy_csv: Path, s1_dir: Path):
    """docs/data/s1/scores.json against the S1 result table, the choice tables, the splits and the labels."""
    import ast

    import pandas as pd

    site = load("s1/scores.json")
    units = [u["id"] for u in site["units"]]
    lines = site["lines"]
    sets = [x["id"] for x in site["sets"]]
    metrics = [m["id"] for m in site["metrics"]]
    rows = {(units[u], lines[l], sets[t], metrics[m]): (mean, sd, n) for u, l, t, m, mean, sd, n in site["rows"]}

    # every value, both ways: each site row is in the table, and each table row of a site unit is on the site
    tidy = pd.read_csv(tidy_csv)
    tidy = tidy[tidy["unit"].isin(units)]
    seen = set()
    for r in tidy.itertuples(index=False):
        key = (r.unit, r.line, r.test_set, r.metric)
        seen.add(key)
        got = rows.get(key)
        if got is None:
            rep.add("s1 values", f"{key} missing on the site", None, float(r.mean), ok=False)
            continue
        rep.add("s1 values", f"{key} mean", got[0], float(r.mean))
        rep.add("s1 values", f"{key} sd", got[1], None if pd.isna(r.sd) else float(r.sd))
        rep.add("s1 values", f"{key} seeds", got[2], int(r.n_seeds), ok=got[2] == int(r.n_seeds))
    for key in rows.keys() - seen:
        rep.add("s1 values", f"{key} is on the site but not in the table", rows[key][0], None, ok=False)

    # settings chosen by the energy distance
    ch = site["choices"]
    alphas = pd.read_csv(s1_dir / "energy_vs_mse" / "alphas.csv")
    alphas = alphas[(alphas["selection"] == "energy") & alphas["unit"].str.startswith("emb__")]
    ctx = pd.read_csv(s1_dir / "ctx_2026-12-14" / "ctx_choices.csv")
    # emb_ctx_int (embedding x control expression) was dropped from the analysis on 15 Dec
    ctx = ctx[~ctx["unit"].str.startswith("emb_ctx_int")]
    knn = pd.read_csv(s1_dir / "knn_2026-12-13" / "knn_choices.csv")
    knn = knn[knn["selection"] == "energy"]
    for family, table, fields in (("ridge", alphas, ("alpha", "at_grid_edge", "n_fallback")),
                                  ("ctx", ctx, ("alpha", "at_grid_edge", "n_fallback")),
                                  ("knn", knn, ("k", "post_id", "at_grid_edge", "n_fallback"))):
        mine = {(c["unit"], c["line"]): c for c in ch[family]}
        rep.add("s1 choices", f"{family}: number of choices", len(mine), len(table), ok=len(mine) == len(table))
        for r in table.to_dict("records"):
            c = mine.get((r["unit"], r["line"]))
            if c is None:
                rep.add("s1 choices", f"{family} {r['unit']} {r['line']} missing on the site", None, r[fields[0]], ok=False)
                continue
            for f in fields:
                want = r[f]
                want = bool(want) if f == "at_grid_edge" else int(want) if f in ("k", "n_fallback") else want
                rep.add("s1 choices", f"{family} {r['unit']} {r['line']} {f}", c[f], want,
                        ok=(same(c[f], float(want)) if f == "alpha" else c[f] == want))

    # splits
    sp = {x["line"]: x for x in site["splits"]}
    for r in pd.read_csv(s1_dir / "splits.csv").to_dict("records"):
        for f in ("n_train", "n_test_any", "n_test_all4", "n_excluded"):
            rep.add("s1 splits", f"{r['line']} {f}", sp[r["line"]][f], int(r[f]), ok=sp[r["line"]][f] == int(r[f]))
        inner = "; ".join(f"{i['validation']}: fit {i['n_fit']}, validation {i['n_validation']}" for i in sp[r["line"]]["inner"])
        rep.add("s1 splits", f"{r['line']} inner folds", inner, r["inner"], ok=inner == r["inner"])
    for x in site["sets"]:
        for line, n in x["n"].items():
            want = sp[line]["n_test_any" if x["id"] == "any" else "n_test_all4"]
            rep.add("s1 splits", f"test set {x['id']} {line}", n, want, ok=n == want)

    # labels: exactly those of the S1 tables' script
    script = tidy_csv.with_name("s1_tidy.py")
    if script.is_file():
        tree = ast.parse(script.read_text(encoding="utf-8"))
        lists = {t.id: ast.literal_eval(node.value) for node in tree.body if isinstance(node, ast.Assign)
                 for t in node.targets if isinstance(t, ast.Name) and t.id in ("METRICS", "MODEL_LABEL", "EMB_LABEL")}
        for mid, label, source, direction, chance, digits in lists["METRICS"]:
            m = next(x for x in site["metrics"] if x["id"] == mid)
            for f, want in (("label", label), ("source", source), ("direction", direction), ("chance", chance), ("digits", digits)):
                rep.add("s1 labels", f"metric {mid} {f}", m.get(f), want, ok=m.get(f) == want)
        for mid, label in lists["MODEL_LABEL"].items():
            m = next(x for x in site["models"] if x["id"] == mid)
            rep.add("s1 labels", f"model {mid}", m["label"], label, ok=m["label"] == label)
        for eid, label in lists["EMB_LABEL"].items():
            e = next(x for x in site["embeddings"] if x["id"] == eid)
            rep.add("s1 labels", f"embedding {eid}", e["label"], label, ok=e["label"] == label)
    else:
        print(f"check_data: {script.name} not found next to the S1 table - S1 labels skipped")


# ------------------------------------------------------------------------------------------ S2

def check_s2(rep: Report):
    """docs/data/s2/scores.json against the files it is a reshape of.

    The S2 tab is a second view of ``docs/data/scores.json``: every cell of it must be the mean over the
    split seeds of exactly one benchmark run. Here the run of each unit is worked out from the unit's own
    id, not from build/sources/s2.py, so a wrong mapping there shows up as a mismatch; the run sets are
    also checked to be disjoint and to cover the table, so no run can be silently dropped or counted twice.
    """
    import statistics

    import yaml

    site = load("s2/scores.json")
    src = load("scores.json")
    settings = load("settings.json")
    dataset = load("dataset.json")
    reg = {m["id"]: m for m in yaml.safe_load((DOCS / "config" / "models.yaml").read_text(encoding="utf-8"))["models"]}

    # ---- which benchmark run each unit of the tab is ------------------------------------------------
    runs = set(src["sets"])
    # the suffix of a fusion run name -> the head column it is shown in
    HEAD = {"knn": "fusion_knn", "ridge": "fusion_head", "linear": "fusion_head",
            "mean_knn": "fusion_mean_knn", "mean_ridge": "fusion_mean_head", "mean_linear": "fusion_mean_head"}
    run_of: dict[str, str] = {}
    for u in (x["id"] for x in site["units"]):
        model, _, emb = u.partition("__")
        if not emb:                                   # train_mean, best_single, upper_bound, ...
            run_of[u] = model
        elif model == "single":
            run_of[u] = emb
        elif model.startswith("ctrl_"):               # the control runs keep their own id
            run_of[u] = u
        else:                                         # fusion_<head>__<technique>
            hits = [r for r in runs if r.startswith(f"fusion_{emb}_")
                    and HEAD.get(r[len(f"fusion_{emb}_"):]) == model]
            rep.add("s2 mapping", f"{u}: one run", len(hits), 1, ok=len(hits) == 1)
            if len(hits) == 1:
                run_of[u] = hits[0]
    rep.add("s2 mapping", "every unit has a run", len(run_of), len(site["units"]), ok=len(run_of) == len(site["units"]))
    rep.add("s2 mapping", "no two units share a run", len(set(run_of.values())), len(run_of),
            ok=len(set(run_of.values())) == len(run_of))
    missing = sorted(r for r in runs if r not in set(run_of.values()))
    rep.add("s2 mapping", f"runs of the table not shown: {missing}", missing, [], ok=not missing)
    rep.add("s2 mapping", "every run of a unit is in the table", sorted(set(run_of.values()) - runs), [],
            ok=not (set(run_of.values()) - runs))

    # ---- every value: mean and SD over the seeds of that run ----------------------------------------
    cols = src["columns"]
    i_set, i_line, i_metric, i_value = (cols.index(c) for c in ("set", "line", "metric", "value"))
    src_metrics = [m["id"] if isinstance(m, dict) else m for m in src["metrics"]]
    per: dict[tuple, list[float]] = defaultdict(list)
    for r in src["rows"]:
        per[(src["sets"][r[i_set]], src["lines"][r[i_line]], src_metrics[r[i_metric]])].append(float(r[i_value]))
    units, lines = [u["id"] for u in site["units"]], site["lines"]
    metrics, sets = [m["id"] for m in site["metrics"]], [s["id"] for s in site["sets"]]
    seen = set()
    for u, l, t, m, mean, sd, n in site["rows"]:
        unit, line, metric = units[u], lines[l], metrics[m]
        rep.add("s2 values", f"{unit} {line}: test set", sets[t], "all", ok=sets[t] == "all")
        xs = per.get((run_of.get(unit), line, metric), [])
        seen.add((unit, line, metric))
        if not xs:
            rep.add("s2 values", f"{unit} {line} {metric} missing in the table", mean, None, ok=False)
            continue
        rep.add("s2 values", f"{unit} {line} {metric} mean", mean, statistics.fmean(xs))
        rep.add("s2 values", f"{unit} {line} {metric} sd", sd, statistics.stdev(xs) if len(xs) > 1 else None)
        rep.add("s2 values", f"{unit} {line} {metric} seeds", n, len(xs), ok=n == len(xs))
    for unit in units:                                 # nothing of a shown run is left out
        for line in lines:
            for metric in metrics:
                if (run_of.get(unit), line, metric) in per and (unit, line, metric) not in seen:
                    rep.add("s2 values", f"{unit} {line} {metric} is in the table but not on the site", None,
                            statistics.fmean(per[(run_of[unit], line, metric)]), ok=False)

    # ---- the cell lines and the folds ----------------------------------------------------------------
    fold_ids = {str(f["fold"]) for g in ("single", "fusion") for by in settings[g].values()
                for info in by.values() for f in info["folds"]}
    seeds = {int(f["seed"]) for g in ("single", "fusion") for by in settings[g].values()
             for info in by.values() for f in info["folds"]}
    want = {"folds": len({i.partition("-")[2] for i in fold_ids}), "seeds": len(seeds)}
    for sp in site["splits"]:
        d = dataset["lines"][sp["line"]]
        for f, v in (("n_knockdowns", d["n_knockdowns"]), ("n_cells", d["n_cells"]),
                     ("n_control_cells", d["n_control_cells"]), ("n_panel_genes", d["n_panel_genes"]),
                     ("n_eval_cells", d["evaluation"]["n_cells"])):
            rep.add("s2 splits", f"{sp['line']} {f}", sp[f], v, ok=sp[f] == v)
        for f, v in (*want.items(), ("fold_fits", want["folds"] * want["seeds"])):
            rep.add("s2 splits", f"{sp['line']} {f}", sp[f], v, ok=sp[f] == v)
        rep.add("s2 splits", f"{sp['line']} test set n", site["sets"][0]["n"][sp["line"]], d["n_knockdowns"],
                ok=site["sets"][0]["n"][sp["line"]] == d["n_knockdowns"])

    # ---- what each fold chose -------------------------------------------------------------------------
    for c in site["choices"]["folds"]:
        folds = settings[c["group"]][run_of.get(c["unit"], "")][c["line"]]["folds"]
        rep.add("s2 choices", f"{c['unit']} {c['line']} fold fits", c["n_folds"], len(folds), ok=c["n_folds"] == len(folds))
        rep.add("s2 choices", f"{c['unit']} {c['line']} heads", c["heads"],
                sorted({str(f["head"]) for f in folds if f.get("head")}),
                ok=c["heads"] == sorted({str(f["head"]) for f in folds if f.get("head")}))
        params = [f["param"] if f.get("param") is not None else f.get("head_param") for f in folds]
        params = [p for p in params if p is not None]
        for f, v in (("param_min", min(params) if params else None), ("param_max", max(params) if params else None)):
            rep.add("s2 choices", f"{c['unit']} {c['line']} {f}", c[f], v, ok=c[f] == v)

    # ---- the automatic checks and the labels ------------------------------------------------------------
    for row in site["checks"]["rows"]:
        for line in lines:
            want_n = settings["checks"][line][row["id"]]
            rep.add("s2 checks", f"{row['id']} {line}", row["by_line"][line], want_n, ok=row["by_line"][line] == want_n)
    for e in site["embeddings"]:
        rid = (f"single__{e['id']}" if e["kind"] == "single" else
               f"ctrl_concat_knn__{e['id']}" if e["kind"] == "ablation" else None)
        r = reg.get(run_of.get(rid, "")) if rid else None
        if r:
            label = (r.get("short") or r["label"])
            label = label[0].upper() + label[1:] if e["kind"] == "ablation" else label
            rep.add("s2 labels", f"embedding {e['id']}", e["label"], label, ok=e["label"] == label)


# ------------------------------------------------------------------------------------------ main


def check_s2_umap(rep: Report, lines: list[str]):
    """docs/data/s2/umap_<line>.json against docs/data/knockdowns/<line>.json.

    The maps add two coordinates per knockdown and nothing else: every knockdown, its cells, the fold that
    held it out in each split seed, every score and every fallback mark must be the value the per-knockdown
    file already carries, in the same order. A map file that drifts from it - a reordered gene list, a stale
    copy of the scores, a method pointed at the wrong run - shows up here.
    """
    for line in lines:
        path = DOCS / "data" / "s2" / f"umap_{line}.json"
        if not path.is_file():
            rep.add("s2 umap", f"{line}: docs/data/s2/umap_{line}.json missing", None, None, ok=False)
            continue
        u = load(f"s2/umap_{line}.json")
        kd = load(f"knockdowns/{line}.json")
        perts = u["perts"]
        rep.add("s2 umap: knockdowns", f"{line} genes in order", perts == kd["genes"], True,
                ok=perts == kd["genes"])
        rep.add("s2 umap: knockdowns", f"{line} cells", u["cells"] == kd["cells"], True,
                ok=u["cells"] == kd["cells"])
        for key in ("x", "y", "size"):
            rep.add("s2 umap: knockdowns", f"{line} {key} length", len(u[key]), len(perts),
                    ok=len(u[key]) == len(perts))

        # the split: fold index per seed against the fold ids of the per-knockdown file
        mine = [[] for _ in u["seeds"]]
        for g in perts:
            for si, seed in enumerate(u["seeds"]):
                fid = next(f for f in kd["folds"][g] if f.startswith(f"s{seed}-f"))
                mine[si].append(int(fid.split("-f")[1]))
        for si, seed in enumerate(u["seeds"]):
            rep.add("s2 umap: folds", f"{line} seed {seed} fold of every knockdown", u["folds"][si] == mine[si],
                    True, ok=u["folds"][si] == mine[si])
            sizes = sorted(mine[si].count(f) for f in range(u["n_folds"]))
            rep.add("s2 umap: folds", f"{line} seed {seed} folds cover every knockdown",
                    sum(sizes), len(perts), ok=sum(sizes) == len(perts))
        share = sum(u["same_fold"][0]) / (len(perts) * u["n_neighbours"])
        rep.add("s2 umap: folds", f"{line} mean same-fold share", u["summary"]["mean_same_fold_share"], share,
                digits=5)
        rep.add("s2 umap: folds", f"{line} chance same-fold share", u["summary"]["chance_same_fold_share"],
                1 / u["n_folds"], digits=5)

        # the colours: every score copied from the per-knockdown file, every fallback mark from its list
        units = {x["id"]: x for x in load("s2/scores.json")["units"]}
        for m in u["methods"]:
            unit = units.get(m["unit"])
            rep.add("s2 umap: labels", f"{line} {m['unit']} label", m["label"], unit and unit["label"],
                    ok=bool(unit) and m["label"] == unit["label"])
            vals = kd["values"].get(m["run"])
            if vals is None:
                rep.add("s2 umap: scores", f"{line} {m['run']}: not in knockdowns/{line}.json", None, None, ok=False)
                continue
            for mid, col in m["values"].items():
                same = col == vals.get(mid)
                rep.add("s2 umap: scores", f"{line} {m['run']} {mid} ({len(col)} knockdowns)", same, True, ok=same)
                seeds = next((h["seeds"] for h in m["metrics"] if h["metric"] == mid), None)
                stored = kd.get("seeds", {}).get(m["run"], {}).get(mid)
                rep.add("s2 umap: scores", f"{line} {m['run']} {mid} seeds", seeds, stored, ok=seeds == stored)
                scored = next((h["scored"] for h in m["metrics"] if h["metric"] == mid), None)
                n = sum(v is not None for v in col)
                rep.add("s2 umap: scores", f"{line} {m['run']} {mid} scored", scored, n, ok=scored == n)
            fb = sorted(perts.index(g) for g in kd.get("fallback", {}).get(m["run"], {}))
            rep.add("s2 umap: fallback", f"{line} {m['run']} ({len(fb)} knockdowns)", m["fallback"] == fb, True,
                    ok=m["fallback"] == fb)


def main() -> int:
    import yaml

    ap = argparse.ArgumentParser(description="Recompute a sample of the site's numbers from the result files.")
    ap.add_argument("--n", type=int, default=80, help="sampled scores.json rows (other checks scale with it)")
    ap.add_argument("--seed", type=int, default=0, help="random sample seed")
    ap.add_argument("--browser", nargs="?", const=sys.executable, default=None,
                    help="also compare the 4-line aggregation with window.atlas (python that has playwright)")
    ap.add_argument("--s1-only", action="store_true", help="check only the S1 tab (docs/data/s1/scores.json)")
    args = ap.parse_args()
    rng = random.Random(args.seed)
    paths = local_paths()
    have_s1 = "s1_tidy" in paths and "s1_dir" in paths and paths["s1_tidy"].is_file()
    if args.s1_only:
        if not have_s1:
            sys.exit("check_data.py: set s1_tidy and s1_dir in build/paths.local.yaml (or SITE_S1_TIDY, SITE_S1_DIR)")
        rep = Report()
        print("check_data: S1 ...", flush=True)
        check_s1(rep, paths["s1_tidy"], paths["s1_dir"])
        return rep.print()
    if "results_root" not in paths:
        sys.exit("check_data.py: set results_root in build/paths.local.yaml or SITE_RESULTS_ROOT")
    cfg = yaml.safe_load((REPO / "build" / "config.yaml").read_text(encoding="utf-8"))
    models = yaml.safe_load((DOCS / "config" / "models.yaml").read_text(encoding="utf-8"))
    folders = {l["id"]: l["folder"] for l in cfg["lines"]}
    lines = list(folders)
    raw = Raw(paths["results_root"], folders)
    rep = Report()
    print("check_data: scores ...", flush=True)
    sc = check_scores(rep, rng, raw, models, args.n)
    print("check_data: knockdowns ...", flush=True)
    check_knockdowns(rep, rng, raw, models, lines, max(12, args.n // 3))
    print("check_data: settings, attention ...", flush=True)
    check_settings(rep, rng, raw, models, lines)
    check_attention(rep, rng, raw, models, cfg)
    if "alignment_dir" in paths and (paths["alignment_dir"] / "alignment_response.csv").is_file():
        print("check_data: alignment ...", flush=True)
        check_alignment(rep, rng, paths["alignment_dir"], cfg, max(8, args.n // 5))
    else:
        print("check_data: alignment CSVs not found (alignment_dir) - skipped")
    print("check_data: dataset ...", flush=True)
    check_dataset(rep, raw, lines)
    print("check_data: aggregation ...", flush=True)
    check_aggregation(rep, sc, rng, args.browser)
    if have_s1:
        print("check_data: S1 ...", flush=True)
        check_s1(rep, paths["s1_tidy"], paths["s1_dir"])
    else:
        print("check_data: S1 table not found (s1_tidy, s1_dir) - skipped")
    print("check_data: S2 ...", flush=True)
    check_s2(rep)
    check_s2_umap(rep, lines)
    return rep.print()


if __name__ == "__main__":
    sys.exit(main())
