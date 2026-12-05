#!/usr/bin/env python3
"""
Honterus seal — raster forensics for the vector build (step 1 of 2; step 2 is build-logo.mjs).

Reads docs/assets/logo-original.png (the official 1254 px emblem) and writes, next to this file:

  logo-measure.json        ring-fitted affine (original px → ideal 1000-unit circle) and the
                           measured ink box of every roman legend glyph (angle + radius)
  crest-source-bw.png      woodcut crest, 6× upscaled, ink-preserving threshold
  crest-silhouette.png     filled outer silhouette of the crest (paper backing on dark surfaces)
  fraktur-source-bw.png    „Johannes Honterus” blackletter run, 6× upscaled, same method

Why each step:
  * The raster is not a true circle (scanner/export distortion, ≈ 1.2 % vertical squash, centre
    4 px off the canvas middle). An ellipse is fitted to the outer ring edge at 180 angles and
    inverted, so traced artwork and constructed geometry share one exact coordinate system.
  * Threshold: instead of a fixed grey level (which thickens black hatching), the level is chosen
    so the black area of the upscaled bitmap equals the ink coverage of the source. Line weights
    of the woodcut are preserved.
  * Smoothing: a light Gaussian before and after the bicubic upscale removes JPEG ringing so
    potrace sees smooth edges rather than 8×8 block noise.

Requires: Python 3.10+, numpy, Pillow.   Usage: python3 scripts/brand/trace-prep.py
"""
import json
import math
import os
from collections import deque

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', '..', 'docs', 'assets', 'logo-original.png')
SCALE = 6
R_OUT = 480  # outer ring radius in viewBox units

rgb = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float32)
L = rgb.mean(2)
H, W = L.shape


# ---------------------------------------------------------------- 1. ring fit
def sample(x, y):
    x0, y0 = int(x), int(y)
    fx, fy = x - x0, y - y0
    return (L[y0, x0] * (1 - fx) * (1 - fy) + L[y0, x0 + 1] * fx * (1 - fy)
            + L[y0 + 1, x0] * (1 - fx) * fy + L[y0 + 1, x0 + 1] * fx * fy)


def outer_edge(cx, cy, deg):
    t = math.radians(deg)
    rs = np.arange(500, 640, 0.25)
    v = np.array([sample(cx + r * math.cos(t), cy - r * math.sin(t))
                  if 0 <= cx + r * math.cos(t) < W - 1 and 0 <= cy - r * math.sin(t) < H - 1 else 255.0
                  for r in rs])
    i = np.nonzero(v < 128)[0][-1]
    return rs[i] + 0.25 * (128 - v[i]) / (v[i + 1] - v[i] + 1e-9)


cx0, cy0 = W / 2, H / 2
pts = []
for deg in np.arange(0, 360, 2):
    r = outer_edge(cx0, cy0, deg)
    t = math.radians(deg)
    pts.append((cx0 + r * math.cos(t), cy0 - r * math.sin(t)))
pts = np.array(pts)
x, y = pts[:, 0], pts[:, 1]
A, B, C, D, E = np.linalg.lstsq(np.stack([x * x, x * y, y * y, x, y], 1), np.ones(len(x)), rcond=None)[0]
c = np.linalg.solve([[2 * A, B], [B, 2 * C]], [-D, -E])
F = 1 - (A * c[0] ** 2 + B * c[0] * c[1] + C * c[1] ** 2 + D * c[0] + E * c[1])
w, V = np.linalg.eigh(np.array([[A, B / 2], [B / 2, C]]) / F)
S = (V @ np.diag(np.sqrt(w)) @ V.T) * R_OUT  # original px offset → viewBox units
print('ring centre', c.round(2), 'semi-axes', (1 / np.sqrt(w)).round(2))

yy, xx = np.mgrid[0:H, 0:W]
qx = S[0, 0] * (xx - c[0]) + S[0, 1] * (yy - c[1])
qy = S[1, 0] * (xx - c[0]) + S[1, 1] * (yy - c[1])
RAD = np.hypot(qx, qy)
ANG = (np.degrees(np.arctan2(-qy, qx)) + 360) % 360


# ---------------------------------------------------------------- helpers
def components(binary):
    lab = np.zeros(binary.shape, np.int32)
    n = 0
    for sy, sx in zip(*np.nonzero(binary)):
        if lab[sy, sx]:
            continue
        n += 1
        q = deque([(sy, sx)])
        lab[sy, sx] = n
        while q:
            py, px = q.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = py + dy, px + dx
                    if 0 <= ny < H and 0 <= nx < W and binary[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = n
                        q.append((ny, nx))
    return lab, n


def bitmap(name, mask, box, close=0.0):
    """Masked crop → smoothed 6× upscale → ink-preserving threshold → PNG for potrace."""
    x0, y0, x1, y1 = box
    g = np.where(mask, L, 255)
    g = np.clip((g - 20) / (245 - 20) * 255, 0, 255)[y0:y1, x0:x1]
    ink = float((1 - g / 255).mean())
    gi = Image.fromarray(g.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.45))
    up = gi.resize(((x1 - x0) * SCALE, (y1 - y0) * SCALE), Image.BICUBIC)
    u = np.asarray(up.filter(ImageFilter.GaussianBlur(SCALE * 0.35))).astype(np.float32)
    t = float(np.quantile(u, ink))
    bw = u <= t
    if close:  # morphological closing: seals 1 px JPEG cracks inside solid blackletter strokes
        k = int(close * SCALE) | 1
        bi = Image.fromarray((bw * 255).astype(np.uint8))
        bw = np.asarray(bi.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k))) > 127
    Image.fromarray(np.where(bw, 0, 255).astype(np.uint8)).save(os.path.join(HERE, name))
    print(f'{name}: threshold {t:.1f}, ink {ink:.3f}, {bw.shape[1]}×{bw.shape[0]}')
    return bw


# ---------------------------------------------------------------- 2. crest
CREST_BOX = (330, 260, 935, 985)
crest_bw = bitmap('crest-source-bw.png', RAD < 297, CREST_BOX)

# silhouette: close gaps generously, flood the exterior, keep everything else
small = Image.fromarray(np.where(crest_bw, 255, 0).astype(np.uint8)).resize(
    (crest_bw.shape[1] // 3, crest_bw.shape[0] // 3), Image.BILINEAR)
closed = small.point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))
padded = Image.new('L', (closed.width + 2, closed.height + 2), 0)
padded.paste(closed, (1, 1))
from PIL import ImageDraw  # noqa: E402
ImageDraw.floodfill(padded, (0, 0), 128)
sil = np.asarray(padded)[1:-1, 1:-1] != 128
Image.fromarray(np.where(sil, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2)).resize(
    (crest_bw.shape[1], crest_bw.shape[0]), Image.BICUBIC).point(lambda v: 0 if v < 128 else 255).save(
    os.path.join(HERE, 'crest-silhouette.png'))

# ---------------------------------------------------------------- 3. legend glyphs
legend = (L < 140) & (RAD > 300) & (RAD < 425)
lab, n = components(legend)
comps = []
for i in range(1, n + 1):
    sel = lab == i
    if sel.sum() < 30:
        continue
    a = ANG[sel]
    if a.max() - a.min() > 180:
        a = np.where(a > 180, a - 360, a)
    comps.append(dict(a0=float(a.min()), a1=float(a.max()), r0=float(RAD[sel].min()),
                      r1=float(RAD[sel].max()), n=int(sel.sum()), mask=sel))

FRAK = (34.5, 140.5)
frak_mask = np.zeros_like(legend)
for k in comps:
    m = ((k['a0'] + k['a1']) / 2) % 360
    if FRAK[0] < m < FRAK[1]:
        frak_mask |= k['mask']
frak_mask = np.asarray(Image.fromarray((frak_mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
bitmap('fraktur-source-bw.png', frak_mask, (240, 90, 1060, 470))

def glyphs(lo, hi, reverse):
    sel = []
    for k in comps:
        m = ((k['a0'] + k['a1']) / 2) % 360
        if lo <= m <= hi and (k['n'] >= 150 or (k['r1'] - k['r0'] < 6 and k['a1'] - k['a0'] > 1.2)):
            sel.append(k)
    sel.sort(key=lambda k: (k['a0'] + k['a1']) / 2 % 360, reverse=reverse)
    return [{key: round(k[key], 3) for key in ('a0', 'a1', 'r0', 'r1')} for k in sel]

runs = {
    # upper legend reads clockwise (angle decreasing); lower legend counter-clockwise
    'colegiul': {'text': 'Colegiul Național', 'glyphs': glyphs(140.5, 205, True)},
    'national': {'text': '-Naționalkolleg', 'glyphs': [
        *glyphs(0, 35, True), *glyphs(335, 360, True)]},
    'city': {'text': 'Brașov*Kronstadt', 'glyphs': glyphs(240, 310, False)},
}
# angles of the right-hand run cross 0°; normalise to a continuous range
for gl in runs['national']['glyphs']:
    if gl['a0'] > 180:
        gl['a0'] -= 360
        gl['a1'] -= 360
for k, v in runs.items():
    print(k, len(v['glyphs']), 'glyphs for', len(v['text'].replace(' ', '')), 'characters')

json.dump({
    'source': 'docs/assets/logo-original.png',
    'scale': SCALE,
    'centre': [round(float(c[0]), 4), round(float(c[1]), 4)],
    'S': [[round(float(v), 6) for v in row] for row in S],
    'crestBox': CREST_BOX,
    'frakturBox': [240, 90, 1060, 470],
    'runs': runs,
}, open(os.path.join(HERE, 'logo-measure.json'), 'w'), indent=1)
