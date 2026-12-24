"""The four craft. Each is a list of kit parts and where they go, plus the lamps on it."""
import math
import random

import numpy as np

import parts as K
from shapes import ATLAS, Geo, R, S, T


class Craft:
    def __init__(self, name):
        self.name = name
        self.items = []      # (part name, matrix, group)
        self.lights = []     # little lights: (x, y, z, kind, group)
        self.floods = []     # lamps that light the hull: (position, direction, how wide 0..1, strength, group)
        self.joints = {}     # group: (pivot, axis)
        self.windows = []    # rooms that spill light: (position, direction, strength, group)
        self.flight = None   # the ferry's round trip: points from the port and back, and which way its nose points when docked

    def add(self, part, m=None, group='body'):
        self.items.append((part, np.eye(4) if m is None else m, group))

    def light(self, p, kind, group='body'):
        self.lights.append((*map(float, p), kind, group))

    def flood(self, p, d, wide=0.55, power=1.0, group='body'):
        self.floods.append((np.asarray(p, float), np.asarray(d, float) / np.linalg.norm(d), wide, power, group))


PARTS = {}
SOFT = {}      # part: how its leaves catch the light
HOMELY = {'s_cabin', 't_cupola'}   # its big window is always lit
SHARP = {'joint': 40}   # part: from which angle an edge stays an edge (degrees)


def part(name, make):
    if name not in PARTS:
        PARTS[name] = make()
    return name


def around(a0, a1, r, y, n, sway=0.03):
    """points on a wide circle round the craft's own axis"""
    out = []
    for i, a in enumerate(np.linspace(a0, a1, n)):
        t = math.radians(a)
        out.append((r * math.sin(t), y + sway * math.sin(2.3 * i), r * math.cos(t)))
    return out


def common():
    part('port', K.port)
    part('quad', K.quad)
    part('lamp', K.lamp)
    part('rail', lambda: K.rail(0.07))
    part('capsule', K.capsule)
    part('dish', lambda: K.dish(0.17, 0.32))


# ---------------------------------------------------------------- the wheel

def arc_rod(r, y, a0, a1, thick, skin, seg=10):
    return Geo().tube([(r * math.sin(math.radians(a)), y, r * math.cos(math.radians(a))) for a in np.linspace(a0, a1, seg + 1)], thick, skin, 6)


def ring_room(kind):
    """one room of the ring: 36 degrees of it, middle at angle 0"""
    g = Geo()
    half = 18.0
    o, i, h = 0.876, 0.716, 0.080
    c = 0.024
    if kind == 0:
        outer = [(o, -0.036, ('hull', 0.62, 0.95)), (o, 0.034, ('windows', 0, 1, 1.4)), (o, h - c, 'accent')]
        top = [(o - c, h, ('hull', 0.05, 0.16)), (i + 0.07, h, ('hull', 0.5, 0.8)), (i + c, h, ('busy', 0.25, 0.62))]
    else:
        outer = [(o, -0.030, ('busy', 0.1, 0.4)), (o, 0.034, ('panorama', 0, 1, 1.5)), (o, h - c, 'pearl')]
        top = [(o - c, h, 'white'), (i + 0.085, h, 'foil'), (i + c, h, ('busy', 0.55, 1.0))]
    prof = [(o - c, -h)] + [(o, -h + c, 'grey')] + outer + top + [(i, h - c, ('hull', 0.05, 0.16)), (i, 0.030, 'white'), (i, -0.034, ('windows', 0, 1, 1.45)), (i, -h + c, 'pearl'), (i + c, -h, 'grey'), (o - c, -h, ('busy', 0.05, 0.8))]
    prof = prof[:-1]
    prof[0] = (*prof[0], ('busy', 0.05, 0.8))
    g.lathe(prof, 12, -half + 1.2, half - 1.2, bevel=0.003, close=True, seed=3 + kind)
    # a frame at both ends, a little proud of the walls, closed with a dark bulkhead
    e = 0.007
    frame = [(o - c + 0.004, -h - e, 'pearl'), (o + e, -h + c - 0.004, 'pearl'), (o + e, h - c + 0.004, ('trim', 0, 0.34)), (o - c + 0.004, h + e, 'pearl'), (i + c - 0.004, h + e, ('trim', 0, 0.34)), (i - e, h - c + 0.004, 'pearl'), (i - e, -h + c - 0.004, ('trim', 0, 0.34)), (i + c - 0.004, -h - e, 'pearl')]
    frame[0] = (*frame[0][:2], ('trim', 0, 0.34))
    for s in (-1, 1):
        a, b = sorted((s * half, s * (half - 1.3)))
        g.lathe(frame, 1, a, b, bevel=0.002, close=True, start=None)
        for q, flip in ((a, True), (b, False)):
            t = math.radians(q)
            P = [(r * math.sin(t), y, r * math.cos(t)) for r, y, *_ in frame]
            x0, y0, k = Geo.spot('machinery', 180, 180, random.Random(5))
            U = [(x0 + (r - i) * 1000 * k, y0 + (y + h) * 1000 * k) for r, y, *_ in frame]
            g.face(P[::-1] if flip else P, U[::-1] if flip else U)
    # things on the roof
    rnd = random.Random(11 + kind)

    def roof(a, r):
        return R('y', a) @ T(0, h, r)
    g.put(arc_rod(o - 0.045, h + 0.006, -15, 15, 0.0042, 'pearl'))
    g.put(arc_rod(i + 0.035, h + 0.005, -14, 9, 0.0034, 'copper'))
    if kind == 0:
        for a in (-9.5, 6):
            g.box(0.05, 0.02, 0.04, 'white', (0, 0.01, 0), 0.004, top='machinery', m=roof(a, (o + i) / 2 - 0.01))
        g.box(0.026, 0.012, 0.03, 'gold', (0, 0.006, 0), 0.003, m=roof(-2.2, (o + i) / 2 + 0.012))
        g.put(K.rail(0.08), roof(-1.5, o - 0.018))
        g.put(K.rail(0.05), roof(11, i + 0.02))
        g.put(K.mast(0.055, 0.003, rings=1), roof(12, (o + i) / 2 + 0.02))
    else:
        for a in (-10, 0, 10):
            g.box(0.09, 0.006, 0.055, 'radiator', (0, 0.010, 0), 0.002, m=roof(a, (o + i) / 2 + 0.034) @ R('x', -4))
        g.box(0.03, 0.022, 0.028, 'steel', (0, 0.011, 0), 0.004, m=roof(13.5, i + 0.05))
        g.box(0.022, 0.014, 0.022, 'accent', (0, 0.007, 0), 0.003, m=roof(-12.5, i + 0.05))
    K.scatter(g, 7, lambda r: roof(r.uniform(-14, 14), i + r.uniform(0.03, 0.06)), 21 + kind, (0.008, 0.02), (0.005, 0.013))
    K.scatter(g, 8, lambda r: R('y', r.uniform(-14, 14)) @ T(0, -h, i + r.uniform(0.03, 0.13)) @ R('x', 180), 31 + kind, (0.012, 0.035), (0.006, 0.016))
    return g


def ring_joint():
    """the soft joint between two rooms: 9 degrees"""
    g = Geo()
    o, i, h, c = 0.858, 0.734, 0.060, 0.02
    prof = [(o - c, -h, 'ribs'), (o, -h + c, 'ribs'), (o, h - c, 'ribs'), (o - c, h, 'ribs'), (i + c, h, 'ribs'), (i, h - c, 'ribs'), (i, -h + c, 'ribs'), (i + c, -h, 'ribs')]
    # folds run across the ring, so they are modelled, not painted
    n = 5
    for k in range(n):
        a0, a1 = -4.6 + 9.2 * k / n, -4.6 + 9.2 * (k + 1) / n
        mid = (a0 + a1) / 2
        for a, b, w0, w1 in ((a0, mid, 0.90, 1.06), (mid, a1, 1.06, 0.90)):
            cr = (o + i) / 2
            for q in range(len(prof)):
                p0, p1 = prof[q], prof[(q + 1) % len(prof)]
                X = lambda p, w, t: ((cr + (p[0] - cr) * w) * math.sin(math.radians(t)), p[1] * w, (cr + (p[0] - cr) * w) * math.cos(math.radians(t)))
                x0, y0, kk = Geo.spot('steel', 100, 30, random.Random(q))
                g.face([X(p0, w0, a), X(p0, w1, b), X(p1, w1, b), X(p1, w0, a)], [(x0, y0 + 20), (x0 + 12, y0 + 20), (x0 + 12, y0), (x0, y0)])
    g.put(arc_rod(o + 0.004, 0.0, -4.6, 4.6, 0.0045, 'pearl', 3))
    g.put(arc_rod(i - 0.004, 0.0, -4.6, 4.6, 0.0045, 'pearl', 3))
    return g


def wheel():
    c = Craft('wheel')
    part('room0', lambda: ring_room(0))
    part('room1', lambda: ring_room(1))
    part('joint', ring_joint)

    def spoke():
        g = Geo()
        L = 0.60
        g.lathe([(0.03, 0), (0.030, 0.035, ('ribs', 0, 1)), (0.037, 0.036, 'steel'), (0.037, 0.046, 'steel'), (0.027, 0.05, 'pearl'), (0.027, 0.20, ('hull', 0.02, 0.6)), (0.032, 0.204, 'pearl'), (0.032, 0.214, 'accent'),
                 (0.027, 0.218, 'pearl'), (0.027, 0.40, ('hull', 0.3, 0.98)), (0.032, 0.404, 'pearl'), (0.032, 0.414, 'accent'), (0.027, 0.418, 'pearl'), (0.027, 0.53, ('windows', 0, 1)), (0.040, 0.534, 'steel'), (0.040, 0.545, 'steel'), (0.034, L, ('ribs', 0, 1))], 16, bevel=0.002)
        for a in (90, 270):
            g.tube([(0.034 * math.sin(math.radians(a)), 0.05, 0.034 * math.cos(math.radians(a))), (0.034 * math.sin(math.radians(a)), 0.53, 0.034 * math.cos(math.radians(a)))], 0.0042, 'copper', 5)
        K.scatter(g, 6, K.on_barrel(0.027, 0.06, 0.5), 5, (0.01, 0.018), (0.008, 0.014))
        return g
    part('spoke', spoke)

    def collar():
        g = Geo()
        g.lathe([(0.10, -0.062), (0.152, -0.062, 'machinery'), (0.158, -0.052, 'steel'), (0.158, -0.02, ('trim', 0, 1)), (0.146, -0.016, 'steel'), (0.146, 0.016, ('busy', 0.2, 0.36)), (0.158, 0.02, 'steel'), (0.158, 0.052, ('trim', 0, 1)), (0.152, 0.062, 'steel'), (0.10, 0.062, 'machinery')], 48, bevel=0.002)
        for k in range(5):
            m = R('y', 72 * k)
            g.box(0.085, 0.085, 0.034, 'white', (0, 0, 0.152), 0.006, front='machinery', m=m)
        for k in range(10):
            g.box(0.02, 0.09, 0.02, 'pearl', (0, 0, 0.156), 0.003, m=R('y', 36 * k + 18))
        return g
    part('collar', collar)
    c.joints['ring'] = ((0, 0, 0), (0, 1, 0))
    n = 8
    for k in range(n):
        c.add('room0' if k % 2 == 0 else 'room1', R('y', 45 * k), 'ring')
        c.add('joint', R('y', 45 * k + 22.5), 'ring')
    for k in range(4):
        a = 90 * k
        c.add('spoke', R('y', a) @ R('x', 90) @ T(0, 0.135, 0), 'ring')

    def stays():
        g = Geo()
        for k in range(8):
            a = math.radians(45 * k + 22.5)
            for s in (1, -1):
                g.tube([(0.15 * math.sin(a), s * 0.055, 0.15 * math.cos(a)), (0.74 * math.sin(a), s * 0.03, 0.74 * math.cos(a))], 0.0032, 'metal', 4, caps=False)
        return g
    part('stays', stays)
    c.add('collar', None, 'ring')
    c.add('stays', None, 'ring')
    for k in range(8):
        a = math.radians(45 * k + 22.5)
        if k % 2 == 0:
            c.light((0.872 * math.sin(a), 0.0, 0.872 * math.cos(a)), 'amber', 'ring')

    # the middle, which stays put while the ring turns
    def core():
        g = Geo()
        g.lathe([(0.08, 0.05), (0.118, 0.066, 'steel'), (0.118, 0.078, ('trim', 0, 0.4)), (0.132, 0.084, 'pearl'), (0.132, 0.118, ('hull', 0.3, 0.45)), (0.138, 0.121, 'steel'), (0.138, 0.186, ('panorama', 0, 1, 1.45)), (0.132, 0.189, 'steel'), (0.132, 0.232, ('hull', 0.05, 0.22)), (0.132, 0.246, 'accent'),
                 (0.126, 0.252, 'pearl'), (0.082, 0.292, ('hull', 0.55, 0.8)), (0.086, 0.296, 'steel'), (0.086, 0.31, ('trim', 0, 0.33)), (0.078, 0.314, 'steel')], 40, bevel=0.003, seed=4)
        # the junction on top: a drum with four doors
        g.lathe([(0.078, 0.312), (0.09, 0.33, 'pearl'), (0.096, 0.35, 'white'), (0.096, 0.42, ('hull', 0.02, 0.32)), (0.09, 0.44, 'white'), (0.06, 0.462, 'pearl'), (0.06, 0.47, ('trim', 0, 0.33)), (0.03, 0.47, 'steel')], 32, bevel=0.003, seed=9)
        # below: foil, tanks, frame
        g.lathe([(0.03, -0.30), (0.10, -0.30, 'machinery'), (0.118, -0.29, 'steel'), (0.124, -0.262, 'foil'), (0.121, -0.225, 'foil'), (0.126, -0.18, 'foil'), (0.122, -0.13, 'foil'), (0.126, -0.092, 'foil'), (0.126, -0.082, ('trim', 0, 0.4)), (0.118, -0.066, 'steel'), (0.08, -0.05, 'steel')], 28, bevel=0.002, seed=6)
        K.scatter(g, 12, K.on_barrel(0.13, 0.09, 0.115), 7, (0.012, 0.025), (0.006, 0.012))
        K.scatter(g, 10, K.on_barrel(0.095, 0.35, 0.43, 25, 65), 8, (0.01, 0.022), (0.006, 0.012))
        K.scatter(g, 10, K.on_barrel(0.122, -0.27, -0.1), 9, (0.015, 0.035), (0.006, 0.014))
        for k in range(8):
            g.put(K.rail(0.05), R('y', 45 * k + 10) @ T(0, 0.21, 0.131) @ R('x', 90))
        return g
    part('w_core', core)
    c.add('w_core')

    def tail():
        g = Geo()
        for k in range(4):
            a = 90 * k + 45
            g.ball(0.052, ('cloth' if k % 2 else 'gold'), 18, 10, m=R('y', a) @ T(0, -0.352, 0.066))
            g.tube([(0.085 * math.sin(math.radians(a + 45)), -0.29, 0.085 * math.cos(math.radians(a + 45))), (0.062 * math.sin(math.radians(a + 45)), -0.42, 0.062 * math.cos(math.radians(a + 45)))], 0.0062, 'pearl', 6)
        g.lathe([(0.02, -0.425), (0.074, -0.425, 'machinery'), (0.078, -0.42, 'steel'), (0.078, -0.405, ('trim', 0, 0.4)), (0.05, -0.402, 'steel')], 24, bevel=0.002)
        g.lathe([(0.03, -0.56), (0.044, -0.555, 'steel'), (0.044, -0.43, ('busy', 0.1, 0.7)), (0.03, -0.42, 'steel')], 20, bevel=0.002)
        # crossbar the wings hang on
        g.tube([(-0.12, -0.50, 0), (0.12, -0.50, 0)], 0.017, 'pearl', 10)
        for s in (1, -1):
            g.lathe([(0.0001, -0.02), (0.026, -0.02, 'steel'), (0.026, 0.02, ('trim', 0, 0.33)), (0.0001, 0.02, 'steel')], 14, bevel=0.003, m=T(s * 0.115, -0.50, 0) @ R('z', 90))
        g.put(K.nozzle(0.05, 0.075, 20), T(0, -0.575, 0))
        g.lathe([(0.03, -0.58), (0.05, -0.575, 'steel'), (0.05, -0.56, 'metal'), (0.03, -0.555, 'steel')], 18, bevel=0.002)
        for k in range(4):
            g.put(K.nozzle(0.014, 0.026, 10), R('y', 90 * k + 45) @ T(0, -0.565, 0.052))
        return g
    part('w_tail', tail)
    c.add('w_tail')
    part('w_wing', lambda: K.wing(5, 0.125, 0.20, root=0.055, seed=1))
    c.joints['wings'] = ((0, -0.50, 0), (1, 0, 0))
    for s in (0, 180):
        c.add('w_wing', T(0, -0.50, 0) @ R('y', s) @ T(0.125, 0, 0), 'wings')
    part('radiator', lambda: K.radiator(0.24, 0.12, 3))
    for s in (90, 270):
        c.add('radiator', T(0, -0.245, 0) @ R('y', s) @ T(0.13, 0, 0) @ R('z', -28))
    c.add('port', T(0, 0.47, 0))
    c.joints['ferry'] = ((0, 0.608, 0), (0, 1, 0))
    c.add('capsule', T(0, 0.608, 0) @ R('x', 180) @ R('y', 30), 'ferry')
    c.light((0.0, 0.70, 0.0), 'white', 'ferry')
    c.flight = dict(nose=(0, -1, 0), points=[(0, 0.608, 0), (0, 0.70, 0), (0.005, 0.765, 0.05), (0.03, 0.76, 0.18), (0.08, 0.66, 0.38)] + around(25, 335, 0.56, 0.50, 11) + [(-0.08, 0.66, 0.38), (-0.03, 0.77, 0.18), (-0.005, 0.775, 0.05), (0, 0.70, 0), (0, 0.608, 0)])
    c.add('port', R('y', 0) @ T(0, 0.385, 0.092) @ R('x', 90) @ S(0.72))
    c.add('port', R('y', 180) @ T(0, 0.385, 0.092) @ R('x', 90) @ S(0.72))
    # arm with the dish
    def arm():
        g = Geo()
        g.tube([(0.09, 0.385, 0), (0.15, 0.40, 0), (0.20, 0.47, 0), (0.20, 0.52, 0)], 0.0125, 'pearl', 10)
        g.lathe([(0.0001, 0.50), (0.022, 0.50, 'steel'), (0.024, 0.535, ('trim', 0, 0.4)), (0.0001, 0.54, 'steel')], 14, bevel=0.003, m=T(0.20, 0, 0))
        g.tube([(-0.09, 0.385, 0), (-0.14, 0.395, 0), (-0.165, 0.44, 0)], 0.009, 'pearl', 8)
        g.put(K.mast(0.42, 0.0062, 0.35, rings=3), T(-0.165, 0.44, 0))
        g.put(K.mast(0.24, 0.0045, 0.5, rings=1), T(-0.135, 0.41, 0.03))
        g.box(0.03, 0.03, 0.03, 'steel', (-0.165, 0.44, 0), 0.005)
        return g
    part('w_arm', arm)
    c.add('w_arm')
    c.joints['dish'] = ((0.20, 0.545, 0), (0, 1, 0))
    c.add('dish', T(0.20, 0.585, 0) @ R('z', -38) @ R('x', 20), 'dish')
    for k in range(4):
        c.add('quad', R('y', 90 * k + 45) @ T(0, -0.225, 0.122))
        c.add('lamp', R('y', 90 * k + 45) @ T(0, 0.235, 0.150) @ R('x', 18) @ S(1.3))
        c.flood(R('y', 90 * k + 45)[:3, :3] @ np.array([0, 0.228, 0.152]), R('y', 90 * k + 45)[:3, :3] @ np.array([0, -1, 0.35]), 0.6, 1.0)
    c.light((-0.165, 0.865, 0), 'red')
    c.light((0.045, -0.62, 0.045), 'white')
    c.light((0.83, -0.505, 0), 'green', 'wings')
    c.light((-0.83, -0.505, 0), 'red', 'wings')
    c.windows += [((0.15 * math.sin(a), 0.155, 0.15 * math.cos(a)), (math.sin(a), -0.4, math.cos(a)), 0.4, 'body') for a in np.linspace(0, 2 * math.pi, 9)[:-1]]
    return c


# ---------------------------------------------------------------- the satellite

def crumple(g, cuts, amount, size, seed=0):
    """cloth-like bulges: cuts the faces up and pushes the points in and out a little"""
    import bmesh
    import bpy
    from mathutils import Vector, noise
    ob = g.to_blender('soft')
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    long = [e for e in bm.edges if e.calc_length() > size * 0.8]
    bmesh.ops.subdivide_edges(bm, edges=long, cuts=cuts, use_grid_fill=True)
    bm.normal_update()
    off = Vector((seed * 7.1, seed * 3.3, 0))
    move = [(v, v.normal * amount * (noise.noise(v.co / size + off) + 0.6 * noise.noise(v.co / size * 2.3 + off))) for v in bm.verts]
    for v, d in move:
        v.co += d
    bm.to_mesh(ob.data)
    bm.free()
    return Geo.from_blender(ob)


def satellite():
    c = Craft('satellite')
    w, h = 0.285, 0.36
    big = 1.34  # everything but the wings: it has to fill its place at 48 px
    B = S(big)

    def body():
        g = Geo()
        cut = 0.072
        a = w / 2
        poly = [(a - cut, a), (-a + cut, a), (-a, a - cut), (-a, -a + cut), (-a + cut, -a), (a - cut, -a), (a, -a + cut), (a, a - cut)]
        soft = Geo().slab(poly, h, 'gold', 'foil', bevel=0.012, seed=2)
        g.put(crumple(soft, 4, 0.0075, 0.05, 1))
        # decks above and below, a belt of painted panels, corner posts
        out = [(x * 1.06, z * 1.06) for x, z in poly]
        for y, top, bot in ((h / 2 + 0.010, 'machinery', 'steel'), (-h / 2 - 0.010, 'steel', 'machinery')):
            g.slab(out, 0.022, top, 'white', bot, 0.004, m=T(0, y, 0))
        g.slab([(x * 1.035, z * 1.035) for x, z in poly], 0.034, 'pearl', 'accent', bevel=0.004, m=T(0, -0.085, 0))
        for x, z in poly:
            g.tube([(x * 1.035, -h / 2, z * 1.035), (x * 1.035, h / 2, z * 1.035)], 0.0052, 'pearl', 6, caps=False)
        # radiators on its back, a rack of boxes on the deck
        for x in (-0.055, 0.055):
            g.box(0.09, 0.2, 0.009, 'radiator', (x, 0.035, -a - 0.010), 0.002)
        K.scatter(g, 16, lambda r: T(r.uniform(-0.095, 0.095), h / 2 + 0.021, r.uniform(-0.095, 0.02)), 5, (0.016, 0.045), (0.010, 0.032))
        K.scatter(g, 12, lambda r: T(r.uniform(-0.09, 0.09), -h / 2 - 0.021, r.uniform(-0.09, 0.09)) @ R('x', 180), 6, (0.016, 0.04), (0.008, 0.024))
        # the collar the dish stands on
        g.lathe([(0.03, h / 2 + 0.02), (0.05, h / 2 + 0.022, 'steel'), (0.05, h / 2 + 0.05, ('trim', 0, 0.45)), (0.03, h / 2 + 0.055, 'steel'), (0.022, h / 2 + 0.075, 'pearl')], 20, bevel=0.003, m=T(0, 0, -0.045))
        # engine
        g.lathe([(0.03, -h / 2 - 0.06), (0.052, -h / 2 - 0.055, 'steel'), (0.06, -h / 2 - 0.02, ('trim', 0, 0.45))], 20, bevel=0.002)
        g.put(K.nozzle(0.052, 0.085, 22), T(0, -h / 2 - 0.05, 0))
        return g
    part('s_body', body)
    c.add('s_body', B)

    def cabin():
        """the round room on its front, with a big window: somebody lives here"""
        g = Geo()
        g.lathe([(0.088, 0), (0.092, 0.006, 'steel'), (0.092, 0.018, ('trim', 0, 0.35)), (0.082, 0.022, 'pearl'), (0.082, 0.040, ('hull', 0.62, 0.72)), (0.085, 0.043, 'steel'), (0.085, 0.092, ('windows', 0.06, 0.94, 1.7)), (0.082, 0.096, 'steel'),
                 (0.082, 0.112, 'accent'), (0.066, 0.128, ('hull', 0.05, 0.15)), (0.066, 0.134, 'steel'), (0.057, 0.136, 'steel'), (0.054, 0.128, 'coal')], 32, bevel=0.0024, seed=5)
        # the big round window: eight panes round one, in a thin frame
        n = 8
        X, Y, W, H = ATLAS['where']['panorama']
        q = lambda r, t, y: (r * math.sin(t), y, r * math.cos(t))
        for k in range(n):
            t0, t1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
            u = X + 64 * (3 + k % 3)
            g.face([q(0.027, t0, 0.143), q(0.0565, t0, 0.131), q(0.0565, t1, 0.131), q(0.027, t1, 0.143)], [(u + 16, Y + 64), (u + 9, Y + 24), (u + 55, Y + 24), (u + 48, Y + 64)])
            g.tube([q(0.026, t0, 0.1440), q(0.058, t0, 0.1320)], 0.0022, 'pearl', 5, caps=False)
        g.lathe([(0.0285, 0.1415), (0.0285, 0.1455, 'pearl'), (0.0245, 0.1460, 'pearl'), (0.0245, 0.1435, 'pearl')], 20, bevel=0)
        g.face([q(0.0255, 2 * math.pi * k / 16, 0.1442) for k in range(16)], [(X + 5 * 64 + 32 + 24 * math.sin(2 * math.pi * k / 16), Y + 48 + 24 * math.cos(2 * math.pi * k / 16)) for k in range(16)])
        for k in range(6):
            g.put(K.rail(0.03, 0.009, 0.0024), R('y', 60 * k + 30) @ T(0, 0.031, 0.081) @ R('x', 90))
        return g
    part('s_cabin', cabin)
    c.add('s_cabin', B @ T(0, 0.045, w / 2 - 0.006) @ R('x', 90))

    # two broad wings
    part('s_wing', lambda: K.wing(4, 0.166, 0.37, gap=0.009, root=0.072, seed=2))
    c.joints['wings'] = ((0, 0.01, 0), (1, 0, 0))
    for s in (0, 180):
        c.add('s_wing', T(0, 0.01, 0) @ R('y', s) @ T(big * w / 2 + 0.008, 0, 0) @ (R('x', 90) if s == 0 else R('x', -90)), 'wings')
    part('s_hub', lambda: Geo().lathe([(0.0001, 0), (0.034, 0, 'steel'), (0.034, 0.012, ('trim', 0, 0.34)), (0.022, 0.018, 'steel'), (0.018, 0.036, 'metal'), (0.0001, 0.037, 'metal')], 18, bevel=0.002))
    for s in (1, -1):
        c.add('s_hub', T(s * big * w / 2, 0.01, 0) @ B @ R('z', -90 * s))

    # the big dish
    part('s_dish', lambda: K.dish(0.255, 0.46, 44))
    part('s_neck', lambda: Geo().tube([(0, -0.085, 0), (0, -0.04, 0)], 0.015, 'pearl', 10).box(0.05, 0.03, 0.03, 'steel', (0, -0.045, 0), 0.005))
    y = h / 2 + 0.15
    c.joints['dish'] = ((0, big * (y - 0.09), big * -0.045), (0, 1, 0))
    m = B @ T(0, y, -0.045) @ R('z', -34) @ R('x', 30)
    c.add('s_dish', m, 'dish')
    c.add('s_neck', B @ T(0, y, -0.045) @ R('x', 12), 'dish')

    def bits():
        g = Geo()
        # a telescope looking down past the corner, star trackers, a helix, booms
        g.lathe([(0.022, -0.14), (0.034, -0.142, 'steel'), (0.034, -0.02, 'cloth'), (0.037, -0.018, 'steel'), (0.037, 0.0, 'steel'), (0.03, 0.04, 'pearl'), (0.0001, 0.042, 'pearl')], 18, bevel=0.002, m=T(0.118, -0.14, 0.118) @ R('x', -14) @ R('z', 10))
        g.lathe([(0.0001, -0.12), (0.024, -0.13, 'lens'), (0.031, -0.1425, 'ink')], 18, bevel=0, m=T(0.118, -0.14, 0.118) @ R('x', -14) @ R('z', 10))
        for x in (-0.085, -0.05):
            g.lathe([(0.0001, 0.0), (0.013, 0, 'steel'), (0.013, 0.02, 'pearl'), (0.018, 0.045, 'coal'), (0.015, 0.045, 'ink'), (0.008, 0.02, 'lens'), (0.0001, 0.018, 'lens')], 12, bevel=0.0015, m=T(x, h / 2 + 0.02, 0.085) @ R('x', 32))
        helix = [(0.013 * math.cos(t), 0.02 + t * 0.0044, 0.013 * math.sin(t)) for t in np.linspace(0, 4 * 2 * math.pi, 50)]
        for x, z in ((0.105, 0.085),):
            g.tube(helix, 0.0023, 'copper', 4, m=T(x, h / 2 + 0.02, z))
            g.lathe([(0.02, 0), (0.022, 0.004, 'steel'), (0.0001, 0.007, 'steel')], 14, m=T(x, h / 2 + 0.02, z))
        g.put(K.mast(0.46, 0.0062, 0.45, rings=3), T(-0.105, -h / 2 - 0.02, -0.07) @ R('x', 180) @ R('z', 7))
        g.box(0.02, 0.05, 0.02, 'gold', (-0.105, -h / 2 - 0.04, -0.07), 0.003)
        for a in (45, 225):
            g.put(K.mast(0.2, 0.0042, 0.5, rings=1), T(0, 0, 0) @ R('y', a) @ T(0, 0.12, 0.165) @ R('x', 62))
        return g
    part('s_bits', bits)
    c.add('s_bits', B)
    for k in range(4):
        c.add('quad', B @ R('y', 90 * k + 45) @ T(0, -0.145, 0.166))
        c.add('quad', B @ R('y', 90 * k + 45) @ T(0, 0.15, 0.166))
    for x in (-0.052, 0.052):
        c.add('lamp', B @ T(x, h / 2 + 0.006, w / 2 + 0.022) @ R('x', -20) @ S(1.35))
        c.flood((big * x, big * (h / 2 - 0.004), big * (w / 2 + 0.026)), (0, -1, -0.28), 0.55, 1.1)
    c.light((0.963, 0.01, 0), 'green', 'wings')
    c.light((-0.963, 0.01, 0), 'red', 'wings')
    c.light((big * -0.161, big * -0.657, big * -0.07), 'white')
    c.windows += [((0, big * 0.045, big * (w / 2 + 0.15)), (0, 0, 1), 0.3, 'body')]
    return c


# ---------------------------------------------------------------- the long station

def truss():
    c = Craft('truss')
    bay = 0.075
    part('t_truss', lambda: K.truss(2, bay, 0.082, 0.0068, 'white', 0.0048, last=False))
    for k in range(6):
        for turn in (0, 180):
            c.add('t_truss', R('y', turn) @ T(k * 2 * bay, 0, 0))

    def spine():
        """what rides on the truss: cable trays, boxes, foil blankets, the joints the wings turn on"""
        g = Geo()
        for s in (1, -1):
            g.box(0.80, 0.010, 0.028, 'busy', (s * 0.46, 0.0, 0.0), 0.002)
            for k in range(9):
                x = s * (0.09 + k * bay)
                kind = (k * 5 + (s > 0)) % 4
                if kind == 0:
                    g.box(0.05, 0.034, 0.05, 'foil', (x + s * 0.03, 0.044, 0.0), 0.006, seed=k)
                elif kind == 1:
                    g.box(0.056, 0.022, 0.06, 'white', (x + s * 0.03, 0.044, 0), 0.004, top='machinery', seed=k)
                elif kind == 2:
                    g.box(0.05, 0.05, 0.012, 'radiator', (x + s * 0.03, 0.0, 0.043), 0.002, seed=k)
        for x in (0.50, 0.775):
            for s in (1, -1):
                g.lathe([(0.0001, -0.075), (0.02, -0.075, 'steel'), (0.024, -0.05, ('trim', 0, 0.4)), (0.044, -0.046, 'pearl'), (0.044, 0.046, 'foil'), (0.024, 0.05, 'pearl'), (0.02, 0.075, ('trim', 0, 0.4)), (0.0001, 0.075, 'steel')], 20, bevel=0.003, m=T(s * x, 0, 0), seed=int(x * 100) + s)
        for s in (1, -1):
            g.box(0.03, 0.095, 0.095, 'white', (s * 0.905, 0, 0), 0.008, front='machinery', back='machinery')
            g.box(0.012, 0.07, 0.07, 'accent', (s * 0.925, 0, 0), 0.004)
        return g
    part('t_spine', spine)
    c.add('t_spine')

    # wings stand up and down: the inner ones longer, so it reads like a tall ladder
    part('t_long', lambda: K.wing(4, 0.142, 0.180, root=0.055, seed=5))
    part('t_short', lambda: K.wing(3, 0.128, 0.156, root=0.055, seed=6))
    for i, (x, kind) in enumerate(((-0.775, 't_short'), (-0.50, 't_long'), (0.50, 't_long'), (0.775, 't_short'))):
        c.joints[f'wings{i}'] = ((x, 0, 0), (0, 1, 0))
        for s in (1, -1):
            c.add(kind, T(x, s * 0.074, 0) @ R('z', 90 * s) @ R('x', 90), f'wings{i}')

    # the rooms: a cross of modules hanging in front and behind, below the truss
    part('t_modA', lambda: K.module(0.36, 0.092, [(0.55, ('hull', 0.04, 0.5)), (0.95, ('windows', 0, 1, 1.5)), (0.9, ('hull', 0.5, 0.96)), (0.35, 'accent')], 30, seed=3))
    part('t_modB', lambda: K.module(0.30, 0.084, [(0.8, ('busy', 0.02, 0.62)), (0.9, ('windows', 0, 1, 1.5)), (0.6, 'cloth')], 30, seed=8))
    part('t_modC', lambda: K.module(0.27, 0.098, [(0.7, 'cloth'), (1.0, ('panorama', 0, 1, 1.4)), (0.5, ('hull', 0.05, 0.35))], 32, seed=5))
    y = -0.145

    def node():
        g = Geo()
        g.lathe([(0.045, -0.095), (0.066, -0.086, 'steel'), (0.084, -0.064, 'pearl'), (0.084, 0.064, ('hull', 0.1, 0.6)), (0.066, 0.086, 'pearl'), (0.045, 0.095, 'steel')], 32, bevel=0.003, m=T(0, y, 0))
        for a in range(4):
            g.lathe([(0.04, 0.06), (0.060, 0.06, 'steel'), (0.060, 0.084, 'pearl'), (0.064, 0.086, 'steel'), (0.064, 0.097, ('trim', 0, 0.33)), (0.04, 0.098, 'steel')], 24, bevel=0.002, m=T(0, y, 0) @ R('y', 90 * a) @ R('x', 90))
        for x in (-0.045, 0.045):
            for z in (-0.036, 0.036):
                g.tube([(x, -0.04, z), (x * 0.9, y + 0.07, z)], 0.0072, 'pearl', 6, caps=False)
        return g
    part('t_node', node)
    c.add('t_node')
    c.add('t_modA', T(0, y, 0.095) @ R('x', 90))
    c.add('t_modB', T(0, y, -0.095) @ R('x', -90))
    c.add('t_modB', T(0.095, y, 0) @ R('z', -90) @ R('y', 40))
    c.add('t_modC', T(-0.095, y, 0) @ R('z', 90) @ R('y', 70))
    c.add('t_modC', T(0, y - 0.095, 0) @ R('x', 180) @ R('y', 20))
    c.add('port', T(0, y, 0.45) @ R('x', 90) @ S(0.95))
    c.joints['ferry'] = ((0, y, 0.595), (0, 1, 0))
    c.add('capsule', T(0, y, 0.595) @ R('x', -90) @ R('y', 45) @ S(1.12), 'ferry')
    c.light((0, y, 0.695), 'white', 'ferry')
    c.flight = dict(nose=(0, 0, -1), points=[(0, y, 0.595), (0, y, 0.70), (0.03, y - 0.02, 0.78), (0.17, y - 0.08, 0.80), (0.42, -0.24, 0.66), (0.66, -0.12, 0.48), (0.66, 0.18, 0.44), (0.40, 0.42, 0.50), (0.0, 0.50, 0.52), (-0.40, 0.42, 0.50), (-0.66, 0.16, 0.44), (-0.64, -0.14, 0.50), (-0.40, -0.26, 0.68), (-0.14, y - 0.08, 0.82), (-0.02, y - 0.01, 0.80), (0, y, 0.70), (0, y, 0.595)])
    c.add('port', T(0, y - 0.36, 0) @ R('x', 180) @ S(0.9))
    c.add('port', T(0.39, y, 0) @ R('z', -90) @ S(0.9))

    def cupola():
        g = Geo()
        X, Y, W, H = ATLAS['where']['panorama']
        n = 6
        g.lathe([(0.058, 0.0), (0.06, 0.01, 'steel'), (0.055, 0.014, 'pearl')], 24, bevel=0.002)
        q = lambda r, t, yy: (r * math.sin(t), yy, r * math.cos(t))
        for k in range(n):
            t0, t1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
            u = X + 64 * (2 + k * 4)
            g.face([q(0.054, t0, 0.014), q(0.054, t1, 0.014), q(0.034, t1, 0.043), q(0.034, t0, 0.043)], [(u + 8, Y + 74), (u + 56, Y + 74), (u + 50, Y + 22), (u + 14, Y + 22)])
            g.tube([q(0.055, t0, 0.013), q(0.035, t0, 0.044)], 0.0036, 'pearl', 5)
            g.tube([q(0.035, t0, 0.044), q(0.035, t1, 0.044)], 0.0036, 'pearl', 5)
        g.lathe([(0.034, 0.043), (0.0001, 0.045, 'lamp')], 12)
        return g
    part('t_cupola', cupola)
    c.add('t_cupola', T(-0.36, y, 0) @ R('z', 90) @ S(1.2))

    # heat panels hanging behind, a crane, a dish, masts
    for s in (1, -1):
        c.add('radiator', T(s * 0.255, -0.045, -0.02) @ R('z', -90) @ R('x', 90) @ S(1.25, 1.25, 1.1))
        c.add('radiator', T(s * 0.255, 0.045, -0.02) @ R('z', 90) @ R('x', 90) @ S(0.95, 1, 1.1))

    def crane():
        g = Geo()
        P = [(0.12, 0.045, 0.02), (0.12, 0.10, 0.03), (0.055, 0.215, 0.05), (-0.055, 0.17, 0.12), (-0.062, 0.135, 0.14)]
        for a, b in zip(P[:-1], P[1:]):
            g.tube([a, b], 0.0088, 'white', 8)
        for p in P[:4]:
            g.ball(0.0145, 'steel', 12, 6, m=T(*p))
        g.box(0.03, 0.012, 0.03, 'steel', P[0], 0.003)
        g.box(0.02, 0.02, 0.012, 'accent', P[4], 0.003)
        g.put(K.mast(0.26, 0.0055, 0.4, rings=2), T(-0.16, 0.04, 0.0))
        g.put(K.mast(0.17, 0.0045, 0.5, rings=1), T(-0.19, 0.04, 0.02))
        return g
    part('t_crane', crane)
    c.add('t_crane')
    c.joints['dish'] = ((0.19, 0.04, 0), (0, 1, 0))
    part('t_neck', lambda: Geo().tube([(0, 0, 0), (0, 0.065, 0)], 0.01, 'pearl', 8).box(0.03, 0.02, 0.03, 'steel', (0, 0.008, 0), 0.004))
    c.add('t_neck', T(0.19, 0.04, 0), 'dish')
    c.add('dish', T(0.19, 0.135, 0.0) @ R('x', 48) @ S(0.72), 'dish')
    for x in (-0.35, 0.35):
        c.add('lamp', T(x, -0.04, 0.05) @ R('x', 25) @ S(1.3))
    c.flood((-0.02, -0.045, 0.16), (0, -1, 0.1), 0.7, 0.8)
    c.flood((-0.12, -0.045, 0.06), (-0.4, -1, -0.2), 0.7, 0.8)
    c.flood((0.12, -0.045, 0.06), (0.4, -1, -0.2), 0.7, 0.8)
    c.add('lamp', T(0, -0.035, 0.05) @ R('x', -20) @ S(1.3))
    c.light((0.935, 0, 0), 'green')
    c.light((-0.935, 0, 0), 'red')
    c.light((-0.16, 0.305, 0), 'white')
    c.light((0, y - 0.42, 0), 'amber')
    c.windows += [((-0.43, y, 0), (-1, 0, 0), 0.4, 'body')]
    return c


# ---------------------------------------------------------------- the garden

def blob(r, skin, seed, squash=0.85, rough=0.3, detail=2, leaves=46, size=0.02):
    """a clump of leaves: a knobbly ball with loose leaves sticking out of it"""
    import bmesh
    import bpy
    from mathutils import Vector, noise
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
    off = Vector((seed * 5.7, seed * 1.9, seed * 0.7))
    for v in bm.verts:
        n = v.co.normalized()
        v.co = n * (1 + rough * noise.noise(n * 2.1 + off) + rough * 0.6 * noise.noise(n * 5.2 + off))
        v.co.y *= squash
        if v.co.y < -0.35:
            v.co.y = -0.35 + (v.co.y + 0.35) * 0.3
    g = Geo()
    X, Y, W, H = ATLAS['where'][skin]
    sc = min(1000.0, 56 / r / 1.35)

    def uv(p, ax):
        a, b = [(p[2], p[1]), (p[0], p[2]), (p[0], p[1])][ax]
        return (X + W / 2 + a * r * sc, Y + H / 2 - b * r * sc)
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        g.face([v.co * r for v in f.verts], [uv(v.co, ax) for v in f.verts])
    pts = [v.co.copy() for v in bm.verts if v.co.y > -0.3]
    bm.free()
    for i in range(leaves):
        p = rnd.choice(pts)
        n = p.normalized()
        t = n.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))).normalized()
        d = (n * rnd.uniform(0.4, 1.0) + t * rnd.uniform(0.3, 0.9)).normalized()
        s = d.cross(n).normalized() if d.cross(n).length > 0.01 else t
        l, w = size * rnd.uniform(0.7, 1.3), size * rnd.uniform(0.34, 0.5)
        o = p * r * 0.93
        P = [o, o + d * l * 0.5 + s * w, o + d * l, o + d * l * 0.5 - s * w]
        u0, v0 = X + rnd.uniform(8, W - 34), Y + rnd.uniform(8, H - 34)
        U = [(u0, v0), (u0 + 12, v0 + 12), (u0 + 24, v0 + 24), (u0 + 12, v0)]
        g.face(P, U)
        g.face(P[::-1], U[::-1])
    return g


def leafy(name, middles):
    """leaves are lit as one round clump, not each on its own: that's what makes a small tree look soft"""
    M = np.asarray(middles, np.float32)

    def soft(P, N, U):
        leaf = np.zeros(len(P), bool)
        q = U
        for k in ('leafA', 'leafB', 'leafC', 'bloom'):
            x, y, w, h = ATLAS['where'][k]
            leaf |= (q[:, 0] >= x) & (q[:, 0] <= x + w) & (q[:, 1] >= y) & (q[:, 1] <= y + h)
        d = P[:, None] - M[None]
        i = np.linalg.norm(d, axis=2).argmin(1)
        out = d[np.arange(len(P)), i]
        out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
        out[:, 1] += 0.25
        out += 0.38 * np.sin(U[:, :1] * [9100, 7300, 8300] + U[:, 1:] * [5900, 9700, 6700])   # each leaf a little its own way
        return np.where(leaf[:, None], out, N)
    SOFT[name] = soft


def tree(name, h, crown, skins, seed, clumps=9):
    rnd = random.Random(seed)
    g = Geo()
    lean = rnd.uniform(-0.1, 0.1)
    top = (lean * h, h * 0.60, rnd.uniform(-0.05, 0.05) * h)
    g.tube([(0, -0.012, 0), (lean * h * 0.15, h * 0.22, 0.004), (lean * h * 0.5, h * 0.42, 0.0), top], h * 0.042, 'bark', 7, taper=0.5)
    middles = []
    for k in range(clumps):
        if k == 0:
            p, r = (top[0], h * 0.86, top[2]), 0.56
        elif k <= clumps // 2 + 1:
            a = 2 * math.pi * k / (clumps // 2 + 1) + rnd.uniform(-0.3, 0.3)
            d, r = crown * rnd.uniform(0.60, 0.80), rnd.uniform(0.40, 0.52)
            p = (top[0] + d * math.sin(a), h * (0.60 + rnd.uniform(-0.06, 0.08)), top[2] + d * math.cos(a))
            g.tube([(top[0] * 0.7, h * 0.38, top[2] * 0.7), (p[0] * 0.6 + top[0] * 0.4, p[1] - 0.035, p[2] * 0.6 + top[2] * 0.4), (p[0], p[1] - 0.008, p[2])], h * 0.016, 'bark', 5, taper=0.5, caps=False)
        else:
            a = 2.4 * k + rnd.uniform(-0.4, 0.4)
            d, r = crown * rnd.uniform(0.35, 0.5), rnd.uniform(0.42, 0.55)
            p = (top[0] + d * math.sin(a), h * (0.76 + rnd.uniform(-0.03, 0.05)), top[2] + d * math.cos(a))
        middles.append(p)
        g.put(blob(crown * r, rnd.choice(skins), seed * 13 + k, detail=2, rough=0.5, leaves=60, size=0.0135), T(*p) @ R('y', rnd.uniform(0, 360)))
    leafy(name, middles)
    return g


def ground(x, z):
    """the lie of the land under the glass"""
    r = math.hypot(x, z)
    hill = 0.075 * math.exp(-((x + 0.13) ** 2 + (z + 0.17) ** 2) / 0.035) + 0.03 * math.exp(-((x - 0.25) ** 2 + (z + 0.12) ** 2) / 0.02)
    pond = -0.034 * math.exp(-(((x - 0.13) / 1.25) ** 2 + (z - 0.17) ** 2) / 0.0085)
    return (hill + pond + 0.006 * math.sin(x * 21 + z * 9) * math.cos(z * 17)) * min(1, (0.47 - r) / 0.06 if r < 0.47 else 0)


FLOOR = 0.012


def garden():
    c = Craft('garden')
    RD = 0.485                                   # the glass

    def shell():
        """an eighth of it (everything here comes round eight times)"""
        g = Geo()
        half = 22.5
        # the rim the glass stands in: a ring of rooms with windows all round
        g.lathe([(0.40, -0.112), (0.500, -0.112, ('busy', 0.05, 0.5)), (0.528, -0.092, 'pearl'), (0.533, -0.088, 'steel'), (0.533, -0.036, ('panorama', 0, 1, 1.62)), (0.528, -0.032, 'steel'), (0.528, -0.012, 'accent'), (0.520, 0.006, ('trim', 0, 0.4)), (0.505, 0.016, 'pearl'), (0.492, 0.018, 'steel'), (0.482, 0.012, 'steel'), (0.44, 0.010, 'planks')], 12, -half, half, bevel=0.003, seed=7)
        # the bowl below: plates, then foil
        g.lathe([(0.150, -0.362), (0.178, -0.350, 'steel'), (0.184, -0.342, ('trim', 0, 0.4)), (0.188, -0.330, 'steel'), (0.262, -0.268, 'foil'), (0.330, -0.205, 'foil'), (0.338, -0.198, 'steel'), (0.345, -0.190, ('trim', 0, 0.34)), (0.415, -0.142, ('hull', 0.05, 0.4)), (0.470, -0.118, ('hull', 0.5, 0.8)), (0.50, -0.112, 'steel')], 8, -half, half, bevel=0.003, seed=11)
        for k in (-1, 1):                         # frames down the bowl
            a = math.radians(11.25 * k)
            g.tube([(r * math.sin(a), y, r * math.cos(a)) for r, y in ((0.505, -0.106), (0.42, -0.146), (0.335, -0.208), (0.186, -0.340))], 0.0062, 'pearl', 6)
        g.box(0.045, 0.02, 0.03, 'machinery', (0, 0, 0), 0.004, m=R('y', -11) @ T(0, -0.165, 0.395) @ R('x', 34), seed=1)
        g.box(0.03, 0.012, 0.05, 'white', (0, 0, 0), 0.003, m=R('y', 9) @ T(0, -0.166, 0.392) @ R('x', 34), seed=2)
        g.box(0.03, 0.03, 0.022, 'pearl', (0, 0, 0), 0.004, m=T(0, -0.285, 0.252) @ R('x', 42), seed=3)
        g.box(0.018, 0.02, 0.018, 'steel', (0, 0, 0), 0.003, m=R('y', 14) @ T(0, -0.255, 0.292) @ R('x', 42), seed=4)
        g.put(K.rail(0.05, 0.010, 0.0026), R('y', 5) @ T(0, -0.022, 0.528) @ R('x', 90))
        return g
    part('g_shell', shell)

    def stalk():
        """a drum of rooms and tanks, the way in, an engine"""
        g = Geo()
        g.lathe([(0.05, -0.60), (0.078, -0.594, 'steel'), (0.082, -0.56, ('trim', 0, 0.4)), (0.074, -0.55, 'steel'), (0.074, -0.49, ('windows', 0, 1, 1.5)), (0.082, -0.484, 'steel'), (0.094, -0.44, ('hull', 0.05, 0.25)), (0.094, -0.41, 'accent'), (0.112, -0.392, 'pearl'), (0.112, -0.37, ('trim', 0, 0.4)), (0.15, -0.36, 'steel')], 36, bevel=0.003, seed=3)
        for k in range(6):
            m = R('y', 60 * k)
            g.ball(0.044, 'gold' if k % 2 else 'cloth', 14, 8, m=m @ T(0, -0.405, 0.142))
            g.tube([(0, -0.40, 0.09), (0, -0.40, 0.15)], 0.006, 'pearl', 6, m=m)
        g.put(K.nozzle(0.055, 0.08, 20), T(0, -0.60, 0))
        for k in range(3):
            g.put(K.mast(0.17, 0.0055, 0.45, rings=2), R('y', 120 * k + 60) @ T(0, -0.575, 0.07) @ R('x', 155))
        return g
    part('g_stalk', stalk)
    c.add('g_stalk')

    top = 74
    crown, brow = RD * math.cos(math.radians(top)), 0.014 + RD * math.sin(math.radians(top))

    def ribs():
        """one rib of the dome and the stretch up to the next"""
        g = Geo()
        g.tube([(0, 0.014 + RD * math.sin(math.radians(e)), RD * math.cos(math.radians(e))) for e in np.linspace(0, top, 11)], 0.0062, 'white', 6, caps=False)
        for e in (24, 50):
            q, y = RD * math.cos(math.radians(e)), 0.014 + RD * math.sin(math.radians(e))
            g.tube([(q * math.sin(t), y, q * math.cos(t)) for t in np.linspace(0, math.pi / 6, 5)], 0.0052, 'white', 6, caps=False)
        return g

    def cap():
        g = Geo()
        q, y = crown, brow
        g.lathe([(q - 0.004, y - 0.016), (q + 0.012, y - 0.012, 'steel'), (q + 0.012, y + 0.004, ('trim', 0, 0.4)), (q - 0.002, y + 0.014, 'pearl'), (0.062, y + 0.022, ('hull', 0.05, 0.2)), (0.058, y + 0.034, 'accent'), (0.03, y + 0.042, 'pearl'), (0.012, y + 0.05, 'steel'), (0.0001, y + 0.052, 'steel')], 32, bevel=0.002)
        g.lathe([(0.0001, y - 0.018), (q - 0.03, y - 0.018, 'lamp'), (q - 0.004, y - 0.016, 'steel')], 24)
        g.put(K.mast(0.17, 0.0055, 0.4, rings=2), T(0, y + 0.05, 0))
        for k in range(4):
            g.put(K.mast(0.05, 0.003, 0.7, rings=0), R('y', 90 * k + 30) @ T(0, y + 0.02, 0.08) @ R('x', 20))
        return g
    part('g_cap', cap)
    c.add('g_cap')
    part('g_ribs', ribs)
    for k in range(12):
        c.add('g_ribs', R('y', 30 * k))
    c.light((0, brow + 0.225, 0), 'white')

    def glass():
        g = Geo()
        X, Y0, W, H = ATLAS['where']['lens']
        rows, seg = 10, 48
        for i in range(rows):
            e0, e1 = math.radians(74 * i / rows), math.radians(74 * (i + 1) / rows)
            for k in range(seg):
                a, b = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
                q = lambda e, t: (RD * 0.997 * math.cos(e) * math.sin(t), 0.014 + RD * 0.997 * math.sin(e), RD * 0.997 * math.cos(e) * math.cos(t))
                g.face([q(e0, a), q(e0, b), q(e1, b), q(e1, a)], [(X + 64, Y0 + 64)] * 4)
        return g
    part('g_glass', glass)
    c.add('g_glass', None, 'glass')

    def land():
        g = Geo()
        X, Y0, W, H = ATLAS['where']['grass']
        rnd = random.Random(4)
        rings, seg = 15, 56
        rad = [0.452 * (i / rings) ** 0.85 for i in range(rings + 1)]

        def at(i, k):
            t = 2 * math.pi * k / seg
            x, z = rad[i] * math.sin(t), rad[i] * math.cos(t)
            return (x, FLOOR + ground(x, z), z)

        def kind(x, z):
            path = abs(z - (0.10 + 0.10 * math.sin(x * 7 + 0.6)))
            if ((x - 0.13) / 1.25) ** 2 + (z - 0.17) ** 2 < 0.0125:
                return 'soil'
            if path < 0.024 and x < 0.02 or abs(x + 0.045 + 0.05 * math.sin(z * 9)) < 0.020 and 0.10 < z:
                return 'stone'
            return 'grass'
        for i in range(rings):
            for k in range(seg):
                P = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)]
                mx, mz = sum(p[0] for p in P) / 4, sum(p[2] for p in P) / 4
                X, Y0, W, H = ATLAS['where'][kind(mx, mz)]
                ox, oy = X + W / 2 + rnd.uniform(-26, 26), Y0 + H / 2 + rnd.uniform(-26, 26)
                U = [(ox + (p[0] - mx) * 900, oy + (p[2] - mz) * 900) for p in P]
                if i == 0:
                    P, U = P[1:], U[1:]
                    P, U = [at(0, 0), P[0], P[1]], [U[2], U[0], U[1]]
                g.face(P, U)
        # the pond
        X, Y0, W, H = ATLAS['where']['water']
        w = [(0.13 + 0.112 * math.sin(t) * (1 + 0.08 * math.sin(3 * t)), FLOOR - 0.012, 0.17 + 0.086 * math.cos(t) * (1 + 0.1 * math.cos(2 * t + 1))) for t in np.linspace(0, 2 * math.pi, 25)[:-1]]
        g.face(w, [(X + W / 2 + (p[0] - 0.13) * 500, Y0 + H / 2 + (p[2] - 0.17) * 500) for p in w])
        for k in range(20):       # stones round it
            t = 2 * math.pi * k / 20 + rnd.uniform(-0.1, 0.1)
            r = rnd.uniform(0.008, 0.016)
            x, z = 0.13 + 0.118 * math.sin(t) * (1 + 0.08 * math.sin(3 * t)), 0.17 + 0.092 * math.cos(t) * (1 + 0.1 * math.cos(2 * t + 1))
            g.ball(r, 'stone', 7, 4, m=T(x, FLOOR + ground(x, z) * 0.4 + 0.001, z) @ R('y', rnd.uniform(0, 360)) @ S(1.3, 0.75, 1))
        # vegetable beds
        for j in range(3):
            m = T(0.29 - 0.02 * j * j, FLOOR + 0.012, 0.0 - j * 0.085) @ R('y', 12 + 10 * j)
            g.box(0.13, 0.022, 0.058, 'planks', (0, 0, 0), 0.003, top='soil', m=m)
        return g
    part('g_land', land)
    c.add('g_land')

    def house():
        g = Geo()
        w, d, h, up = 0.150, 0.110, 0.072, 0.055
        g.box(w + 0.03, 0.012, d + 0.05, 'planks', (0, 0.0, 0.01), 0.003)
        g.box(w, h, d, 'plaster', (0, h / 2 + 0.005, 0), 0.003)
        y = h + 0.005
        X, Y0, W, H = ATLAS['where']['plaster']
        for s in (1, -1):      # gables
            P = [(s * w / 2, y, s * d / 2), (s * w / 2, y, -s * d / 2), (s * w / 2, y + up, 0)]
            g.face(P, [(X + 10, Y0 + 90), (X + 110, Y0 + 90), (X + 60, Y0 + 40)])
        slope = math.degrees(math.atan2(up, d / 2))
        L = math.hypot(up, d / 2) + 0.022
        for s in (1, -1):
            g.box(w + 0.03, 0.008, L, 'roof', (0, 0, L / 2 - 0.0), 0.002, m=T(0, y + up + 0.004, 0) @ R('y', 0 if s > 0 else 180) @ R('x', slope))
        g.box(w + 0.034, 0.008, 0.010, 'bark', (0, y + up + 0.007, 0), 0.002)
        g.box(0.02, 0.06, 0.02, 'stone', (0.045, y + up * 0.9, -0.022), 0.002)
        z = d / 2 + 0.001
        g.box(0.026, 0.048, 0.004, 'bark', (0, 0.034, z), 0.001)
        for x in (-0.045, 0.045):
            g.box(0.036, 0.032, 0.004, 'white', (x, 0.045, z), 0.001)
            for a in (-0.0082, 0.0082):
                g.box(0.0135, 0.025, 0.003, 'lamp', (x + a, 0.045, z + 0.0018), 0)
        for s in (1, -1):
            g.box(0.004, 0.032, 0.04, 'white', (s * (w / 2 + 0.001), 0.045, 0), 0.001)
            for a in (-0.0095, 0.0095):
                g.box(0.003, 0.025, 0.016, 'lamp', (s * (w / 2 + 0.0028), 0.045, a), 0)
        for x in (-0.03, 0.03):
            g.box(0.036, 0.032, 0.004, 'white', (x, 0.045, -z), 0.001)
            g.box(0.029, 0.025, 0.003, 'lamp', (x, 0.045, -z - 0.0018), 0)
        g.ball(0.0055, 'lamp', 8, 5, m=T(0.02, 0.066, z + 0.006))
        return g
    part('g_house', house)
    hx, hz = -0.135, -0.165
    hy = FLOOR + ground(hx, hz) - 0.004
    turn = R('y', 28)
    HM = T(hx, hy, hz) @ turn
    c.add('g_house', HM)

    greens = ['leafA', 'leafB', 'leafC']
    part('g_tree0', lambda: tree('g_tree0', 0.30, 0.112, ['leafA', 'leafA', 'leafB'], 3, 12))
    part('g_tree1', lambda: tree('g_tree1', 0.22, 0.082, ['leafC', 'leafA'], 8, 9))
    part('g_tree2', lambda: tree('g_tree2', 0.19, 0.074, ['bloom'], 15, 9))

    def fir():
        g = Geo().tube([(0, -0.01, 0), (0, 0.07, 0)], 0.008, 'bark', 6)
        rnd = random.Random(2)
        for i in range(5):
            y, r = 0.045 + i * 0.036, 0.058 * (1 - i * 0.18)
            n = 11
            X, Y0, W, H = ATLAS['where']['leafC']
            for k in range(n):
                a, b, m = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n, 2 * math.pi * (k + 0.5) / n
                rr = r * rnd.uniform(0.85, 1.15)
                tip, mid = (0, y + 0.052, 0), (rr * math.sin(m), y - 0.008, rr * math.cos(m))
                A, B = (r * 0.62 * math.sin(a), y + 0.004, r * 0.62 * math.cos(a)), (r * 0.62 * math.sin(b), y + 0.004, r * 0.62 * math.cos(b))
                u = X + 10 + rnd.uniform(0, 60)
                g.face([tip, A, mid, B], [(u + 20, Y0 + 20), (u, Y0 + 80), (u + 20, Y0 + 100), (u + 40, Y0 + 80)])
            g.lathe([(0.0001, y - 0.002), (r * 0.6, y + 0.002, 'leafC')], n)
        return g
    part('g_fir', fir)
    for k in range(3):
        part(f'g_bush{k}', lambda k=k: blob(0.033, greens[k], 40 + k, 0.8, detail=2, rough=0.5, leaves=54, size=0.0135))
        leafy(f'g_bush{k}', [(0, -0.01, 0)])

    def flowers():
        g = blob(0.024, 'leafC', 50, 0.7, detail=1, leaves=26, size=0.012)
        return g.put(blob(0.027, 'bloom', 51, 0.75, detail=1, leaves=44, size=0.010).only_loose())
    part('g_flowers', flowers)
    leafy('g_flowers', [(0, -0.01, 0)])
    part('g_crop', lambda: blob(0.012, 'leafB', 52, 1.0, detail=1, leaves=18, size=0.017))
    leafy('g_crop', [(0, -0.01, 0)])

    def plant(name, x, z, k=1.0, a=0.0):
        c.add(name, T(x, FLOOR + ground(x, z), z) @ R('y', a) @ S(k))
    plant('g_tree0', 0.055, -0.06, 1.12, 20)
    plant('g_tree1', -0.30, 0.03, 1.0, 80)
    plant('g_tree2', -0.13, 0.27, 1.0, 10)
    plant('g_tree1', 0.10, -0.33, 0.9, 200)
    plant('g_tree2', 0.33, 0.13, 0.86, 140)
    for x, z, k in ((-0.29, -0.23, 1.0), (-0.34, -0.14, 0.8), (-0.05, -0.36, 0.85), (0.24, -0.29, 0.95), (0.27, 0.27, 0.75)):
        plant('g_fir', x, z, k, x * 900)
    rnd = random.Random(9)
    for i in range(26):
        a, r = i * 2 * math.pi / 26 + rnd.uniform(-0.08, 0.08), rnd.uniform(0.385, 0.425)
        plant('g_flowers' if i % 5 == 2 else f'g_bush{i % 3}', r * math.sin(a), r * math.cos(a), rnd.uniform(0.7, 1.15), rnd.uniform(0, 360))
    for x, z, n, k in ((-0.03, -0.11, 'g_bush0', 0.7), (-0.215, -0.10, 'g_flowers', 0.9), (-0.06, -0.22, 'g_flowers', 0.8), (0.02, 0.25, 'g_bush1', 0.8), (0.24, 0.10, 'g_bush2', 0.8), (-0.20, 0.17, 'g_bush1', 0.9), (0.03, 0.09, 'g_flowers', 0.7), (-0.33, 0.12, 'g_flowers', 0.8)):
        plant(n, x, z, k, x * 700)
    for j in range(3):
        m = T(0.29 - 0.02 * j * j, FLOOR + 0.028, -j * 0.085) @ R('y', 12 + 10 * j)
        for q in range(5):
            c.add('g_crop', m @ T(-0.048 + q * 0.024, 0, 0) @ R('y', q * 70) @ S(0.95))

    def bulbs():
        """a string of little lamps from the house to the big tree and on to the next, and lanterns on the path"""
        g = Geo()
        a = np.array((HM @ np.array([0.07, 0.115, 0.05, 1]))[:3])
        P = [a, np.array([0.055, FLOOR + 0.20, -0.03]), np.array([-0.128, FLOOR + 0.155, 0.25]), np.array([-0.30, FLOOR + 0.165, 0.03]), np.array((HM @ np.array([-0.075, 0.115, 0.05, 1]))[:3])]
        for p, q in zip(P[:-1], P[1:]):
            pts = [p + (q - p) * t - np.array([0, 0.045 * 4 * t * (1 - t), 0]) for t in np.linspace(0, 1, 9)]
            g.tube(pts, 0.0014, 'coal', 4, caps=False)
            for r in pts[1:-1]:
                g.ball(0.0062, 'lamp', 7, 4, m=T(r[0], r[1] - 0.006, r[2]))
        for x, z in ((-0.075, 0.14), (0.0, 0.30), (0.20, 0.06), (-0.24, 0.12)):
            y = FLOOR + ground(x, z)
            g.tube([(x, y, z), (x, y + 0.05, z)], 0.003, 'coal', 5)
            g.ball(0.0078, 'lamp', 8, 5, m=T(x, y + 0.056, z))
            g.lathe([(0.011, 0.0), (0.0001, 0.007, 'coal')], 8, m=T(x, y + 0.062, z))
        g.box(0.05, 0.004, 0.016, 'planks', (0, 0.016, 0), 0.001, m=T(0.02, FLOOR, 0.17) @ R('y', 80))
        for s in (-0.02, 0.02):
            g.box(0.004, 0.016, 0.014, 'coal', (s, 0.008, 0), 0, m=T(0.02, FLOOR, 0.17) @ R('y', 80))
        return g
    part('g_bulbs', bulbs)
    c.add('g_bulbs')

    # light inside: the big lamp in the roof, lanterns, the house's windows
    for x, z in ((0, 0), (-0.2, -0.12), (0.2, 0.12), (0.18, -0.2), (-0.16, 0.2)):
        c.flood((x * 0.3, 0.45, z * 0.3), (x, -1, z), 0.98, 11.0)
    for x, z in ((-0.075, 0.14), (0.0, 0.30), (0.20, 0.06), (-0.24, 0.12)):
        c.flood((x, FLOOR + ground(x, z) + 0.054, z), (0, -1, 0), 1.0, 0.9)
    for x in (-0.045, 0.045):
        p = (HM @ np.array([x, 0.05, 0.07, 1]))[:3]
        c.flood(p, HM[:3, :3] @ np.array([0, -0.5, 1.0]), 0.9, 0.9)
        c.light((HM @ np.array([x, 0.045, 0.062, 1]))[:3], 'warm')
    p = (HM @ np.array([0.09, 0.05, 0, 1]))[:3]
    c.flood(p, HM[:3, :3] @ np.array([1, -0.5, 0]), 0.9, 0.7)

    # petals: solar panels round it like a lotus, and smaller white ones between, lower down
    def petal():
        g = Geo()
        X, Y0, W, H = ATLAS['where']['cells']
        cx, cy = ATLAS['cells']
        pw, ph = W / cx, H / cy
        cuts = [0.0, 0.125, 0.25, 0.372]
        wid = lambda x: 0.085 + 0.088 * math.sin(min(1, x / 0.30) * math.pi / 2) - (0.03 * max(0, (x - 0.25) / 0.122) ** 2)
        t = 0.007
        for i in range(3):
            x0, x1 = cuts[i] + 0.004, cuts[i + 1] - 0.004
            a, b = wid(x0), wid(x1)
            lean = R('z', (-0.8, 0.6, -0.4)[i])
            q = Geo()
            for up, name in ((1, 'cells'), (-1, 'cellsBack')):
                BX, BY, BW, BH = ATLAS['where'][name]
                y = up * t * 0.3
                P = [(x0, y, a), (x1, y, b), (x1, y, -b), (x0, y, -a)]
                U = [(BX + BW / 2 - p[2] * 1000, BY + 6 + (i % 2) * 118 + (p[0] - x0) * 1000) for p in P]
                q.face(P if up > 0 else P[::-1], U if up > 0 else U[::-1])
            for s in (1, -1):
                q.tube([(x0, 0, s * a), (x1, 0, s * b)], 0.0046, 'metal', 5)
            q.tube([(x0, 0, -a), (x0, 0, a)], 0.0042, 'metal', 5)
            q.tube([(x1, 0, -b), (x1, 0, b)], 0.0042, 'metal', 5)
            g.put(q, T(0, 0, 0) @ lean)
        g.tube([(-0.03, -0.012, 0), (0.36, -0.012, 0)], 0.0075, 'pearl', 6)
        for z in (0.05, -0.05):
            g.tube([(-0.03, -0.012, z * 0.4), (0.10, -0.010, z * 1.5)], 0.0045, 'metal', 5)
        return g
    part('g_petal', petal)

    def sepal():
        g = Geo()
        r = K.radiator(0.26, 0.105, 3, 1)
        return g.put(r)
    part('g_sepal', sepal)
    for k in range(8):
        c.add('g_shell', R('y', 45 * k))
        c.add('g_petal', R('y', 45 * k + 22.5) @ T(0.553, -0.062, 0) @ R('z', 11))
        c.add('g_sepal', R('y', 45 * k) @ T(0.475, -0.128, 0) @ R('z', -14))
        a = math.radians(45 * k + 22.5)
        if k % 2 == 0:
            c.light((0.925 * math.cos(a), 0.012, -0.925 * math.sin(a)), ('amber', 'green', 'amber', 'red')[k // 2])
    P = R('y', 30)
    c.add('port', P @ T(0, -0.468, 0.078) @ R('x', 90) @ S(0.62))
    d = P[:3, 2]
    dock = (d[0] * 0.172, -0.468, d[2] * 0.172)
    c.joints['ferry'] = (dock, (0, 1, 0))
    c.add('capsule', T(*dock) @ P @ R('x', -90) @ S(0.74), 'ferry')
    c.light((d[0] * 0.24, -0.468, d[2] * 0.24), 'white', 'ferry')
    c.flight = dict(nose=tuple(-d), points=[dock, (d[0] * 0.27, -0.470, d[2] * 0.27), (d[0] * 0.35, -0.482, d[2] * 0.35)] + around(48, 372, 0.52, -0.54, 11, 0.02) + [(d[0] * 0.40, -0.50, d[2] * 0.40), (d[0] * 0.27, -0.470, d[2] * 0.27), dock])
    for k in range(8):
        m = R('y', 45 * k)
        c.add('lamp', m @ T(0, -0.120, 0.512) @ R('x', 28) @ S(1.3))
        c.flood((m @ np.array([0, -0.128, 0.515, 1]))[:3], m[:3, :3] @ np.array([0, -0.75, -0.9]), 0.62, 1.4)
    return c


ALL = {'wheel': wheel, 'satellite': satellite, 'truss': truss, 'garden': garden}
