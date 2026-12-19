/**
 * A crack network in a sheet of glass or ice: hits make a crushed point with cracks running out
 * of it, every tap pushes all the live crack tips further (they wander a little and now and then
 * fork), and rings of short arcs join the cracks around each hit, the way real glass breaks. Used
 * by bossWorld.ts for the glass you type on and for the black ice the mouse cracks.
 *
 * It only holds the shape; drawing is up to whoever uses it.
 */

export type Pt = { x: number; y: number };
export type Seg = {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  w: number;
  born: number;
  ring?: boolean;
};
type Tip = {
  x: number;
  y: number;
  ang: number;
  w: number;
  life: number;
  hit: number;
  ray: number;
};
export type Hit = {
  x: number;
  y: number;
  rays: { ang: number; len: number; pts: Pt[] }[];
  rings: number[];
  arcs: (Pt[] | null)[][];
};

/** The point where a crack running out of a hit first gets r px away from it. */
export function pointAt(h: Hit, k: number, r: number): Pt {
  const pts = h.rays[k].pts;
  for (let i = 1; i < pts.length; i++) {
    const d1 = Math.hypot(pts[i].x - h.x, pts[i].y - h.y);
    if (d1 >= r) {
      const d0 = Math.hypot(pts[i - 1].x - h.x, pts[i - 1].y - h.y);
      const f = d1 > d0 ? (r - d0) / (d1 - d0) : 1;
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f,
      };
    }
  }
  return pts[pts.length - 1];
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class CrackNet {
  segs: Seg[] = [];
  tips: Tip[] = [];
  hits: Hit[] = [];
  /** bumped whenever the shape changes, so a drawing of it can be redone only when needed */
  version = 0;
  /** glass: cracks run straighter, fork less, and stop where they run into another crack */
  private glass: boolean;
  private grid = new Map<number, number[]>();
  constructor(
    private maxSegs = 2400,
    private spread = 1,
    opts: { glass?: boolean } = {},
  ) {
    this.glass = !!opts.glass;
  }

  clear() {
    this.segs = [];
    this.tips = [];
    this.hits = [];
    this.grid.clear();
    this.version++;
  }

  private cell(x: number, y: number) {
    return Math.floor(x / 24) * 4096 + Math.floor(y / 24);
  }

  /** Where a b crosses an existing crack (not one it touches at its start), if it does. */
  private crossing(ax: number, ay: number, bx: number, by: number): Pt | null {
    let best: Pt | null = null;
    let bestT = 1;
    const seen = new Set<number>();
    for (const [x, y] of [
      [ax, ay],
      [bx, by],
      [(ax + bx) / 2, (ay + by) / 2],
    ]) {
      for (const i of this.grid.get(this.cell(x, y)) ?? []) {
        if (seen.has(i)) continue;
        seen.add(i);
        const s = this.segs[i];
        const dx = bx - ax,
          dy = by - ay,
          ex = s.bx - s.ax,
          ey = s.by - s.ay;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((s.ax - ax) * ey - (s.ay - ay) * ex) / den;
        const u = ((s.ax - ax) * dy - (s.ay - ay) * dx) / den;
        if (t > 0.05 && t <= bestT && u >= 0 && u <= 1) {
          bestT = t;
          best = { x: ax + dx * t, y: ay + dy * t };
        }
      }
    }
    return best;
  }

  nearestHit(p: Pt) {
    let best = Infinity;
    for (const h of this.hits)
      best = Math.min(best, Math.hypot(h.x - p.x, h.y - p.y));
    return best;
  }

  /** A new hit at p: a crushed point and n cracks running out of it. */
  hit(p: Pt, now: number, n = Math.round(rnd(6, 10)), power = 1) {
    const h: Hit = { x: p.x, y: p.y, rays: [], rings: [], arcs: [] };
    const hi = this.hits.push(h) - 1;
    const base = rnd(0, Math.PI * 2);
    for (let k = 0; k < n; k++) {
      const ang = base + ((k + rnd(-0.32, 0.32)) / n) * Math.PI * 2;
      h.rays.push({ ang, len: 0, pts: [{ x: p.x, y: p.y }] });
      this.tips.push({
        x: p.x + Math.cos(ang) * 3,
        y: p.y + Math.sin(ang) * 3,
        ang,
        w: rnd(1.1, 1.7) * power,
        life: rnd(60, 220) * power * this.spread,
        hit: hi,
        ray: k,
      });
    }
    // the crushed middle: a few tiny chips (glass draws its crushed middle itself)
    for (let i = 0; i < (this.glass ? 0 : 10); i++) {
      const a = rnd(0, Math.PI * 2);
      const d = rnd(1, 6);
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      const b = a + rnd(1, 2.2);
      this.add(
        x,
        y,
        x + Math.cos(b) * rnd(2, 5),
        y + Math.sin(b) * rnd(2, 5),
        0.7,
        now,
      );
    }
    this.version++;
  }

  private add(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    w: number,
    born: number,
    ring = false,
  ) {
    if (this.segs.length >= this.maxSegs) return false;
    const i = this.segs.push({ ax, ay, bx, by, w, born, ring }) - 1;
    if (this.glass) {
      const cells = new Set([
        this.cell(ax, ay),
        this.cell(bx, by),
        this.cell((ax + bx) / 2, (ay + by) / 2),
      ]);
      for (const c of cells) {
        const l = this.grid.get(c);
        if (l) l.push(i);
        else this.grid.set(c, [i]);
      }
    }
    return true;
  }

  /** Push every live tip about `dist` px further. */
  grow(dist: number, now: number, W = innerWidth, H = innerHeight) {
    if (this.segs.length >= this.maxSegs) return;
    const born: Tip[] = [];
    for (const t of this.tips) {
      let go = Math.min(dist * rnd(0.6, 1.4), t.life);
      while (go > 0) {
        const step = Math.min(go, rnd(6, 13));
        // glass cracks run nearly straight, with a sharp kink now and then
        if (this.glass)
          t.ang += Math.random() < 0.06 ? rnd(-0.22, 0.22) : rnd(-0.02, 0.02);
        else
          t.ang += Math.random() < 0.12 ? rnd(-0.35, 0.35) : rnd(-0.05, 0.05);
        let nx = t.x + Math.cos(t.ang) * step;
        let ny = t.y + Math.sin(t.ang) * step;
        // a crack that runs into another one stops there
        const hitAt = this.glass ? this.crossing(t.x, t.y, nx, ny) : null;
        if (hitAt) {
          nx = hitAt.x;
          ny = hitAt.y;
          t.life = 0;
          go = 0;
        }
        if (!this.add(t.x, t.y, nx, ny, t.w, now)) return;
        t.x = nx;
        t.y = ny;
        t.life -= step;
        go -= step;
        if (t.ray >= 0) {
          const h = this.hits[t.hit];
          h.rays[t.ray].len = Math.hypot(nx - h.x, ny - h.y);
          h.rays[t.ray].pts.push({ x: nx, y: ny });
        }
        // now and then a crack forks
        if (
          Math.random() < ((this.glass ? 0.018 : 0.035) * step) / 8 &&
          t.life > 30
        ) {
          const side = Math.random() < 0.5 ? 1 : -1;
          born.push({
            x: nx,
            y: ny,
            ang: t.ang + side * rnd(0.35, 0.9),
            w: t.w * 0.7,
            life: t.life * rnd(0.35, 0.7),
            hit: t.hit,
            ray: -1,
          });
        }
        if (nx < -20 || ny < -20 || nx > W + 20 || ny > H + 20) t.life = 0;
      }
      t.w = Math.max(0.6, t.w * 0.985);
    }
    this.tips = this.tips
      .filter((t) => t.life > 0)
      .concat(born)
      .slice(-80);
    this.rings(now);
    this.version++;
  }

  /** Arcs around each hit joining neighbouring cracks, once they've run out far enough. */
  private rings(now: number) {
    for (const h of this.hits) {
      const n = h.rays.length;
      // (glass: cracks can stop early at another crack, so go by most of them, not the shortest)
      const lens = h.rays.map((r) => r.len).sort((a, b) => a - b);
      const reach = this.glass ? lens[Math.floor(lens.length * 0.4)] : lens[0];
      const next =
        (this.glass ? 22 : 14) *
        Math.pow(this.glass ? 1.9 : 1.75, h.rings.length) *
        rnd(0.85, 1.15);
      if (reach < next + 6 || h.rings.length > 4) continue;
      h.rings.push(next);
      const arcs: (Pt[] | null)[] = [];
      h.arcs.push(arcs);
      for (let k = 0; k < n; k++) {
        if (
          Math.random() < 0.22 + h.rings.length * 0.08 ||
          h.rays[k].len < next + 4 ||
          h.rays[(k + 1) % n].len < next + 4
        ) {
          arcs.push(null);
          continue;
        }
        // from the crack itself to the next crack, bowing out like a circle around the hit
        const p0 = pointAt(h, k, next * rnd(0.92, 1.08));
        const p1 = pointAt(h, (k + 1) % n, next * rnd(0.92, 1.08));
        const a0 = Math.atan2(p0.y - h.y, p0.x - h.x);
        let a1 = Math.atan2(p1.y - h.y, p1.x - h.x);
        while (a1 < a0) a1 += Math.PI * 2;
        const r0 = Math.hypot(p0.x - h.x, p0.y - h.y);
        const r1 = Math.hypot(p1.x - h.x, p1.y - h.y);
        const m = Math.max(2, Math.round(((a1 - a0) * next) / 7));
        const arc: Pt[] = [p0];
        for (let i = 1; i < m; i++) {
          const f = i / m;
          const rr = r0 + (r1 - r0) * f + rnd(-1.2, 1.2);
          arc.push({
            x: h.x + Math.cos(a0 + (a1 - a0) * f) * rr,
            y: h.y + Math.sin(a0 + (a1 - a0) * f) * rr,
          });
        }
        arc.push(p1);
        arcs.push(arc);
        for (let i = 1; i < arc.length; i++)
          this.add(
            arc[i - 1].x,
            arc[i - 1].y,
            arc[i].x,
            arc[i].y,
            0.8,
            now,
            true,
          );
      }
    }
  }

  /** A loose crack along a path (the mouse dragging over ice): segments, plus a live tip at its end. */
  scratch(a: Pt, b: Pt, now: number) {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.round(d / 8));
    let px = a.x;
    let py = a.y;
    const nx = -(b.y - a.y) / (d || 1);
    const ny = (b.x - a.x) / (d || 1);
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const j = i < n ? rnd(-3, 3) : 0;
      const x = a.x + (b.x - a.x) * f + nx * j;
      const y = a.y + (b.y - a.y) * f + ny * j;
      this.add(px, py, x, y, rnd(1, 1.5), now);
      px = x;
      py = y;
    }
    // side cracks that keep running on their own for a moment
    // now and then a crack splits off and runs away on its own, at a shallow angle
    if (Math.random() < 0.22) {
      const ang =
        Math.atan2(b.y - a.y, b.x - a.x) +
        (Math.random() < 0.5 ? 1 : -1) * rnd(0.3, 0.8);
      this.tips.push({
        x: b.x,
        y: b.y,
        ang,
        w: rnd(0.9, 1.3),
        life: rnd(60, 180),
        hit: 0,
        ray: -1,
      });
    }
    this.version++;
  }
}
