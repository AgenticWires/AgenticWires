"""Parametric marks of the AgenticWires family; run to write the final SVGs into ../concepts."""
import os

import geom

A = dict(pts=[(49.66, 68), (97.99, 194), (128, 82), (158.01, 194), (206.34, 68)], h=13, r=20)
B = dict(a=120, pts=[(8, 88), (72, 168), (128, 88), (184, 168), (248, 88)], h=14, n=5, cross=(153, 12.5))
C = dict(legs=[(56, 142), (128, 32), (200, 142)], w=[(56, 142), (90, 224), (128, 158), (166, 224), (200, 142)],
         h=10, bar_y=98, bar_h=9, r=15)

TABLE = "table"  # sentinel: symbol_b takes `cross` from the params table

SVG = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" '
       'role="img" aria-labelledby="title">\n'
       '  <title id="title">AgenticWires mark</title>\n'
       '{rect}'
       '  <path fill="#111111" fill-rule="evenodd" d="{path}"/>\n</svg>\n')
RECT = '  <rect width="256" height="256" fill="#ffffff"/>\n'


def _axis_at_y(p, q, y):
    """Point of the line from p to q at the height y."""
    t = (y - p[1]) / (q[1] - p[1])
    return (p[0] + (q[0] - p[0]) * t, y)


def _pieces_a(p):
    return geom.wire(p["pts"], p["h"]) + [geom.Disk(p["pts"][0], p["r"]), geom.Disk(p["pts"][-1], p["r"])]


def _pieces_c(p):
    bar_p = _axis_at_y(p["legs"][1], p["legs"][0], p["bar_y"])
    bar_q = _axis_at_y(p["legs"][1], p["legs"][-1], p["bar_y"])
    return (geom.wire(p["legs"], p["h"]) + geom.wire(p["w"], p["h"])
            + [geom.Capsule(bar_p, bar_q, p["bar_h"]),
               geom.Disk(p["legs"][0], p["r"]), geom.Disk(p["legs"][-1], p["r"])])


def symbol_a(p):
    """W stroke with a round terminal dot on each top end."""
    return geom.path_of(_pieces_a(p))


def symbol_b(p, cross=TABLE, shape="squircle", h=None):
    """Squircle or square tile cut by a W channel from side to side; `cross` adds the crossbar."""
    return geom.seam_tile(p["a"], p["pts"], p["h"] if h is None else h, p["n"],
                          cross=p.get("cross") if cross == TABLE else cross, shape=shape)


def symbol_c(p):
    """A standing on a W, with a crossbar and a round dot on each side."""
    return geom.path_of(_pieces_c(p))


MARKS = [("a-terminals-symbol.svg", symbol_a, A),
         ("b-seam-symbol.svg", symbol_b, B),
         ("c-stack-symbol.svg", symbol_c, C)]


def _tooth(p):
    """Y of the seam tooth tip and width of the crossbar triangle base cut off above it."""
    lower = sorted(geom.offset_miter(p["pts"], p["h"]), key=lambda e: e[0][1])[1]
    tip = lower[2]
    yc, hb = p["cross"]
    left = _axis_at_y(lower[1], tip, yc - hb)
    right = _axis_at_y(tip, lower[3], yc - hb)
    return tip[1], abs(right[0] - left[0])


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.normpath(os.path.join(here, "..", "concepts"))
    os.makedirs(out, exist_ok=True)
    square = dict(B, a=128, pts=[((x - 8) * 16 / 15, y) for x, y in B["pts"]])
    tip_y, base = _tooth(B)
    print(f"b tooth tip y={tip_y:.2f} triangle base width={base:.2f}")
    jobs = [(name, fn(params), "", params) for name, fn, params in MARKS]
    jobs += [("b-seam-symbol-small.svg", symbol_b(B, cross=None), "", B),
             ("b-seam-symbol-square.svg", symbol_b(square, shape="square"), RECT, square),
             ("b-seam-symbol-white.svg", symbol_b(B, cross=(153, 13.5), h=15), "", B)]
    for name, path, rect, params in jobs:
        with open(os.path.join(out, name), "w") as fh:
            fh.write(SVG.format(rect=rect, path=path))
        if name.startswith("b"):
            bounds = (0, 0, 256, 256) if "square" in name else (8, 8, 248, 248)
        else:
            bounds = tuple(round(v, 2) for v in geom.bounds(geom.union_outline(
                _pieces_a(params) if name.startswith("a") else _pieces_c(params))))
        print(f"{name} path={len(path)} commands={sum(path.count(c) for c in 'MLACZ')} "
              f"bounds={bounds[0]},{bounds[1]},{bounds[2]},{bounds[3]}")


if __name__ == "__main__":
    main()
