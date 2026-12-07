#!/usr/bin/env python3
"""Assemble the AgenticWires delivery kit around the Seam symbol.

Reads b-seam-symbol.svg, b-seam-symbol-small.svg, b-seam-symbol-square.svg and
(optionally) b-seam-symbol-white.svg from --symbols DIR (default ../concepts,
resolved against this script's folder) and writes the kit to --out DIR
(default ../AgenticWires-logo-kit): delivery SVGs, rendered PNGs, favicon.ico,
site.webmanifest, head-snippet.html, GUIDELINES.md and README.md.
Prints one line per file written.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile

import lockup

COPPER = "#C2571B"
INK = "#111111"
WHITE = "#FFFFFF"
DARK = "#0D1117"

H_INK = (8.0, 248.0)     # tile ink edges in symbol units
H_SCALE = 0.88
H_GAP = 48.0

RENDER_PNG = "/var/home/italo/.claude/plugins/cache/logo-design-skill/logo-design/1.4.5/skills/logo-design/scripts/render_png.py"

PATH_FILL_RE = re.compile(r'(<path\b[^>]*?)fill="#[^"]*"')
TITLE_RE = re.compile(r"<title\b[^>]*>.*?</title>", re.S)

WM = lockup.load_wordmark()


# ---------------------------------------------------------------- helpers
def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def symbol_doc(text, color, bg=False):
    """Standard 256x256 symbol doc: <path> fills recoloured, own title kept out."""
    body = lockup.inner_markup(text)
    body = PATH_FILL_RE.sub(lambda m: m.group(1) + 'fill="%s"' % color, body)
    body = TITLE_RE.sub("", body)
    if bg and "<rect" not in body:
        body = '<rect width="256" height="256" fill="%s"/>\n  %s' % (WHITE, body.strip())
    return "\n".join([
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" '
        'role="img" aria-labelledby="title">',
        '  <title id="title">AgenticWires mark</title>',
        '  ' + body.strip(),
        '</svg>',
    ]) + "\n"


def write(out, rel, text):
    path = os.path.join(out, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print("wrote %s (%d bytes)" % (rel, os.path.getsize(path)))
    return path


def lockup_file(out, rel, symbol_text, fill=INK, symbol_fill=None, word_fill=None,
                layout="horizontal"):
    """Build one lockup SVG from symbol text and the shared wordmark."""
    sf = symbol_fill or fill
    markup = lockup.recolor(lockup.inner_markup(symbol_text), sf)
    doc, _info = lockup.compose(markup, WM, layout=layout, fill=fill,
                                symbol_fill=symbol_fill, word_fill=word_fill,
                                scale=H_SCALE, gap=H_GAP, ink=H_INK)
    return write(out, rel, doc + "\n")


def render_png(out, rel, src, w=None, h=None):
    path = os.path.join(out, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    cmd = ["rsvg-convert", src, "-o", path]
    if w:
        cmd += ["-w", str(w)]
    if h:
        cmd += ["-h", str(h)]
    subprocess.run(cmd, check=True)
    print("wrote %s (%d bytes)" % (rel, os.path.getsize(path)))
    return path


def social_page(std_text):
    """1280x640 DARK page with the copper/white horizontal lockup at 880 px wide."""
    markup = lockup.recolor(lockup.inner_markup(std_text), COPPER)
    doc, info = lockup.compose(markup, WM, symbol_fill=COPPER, word_fill=WHITE,
                               scale=H_SCALE, gap=H_GAP, ink=H_INK)
    disp_w = 880.0
    disp_h = disp_w * info["H"] / info["W"]
    root = re.search(r"<svg\b[^>]*>", doc).group(0)
    vb = re.search(r'viewBox="([^"]+)"', root).group(1)
    nested = ('<svg xmlns="http://www.w3.org/2000/svg" x="%s" y="%s" width="%s" height="%s" '
              'viewBox="%s" preserveAspectRatio="xMidYMid meet">'
              % (lockup.fmt((1280.0 - disp_w) / 2.0), lockup.fmt((640.0 - disp_h) / 2.0),
                 lockup.fmt(disp_w), lockup.fmt(disp_h), vb))
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="640" viewBox="0 0 1280 640">'
            '<rect width="1280" height="640" fill="%s"/>%s</svg>\n'
            % (DARK, doc.replace(root, nested, 1)))


# ---------------------------------------------------------------- static text
GUIDELINES = """# AgenticWires logo guidelines

## 1. The logo
Two wavy wires cross a tile: a single smooth peak reads as an A, the two troughs below read as a W.

Versions:
- Horizontal lockup (primary): symbol left, wordmark right.
- Stacked lockup: symbol above, wordmark below.
- Symbol alone.
- Wordmark alone.

`svg/` files are for the web and for documents. They use RGB colour. `png/` files are for places that need fixed pixels. There are no print files.

## 2. Clear space
Lockups: keep a free zone of one cap height of the wordmark on all sides. Symbol alone: keep a free zone of one eighth of the tile width on all sides. The zone scales with the logo.

## 3. Minimum size on screen
- Horizontal lockup: 120 px wide.
- Stacked lockup: 160 px wide.
- Symbol: 24 px.

Below 24 px use the `small` files. They use thicker wires.

## 4. Colour
| Name | Hex | RGB | CMYK | Pantone |
|---|---|---|---|---|
| Copper | #C2571B | 194 87 27 | 0 55 86 24 | 1595 C (approximation) |
| Ink | #111111 | 17 17 17 | 0 0 0 93 | Black 6 C (approximation) |
| White | #FFFFFF | 255 255 255 | - | - |

Approved pairs:
- Copper tile with ink wordmark on white.
- Copper tile with white wordmark on dark (#0D1117 or black).
- All white on dark.
- All ink on white.

On photos or busy backgrounds use the all-white version on a dark area.

## 5. Typography
The wordmark is Montserrat SemiBold, SIL Open Font License 1.1. It is converted to outlines. The two letters i carry round dots. Do not type the wordmark. Other text uses the system font stack.

## 6. Do not
- Do not stretch the logo.
- Do not recolour outside the palette.
- Do not rotate the logo.
- Do not add shadows or gradients.
- Do not move the parts of a lockup.
- Do not place the logo on a busy background without a dark area.

## 7. Contact
github.com/AgenticWires

Master files: `source/`.
"""

README = """# AgenticWires logo kit

Delivery kit for the AgenticWires brand mark. The mark is the Wavy Wires tile: two rounded wires cross a tile, an A on top and a W below.

## Use this file for that
| You need | Use |
|---|---|
| GitHub organization avatar | `png/avatar/agenticwires-avatar-512.png` |
| README header or social preview | `png/social/agenticwires-social-preview-1280x640.png` |
| README logo | `png/logo/agenticwires-logo-horizontal-2400.png` (white version on dark pages) |
| Website icons | `png/icons/`, `site.webmanifest`, `head-snippet.html` |
| Documents and web | `svg/` |

## Tests done
- SVG audit of the delivered files.
- Sizes 64, 32 and 16 px on light and dark.
- Mirror and rotation checks.

## Open items
- Trademark search not done.
- Pantone values are approximations.
- No print files.
"""

SNIPPET = """<link rel="icon" type="image/svg+xml" href="svg/agenticwires-symbol-small-copper.svg">
<link rel="icon" href="png/icons/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="png/icons/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="png/icons/favicon-16.png">
<link rel="apple-touch-icon" href="png/icons/apple-touch-icon-180.png">
<link rel="manifest" href="site.webmanifest">
<meta name="theme-color" content="#c2571b">
"""


def manifest():
    return json.dumps({
        "name": "AgenticWires",
        "short_name": "AgenticWires",
        "icons": [
            {"src": "png/icons/icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "png/icons/icon-512.png", "sizes": "512x512", "type": "image/png"},
            {"src": "png/icons/maskable-512.png", "sizes": "512x512", "type": "image/png",
             "purpose": "maskable"},
        ],
        "theme_color": "#c2571b",
        "background_color": "#0d1117",
        "display": "standalone",
    }, indent=2) + "\n"


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--symbols", default="../concepts",
                    help="symbol folder, resolved against this script's folder")
    ap.add_argument("--out", default="../AgenticWires-logo-kit",
                    help="kit folder, resolved against this script's folder")
    args = ap.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    base = os.path.normpath(os.path.join(here, args.symbols))
    out = os.path.normpath(os.path.join(here, args.out))

    std = read(os.path.join(base, "b-seam-symbol.svg"))
    small = read(os.path.join(base, "b-seam-symbol-small.svg"))
    square = read(os.path.join(base, "b-seam-symbol-square.svg"))
    white_path = os.path.join(base, "b-seam-symbol-white.svg")
    white = read(white_path) if os.path.isfile(white_path) else std

    # --- svg/
    sym_copper = write(out, "svg/agenticwires-symbol-copper.svg", symbol_doc(std, COPPER))
    write(out, "svg/agenticwires-symbol-black.svg", symbol_doc(std, INK))
    write(out, "svg/agenticwires-symbol-white.svg", symbol_doc(white, WHITE))
    small_copper = write(out, "svg/agenticwires-symbol-small-copper.svg", symbol_doc(small, COPPER))
    write(out, "svg/agenticwires-symbol-small-black.svg", symbol_doc(small, INK))
    write(out, "svg/agenticwires-symbol-small-white.svg", symbol_doc(small, WHITE))
    square_copper = write(out, "svg/agenticwires-symbol-square-copper.svg", symbol_doc(square, COPPER, bg=True))
    lock_copper = lockup_file(out, "svg/agenticwires-logo-horizontal-copper.svg", std,
                              symbol_fill=COPPER, word_fill=INK)
    lock_white = lockup_file(out, "svg/agenticwires-logo-horizontal-white.svg", white, fill=WHITE)
    lockup_file(out, "svg/agenticwires-logo-horizontal-black.svg", std, fill=INK)
    lockup_file(out, "svg/agenticwires-logo-horizontal-copper-mono.svg", std, fill=COPPER)
    stacked_copper = lockup_file(out, "svg/agenticwires-logo-stacked-copper.svg", std,
                                 symbol_fill=COPPER, word_fill=INK, layout="stacked")
    lockup_file(out, "svg/agenticwires-logo-stacked-white.svg", white, fill=WHITE, layout="stacked")
    lockup_file(out, "svg/agenticwires-logo-stacked-black.svg", std, fill=INK, layout="stacked")
    doc, _ = lockup.wordmark_doc(WM, INK)
    write(out, "svg/agenticwires-wordmark-black.svg", doc + "\n")
    doc, _ = lockup.wordmark_doc(WM, WHITE)
    write(out, "svg/agenticwires-wordmark-white.svg", doc + "\n")

    # --- png/avatar/
    render_png(out, "png/avatar/agenticwires-avatar-512.png", sym_copper, 512, 512)
    render_png(out, "png/avatar/agenticwires-avatar-256.png", sym_copper, 256, 256)
    render_png(out, "png/avatar/agenticwires-avatar-128.png", sym_copper, 128, 128)
    render_png(out, "png/avatar/agenticwires-avatar-square-512.png", square_copper, 512, 512)

    # --- png/logo/
    render_png(out, "png/logo/agenticwires-logo-horizontal-2400.png", lock_copper, w=2400)
    render_png(out, "png/logo/agenticwires-logo-horizontal-white-2400.png", lock_white, w=2400)
    render_png(out, "png/logo/agenticwires-logo-stacked-1200.png", stacked_copper, w=1200)

    # --- png/social/
    page = social_page(std)
    tmp = tempfile.NamedTemporaryFile(prefix="agenticwires-social_", suffix=".svg",
                                      delete=False, dir=tempfile.gettempdir())
    with tmp:
        tmp.write(page.encode("utf-8"))
    render_png(out, "png/social/agenticwires-social-preview-1280x640.png", tmp.name, 1280, 640)

    # --- png/icons/
    render_png(out, "png/icons/favicon-16.png", small_copper, 16, 16)
    render_png(out, "png/icons/favicon-32.png", small_copper, 32, 32)
    render_png(out, "png/icons/favicon-48.png", small_copper, 48, 48)
    ico_path = os.path.join(out, "png", "icons", "favicon.ico")
    subprocess.run([sys.executable, RENDER_PNG, small_copper,
                    "--ico", ico_path, "--ico-sizes", "16", "32", "48"], check=True)
    print("wrote png/icons/favicon.ico (%d bytes)" % os.path.getsize(ico_path))
    render_png(out, "png/icons/apple-touch-icon-180.png", square_copper, 180, 180)
    render_png(out, "png/icons/icon-192.png", square_copper, 192, 192)
    render_png(out, "png/icons/icon-512.png", square_copper, 512, 512)
    render_png(out, "png/icons/maskable-512.png", square_copper, 512, 512)

    # --- site + docs
    write(out, "site.webmanifest", manifest())
    write(out, "head-snippet.html", SNIPPET)
    write(out, "GUIDELINES.md", GUIDELINES)
    write(out, "README.md", README)

    # --- source/
    build_dir = here
    concepts = os.path.normpath(os.path.join(here, "..", "concepts"))
    copies = [
        (os.path.join(build_dir, "geom.py"), "source/geom.py"),
        (os.path.join(build_dir, "symbols.py"), "source/symbols.py"),
        (os.path.join(build_dir, "lockup.py"), "source/lockup.py"),
        (os.path.join(build_dir, "kit.py"), "source/kit.py"),
        (os.path.join(build_dir, "test_geom.py"), "source/test_geom.py"),
        (os.path.join(build_dir, "wordmark.json"), "source/wordmark.json"),
        (os.path.join(concepts, "a-terminals-symbol.svg"), "source/a-terminals-symbol.svg"),
        (os.path.join(concepts, "c-stack-symbol.svg"), "source/c-stack-symbol.svg"),
        (os.path.join(concepts, "b-seam-symbol.svg"), "source/concept-b-seam-symbol.svg"),
    ]
    for src, rel in copies:
        with open(src, "rb") as f:
            write(out, rel, f.read().decode("utf-8"))


if __name__ == "__main__":
    main()
