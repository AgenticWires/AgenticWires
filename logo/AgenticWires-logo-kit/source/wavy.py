"""Wavy-wires mark: squircle tile cut by two horizontal wavy channels (top: A, bottom: W)."""
import math, sys
import geom
from shapely.geometry import LineString, Polygon, box

H = 15  # channel width


def tile():
    segs = geom.squircle_cubics(128, 128, 120)
    pts = []
    for s in segs:
        for i in range(80):
            pts.append(geom._cub_point(s, i / 80))
    return Polygon(pts).buffer(0)


def wave(f, x0=-20, x1=276, n=600):
    return LineString([(x, f(x)) for x in (x0 + (x1 - x0) * i / n for i in range(n + 1))])


def a_wire(x):  # one smooth peak, flat tails
    t = min(max((x - 38) / 180, 0), 1)  # bump spans x 38..218
    return 118 - 62 * (1 - math.cos(2 * math.pi * t)) / 2


def w_wire(x):  # two troughs, crests at the edges and centre
    t = min(max((x - 8) / 240, 0), 1)
    return 176 + 30 * (-math.cos(4 * math.pi * t))


def path(poly):
    d = ""
    for ring in [poly.exterior, *poly.interiors]:
        c = list(ring.simplify(0.03).coords)[:-1]
        d += "M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in c) + "Z"
    return d


def make(out, h=H, square=False, rect=False):
    t = box(0, 0, 256, 256) if square else tile()
    k = 256 / 240 if square else 1  # square tile is wider: stretch the waves to match
    fx = lambda f: (lambda x: f(128 + (x - 128) / k))
    cut = lambda f: wave(fx(f), -20, 276).buffer(h / 2, cap_style=2, join_style=1)
    shape = t.difference(cut(a_wire)).difference(cut(w_wire))
    geoms = list(shape.geoms) if hasattr(shape, "geoms") else [shape]
    d = "".join(path(g) for g in geoms)
    bg = '  <rect width="256" height="256" fill="#ffffff"/>\n' if rect else ""
    open(out, "w").write(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" '
        'aria-labelledby="title">\n  <title id="title">AgenticWires mark</title>\n' + bg +
        f'  <path fill="#111111" fill-rule="evenodd" d="{d}"/>\n</svg>\n')
    print(out, len(geoms), "pieces")


if __name__ == "__main__":
    o = sys.argv[1]
    make(o + "/b-seam-symbol.svg")
    make(o + "/b-seam-symbol-small.svg", h=20)  # thicker wires for 16-32 px
    make(o + "/b-seam-symbol-white.svg", h=14)  # reversed: thinner to offset glow
    make(o + "/b-seam-symbol-square.svg", square=True, rect=True)
