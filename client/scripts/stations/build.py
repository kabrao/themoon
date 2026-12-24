"""
Puts the craft together, works out what shades what (and what the lamps light), and writes raw numbers for pack.mjs.

  python build.py <folder with the atlas> [craft ...]
"""
import json
import math
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import crafts
import shapes

RAYS = 72


def sphere_dirs(n):
    """spread evenly over a half ball, more of them near the top (as light counts there)"""
    i = np.arange(n) + 0.5
    r = np.sqrt(i / n)
    a = i * 2.399963
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], -1)


def frame(n):
    x = np.cross(n, np.where(np.abs(n[:, 1:2]) < 0.9, [[0, 1.0, 0]], [[1.0, 0, 0]]))
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    return x, np.cross(n, x)


def shade(tree, P, N, reach=0.42):
    """0..1 how open each point is to the sky; things close by count most. -1: this point is inside something"""
    dirs = sphere_dirs(RAYS)
    X, Y = frame(N)
    out = np.empty(len(P), np.float32)
    cast = tree.ray_cast
    for k in range(len(P)):
        o = Vector(P[k] + N[k] * 0.0022)
        d = dirs @ np.stack([X[k], Y[k], N[k]])
        s, inside = 0.0, 0
        for q in d:
            v = Vector(q)
            hit = cast(o, v, reach)
            if hit[0] is not None:
                s += (1 - hit[3] / reach) ** 1.4
                inside += hit[1].dot(v) > 0
        out[k] = 1 - s / RAYS if inside < RAYS * 0.3 else -1
    return out


def inwards(P, F, share):
    """each point moved a little towards the middle of the faces it belongs to: corners pushed into other parts come out"""
    mid = P[F].mean(1)
    sum_, n = np.zeros_like(P), np.zeros(len(P))
    for k in range(3):
        np.add.at(sum_, F[:, k], mid)
        np.add.at(n, F[:, k], 1)
    return P + (sum_ / np.maximum(n, 1)[:, None] - P) * share


def lamplight(tree, P, N, floods, glows):
    out = np.zeros(len(P), np.float32)
    for pos, d, wide, power in floods:
        v = pos - P
        l = np.linalg.norm(v, axis=1)
        u = v / np.maximum(l, 1e-6)[:, None]
        cone = np.clip((-(u @ d) - (1 - wide)) / wide, 0, 1)
        e = power * 0.0042 * cone * np.clip((u * N).sum(1), 0, 1) / (l * l + 0.0009)
        for k in np.nonzero((e > 0.004) & (l > 0.012))[0]:
            hit = tree.ray_cast(Vector(P[k] + N[k] * 0.0025), Vector(u[k]), float(l[k]) - 0.012)
            if hit[0] is None:
                out[k] += e[k]
    for pos, d, power in glows:  # rooms behind glass: soft, close
        v = np.asarray(pos) - P
        l = np.linalg.norm(v, axis=1)
        u = v / np.maximum(l, 1e-6)[:, None]
        out += power * 0.002 * np.clip(0.3 - (u @ np.asarray(d)), 0, 1) * np.clip((u * N).sum(1), 0, 1) / (l * l + 0.002)
    return out


def main(folder, names):
    shapes.load(folder)
    crafts.common()
    made = {}
    plan = {}
    atlas = shapes.ATLAS

    def inside(uv, name):
        x, y, w, h = atlas['where'][name]
        q = uv * atlas['size']
        return (q[:, 0] >= x) & (q[:, 0] <= x + w) & (q[:, 1] >= y) & (q[:, 1] <= y + h)

    blob = {}
    for name in names:
        t0 = time.time()
        c = crafts.ALL[name]()
        for part, _, _ in c.items:
            if part not in made:
                made[part] = shapes.finish(crafts.PARTS[part], part, crafts.SHARP.get(part, 75), crafts.SOFT.get(part))
        verts, tris, every, seat, n, nt = [], [], [], [], 0, 0
        for part, m, group in c.items:
            a = made[part]
            p = a['p'] @ m[:3, :3].T + m[:3, 3]
            nn = a['n'] @ np.linalg.inv(m[:3, :3])
            nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
            t = a['i'][:, ::-1] if np.linalg.det(m[:3, :3]) < 0 else a['i']
            verts.append((p, nn))
            every.append(t.astype(np.int64) + n)
            if group != 'glass':
                tris.append(every[-1])
            seat.append((n, len(p)))
            n += len(p)
            nt += len(t)
        P = np.concatenate([v[0] for v in verts])
        N = np.concatenate([v[1] for v in verts])
        F = np.concatenate(tris)
        far = np.linalg.norm(P, axis=1).max()
        tree = BVHTree.FromPolygons([tuple(p) for p in P.tolist()], F.tolist(), all_triangles=True)
        # the same spot on both sides of a seam is worked out once
        A = np.concatenate(every)
        Q = inwards(P, A, 0.2)
        key = np.concatenate([np.round(P * 500), np.round(N * 12), np.round(Q * 100)], 1).astype(np.int32)
        _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
        ao = shade(tree, Q[first], N[first])
        for share in (0.55, 0.95):
            bad = np.nonzero(ao < 0)[0]
            ao[bad] = shade(tree, inwards(P, A, share)[first[bad]], N[first[bad]])
        ao = np.maximum(ao, 0.0)[back.ravel()]
        glow = lamplight(tree, Q[first], N[first], [f[:4] for f in c.floods], [g[:3] for g in c.windows])[back.ravel()]
        rows = np.zeros((n, 4), np.uint8)
        rows[:, 0] = np.clip(ao, 0, 1) * 255
        rows[:, 1] = np.clip(np.sqrt(np.clip(glow, 0, 1)), 0, 1) * 255
        items = []
        rnd = np.random.default_rng(len(name) * 7)
        for (part, m, group), (at, count) in zip(c.items, seat):
            uv = made[part]['t']
            s = np.full(count, rnd.integers(1, 250), np.uint8)
            leaf = np.any([inside(uv, k) for k in ('leafA', 'leafB', 'leafC', 'bloom')], 0)
            rows[at:at + count, 0][leaf] = np.maximum(rows[at:at + count, 0][leaf], 70)   # light finds its way through leaves
            s[inside(uv, 'cells')] = 253
            s[inside(uv, 'accent')] = 254
            s[inside(uv, 'lamp')] = 255
            if part in crafts.HOMELY:
                s[inside(uv, 'panorama')] = 255
            rows[at:at + count, 2] = s
            rows[at:at + count, 3] = np.clip(rnd.normal(0.5, 0.16), 0.1, 0.9) * 255
            items.append(dict(part=part, group=group, m=[round(float(x), 6) for x in m.T.ravel()]))
        blob[name] = rows
        plan[name] = dict(items=items, lights=[dict(p=[round(x, 4) for x in l[:3]], kind=l[3], group=l[4]) for l in c.lights], joints={k: dict(at=list(map(float, v[0])), axis=list(map(float, v[1]))) for k, v in c.joints.items()})
        if c.flight:
            plan[name]['flight'] = dict(nose=[round(float(x), 5) for x in c.flight['nose']], points=[[round(float(x), 4) for x in p] for p in c.flight['points']])
            print('  the ferry goes out to', round(max(np.linalg.norm(p) for p in c.flight['points']), 3))
        print(f'{name}: {nt} triangles, {n} points, {len(first)} worked out, reaches {far:.3f}, {time.time() - t0:.0f}s', flush=True)
    np.savez(f'{folder}/raw_{"_".join(names)}.npz', **{f'rows/{k}': v for k, v in blob.items()})
    # plain binary for node
    head, data, at = {'parts': {}, 'crafts': plan, 'atlas': atlas}, [], 0

    def put(a):
        nonlocal at
        b = a.tobytes()
        b += b'\0' * (-len(b) % 4)
        data.append(b)
        at += len(b)
        return at - len(b)
    for k, a in made.items():
        head['parts'][k] = dict(verts=len(a['p']), tris=len(a['i']), p=put(a['p']), n=put(a['n']), t=put(a['t']), i=put(a['i']))
    for k, r in blob.items():
        plan[k]['verts'] = len(r)
        plan[k]['rows'] = put(r)
    json.dump(head, open(f'{folder}/raw.json', 'w'))
    open(f'{folder}/raw.bin', 'wb').write(b''.join(data))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:] or list(crafts.ALL))
