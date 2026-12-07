#!/usr/bin/env python3
"""Join a symbol SVG and the outlined wordmark into horizontal or stacked lockups.

Reads wordmark.json (next to this script). Two layouts:

horizontal: one line. Output canvas is 256 high; the wordmark baseline sits at
  y = 192, cap height is scaled to 128. Margins are measured from the symbol's
  ink, not its 256 box: --ink X0,X1 gives the left and right ink edges in
  symbol units, so
    left margin  m  = 8 + X0 * scale
    wordmark start sx = 8 + X1 * scale + gap
    width        W  = ceil(sx + wordmark_width * k + m)

stacked: symbol above, wordmark below, both centred on the vertical axis.
  Cap height 96 (k = 96 / cap_height). Side margins 40, so
    width W = ceil(wordmark_width * k + 80).
  The tile ink is 300 wide (scale s = 300 / (X1 - X0), the tile ink is square)
  and its top sits at y = 40. Gap 64 between tile bottom and cap top; the
  baseline is that top + 96. Height
    H = ceil(baseline - (lowest glyph box y) * k + 40).

The symbol takes --symbol-fill; the wordmark and the i dots take --word-fill.
Both default to --fill.
"""

import argparse
import json
import math
import os
import re

FONT_KEY = "Montserrat-SemiBold.otf"
FILL_RE = re.compile(r'fill="#[^"]*"')


def fmt(v):
    out = ("%.2f" % float(v)).rstrip("0").rstrip(".")
    return "0" if out in ("", "-") else out


def recolor(markup, color):
    return FILL_RE.sub(lambda m: 'fill="%s"' % color, markup)


def inner_markup(svg_text):
    m = re.search(r"<svg\b[^>]*>(.*)</svg>", svg_text, re.S)
    if not m:
        raise ValueError("symbol file has no <svg> body")
    return m.group(1)


def contour_points(contour):
    return [(seg[i], seg[i + 1]) for seg in contour for i in range(1, len(seg) - 1, 2)]


def mean_y(contour):
    pts = contour_points(contour)
    return sum(y for _x, y in pts) / len(pts)


def load_wordmark():
    here = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(here, "wordmark.json"), encoding="utf-8") as f:
        return json.load(f)[FONT_KEY]


def glyph_markup(wm, k, sx, baseline, fill):
    """Path data and i-dot circles of the wordmark; fill colours the ink and the dots."""
    circles = []
    radii = []
    d_parts = []
    pen = 0.0
    for g in wm["glyphs"]:
        x_off, y_off = g["x_offset"], g["y_offset"]

        def X(px):
            return round(sx + (pen + x_off + px) * k, 2)

        def Y(py):
            return round(baseline - (y_off + py) * k, 2)

        contours = list(g["contours"])
        if g["char"] == "i" and len(contours) >= 2:
            # the dot is the contour with the higher mean y; replace it
            dot = max(contours, key=mean_y)
            contours.remove(dot)
            pts = contour_points(dot)
            xs = [x for x, _y in pts]
            ys = [y for _x, y in pts]
            r = round(0.56 * (max(xs) - min(xs)) * k, 2)
            radii.append(fmt(r))
            cx = (min(xs) + max(xs)) / 2.0
            cy = (min(ys) + max(ys)) / 2.0
            circles.append('<circle cx="%s" cy="%s" r="%s"/>'
                           % (fmt(X(cx)), fmt(Y(cy)), fmt(r)))
        for c in contours:
            parts = ["M %s %s" % (fmt(X(c[0][1])), fmt(Y(c[0][2])))]
            for seg in c[1:]:
                coords = []
                for i in range(1, len(seg), 2):
                    coords += [fmt(X(seg[i])), fmt(Y(seg[i + 1]))]
                parts.append("%s %s" % (seg[0], " ".join(coords)))
            parts.append("Z")
            d_parts.append(" ".join(parts))
        pen += g["advance"]
    return d_parts, circles, radii


def compose(markup, wm, layout="horizontal", fill="#111111", symbol_fill=None,
            word_fill=None, scale=1.0, gap=44.0, ink=(0.0, 256.0)):
    """Return the full lockup SVG document as a string.

    `markup` is the inner markup of a symbol file, already recoloured to the
    symbol fill. Returns (doc, info) with info = {"W", "H", "sx", "r"}.
    """
    sf = symbol_fill or fill
    wf = word_fill or fill
    cap = wm["cap_height"]
    x0, x1 = ink

    if layout == "horizontal":
        k = 128.0 / cap
        s = scale
        tx = 8.0
        ty = 128.0 - 128.0 * s
        margin = 8.0 + x0 * s
        sx = 8.0 + x1 * s + gap
        baseline = 192.0
        W = math.ceil(sx + wm["width"] * k + margin)
        H = 256
    elif layout == "stacked":
        k = 96.0 / cap
        s = 300.0 / (x1 - x0)          # tile ink 300 wide; the tile ink is square
        W = math.ceil(wm["width"] * k + 80.0)
        tx = W / 2.0 - s * (x0 + x1) / 2.0
        ty = 40.0 - s * x0             # ink top at y = 40
        baseline = 40.0 + s * (x1 - x0) + 64.0 + 96.0
        sx = 40.0
        ymin = min(g["bbox"][1] for g in wm["glyphs"])
        H = math.ceil(baseline - ymin * k + 40.0)
    else:
        raise ValueError("layout wants 'horizontal' or 'stacked'")

    d_parts, circles, radii = glyph_markup(wm, k, sx, baseline, wf)
    doc = "\n".join([
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" '
        'height="%d" role="img" aria-labelledby="title">' % (W, H, W, H),
        '  <title id="title">AgenticWires logo</title>',
        '  <g id="symbol" transform="translate(%s %s) scale(%s)">%s</g>'
        % (fmt(tx), fmt(ty), fmt(s), markup),
        '  <g id="terminals" fill="%s">%s</g>' % (wf, "".join(circles)),
        '  <path id="wordmark" fill="%s" d="%s"/>' % (wf, " ".join(d_parts)),
        '</svg>',
    ])
    return doc, {"W": W, "H": H, "sx": sx, "r": radii}


def wordmark_doc(wm, fill="#111111"):
    """Standalone wordmark: cap height 128, margins 40, 40 below the descenders."""
    k = 128.0 / wm["cap_height"]
    W = math.ceil(wm["width"] * k + 80.0)
    sx = 40.0
    baseline = 40.0 + 128.0
    ymin = min(g["bbox"][1] for g in wm["glyphs"])
    H = math.ceil(baseline - ymin * k + 40.0)
    d_parts, _circles, _radii = glyph_markup(wm, k, sx, baseline, fill)
    doc = "\n".join([
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" '
        'height="%d" role="img" aria-labelledby="title">' % (W, H, W, H),
        '  <title id="title">AgenticWires logo</title>',
        '  <path id="wordmark" fill="%s" d="%s"/>' % (fill, " ".join(d_parts)),
        '</svg>',
    ])
    return doc, {"W": W, "H": H}


def build(symbol_path, out_path, fill="#111111", symbol_fill=None, word_fill=None,
          gap=44.0, scale=1.0, ink=(0.0, 256.0), layout="horizontal"):
    """Write the lockup SVG; return {"W", "H", "sx", "r"}."""
    with open(symbol_path, encoding="utf-8") as f:
        sf = symbol_fill or fill
        markup = recolor(inner_markup(f.read()), sf)
    doc, info = compose(markup, load_wordmark(), layout=layout, fill=fill,
                        symbol_fill=symbol_fill, word_fill=word_fill,
                        gap=gap, scale=scale, ink=ink)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(doc + "\n")
    return info


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--symbol", required=True, help="path of the symbol SVG")
    ap.add_argument("--out", required=True, help="path of the output SVG")
    ap.add_argument("--fill", default="#111111", help="colour of symbol and wordmark")
    ap.add_argument("--symbol-fill", default=None, help="colour of the symbol (default: --fill)")
    ap.add_argument("--word-fill", default=None, help="colour of wordmark and i dots (default: --fill)")
    ap.add_argument("--gap", type=float, default=44, help="space between symbol ink and wordmark")
    ap.add_argument("--scale", type=float, default=1, help="scale of the symbol")
    ap.add_argument("--ink", default="0,256",
                    help="left,right edges of the symbol ink, in symbol units")
    ap.add_argument("--stacked", action="store_true", help="stack the wordmark under the symbol")
    args = ap.parse_args()
    ink = [float(v) for v in args.ink.split(",")]
    if len(ink) != 2:
        ap.error("--ink wants X0,X1")
    res = build(args.symbol, args.out, fill=args.fill, symbol_fill=args.symbol_fill,
                word_fill=args.word_fill, gap=args.gap, scale=args.scale,
                ink=tuple(ink), layout="stacked" if args.stacked else "horizontal")
    print("W=%d H=%d sx=%s r=%s" % (res["W"], res["H"], fmt(res["sx"]), ",".join(res["r"]) or "n/a"))


if __name__ == "__main__":
    main()
