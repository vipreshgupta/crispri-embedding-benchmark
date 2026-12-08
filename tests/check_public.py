"""Scan every file that would be published for private information.

Files scanned: everything git would track (``git ls-files --cached --others --exclude-standard``, so the
``.gitignore``'d local paths file, build cache and test screenshots are left out); without git, a walk
of the repository that skips the same paths. Findings:

* absolute local paths (``C:\\...``, ``C:/...``, ``/c/Users``, ``/Users/``, ``/home/``);
* names of the person running the scan: taken at run time from the OS user, the home folder and
  ``git config user.name`` / ``user.email`` (none are written in this file), plus ``--names`` and the
  ``SITE_PRIVATE_NAMES`` environment variable (comma separated). Citation names are always allowed;
* e-mail addresses (inside vendored libraries under ``docs/assets/vendor`` they are reported as
  warnings - licence headers - not failures);
* tokens and keys (GitHub, AWS, Slack, OpenAI-style, Google API keys, private-key blocks, and
  ``key/secret/token/password = "<long literal>"`` assignments outside vendored code);
* internal host and institute names (the list is stored hex-encoded below, so that this public file
  does not itself contain them; add more with ``SITE_PRIVATE_HOSTS``, comma separated);
* files larger than 20 MB.

The public repository URL in ``docs/config/site.yaml`` (``repo:``) and its GitHub Pages address are
allowed to contain the owner name. This file itself is only checked for size (it holds the patterns).
Binary files are scanned as bytes for paths, names, e-mails and hosts (image metadata can leak them).

Run: python tests/check_public.py [--names NAME ...] [--verbose]
Exit code 0 when nothing is found (warnings allowed), 1 otherwise.
"""
from __future__ import annotations

import argparse
import fnmatch
import os
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
MAX_BYTES = 20 * 1024 * 1024
VENDOR = "docs/assets/vendor/"
#: fallback when git is not available: the .gitignore'd paths
IGNORED = ["build/paths.local.yaml", "build/cache/*", "tests/screenshots/*", "tests/report/*", "*__pycache__*",
           "*.pyc", ".git/*", "*.DS_Store", "*Thumbs.db"]
#: names in citations / methods that must never be flagged
CITATION_NAMES = {"replogle", "nadig", "cole", "spearman", "brown", "benjamini", "hochberg", "wilcoxon",
                  "pearson", "ilse"}
TEXT_EXT = {".py", ".js", ".mjs", ".css", ".html", ".md", ".yaml", ".yml", ".json", ".txt", ".svg", ".csv",
            ".toml", ".cfg", ".ini", ".gitignore", ".nojekyll", ""}

PATH_RE = re.compile(r"(?<![A-Za-z0-9])[A-Za-z]:[\\/]{1,2}(?:Users|users|Documents|home|Program|Windows|[A-Za-z0-9_.-]+[\\/])"
                     r"|/c/Users\b|(?<![A-Za-z0-9_.])/Users/[A-Za-z]|(?<![A-Za-z0-9_.])/home/[A-Za-z]")
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
#: internal host / institute names, hex-encoded (see the module docstring)
_HOSTS_HEX = ["687063", "736369646f6d", "68656c6d686f6c747a", "686d6775"]
_HOSTS = [bytes.fromhex(h).decode() for h in _HOSTS_HEX] + [
    h.strip() for h in os.environ.get("SITE_PRIVATE_HOSTS", "").split(",") if h.strip()]
HOST_RE = re.compile(r"(?i)(?<![a-z0-9])(?:" + "|".join(map(re.escape, _HOSTS)) + r")(?![a-z])")
SELF = Path(__file__).resolve().relative_to(REPO).as_posix() if Path(__file__).resolve().is_relative_to(REPO) else ""
TOKEN_RES = [
    ("GitHub token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})")),
    ("AWS key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Slack token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("API key (sk-)", re.compile(r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("private key", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY")),
]
ASSIGN_RE = re.compile(r"(?i)\b(?:api[_-]?key|secret|token|passw(?:or)?d|auth)\w*\s*[:=]\s*['\"]([A-Za-z0-9_\-./+=]{16,})['\"]")


def tracked_files() -> list[str]:
    try:
        out = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=REPO,
                             capture_output=True, check=True)
        files = [f for f in out.stdout.decode("utf-8").split("\0") if f]
        if files:
            return sorted(files)
    except (OSError, subprocess.CalledProcessError):
        pass
    files = []
    for root, dirs, names in os.walk(REPO):
        dirs[:] = [d for d in dirs if d not in (".git", "__pycache__")]
        for n in names:
            rel = Path(root, n).relative_to(REPO).as_posix()
            if not any(fnmatch.fnmatch(rel, pat) for pat in IGNORED):
                files.append(rel)
    return sorted(files)


def _git(*args) -> str:
    try:
        return subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True).stdout.strip()
    except OSError:
        return ""


def private_names(extra: list[str]) -> list[str]:
    """Names of the person running the scan (never stored in the repository)."""
    raw = [os.environ.get("USERNAME", ""), os.environ.get("USER", ""), Path.home().name,
           _git("config", "user.name"), _git("config", "user.email").split("@")[0], *extra,
           *os.environ.get("SITE_PRIVATE_NAMES", "").split(",")]
    names = set()
    for r in raw:
        r = r.strip()
        if not r:
            continue
        names.add(r)
        # "First Last", "first.last", "FirstLast", "firstlast2006"
        for part in re.split(r"[\s._\-]+|(?<=[a-z])(?=[A-Z])|\d+", r):
            if len(part) >= 4:
                names.add(part)
    names = {n.lower() for n in names if len(n) >= 4}
    return sorted(n for n in names if n not in CITATION_NAMES and n not in {"user", "admin", "runner", "root"})


def allowed_line(rel: str, line: str, repo_url: str | None) -> str:
    """Remove allowed fragments (the public repository URL and its GitHub Pages address) before matching."""
    if repo_url:
        line = line.replace(repo_url, "")
        m = re.match(r"https?://github\.com/([^/]+)/([^/\s]+)", repo_url)
        if m:
            pages = f"{m.group(1)}.github.io/{m.group(2)}"
            line = re.sub(re.escape(pages), "", line, flags=re.I)
    return line


def scan(files: list[str], names: list[str], verbose: bool):
    findings, warnings = [], []
    repo_url = None
    site = REPO / "docs" / "config" / "site.yaml"
    if site.is_file():
        m = re.search(r"(?m)^repo:\s*(\S+)", site.read_text(encoding="utf-8"))
        repo_url = m.group(1) if m else None
    name_re = re.compile(r"(?i)(?<![a-z])(" + "|".join(map(re.escape, names)) + r")(?![a-z])") if names else None
    for rel in files:
        path = REPO / rel
        if not path.is_file():
            continue
        size = path.stat().st_size
        if size > MAX_BYTES:
            findings.append((rel, 0, "file larger than 20 MB", f"{size / 1e6:.1f} MB"))
        if rel == SELF:
            continue
        vendor = rel.startswith(VENDOR)
        data = path.read_bytes()
        is_text = path.suffix.lower() in TEXT_EXT or path.name in (".gitignore", ".nojekyll")
        text = data.decode("utf-8", errors="replace") if is_text else data.decode("latin-1")
        for lineno, line in enumerate(text.splitlines() if is_text else [text], 1):
            where = lineno if is_text else 0
            clean = allowed_line(rel, line, repo_url)
            for m in PATH_RE.finditer(clean):
                ctx = clean[max(0, m.start() - 20): m.end() + 30]
                # vendored minified code contains regexes / examples such as "C:\\" in path handling
                (warnings if vendor else findings).append((rel, where, "absolute path", ctx.strip()[:90]))
            for m in EMAIL_RE.finditer(clean):
                if vendor:
                    warnings.append((rel, where, "e-mail (vendored licence/header)", m.group(0)))
                else:
                    findings.append((rel, where, "e-mail address", m.group(0)))
            for m in HOST_RE.finditer(clean):
                ctx = clean[max(0, m.start() - 25): m.end() + 25]
                (warnings if vendor else findings).append((rel, where, "internal host name", ctx.strip()[:90]))
            if name_re:
                for m in name_re.finditer(clean):
                    ctx = clean[max(0, m.start() - 25): m.end() + 25]
                    findings.append((rel, where, "personal name", ctx.strip()[:90]))
            if is_text:
                for label, rx in TOKEN_RES:
                    for m in rx.finditer(clean):
                        findings.append((rel, where, label, m.group(0)[:12] + "…"))
                if not vendor:
                    for m in ASSIGN_RE.finditer(clean):
                        findings.append((rel, where, "secret-like assignment", m.group(0)[:40] + "…"))
        if verbose:
            print(f"  scanned {rel} ({size} bytes)")
    return findings, warnings, repo_url


def main() -> int:
    ap = argparse.ArgumentParser(description="Scan the publishable files for private information.")
    ap.add_argument("--names", nargs="*", default=[], help="extra private names to look for")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()
    files = tracked_files()
    names = private_names(args.names)
    findings, warnings, repo_url = scan(files, names, args.verbose)
    print(f"check_public: {len(files)} files scanned, {len(names)} private name(s) looked for "
          f"(from the OS user, home folder and git config), repository URL allowed: {repo_url or '-'}")
    big = sorted(((REPO / f).stat().st_size, f) for f in files if (REPO / f).is_file())[-3:]
    print("  largest files: " + ", ".join(f"{f} {s / 1e6:.1f} MB" for s, f in reversed(big)))
    print(f"\n{'category':34s} {'findings':>8s} {'warnings':>8s}")
    print("-" * 52)
    cats = sorted({c for _, _, c, _ in findings + warnings})
    for c in cats:
        print(f"{c:34s} {sum(x[2] == c for x in findings):8d} {sum(x[2] == c for x in warnings):8d}")
    print("-" * 52)
    print(f"{'total':34s} {len(findings):8d} {len(warnings):8d}")
    if warnings:
        print("\nWarnings (vendored third-party code, allowed):")
        seen = set()
        for rel, ln, cat, ctx in warnings:
            if (rel, cat, ctx) in seen:
                continue
            seen.add((rel, cat, ctx))
            print(f"  {rel}:{ln}  {cat}: {ctx}")
    if findings:
        print("\nFindings:")
        for rel, ln, cat, ctx in findings:
            print(f"  {rel}:{ln}  {cat}: {ctx}")
        return 1
    print("\nNo findings.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
