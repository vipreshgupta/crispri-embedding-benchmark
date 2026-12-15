"""Browser test of every page of the site (Playwright, headless Edge or Chromium).

Serves ``docs/`` itself (``python -m http.server`` on a free local port, stopped at the end) and, for every
page of ``docs/config/site.yaml``, in the light and the dark theme:

* no console errors and no uncaught page errors (the known Plotly WebGL readback warning is ignored);
* no error boxes (``.block-error``, error notes) and no stub placeholders (``.placeholder``);
* for every interactive block: hover its first mark -> a tooltip appears; click it -> the details drawer
  opens without an error note;
* no horizontal page overflow at a 390 px wide viewport;
* a full-page screenshot ``tests/screenshots/final_<section>-<page>_<theme>.png``.

Then the search palette (Ctrl+K) must find a gene and open it in the gene explorer.

Run:  python tests/test_site.py [--only section/page ...] [--no-shots] [--theme light|dark] [--headed]
Needs: playwright (``pip install playwright``) and Microsoft Edge or ``playwright install chromium``.
Exit code: 0 when everything passes, 1 otherwise.
"""
from __future__ import annotations

import argparse
import json
import contextlib
import socket
import subprocess
import sys
import time
from pathlib import Path

try:
    import yaml
except ImportError:  # js-yaml-like minimal fallback is not worth it: PyYAML is tiny
    sys.exit("test_site.py needs PyYAML (pip install pyyaml)")
from playwright.sync_api import Error as PwError, sync_playwright

REPO = Path(__file__).resolve().parents[1]
DOCS = REPO / "docs"
SHOTS = Path(__file__).resolve().parent / "screenshots"

#: console messages that are not failures (substring match, case-insensitive)
IGNORED_CONSOLE = (
    "readpixels",                       # Plotly WebGL: "GPU stall due to ReadPixels"
    "webgl",                            # software WebGL notices in headless browsers
)
READY = "() => window.atlas && document.querySelector('.page') && !document.querySelector('.block.is-busy')"

#: per block type: how to find its first mark. 'css' = a selector inside the block body; 'plotly' = a
#: Plotly graph inside the body (hovered at the pixel position of its first data point).
MARKS = {
    "benchmark-matrix": ("css", "td.is-interactive"),
    "heatmap": ("css", "td.is-interactive"),
    "bar-chart": ("css", ".chx-track"),
    "weights-chart": ("css", ".chx-track"),
    "distribution": ("css", ".d-box"),
    "gene-explorer": ("css", ".gx-row"),
    "compare-models": ("plotly", ".cm-scatter"),
    "scatter-explorer": ("plotly", ".sx-plot"),
    "kpis": ("css", ".is-interactive"),
    "findings": ("css", ".is-interactive"),
    "flow-diagram": ("css", ".is-interactive"),
    "model-cards": ("css", ".is-interactive"),
    "metric-cards": ("css", ".is-interactive"),
    "data-table": ("css", "tbody tr[tabindex='0'] > td:first-child"),
    # markdown has no marks of its own; its live macros / terms are tested when there are any
    "markdown": ("css-optional", ".is-interactive"),
    # S1 (seen knockdown, unseen cell line)
    "s1-heatmap": ("css", "td.is-interactive"),
    "s1-table": ("css", "td.is-interactive"),
    "s1-kpis": ("css", ".is-interactive"),
    "s1-findings": ("css-optional", ".is-interactive"),  # cards without a big number have no mark
    "s1-umap": ("plotly", ".s1u-plot"),
    "s1-markdown": ("css-optional", ".is-interactive"),
}

#: pixel position (client coordinates) of the first visible data point of a Plotly graph
PLOTLY_POINT_JS = """(gd) => {
  const fd = gd._fullData || [], fl = gd._fullLayout;
  if (!fl) return null;
  const r = gd.getBoundingClientRect();
  const axis = (kind, id) => fl[kind + 'axis' + ((id || kind).slice(1))];
  for (let t = 0; t < fd.length; t++) {
    const tr = fd[t];
    if (tr.visible !== true || tr.hoverinfo === 'skip' || !tr.x || !tr.x.length) continue;
    const xa = axis('x', tr.xaxis), ya = axis('y', tr.yaxis);
    if (!xa || !ya) continue;
    // a point near the middle of the trace: less likely to sit under a label or the edge
    const n = tr.x.length, order = [...Array(n).keys()].map((k) => (Math.floor(n / 2) + k) % n);
    for (const i of order) {
      const px = xa.l2p(tr.x[i]), py = ya.l2p(tr.y[i]);
      if (!(px >= 4 && px <= xa._length - 4 && py >= 4 && py <= ya._length - 4)) continue;
      return {x: r.left + xa._offset + px, y: r.top + ya._offset + py, trace: t, point: i};
    }
  }
  return null;
}"""


# ------------------------------------------------------------------------------------------ server

def free_port(preferred: int = 8301) -> int:
    for port in (preferred, 0):
        with contextlib.closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as s:
            try:
                s.bind(("127.0.0.1", port))
                return s.getsockname()[1]
            except OSError:
                continue
    raise RuntimeError("no free port")


@contextlib.contextmanager
def serve(port: int):
    proc = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "-d", str(DOCS)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        deadline = time.time() + 15
        while time.time() < deadline:
            with contextlib.closing(socket.socket()) as s:
                if s.connect_ex(("127.0.0.1", port)) == 0:
                    break
            time.sleep(0.2)
        else:
            raise RuntimeError("the local server did not start")
        yield f"http://127.0.0.1:{port}/"
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()


# ------------------------------------------------------------------------------------------ helpers

def pages_of(site: dict) -> list[tuple[str, str, dict]]:
    return [(sec["id"], pg["id"], pg) for sec in site.get("sections", []) for pg in sec.get("pages", [])]


class PageResult:
    def __init__(self, key: str, theme: str):
        self.key, self.theme = key, theme
        self.failures: list[str] = []
        self.checks = 0
        self.interactive = 0

    def check(self, ok: bool, what: str) -> bool:
        self.checks += 1
        if not ok:
            self.failures.append(what)
        return ok


def wait_ready(page, timeout=60000):
    page.wait_for_function(READY, timeout=timeout)


# The drawer slides in and out over a few hundred ms, which changes the width of the page column;
# charts watch that width and rebuild their marks on every frame of the slide. Element handles taken
# during it are stale a frame later, so wait for the width to stop moving before touching the page.
SETTLED = """() => new Promise((done) => {
  const el = document.querySelector('.page') || document.body;
  let w = -1, same = 0, frames = 0;
  const tick = () => {
    const now = Math.round(el.getBoundingClientRect().width);
    same = now === w ? same + 1 : 0;
    w = now;
    if (same >= 3 || ++frames > 90) return done(frames);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})"""


def wait_settled(page):
    """Wait until the page column has held the same width for three frames (at most ~1.5 s)."""
    with contextlib.suppress(PwError):
        page.evaluate(SETTLED)


def close_drawer(page):
    if page.evaluate("() => !!window.atlas?.details?.isOpen?.() || !!document.querySelector('.drawer.is-open')"):
        page.evaluate("() => window.atlas.details.close()")
        page.wait_for_timeout(150)
        wait_settled(page)
    page.evaluate("() => window.atlas?.tooltip?.hide?.()")


def tooltip_text(page) -> str | None:
    return page.evaluate("() => { const t = document.querySelector('.tooltip.is-on'); return t ? t.innerText.trim() : null; }")


def drawer_state(page) -> dict:
    return page.evaluate("""() => {
      const d = document.querySelector('.drawer');
      return {open: !!(d && d.classList.contains('is-open')),
              title: d ? (d.querySelector('.drawer-title')?.innerText || '').trim() : '',
              error: !!(d && d.querySelector('.ui-note--error, .block-error')),
              text: d ? (d.querySelector('.drawer-body')?.innerText || '').trim().slice(0, 80) : ''};
    }""")


def park_mouse(page):
    """Move the pointer to an empty corner first, so that moving onto the mark fires mouseenter."""
    vp = page.viewport_size or {"width": 1280, "height": 900}
    page.mouse.move(vp["width"] - 2, vp["height"] - 2)
    page.wait_for_timeout(50)


def test_block(page, block_el, btype: str, res: PageResult, label: str):
    how = MARKS.get(btype)
    if not how:
        return
    kind, sel = how
    body = block_el.query_selector(".block-body") or block_el
    point = None
    if kind == "plotly":
        gd = body.query_selector(f"{sel}.js-plotly-plot") or body.query_selector(f"{sel} .js-plotly-plot") or body.query_selector(sel)
        if not res.check(gd is not None, f"{label}: no Plotly graph ({sel})"):
            return
        gd.scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        point = page.evaluate(PLOTLY_POINT_JS, gd)
        if not res.check(point is not None, f"{label}: no data point found in the graph"):
            return
        park_mouse(page)
        page.mouse.move(point["x"], point["y"], steps=4)
    else:
        mark = None
        # one retry with fresh handles: a mark can be replaced between the query and the check
        for attempt in range(2 if kind != "css-optional" else 1):
            if attempt:
                page.wait_for_timeout(250)
                body = block_el.query_selector(".block-body") or block_el
            for cand in body.query_selector_all(sel):
                if cand.is_visible():
                    mark = cand
                    break
            if mark is not None:
                break
        if mark is None:
            if kind != "css-optional":
                res.check(False, f"{label}: no visible mark ({sel})")
            return
        mark.scroll_into_view_if_needed()
        page.wait_for_timeout(120)
        # the first line box of the mark (inline terms can wrap over two lines; a data-table row is
        # hovered on its first cell); at most 40 px in from the left edge
        box = mark.evaluate("e => { const r = e.getClientRects()[0] || e.getBoundingClientRect();"
                            " return r && r.width > 0 ? {x: r.left, y: r.top, width: r.width, height: r.height} : null; }")
        if not res.check(box is not None, f"{label}: mark has no box"):
            return
        point = {"x": box["x"] + min(box["width"] / 2, 40), "y": box["y"] + box["height"] / 2}
        park_mouse(page)
        page.mouse.move(point["x"], point["y"], steps=3)
    res.interactive += 1
    tip = None
    for _ in range(15):
        page.wait_for_timeout(100)
        tip = tooltip_text(page)
        if tip:
            break
    res.check(bool(tip), f"{label}: hover showed no tooltip")
    page.mouse.click(point["x"], point["y"])
    st = {"open": False}
    for _ in range(40):
        page.wait_for_timeout(100)
        st = drawer_state(page)
        if st["open"] and st["text"] and "Loading" not in st["text"][:10]:
            break
    if res.check(st["open"], f"{label}: click did not open the details drawer"):
        page.wait_for_timeout(300)
        st = drawer_state(page)
        res.check(not st["error"], f"{label}: details drawer shows an error ({st['title']})")
    close_drawer(page)


def run_page(page, base: str, sec: str, pid: str, theme: str, shots: bool, nav: int) -> PageResult:
    key = f"{sec}/{pid}"
    res = PageResult(key, theme)
    console: list[str] = []

    def on_console(msg):
        if msg.type == "error" and not any(s in msg.text.lower() for s in IGNORED_CONSOLE):
            console.append(msg.text[:300])

    def on_error(err):
        console.append(f"pageerror: {str(err)[:300]}")

    page.on("console", on_console)
    page.on("pageerror", on_error)
    try:
        page.set_viewport_size({"width": 1280, "height": 900})
        page.goto(f"{base}?n={nav}#/{sec}/{pid}", wait_until="domcontentloaded")
        try:
            wait_ready(page)
        except PwError:
            res.check(False, "page did not become ready within 60 s")
            return res
        page.wait_for_timeout(400)
        current = page.evaluate("() => window.atlas.router.current()")
        res.check(current.get("section") == sec and current.get("page") == pid, f"router shows {current} instead of {key}")
        info = page.evaluate("""() => ({
          errors: [...document.querySelectorAll('.block-error, .ui-note--error')].map(e => e.innerText.trim().slice(0, 200)),
          stubs: document.querySelectorAll('.placeholder').length,
          blocks: document.querySelectorAll('.page .block').length,
          theme: document.documentElement.getAttribute('data-theme')})""")
        res.check(info["theme"] == theme, f"theme is {info['theme']}")
        res.check(not info["errors"], f"error boxes: {info['errors']}")
        res.check(info["stubs"] == 0, f"{info['stubs']} stub placeholder(s)")
        res.check(info["blocks"] > 0, "no blocks rendered")
        # interactive blocks, in page order (types read from the DOM order = site.yaml order)
        blocks = page.query_selector_all(".page .block")
        for i, bel in enumerate(blocks):
            btype = bel.get_attribute("data-type")
            if btype:
                test_block(page, bel, btype, res, f"block {i + 1} ({btype})")
        close_drawer(page)
        page.evaluate("() => window.scrollTo(0, 0)")
        if shots:
            SHOTS.mkdir(parents=True, exist_ok=True)
            page.wait_for_timeout(200)
            page.screenshot(path=str(SHOTS / f"final_{sec}-{pid}_{theme}.png"), full_page=True)
        # mobile width: no horizontal page overflow
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(700)
        with contextlib.suppress(PwError):
            wait_ready(page, 20000)
        page.wait_for_timeout(300)
        ov = page.evaluate("""() => {
          const de = document.documentElement, vw = de.clientWidth;
          const wide = [...document.querySelectorAll('.page *')].filter(e => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.right > vw + 1 && getComputedStyle(e).position !== 'fixed';
          }).slice(0, 3).map(e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ').join('.') : ''));
          return {sw: de.scrollWidth, cw: vw, bw: document.body.scrollWidth, wide};
        }""")
        res.check(max(ov["sw"], ov["bw"]) <= ov["cw"] + 1,
                  f"horizontal overflow at 390 px: scrollWidth {max(ov['sw'], ov['bw'])} > {ov['cw']} ({ov['wide']})")
    finally:
        page.wait_for_timeout(100)
        page.remove_listener("console", on_console)
        page.remove_listener("pageerror", on_error)
        res.check(not console, f"console errors: {console[:3]}")
    return res


_SITE: dict = {}


def s1_blocks(section_id: str, page_id: str, block_type: str) -> list[dict]:
    """The blocks of one page of site.yaml with that type (the test derives its expectations from them)."""
    for s in _SITE.get("sections", []):
        if s["id"] != section_id:
            continue
        for p in s["pages"]:
            if p["id"] == page_id:
                return [b for b in p.get("blocks", []) if isinstance(b, dict) and b.get("type") == block_type]
    return []


def page_cfg_blocks(sec: str, pid: str) -> list[dict]:
    for s in _SITE.get("sections", []):
        if s["id"] == sec:
            for p in s.get("pages", []):
                if p["id"] == pid:
                    return p.get("blocks") or []
    return []


def test_search(page, base: str, gene: str) -> PageResult:
    res = PageResult("search palette", "light")
    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(f"{base}?n=search#/overview/summary", wait_until="domcontentloaded")
    wait_ready(page)
    page.keyboard.press("Control+K")
    page.wait_for_selector(".palette:not([hidden]) .palette-input", timeout=5000)
    page.fill(".palette-input", gene)
    item = None
    for _ in range(50):
        page.wait_for_timeout(100)
        item = page.evaluate("""(g) => { const it = [...document.querySelectorAll('.palette-item')]
            .find(e => (e.querySelector('.palette-item-label')?.innerText || '').trim() === g); return it ? it.id : null; }""", gene)
        if item:
            break
    if not res.check(bool(item), f"palette found no item '{gene}'"):
        return res
    page.click(f"#{item}")
    page.wait_for_timeout(300)
    wait_ready(page)
    page.wait_for_timeout(500)
    cur = page.evaluate("() => ({route: window.atlas.router.current(), params: window.atlas.router.params()})")
    route = cur["route"]
    res.check(route.get("section") == "genes" and route.get("page") == "explorer", f"palette navigated to {route}")
    res.check(cur["params"].get("gene") == gene, f"palette gene param = {cur['params'].get('gene')}")
    shown = page.evaluate("(g) => document.querySelector('.page').innerText.includes(g)", gene)
    res.check(shown, f"gene explorer does not show {gene}")
    return res


ZOOM_STATE_JS = """() => { const c = document.querySelector('.zoom-chip'), l = document.querySelector('.zoom-lens');
  return {chip: c && !c.hidden ? c.textContent : null, lens: !!(l && !l.hidden),
          zooming: !!document.querySelector('.zt.is-zooming'), row: !!document.querySelector('tr.is-zrow'),
          col: document.querySelectorAll('td.is-zcol').length}; }"""


def test_zoom(page, base: str) -> PageResult:
    """Hover zoom (core/zoom.js): enlarged heatmap cell with row/column highlight, UMAP magnifier."""
    res = PageResult("hover zoom", "light")
    page.set_viewport_size({"width": 1280, "height": 900})
    for key, sel in (("alignment/overview", "td.hm-cell:not(.is-na)"), ("single/matrix", "td.bm-v:not(.is-na)")):
        page.goto(f"{base}?n=zoom#/{key}", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_timeout(300)
        cell = page.query_selector_all(sel)[5]
        cell.scroll_into_view_if_needed()
        b = cell.bounding_box()
        park_mouse(page)
        page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, steps=3)
        page.wait_for_timeout(250)
        st = page.evaluate(ZOOM_STATE_JS)
        res.check(st["chip"] == cell.inner_text().strip(), f"{key}: enlarged cell shows {st['chip']!r}, cell has {cell.inner_text().strip()!r}")
        res.check(st["zooming"] and st["row"] and st["col"] > 1, f"{key}: row/column not highlighted ({st})")
        park_mouse(page)
        page.wait_for_timeout(200)
        st = page.evaluate(ZOOM_STATE_JS)
        res.check(st["chip"] is None and not st["zooming"], f"{key}: zoom stays after the pointer left ({st})")

    page.goto(f"{base}?n=zoom#/genes/umap", wait_until="domcontentloaded")
    wait_ready(page)
    gd = page.wait_for_selector(".sx-plot.js-plotly-plot")
    gd.scroll_into_view_if_needed()
    page.wait_for_timeout(400)
    box = gd.bounding_box()
    centre = (box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.7)
    park_mouse(page)
    page.mouse.move(*centre, steps=4)
    page.wait_for_timeout(300)
    res.check(page.evaluate(ZOOM_STATE_JS)["lens"], "UMAP: no magnifier on hover")
    park_mouse(page)
    page.wait_for_timeout(200)
    res.check(not page.evaluate(ZOOM_STATE_JS)["lens"], "UMAP: magnifier stays after the pointer left")
    off = page.query_selector(".sx-lens .ui-seg-btn")  # first button: Off
    if res.check(off is not None, "UMAP: no magnifier control"):
        off.click()
        page.mouse.move(*centre, steps=4)
        page.wait_for_timeout(300)
        res.check(not page.evaluate(ZOOM_STATE_JS)["lens"], "UMAP: magnifier shows although it is off")
        page.query_selector_all(".sx-lens .ui-seg-btn")[2].click()  # back to 3x (stored per browser)
    return res


DETAILS_STATE_JS = """(d) => ({open: d.open, h: d.getBoundingClientRect().height,
  sh: d.querySelector(':scope > summary').getBoundingClientRect().height,
  katex: d.querySelectorAll('.katex').length, terms: d.querySelectorAll('[data-ref], .term').length,
  text: (d.innerText || '').length})"""


def test_details(page, base: str) -> PageResult:
    """Exact details (<details> in the texts): closed by default, open on click, maths and terms rendered."""
    res = PageResult("exact details", "light")
    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(f"{base}?n=details#/reference/computation", wait_until="domcontentloaded")
    wait_ready(page)
    blocks = page.query_selector_all(".prose details")
    res.check(len(blocks) >= 14, f"only {len(blocks)} exact-details blocks on 'How it is computed'")
    res.check(not any(d.evaluate("(d) => d.open") for d in blocks), "an exact-details block is open by default")
    soon = page.query_selector_all(".note--soon, .ui-note--soon")
    res.check(not soon, f"{len(soon)} exact-details files are missing ('text coming soon')")
    if not blocks:
        return res
    rendered_maths = False
    for i, d in enumerate(blocks):
        summary = d.query_selector(":scope > summary")
        summary.scroll_into_view_if_needed()
        closed = d.evaluate(DETAILS_STATE_JS)
        summary.click()
        page.wait_for_timeout(60)
        st = d.evaluate(DETAILS_STATE_JS)
        res.check(st["open"] and st["h"] > closed["h"] + 40, f"block {i + 1} does not open on click ({closed} -> {st})")
        res.check(st["text"] > 300, f"block {i + 1} holds only {st['text']} characters")
        rendered_maths = rendered_maths or st["katex"] > 0
        summary.click()
        page.wait_for_timeout(30)
        res.check(not d.evaluate("(d) => d.open"), f"block {i + 1} does not close on a second click")
    res.check(rendered_maths, "no formula is rendered inside the exact details")
    raw = page.evaluate("() => [...document.querySelectorAll('.prose details')].map(d => d.innerText)"
                        ".filter(t => /\\{\\{|\\[\\[|\\$\\$/.test(t)).length")
    res.check(raw == 0, f"{raw} exact-details blocks show unrendered macros or maths")
    return res


def test_s1(page, base: str) -> PageResult:
    """The S1 tab: cell counts of both heatmaps, the test-set switch, a number against scores.json, both UMAPs
    and the gene search, and no console errors on the way."""
    res = PageResult("S1 tab", "light")
    page.set_viewport_size({"width": 1280, "height": 900})
    errors: list[str] = []

    def on_console(msg):
        if msg.type == "error" and not any(k in msg.text.lower() for k in IGNORED_CONSOLE):
            errors.append(msg.text[:200])

    page.on("console", on_console)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {str(e)[:200]}"))
    raw = json.loads((DOCS / "data" / "s1" / "scores.json").read_text(encoding="utf-8"))
    n_lines, n_metrics = len(raw["lines"]), len(raw["metrics"])
    n_overview = len(raw["overview"])  # the methods, the cross-line mean last (under the separator)
    try:
        page.goto(f"{base}?n=s1#/s1/summary", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_selector(".bm.s1")
        count = "(sel) => document.querySelectorAll(sel).length"
        li, mi = raw["lines"].index("k562"), [m["id"] for m in raw["metrics"]].index("pds_cosine")
        ui = [u["id"] for u in raw["units"]].index("copy")
        # two fixed blocks: test set "any", then "all 4"; one number of each against the data file
        n_blocks = page.evaluate(count, ".bm.s1")
        res.check(n_blocks == 2, f"at a glance: {n_blocks} heatmaps, expected 2 (any, all 4)")
        for k, set_id in enumerate(("any", "all4")):
            if k >= n_blocks:
                break
            cells = page.evaluate("([k, sel]) => document.querySelectorAll('.bm.s1')[k].querySelectorAll(sel).length", [k, "td.bm-v[data-kind='line']"])
            sums = page.evaluate("([k, sel]) => document.querySelectorAll('.bm.s1')[k].querySelectorAll(sel).length", [k, "td.bm-sum"])
            res.check(cells == n_overview * n_lines * n_metrics, f"at a glance ({set_id}): {cells} line cells, expected {n_overview * n_lines * n_metrics}")
            res.check(sums == n_overview * n_metrics, f"at a glance ({set_id}): {sums} mean bars, expected {n_overview * n_metrics}")
            si = [x["id"] for x in raw["sets"]].index(set_id)
            want = next(r[4] for r in raw["rows"] if r[0] == ui and r[1] == li and r[2] == si and r[3] == mi)
            got = page.evaluate("(k) => document.querySelectorAll('.bm.s1')[k].querySelector(\"tbody.bm-block tr[data-unit='copy'] td.bm-v[data-zc='k562']\")?.innerText.trim()", k)
            res.check(got == f"{want:.3f}", f"at a glance ({set_id}): cross-line mean K562 PDS shows {got!r}, scores.json has {want:.3f}")

        page.goto(f"{base}?n=s1#/s1/embeddings", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_selector(".bm.s1-emb")
        n_emb = len(raw["embeddings"])
        n_emb_blocks = page.evaluate(count, ".bm.s1-emb")
        res.check(n_emb_blocks == 2, f"every embedding: {n_emb_blocks} heatmaps, expected 2 (any, all 4)")
        emb_cells = page.evaluate(count, ".bm.s1-emb tr[data-emb] td.bm-v:not(.s1-mean)")
        # one column group per model of the block (site.yaml), each with the four lines
        n_models = sum(len(b.get("models", [])) for b in s1_blocks("s1", "embeddings", "s1-heatmap"))
        want_cells = n_emb * n_models * n_lines
        res.check(emb_cells == want_cells, f"every embedding: {emb_cells} line cells, expected {want_cells}")

        page.goto(f"{base}?n=s1#/s1/umap", wait_until="domcontentloaded")
        wait_ready(page)
        plots = page.query_selector_all(".s1u-plot.js-plotly-plot")
        if res.check(len(plots) == 2, f"UMAP page: {len(plots)} maps drawn, expected 2"):
            traces = [gd.evaluate("(gd) => (gd._fullData || []).filter(t => t.visible === true && t.hoverinfo !== 'skip' && (t.x || []).length).length") for gd in plots]
            res.check(traces[0] >= n_lines, f"four-line map: {traces[0]} visible traces with points")
            res.check(traces[1] >= 2, f"measured-vs-predicted map: {traces[1]} visible traces with points")
            gene = json.loads((DOCS / "data" / "s1" / "umap_lines.json").read_text(encoding="utf-8"))["genes"][0]
            box = page.query_selector_all(".s1u .ui-search-input")[0]
            box.fill(gene)
            box.press("Enter")
            page.wait_for_timeout(400)
            sel = page.evaluate("() => (document.querySelector('.s1u-selected')?.innerText || '').trim()")
            res.check(gene in sel, f"four-line map: searching {gene} does not mark it ({sel[:60]!r})")
        res.check(not errors, f"console errors on the S1 pages: {errors[:3]}")
    finally:
        page.remove_listener("console", on_console)
    return res


def test_s2(page, base: str) -> PageResult:
    """The S2 tab: cell counts of the three heatmaps, a number of each against s2/scores.json, the metric
    picker, the per-fold table, and no console errors on the way."""
    res = PageResult("S2 tab", "light")
    page.set_viewport_size({"width": 1280, "height": 900})
    errors: list[str] = []

    def on_console(msg):
        if msg.type == "error" and not any(k in msg.text.lower() for k in IGNORED_CONSOLE):
            errors.append(msg.text[:200])

    page.on("console", on_console)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {str(e)[:200]}"))
    raw = json.loads((DOCS / "data" / "s2" / "scores.json").read_text(encoding="utf-8"))
    lines, metrics = raw["lines"], [m["id"] for m in raw["metrics"]]
    units = [u["id"] for u in raw["units"]]
    count = "(sel) => document.querySelectorAll(sel).length"

    def value(unit: str, line: str, metric: str):
        return next((r[4] for r in raw["rows"] if r[0] == units.index(unit) and r[1] == lines.index(line)
                     and r[3] == metrics.index(metric)), None)

    try:
        # summary: one block per metric, the rows of `overview`
        page.goto(f"{base}?n=s2#/s2/summary", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_selector(".bm.s1")
        shown = [b for b in s1_blocks("s2", "summary", "s1-heatmap")][0]
        n_over, n_met = len(raw["overview"]), len(shown.get("metrics", metrics))
        cells = page.evaluate(count, ".bm.s1 td.bm-v[data-kind='line']")
        res.check(cells == n_over * n_met * len(lines), f"at a glance: {cells} line cells, expected {n_over * n_met * len(lines)}")
        want = value("train_mean", "k562", "pds_cosine")
        got = page.evaluate("() => document.querySelector(\"tbody.bm-block tr[data-unit='train_mean'] td.bm-v[data-zc='k562']\")?.innerText.trim()")
        res.check(got == f"{want:.3f}", f"at a glance: training average K562 PDS shows {got!r}, s2/scores.json has {want:.3f}")

        # every embedding: rows x the lines, and the metric picker swaps the numbers
        page.goto(f"{base}?n=s2#/s2/embeddings", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_selector(".bm.s1-emb")
        n_emb = len([e for e in raw["embeddings"] if e["kind"] == "single"])
        emb_cells = page.evaluate(count, ".bm.s1-emb tr[data-emb] td.bm-v:not(.s1-mean)")
        res.check(emb_cells == n_emb * len(lines), f"every embedding: {emb_cells} line cells, expected {n_emb * len(lines)}")
        cell = "() => document.querySelector(\"tr[data-emb='string_functional'] td.bm-v[data-zc='single-k562']\")?.innerText.trim()"
        before = page.evaluate(cell)
        res.check(before == f"{value('single__string_functional', 'k562', 'pds_cosine'):.3f}",
                  f"every embedding: STRING K562 PDS shows {before!r}")
        # the picker is a styled ui.select: its native <select> is covered, and its option values are
        # indexes, so choose the option by its label and let the component react to the change event
        label = next(m["label"] for m in raw["metrics"] if m["id"] == "delta_pearson")
        picked = page.evaluate("""(label) => {
          const sel = document.querySelector('.block:has(.bm.s1-emb) select.ui-select');
          const opt = [...sel.options].find((o) => o.textContent.trim().startsWith(label));
          if (!opt) return false;
          sel.selectedIndex = opt.index;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }""", label)
        res.check(picked, f"metric picker: no option labelled {label!r}")
        page.wait_for_timeout(300)
        after = page.evaluate(cell)
        want_dp = value("single__string_functional", "k562", "delta_pearson")
        res.check(after == f"{want_dp:.3f}", f"metric picker: STRING K562 Delta Pearson shows {after!r}, expected {want_dp:.3f}")

        # techniques: one column group per head, a blank cell where the run does not exist
        page.goto(f"{base}?n=s2#/s2/techniques", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_selector(".bm.s1-emb")
        heads = s1_blocks("s2", "techniques", "s1-heatmap")[0]["models"]
        n_tech = len([e for e in raw["embeddings"] if e["kind"] == "fusion"])
        fcells = page.evaluate("([sel, k]) => document.querySelectorAll(sel)[k].querySelectorAll(\"tr[data-emb] td.bm-v:not(.s1-mean)\").length", [".bm.s1-emb", 0])
        res.check(fcells == n_tech * len(heads) * len(lines),
                  f"techniques: {fcells} line cells, expected {n_tech * len(heads) * len(lines)}")
        got = page.evaluate("() => document.querySelectorAll('.bm.s1-emb')[0].querySelector(\"tr[data-emb='attention'] td.bm-v[data-zc='fusion_knn-k562']\")?.innerText.trim()")
        res.check(got == f"{value('fusion_knn__attention', 'k562', 'pds_cosine'):.3f}",
                  f"techniques: attention · kNN K562 PDS shows {got!r}")

        # UMAPs: every knockdown of the line is on the map; the method and metric pickers split the points
        # into scored / not covered by the embedding / not scored, and the fold map into the three folds
        page.goto(f"{base}?n=s2#/s2/umap", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_selector(".s1u-plot")
        page.wait_for_timeout(600)
        umap = json.loads((DOCS / "data" / "s2" / "umap_k562.json").read_text(encoding="utf-8"))
        points = """(id) => {
          const p = document.getElementById(id).querySelector('.s1u-plot');
          return (p.data || []).filter((t) => t.type === 'scattergl').map((t) => (t.x || []).length);
        }"""
        got = page.evaluate(points, "s2-umap-scored")
        res.check(sum(got) == len(umap["perts"]),
                  f"S2 UMAP: {sum(got)} points on the scored map, expected {len(umap['perts'])}")
        # STRING does not cover every gene, and the DE metric is not scored for every knockdown
        picked = page.evaluate("""([block, labels]) => {
          const sels = [...document.getElementById(block).querySelectorAll('select.ui-select')];
          return sels.length === labels.length && labels.every((label, i) => {
            const opt = [...sels[i].options].find((o) => o.textContent.trim().startsWith(label));
            if (!opt) return false;
            sels[i].selectedIndex = opt.index;
            sels[i].dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          });
        }""", ["s2-umap-scored", ["STRING", "DE overlap"]])
        res.check(picked, "S2 UMAP: no STRING / DE overlap option on the scored map")
        page.wait_for_timeout(400)
        m = next(x for x in umap["methods"] if x["run"] == "string_functional")
        vals = m["values"]["de_wilcoxon_overlap"]
        fb = set(m["fallback"])
        want = [n for n in (len([i for i, v in enumerate(vals) if v is not None and i not in fb]),
                            len([i for i, v in enumerate(vals) if v is not None and i in fb]),
                            len([i for i, v in enumerate(vals) if v is None])) if n]  # empty groups: no trace
        res.check(page.evaluate(points, "s2-umap-scored") == want,
                  f"S2 UMAP: STRING / DE overlap splits {page.evaluate(points, 's2-umap-scored')}, expected {want}")
        folds = umap["folds"][0]
        want_folds = [folds.count(f) for f in range(umap["n_folds"])]
        res.check(page.evaluate(points, "s2-umap-folds") == want_folds,
                  f"S2 UMAP: fold map has {page.evaluate(points, 's2-umap-folds')} points per fold, expected {want_folds}")

        # settings: one row per method with a choice, one column per line
        page.goto(f"{base}?n=s2#/s2/choices", wait_until="domcontentloaded")
        wait_ready(page)
        page.wait_for_selector(".s1t")
        rows = page.evaluate("() => document.querySelectorAll('.s1t')[0].querySelectorAll('tbody tr').length")
        want_rows = len({c["unit"] for c in raw["choices"]["folds"]
                         if any(c["unit"].startswith(m) for m in ("single__", "fusion_"))})
        res.check(rows == want_rows, f"what every fold chose: {rows} rows, expected {want_rows}")
        res.check(not errors, f"console errors on the S2 pages: {errors[:3]}")
    finally:
        page.remove_listener("console", on_console)
    return res


# ------------------------------------------------------------------------------------------ main

def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--only", nargs="*", help="section/page keys (or section ids) to test")
    ap.add_argument("--no-shots", action="store_true", help="do not save screenshots")
    ap.add_argument("--theme", choices=["light", "dark"], help="one theme only")
    ap.add_argument("--headed", action="store_true")
    ap.add_argument("--gene", default="MED14", help="gene searched in the palette test")
    args = ap.parse_args()

    _SITE.update(yaml.safe_load((DOCS / "config" / "site.yaml").read_text(encoding="utf-8")))
    pages = pages_of(_SITE)
    if args.only:
        pages = [p for p in pages if f"{p[0]}/{p[1]}" in args.only or p[0] in args.only]
        if not pages:
            print("no page matches --only", args.only)
            return 1
    themes = [args.theme] if args.theme else ["light", "dark"]
    results: list[PageResult] = []
    port = free_port()
    with serve(port) as base, sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="msedge", headless=not args.headed, args=["--no-proxy-server"])
        except PwError:
            browser = p.chromium.launch(headless=not args.headed, args=["--no-proxy-server"])
        external: set[str] = set()
        nav = 0
        try:
            for theme in themes:
                context = browser.new_context(viewport={"width": 1280, "height": 900}, color_scheme=theme)
                context.add_init_script(f"try {{ localStorage.setItem('atlas:theme', JSON.stringify('{theme}')); }} catch (e) {{}}")

                # the test is hermetic: web fonts are answered locally with an empty stylesheet
                def route(r, _req=None, external=external):
                    url = r.request.url
                    if url.startswith(base):
                        return r.continue_()
                    external.add(url.split("?")[0][:80])
                    ctype = "text/css" if "css" in url else "application/octet-stream"
                    return r.fulfill(status=200, body="", content_type=ctype)

                context.route("**/*", route)
                page = context.new_page()
                page.set_default_timeout(15000)
                for sec, pid, _ in pages:
                    nav += 1
                    t0 = time.time()
                    try:
                        r = run_page(page, base, sec, pid, theme, not args.no_shots, nav)
                    except Exception as exc:  # one broken page must not stop the run
                        r = PageResult(f"{sec}/{pid}", theme)
                        r.check(False, f"test crashed: {type(exc).__name__}: {str(exc)[:200]}")
                        with contextlib.suppress(Exception):
                            page.close()
                        page = context.new_page()
                    r.seconds = time.time() - t0
                    results.append(r)
                    status = "ok  " if not r.failures else "FAIL"
                    print(f"  {status} {theme:5s} {r.key:28s} {r.interactive:2d} marks {r.seconds:5.1f}s"
                          + ("" if not r.failures else "  <- " + r.failures[0][:150]), flush=True)
                if theme == themes[0] and not args.only:
                    try:
                        sr = test_search(page, base, args.gene)
                    except Exception as exc:
                        sr = PageResult("search palette", theme)
                        sr.check(False, f"search test crashed: {exc}")
                    sr.seconds = 0
                    results.append(sr)
                    print(f"  {'ok  ' if not sr.failures else 'FAIL'} search palette finds {args.gene}"
                          + ("" if not sr.failures else "  <- " + "; ".join(sr.failures)), flush=True)
                    try:
                        zr = test_zoom(page, base)
                    except Exception as exc:
                        zr = PageResult("hover zoom", theme)
                        zr.check(False, f"zoom test crashed: {type(exc).__name__}: {str(exc)[:200]}")
                    zr.seconds = 0
                    results.append(zr)
                    print(f"  {'ok  ' if not zr.failures else 'FAIL'} hover zoom (heatmap, matrix, UMAP magnifier)"
                          + ("" if not zr.failures else "  <- " + "; ".join(zr.failures)), flush=True)
                    try:
                        dr = test_details(page, base)
                    except Exception as exc:
                        dr = PageResult("exact details", theme)
                        dr.check(False, f"details test crashed: {type(exc).__name__}: {str(exc)[:200]}")
                    dr.seconds = 0
                    results.append(dr)
                    print(f"  {'ok  ' if not dr.failures else 'FAIL'} exact details (closed by default, open on click)"
                          + ("" if not dr.failures else "  <- " + "; ".join(dr.failures[:3])), flush=True)
                if theme == themes[0] and (not args.only or any(o == "s1" or o.startswith("s1/") for o in args.only)):
                    try:
                        s1r = test_s1(page, base)
                    except Exception as exc:
                        s1r = PageResult("S1 tab", theme)
                        s1r.check(False, f"S1 test crashed: {type(exc).__name__}: {str(exc)[:200]}")
                    s1r.seconds = 0
                    results.append(s1r)
                    print(f"  {'ok  ' if not s1r.failures else 'FAIL'} S1 tab (cell counts, test-set switch, UMAPs, gene search)"
                          + ("" if not s1r.failures else "  <- " + "; ".join(s1r.failures[:3])), flush=True)
                if theme == themes[0] and (not args.only or any(o == "s2" or o.startswith("s2/") for o in args.only)):
                    try:
                        s2r = test_s2(page, base)
                    except Exception as exc:
                        s2r = PageResult("S2 tab", theme)
                        s2r.check(False, f"S2 test crashed: {type(exc).__name__}: {str(exc)[:200]}")
                    s2r.seconds = 0
                    results.append(s2r)
                    print(f"  {'ok  ' if not s2r.failures else 'FAIL'} S2 tab (cell counts, metric picker, fusion heads, fold table)"
                          + ("" if not s2r.failures else "  <- " + "; ".join(s2r.failures[:3])), flush=True)
                context.close()
        finally:
            browser.close()

    # summary
    print("\nSummary")
    print(f"{'page':30s} {'theme':6s} {'checks':>6s} {'marks':>5s} {'result':6s}")
    print("-" * 60)
    for r in results:
        print(f"{r.key:30s} {r.theme:6s} {r.checks:6d} {r.interactive:5d} {'PASS' if not r.failures else 'FAIL'}")
    failed = [r for r in results if r.failures]
    print("-" * 60)
    print(f"{len(results) - len(failed)} of {len(results)} passed"
          + (f"; external requests stubbed: {sorted(external)}" if external else ""))
    for r in failed:
        print(f"\nFAIL {r.key} ({r.theme}):")
        for f in r.failures:
            print("   -", f)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
