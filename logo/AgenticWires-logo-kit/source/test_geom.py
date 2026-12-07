"""Checks for geom.py: expected loop counts, stitched loops and Monte Carlo areas."""
import math
import random
import sys

import geom

N_MC = 3000000
W = [(48, 68), (96, 194), (128, 86), (160, 194), (208, 68)]

SHAPES = [
    ("a", geom.wire(W, 13) + [geom.Disk(W[0], 20), geom.Disk(W[-1], 20)], 1),
    ("b", geom.wire(W, 13, sharp_inner=False) + [geom.Disk(W[0], 20), geom.Disk(W[-1], 20)], 1),
    ("c", geom.wire([(56, 150), (128, 40), (200, 150)], 11)
     + geom.wire([(56, 150), (90, 232), (128, 166), (166, 232), (200, 150)], 11)
     + [geom.Capsule((70, 112), (186, 112), 9), geom.Disk((56, 150), 17), geom.Disk((200, 150), 17)], 3),
    ("d", [geom.Disk((128, 128), 50)], 1),
    ("e", [geom.Disk((100, 128), 50), geom.Disk((156, 128), 50)], 1),
    ("f", [geom.Capsule((60, 60), (196, 60), 16), geom.Capsule((128, 60), (128, 196), 16)], 1),
]


def piece_bounds(pc):
    """Axis aligned bounding box of one piece."""
    if isinstance(pc, geom.Disk):
        return (pc.c[0] - pc.r, pc.c[1] - pc.r, pc.c[0] + pc.r, pc.c[1] + pc.r)
    if isinstance(pc, geom.Capsule):
        xs, ys = sorted((pc.p[0], pc.q[0])), sorted((pc.p[1], pc.q[1]))
        return (xs[0] - pc.h, ys[0] - pc.h, xs[1] + pc.h, ys[1] + pc.h)
    return (min(p[0] for p in pc.pts), min(p[1] for p in pc.pts),
            max(p[0] for p in pc.pts), max(p[1] for p in pc.pts))


def stitch_gap(loops):
    """Largest gap between the end of one span and the start of the next, over all loops."""
    gap = 0.0
    for loop in loops:
        for i, (el, a, b) in enumerate(loop):
            e2, a2, _ = loop[(i + 1) % len(loop)]
            p, q = el.point(b), e2.point(a2)
            gap = max(gap, math.hypot(q[0] - p[0], q[1] - p[1]))
    return gap


def outline_area(loops):
    """Sum of loop areas: even nesting depth counts positive, odd depth negative (rule of loops_to_path)."""
    total = 0.0
    for loop in loops:
        pts = geom.loop_vertices(loop, 400)
        depth = sum(1 for other in loops if other is not loop and geom._inside(pts[0], geom.loop_vertices(other, 24)))
        total += (1.0 if depth % 2 == 0 else -1.0) * abs(geom.signed_area(pts))
    return total


def monte_carlo_area(pieces, rng):
    """Area of the union of the pieces, estimated from uniform random points in their bounding box."""
    boxes = [piece_bounds(pc) for pc in pieces]
    x0 = min(b[0] for b in boxes)
    y0 = min(b[1] for b in boxes)
    x1 = max(b[2] for b in boxes)
    y1 = max(b[3] for b in boxes)
    hits = 0
    for _ in range(N_MC):
        p = (rng.uniform(x0, x1), rng.uniform(y0, y1))
        if any(pc.contains(p) for pc in pieces):
            hits += 1
    return (x1 - x0) * (y1 - y0) * hits / N_MC


def check_shape(name, pieces, want):
    """One line of report for a shape; True when every check passes."""
    notes = []
    try:
        loops = geom.union_outline(pieces)
    except Exception as exc:
        print(f"({name}) FAIL union_outline raised {type(exc).__name__}: {exc}")
        return False
    if len(loops) != want:
        notes.append(f"loops {len(loops)} != {want}")
    gap = stitch_gap(loops)
    if gap > 1e-4:
        notes.append(f"gap {gap:g} > 1e-4")
    area, mc = outline_area(loops), monte_carlo_area(pieces, random.Random(1))
    rel = abs(area - mc) / mc
    if rel > 0.004:
        notes.append(f"area rel diff {rel:g} > 0.004")
    tail = f"loops={len(loops)} gap={gap:.2e} area={area:.1f} mc={mc:.1f} rel={rel:.2e}"
    print(f"({name}) {'FAIL ' + '; '.join(notes) if notes else 'ok'} {tail}")
    return not notes


def main():
    bad = not all(check_shape(name, pieces, want) for name, pieces, want in SHAPES)
    path = geom.seam_tile(120, [(8, 92), (72, 172), (128, 92), (184, 172), (248, 92)], 12)
    ok = path.startswith("M") and path.count("M") == 2 and path.endswith("Z") and path.count("Z") == 2
    print(f"(g) {'ok' if ok else 'FAIL M/Z counts'} M={path.count('M')} Z={path.count('Z')} len={len(path)}")
    pts = [(8, 88), (72, 168), (128, 88), (184, 168), (248, 88)]
    tip = 88 + 14 / math.sin(math.radians(35))
    path = geom.seam_tile(120, pts, 14, cross=(153, 12.5))
    ok_h = path.count("M") == 3 and path.count("Z") == 3 and f"128 {geom._fmt(tip)}" in path
    print(f"(h) {'ok' if ok_h else 'FAIL M/Z counts or tooth tip'} M={path.count('M')} Z={path.count('Z')} "
          f"tip_y={geom._fmt(tip)} len={len(path)}")
    path = geom.seam_tile(128, [((x - 8) * 16 / 15, y) for x, y in pts], 14,
                          cross=(153, 12.5), shape="square")
    ok_i = path.count("M") == 3 and path.count("Z") == 3 and "C" not in path
    print(f"(i) {'ok' if ok_i else 'FAIL M/Z counts or cubic found'} M={path.count('M')} Z={path.count('Z')} "
          f"C={path.count('C')} len={len(path)}")
    return 1 if bad or not (ok and ok_h and ok_i) else 0


if __name__ == "__main__":
    sys.exit(main())
