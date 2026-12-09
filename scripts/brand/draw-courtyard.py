#!/usr/bin/env python3
"""
Honterushof frieze, drawn procedurally (woodcut / engraving line work).

Elements are built front to back. Every element lists its strokes per layer and its silhouette;
whatever lies behind an element is clipped away (with a thin paper halo), so nothing shows through.

Layers (stroke widths are set by the consumer):
  outline  silhouettes and main edges
  detail   cornices, windows, mouldings
  hatch    roof tiles, shade, foliage
  ridge    Tâmpa behind the town: crest, mast, cable, rock (drawn lighter)
  woods    Tâmpa's forest: rows of crown scallops (lighter still)
  far      the Postăvarul ridge behind (faintest)
  fill     solid ink (glass, doors, statue)

Usage (from the repository root, needs `pip install shapely`):
  python3 scripts/brand/draw-courtyard.py            rewrites the path constants in CourtyardElevation.astro
  node scripts/brand/build-frieze.mjs                then emits public/brand/courtyard-frieze.svg from it
  python3 scripts/brand/draw-courtyard.py --no-astro --preview /tmp/frieze.svg   to look without touching it

Coordinates: viewBox -400 -60 2400 320, ground line at y = 248. The core composition sits in x 0..1600; the
400 units on each side are only reached by very wide screens (the footer crops the sides, never the top).
"""
import math
import random

from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import substring, unary_union
import numpy as np

G = 248.0  # ground line
W = 1600.0
XMIN, XMAX = -400.0, 2000.0  # drawn wider than the core so very wide screens crop the sides, never the top
SIGN_X = 878.0  # left end of the BRASOV letters on Tâmpa
YTOP = -60.0  # sky above the town for the mountains: viewBox -400 -60 2400 320
H = 260.0
LAYERS = ('outline', 'detail', 'hatch', 'ridge', 'woods', 'far', 'fill')


# ───────────────────────────── geometry helpers ─────────────────────────────

class El:
    def __init__(self, name, halo=1.3):
        self.name = name
        self.halo = halo
        self.L = {k: [] for k in LAYERS}
        self.sil = []

    def add(self, layer, *gs):
        for g in gs:
            if g is not None and not g.is_empty:
                self.L[layer].append(g)

    def silhouette(self):
        return unary_union(self.sil) if self.sil else Polygon()


def R(x0, y0, x1, y1):
    return box(min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))


def ring(poly):
    return LineString(list(poly.exterior.coords))


def S(*pts):
    return LineString(pts)


def arc(cx, cy, r, a0, a1, step=1.6):
    """Points on a circle, y down, angles in degrees counter-clockwise as seen."""
    n = max(2, math.ceil(abs(math.radians(a1 - a0)) * r / step))
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy - r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def lancet_head(x0, x1, ys, k=0.9):
    """Pointed-arch head from (x0, ys) over the apex to (x1, ys). k = radius / width."""
    w = x1 - x0
    r = max(k * w, w / 2 + 1e-6)
    mid = (x0 + x1) / 2
    cl = x0 + r
    tl = math.degrees(math.acos(max(-1, min(1, (mid - cl) / r))))
    cr = x1 - r
    tr = math.degrees(math.acos(max(-1, min(1, (mid - cr) / r))))
    left = arc(cl, ys, r, 180, tl)
    right = arc(cr, ys, r, tr, 0)
    return left + right[1:]


def lancet(x0, x1, ys, yb, k=0.9):
    return Polygon([(x0, yb)] + lancet_head(x0, x1, ys, k) + [(x1, yb)])


def round_arch(x0, x1, ys, yb):
    r = (x1 - x0) / 2
    return Polygon([(x0, yb)] + arc((x0 + x1) / 2, ys, r, 180, 0) + [(x1, yb)])


def hlines(region, ys, minus=None):
    """Horizontal lines at the given y values, clipped to region (minus `minus`)."""
    if minus is not None and not minus.is_empty:
        region = region.difference(minus)
    x0, _, x1, _ = region.bounds
    out = []
    for y in ys:
        g = S((x0 - 1, y), (x1 + 1, y)).intersection(region)
        if not g.is_empty:
            out.append(g)
    return out


def plines(region, angle, spacing, minus=None, phase=0.0):
    """Parallel lines at `angle` degrees (0 = horizontal, y down), clipped to region."""
    if minus is not None and not minus.is_empty:
        region = region.difference(minus)
    if region.is_empty:
        return []
    x0, y0, x1, y1 = region.bounds
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    D = math.hypot(x1 - x0, y1 - y0) / 2 + spacing
    a = math.radians(angle)
    dx, dy = math.cos(a), math.sin(a)
    nx, ny = -dy, dx
    out = []
    k = -math.ceil(D / spacing) - 1
    while k * spacing <= D + spacing:
        o = k * spacing + phase
        px, py = cx + nx * o, cy + ny * o
        g = S((px - dx * D, py - dy * D), (px + dx * D, py + dy * D)).intersection(region)
        if not g.is_empty:
            out.append(g)
        k += 1
    return out


def frange(a, b, step):
    v = a
    out = []
    while v <= b + 1e-9:
        out.append(v)
        v += step
    return out


def ys_graded(top, bottom, near, far):
    """Tile courses: spacing `far` at the top, closing to `near` at the bottom (darker at the eaves)."""
    out = []
    y = top + far * 0.8
    while y < bottom - 0.6:
        out.append(y)
        t = (y - top) / max(1e-6, bottom - top)
        y += far + (near - far) * t
    return out


def glazing(glass, bars, gap=0.5):
    """Dark glass with paper glazing bars cut out of it."""
    cut = unary_union([b.buffer(gap, cap_style=2) for b in bars]) if bars else Polygon()
    return glass.difference(cut)


# ───────────────────────────── shared parts ─────────────────────────────

def sash_window(el, cx, top, w, h, hood=None, sill=True, frame=1.4):
    """Rectangular window: frame, dark glass with a cross, sill, optional hood ('line' | 'pediment' | 'arch')."""
    x0, x1 = cx - w / 2, cx + w / 2
    glass = R(x0, top, x1, top + h)
    tr = top + h * 0.38
    el.add('fill', glazing(glass, [S((cx, top - 1), (cx, top + h + 1)), S((x0 - 1, tr), (x1 + 1, tr))], 0.45))
    fr = R(x0 - frame, top - frame, x1 + frame, top + h + frame)
    el.add('detail', ring(fr))
    if sill:
        sy = top + h + frame
        el.add('detail', ring(R(x0 - frame - 1.4, sy, x1 + frame + 1.4, sy + 1.4)))
    if hood == 'line':
        hy = top - frame - 2.6
        el.add('detail', S((x0 - frame - 1.6, hy), (x1 + frame + 1.6, hy)),
               S((x0 - frame - 0.8, hy + 1.2), (x1 + frame + 0.8, hy + 1.2)))
    elif hood == 'pediment':
        hy = top - frame - 1.6
        el.add('detail', S((x0 - frame - 1.8, hy), (cx, hy - 5.2), (x1 + frame + 1.8, hy), (x0 - frame - 1.8, hy)))
    elif hood == 'arch':
        hy = top - frame - 1.2
        el.add('detail', S(*arc(cx, hy + 3.4, (w / 2 + frame + 1.2), 180, 0)))
    return fr


def eyebrow(el, cx, y, w, h, roof_minus):
    """Brașov roof 'eye': a dark slit under a lid that swells out of the tiles."""
    lid = Polygon([(cx - w / 2 - 3.2, y + 0.6)] + arc(cx, y + 0.6, w / 2 + 1.8, 170, 10, 1.2)
                  + [(cx + w / 2 + 3.2, y + 0.6)])
    eye = Polygon(arc(cx, y, w / 2, 180, 0, 1.0))
    eye = Polygon([(p[0], y - (y - p[1]) * (h / (w / 2))) for p in eye.exterior.coords])
    el.add('fill', eye)
    el.add('detail', S(*list(lid.exterior.coords)[:-1]))
    roof_minus.append(lid.buffer(0.9))


def roof_hipped(el, x0, x1, eave, ridge, rx0, rx1, minus, near=2.4, far=3.4, hip_in=12, shade_right=True):
    """Hipped roof seen from the front: trapezoid, tile courses, the two hip ends shaded."""
    poly = Polygon([(x0, eave), (rx0, ridge), (rx1, ridge), (x1, eave)])
    el.sil.append(poly)
    el.add('outline', S((x0, eave), (rx0, ridge), (rx1, ridge), (x1, eave)))
    hl = Polygon([(x0, eave), (rx0, ridge), (x0 + (rx0 - x0) + hip_in, eave)])
    hr = Polygon([(x1, eave), (rx1, ridge), (x1 - (x1 - rx1) - hip_in, eave)])
    el.add('detail', S((rx0, ridge), (x0 + (rx0 - x0) + hip_in, eave)), S((rx1, ridge), (x1 - (x1 - rx1) - hip_in, eave)))
    m = unary_union(minus) if minus else Polygon()
    front = poly.difference(hl).difference(hr)
    el.add('hatch', *hlines(front.buffer(-0.7), ys_graded(ridge, eave, near, far), m))
    # lit hip: courses along its pitch; shaded hip: the same, closer, crossed with the courses
    angL = math.degrees(math.atan2(eave - ridge, x0 - rx0))
    el.add('hatch', *plines(hl.buffer(-0.9), angL, 3.0, m))
    angR = math.degrees(math.atan2(eave - ridge, x1 - rx1))
    el.add('hatch', *plines(hr.buffer(-0.9), angR, 1.9 if shade_right else 3.0, m))
    if shade_right:
        el.add('hatch', *hlines(hr.buffer(-0.9), ys_graded(ridge, eave, near, far), m))
    return poly


def eave_shadow(el, x0, x1, y, depth, minus):
    """Cast shadow under a cornice: a few close lines, fading."""
    ys = [y + 1.0, y + 2.3, y + 3.8][: max(1, int(depth / 1.3))]
    el.add('hatch', *hlines(R(x0 + 0.8, y, x1 - 0.8, y + depth), ys, minus))


# ───────────────────────────── elements ─────────────────────────────

def tree(cx, top, w, seed, trunk_w=3.6):
    """Linden: lobed crown, leaf scallops thickening toward the shaded lower right, forked trunk."""
    r = random.Random(seed)
    el = El('tree', halo=1.6)
    cy = top + w * 0.47
    blobs = [Point(cx, cy).buffer(w * 0.36, quad_segs=10)]
    n = 12
    for i in range(n):
        a = 2 * math.pi * i / n + r.uniform(-0.12, 0.12)
        sx, sy = w * 0.33, w * 0.36
        px, py = cx + sx * math.cos(a), cy + sy * math.sin(a)
        if math.sin(a) > 0.55:  # flatter underside
            py -= w * 0.05
        blobs.append(Point(px, py).buffer(w * 0.165 * r.uniform(0.86, 1.08), quad_segs=10))
    crown = unary_union(blobs).simplify(0.25)
    el.sil.append(crown)
    el.add('outline', ring(crown))
    # foliage: rows of joined scallops (the shadowed underside of leaf clusters), none in the light
    inner = crown.buffer(-2.4)
    sx, sy = 4.2, 3.6
    row = 0
    y = top + 3
    while y < top + w * 1.05:
        x = cx - w / 2 - 6 + (sx / 2 if row % 2 else 0)
        chain = []
        while x < cx + w / 2 + 6:
            ok = False
            if inner.contains(Point(x, y)):
                u = (x - cx) / (w / 2)
                v = (y - cy) / (w / 2)
                shade = max(0.0, min(1.0, 0.42 + 0.5 * u + 0.66 * v))
                ok = shade > 0.34 and r.random() < (shade ** 1.5) * 1.1
            if ok:
                s_ = 1.0
                chain += [(x - sx / 2, y), (x - sx * 0.3, y + 0.95 * s_), (x, y + 1.3 * s_), (x + sx * 0.3, y + 0.95 * s_), (x + sx / 2, y)]
            elif chain:
                el.add('hatch', LineString(chain).intersection(inner))
                chain = []
            x += sx
        if chain:
            el.add('hatch', LineString(chain).intersection(inner))
        y += sy
        row += 1
    # trunk with a fork just under the crown
    cb = crown.bounds[3]
    fy = cb + 8
    t = trunk_w / 2
    trunk = Polygon([(cx - t - 1.6, G), (cx - t, G - 5), (cx - t * 0.85, fy), (cx - t * 3.4, fy - 13),
                     (cx - t * 2.2, fy - 14.5), (cx, fy - 5.5), (cx + t * 2.2, fy - 14.5), (cx + t * 3.4, fy - 13),
                     (cx + t * 0.85, fy), (cx + t, G - 5), (cx + t + 1.6, G)])
    edge = LineString(list(trunk.exterior.coords)[:-1]).difference(R(cx - 30, G - 0.5, cx + 30, G + 5))
    el.add('outline', edge.difference(crown.buffer(1.0)))
    el.add('hatch', S((cx + t * 0.4, G - 1), (cx + t * 0.32, fy - 1)).difference(crown.buffer(1.2)),
           S((cx + t * 2.6, fy - 13), (cx + t * 0.9, fy - 2)).difference(crown.buffer(1.2)))
    el.sil.append(trunk)
    return el


def wall_and_gate():
    el = El('wall')
    # wall with a tiled coping
    x0, x1, top = -238, 92, 213
    el.sil.append(R(x0, top - 6, x1, G))
    el.add('outline', S((x0, top), (x1, top)), S((x1, top), (x1, G)))
    cap = Polygon([(x0, top), (x0, top - 4.5), (x1 + 2, top - 4.5), (x1 + 3, top)])
    el.add('outline', S((x0, top - 4.5), (x1 + 2, top - 4.5), (x1 + 3, top)))
    el.add('hatch', *hlines(cap.buffer(-0.6), [top - 3.2, top - 1.8]))
    eave_shadow(el, x0, x1, top, 3.0, None)
    # plastered wall with a few exposed stone courses near the foot
    for i, y in enumerate((G - 12.5, G - 6.2)):
        el.add('hatch', S((x0, y), (x1, y)))
        for x in frange(x0 + 6 + (i % 2) * 9, x1 - 4, 18):
            el.add('hatch', S((x, y), (x, y + 6.2)))
    # gate house
    gx0, gx1, gtop = 92, 116, 206
    house = R(gx0, gtop, gx1, G)
    el.sil.append(house)
    el.add('outline', ring(house))
    roof = Polygon([(gx0 - 3.5, gtop), (104, 189), (gx1 + 3.5, gtop)])
    el.sil.append(roof)
    el.add('outline', ring(roof))
    inner = Polygon([(gx0 + 1.5, gtop - 1.2), (104, 192.3), (gx1 - 1.5, gtop - 1.2)])
    el.add('detail', ring(inner))
    el.add('hatch', *plines(Polygon([(gx0 - 2, gtop - 0.6), (104, 190.4), (104, 192.0), (gx0 + 1.8, gtop - 1.3)]), -34.5, 1.6))
    el.add('fill', Point(104, 199.2).buffer(1.5, quad_segs=6))
    door = round_arch(97, 111, 230, G)
    el.add('fill', door)
    el.add('detail', S(*([(95.5, G)] + arc(104, 230, 8.5, 180, 0) + [(112.5, G)])))
    eave_shadow(el, gx0, gx1, gtop, 2.6, None)
    return el


def left_house():
    """A plain two-storey house at the far left (only very wide screens reach it)."""
    el = El('lhouse')
    x0, x1, eave = -392, -238, 194
    el.sil.append(R(x0, eave, x1, G))
    el.add('outline', S((x0, G), (x0, eave)), S((x1, eave), (x1, G)))
    el.add('outline', S((x0 - 5, eave), (x1 + 5, eave)))
    el.add('detail', S((x0 - 5, eave), (x0 - 3.6, eave + 2.2), (x1 + 3.6, eave + 2.2), (x1 + 5, eave)))
    win = []
    axes = [x0 + 15 + i * 31 for i in range(5)]
    for i, cx in enumerate(axes):
        win.append(sash_window(el, cx, 201, 10, 13.5, hood='line'))
        if i != 2:
            win.append(sash_window(el, cx, 225.5, 10, 12.5))
    cx = axes[2]
    el.add('fill', round_arch(cx - 6.5, cx + 6.5, 231, 242))
    el.add('detail', S(*([(cx - 8.4, 242)] + arc(cx, 231, 8.4, 180, 0) + [(cx + 8.4, 242)])))
    el.add('outline', ring(R(cx - 10, 244.6, cx + 10, G)))
    wm = unary_union([w.buffer(1.6) for w in win])
    el.add('detail', S((x0, 219.5), (x1, 219.5)).difference(wm), S((x0, 242), (x1, 242)))
    eave_shadow(el, x0, x1, eave + 2.2, 3.0, wm)
    minus = []
    for ex in (x0 + 46, x1 - 46):
        eyebrow(el, ex, 172, 7.5, 2.6, minus)
    roof_hipped(el, x0 - 6, x1 + 6, eave, 152, x0 + 22, x1 - 22, minus, hip_in=14)
    return el


def school():
    """Main school building on the Honterushof: three floors, central risalit with pediment, hipped roof."""
    el = El('school')
    x0, x1, eave = 124, 424, 166
    wall = R(x0, eave, x1, G)
    el.sil.append(wall)
    el.add('outline', S((x0, G), (x0, eave + 5)), S((x1, eave + 5), (x1, G)))
    # cornice
    el.add('outline', S((x0 - 5, eave), (x1 + 5, eave)))
    el.add('detail', S((x0 - 5, eave), (x0 - 3.6, eave + 2.4), (x1 + 3.6, eave + 2.4), (x1 + 5, eave)),
           S((x0, eave + 5), (x1, eave + 5)))
    # risalit
    rx0, rx1 = 249, 301
    el.add('outline', S((rx0, G), (rx0, eave + 5)), S((rx1, eave + 5), (rx1, G)))
    windows = []
    axes = [142, 168, 194, 220, 328, 354, 380, 406]
    for cx in axes + [275]:
        windows.append(sash_window(el, cx, 177, 10.5, 13.5))
        windows.append(sash_window(el, cx, 202.5, 10.5, 15, hood='pediment' if cx == 275 else 'line'))
        if cx != 275:
            windows.append(sash_window(el, cx, 228.5, 10.5, 12.5))
    # floor bands and plinth
    win_m = unary_union([w.buffer(1.6) for w in windows])
    for y in (196.2, 222.2):
        el.add('detail', S((x0, y), (x1, y)).difference(win_m))
    el.add('detail', S((x0, 242), (x1, 242)))
    # quoins
    for qx, d in ((x0, 1), (x1, -1), (rx0, -1), (rx1, 1)):
        for i, y in enumerate(frange(eave + 5, 236, 6.2)):
            w = 5.2 if i % 2 == 0 else 3.4
            el.add('detail', S((qx, y), (qx + d * w, y), (qx + d * w, min(242, y + 6.2)), (qx, min(242, y + 6.2))))
    # door with steps
    door = round_arch(268.5, 281.5, 230.5, 241)
    el.add('fill', door)
    el.add('detail', S(*([(266, 241)] + arc(275, 230.5, 9, 180, 0) + [(284, 241)])))
    el.add('detail', S(*arc(275, 230.5, 9, 105, 75)), S((275, 220.4), (275, 222.6)))
    el.add('outline', ring(R(263, 244.5, 287, G)), ring(R(265.5, 241, 284.5, 244.5)))
    eave_shadow(el, x0, x1, eave + 5, 4.0, win_m)
    # risalit casts a narrow shadow to its right
    el.add('hatch', *plines(R(rx1 + 0.8, eave + 9, rx1 + 3.6, 241.5), 90, 1.25, win_m))
    # pediment
    ped = Polygon([(rx0 - 3, eave), (275, 139), (rx1 + 3, eave)])
    tymp = Polygon([(rx0 + 2.5, eave - 1.6), (275, 143.2), (rx1 - 2.5, eave - 1.6)])
    el.sil.append(ped)
    el.add('outline', ring(ped))
    el.add('detail', ring(tymp))
    el.add('detail', ring(Point(275, 156).buffer(4.6, quad_segs=8)))
    el.add('fill', Point(275, 156).buffer(3.1, quad_segs=8))
    # roof furniture: dormers and chimneys
    minus = [ped.buffer(1.4)]
    for dx in (168, 220, 328, 380):
        face = R(dx - 4.2, 145, dx + 4.2, 152.5)
        cap = Polygon([(dx - 6.2, 145.6), (dx, 139.4), (dx + 6.2, 145.6)])
        el.add('outline', S((dx - 4.2, 153.4), (dx - 4.2, 145)), S((dx + 4.2, 145), (dx + 4.2, 153.4)), ring(cap))
        el.add('fill', R(dx - 2.2, 146.8, dx + 2.2, 151.6))
        minus.append(unary_union([face, cap]).buffer(1.3))
        el.sil.extend([face, cap])
    for cx in (196, 352):
        ch = R(cx - 4, 107, cx + 4, 121)
        cap = R(cx - 5.4, 104.6, cx + 5.4, 107)
        el.add('outline', S((cx - 4, 120.5), (cx - 4, 107)), S((cx + 4, 107), (cx + 4, 120.5)), ring(cap))
        el.add('hatch', *plines(R(cx + 0.6, 107.6, cx + 3.4, 119.5), 90, 1.2))
        el.sil.extend([ch, cap])
        minus.append(ch.buffer(1.2))
    roof_hipped(el, x0 - 6, x1 + 6, eave, 119, 148, 400, minus, hip_in=16)
    return el


def prima_schola():
    """The small school house with the inscription band under its eaves."""
    el = El('prima')
    x0, x1, eave = 446, 586, 186
    el.sil.append(R(x0, eave, x1, G))
    el.add('outline', S((x0, G), (x0, eave)), S((x1, eave), (x1, G)))
    el.add('outline', S((x0 - 5, eave), (x1 + 5, eave)))
    el.add('detail', S((x0 - 5, eave), (x0 - 3.6, eave + 2.2), (x1 + 3.6, eave + 2.2), (x1 + 5, eave)))
    # inscription band: a written line of tiny capitals
    by0, by1 = eave + 4.6, eave + 10.6
    el.add('detail', S((x0 + 6, by0), (x1 - 6, by0)), S((x0 + 6, by1), (x1 - 6, by1)),
           S((x0 + 6, by0), (x0 + 6, by1)), S((x1 - 6, by0), (x1 - 6, by1)))
    r = random.Random(1541)
    x = x0 + 10.5
    while x < x1 - 10:
        word = r.randint(2, 6)
        for _ in range(word):
            if x > x1 - 10.5:
                break
            kind = r.random()
            if kind < 0.55:
                el.add('hatch', S((x, by0 + 1.6), (x, by1 - 1.6)))
                x += 1.25
            elif kind < 0.8:
                el.add('hatch', S((x, by1 - 1.6), (x + 0.7, by0 + 1.6), (x + 1.4, by1 - 1.6)))
                x += 2.0
            else:
                el.add('hatch', S((x, by1 - 1.6), (x, by0 + 1.6), (x + 1.1, by0 + 1.6)))
                x += 1.8
        x += 2.4
    windows = []
    for cx in (466, 494, 538, 566):
        windows.append(sash_window(el, cx, 201.5, 10, 13.5, hood='line'))
        windows.append(sash_window(el, cx, 225.5, 10, 12.5))
    win_m = unary_union([w.buffer(1.6) for w in windows])
    el.add('detail', S((x0, 219.5), (x1, 219.5)).difference(win_m), S((x0, 242), (x1, 242)))
    # door
    el.add('fill', R(509.5, 225, 522.5, 242))
    el.add('detail', ring(R(507.6, 223.2, 524.4, 242)), S((506, 220.6), (526, 220.6)), S((506.8, 221.8), (525.2, 221.8)))
    el.add('outline', ring(R(505, 244.6, 527, G)), S((507.4, 242), (507.4, 244.6)), S((524.6, 242), (524.6, 244.6)))
    eave_shadow(el, x0, x1, by1, 3.0, win_m)
    minus = []
    eyebrow(el, 516, 166, 9, 3.2, minus)
    roof_hipped(el, x0 - 6, x1 + 6, eave, 143, 466, 566, minus, hip_in=14)
    return el


def statue():
    """Honterus statue (Harro Magnussen, 1898), after photographs: tall fur cap, long beard, fur-lined
    Schaube over a buttoned gown with a sash, right arm raised and pointing with its wide sleeve hanging,
    the book held at the hip. Dark bronze, modelled with paper highlight lines cut into the ink."""
    el = El('statue', halo=1.8)
    # pedestal: stone die with a profiled cornice and base, bronze slab on top
    el.add('outline', ring(R(612, 244.4, 668, G)), ring(R(617, 240.6, 663, 244.4)))
    el.add('outline', S((624.5, 237), (624.5, 207)), S((655.5, 207), (655.5, 237)))
    el.add('detail', ring(R(621.5, 237, 658.5, 240.6)), S((622.6, 238.8), (657.4, 238.8)))
    corn = Polygon([(620, 207), (620, 204.2), (621.4, 202.4), (658.6, 202.4), (660, 204.2), (660, 207)])
    el.add('outline', ring(corn))
    el.add('detail', S((620, 204.8), (660, 204.8)))
    slab = Polygon([(625.4, 198.6), (656.6, 198.6), (656.6, 200.4), (654.8, 202.4), (627.2, 202.4), (625.4, 200.4)])
    el.add('fill', glazing(slab, [S((625, 200.4), (657, 200.4))], 0.22))
    # inscription panel, double frame
    el.add('detail', ring(R(629.2, 212.4, 650.8, 229.6)))
    el.add('hatch', ring(R(630.8, 214, 649.2, 228)))
    for y, (u0, u1) in ((217.8, (634.2, 645.8)), (221, (633, 647)), (224.2, (635.6, 644.4))):
        el.add('hatch', S((u0, y), (u1, y)))
    el.add('hatch', *plines(R(652.4, 207.6, 655, 236.4), 90, 1.25))
    el.sil.extend([R(612, 198.6, 668, G), corn, slab])

    # figure, drawn in local units: feet at y = 0, cap at y ~ 101, x = 0 on the body axis, y up
    sc = 0.64
    cx0, base = 639.2, 198.6

    def T(pts):
        return [(cx0 + sc * x, base - sc * y) for x, y in pts]

    def P(pts):
        return Polygon(T(pts))

    def L(*pts):
        return LineString(T(pts))

    def zig(p0, p1, amp, period):
        (x0, y0), (x1, y1) = p0, p1
        n = max(2, int(math.hypot(x1 - x0, y1 - y0) / (period / 2)))
        dx, dy = (x1 - x0) / n, (y1 - y0) / n
        ln = math.hypot(dx, dy) or 1
        nx, ny = -dy / ln, dx / ln
        return L(*[(x0 + dx * i + nx * amp * (1 if i % 2 else -1), y0 + dy * i + ny * amp * (1 if i % 2 else -1))
                   for i in range(n + 1)])

    cap = P([(-5.0, 93.0), (-5.7, 98.8), (-4.8, 100.4), (-1.0, 101.0), (3.0, 101.0), (6.0, 100.4), (7.0, 98.8), (6.4, 93.0)])
    face = P([(-4.4, 93.4), (-4.8, 90.6), (-4.2, 87.6), (5.2, 87.6), (5.8, 90.6), (5.6, 93.4)])
    beard = P([(-4.9, 90.2), (-6.3, 87.4), (-6.8, 84.6), (-5.9, 82.0), (-3.4, 80.2), (0.6, 79.2), (4.4, 80.2),
               (6.2, 82.4), (6.7, 85.2), (6.3, 88.2), (5.6, 90.2)])
    coat = P([(-11.5, 82.4), (-6.5, 83.6), (5.0, 83.8), (9.6, 83.6), (14.0, 82.4), (17.6, 79.0), (19.4, 72.5),
              (20.6, 64.0), (20.2, 58.5), (18.6, 55.5), (17.4, 38.0), (17.0, 28.0), (17.2, 16.0), (17.8, 8.6),
              (14.0, 7.4), (8.0, 7.0), (2.0, 6.6), (-4.0, 6.8), (-10.0, 7.4), (-14.6, 8.4), (-14.0, 20.0),
              (-13.4, 34.0), (-12.8, 50.0), (-12.4, 60.0), (-12.6, 66.0), (-12.0, 74.0)])
    arm = P([(-10.0, 83.5), (-15.6, 86.6), (-18.6, 90.0), (-19.4, 92.6), (-19.4, 95.4), (-20.4, 97.0), (-21.6, 97.6),
             (-26.4, 102.2), (-27.6, 101.6), (-23.8, 96.6), (-24.6, 95.2), (-24.8, 93.4),
             (-25.6, 92.4), (-26.6, 90.4), (-27.6, 85.6), (-27.8, 78.0),
             (-26.6, 71.0), (-24.6, 66.4), (-21.0, 64.6), (-17.2, 64.4), (-13.8, 66.0), (-12.6, 66.0),
             (-12.0, 74.0), (-11.5, 82.4)])
    book = P([(5.4, 55.2), (28.6, 56.0), (29.9, 55.0), (29.3, 39.0), (28.0, 39.6), (5.8, 39.0)])
    hand = P([(13.4, 54.6), (14.8, 57.8), (18.6, 58.6), (20.8, 57.0), (20.0, 53.4), (16.2, 52.4)])
    legs = [P([(-7.2, 7.4), (-6.8, 2.8), (-2.6, 2.8), (-2.4, 7.2)]), P([(3.6, 7.2), (4.0, 2.8), (8.2, 2.8), (8.6, 7.4)])]
    shoes = [P([(-10.8, 0), (-10.2, 1.7), (-7.4, 3.2), (-2.4, 3.2), (-1.8, 0)]),
             P([(3.2, 0), (3.6, 3.2), (8.6, 3.2), (12.6, 1.8), (13.2, 0)])]
    fig = unary_union([cap, face, beard, coat, arm, book, hand] + legs + shoes)

    cuts = [
        # cap: lower band, lit flank
        L((-5.0, 94.6), (6.5, 94.6)), L((-3.8, 95.8), (-4.2, 99.2)), L((-5.0, 93.0), (6.4, 93.0)),
        # face: lit cheek, brow
        L((-3.4, 92.4), (-3.7, 89.4)), L((-2.4, 91.6), (-0.6, 91.6)), L((2.0, 91.6), (3.8, 91.6)),
        # beard: strands and its lower edge on the collar
        L((-3.8, 88.4), (-4.6, 84.6), (-3.2, 81.6)), L((-1.4, 87.4), (-1.8, 83.0), (-0.8, 80.6)),
        L((1.6, 87.4), (1.9, 83.4), (1.4, 80.4)), L((4.0, 88.0), (4.7, 84.6), (3.8, 81.4)),
        L((-6.2, 83.2), (-5.0, 81.2), (-3.4, 80.0), (0.6, 79.0), (4.4, 80.0), (6.0, 81.8), (6.6, 83.6)),
        # fur bands down the front: outer edges straight, inner edges and pile ragged
        L((-7.6, 81.0), (-10.6, 8.2)), L((8.6, 81.0), (10.8, 7.8)),
        zig((-3.8, 79.6), (-5.6, 7.4), 0.55, 2.4), zig((4.4, 79.6), (5.8, 7.0), 0.55, 2.4),
        zig((-5.9, 78.0), (-8.0, 10.0), 0.7, 3.2), zig((6.6, 78.0), (8.4, 10.0), 0.7, 3.2),
        # gown: sash and pleats (buttons are added below)
        L((-3.6, 60.8), (4.4, 60.8)), L((-3.6, 58.8), (4.4, 58.8)),
        L((-1.6, 56.6), (-2.4, 8.4)), L((0.6, 56.6), (0.4, 8.0)), L((2.8, 56.6), (3.4, 8.2)),
        # coat: rim light on the left, two folds in the shade
        L((-12.2, 64.2), (-12.7, 50), (-13.4, 30), (-13.6, 10.6)), L((-10.6, 60), (-11.6, 12)),
        L((12.6, 52.0), (13.4, 9.8)), L((15.4, 36.0), (15.8, 10.0)),
        # raised arm: top edge light, fur cuff, sleeve folds and rim light
        L((-11.2, 82.6), (-15.6, 85.4), (-18.2, 88.6)),
        L((-26.0, 92.0), (-19.0, 88.6)), L((-26.6, 89.6), (-19.4, 86.4)), zig((-26.2, 90.8), (-19.2, 87.5), 0.45, 1.6),
        L((-26.6, 86.0), (-26.8, 77.0), (-25.6, 70.6)), L((-23.0, 84.6), (-22.4, 68.4)), L((-19.6, 84.2), (-18.6, 67.2)),
        L((-20.2, 95.6), (-23.4, 95.4)), L((-20.4, 94.0), (-23.8, 93.8)),
        # left arm against the body, wrist fur
        L((15.0, 79.0), (15.8, 70.0), (15.4, 60.0)), L((14.4, 58.6), (19.4, 59.6)),
        # book: cover border, two lines of title, page edge; the hand lies on it
        L((7.0, 53.6), (27.2, 54.4), (26.8, 41.0), (7.2, 40.6), (7.0, 53.6)),
        L((10.0, 49.6), (24.4, 50.0)), L((11.4, 46.4), (23.0, 46.6)), L((12.6, 43.4), (21.4, 43.6)),
        L((29.1, 54.0), (28.6, 40.0)),
        L((13.2, 54.4), (16.2, 52.2), (20.2, 53.2), (21.0, 56.8)),
        # hem over the legs, ankles over the shoes
        L((-7.6, 7.2), (-2.0, 7.0)), L((3.2, 7.0), (9.0, 7.2)), L((-7.6, 3.2), (-2.0, 3.2)), L((3.2, 3.2), (9.0, 3.2)),
    ]
    buttons = [Point(T([(0.4, y)])[0]).buffer(0.34, quad_segs=3) for y in frange(62.6, 78.2, 2.2)]
    el.add('fill', glazing(fig, cuts, 0.3).difference(unary_union(buttons)))
    el.sil.append(fig.buffer(0.6))
    return el


def earc(cx, cy, rx, ry, a0, a1, n=None):
    """Elliptic arc, same conventions as arc()."""
    n = n or max(4, int(abs(a1 - a0) / 12))
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy - ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def rbox(x0, y0, x1, y1, r):
    """Rectangle with rounded corners."""
    return box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=6)


def sign_glyphs(w=8.6, h=13.6, t=2.8):
    """Heavy condensed capitals (as on the real sign) as filled shapes in a w x h box, y down."""
    def bowl_top(y1):
        return unary_union([rbox(0, 0, w, y1, 2.4), box(0, 0, 3, y1)])
    g = {}
    outer = unary_union([rbox(0, 0, w, h, 2.4), box(0, 0, 3, h)])
    notch = Polygon([(w + 0.2, h / 2 - 1.0), (w - 1.1, h / 2), (w + 0.2, h / 2 + 1.0)])
    g['B'] = outer.difference(rbox(t, t * 0.85, w - t, h / 2 - t * 0.4, 0.7)) \
        .difference(rbox(t, h / 2 + t * 0.4, w - t, h - t * 0.85, 0.7)).difference(notch)
    yb = h * 0.56
    leg = Polygon([(w - t - 1.7, yb - 0.6), (w - 1.3, yb - 0.6), (w, h), (w - t - 0.3, h)])
    g['R'] = unary_union([bowl_top(yb), box(0, 0, t, h), leg]).difference(rbox(t, t * 0.85, w - t, yb - t * 0.8, 0.7))
    cxm = w / 2
    outerA = Polygon([(0, h), (cxm - 1.7, 0), (cxm + 1.7, 0), (w, h)])
    inner = Polygon([(t, h), (cxm, t * 1.25), (w - t, h)])
    bar = box(0, h * 0.6, w, h * 0.6 + t * 0.75)
    g['A'] = outerA.difference(inner.difference(bar))
    rx, ry = w / 2 - t / 2, h / 4 - t / 4
    up = earc(w / 2, t / 2 + ry, rx, ry, 18, 270, 16)
    lo = earc(w / 2, h - t / 2 - ry, rx, ry, 90, -162, 16)
    g['S'] = LineString(up + lo[1:]).buffer(t / 2, cap_style=2, join_style=1, quad_segs=6)
    g['O'] = rbox(0, 0, w, h, 3.0).difference(rbox(t, t * 0.85, w - t, h - t * 0.85, 1.2))
    g['V'] = Polygon([(0, 0), (t + 0.2, 0), (w / 2, h - 3.3), (w - t - 0.2, 0), (w, 0), (w / 2 + 1.6, h), (w / 2 - 1.6, h)])
    return g, w


def sign():
    """The BRASOV letters on Tâmpa: heavy condensed capitals in one straight row just under the summit,
    on the town side, as they stand on the mountain."""
    el = El('sign', halo=1.4)
    g, w = sign_glyphs()
    gap = 1.5
    x0 = SIGN_X
    span = 6 * w + 5 * gap
    # one straight row, its tops about five units under the crest at the left end
    base = max(tampa_y(x) for x in frange(x0, x0 + span, 2.0)) + 13.6 + 4.8
    x = x0
    letters = []
    for ch in 'BRASOV':
        shape = g[ch]
        letters.append(affinity.translate(shape, x, base - 13.6))
        x += w + gap
    ink = unary_union(letters)
    el.add('fill', ink)
    el.sil.append(ink.buffer(0.6))
    return el


def tower():
    """West tower of the Black Church: corner buttresses with set-offs, lancets, belfry, clock,
    and the flared two-stage baroque helm with gallery, lanterns, spire and cross (profile as in the 3D hero)."""
    el = El('tower')
    c = 730.0
    x0, x1 = c - 32, c + 32
    top = 98.8
    el.sil.append(R(x0, top, x1, G))
    el.add('outline', S((x0, G), (x0, top)), S((x1, top), (x1, G)))
    feats = []
    # stage 1: narrow lancet
    l1 = lancet(c - 2.9, c + 2.9, 194, 206, 0.9)
    el.add('fill', l1)
    fr = Polygon([(c - 4.6, 207.4)] + lancet_head(c - 4.6, c + 4.6, 194, 0.9) + [(c + 4.6, 207.4)])
    el.add('detail', ring(fr))
    feats.append(fr.buffer(2))
    # stage 3: paired lancets
    for bx in (c - 8.6, c + 8.6):
        o = lancet(bx - 4, bx + 4, 152, 165, 0.85)
        el.add('fill', glazing(o, [S((bx, 166), (bx, 150))], 0.4))
        fr = Polygon([(bx - 5.6, 166.4)] + lancet_head(bx - 5.6, bx + 5.6, 152, 0.85) + [(bx + 5.6, 166.4)])
        el.add('detail', ring(fr))
        feats.append(fr.buffer(2))
    el.add('detail', S((c - 15, 168.2), (c + 15, 168.2)))
    # stage 4: clock
    cy = 120.0
    el.add('detail', ring(Point(c, cy).buffer(11.4, quad_segs=16)))
    el.add('outline', ring(Point(c, cy).buffer(9.6, quad_segs=16)))
    for i in range(12):
        a = math.radians(i * 30)
        r0 = 6.4 if i % 3 == 0 else 7.7
        el.add('detail', S((c + r0 * math.sin(a), cy - r0 * math.cos(a)), (c + 8.8 * math.sin(a), cy - 8.8 * math.cos(a))))
    el.add('outline', S((c, cy), (c + 2.6, cy - 4.8)), S((c, cy), (c - 6.4, cy - 0.6)))
    el.add('fill', Point(c, cy).buffer(1.1, quad_segs=4))
    feats.append(Point(c, cy).buffer(13.5))
    fm = unary_union(feats)
    for y in (212, 176, 138):
        el.add('detail', S((x0, y), (x1, y)).difference(fm), S((x0, y + 2), (x1, y + 2)).difference(fm))
    el.add('detail', S((x0, 240), (x1, 240)))
    # cornice and corbel table
    el.add('outline', ring(R(x0 - 2.6, top - 3.4, x1 + 2.6, top)))
    for cx in frange(x0 + 3.2, x1 - 3.2, 5.8):
        el.add('detail', S(*arc(cx, top + 1.9, 2.1, 180, 0)))
    el.add('detail', S((x0, top + 3.5), (x1, top + 3.5)))
    eave_shadow(el, x0, x1, top + 3.5, 2.6, None)
    # buttresses: front strips at the corners, side buttresses in profile, both stepped at 14 m and 29 m
    for side in (-1, 1):
        edge = x0 if side < 0 else x1
        # front strip
        s0, s1 = (edge, edge + 8.2) if side < 0 else (edge - 8.2, edge)
        el.add('outline', S((s1 if side < 0 else s0, G), (s1 if side < 0 else s0, 196)))
        el.add('outline', S((s0, 196), (s0 + 1.4, 192), (s1 - 1.4, 192), (s1, 196)))
        el.add('outline', S((s1 if side < 0 else s0, 192), (s1 if side < 0 else s0, 136)))
        el.add('outline', S((s0, 136), (s0 + 1.6, 131), (s1 - 1.6, 131), (s1, 136)))
        el.add('detail', S((s0, 194.4), (s1, 194.4)), S((s0, 134), (s1, 134)))
        if side > 0:
            el.add('hatch', *plines(R(s1 - 2.8, 196.6, s1 - 0.6, 239.6), 90, 1.15))
            el.add('hatch', *plines(R(s1 - 2.4, 136.6, s1 - 0.6, 191.4), 90, 1.15))
        # side buttress in profile
        p1, p2 = 9.4, 5.0
        if side < 0:
            prof = [(edge, G), (edge - p1, G), (edge - p1, 196), (edge - p2, 188), (edge - p2, 136), (edge, 127)]
        else:
            prof = [(edge, G), (edge + p1, G), (edge + p1, 196), (edge + p2, 188), (edge + p2, 136), (edge, 127)]
        el.add('outline', S(*prof[1:]))
        poly = Polygon(prof)
        el.sil.append(poly)
        if side > 0:
            el.add('hatch', *plines(poly.buffer(-0.7), 90, 1.25))
        else:
            el.add('hatch', *hlines(poly.buffer(-0.7), [200, 214, 228, 242, 150, 164, 178]))
    # helm: (height above ground in m, half-width in m) as in the 3D model, mapped to the frieze
    def Y(h):
        return top - (h - 37.3) * 3.45

    def X(w):
        return w * 32 / 5.05
    lower = []
    for i in range(13):
        t = i / 12
        h = 37.6 + (44 - 37.6) * t
        w = 3.2 + (5.9 - 3.2) * (1 - t) ** 2.1
        lower.append((X(w), Y(h)))
    roof1 = Polygon([(c - w, y) for w, y in lower] + [(c + w, y) for w, y in reversed(lower)])
    el.add('outline', ring(roof1))
    el.add('hatch', *hlines(roof1.buffer(-0.8), ys_graded(Y(44), Y(37.6), 1.9, 3.0)))
    el.add('hatch', *plines(roof1.intersection(R(c + X(1.6), 0, c + 60, 200)).buffer(-0.8), 60, 1.6))
    el.sil.append(roof1)
    # gallery slab, lantern, balustrade
    slab = R(c - X(3.55), Y(44.7), c + X(3.55), Y(44))
    el.add('outline', ring(slab))
    lan = R(c - X(2.75), Y(47.4), c + X(2.75), Y(44.7))
    el.add('outline', S((c - X(2.75), Y(44.7)), (c - X(2.75), Y(47.4))), S((c + X(2.75), Y(47.4)), (c + X(2.75), Y(44.7))))
    for ox in (-9.2, 0, 9.2):
        o = round_arch(c + ox - 2, c + ox + 2, Y(46.6), Y(44.7))
        el.add('fill', o)
    rail = Y(45.7)
    el.add('detail', S((c - X(3.55) + 0.6, rail), (c + X(3.55) - 0.6, rail)))
    for px in frange(c - X(3.55) + 1.6, c + X(3.55) - 1.4, 2.7):
        el.add('detail', S((px, rail), (px, Y(44.7))))
    el.add('hatch', *plines(R(c + X(1.9), Y(47.4) + 0.7, c + X(2.75) - 0.6, rail - 0.8), 90, 1.1))
    cor = R(c - X(3.05), Y(47.4) - 1.6, c + X(3.05), Y(47.4))
    el.add('outline', ring(cor))
    el.sil.extend([slab, lan, cor])
    # upper bell roof
    bell = []
    for i in range(11):
        t = i / 10
        h = 47.4 + (52.6 - 47.4) * t
        w = 1.35 + (2.85 - 1.35) * (1 - t) ** 1.5 - 0.25 * math.sin(math.pi * t)
        bell.append((X(w), Y(h) - 1.6 * (1 - t)))
    roof2 = Polygon([(c - w, y) for w, y in bell] + [(c + w, y) for w, y in reversed(bell)])
    el.add('outline', ring(roof2))
    el.add('hatch', *hlines(roof2.buffer(-0.8), ys_graded(Y(52.6), Y(47.4) - 1.6, 1.8, 2.6)))
    el.add('hatch', *plines(roof2.intersection(R(c + X(0.8), 0, c + 40, 200)).buffer(-0.7), 70, 1.5))
    el.sil.append(roof2)
    # small lantern, cap, spire, cross
    sl = R(c - X(1.15), Y(54.9), c + X(1.15), Y(52.6))
    el.add('outline', S((c - X(1.15), Y(52.6)), (c - X(1.15), Y(54.9))), S((c + X(1.15), Y(54.9)), (c + X(1.15), Y(52.6))))
    el.add('fill', round_arch(c - 1.6, c + 1.6, Y(54.4), Y(52.6) - 1))
    cap = Polygon([(c - X(1.35), Y(54.9)), (c - X(0.85), Y(56.5)), (c + X(0.85), Y(56.5)), (c + X(1.35), Y(54.9))])
    el.add('outline', ring(cap))
    spire = Polygon([(c - X(0.85), Y(56.5)), (c, Y(63.4)), (c + X(0.85), Y(56.5))])
    el.add('outline', S((c - X(0.85), Y(56.5)), (c, Y(63.4)), (c + X(0.85), Y(56.5))))
    el.add('hatch', *plines(spire.intersection(R(c + 0.6, 0, c + 20, 200)).buffer(-0.5), 90, 1.2))
    el.add('fill', Point(c, Y(62.2)).buffer(1.35, quad_segs=6))
    el.add('outline', S((c, Y(63.4)), (c, Y(65.6))), S((c - 2.4, Y(64.7)), (c + 2.4, Y(64.7))))
    el.sil.extend([sl, cap, spire, R(c - 3, Y(65.6), c + 3, Y(63))])
    return el


def church():
    """Nave and choir of the Black Church, south side: buttresses with pinnacles, traceried lancets, portal."""
    el = El('church')
    nx0, nx1, choir_end = 762, 1094, 1262
    ne, ce = 170, 176          # eaves: nave, choir
    nr, cr = 104, 113          # ridges
    # walls
    wall_n = R(nx0, ne, nx1, G)
    wall_c = R(nx1, ce, choir_end, G)
    el.sil.extend([wall_n, wall_c])
    el.add('outline', S((nx1, ne + 4), (nx1, ce)))
    el.add('outline', S((choir_end, ce + 3), (choir_end, G)))
    # eaves bands
    el.add('outline', S((nx0, ne), (nx1 + 3, ne)), S((nx1 - 2, ce), (choir_end + 4, ce)))
    el.add('detail', S((nx0, ne + 3.6), (nx1, ne + 3.6)), S((nx1, ce + 3.2), (choir_end, ce + 3.2)))
    el.add('detail', S((nx0, 240), (choir_end, 240)))
    # bays
    nb = [777 + 63.4 * i for i in range(1, 6)]      # nave buttresses (last one at the choir arch)
    cb = [1150, 1206]                               # choir buttresses
    ab = 1243                                       # apse buttress, foreshortened
    feats = []
    pin_m = []

    def buttress(bx, w, eave, tall=True, narrow=False):
        hw = w / 2
        steps = [(G, 206, hw), (203, 182, hw - 1.5), (179, eave + 4, hw - 2.6)]
        for (yb, yt, h) in steps:
            el.add('outline', S((bx - h, yb), (bx - h, yt)), S((bx + h, yt), (bx + h, yb)))
            el.add('outline', S((bx - h, yt), (bx - h + 1.5, yt - 3), (bx + h - 1.5, yt - 3), (bx + h, yt)))
            el.add('hatch', *plines(R(bx + h - 2.7, yt + 0.5, bx + h - 0.7, yb - 0.5), 90, 1.15))
            feats.append(R(bx - h, yt - 3, bx + h, yb))
        # pinnacle: shaft, gablets, spire, finial
        h = hw - 3.4
        top_shaft = eave - 14
        spire_top = top_shaft - (17 if tall else 13)
        el.add('outline', S((bx - h, eave + 1), (bx - h, top_shaft)), S((bx + h, top_shaft), (bx + h, eave + 1)))
        el.add('outline', S((bx - h - 1.2, top_shaft), (bx, top_shaft - 5), (bx + h + 1.2, top_shaft)))
        el.add('outline', S((bx - h + 0.4, top_shaft - 1.6), (bx, spire_top), (bx + h - 0.4, top_shaft - 1.6)))
        el.add('hatch', *plines(Polygon([(bx + 0.4, spire_top + 2), (bx + h - 0.8, top_shaft - 2), (bx + 0.4, top_shaft - 2)]), 90, 1.1))
        el.add('detail', S((bx - h, top_shaft + 4.5), (bx + h, top_shaft + 4.5)))
        el.add('outline', S((bx, spire_top), (bx, spire_top - 3.4)))
        el.add('fill', Point(bx, spire_top - 4.2).buffer(1.0, quad_segs=4))
        p = Polygon([(bx - h - 1.2, eave + 4), (bx - h - 1.2, top_shaft), (bx, spire_top - 6), (bx + h + 1.2, top_shaft), (bx + h + 1.2, eave + 4)])
        pin_m.append(p.buffer(1.6))
        el.sil.append(p)

    for bx in nb:
        buttress(bx, 15, ne)
    for bx in cb:
        buttress(bx, 14, ce)
    # apse buttress: foreshortened, no pinnacle
    for (yb, yt, h) in [(G, 206, 4.2), (203, ce + 3, 3.2)]:
        el.add('outline', S((ab - h, yb), (ab - h, yt)), S((ab + h, yt), (ab + h, yb)))
        el.add('outline', S((ab - h, yt), (ab - h + 1, yt - 2.6), (ab + h - 1, yt - 2.6), (ab + h, yt)))
        el.add('hatch', *plines(R(ab + h - 2.2, yt + 0.5, ab + h - 0.5, yb - 0.5), 90, 1.1))
        feats.append(R(ab - h, yt - 2.6, ab + h, yb))

    def church_window(cx, w, ys, yb, k=0.85, lights=2):
        x0, x1 = cx - w / 2, cx + w / 2
        glass = lancet(x0, x1, ys, yb, k)
        bars = []
        if lights == 2:
            bars += [S((cx, yb + 1), (cx, ys + 1)), S(*lancet_head(x0, cx, ys + 1, 1.0)), S(*lancet_head(cx, x1, ys + 1, 1.0))]
            apex = ys - math.sqrt(max(0, (k * w) ** 2 - (k * w - w / 2) ** 2))
            rr = w * 0.15
            bars.append(ring(Point(cx, (ys + apex) / 2 + 1.2).buffer(rr, quad_segs=6)))
        bars.append(S((x0 - 1, (ys + yb) / 2 + 3), (x1 + 1, (ys + yb) / 2 + 3)))
        el.add('fill', glazing(glass, bars, 0.45))
        fr = Polygon([(x0 - 2.2, yb + 2)] + lancet_head(x0 - 2.2, x1 + 2.2, ys, k) + [(x1 + 2.2, yb + 2)])
        el.add('detail', ring(fr))
        el.add('detail', S((x0 - 3.6, yb + 2), (x1 + 3.6, yb + 2)), S((x0 - 3.2, yb + 3.4), (x1 + 3.2, yb + 3.4)))
        feats.append(fr.buffer(1.6))

    bays_n = [777] + nb
    for i in range(5):
        cx = (bays_n[i] + bays_n[i + 1]) / 2
        if i == 1:
            continue
        church_window(cx, 23, 199, 229)
    bays_c = [nb[-1]] + cb + [ab]
    for i in range(3):
        cx = (bays_c[i] + bays_c[i + 1]) / 2
        w = 22 if i < 2 else 15
        church_window(cx, w, 201, 229, 0.85, 2 if i < 2 else 1)
    # last facet, turned away
    church_window(1253.2, 7.2, 206, 229, 0.9, 1)
    el.add('hatch', *plines(R(ab + 5, ce + 5, choir_end - 0.8, 239), 90, 2.2, unary_union(feats)))

    # south portal with a gable
    pc = (bays_n[1] + bays_n[2]) / 2
    door = lancet(pc - 8, pc + 8, 227, G, 0.85)
    el.add('fill', door)
    for k, d in enumerate((2.4, 4.8)):
        el.add('detail', S(*([(pc - 8 - d, G)] + lancet_head(pc - 8 - d, pc + 8 + d, 227, 0.85) + [(pc + 8 + d, G)])))
    el.add('outline', S((pc - 17, 213), (pc, 189), (pc + 17, 213)))
    el.add('detail', S((pc - 13.5, 211.4), (pc, 192.6), (pc + 13.5, 211.4)))
    for s in (-1, 1):
        x = pc + s * 15.2
        el.add('outline', S((x - 2, G), (x - 2, 206)), S((x + 2, 206), (x + 2, G)),
               S((x - 2.6, 206), (x, 199.5), (x + 2.6, 206)))
        el.add('hatch', S((x + 1, 205), (x + 1, 247)))
    el.add('outline', S((pc, 189), (pc, 185.2)))
    el.add('fill', Point(pc, 184.4).buffer(1.0, quad_segs=4))
    el.add('fill', Point(pc, 202.8).buffer(2.4, quad_segs=6))
    el.add('detail', ring(Point(pc, 202.8).buffer(3.6, quad_segs=8)))
    feats.append(Polygon([(pc - 19, G), (pc - 19, 212), (pc, 186), (pc + 19, 212), (pc + 19, G)]).buffer(1.4))

    # ashlar courses on the walls, broken around the features
    fm = unary_union(feats)
    r = random.Random(23)
    walls = unary_union([R(nx0 + 8, ne + 5, nx1, 239), R(nx1, ce + 5, ab - 5, 239)]).difference(fm)
    for y in frange(ne + 10, 236, 7.2):
        x = nx0 + 8 + r.uniform(0, 8)
        while x < ab:
            L = r.uniform(6, 18)
            el.add('hatch', S((x, y), (x + L, y)).intersection(walls))
            x += L + r.uniform(5, 13)
    eave_shadow(el, nx0, nx1, ne + 3.6, 3.0, fm)
    eave_shadow(el, nx1, choir_end, ce + 3.2, 3.0, fm)

    # roofs
    pin = unary_union(pin_m)
    nave_roof = Polygon([(nx0, ne), (nx0, nr), (nx1 - 4, nr), (nx1 + 6, cr), (nx1 - 2, cr), (nx1 - 2, ne)])
    choir_roof = Polygon([(nx1 - 2, ce), (nx1 - 2, cr), (1204, cr), (choir_end + 4, ce)])
    el.sil.extend([nave_roof, choir_roof])
    el.add('outline', S((nx0, nr), (nx1 - 4, nr), (nx1 + 6, cr)), S((nx1 + 6, cr), (1204, cr), (choir_end + 4, ce)))
    el.add('detail', S((nx0, nr + 2.4), (nx1 - 5, nr + 2.4)), S((nx1 + 7, cr + 2.2), (1203, cr + 2.2)))
    eyes = []
    # roof eyes in two staggered rows
    for i, x in enumerate(frange(812, 1066, 63.4)):
        eyebrow(el, x, 152, 7.5, 2.6, eyes)
    for i, x in enumerate(frange(843.7, 1040, 63.4)):
        eyebrow(el, x, 129, 6.0, 2.2, eyes)
    for x in (1122, 1178):
        eyebrow(el, x, 156, 7.0, 2.5, eyes)
    m = unary_union(eyes + [pin])
    el.add('hatch', *hlines(nave_roof.buffer(-0.7).difference(R(nx0, nr - 1, nx1 + 10, nr + 3.4)),
                            ys_graded(nr + 1.5, ne, 2.2, 3.3), m))
    apse = Polygon([(1204, cr), (choir_end + 4, ce), (1196, ce)])
    choir_front = choir_roof.difference(R(nx1 - 3, cr - 1, 1206, cr + 3.2)).difference(apse).difference(nave_roof.buffer(0.8))
    el.add('hatch', *hlines(choir_front.buffer(-0.7), ys_graded(cr + 1.5, ce, 2.2, 3.3), m))
    el.add('detail', S((1204, cr), (1196, ce)))
    ang = math.degrees(math.atan2(ce - cr, choir_end + 4 - 1204))
    el.add('hatch', *plines(apse.buffer(-0.8), ang, 1.9, m))
    el.add('hatch', *hlines(apse.buffer(-0.8), ys_graded(cr + 1.5, ce, 2.2, 3.3), m))
    return el


def townhouses():
    """Old-town houses: steep tiled roofs with 'eyes', one baroque gable, gateway arches."""
    el = El('houses')
    houses = [
        # x0, x1, eave, ridge, floors, axes, kind
        (1298, 1372, 198, 154, 2, 3, 'gate'),
        (1372, 1446, 176, 136, 3, 3, 'gable'),
        (1446, 1514, 194, 150, 2, 3, 'door'),
        (1514, 1584, 180, 140, 3, 3, 'shop'),
        (1584, 1652, 190, 150, 2, 3, 'door'),
        (1652, 1728, 174, 134, 3, 3, 'door'),
        (1728, 1802, 182, 140, 3, 3, 'gable'),
        (1802, 1872, 196, 152, 2, 3, 'gate'),
        (1872, 1946, 184, 144, 3, 3, 'shop'),
        (1946, 2012, 194, 152, 2, 3, 'door'),
    ]
    for (x0, x1, eave, ridge, floors, axes, kind) in houses:
        el.sil.append(R(x0, eave, x1, G))
        el.add('outline', S((x0, G), (x0, eave)), S((x1, eave), (x1, G)))
        el.add('outline', S((x0 - 2, eave), (x1 + 2, eave)))
        el.add('detail', S((x0 - 1.4, eave + 2.4), (x1 + 1.4, eave + 2.4)))
        el.add('detail', S((x0, 242), (x1, 242)))
        fl_h = (G - 6 - eave - 4) / floors
        win = []
        pitch = (x1 - x0) / axes
        for f in range(floors):
            ft = eave + 4 + f * fl_h
            if f < floors - 1:
                for i in range(axes):
                    cx = x0 + pitch * (i + 0.5)
                    hood = 'line' if f == floors - 2 else None
                    win.append(sash_window(el, cx, ft + 5.2, 9.5, fl_h - 11.5, hood=hood))
                el.add('detail', S((x0, ft + fl_h), (x1, ft + fl_h)).difference(unary_union([w.buffer(1.4) for w in win]) if win else Polygon()))
        # ground floor
        gt = eave + 4 + (floors - 1) * fl_h
        cx = (x0 + x1) / 2
        ax = [x0 + pitch * (i + 0.5) for i in range(axes)]
        if kind == 'gate':
            g = round_arch(cx - 10, cx + 10, gt + 12, G)
            el.add('fill', g)
            el.add('detail', S(*([(cx - 12.4, G)] + arc(cx, gt + 12, 12.4, 180, 0) + [(cx + 12.4, G)])))
            el.add('fill', Polygon([(cx - 1.2, gt + 0.6), (cx + 1.2, gt + 0.6), (cx + 1.6, gt + 2.6), (cx - 1.6, gt + 2.6)]))
            for x in (ax[0], ax[-1]):
                win.append(sash_window(el, x, gt + 6, 9, 12))
        elif kind == 'shop':
            for x in (ax[0], ax[-1]):
                o = round_arch(x - 7, x + 7, gt + 11, 242)
                el.add('fill', glazing(o, [S((x, gt + 2), (x, 243))], 0.45))
                el.add('detail', S(*([(x - 8.8, 242)] + arc(x, gt + 11, 8.8, 180, 0) + [(x + 8.8, 242)])))
            el.add('fill', R(cx - 4.5, gt + 9, cx + 4.5, G))
            el.add('detail', ring(R(cx - 6.2, gt + 7.4, cx + 6.2, G)))
        else:
            dx = ax[len(ax) // 2] if axes % 2 else ax[-1]
            el.add('fill', R(dx - 5, gt + 8, dx + 5, G))
            el.add('detail', ring(R(dx - 6.8, gt + 6.2, dx + 6.8, G)), S((dx - 8.4, gt + 4.4), (dx + 8.4, gt + 4.4)))
            for x in ax:
                if abs(x - dx) > 1:
                    win.append(sash_window(el, x, gt + 6, 9, 12))
        wm = unary_union([w.buffer(1.4) for w in win]) if win else None
        eave_shadow(el, x0, x1, eave + 2.4, 3.0, wm)
        # roof
        minus = []
        if kind == 'gable':
            # baroque gable in two stages: concave shoulders, a ledge, concave volutes, segmental pediment
            gx = cx
            e = eave
            L1 = arc(x0 + 2, e - 13, 13, 270, 360, 1.2)                       # (x0+2,e) → (x0+15,e-13)
            L2 = arc(x0 + 15, e - 27, 11, 270, 360, 1.2)                      # (x0+15,e-16) → (x0+26,e-27)
            ped = arc(gx, e - 27 + 15, 21.5, 180 - math.degrees(math.acos((gx - (x0 + 24)) / 21.5)),
                      math.degrees(math.acos((gx - (x0 + 24)) / 21.5)), 1.2)
            left = L1 + [(x0 + 12.4, e - 13), (x0 + 12.4, e - 14.8), (x0 + 15, e - 16)] + L2[1:] \
                + [(x0 + 24, e - 27)]
            pts = left + ped + [(2 * gx - p[0], p[1]) for p in reversed(left)]
            gable = Polygon(pts)
            el.sil.append(gable)
            el.add('outline', S(*pts))
            el.add('detail', S((x0 + 13.6, e - 14.8), (x1 - 13.6, e - 14.8)), S((x0 + 23, e - 27), (x1 - 23, e - 27)))
            for sx in (x0 + 14.2, x1 - 14.2):
                el.add('fill', Point(sx, e - 12).buffer(1.3, quad_segs=5))
            win.append(sash_window(el, gx, e - 11.6, 8, 9.6, sill=False))
            el.add('detail', ring(Point(gx, e - 21.4).buffer(3.4, quad_segs=8)))
            el.add('fill', Point(gx, e - 21.4).buffer(2.1, quad_segs=8))
            apex = min(p[1] for p in ped)
            el.add('outline', S((gx, apex), (gx, apex - 2.4)))
            el.add('fill', Point(gx, apex - 3.6).buffer(1.3, quad_segs=5))
            # roof behind the gable shows at the shoulders
            roof = Polygon([(x0, eave - 1), (x0 + 9, ridge), (x1 - 9, ridge), (x1, eave - 1)])
            el.sil.append(roof)
            vis = roof.difference(gable.buffer(1.2))
            el.add('outline', S((x0 + 1, eave - 1), (x0 + 9, ridge), (x1 - 9, ridge), (x1, eave - 1)).difference(gable.buffer(1.2)))
            el.add('hatch', *hlines(vis.buffer(-0.7), ys_graded(ridge, eave, 2.2, 3.2)))
            el.add('hatch', *plines(vis.buffer(-0.7).intersection(R(cx, ridge, x1, eave)), 60, 2.0))
        else:
            roof = Polygon([(x0 - 2, eave), (x0 + 5, ridge), (x1 - 5, ridge), (x1 + 2, eave)])
            el.sil.append(roof)
            el.add('outline', S((x0 - 2, eave), (x0 + 5, ridge), (x1 - 5, ridge), (x1 + 2, eave)))
            n_eyes = 2 if (x1 - x0) > 70 else 1
            for k in range(n_eyes):
                ex = x0 + (x1 - x0) * (k + 1) / (n_eyes + 1)
                eyebrow(el, ex, (eave + ridge) / 2 + 2, 7.0, 2.5, minus)
            el.add('hatch', *hlines(roof.buffer(-0.7), ys_graded(ridge, eave, 2.2, 3.2), unary_union(minus) if minus else None))
            el.add('hatch', *plines(Polygon([(x1 + 2, eave), (x1 - 5, ridge), (x1 - 9, ridge), (x1 - 2, eave)]).buffer(-0.6), 90 - math.degrees(math.atan2(7, eave - ridge)), 1.5))
    return el


# ───────────────────────────── mountains ─────────────────────────────
#
# Tâmpa as it stands over the old town, after a view from the town (profile, landmarks and proportions):
# a steep, rounded west flank; the long summit plateau with the relay mast and the cable-car top station,
# the straight cleared strip of the cable car running down the face; the summit knoll with the BRASOV
# letters on its bare rock; a short drop to the east, a forested shoulder, then the long east slope.
# The ridge of the Postăvarul massif shows faintly behind the east slope.
#
# Engraving: the forested skyline is a row of small crowns; the woods under it are rows of crown scallops
# laid along the contours (tight under the crest, wider lower down), clumped like real forest and set by
# the light: dense on the east-facing slopes and in the ravines, thinning to nothing on the lit west flank.
# The profiles are hand-set points through a Catmull-Rom spline; y must stay below YTOP (the frame's top).

TAMPA = [(-414, 128), (-300, 104), (-190, 78), (-90, 52), (0, 31), (90, 13), (180, -1), (270, -11),
         (360, -18), (450, -22), (530, -24), (600, -25.5), (680, -26.5), (760, -27.5), (830, -29.5),
         (880, -33), (915, -36.5), (950, -38.5), (985, -39), (1018, -37.5), (1048, -32), (1080, -22),
         (1112, -11), (1145, -3.5), (1178, 0), (1212, 1.5), (1248, 3.5), (1290, 9), (1350, 20), (1430, 34),
         (1530, 50), (1640, 65), (1760, 79), (1880, 90), (2014, 99)]
FAR = [(1080, 12), (1180, 4), (1280, -4), (1370, -9), (1440, -13), (1500, -12), (1570, -6), (1640, 2),
       (1720, 4), (1800, 9), (1900, 17), (2014, 24)]

MAST_X = 563.0     # relay mast on the plateau, the cable-car top station just east of it
CUT_X = 578.0      # the cable car's cleared strip runs straight down from the station
ROCK = (868.0, 952.0)  # bare rock around the BRASOV letters on the summit knoll

_LINES = {}
_XS = np.arange(-420.0, 2020.5, 0.5)


def spline(ctrl, n=10):
    def cr(p0, p1, p2, p3, t):
        return tuple(0.5 * ((2 * p1[i]) + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t * t
                            + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t ** 3) for i in range(2))
    pts = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    out = []
    for i in range(1, len(pts) - 2):
        for k in range(n):
            out.append(cr(pts[i - 1], pts[i], pts[i + 1], pts[i + 2], k / n))
    out.append(ctrl[-1])
    return LineString(out)


def crest(name):
    if name not in _LINES:
        _LINES[name] = spline({'tampa': TAMPA, 'far': FAR}[name])
    return _LINES[name]


def profile(name):
    """The crest sampled every half unit (both profiles are functions of x)."""
    key = name + ':arr'
    if key not in _LINES:
        c = np.array(crest(name).coords)
        _LINES[key] = np.interp(_XS, c[:, 0], c[:, 1])
    return _LINES[key]


def y_on(line, x):
    g = line.intersection(S((x, YTOP - 50), (x, 400)))
    if g.is_empty:
        return None
    return min(pp.coords[0][1] for pp in (g.geoms if hasattr(g, 'geoms') else [g]))


def tampa_y(x):
    return float(np.interp(x, _XS, profile('tampa')))


def smooth(arr, half):
    """Moving average over ±half units (the lower contours lose the crest's small bumps)."""
    n = max(1, int(half / 0.5))
    k = np.ones(2 * n + 1) / (2 * n + 1)
    pad = np.pad(arr, n, mode='edge')
    return np.convolve(pad, k, mode='valid')


def mass(line):
    """Everything under a crest, down to the ground."""
    c = list(line.coords)
    return Polygon(c + [(c[-1][0], G), (c[0][0], G)])


def value_noise(seed, cell):
    """Smooth 2-D noise in [0, 1] (bilinear over a hashed lattice): the clumping of the woods."""
    r = random.Random(seed)
    table = [r.random() for _ in range(4096)]

    def h(i, j):
        return table[(i * 73856093 ^ j * 19349663) & 4095]

    def n(x, y):
        fx, fy = x / cell, y / cell
        i, j = math.floor(fx), math.floor(fy)
        u, v = fx - i, fy - j
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        a = h(i, j) * (1 - u) + h(i + 1, j) * u
        b = h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u
        return a * (1 - v) + b * v
    return n


# ravines: (x at the crest, x at the foot, y of the foot, depth of shade east of the line)
RAVINES = [(-160, -130, 150, 0.35), (60, 92, 140, 0.4), (232, 262, 150, 0.45), (402, 420, 150, 0.4),
           (812, 800, 150, 0.35), (1030, 1068, 160, 0.55), (1170, 1192, 160, 0.5), (1312, 1340, 160, 0.45),
           (1512, 1540, 160, 0.4), (1746, 1770, 160, 0.4)]


def ravine_x(rv, y):
    xt, xb, yb, _ = rv
    yt = tampa_y(xt)
    t = min(1.0, max(0.0, (y - yt) / (yb - yt)))
    # a gentle S: the ravine leans east as it runs down, the way water cuts a convex slope
    return xt + (xb - xt) * (3 * t * t - 2 * t * t * t) + 3.0 * math.sin(t * math.pi)


def skyline(r):
    """The forested crest: a run of small crowns, broken by the bare rock and the top station."""
    out = []
    x = XMIN - 14
    seg = []
    while x < XMAX + 14:
        if ROCK[0] - 2 < x < ROCK[1] + 2:
            w = r.uniform(2.2, 4.2)
            seg += [(x, tampa_y(x)), (x + w * 0.35, tampa_y(x + w * 0.35) - r.uniform(0.3, 1.3))]
            x += w
            continue
        if MAST_X - 8 < x < CUT_X + 9:
            seg.append((x, tampa_y(x)))
            x += 1.5
            continue
        w = r.uniform(3.4, 6.2)
        h = r.uniform(0.9, 2.0) * (0.75 if x < 200 else 1.0)
        y0, y1 = tampa_y(x), tampa_y(x + w)
        ym = (y0 + y1) / 2
        seg += [(x, y0), (x + w * 0.16, ym - h * 0.72), (x + w * 0.5, ym - h), (x + w * 0.84, ym - h * 0.72)]
        x += w
    seg.append((x, tampa_y(x)))
    out.append(LineString(seg))
    return out


def sign_base():
    """Baseline of the BRASOV letters (as set by sign())."""
    span = 6 * 8.6 + 5 * 1.5
    return max(tampa_y(x) for x in frange(SIGN_X, SIGN_X + span, 2.0)) + 13.6 + 4.8


def rock():
    """The bare summit rock the letters stand on: a rough ledge under them, short cliff strokes hanging from
    it, and a clearing around them that the woods keep out of."""
    r = random.Random(77)
    x0, x1 = ROCK
    yb = sign_base() + 2.2
    ledge = []
    x = x0
    while x <= x1:
        t = (x - x0) / (x1 - x0)
        sag = 3.2 * math.sin(math.pi * t)
        ledge.append((x, yb + sag + r.uniform(-0.9, 0.9)))
        x += r.uniform(2.6, 4.6)
    strokes = [LineString(ledge)]
    # the shaded east end of the rock: a few short diagonal strokes under the ledge
    for (ax, ay), (bx, by) in zip(ledge[:-1], ledge[1:]):
        t = ((ax + bx) / 2 - x0) / (x1 - x0)
        if t > 0.62:
            sx, sy = (ax + bx) / 2, (ay + by) / 2 + 1.6
            strokes.append(S((sx, sy), (sx + 2.2, sy + 2.6 + 2.5 * t)))
    top = [(x, tampa_y(x)) for x in frange(x1 + 4, x0 - 4, -2.0)]
    clearing = Polygon([(x0 - 4, yb - 2)] + [(px, py + 3.5) for px, py in ledge] + [(x1 + 4, yb - 2)] + top).buffer(1.0)
    return clearing, strokes


def mast():
    """The relay mast (tapering lattice, aerials) and the cable-car top station on the plateau."""
    out = []
    base = tampa_y(MAST_X) + 1.5
    top = base - 24
    hw0, hw1 = 2.6, 0.75
    L = (MAST_X - hw0, base)
    Rb = (MAST_X + hw0, base)
    out += [S(L, (MAST_X - hw1, top)), S(Rb, (MAST_X + hw1, top))]
    ys = [base - 5.5, base - 11.5, base - 17, base - 22]
    prev = (base, hw0)
    for y in ys:
        f = (base - y) / (base - top)
        hw = hw0 + (hw1 - hw0) * f
        out.append(S((MAST_X - hw, y), (MAST_X + hw, y)))
        out.append(S((MAST_X - prev[1], prev[0]), (MAST_X + hw, y)))
        prev = (y, hw)
    out.append(S((MAST_X, top), (MAST_X, top - 6.5)))
    out.append(S((MAST_X - 2.4, top + 2.2), (MAST_X + 2.4, top + 2.2)))
    # top station: a low house with a pitched roof straddling the head of the cable
    sx0, sx1 = CUT_X - 5.5, CUT_X + 7.5
    sb = tampa_y(CUT_X) + 2.5
    out.append(S((sx0, sb), (sx0, sb - 5.2), (sx1, sb - 5.2), (sx1, sb)))
    out.append(S((sx0 - 1.2, sb - 5.2), (sx0 + 2.5, sb - 8.6), (sx1 - 2.5, sb - 8.6), (sx1 + 1.2, sb - 5.2)))
    sil = unary_union([Polygon([L, (MAST_X - hw1, top), (MAST_X + hw1, top), Rb]),
                       R(sx0 - 1.2, sb - 8.6, sx1 + 1.2, sb + 6)])
    return out, sil


def cable_cut():
    """The cleared strip straight down the face: its edges, solid near the top and breaking up below,
    the cable and its pylons."""
    yt = tampa_y(CUT_X) + 3
    yb = 190.0
    out = []
    for ex in (CUT_X - 2.6, CUT_X + 2.6):
        y = yt + 2
        on, n = True, 0
        while y < yb:
            run = 40.0 if n == 0 else max(4.0, 14.0 - n * 1.5)
            gap = 0 if n == 0 else 3.0 + n * 0.6
            out.append(S((ex, y), (ex, min(yb, y + run))))
            y += run + gap
            n += 1
    out.append(S((CUT_X + 0.6, yt), (CUT_X + 0.6, yb)))
    for y in frange(yt + 30, yb, 34):
        out.append(S((CUT_X - 1.4, y), (CUT_X + 2.2, y)))
    strip = R(CUT_X - 4.4, yt - 4, CUT_X + 4.4, yb)
    return out, strip


def woods(keep_out, r):
    """Rows of crown scallops along the contours, set by the light and clumped by noise."""
    base = profile('tampa')
    ex = smooth(base, 40)                      # broad landform: the slope that faces the light or not
    slope = np.gradient(ex, _XS)              # dy/dx > 0: falling to the east, facing away from the light
    noise = value_noise(911, 21.0)
    fine = value_noise(313, 5.0)
    out = []
    k = 0
    d = 3.2
    while True:
        k += 1
        d = 3.0 * k + 0.055 * k * k
        row_y = smooth(base, 2 + 1.6 * k) + d
        if np.nanmin(row_y) > 178:
            break
        cw = 3.4 + 0.035 * k                  # crowns grow a little toward the foot
        dep = 1.05 + 0.012 * k
        x = XMIN - 10 + r.uniform(0, cw)
        chain = []
        while x < XMAX + 10:
            i = int(round((x - _XS[0]) / 0.5))
            i = min(max(i, 0), len(_XS) - 1)
            y = row_y[i] + 0.5 * math.sin(x / 19 + k * 1.3)
            on = False
            if y < 182:
                m = slope[i]
                light = math.tanh(m * 5.0)                       # -1 lit west flank … +1 shaded east slope
                s = 0.5 + 0.42 * light
                for rv in RAVINES:
                    rx = ravine_x(rv, y)
                    dx = x - rx
                    if -4 < dx < 44 and y > tampa_y(rv[0]) + 3:
                        s += rv[3] * math.exp(-max(dx, 0) / 17.0) * (1 if dx > 0 else 0.5)
                s += 0.3 * math.exp(-d / 18.0)                    # the crest band always carries detail
                if ROCK[0] - 10 < x < ROCK[1] + 30:
                    s += 0.25 * math.exp(-max(0.0, y - sign_base()) / 30.0)  # woods close in under the rock
                s *= 0.72 + 0.28 * math.exp(-max(0.0, d - 30) / 70.0)
                p = max(0.0, min(1.0, (s - 0.16) * 1.35))
                on = p > 0.8 * noise(x, y * 1.7) + 0.2 * fine(x, y)
                if on and keep_out.contains(Point(x, y)):
                    on = False
            if on:
                xl, xr = x - cw / 2, x + cw / 2
                if chain and abs(chain[-1][0] - xl) > 0.01:
                    out.append(LineString(chain))
                    chain = []
                if not chain:
                    chain.append((xl, y))
                chain += [(x - cw * 0.22, y + dep * 0.85), (x + cw * 0.22, y + dep * 0.85), (xr, y)]
            else:
                if len(chain) > 4 or (len(chain) == 4 and r.random() < 0.25):
                    out.append(LineString(chain))
                chain = []
            x += cw * r.uniform(0.98, 1.02) if not on else cw
        if len(chain) > 1:
            out.append(LineString(chain))
    return out


def far_range(r):
    """The Postăvarul ridge behind the east slope: crest and a few faint contour strokes."""
    far = crest('far')
    tm = mass(crest('tampa'))
    out = [far.difference(tm.buffer(1.5))]
    arr = profile('far')
    for k in range(1, 5):
        d = 4.5 * k + 0.6 * k * k
        seg = []
        for x in frange(1090, XMAX + 10, 2.0):
            i = int(round((x - _XS[0]) / 0.5))
            if i >= len(arr) or x < 1080:
                continue
            y = arr[i] + d
            on = r.random() < 0.82 - 0.14 * k and (x - 1440) / 220 > -1.4 + 0.25 * k
            if on:
                seg.append((x, y))
            elif len(seg) > 1:
                out.append(LineString(seg).difference(tm.buffer(1.5)))
                seg = []
            else:
                seg = []
        if len(seg) > 1:
            out.append(LineString(seg).difference(tm.buffer(1.5)))
    return out


def mountains():
    """Tâmpa and the far ridge, per layer: 'ridge' (crest, ravines, rock, mast, cable), 'woods', 'far'."""
    r = random.Random(1235)
    rock_poly, rock_strokes = rock()
    mast_strokes, mast_sil = mast()
    cut_strokes, strip = cable_cut()
    keep_out = unary_union([rock_poly.buffer(1.2), strip, mast_sil.buffer(1.5)])
    ridge = [g.difference(mast_sil) for g in skyline(r) + rock_strokes + cut_strokes]
    ridge += mast_strokes
    woods_ = woods(keep_out, random.Random(4242))
    tm = mass(crest('tampa'))
    woods_ = [g.intersection(tm.buffer(-0.8)) for g in woods_]
    return {
        'ridge': [g for g in ridge if not g.is_empty],
        'woods': [g for g in woods_ if not g.is_empty],
        'far': [g for g in far_range(random.Random(52)) if not g.is_empty],
    }


# ───────────────────────────── assemble ─────────────────────────────

def ground():
    el = El('ground')
    el.add('outline', S((XMIN - 6, G), (XMAX + 6, G)))
    # pavement edge
    el.add('detail', S((XMIN - 6, 252.6), (XMAX + 6, 252.6)))
    return el


def build():
    # front to back
    els = [
        ground(),
        tree(54, 84, 82, seed=4, trunk_w=6.2),
        tree(-168, 98, 70, seed=21, trunk_w=5.6),
        tree(1283, 136, 54, seed=9, trunk_w=4.8),
        statue(),
        wall_and_gate(),
        school(),
        prima_schola(),
        tower(),
        church(),
        townhouses(),
        left_house(),
        sign(),
    ]
    occ = Polygon()
    out = {k: [] for k in LAYERS}
    for el in els:
        for k in LAYERS:
            for g in el.L[k]:
                if not occ.is_empty:
                    g = g.difference(occ)
                if not g.is_empty:
                    out[k].append(g)
        s = el.silhouette()
        if not s.is_empty:
            occ = unary_union([occ, s.buffer(el.halo, join_style=2)])
    behind = occ.buffer(1.2)
    for layer, gs in mountains().items():
        for g in gs:
            g = g.difference(behind)
            if not g.is_empty:
                out[layer].append(g)
    return out


def f(v):
    s = f'{v:.1f}'
    if s.endswith('.0'):
        s = s[:-2]
    if s == '-0':
        s = '0'
    return s


def to_d(geoms, fill=False):
    parts = []

    def emit_line(coords, closed=False):
        coords = list(coords)
        if len(coords) < 2:
            return
        pts = []
        for x, y in coords:
            p = (f(x), f(y))
            if not pts or pts[-1] != p:
                pts.append(p)
        if len(pts) < 2:
            return
        if closed and pts[0] == pts[-1]:
            pts = pts[:-1]
            parts.append('M' + ' '.join(f'{a} {b}' for a, b in pts[:1]) + 'L' + ' '.join(f'{a} {b}' for a, b in pts[1:]) + 'Z')
        else:
            parts.append('M' + f'{pts[0][0]} {pts[0][1]}' + 'L' + ' '.join(f'{a} {b}' for a, b in pts[1:]))

    def walk(g):
        t = g.geom_type
        if t == 'LineString':
            emit_line(g.coords, closed=g.is_ring)
        elif t == 'LinearRing':
            emit_line(g.coords, closed=True)
        elif t == 'Polygon':
            if g.area < 0.15:
                return
            g = orient(g, 1.0)
            emit_line(g.exterior.coords, closed=True)
            for i in g.interiors:
                emit_line(i.coords, closed=True)
        elif t in ('MultiLineString', 'MultiPolygon', 'GeometryCollection'):
            for h in g.geoms:
                walk(h)
        elif t == 'Point':
            pass

    for g in geoms:
        if not fill and g.geom_type in ('Polygon', 'MultiPolygon'):
            g = g.boundary
        g = g.simplify(0.09)
        walk(g)
    return ''.join(parts)


CONSTS = {'outline': 'OUTLINE', 'detail': 'DETAIL', 'hatch': 'HATCH', 'ridge': 'RIDGE', 'woods': 'WOODS', 'far': 'FAR',
          'fill': 'FILL'}


def preview_svg(d, ink='#0b1b4d'):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{XMIN:g} {YTOP:g} {XMAX - XMIN:g} {H - YTOP:g}" '
            f'preserveAspectRatio="xMidYMax slice" fill="none" stroke="{ink}" stroke-linecap="round" '
            f'stroke-linejoin="round"><path d="{d["far"]}" stroke-width=".6" opacity=".4"/>'
            f'<path d="{d["woods"]}" stroke-width=".55" opacity=".62"/>'
            f'<path d="{d["ridge"]}" stroke-width=".85" opacity=".7"/>'
            f'<path d="{d["hatch"]}" stroke-width=".6"/><path d="{d["detail"]}" stroke-width=".95"/>'
            f'<path d="{d["outline"]}" stroke-width="1.5"/><path d="{d["fill"]}" fill="{ink}" stroke="none"/></svg>\n')


if __name__ == '__main__':
    import argparse
    import os
    import re
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
    ap = argparse.ArgumentParser(description='Draw the Honterushof frieze.')
    ap.add_argument('--astro', default=os.path.join(root, 'src/components/svg/CourtyardElevation.astro'),
                    help='component whose path constants are rewritten')
    ap.add_argument('--preview', help='also write a standalone SVG here')
    ap.add_argument('--no-astro', action='store_true', help='do not touch the component')
    args = ap.parse_args()
    out = build()
    d = {k: to_d(out[k], fill=(k == 'fill')) for k in LAYERS}
    if not args.no_astro:
        with open(args.astro, encoding='utf-8', newline='') as fh:
            src = fh.read()
        for k, name in CONSTS.items():
            pat = re.compile(r"const %s =\s*'[^']*';" % name)
            if not pat.search(src):
                raise SystemExit(f'{args.astro}: const {name} not found')
            src = pat.sub(lambda m: f"const {name} = '{d[k]}';", src)
        with open(args.astro, 'w', encoding='utf-8', newline='') as fh:
            fh.write(src)  # keeps the file's own line endings
        print(os.path.relpath(args.astro, root), f'{len(src) / 1024:.1f} KB')
    if args.preview:
        open(args.preview, 'w').write(preview_svg(d))
        print(args.preview)
    print('then: node scripts/brand/build-frieze.mjs')
