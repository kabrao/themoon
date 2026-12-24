"""
The one set of surfaces every craft is made from: painted hull, windows, foil, solar cells, moss, planks.

Everything is drawn as a height map first (panel seams, bolts, vents, pipes, folds in foil), at twice the
size, and the colour, dirt, roughness and light follow from it. Three pictures come out, all the same layout:

  color   what it's painted with (small hollows already darker)
  relief  RG: which way the surface leans, B: how rough that gets when seen from far away
  finish  R: gives light (windows, lamps), G: roughness, B: metal

  python atlas.py <out folder>        (~1 minute)
"""
import json
import sys

import numpy as np
from PIL import Image

N = 2048          # atlas size
S = 2             # drawn at this many times the size
PER_UNIT = 512    # texels for one unit of craft (a craft is 2 units across)

rs = np.random.default_rng(7)


def lin(hexa):
    c = np.array([int(hexa[i:i + 2], 16) for i in (1, 3, 5)], float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


WHITE, PEARL, GREY, STEEL, COAL, INK = (lin(h) for h in ('#d9d3c7', '#bdb9b0', '#8f9092', '#63666b', '#34363a', '#17181b'))
GOLD, COPPER, SILVER, CELL = (lin(h) for h in ('#f3c678', '#a06a44', '#c9c8c4', '#1b2f6b'))
WARM = lin('#ffc98a')


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(w, h, size, seed, beta=1.0):
    """soft noise that repeats at the edges, about `size` px wide lumps, mean 0, spread 1"""
    r = np.random.default_rng(seed)
    f = np.fft.rfft2(r.standard_normal((h, w)))
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None]
    k = np.hypot(fx, fy) * size
    n = np.fft.irfft2(f / (1 + k ** 2) ** beta, (h, w))
    return ((n - n.mean()) / n.std()).astype(np.float32)


def blur(a, r):
    """soft blur that repeats at the edges"""
    f = np.fft.rfft2(a)
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(f * np.exp(-2 * (np.pi * r) ** 2 * (fx ** 2 + fy ** 2)), a.shape).astype(np.float32)


class Sheet:
    """one patch of surface; every measure is in atlas texels"""

    def __init__(self, w, h, paint, rough=0.55, metal=0.0):
        self.w, self.h = w, h
        W, H = w * S, h * S
        self.z = np.zeros((H, W), np.float32)
        self.c = np.ones((H, W, 3), np.float32) * np.asarray(paint, np.float32)
        self.r = np.full((H, W), rough, np.float32)
        self.m = np.full((H, W), metal, np.float32)
        self.e = np.zeros((H, W), np.float32)

    def win(self, x0, y0, x1, y1, pad=4):
        X0, Y0 = max(0, int((x0 - pad) * S)), max(0, int((y0 - pad) * S))
        X1, Y1 = min(self.w * S, int((x1 + pad) * S) + 1), min(self.h * S, int((y1 + pad) * S) + 1)
        X0, Y0 = min(X0, self.w * S), min(Y0, self.h * S)
        X1, Y1 = max(X1, X0), max(Y1, Y0)
        sl = (slice(Y0, Y1), slice(X0, X1))
        y, x = np.mgrid[Y0:Y1, X0:X1].astype(np.float32)
        return sl, (x + 0.5) / S, (y + 0.5) / S

    def rect(self, x0, y0, x1, y1, r=0.0, pad=4):
        """how far each texel is inside a rounded rectangle (negative = inside)"""
        sl, x, y = self.win(x0, y0, x1, y1, pad)
        qx = np.abs(x - (x0 + x1) / 2) - (x1 - x0) / 2 + r
        qy = np.abs(y - (y0 + y1) / 2) - (y1 - y0) / 2 + r
        return sl, np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r

    def round(self, cx, cy, r, pad=4):
        sl, x, y = self.win(cx - r, cy - r, cx + r, cy + r, pad)
        return sl, np.hypot(x - cx, y - cy) - r

    def lift(self, at, up, edge=1.2):
        sl, d = at
        self.z[sl] += up * (1 - smooth(-edge, 0.3, d))

    def cut(self, at, width=1.4, deep=1.1):
        """a seam along the outline"""
        sl, d = at
        self.z[sl] -= deep * (1 - smooth(width * 0.25, width, np.abs(d)))

    def paint(self, at, color=None, mul=None, rough=None, metal=None, glow=None, keep=0.0):
        sl, d = at
        k = (1 - smooth(-0.6, 0.6, d)) * (1 - keep)
        if color is not None:
            self.c[sl] += (np.asarray(color, np.float32) - self.c[sl]) * k[..., None]
        if mul is not None:
            self.c[sl] *= 1 + (np.asarray(mul, np.float32) - 1) * k[..., None]
        if rough is not None:
            self.r[sl] += (rough - self.r[sl]) * k
        if metal is not None:
            self.m[sl] += (metal - self.m[sl]) * k
        if glow is not None:
            self.e[sl] += (glow - self.e[sl]) * k

    def bolt(self, x, y, r=1.5, up=0.9):
        sl, d = self.round(x, y, r, 2)
        self.z[sl] += up * np.sqrt(np.clip(1 - ((d + r) / r) ** 2, 0, 1)) - 0.5 * np.exp(-((d - 0.7) / 0.6) ** 2)
        k = 1 - smooth(-0.6, 0.5, d)
        self.m[sl] = np.maximum(self.m[sl], k * 0.5)
        self.r[sl] += (0.38 - self.r[sl]) * k

    def bolts(self, x0, y0, x1, y1, step=16, inset=5, r=1.4):
        for x in np.arange(x0 + inset, x1 - inset + 0.1, max(6, (x1 - x0 - 2 * inset) / max(1, round((x1 - x0 - 2 * inset) / step)))):
            self.bolt(x, y0 + inset, r)
            self.bolt(x, y1 - inset, r)
        n = max(1, round((y1 - y0 - 2 * inset) / step))
        for i in range(1, n):
            y = y0 + inset + (y1 - y0 - 2 * inset) * i / n
            self.bolt(x0 + inset, y, r)
            self.bolt(x1 - inset, y, r)

    def pipe(self, pts, r=2.5, color=None, metal=None, rough=0.4, up=1.0):
        """a pipe lying on the surface"""
        pts = np.asarray(pts, float)
        lo, hi = pts.min(0) - r, pts.max(0) + r
        sl, x, y = self.win(lo[0], lo[1], hi[0], hi[1])
        d = np.full(x.shape, 1e9, np.float32)
        for a, b in zip(pts[:-1], pts[1:]):
            v = b - a
            t = np.clip(((x - a[0]) * v[0] + (y - a[1]) * v[1]) / max(1e-6, v @ v), 0, 1)
            d = np.minimum(d, np.hypot(x - a[0] - t * v[0], y - a[1] - t * v[1]))
        self.z[sl] = np.maximum(self.z[sl], self.z[sl] * 0 + (np.sqrt(np.clip(r * r - d * d, 0, None)) * up + self.z[sl] * (d < r)))
        self.paint((sl, d - r), color, rough=rough, metal=metal)

    def vent(self, x0, y0, x1, y1, step=6):
        self.cut(self.rect(x0, y0, x1, y1, 2), 1.6, 1.2)
        sl, d = self.rect(x0, y0, x1, y1, 2, 0)
        _, _, y = self.win(x0, y0, x1, y1, 0)
        f = ((y - y0) / step) % 1
        k = 1 - smooth(-2.5, -1.5, d)
        self.z[sl] += k * (f * 2.4 - 2.2)
        self.c[sl] *= 1 - (0.62 * k * smooth(0.55, 0.0, f))[..., None]

    def dome(self, cx, cy, r, up):
        sl, d = self.round(cx, cy, r)
        self.z[sl] += up * np.sqrt(np.clip(1 - ((d + r) / r) ** 2, 0, 1))

    # ---- finishing

    def weather(self, seed, dirt=0.5, mottle=0.03):
        W, H = self.w * S, self.h * S
        n = noise(W, H, 60 * S, seed)
        fine = noise(W, H, 5 * S, seed + 1)
        self.c *= (1 + mottle * n + mottle * 0.4 * fine)[..., None]
        self.r = np.clip(self.r + 0.035 * noise(W, H, 26 * S, seed + 2) + 0.012 * fine, 0.06, 1)
        # grime sits in the hollows and just beside things that stick out; edges are rubbed a little brighter
        low = self.z - blur(self.z, 3.2 * S)
        wide = self.z - blur(self.z, 10 * S)
        hollow = np.clip(-low * 0.42, 0, 1) + np.clip(-wide * 0.1, 0, 0.35)
        shade = np.exp(-hollow * 1.5)
        warm = np.stack([shade ** (1.0 - 0.12 * dirt), shade, shade ** (1 + 0.22 * dirt)], -1)
        self.c *= np.where(self.e[..., None] > 0.05, 1, warm)
        rub = np.clip(low * 0.5 - 0.25, 0, 0.5) * np.clip(0.6 + 0.5 * n, 0, 1.4)
        self.c *= (1 + 0.16 * rub)[..., None]
        self.r = np.clip(self.r + 0.1 * np.clip(hollow, 0, 1) - 0.1 * rub, 0.06, 1)

    def out(self):
        """to plain texels: colour, lean, roughness"""
        def half(a):
            return a.reshape(self.h, S, self.w, S, -1).mean((1, 3))
        zx = (np.roll(self.z, -1, 1) - np.roll(self.z, 1, 1)) * S / 2
        zy = (np.roll(self.z, -1, 0) - np.roll(self.z, 1, 0)) * S / 2
        if not getattr(self, 'loops', True):
            zx[:, 0] = zx[:, -1] = 0
        zy[0] = zy[-1] = 0
        n = 1 / np.sqrt(1 + zx ** 2 + zy ** 2)
        nx, ny = -zx * n, -zy * n
        mx, my = half(nx)[..., 0], half(ny)[..., 0]
        spread = half(nx ** 2 + ny ** 2)[..., 0]  # second moment, for distance roughness
        col = np.clip(half(self.c), 0, 1)
        srgb = np.where(col <= 0.0031308, col * 12.92, 1.055 * col ** (1 / 2.4) - 0.055)
        return (srgb,
                np.stack([mx * 0.5 + 0.5, my * 0.5 + 0.5, np.sqrt(np.clip(spread, 0, 1))], -1),
                np.stack([half(self.e)[..., 0], half(self.r)[..., 0], half(self.m)[..., 0]], -1))


# ---------------------------------------------------------------- the surfaces

def hull_big():
    """painted panels, 8 across (each 256 wide), no two alike"""
    s = Sheet(2048, 256, WHITE, 0.52)
    for i in range(8):
        x = i * 256
        cuts = [[0, 88, 256], [0, 168, 256], [0, 64, 160, 256], [0, 128, 256]][rs.integers(4)]
        for a, b in zip(cuts[:-1], cuts[1:]):
            cols = [[0, 256], [0, 128, 256], [0, 96, 256], [0, 160, 256], [0, 64, 256]][rs.integers(5)]
            for p, q in zip(cols[:-1], cols[1:]):
                at = s.rect(x + p, a, x + q, b, 3)
                s.cut(at, 1.7, 1.5)
                tone = rs.choice([1.0, 1.0, 1.03, 0.95, 0.9, 0.84])
                s.paint(at, mul=[tone, tone * 0.997, tone * 0.99], rough=float(rs.uniform(0.44, 0.62)))
                s.lift(s.rect(x + p + 1.5, a + 1.5, x + q - 1.5, b - 1.5, 3), float(rs.choice([0, 0, 0.7])), 2)
                s.bolts(x + p, a, x + q, b, 21, 6)
                w, h = q - p, b - a
                kind = rs.integers(9)
                cx, cy = x + (p + q) / 2, (a + b) / 2
                if kind == 0 and w > 90 and h > 60:      # a door
                    at = s.rect(cx - 24, cy - 22, cx + 24, cy + 22, 9)
                    s.lift(at, 1.6, 2)
                    s.cut(at, 1.6, 1.6)
                    s.paint(at, PEARL, rough=0.48)
                    s.pipe([(cx - 8, cy + 12), (cx + 8, cy + 12)], 1.7, STEEL, 0.5)
                elif kind == 1 and w > 60 and h > 60:    # louvres
                    s.paint(s.rect(cx - 22, cy - 18, cx + 22, cy + 18, 3), GREY)
                    s.vent(cx - 20, cy - 16, cx + 20, cy + 16)
                elif kind == 2:                           # a round cover
                    at = s.round(cx, cy, min(w, h) * 0.2)
                    s.lift(at, 1.8, 2.4)
                    s.cut(at, 1.6, 1.3)
                    s.paint(at, PEARL)
                    for k in range(8):
                        s.bolt(cx + np.cos(k * np.pi / 4) * min(w, h) * 0.15, cy + np.sin(k * np.pi / 4) * min(w, h) * 0.15, 1.2)
                elif kind == 3 and w > 90:               # a handrail
                    for hx in (cx - 30, cx + 30):
                        s.lift(s.rect(hx - 3, cy - 4, hx + 3, cy + 4, 1), 2, 1)
                    s.pipe([(cx - 32, cy), (cx + 32, cy)], 1.7, GOLD * 0.75, 0.2, 0.45)
                elif kind == 4 and h > 80:                # two pipes going up
                    for o in (-5, 3):
                        s.pipe([(cx + o, a + 8), (cx + o, b - 8)], 2.0, PEARL, 0.3)
                    for k in range(int(h // 40)):
                        s.lift(s.rect(cx - 10, a + 20 + k * 40, cx + 9, a + 26 + k * 40, 1), 2.6, 1)
                elif kind == 5 and w > 60:
                    at = s.rect(cx - 13, cy - 9, cx + 13, cy + 9, 2)
                    s.lift(at, 3, 1.6)
                    s.paint(at, STEEL, rough=0.5)
    for y in (0, 256):
        at = s.rect(-20, y - 6, 2068, y + 6)
        s.lift(at, 1.6, 1.4)
        s.paint(at, PEARL, rough=0.45, metal=0.25)
    s.weather(11, 0.7)
    return s


def hull_small():
    """busier and greyer: boxes, cable trays, blankets"""
    s = Sheet(2048, 192, PEARL, 0.55)
    x = 0
    while x < 2048:
        w = int(rs.choice([64, 64, 128, 128]))
        if x + w > 2048:
            w = 2048 - x
        rows = [[0, 192], [0, 96, 192], [0, 64, 192], [0, 128, 192]][rs.integers(4)]
        for a, b in zip(rows[:-1], rows[1:]):
            at = s.rect(x, a, x + w, b, 3)
            s.cut(at, 1.8, 1.6)
            tone = rs.choice([1.0, 1.08, 0.86, 0.7, 0.55])
            s.paint(at, mul=[tone, tone, tone * 1.01], rough=float(rs.uniform(0.42, 0.66)))
            s.bolts(x, a, x + w, b, 18, 5, 1.2)
            kind = rs.integers(6)
            cx, cy = x + w / 2, (a + b) / 2
            if kind == 0:
                k = (w - 20) / 2
                for j in range(int(rs.integers(2, 4))):
                    bx, by = cx + rs.uniform(-k * 0.5, k * 0.5), cy + rs.uniform(-20, 20)
                    bw, bh = rs.uniform(8, 18), rs.uniform(6, 14)
                    at = s.rect(bx - bw, by - bh, bx + bw, by + bh, 2)
                    s.lift(at, float(rs.uniform(2, 5)), 1.6)
                    s.paint(at, [WHITE, GREY, STEEL, GOLD * 0.8][rs.integers(4)], rough=0.5)
            elif kind == 1:
                s.vent(x + 12, a + 14, x + w - 12, b - 14, 7)
            elif kind == 2:
                n = noise(w * S, (b - a - 16) * S, 26 * S, 100 + x + a, 1.6) * 2.2
                sl = (slice((a + 8) * S, (b - 8) * S), slice(x * S, (x + w) * S))
                s.z[sl] += n * 0.8
                s.c[sl] *= 1.05
            elif kind == 3:
                s.dome(cx, cy, min(w, b - a) * 0.3, 7)
                s.cut(s.round(cx, cy, min(w, b - a) * 0.3), 1.6, 1.5)
        x += w
    for y, r in ((58, 2.6), (65, 2.0), (71, 1.6), (134, 2.4)):
        s.pipe([(-10, y), (2058, y)], r, [WHITE, STEEL, GOLD * 0.6, PEARL][int(r * 10) % 4], 0.25, 0.42)
    for i in range(32):
        s.lift(s.rect(i * 64 + 29, 53, i * 64 + 35, 76, 1), 3.4, 1.2)
        s.lift(s.rect(i * 64 + 10, 129, i * 64 + 15, 139, 1), 3.0, 1.2)
    s.weather(23, 0.9)
    return s


def windows(big):
    """32 windows in a row (64 apart); behind each one a different little room"""
    s = Sheet(2048, 96, WHITE if not big else GREY, 0.5)
    r = np.random.default_rng(5 if big else 3)
    for y in (0, 96):
        at = s.rect(-20, y - 5, 2068, y + 5)
        s.lift(at, 1.5, 1.4)
        s.paint(at, PEARL, metal=0.25)
    hw, hh, rad = (27, 30, 7) if big else (15, 21, 9)
    for i in range(32):
        cx, cy = i * 64 + 32, 48
        if not big:
            s.cut(s.rect(i * 64, 5, i * 64 + 64, 91, 2), 1.4, 1.1)
            t = r.choice([1, 1, 0.95, 0.88])
            s.paint(s.rect(i * 64, 5, i * 64 + 64, 91, 2), mul=[t, t, t])
        if i % 8 == 5 and not big:                       # one in eight is a cover, not a window
            at = s.rect(cx - 16, cy - 20, cx + 16, cy + 20, 4)
            s.lift(at, 1.6, 2)
            s.bolts(cx - 16, cy - 20, cx + 16, cy + 20, 12, 4, 1.2)
            s.paint(at, GREY)
            continue
        rim = s.rect(cx - hw - 5, cy - hh - 5, cx + hw + 5, cy + hh + 5, rad + 4)
        s.lift(rim, 2.4, 2.2)
        s.paint(rim, STEEL if big else PEARL, rough=0.4, metal=0.35)
        at = s.rect(cx - hw, cy - hh, cx + hw, cy + hh, rad)
        s.lift(at, -3.4, 1.0)
        sl, d = at
        _, x, y = s.win(cx - hw, cy - hh, cx + hw, cy + hh)
        u, v = (x - cx) / hw, (y - cy) / hh
        # a lamp up on the ceiling, light falling off down the walls, a few dark shapes of things in the room
        lamp = 0.5 + 0.75 * np.exp(-((u - r.uniform(-0.5, 0.5)) ** 2 * 1.2 + (v + 0.75) ** 2 * 1.5))
        room = lamp * (1 - 0.25 * smooth(-0.2, 1, v))
        for _ in range(3 if big else 2):
            bx, bw, top = r.uniform(-0.8, 0.8), r.uniform(0.15, 0.4), r.uniform(0.15, 0.6)
            room *= 1 - 0.5 * (np.abs(u - bx) < bw) * smooth(top - 0.04, top + 0.04, v)
        if r.random() < 0.35:                            # someone standing there
            px = r.uniform(-0.5, 0.5)
            a = hw / hh
            body = np.minimum(np.hypot((u - px) * a, v - 0.02) - 0.17, np.maximum(np.abs(u - px) * a - 0.27, 0.24 - v))
            room *= 1 - 0.68 * (1 - smooth(-0.03, 0.04, body))
        if r.random() < 0.3:                              # a blind, half down
            room *= 1 - 0.4 * (v < r.uniform(-0.5, 0.0))
        k = 1 - smooth(-0.7, 0.5, d)
        s.e[sl] = np.maximum(s.e[sl], k * np.clip(room, 0.08, 1.2) / 1.2)
        warmth = r.uniform(0, 1) ** 1.5
        tint = np.array([1, 0.60 + 0.20 * warmth, 0.30 + 0.30 * warmth])
        s.paint(at, tint, rough=0.12, metal=0.0)
    s.weather(31 if big else 37, 0.6)
    return s


def ribs():
    """a soft folded joint"""
    s = Sheet(2048, 64, GREY * 0.8, 0.8)
    y = (np.arange(64 * S) + 0.5) / S
    s.z += (3.2 * np.abs(np.sin(y / 64 * np.pi * 6)) ** 0.7)[:, None]
    s.z += 0.35 * noise(2048 * S, 64 * S, 14 * S, 41)
    s.weather(43, 0.6)
    return s


def trim():
    """a dark machined band with bolts and a cable"""
    s = Sheet(2048, 64, STEEL, 0.42, 0.55)
    for y0, y1 in ((3, 20), (44, 61)):
        at = s.rect(-20, y0, 2068, y1, 2)
        s.lift(at, 2, 1.6)
        s.paint(at, GREY, rough=0.36, metal=0.6)
    for i in range(64):
        s.bolt(i * 32 + 16, 11.5, 2.1, 1.4)
        s.bolt(i * 32 + 16, 52.5, 2.1, 1.4)
    s.pipe([(-10, 28), (2060, 28)], 2.6, COAL, 0.0, 0.6)
    s.pipe([(-10, 35), (2060, 35)], 2.2, COPPER, 0.6, 0.4)
    for i in range(32):
        at = s.rect(i * 64 + 44, 22, i * 64 + 54, 42, 2)
        s.lift(at, 4, 1.6)
        s.paint(at, PEARL, rough=0.5, metal=0.1)
    s.weather(47, 0.8)
    return s


def folds(w, h, steps, seed):
    """crumpled foil: random points joined into flat triangles, three sizes on top of each other"""
    import bpy  # noqa: F401  (brings mathutils along)
    from mathutils import Vector
    from mathutils.geometry import delaunay_2d_cdt
    r = np.random.default_rng(seed)
    z = np.zeros((h * S, w * S), np.float32)
    for gap, up in steps:
        nx, ny = int(w / gap) + 3, int(h / gap) + 3
        gx, gy = np.meshgrid((np.arange(nx) - 1) * gap, (np.arange(ny) - 1) * gap)
        p = np.stack([gx, gy], -1).reshape(-1, 2) + r.uniform(-0.48, 0.48, (nx * ny, 2)) * gap
        v = r.standard_normal(len(p)) * up
        _, _, tris, _, _, _ = delaunay_2d_cdt([Vector(q) for q in p], [], [], 0, 1e-6)
        for t in tris:
            a, b, c = p[t[0]], p[t[1]], p[t[2]]
            lo, hi = np.floor(np.minimum(np.minimum(a, b), c) * S).astype(int), np.ceil(np.maximum(np.maximum(a, b), c) * S).astype(int) + 1
            x0, y0, x1, y1 = max(lo[0], 0), max(lo[1], 0), min(hi[0], w * S), min(hi[1], h * S)
            if x0 >= x1 or y0 >= y1:
                continue
            y, x = np.mgrid[y0:y1, x0:x1] / S
            det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det
            q = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det
            k = (u >= -1e-6) & (q >= -1e-6) & (u + q <= 1 + 1e-6)
            z[y0:y1, x0:x1][k] += (u * v[t[0]] + q * v[t[1]] + (1 - u - q) * v[t[2]])[k]
    return z


def foil():
    s = Sheet(512, 512, GOLD, 0.33, 1.0)
    s.z += blur(folds(512, 512, ((58, 3.4), (25, 1.9), (10, 0.9)), 61), 0.5 * S)
    W = 512 * S
    s.c *= np.stack([1 + 0.03 * noise(W, W, 40 * S, 62), 1 + 0.07 * noise(W, W, 50 * S, 63), 1 + 0.13 * noise(W, W, 50 * S, 63)], -1)
    # taped seams and little buttons that hold the blanket on
    for y in (128, 384):
        at = s.rect(-20, y - 5, 532, y + 5)
        s.lift(at, 0.8, 1)
        s.paint(at, GOLD * [0.95, 0.85, 0.65], rough=0.36)
    for x in (170, 342):
        at = s.rect(x - 5, -20, x + 5, 532)
        s.lift(at, 0.8, 1)
        s.paint(at, GOLD * [0.95, 0.85, 0.65], rough=0.36)
    for x in range(42, 512, 86):
        for y in range(64, 512, 128):
            sl, d = s.round(x, y, 26, 0)
            s.z[sl] -= 3.2 * np.exp(-((d + 26) / 9) ** 2)
            s.bolt(x, y, 3, 1.8)
    s.loops = False
    s.weather(65, 0.4, 0.0)
    return s


def cloth():
    """white blanket, quilted"""
    s = Sheet(512, 240, lin('#d2cdc3'), 0.78)
    s.z += blur(folds(512, 240, ((52, 2.2), (22, 1.2)), 71), 1.2 * S)
    y, x = (np.mgrid[0:240 * S, 0:512 * S].astype(np.float32) + 0.5) / S
    q = np.abs(np.sin(x * np.pi / 64) * np.sin(y * np.pi / 60)) ** 0.5
    s.z += 4.5 * q
    s.c *= (0.9 + 0.12 * q)[..., None]
    s.loops = False
    s.weather(73, 0.9)
    return s


CELLS_X, CELLS_Y = 24, 16


def cells():
    """solar cells, 24 by 16, clipped corners, silver threads between"""
    s = Sheet(512, 512, SILVER * 0.75, 0.4, 0.8)
    r = np.random.default_rng(81)
    pw, ph = 512 / CELLS_X, 512 / CELLS_Y
    for j in range(CELLS_Y):
        for i in range(CELLS_X):
            x, y = i * pw, j * ph
            sl, xx, yy = s.win(x, y, x + pw, y + ph, 0)
            qx, qy = np.abs(xx - x - pw / 2), np.abs(yy - y - ph / 2)
            d = np.maximum(np.maximum(qx - pw / 2 + 0.75, qy - ph / 2 + 0.75), (qx + qy - pw / 2 - ph / 2 + 4.2) * 0.7071)
            tone = r.uniform(0.75, 1.3)
            hue = r.uniform(-1, 1)
            c = CELL * tone * np.array([1 + 0.3 * hue, 1 - 0.12 * hue, 1])
            s.paint((sl, d), c, rough=float(r.uniform(0.17, 0.25)), metal=0.3)
            k = 1 - smooth(-0.6, 0.4, d)
            s.z[sl] += k * (0.8 + (xx - x - pw / 2) * r.normal(0, 0.006) + (yy - y - ph / 2) * r.normal(0, 0.006))
            for f in (0.33, 0.67):  # threads
                t = np.exp(-((xx - x - pw * f) / 0.45) ** 2) * k
                s.c[sl] += (SILVER * 0.5 - s.c[sl]) * (t * 0.5)[..., None]
    s.loops = False
    s.weather(83, 0.2, 0.02)
    return s


def cells_back():
    """the other side of a wing: amber film over the cells, with its wiring"""
    s = Sheet(512, 256, lin('#a9793f'), 0.4, 0.5)
    pw, ph = 512 / CELLS_X, 512 / CELLS_Y
    y, x = (np.mgrid[0:256 * S, 0:512 * S].astype(np.float32) + 0.5) / S
    g = np.minimum(np.abs((x / pw + 0.5) % 1 - 0.5) * pw, np.abs((y / ph + 0.5) % 1 - 0.5) * ph)
    s.z += 0.9 * smooth(0.4, 1.6, g)
    s.c *= (0.78 + 0.22 * smooth(0.4, 1.8, g))[..., None]
    s.z += blur(folds(512, 256, ((60, 1.0), (24, 0.5)), 85), 1.0 * S)
    for yy in (64, 192):
        s.pipe([(-9, yy), (521, yy)], 2.2, SILVER, 0.6)
        for i in range(12):
            at = s.rect(i * 42.67 + 16, yy - 5, i * 42.67 + 27, yy + 5, 1)
            s.lift(at, 2.4, 1.2)
            s.paint(at, COAL, metal=0.1)
    s.loops = False
    s.weather(87, 0.5, 0.05)
    return s


def radiator():
    """a heat panel: thin tubes side by side under white paint"""
    s = Sheet(256, 512, lin('#dcdad4'), 0.42, 0.1)
    x = (np.arange(256 * S) + 0.5) / S
    f = np.abs(((x / 16) % 1) - 0.5) * 16
    s.z += (1.5 * np.sqrt(np.clip(1 - (f / 3.2) ** 2, 0, 1)))[None]
    for i in range(4):
        at = s.rect(3, i * 128 + 3, 253, i * 128 + 125, 3)
        s.cut(at, 2.2, 2.5)
        s.paint(at, mul=[(1, 0.93, 1.02, 0.96)[i]] * 3)
    for y in range(0, 513, 128):
        at = s.rect(-9, y - 5, 265, y + 5)
        s.lift(at, 2.4, 1.6)
        s.paint(at, GREY, metal=0.5, rough=0.4)
    s.loops = False
    s.weather(91, 0.5)
    return s


def dish():
    """a dish from the front: 16 gores round a hub"""
    s = Sheet(512, 512, lin('#d6d3cb'), 0.45, 0.15)
    y, x = (np.mgrid[0:512 * S, 0:512 * S].astype(np.float32) + 0.5) / S - 256
    r, a = np.hypot(x, y) / 250, np.arctan2(y, x)
    k = np.round(a / (np.pi / 8))
    across = np.abs(np.sin(a - k * np.pi / 8)) * r * 250
    seam = np.minimum.reduce([across, np.abs(r - 0.42) * 250, np.abs(r - 0.72) * 250, np.abs(r - 0.97) * 250])
    s.z -= 1.5 * (1 - smooth(0.4, 1.7, seam))
    rr = np.random.default_rng(93)
    tone = rr.choice([1, 0.95, 1.03, 0.9], (3, 17))
    band = np.digitize(r, [0.42, 0.72])
    s.c *= tone[band, (np.floor((a + np.pi) / (np.pi / 8)).astype(int) % 16)][..., None]
    for i in range(16):
        for q in np.arange(0.2, 0.96, 0.075):
            for o in (-0.02, 0.02):
                t = (i * np.pi / 8) + o / q
                s.bolt(256 + np.cos(t) * q * 250, 256 + np.sin(t) * q * 250, 1.2, 0.8)
    mesh = smooth(0.715, 0.725, r) * smooth(0.985, 0.975, r) * smooth(1.2, 2.4, across)
    dots = np.sin(r * 250 * 1.35) * np.sin(a * 250)
    s.c *= (1 - mesh * (0.44 + 0.14 * dots))[..., None] * (1 - mesh[..., None] * np.array([0.0, 0.10, 0.28]))
    s.m += mesh * 0.55
    s.paint(s.round(256, 256, 26), STEEL, metal=0.5)
    s.cut(s.round(256, 256, 26), 2, 2)
    s.loops = False
    s.weather(95, 0.8, 0.035)
    return s


def machinery():
    """the inside of things: dark boxes, pipes, tanks and vents, close together"""
    s = Sheet(464, 512, COAL, 0.55, 0.3)
    r = np.random.default_rng(101)
    for i in range(120):
        w, h = r.uniform(12, 60), r.uniform(10, 46)
        x, y = r.uniform(0, 464), r.uniform(0, 512)
        at = s.rect(x - w / 2, y - h / 2, x + w / 2, y + h / 2, r.uniform(1, 4))
        s.lift(at, float(r.uniform(-1.5, 4)), 1.8)
        s.cut(at, 1.6, 1)
        s.paint(at, [COAL, STEEL, GREY, INK, PEARL * 0.8, GOLD * 0.5][r.choice(6, p=[.3, .24, .16, .14, .1, .06])], rough=float(r.uniform(0.35, 0.65)), metal=float(r.choice([0.1, 0.5])))
        if w > 34 and h > 22 and r.random() < 0.5:
            s.vent(x - w / 2 + 5, y - h / 2 + 5, x + w / 2 - 5, y + h / 2 - 5, 5)
        elif r.random() < 0.5:
            s.bolts(x - w / 2, y - h / 2, x + w / 2, y + h / 2, 11, 3.5, 1.1)
    for i in range(16):
        x, y = r.uniform(20, 440), r.uniform(20, 490)
        pts = [(x, y)]
        for k in range(3):
            if k % 2:
                y += r.uniform(-120, 120)
            else:
                x += r.uniform(-120, 120)
            pts.append((np.clip(x, -5, 470), np.clip(y, -5, 517)))
        s.pipe(pts, float(r.uniform(1.6, 3.6)), [GREY, COPPER, PEARL, STEEL][r.integers(4)], float(r.choice([0.2, 0.7])))
    for i in range(7):
        x, y = r.uniform(30, 430), r.uniform(30, 480)
        s.dome(x, y, 15, 9)
        s.paint(s.round(x, y, 15), [PEARL, GOLD * 0.8][r.integers(2)], metal=0.4, rough=0.35)
    s.loops = False
    s.weather(103, 1.0)
    return s


def plain(color, rough, metal, seed, kind=None):
    s = Sheet(128, 128, color, rough, metal)
    n = 128 * S
    s.loops = False
    if kind == 'accent':          # painted at run time in the room's own colour; here it's only light and dark
        s.c[:] = 0.78
    if kind == 'lamp':
        s.e[:] = 1
        s.c[:] = lin('#ffd9a8')
        return s
    if kind == 'glass':
        s.z += 0.05 * noise(n, n, 40, seed)
        return s
    if kind == 'soil':
        s.z += 2.0 * noise(n, n, 10 * S, seed) + 0.8 * noise(n, n, 3 * S, seed + 1)
        s.c *= (1 + 0.25 * noise(n, n, 8 * S, seed + 2))[..., None]
    if kind == 'grass':
        s.z += 1.6 * noise(n, n, 5 * S, seed) + 0.9 * noise(n, n, 2 * S, seed + 1)
        g = noise(n, n, 12 * S, seed + 2)
        s.c *= np.clip(np.stack([1 + 0.3 * g, 1 + 0.16 * g, 1 + 0.1 * g], -1), 0.3, 2)
        s.c *= np.clip(1 + 0.28 * noise(n, n, 2 * S, seed + 3), 0.35, 1.9)[..., None]
    if kind == 'leaf':
        # overlapping small leaves, each leaning its own way
        r = np.random.default_rng(seed)
        for i in range(420):
            x, y, t, l = r.uniform(0, 128), r.uniform(0, 128), r.uniform(0, 6.3), r.uniform(7, 12)
            sl, xx, yy = s.win(x - l, y - l, x + l, y + l, 0)
            a, b = (xx - x) * np.cos(t) + (yy - y) * np.sin(t), -(xx - x) * np.sin(t) + (yy - y) * np.cos(t)
            d = np.abs(b) - 0.34 * l * np.clip(1 - (a / l) ** 2, 0, 1)
            k = d < 0
            tone = r.uniform(0.6, 1.5) * (0.65 + 0.5 * i / 420)
            tint = np.array([1 + 0.25 * r.uniform(-1, 1), 1, 1 + 0.2 * r.uniform(-1, 1)])
            s.c[sl][k] = (np.asarray(color) * tone * tint)
            s.z[sl][k] = (i / 420 * 3 + (a * r.normal(0, 0.18) + b * r.normal(0, 0.18)) - 0.5 * np.exp(-(b / 0.6) ** 2))[k]
        s.z = blur(s.z, 0.5 * S)
        s.c *= np.clip(0.75 + 0.12 * (s.z - blur(s.z, 5 * S)), 0.4, 1.3)[..., None]
        return s
    if kind == 'bark':
        s.z += 1.6 * noise(n, n, 4 * S, seed)
        s.c *= (1 + 0.2 * noise(n, n, 6 * S, seed + 2))[..., None]
    if kind == 'planks':
        for i in range(8):
            at = s.rect(-9, i * 16 + 0.6, 137, i * 16 + 15.4, 1)
            s.cut(at, 1.6, 1.8)
            t = 0.8 + 0.4 * ((i * 37) % 10) / 10
            s.paint(at, mul=[t, t * 0.98, t * 0.94])
        s.z += 0.25 * noise(n, n, 5 * S, seed)
    if kind == 'water':
        s.z += 0.5 * noise(n, n, 14 * S, seed)
        return s
    if kind == 'stone':
        r = np.random.default_rng(seed)
        p = r.uniform(0, 128, (40, 2))
        y, x = (np.mgrid[0:n, 0:n].astype(np.float32) + 0.5) / S
        d = np.stack([np.hypot(x - q[0], y - q[1]) for q in p])
        i = d.argmin(0)
        e = np.sort(d, 0)
        s.z += 1.6 * smooth(0.5, 3.5, e[1] - e[0])
        s.c *= r.uniform(0.75, 1.15, 40)[i][..., None]
    s.weather(seed + 9, 0.6, 0.035)
    return s


# ---------------------------------------------------------------- laying it all out

def layout():
    yield 'hull', 0, 0, hull_big()
    yield 'busy', 0, 272, hull_small()
    yield 'windows', 0, 480, windows(False)
    yield 'panorama', 0, 592, windows(True)
    yield 'ribs', 0, 704, ribs()
    yield 'trim', 0, 784, trim()
    yield 'foil', 0, 864, foil()
    yield 'cells', 528, 864, cells()
    yield 'dish', 1056, 864, dish()
    yield 'machinery', 1584, 864, machinery()
    yield 'cellsBack', 0, 1392, cells_back()
    yield 'cloth', 0, 1664, cloth()
    yield 'radiator', 528, 1392, radiator()
    plains = [
        ('white', WHITE, 0.5, 0.0), ('pearl', PEARL, 0.5, 0.0), ('grey', GREY, 0.48, 0.1), ('steel', STEEL, 0.42, 0.45),
        ('coal', COAL, 0.6, 0.1), ('ink', INK, 0.75, 0.0), ('metal', lin('#b9b8b4'), 0.3, 0.95), ('gold', GOLD, 0.26, 1.0),
        ('copper', COPPER, 0.35, 0.9), ('accent', PEARL, 0.45, 0.0, 'accent'), ('lamp', WARM, 0.5, 0.0, 'lamp'), ('lens', lin('#0b0f18'), 0.06, 0.2, 'glass'),
        ('soil', lin('#4a3526'), 0.95, 0.0, 'soil'), ('grass', lin('#5b6c34'), 0.9, 0.0, 'grass'), ('leafA', lin('#4d6b34'), 0.6, 0.0, 'leaf'), ('leafB', lin('#7b8640'), 0.6, 0.0, 'leaf'),
        ('leafC', lin('#31533a'), 0.6, 0.0, 'leaf'), ('bloom', lin('#dba8a4'), 0.7, 0.0, 'leaf'), ('bark', lin('#6e4f38'), 0.9, 0.0, 'bark'), ('planks', lin('#a97b50'), 0.6, 0.0, 'planks'),
        ('water', lin('#0f2f33'), 0.05, 0.0, 'water'), ('stone', lin('#9a948a'), 0.85, 0.0, 'stone'), ('roof', lin('#94523c'), 0.7, 0.0, 'planks'), ('plaster', lin('#e3d6c0'), 0.8, 0.0),
    ]
    for i, (name, c, r, m, *k) in enumerate(plains):
        yield name, 800 + (i % 8) * 144, 1392 + (i // 8) * 144, plain(c, r, m, 200 + i * 10, *k)


def main(out):
    maps = [np.zeros((N, N, 3), np.float32) for _ in range(3)]
    maps[1][:] = (0.5, 0.5, 0)
    where = {}
    for name, x, y, sheet in layout():
        w, h = sheet.w, sheet.h
        where[name] = [x, y, w, h]
        for m, part in zip(maps, sheet.out()):
            m[y:y + h, x:x + w] = part
            # spread the edges outwards, so nothing bleeds in when it's drawn small
            up, dn, lf, rt = min(8, y), min(8, N - y - h), min(8, x), min(8, N - x - w)
            m[y - up:y, x:x + w] = part[:1]
            m[y + h:y + h + dn, x:x + w] = part[-1:]
            m[y - up:y + h + dn, x - lf:x] = m[y - up:y + h + dn, x:x + 1]
            m[y - up:y + h + dn, x + w:x + w + rt] = m[y - up:y + h + dn, x + w - 1:x + w]
        print(name, x, y, w, h, flush=True)
    for m, name in zip(maps, ('color', 'relief', 'finish')):
        Image.fromarray((np.clip(m, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}.png')
    json.dump({'size': N, 'per_unit': PER_UNIT, 'cells': [CELLS_X, CELLS_Y], 'where': where}, open(f'{out}/atlas.json', 'w'))


if __name__ == '__main__':
    main(sys.argv[1])
