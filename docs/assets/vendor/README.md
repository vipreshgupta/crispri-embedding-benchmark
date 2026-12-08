# Vendored libraries

Pinned copies, so the site needs no CDN at run time. All were downloaded from cdn.jsdelivr.net
(npm packages) and are loaded by `docs/index.html` as classic scripts that set globals.

| File | Package and version | Global | Licence |
|---|---|---|---|
| `plotly-2.35.2.min.js` | plotly.js-dist-min 2.35.2 (`plotly.min.js`) | `Plotly` | MIT |
| `js-yaml-4.1.0.min.js` | js-yaml 4.1.0 (`dist/js-yaml.min.js`) | `jsyaml` | MIT |
| `marked-12.0.2.min.js` | marked 12.0.2 (`marked.min.js`) | `marked` | MIT |
| `purify-3.1.6.min.js` | dompurify 3.1.6 (`dist/purify.min.js`) | `DOMPurify` | Apache-2.0 or MPL-2.0 |
| `katex-0.16.11/katex.min.js`, `katex.min.css`, `auto-render.min.js`, `fonts/*.woff2` | katex 0.16.11 (`dist/`) | `katex`, `renderMathInElement` | MIT |

Only KaTeX's woff2 fonts are included; the woff/ttf fallbacks were removed from the `@font-face` rules
in `katex.min.css` (noted at the top of that file).

To update a library: download the new version next to the old one, change the file name in
`docs/index.html`, check every page (`python tests/test_site.py`), then delete the old file.
