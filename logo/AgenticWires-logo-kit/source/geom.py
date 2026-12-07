"""Exact outlines for marks built from wires (thick polylines) and terminal disks.

A mark is a list of convex pieces (capsules, disks, wedges). `union_outline` returns the boundary of
their union as closed loops of line and arc pieces, ready for an SVG path. Every curve stays a true arc.
"""
import functools
import math

TAU = 2.0 * math.pi
EPS = 1e-9


# ---------------------------------------------------------------- vectors
def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1])


def mul(a, k):
    return (a[0] * k, a[1] * k)


def length(a):
    return math.hypot(a[0], a[1])


def unit(a):
    l = length(a)
    return (a[0] / l, a[1] / l)


def side(a, b):
    """Cross product in screen axes (y down). Positive when b turns clockwise from a."""
    return a[0] * b[1] - a[1] * b[0]


def turn_normal(u, sign):
    """Unit normal of u, on the side the path turns to (`sign` = sign of the cross product)."""
    return (-u[1] * sign, u[0] * sign)


def angle(v):
    return math.atan2(v[1], v[0])


# ---------------------------------------------------------------- boundary elements
class Line:
    kind = "line"

    def __init__(self, p, q):
        self.p, self.q = p, q

    def length(self):
        return length(sub(self.q, self.p))

    def point(self, t):
        return add(self.p, mul(sub(self.q, self.p), t))


class Arc:
    kind = "arc"

    def __init__(self, c, r, a0, a1):
        self.c, self.r, self.a0, self.a1 = c, r, a0, a1

    def length(self):
        return abs(self.a1 - self.a0) * self.r

    def point(self, t):
        a = self.a0 + (self.a1 - self.a0) * t
        return (self.c[0] + self.r * math.cos(a), self.c[1] + self.r * math.sin(a))


# ---------------------------------------------------------------- convex pieces
class Disk:
    def __init__(self, c, r):
        self.c, self.r = c, r
        self.elements = [Arc(c, r, 0.0, TAU)]

    def contains(self, p):
        return length(sub(p, self.c)) < self.r - EPS


class Capsule:
    """Thick segment with round caps (half width h)."""

    def __init__(self, p, q, h):
        self.p, self.q, self.h = p, q, h
        u = unit(sub(q, p))
        n = turn_normal(u, 1.0)
        an = angle(n)
        self.elements = [
            Line(add(p, mul(n, h)), add(q, mul(n, h))),
            Arc(q, h, an, an - math.pi),
            Line(sub(q, mul(n, h)), sub(p, mul(n, h))),
            Arc(p, h, an + math.pi, an),
        ]

    def contains(self, p):
        d = sub(self.q, self.p)
        t = max(0.0, min(1.0, ((p[0] - self.p[0]) * d[0] + (p[1] - self.p[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1])))
        return length(sub(p, add(self.p, mul(d, t)))) < self.h - EPS


class Wedge:
    """Convex polygon. Fills the inside of a bend so the inner corner stays sharp."""

    def __init__(self, pts):
        pts = list(pts)
        area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                   for i in range(len(pts)))
        if area < 0:
            pts.reverse()
        self.pts = pts
        self.elements = [Line(pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts))]

    def contains(self, p):
        return all(side(sub(self.pts[(i + 1) % len(self.pts)], self.pts[i]), sub(p, self.pts[i])) > EPS
                   for i in range(len(self.pts)))


# ---------------------------------------------------------------- wire helpers
def miter_wedge(a, v, b, h):
    """Triangle that sharpens the inside of the bend a-v-b for a wire of half width h."""
    u1, u2 = unit(sub(v, a)), unit(sub(b, v))
    turn = side(u1, u2)
    if abs(turn) < 1e-12:
        return None
    s = 1.0 if turn > 0 else -1.0
    m1, m2 = turn_normal(u1, s), turn_normal(u2, s)
    t1, t2 = add(v, mul(m1, h)), add(v, mul(m2, h))
    k = side(sub(t2, t1), u2) / turn
    m = add(t1, mul(u1, k))
    return Wedge([t1, t2, m])


def wire(points, h, sharp_inner=True):
    """Pieces of a wire of half width h bent along `points`, with round ends."""
    pieces = [Capsule(points[i], points[i + 1], h) for i in range(len(points) - 1)]
    if sharp_inner:
        pieces += [w for w in (miter_wedge(points[i - 1], points[i], points[i + 1], h)
                               for i in range(1, len(points) - 1)) if w]
    return pieces


# ---------------------------------------------------------------- union outline
def _extract(el, ts, inside):
    out, cur = [], None
    for k in range(len(ts) - 1):
        f0, f1 = inside(ts[k]), inside(ts[k + 1])
        if not f0 and cur is None:
            cur = ts[k]
        if f0 != f1:
            lo, hi = ts[k], ts[k + 1]
            for _ in range(52):
                mid = (lo + hi) / 2
                if inside(mid) == f0:
                    lo = mid
                else:
                    hi = mid
            tm = (lo + hi) / 2
            if f0:
                cur = tm
            else:
                out.append([cur, tm])
                cur = None
    if cur is not None:
        out.append([cur, ts[-1]])
    return [(el, a, b) for a, b in out if (b - a) * el.length() > 1e-7]


def union_outline(pieces, step=0.04):
    """Boundary of the union of `pieces` as a list of loops; each loop is a list of (element, t0, t1)."""
    spans = []
    for i, pc in enumerate(pieces):
        others = [o for j, o in enumerate(pieces) if j != i]

        def inside(el):
            return lambda t: any(o.contains(el.point(t)) for o in others)

        for el in pc.elements:
            n = max(24, int(math.ceil(el.length() / step)))
            full = el.kind == "arc" and abs(abs(el.a1 - el.a0) - TAU) < 1e-9
            if full:
                fn = inside(el)
                flags = [fn(k / n) for k in range(n)]
                if not any(flags):
                    spans.append((el, 0.0, 1.0))
                    continue
                if not flags[0]:
                    k0 = flags.index(True)
                    a0 = el.a0 + (el.a1 - el.a0) * k0 / n
                    el = Arc(el.c, el.r, a0, a0 + TAU)
                    fn = inside(el)
                ts = [k / n for k in range(n + 1)]
                spans += _extract(el, ts, fn)
            else:
                ts = [k / n for k in range(n + 1)]
                spans += _extract(el, ts, inside(el))

    # neighbouring capsules share their end circles, so drop arcs that repeat a kept circle
    unique = []
    for el, a, b in spans:
        if el.kind == "arc":
            s = (el.a0 + (el.a1 - el.a0) * a) % TAU
            ln = (el.a1 - el.a0) * (b - a)
            for e2, a2, b2 in unique:
                if e2.kind != "arc" or length(sub(el.c, e2.c)) > 1e-9 or abs(el.r - e2.r) > 1e-9:
                    continue
                s2 = (e2.a0 + (e2.a1 - e2.a0) * a2) % TAU
                l2 = (e2.a1 - e2.a0) * (b2 - a2)
                off = (s - s2) % TAU
                if ln <= l2 + 1e-4 and (off + ln <= l2 + 1e-4 or (off >= TAU - 1e-4 and off - TAU + ln <= l2 + 1e-4)):
                    break
            else:
                unique.append((el, a, b))
        else:
            unique.append((el, a, b))

    # stitch spans into loops by matching end points; cap arcs meet edges tangentially, so
    # allow a small tolerance and pull each span onto its neighbour to close the loops exactly
    def sp(a, b, tol=5e-4):
        return abs(a[0] - b[0]) < tol and abs(a[1] - b[1]) < tol

    def snap(el, t):
        """Parameter of `el` at the point of it closest to `t`."""
        if el.kind == "line":
            d = sub(el.q, el.p)
            k = ((t[0] - el.p[0]) * d[0] + (t[1] - el.p[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1])
            return min(1.0, max(0.0, k))
        raw = angle(sub(t, el.c)) - el.a0
        off = raw - TAU * round(raw / TAU)
        return min(1.0, max(0.0, off / (el.a1 - el.a0)))

    loops = []
    pool = [[el, a, b] for el, a, b in unique]
    while pool:
        el, a, b = pool.pop(0)
        loop = [(el, a, b)]
        start, end = el.point(a), el.point(b)
        while not sp(end, start):
            hit = -1
            rev = False
            for k, (e2, a2, b2) in enumerate(pool):
                if sp(e2.point(a2), end):
                    hit = k
                    break
                if sp(e2.point(b2), end):
                    hit, rev = k, True
                    break
            if hit < 0:
                raise RuntimeError(f"open outline near {end}")
            e2, a2, b2 = pool.pop(hit)
            if rev:
                a2, b2 = b2, a2
                if e2.kind == "arc":
                    e2 = Arc(e2.c, e2.r, e2.a0 + (e2.a1 - e2.a0) * a2, e2.a0 + (e2.a1 - e2.a0) * b2)
                    a2, b2 = 0.0, 1.0
            a2 = snap(e2, end)
            loop.append((e2, a2, b2))
            end = e2.point(b2)
        e0, a0, b0 = loop[0]
        loop[0] = (e0, snap(e0, end), b0)
        loops.append(_merge(loop))
    return loops


def _merge(loop):
    """Join neighbours that continue the same straight line or the same circle."""
    out = []
    for s in loop:
        if out:
            p, a, b = out[-1]
            e, c, d = s
            joined = None
            if p.kind == "line" and e.kind == "line":
                if abs(side(sub(p.q, p.p), sub(e.q, e.p))) < 1e-7 and sub(p.q, p.p)[0] * sub(e.q, e.p)[0] + sub(p.q, p.p)[1] * sub(e.q, e.p)[1] > 0:
                    joined = (Line(p.point(a), e.point(b)), 0.0, 1.0)
            elif p.kind == "arc" and e.kind == "arc" and abs(p.r - e.r) < 1e-7 and length(sub(p.c, e.c)) < 1e-6:
                pe = p.a0 + (p.a1 - p.a0) * b
                es = e.a0 + (e.a1 - e.a0) * c
                if abs((pe - es + math.pi) % TAU - math.pi) < 1e-5:
                    joined = (Arc(p.c, p.r, p.a0 + (p.a1 - p.a0) * a, e.a0 + (e.a1 - e.a0) * d), 0.0, 1.0)
            if joined:
                out[-1] = joined
                continue
        out.append(s)
    # the seam of the loop itself
    if len(out) > 1:
        p, a, b = out[-1]
        e, c, d = out[0]
        if p.kind == "line" and e.kind == "line" and abs(side(sub(p.q, p.p), sub(e.q, e.p))) < 1e-7 \
                and sub(p.q, p.p)[0] * sub(e.q, e.p)[0] + sub(p.q, p.p)[1] * sub(e.q, e.p)[1] > 0:
            out[0] = (Line(p.point(a), e.point(d)), 0.0, 1.0)
            out.pop()
        elif p.kind == "arc" and e.kind == "arc" and abs(p.r - e.r) < 1e-7 and length(sub(p.c, e.c)) < 1e-6 \
                and abs((p.a1 - e.a0 + math.pi) % TAU - math.pi) < 1e-5:
            out[0] = (Arc(p.c, p.r, p.a0 + (p.a1 - p.a0) * a, e.a0 + (e.a1 - e.a0) * d), 0.0, 1.0)
            out.pop()
    return out


# ---------------------------------------------------------------- SVG output
def _fmt(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def loop_vertices(loop, per_arc=64):
    pts = []
    for el, a, b in loop:
        n = 1 if el.kind == "line" else per_arc
        pts += [el.point(a + (b - a) * k / n) for k in range(n + (0 if el.kind == "line" else 0))]
    return pts


def signed_area(pts):
    return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
               for i in range(len(pts))) / 2


def _inside(pt, poly):
    x, y = pt
    c = False
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % len(poly)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def loops_to_path(loops, per_arc=64):
    """One SVG path. Outer loops and holes get opposite winding, so any fill rule works."""
    data = []
    prepped = []
    for loop in loops:
        pts = loop_vertices(loop, per_arc)
        depth = sum(1 for other in loops if other is not loop and _inside(pts[0], loop_vertices(other, 24)))
        clockwise = signed_area(pts) < 0  # screen axes: negative = clockwise
        want_cw = depth % 2 == 0
        if clockwise != want_cw:
            loop = [(el, b, a) for el, a, b in reversed(loop)]
        prepped.append(loop)
    for loop in prepped:
        el, a, b = loop[0]
        parts = [f"M{_fmt(el.point(a)[0])} {_fmt(el.point(a)[1])}"]
        for el, a, b in loop:
            p1 = el.point(b)
            if el.kind == "line":
                parts.append(f"L{_fmt(p1[0])} {_fmt(p1[1])}")
            else:
                sweep = 1 if el.a1 > el.a0 else 0
                large = 1 if abs(el.a1 - el.a0) * (b - a) > math.pi else 0
                parts.append(f"A{_fmt(el.r)} {_fmt(el.r)} 0 {large} {sweep} {_fmt(p1[0])} {_fmt(p1[1])}")
        parts.append("Z")
        data.append("".join(parts))
    return "".join(data)


def path_of(pieces, **kw):
    return loops_to_path(union_outline(pieces, **kw))


def bounds(loops):
    xs, ys = [], []
    for loop in loops:
        for x, y in loop_vertices(loop, 96):
            xs.append(x)
            ys.append(y)
    return min(xs), min(ys), max(xs), max(ys)


# ---------------------------------------------------------------- squircle tile
@functools.lru_cache
def squircle_fit(n):
    """45 degree coordinate and the two handle lengths of the best cubic fit of the superellipse order n."""
    c = 0.5 ** (2.0 / n)
    k = math.sqrt(0.5)

    def err(k1, k2):
        worst = 0.0
        for i in range(1, 25):
            u = i / 25.0
            m = 1 - u
            x = m ** 3 + 3 * m * m * u + 3 * m * u * u * (c + k2 * k) + u ** 3 * c
            y = 3 * m * m * u * k1 + 3 * m * u * u * (c - k2 * k) + u ** 3 * c
            t = (math.pi / 4) * i / 25.0
            worst = max(worst, math.hypot(x - math.cos(t) ** (2.0 / n), y - math.sin(t) ** (2.0 / n)))
        return worst

    span = 0.005
    k1 = k2 = 0.3
    while span > 1e-5:
        cand = [(err(k1 + i * span, k2 + j * span), k1 + i * span, k2 + j * span)
                for i in range(-4, 5) for j in range(-4, 5)]
        e, k1, k2 = min(cand)
        span /= 4
    return c, k1, k2


def squircle_cubics(cx, cy, a, n=5):
    """Eight cubic segments, clockwise on screen, starting at the middle of the right side."""
    c, k1, k2 = squircle_fit(n)
    c *= a
    pts = [(cx + a, cy), (cx + c, cy - c), (cx, cy - a), (cx - c, cy - c), (cx - a, cy),
           (cx - c, cy + c), (cx, cy + a), (cx + c, cy + c), (cx + a, cy)]
    tn = [unit(t) for t in ((0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1))]
    segs = []
    for i in range(8):
        p0, p3 = pts[i], pts[i + 1]
        ka, kb = (k1, k2) if i % 2 == 0 else (k2, k1)
        segs.append((p0, add(p0, mul(tn[i], ka * a)), sub(p3, mul(tn[(i + 1) % 8], kb * a)), p3))
    return segs


def _cub_point(seg, u):
    m = 1 - u
    return tuple(m ** 3 * seg[0][i] + 3 * m * m * u * seg[1][i] + 3 * m * u * u * seg[2][i] + u ** 3 * seg[3][i]
                 for i in range(2))


def _cub_split(seg, u):
    """de Casteljau split: (part before u, part after u)."""
    p0, p1, p2, p3 = seg
    q0, q1, q2 = (add(mul(a, 1 - u), mul(b, u)) for a, b in ((p0, p1), (p1, p2), (p2, p3)))
    r0, r1 = (add(mul(a, 1 - u), mul(b, u)) for a, b in ((q0, q1), (q1, q2)))
    s = add(mul(r0, 1 - u), mul(r1, u))
    return (p0, q0, r0, s), (s, r1, q2, p3)


def _cub_u_at_y(seg, y):
    lo, hi = 0.0, 1.0
    for _ in range(60):
        mid = (lo + hi) / 2
        if (_cub_point(seg, mid)[1] > y) == (seg[0][1] > seg[3][1]):
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def _cub_u_at_line(seg, p, q):
    """Parameter of the cubic `seg` where it crosses the line through p and q; bisects on the cross product."""
    lo, hi = 0.0, 1.0
    up = side(sub(q, p), sub(_cub_point(seg, lo), p)) > 0
    for _ in range(60):
        mid = (lo + hi) / 2
        if (side(sub(q, p), sub(_cub_point(seg, mid), p)) > 0) == up:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def _rev(g):
    return (g[3], g[2], g[1], g[0])


def _cub_cmd(seg):
    return "C" + " ".join(f"{_fmt(p[0])} {_fmt(p[1])}" for p in seg[1:])


def squircle_band(a, y_left, y_right, upper=True, n=5):
    """Chain of cubics of a squircle (centre 128,128) between two cuts on its sides.

    Both cuts sit above the centre line. `upper` runs over the top from the left cut to the right cut;
    otherwise it runs under the bottom from the right cut to the left cut (both clockwise on screen).
    """
    s = squircle_cubics(128, 128, a, n)
    hi_left, lo_left = _cub_split(s[3], _cub_u_at_y(s[3], y_left))     # top-left 45deg -> left cut -> left-middle
    lo_right, hi_right = _cub_split(s[0], _cub_u_at_y(s[0], y_right))  # right-middle -> right cut -> top-right 45deg
    if upper:
        return [_rev(hi_left), _rev(s[2]), _rev(s[1]), _rev(hi_right)]
    return [_rev(lo_right), _rev(s[7]), _rev(s[6]), _rev(s[5]), _rev(s[4]), _rev(lo_left)]


def offset_miter(points, h):
    """Both miter-joined offset polylines of an open polyline for half width h."""
    d = [unit(sub(points[i + 1], points[i])) for i in range(len(points) - 1)]

    def n(v):
        return turn_normal(v, 1.0)

    plus, minus = [], []
    for i, p in enumerate(points):
        if 0 < i < len(points) - 1:
            den = 1 + d[i - 1][0] * d[i][0] + d[i - 1][1] * d[i][1]
            m = mul(add(n(d[i - 1]), n(d[i])), h / den)
        else:
            m = mul(n(d[0] if i == 0 else d[-1]), h)
        plus.append(add(p, m))
        minus.append(sub(p, m))
    return plus, minus


def _line_at_y(p, q, y):
    """Point of the line through p and q at the height y."""
    t = (y - p[1]) / (q[1] - p[1])
    return (p[0] + (q[0] - p[0]) * t, y)


def _line_at_x(p, q, x):
    """Point of the line through p and q at the abscissa x."""
    t = (x - p[0]) / (q[0] - p[0])
    return (x, p[1] + (q[1] - p[1]) * t)


def seam_tile(a, pts, h, n=5, cross=None, shape="squircle"):
    """SVG path data of a tile (centre 128,128, half size a) cut by a channel of half width h.
    The channel follows the open polyline `pts` from the left side of the tile to the right side.
    `pts[0]` has x = 128 - a and `pts[-1]` has x = 128 + a. With shape="squircle" each edge is
    clipped with the squircle curve itself, so the pieces start and end exactly on the tile
    outline; with shape="square" the tile has straight sides and square corners and each edge
    ends on the lines x = 128 - a and x = 128 + a. `cross` = (yc, hb) adds a horizontal channel
    of half width hb centred on y = yc across the tooth: the lower piece gets a flat top at
    y = yc + hb and a third subpath holds the triangle tip cut off at y = yc - hb. Returns one
    path string with two subpaths (the piece above the channel and the piece below it), or three
    with `cross`."""
    edges = []
    if shape == "square":
        for edge in offset_miter(pts, h):
            left = _line_at_x(edge[0], edge[1], 128 - a)
            right = _line_at_x(edge[-2], edge[-1], 128 + a)
            edges.append([left] + list(edge[1:-1]) + [right])
    else:
        s = squircle_cubics(128, 128, a, n)
        for edge in offset_miter(pts, h):
            p0 = _cub_point(s[3], _cub_u_at_line(s[3], edge[0], edge[1]))
            p1 = _cub_point(s[0], _cub_u_at_line(s[0], edge[-2], edge[-1]))
            edges.append([p0] + edge[1:-1] + [p1])
    upper, lower = sorted(edges, key=lambda e: e[0][1])
    tri = None
    if cross is not None:
        yc, hb = cross
        tip = lower[2]
        tri = (tip, _line_at_y(lower[1], tip, yc - hb), _line_at_y(tip, lower[3], yc - hb))
        lower = [lower[0], lower[1], _line_at_y(lower[1], tip, yc + hb),
                 _line_at_y(tip, lower[3], yc + hb), lower[3], lower[4]]
    parts = [f"M{_fmt(upper[0][0])} {_fmt(upper[0][1])}"]
    parts += [f"L{_fmt(p[0])} {_fmt(p[1])}" for p in upper[1:]]
    if shape == "square":
        parts.append(f"L{_fmt(128 + a)} {_fmt(128 - a)}")
        parts.append(f"L{_fmt(128 - a)} {_fmt(128 - a)}")
    else:
        over = squircle_band(a, upper[0][1], upper[-1][1], n=n)                # left cut -> right cut, over the top
        parts += [_cub_cmd(_rev(g)) for g in over[::-1]]
    parts.append("Z")
    parts.append(f"M{_fmt(lower[0][0])} {_fmt(lower[0][1])}")
    if shape == "square":
        parts.append(f"L{_fmt(128 - a)} {_fmt(128 + a)}")
        parts.append(f"L{_fmt(128 + a)} {_fmt(128 + a)}")
        parts += [f"L{_fmt(p[0])} {_fmt(p[1])}" for p in lower[::-1]]
    else:
        under = squircle_band(a, lower[0][1], lower[-1][1], upper=False, n=n)  # right cut -> left cut, under the bottom
        parts += [_cub_cmd(_rev(g)) for g in under[::-1]]
        parts += [f"L{_fmt(p[0])} {_fmt(p[1])}" for p in lower[-2::-1]]
    parts.append("Z")
    if tri is not None:
        parts.append(f"M{_fmt(tri[0][0])} {_fmt(tri[0][1])}")
        parts.append(f"L{_fmt(tri[1][0])} {_fmt(tri[1][1])}")
        parts.append(f"L{_fmt(tri[2][0])} {_fmt(tri[2][1])}")
        parts.append("Z")
    return "".join(parts)
