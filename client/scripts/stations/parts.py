"""The kit: parts that all four craft are put together from. That's what makes them one family."""
import math
import random

import numpy as np

import shapes
from shapes import ATLAS, DENS, Geo, R, S, T, aim


def cell_panel(l, w, thick=0.007, seed=0):
    """one stiff solar panel lying flat, blue side up, middle at the origin: whole cells only, a bright frame round it"""
    g = Geo()
    cx, cy = ATLAS['cells']
    X, Y, W, H = ATLAS['where']['cells']
    pw, ph = W / cx, H / cy
    nu, nv = max(1, min(cx, round(l * DENS / pw))), max(1, min(cy, round(w * DENS / ph)))
    rnd = random.Random(seed)
    i, j = rnd.randint(0, cx - nu), rnd.randint(0, cy - nv)
    fr = 0.0055
    for up, name in ((1, 'cells'), (-1, 'cellsBack')):
        bx, by, bw, bh = ATLAS['where'][name]
        jj = j if name == 'cells' else min(j, max(0, round(bh / ph) - nv))
        u0, u1 = bx + i * pw, bx + (i + nu) * pw
        v0, v1 = by + jj * ph, min(by + bh, by + (jj + nv) * ph)
        a, b, y = l / 2 - fr * 0.6, w / 2 - fr * 0.6, up * thick * 0.28
        P = [(-a, y, b), (a, y, b), (a, y, -b), (-a, y, -b)]
        U = [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
        g.face(P if up > 0 else P[::-1], U if up > 0 else U[::-1])
    for s in (1, -1):
        g.box(l, thick, fr, 'metal', (0, 0, s * (w / 2 - fr / 2)), 0)
        g.box(fr, thick, w - 2 * fr, 'metal', (s * (l / 2 - fr / 2), 0, 0), 0)
    return g


def wing(n, l, w, gap=0.008, root=0.05, seed=0, boom=True):
    """a solar wing going out along +X, panels hinged one after another, each leaning a hair differently"""
    g = Geo()
    rnd = random.Random(100 + seed)
    x = root
    for i in range(n):
        p = cell_panel(l, w, seed=seed * 17 + i)
        lean = rnd.uniform(-1.3, 1.3)
        g.put(p, T(x + l / 2, 0, 0) @ R('z', lean) @ R('x', rnd.uniform(-0.7, 0.7)))
        for z in (-0.32, 0.32):
            g.box(gap * 1.6, 0.011, 0.018, 'steel', (x - gap / 2, 0, z * w), 0)
        x += l + gap
    # yoke
    g.tube([(0, 0, 0), (root * 0.45, 0, 0)], 0.011, 'metal', 8)
    for z in (-0.32, 0.32):
        g.tube([(root * 0.4, 0, 0), (root - gap / 2, 0, z * w)], 0.0055, 'metal', 5)
    if boom:
        g.tube([(root * 0.4, -0.012, 0), (x - gap, -0.012, 0)], 0.006, 'pearl', 6)
        g.box(0.012, 0.02, 0.03, 'steel', (x - gap, -0.006, 0), 0.003)
    return g


def dish(r=0.2, deep=0.3, seg=36):
    """a dish looking up +Y, its hub at the origin: thin shell, folded rim, ribs behind, a horn on three legs"""
    g = Geo()
    X, Y, W, H = ATLAS['where']['dish']
    rows = 7

    def bowl(q):
        return r * q, deep * r * q * q
    for i in range(rows):
        q0, q1 = i / rows, (i + 1) / rows
        for k in range(seg):
            a, b = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
            P, U = [], []
            for q, t in ((q0, a), (q0, b), (q1, b), (q1, a)):
                rr, y = bowl(q)
                P.append((rr * math.sin(t), y, rr * math.cos(t)))
                U.append((X + W / 2 + math.sin(t) * q * (W / 2 - 6), Y + H / 2 + math.cos(t) * q * (H / 2 - 6)))
            if i == 0:
                P, U = [P[0], P[2], P[3]], [U[0], U[2], U[3]]
            g.face(P[::-1], U[::-1])  # seen from above
    # rim and back
    e, y = bowl(1)
    th = 0.006
    back = [(0.0001, -th * 1.4)] + [(bowl(q)[0], bowl(q)[1] - th * 1.4, 'pearl') for q in (0.2, 0.4, 0.6, 0.8, 0.97)]
    g.lathe(back + [(e + 0.004, y - 0.004, 'white'), (e + 0.004, y + 0.003, 'white'), (e - 0.001, y + 0.003, 'white')], seg, bevel=0)
    for k in range(8):
        t = k * math.pi / 4
        pts = [(bowl(q)[0], bowl(q)[1] - th * 1.4 - 0.007 * (1.15 - q)) for q in (0.16, 0.5, 0.92)]
        g.tube([(a * math.sin(t), b, a * math.cos(t)) for a, b in pts], 0.0048, 'grey', 4, caps=False)
    ring = [(bowl(0.55)[0] * math.sin(t), bowl(0.55)[1] - th * 2.6, bowl(0.55)[0] * math.cos(t)) for t in np.linspace(0, 2 * math.pi, 17)]
    g.tube(ring, 0.004, 'steel', 4, caps=False)
    g.lathe([(0.0001, -0.05), (r * 0.2, -0.05, 'steel'), (r * 0.24, -0.02, 'trim'), (r * 0.17, 0.0, 'pearl')], 16, bevel=0.003)
    # horn
    f = r * 0.74
    for k in range(3):
        t = k * math.pi * 2 / 3 + 0.4
        a, b = bowl(0.66)
        g.tube([(a * math.sin(t), b, a * math.cos(t)), (0.012 * math.sin(t), f, 0.012 * math.cos(t))], 0.0036, 'pearl', 5, caps=False)
    g.lathe([(0.0001, f - 0.03), (0.02, f - 0.03, 'ink'), (0.013, f - 0.004, 'gold'), (0.021, f + 0.004, 'white'), (0.021, f + 0.016, 'white'), (0.0001, f + 0.022, 'pearl')], 12, bevel=0.002)
    return g


def port(r=0.055, h=0.05):
    """a docking port looking up +Y: flange, guide petals, a dark mouth with a hatch"""
    g = Geo()
    g.lathe([(r * 1.02, 0), (r * 1.02, h * 0.25, 'pearl'), (r * 0.86, h * 0.3, 'steel'), (r * 0.86, h * 0.66, ('busy', 0, 0.3)), (r * 1.06, h * 0.7, 'metal'), (r * 1.06, h * 0.9, ('trim', 0, 0.4)),
             (r * 0.78, h * 0.92, 'metal'), (r * 0.7, h * 0.5, 'coal'), (r * 0.45, h * 0.46, 'steel'), (0.0001, h * 0.56, 'grey')], 24, bevel=0.0025)
    for k in range(3):
        a = k * 120 + 20
        g.box(r * 0.5, h * 0.42, 0.006, 'pearl', (0, h * 1.02, r * 0.74), 0.002, m=R('y', a) @ T(0, 0, 0))
    for k in range(6):
        g.box(0.009, h * 0.5, 0.012, 'steel', (0, h * 0.48, r * 0.93), 0.002, m=R('y', k * 60 + 10))
    return g


def nozzle(r=0.02, h=0.035, seg=12):
    """a thruster bell opening down -Y"""
    g = Geo()
    g.lathe([(r * 0.86, -h + 0.001), (r, -h, 'steel'), (r * 0.72, -h * 0.55, 'copper'), (r * 0.4, -h * 0.12, 'steel'), (r * 0.55, 0, 'metal'), (0.0001, 0.001, 'steel')], seg)
    return g.lathe([(0.0001, -h * 0.3), (r * 0.5, -h * 0.4, 'ink'), (r * 0.86, -h + 0.001, 'coal')], seg)


def quad(k=1.0):
    """four little steering jets on a block"""
    g = Geo().box(0.034 * k, 0.034 * k, 0.026 * k, 'pearl', (0, 0, 0.013 * k), 0.005 * k)
    n = nozzle(0.0085 * k, 0.018 * k, 8)
    for a in range(4):
        g.put(n, R('z', a * 90) @ T(0, -0.017 * k, 0.014 * k))
    return g


def lamp(k=1.0):
    """a small floodlight looking down -Y"""
    return Geo().lathe([(0.0001, -0.006 * k), (0.0085 * k, -0.006 * k, 'lamp'), (0.0125 * k, -0.007 * k, 'steel'), (0.0125 * k, 0.002 * k, 'pearl'), (0.007 * k, 0.008 * k, 'pearl'), (0.0001, 0.009 * k, 'steel')], 12, bevel=0.001)


def rail(l, h=0.012, r=0.0028, skin='gold'):
    """a handrail along X"""
    a = l / 2
    return Geo().tube([(-a, 0, 0), (-a, h * 0.7, 0), (-a + h * 0.3, h, 0), (a - h * 0.3, h, 0), (a, h * 0.7, 0), (a, 0, 0)], r, skin, 5, caps=False)


def mast(h, r=0.005, taper=0.4, skin='pearl', rings=2, bead=True):
    g = Geo().tube([(0, h * i / 4, 0) for i in range(5)], r, skin, 6, taper=taper)
    for i in range(rings):
        y = h * (0.25 + 0.3 * i)
        g.lathe([(r * 0.4, y - 0.005), (r * 1.7, y - 0.004, 'steel'), (r * 1.7, y + 0.004, 'steel'), (r * 0.4, y + 0.005, 'steel')], 8)
    if bead:
        g.ball(r * 1.3, 'metal', 8, 4, m=T(0, h, 0))
    return g


def truss(n, bay=0.1, w=0.1, r=0.0052, skin='pearl', cross=0.0036, last=True):
    """a square lattice along X, n bays, starting at the origin (`last`: with the frame that closes it)"""
    g = Geo()
    c = [(w / 2, w / 2), (w / 2, -w / 2), (-w / 2, -w / 2), (-w / 2, w / 2)]
    L = n * bay
    for y, z in c:
        g.tube([(0, y, z), (L, y, z)], r, skin, 6)
    for i in range(n + 1 if last else n):
        x = i * bay
        for k in range(4):
            (y0, z0), (y1, z1) = c[k], c[(k + 1) % 4]
            g.tube([(x, y0, z0), (x, y1, z1)], r * 0.8, skin, 5, caps=False)
            g.box(0.016, 0.016, 0.016, 'grey', (x, y0, z0), 0.003)
            if i < n:
                a, b = ((y0, z0), (y1, z1)) if (i + k) % 2 else ((y1, z1), (y0, z0))
                g.tube([(x, *a), (x + bay, *b)], cross, 'metal', 4, caps=False)
    return g


def radiator(l, w, n=3, seed=0):
    """white heat panels going out along +X, folded like a fan"""
    g = Geo()
    X, Y, W, H = ATLAS['where']['radiator']
    p = l / n
    for i in range(n):
        q = Geo()
        t = 0.007
        u0, u1 = X + 2, X + min(W - 2, w * DENS * 1.0)
        v0 = Y + (i % 4) * 128 + 2
        v1 = v0 + 124
        a, b = p / 2 - 0.003, w / 2
        for s in (1, -1):
            P = [(-a, s * t / 2, b), (a, s * t / 2, b), (a, s * t / 2, -b), (-a, s * t / 2, -b)]
            U = [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]
            q.face(P if s > 0 else P[::-1], U if s > 0 else U[::-1])
        for s in (1, -1):
            q.box(2 * a + 0.004, t * 1.5, 0.006, 'metal', (0, 0, s * b), 0)
            q.box(0.005, t * 1.3, w, 'metal', (s * a, 0, 0), 0)
        g.put(q, T(p * (i + 0.5), 0, 0) @ R('z', 5 if (i + seed) % 2 else -5))
    g.tube([(-0.02, 0, 0), (0.01, 0, 0)], 0.008, 'metal', 6)
    return g


def module(l, r, bands, seg=28, taper=0.62, lip=0.012, seed=1):
    """
    a pressurised room lying along +Y from the origin. bands = [(share of the length, skin), ...] bottom to top
    """
    g = Geo()
    cone = r * 0.42
    y0, y1 = cone, l - cone
    prof = [(r * taper * 0.8, 0), (r * taper, 0.001, 'steel'), (r * taper, 0.006, 'steel'), (r * 0.96, y0 - 0.004, ('hull', 0.05, 0.42)), (r + lip * 0.6, y0, 'pearl'), (r + lip * 0.6, y0 + lip, ('trim', 0, 0.33)), (r, y0 + lip, 'pearl')]
    at = y0 + lip
    whole = y1 - y0 - 2 * lip
    k = sum(b[0] for b in bands)
    for share, skin in bands:
        at += whole * share / k
        prof.append((r, at, skin))
    prof += [(r + lip * 0.6, at, 'pearl'), (r + lip * 0.6, at + lip, ('trim', 0, 0.33)), (r * 0.96, at + lip + 0.004, 'pearl'), (r * taper, l - 0.006, ('hull', 0.5, 0.87)), (r * taper, l - 0.001, 'steel'), (r * taper * 0.8, l, 'steel')]
    g.lathe(prof, seg, bevel=0.0028, seed=seed)
    return g


def scatter(g, n, spot, seed, size=(0.012, 0.03), tall=(0.006, 0.018), skins=('pearl', 'white', 'grey', 'steel', 'gold', 'machinery')):
    """small boxes stood on a surface. spot(rnd) gives a matrix whose +Y points out of it"""
    rnd = random.Random(seed)
    for i in range(n):
        w, d, h = rnd.uniform(*size), rnd.uniform(*size), rnd.uniform(*tall)
        g.box(w, h, d, rnd.choice(skins), (0, h / 2 - 0.001, 0), 0.0022 if max(w, d) > 0.024 else 0, m=spot(rnd), seed=seed + i)
    return g


def on_barrel(r, y0, y1, a0=0, a1=360):
    """for scatter: anywhere on the side of an upright cylinder"""
    def spot(rnd):
        return R('y', rnd.uniform(a0, a1)) @ T(0, rnd.uniform(y0, y1), r) @ R('x', 90)
    return spot


def capsule(k=1.0):
    """a small ferry, nose up +Y: it's what comes and goes"""
    g = Geo()
    r = 0.055 * k
    g.lathe([(r * 0.5, -0.075 * k), (r * 0.98, -0.07 * k, 'steel'), (r, -0.02 * k, 'foil'), (r * 1.06, -0.018 * k, 'steel'), (r * 1.06, -0.004 * k, ('trim', 0, 0.33)), (r * 1.0, 0.0, 'accent'), (r * 0.86, 0.022 * k, 'accent'),
             (r * 0.62, 0.062 * k, ('windows', 0, 1)), (r * 0.44, 0.075 * k, 'white'), (r * 0.44, 0.088 * k, 'steel'), (r * 0.3, 0.09 * k, 'coal'), (0.0001, 0.086 * k, 'ink')], 20, bevel=0.002 * k)
    g.put(nozzle(0.022 * k, 0.03 * k), T(0, -0.072 * k, 0))
    for s in (1, -1):
        g.put(wing(2, 0.055 * k, 0.05 * k, root=0.02 * k, seed=3, boom=False), R('y', 90 - 90 * s) @ T(r * 0.98, -0.045 * k, 0) @ R('x', 90))
    return g
