"""
Shapes with real edges. Every outside corner gets a small bevel and every face takes its surface from the atlas,
so a part comes out of here finished. Y is up (as in three.js); a craft fits in a ball of radius 1.
"""
import json
import math
import random

import bpy
import numpy as np

ATLAS = {}
DENS = 1000.0     # atlas texels for one unit of craft: high, so panels and windows look small and the craft looks big
STRIPS = {'hull': 128, 'busy': 64, 'windows': 64, 'panorama': 64, 'ribs': 64, 'trim': 64}  # run all the way round: joins fall on these steps


def load(folder):
    ATLAS.update(json.load(open(f'{folder}/atlas.json')))


# ---- placing things

def T(x=0.0, y=0.0, z=0.0):
    m = np.eye(4)
    m[:3, 3] = x, y, z
    return m


def S(x, y=None, z=None):
    return np.diag([x, x if y is None else y, x if z is None else z, 1.0])


def R(axis, deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    i = 'xyz'.index(axis)
    j, k = (i + 1) % 3, (i + 2) % 3
    m = np.eye(4)
    m[j, j], m[j, k], m[k, j], m[k, k] = c, -s, s, c
    return m


def aim(d, roll=0.0):
    """turns +Y towards d"""
    y = np.asarray(d, float) / np.linalg.norm(d)
    x = np.cross(y, [0, 0, 1.0])
    if np.linalg.norm(x) < 1e-6:
        x = np.array([1.0, 0, 0])
    x /= np.linalg.norm(x)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2] = x, y, np.cross(x, y)
    return m @ R('y', roll)


def bounce(t):
    """0..1..0..1: walks back and forth, so a small patch can cover a long way without a jump"""
    t = t % 2.0
    return t if t <= 1 else 2 - t


class Geo:
    """points, faces, and where each corner sits on the atlas"""

    def __init__(self):
        self.v, self.f, self.t = [], [], []

    def face(self, pts, uvs):
        n = len(self.v)
        self.v += [tuple(map(float, p)) for p in pts]
        self.f.append(tuple(range(n, n + len(pts))))
        self.t.append([tuple(map(float, u)) for u in uvs])

    def put(self, other, m=None):
        n = len(self.v)
        p = np.asarray(other.v, float).reshape(-1, 3)
        flip = False
        if m is not None:
            p = p @ m[:3, :3].T + m[:3, 3]
            flip = np.linalg.det(m[:3, :3]) < 0
        self.v += [tuple(q) for q in p]
        for f, t in zip(other.f, other.t):
            f = tuple(i + n for i in f)
            self.f.append(f[::-1] if flip else f)
            self.t.append(t[::-1] if flip else t)
        return self

    def only_loose(self):
        """keeps just the four-cornered faces: a clump's loose leaves without its core"""
        keep = [i for i, f in enumerate(self.f) if len(f) == 4]
        self.f, self.t = [self.f[i] for i in keep], [self.t[i] for i in keep]
        return self

    # ---- where on the atlas

    @staticmethod
    def spot(name, w, h, rnd):
        """a free window of w by h texels somewhere in a patch (smaller scale if it doesn't fit)"""
        x, y, W, H = ATLAS['where'][name]
        m = 3
        k = min(1.0, (W - 2 * m) / max(w, 1e-6), (H - 2 * m) / max(h, 1e-6))
        w, h = w * k, h * k
        return x + m + rnd.random() * (W - 2 * m - w), y + m + rnd.random() * (H - 2 * m - h), k

    # ---- shapes

    def lathe(self, prof, seg=24, a0=0.0, a1=360.0, bevel=0.0, dens=None, start=0, close=False, m=None, seed=1):
        """
        Turned on a lathe. prof = [(r, y), (r, y, skin), ...]: each point after the first says what the band up to it
        is made of: 'white' or ('hull', y0, y1) for a part of a strip (0..1 from its top; None = whole).
        Goes bottom to top on the outside. `close` joins the last point to the first (a ring's cross-section).
        """
        dens = dens or DENS
        pts = [np.array(p[:2], float) for p in prof]
        skins = [p[2] if len(p) > 2 else None for p in prof]
        if close:
            band = [(i, (i + 1) % len(pts), skins[(i + 1) % len(pts)] or skins[1]) for i in range(len(pts))]
        else:
            band = [(i, i + 1, skins[i + 1]) for i in range(len(pts) - 1)]
        # bevel the corners between bands
        ends = [[pts[a].copy(), pts[b].copy(), s] for a, b, s in band]
        out = []
        n = len(ends)
        for i in range(n):
            e, nx = ends[i], ends[(i + 1) % n]
            out.append(e)
            if i == n - 1 and not close:
                break
            d0, d1 = e[1] - e[0], nx[1] - nx[0]
            l0, l1 = np.linalg.norm(d0), np.linalg.norm(d1)
            if l0 < 1e-6 or l1 < 1e-6:
                continue
            turn = math.degrees(math.acos(np.clip((d0 @ d1) / l0 / l1, -1, 1)))
            if turn < 14 or not bevel:
                continue
            b = min(bevel, l0 * 0.3, l1 * 0.3)
            p, q = e[1] - d0 / l0 * b, nx[0] + d1 / l1 * b
            e[1], nx[0] = p.copy(), q.copy()
            out.append([p, q, 'edge:' + (e[2] if isinstance(e[2], str) else e[2][0])])
        full = abs(a1 - a0) >= 359.99
        rnd = random.Random(seed)
        g = Geo()
        ang = [math.radians(a0 + (a1 - a0) * i / seg) for i in range(seg + 1)]
        for p, q, skin in out:
            r = max((p[0] + q[0]) / 2, 1e-4)
            arc = r * math.radians(abs(a1 - a0)) * dens
            high = np.linalg.norm(q - p) * dens
            name, v0, v1 = (skin, None, None) if isinstance(skin, str) else (skin[0], skin[1], skin[2])
            sc = skin[3] if not isinstance(skin, str) and len(skin) > 3 else 1.0
            if name.startswith('edge:'):
                name = {'hull': 'pearl', 'busy': 'grey', 'windows': 'pearl', 'panorama': 'steel', 'ribs': 'coal', 'trim': 'steel', 'cloth': 'white', 'foil': 'gold', 'machinery': 'steel'}.get(name[5:], name[5:])
            if name in STRIPS:
                x, y, w, h = ATLAS['where'][name]
                step = STRIPS[name]
                k = max(1, round(arc * sc / step))
                u0 = x + step * (start + rnd.randrange(int(w / step)) if start is not None else 0) % w
                us = [u0 + k * step * i / seg for i in range(seg + 1)]
                va, vb = (0.0, 1.0) if v0 is None else (v0, v1)
                vs = (y + h * vb - 0.5 * (vb == 1), y + h * va + 0.5 * (va == 0))      # bottom, top
            else:
                x, y, k = Geo.spot(name, min(arc, 1e9), high, rnd)
                X, Y, W, H = ATLAS['where'][name]
                reach = min(W - 8, max(16.0, arc / max(1, math.ceil(arc / (W - 8)))))
                us = [X + 4 + reach * bounce(arc / reach * i / seg) for i in range(seg + 1)]
                vs = (y + high * k, y)
            for i in range(seg):
                a, b = ang[i], ang[i + 1]
                def at(r, y, t):
                    return (r * math.sin(t), y, r * math.cos(t))
                P = [at(p[0], p[1], a), at(p[0], p[1], b), at(q[0], q[1], b), at(q[0], q[1], a)]
                U = [(us[i], vs[0]), (us[i + 1], vs[0]), (us[i + 1], vs[1]), (us[i], vs[1])]
                if p[0] < 1e-5:
                    P, U = [P[0], P[2], P[3]], [U[0], U[2], U[3]]
                elif q[0] < 1e-5:
                    P, U = P[:3], U[:3]
                g.face(P, U)
        return self.put(g, m)

    def slab(self, poly, h, top='white', side='white', bottom=None, bevel=0.004, m=None, dens=None, seed=1):
        """a flat outline (x, z; anticlockwise seen from above) with a thickness and beveled edges"""
        dens = dens or DENS
        rnd = random.Random(seed)
        g = Geo()
        P = np.asarray(poly, float)
        n = len(P)
        # shrink the outline for the bevel
        inn = []
        for i in range(n):
            a, b, c = P[i - 1], P[i], P[(i + 1) % n]
            e0, e1 = b - a, c - b
            n0, n1 = np.array([e0[1], -e0[0]]) / np.linalg.norm(e0), np.array([e1[1], -e1[0]]) / np.linalg.norm(e1)
            k = n0 + n1
            k /= max(0.3, k @ n0)
            inn.append(b + k * bevel)
        inn = np.asarray(inn)
        size = P.max(0) - P.min(0)

        def cap(skin, y, up):
            x0, y0, k = Geo.spot(skin, size[0] * dens, size[1] * dens, rnd)
            uv = [(x0 + (p[0] - P[:, 0].min()) * dens * k, y0 + (p[1] - P[:, 1].min()) * dens * k) for p in inn]
            pts = [(p[0], y, p[1]) for p in inn]
            if up:
                g.face(pts[::-1], uv[::-1])
            else:
                g.face(pts, uv)
        cap(top, h / 2, True)
        cap(bottom or top, -h / 2, False)
        run = 0.0
        for i in range(n):
            j = (i + 1) % n
            w = np.linalg.norm(P[j] - P[i])
            x0, y0, k = Geo.spot(side, w * dens, h * dens, rnd)
            u0, u1, v0, v1 = x0, x0 + w * dens * k, y0 + h * dens * k, y0
            lo, hi = -h / 2 + bevel, h / 2 - bevel
            a, b, ia, ib = P[i], P[j], inn[i], inn[j]
            g.face([(b[0], lo, b[1]), (a[0], lo, a[1]), (a[0], hi, a[1]), (b[0], hi, b[1])], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
            g.face([(b[0], hi, b[1]), (a[0], hi, a[1]), (ia[0], h / 2, ia[1]), (ib[0], h / 2, ib[1])], [(u0, v1), (u1, v1), (u1, v1 + 1), (u0, v1 + 1)])
            g.face([(ib[0], -h / 2, ib[1]), (ia[0], -h / 2, ia[1]), (a[0], lo, a[1]), (b[0], lo, b[1])], [(u0, v0 - 1), (u1, v0 - 1), (u1, v0), (u0, v0)])
            run += w
        return self.put(g, m)

    def box(self, w, h, d, skin='white', at=(0, 0, 0), bevel=0.004, top=None, bottom=None, front=None, back=None, m=None, dens=None, seed=1):
        """skin all round; top/bottom are +Y/-Y, front/back are +Z/-Z"""
        dens = dens or DENS
        b = min(bevel, w * 0.3, h * 0.3, d * 0.3)
        hs = np.array([w, h, d]) / 2
        rnd = random.Random(seed * 7919 + int(w * 1e4) + int(h * 1e4) * 3)
        g = Geo()
        uvof = {}
        for ax in range(3):
            for sg in (1, -1):
                n = np.zeros(3)
                n[ax] = sg
                u = np.cross([0, 1.0, 0], n) if ax != 1 else np.array([1.0, 0, 0])
                v = np.cross(n, u)
                name = {(1, 1): top, (1, -1): bottom, (2, 1): front, (2, -1): back}.get((ax, sg)) or skin
                hu, hv = abs(u @ hs), abs(v @ hs)
                x0, y0, k = Geo.spot(name, hu * 2 * dens, hv * 2 * dens, rnd)
                def uv(p, u=u, v=v, hu=hu, hv=hv, x0=x0, y0=y0, k=k):
                    return (x0 + (p @ u + hu) * dens * k, y0 + (hv - p @ v) * dens * k)
                uvof[ax, sg] = uv
                c = n * hs
                P = [c + u * (su * (hu - b)) + v * (sv * (hv - b)) for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                g.face(P, [uv(p) for p in P])
        if b > 0:
            for ax in range(3):       # edges along ax
                j, k = (ax + 1) % 3, (ax + 2) % 3
                for sj in (1, -1):
                    for sk in (1, -1):
                        P = []
                        for sa, first in ((-1, True), (1, True), (1, False), (-1, False)):
                            p = np.zeros(3)
                            p[ax] = sa * (hs[ax] - b)
                            p[j] = sj * (hs[j] - (0 if first else b))
                            p[k] = sk * (hs[k] - (b if first else 0))
                            P.append(p)
                        uv = uvof[j, sj]
                        U = [uv(p) for p in P]
                        if sj * sk > 0:
                            P, U = P[::-1], U[::-1]
                        g.face(P[::-1], U[::-1])
            for sx in (1, -1):
                for sy in (1, -1):
                    for sz in (1, -1):
                        s = np.array([sx, sy, sz])
                        P = []
                        for i in range(3):
                            p = s * (hs - b)
                            p[i] = s[i] * hs[i]
                            P.append(p)
                        if sx * sy * sz < 0:
                            P = P[::-1]
                        g.face(P, [uvof[0, sx](p) for p in P])
        return self.put(g, (T(*at) if m is None else m @ T(*at)))

    def tube(self, pts, r, skin='metal', seg=6, caps=True, m=None, dens=None, taper=None, seed=1):
        """a round bar along points"""
        dens = dens or DENS
        P = [np.asarray(p, float) for p in pts]
        rnd = random.Random(seed * 31 + int(1e4 * abs(P[0].sum())))
        X, Y, W, H = ATLAS['where'][skin]
        g = Geo()
        t = P[1] - P[0]
        t /= np.linalg.norm(t)
        x = np.cross(t, [0, 1.0, 0] if abs(t[1]) < 0.9 else [1.0, 0, 0])
        x /= np.linalg.norm(x)
        rings, run = [], [0.0]
        for i, p in enumerate(P):
            a = P[i] - P[i - 1] if i else P[1] - P[0]
            b = P[i + 1] - P[i] if i < len(P) - 1 else a
            a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
            t = a + b
            t /= np.linalg.norm(t)
            x = x - t * (x @ t)
            x /= np.linalg.norm(x)
            y = np.cross(t, x)
            rr = r if taper is None else r * (1 + (taper - 1) * i / (len(P) - 1))
            fat = 1 / max(0.5, abs(t @ a))
            rings.append([p + (x * math.cos(q) + y * math.sin(q)) * rr * fat for q in (2 * math.pi * k / seg for k in range(seg))])
            if i:
                run.append(run[-1] + np.linalg.norm(P[i] - P[i - 1]) * dens)
        around = min(W - 8, max(6, 2 * math.pi * r * dens))
        u0 = X + 4 + rnd.random() * max(0, W - 8 - around)
        for i in range(len(P) - 1):
            v0, v1 = (Y + 4 + (H - 8) * bounce(q / (H - 8)) for q in run[i:i + 2])
            if abs(v0 - v1) < 0.5:
                v1 = v0 + 4 if v0 < Y + H - 9 else v0 - 4
            for k in range(seg):
                l = (k + 1) % seg
                ua, ub = u0 + around * k / seg, u0 + around * (k + 1) / seg
                g.face([rings[i][k], rings[i][l], rings[i + 1][l], rings[i + 1][k]], [(ua, v0), (ub, v0), (ub, v1), (ua, v1)])
        if caps:
            c = (u0 + around / 2, Y + H / 2)
            q = [(c[0] + 2 * math.cos(2 * math.pi * k / seg), c[1] + 2 * math.sin(2 * math.pi * k / seg)) for k in range(seg)]
            g.face(rings[0][::-1], q[::-1])
            g.face(rings[-1], q)
        return self.put(g, m)

    def ball(self, r, skin='white', seg=16, rows=8, a0=-90.0, a1=90.0, m=None, dens=None, squash=1.0):
        prof = [(r * math.cos(math.radians(a0)), r * squash * math.sin(math.radians(a0)))]
        for i in range(1, rows + 1):
            a = math.radians(a0 + (a1 - a0) * i / rows)
            prof.append((max(0.0, r * math.cos(a)) if abs(a) < math.pi / 2 - 1e-4 else 0.0, r * squash * math.sin(a), skin))
        return self.lathe(prof, seg, m=m, dens=dens)

    # ---- to and from Blender, for the work that wants its tools

    def to_blender(self, name='part', weld=1e-5):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        uv = me.uv_layers.new(name='uv')
        uv.data.foreach_set('uv', np.asarray([c for f in self.t for c in f], np.float32).ravel())
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        if weld:
            import bmesh
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
            bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=weld)
            bm.to_mesh(me)
            bm.free()
        return ob

    @staticmethod
    def from_blender(ob, keep=False):
        dg = bpy.context.evaluated_depsgraph_get()
        me = ob.evaluated_get(dg).to_mesh()
        g = Geo()
        g.v = [tuple(v.co) for v in me.vertices]
        uv = me.uv_layers.active.data if me.uv_layers.active else None
        for p in me.polygons:
            g.f.append(tuple(p.vertices))
            g.t.append([tuple(uv[i].uv) if uv else (0, 0) for i in p.loop_indices])
        if not keep:
            bpy.data.objects.remove(ob)
        return g


def finish(geo, name, sharp=75, soft=None):
    """
    Welds a part, softens its bevels (each corner leans the way of its biggest faces, so flats stay flat and only the
    bevel rounds) and returns plain arrays: position, normal, uv, triangles. `soft` is for leaves: given the points, it says
    which way the light should think they face.
    """
    ob = geo.to_blender(name)
    me = ob.data
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(sharp))
    w = ob.modifiers.new('w', 'WEIGHTED_NORMAL')
    w.mode = 'FACE_AREA_WITH_ANGLE'
    w.weight = 60
    w.keep_sharp = True
    t = ob.modifiers.new('t', 'TRIANGULATE')
    t.keep_custom_normals = True
    t.quad_method = 'SHORTEST_DIAGONAL'
    dg = bpy.context.evaluated_depsgraph_get()
    m = ob.evaluated_get(dg).to_mesh()
    n = len(m.loops)
    vi = np.empty(n, np.int64)
    m.loops.foreach_get('vertex_index', vi)
    co = np.empty(len(m.vertices) * 3, np.float32)
    m.vertices.foreach_get('co', co)
    no = np.empty(n * 3, np.float32)
    m.corner_normals.foreach_get('vector', no)
    uv = np.empty(n * 2, np.float32)
    m.uv_layers.active.data.foreach_get('uv', uv)
    P, Nn, U = co.reshape(-1, 3)[vi], no.reshape(-1, 3), uv.reshape(-1, 2)
    if soft:
        Nn = soft(P, Nn, U)
        Nn = (Nn / np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-6)).astype(np.float32)
    key = np.concatenate([np.round(P * 20000), np.round(Nn * 100), np.round(U * 4)], 1).astype(np.int32)
    _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    tri = back.reshape(-1, 3)
    good = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri = tri[good]
    out = dict(p=P[first].astype(np.float32), n=Nn[first].astype(np.float32), t=(U[first] / ATLAS['size']).astype(np.float32), i=tri.astype(np.uint32))
    bpy.data.objects.remove(ob)
    return out
