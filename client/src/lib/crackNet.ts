/**
 * A crack network in a sheet of glass or ice: hits make a crushed point with cracks running out
 * of it, every tap pushes all the live crack tips further (they wander a little and now and then
 * fork), and rings of short arcs join the cracks around each hit, the way real glass breaks. Used
 * by bossWorld.ts for the glass you type on and for the black ice the mouse cracks.
 *
 * It only holds the shape; drawing is up to whoever uses it.
 */

export type Pt = { x: number; y: number };
export type Seg = { ax: number; ay: number; bx: number; by: number; w: number; born: number; ring?: boolean };
type Tip = { x: number; y: number; ang: number; w: number; life: number; hit: number; ray: number };
type Hit = { x: number; y: number; rays: { ang: number; len: number }[]; rings: number[] };

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class CrackNet {
  segs: Seg[] = [];
  tips: Tip[] = [];
  hits: Hit[] = [];
  /** bumped whenever the shape changes, so a drawing of it can be redone only when needed */
  version = 0;
  constructor(
    private maxSegs = 2400,
    private spread = 1,
  ) {}

  clear() {
    this.segs = [];
    this.tips = [];
    this.hits = [];
    this.version++;
  }

  nearestHit(p: Pt) {
    let best = Infinity;
    for (const h of this.hits) best = Math.min(best, Math.hypot(h.x - p.x, h.y - p.y));
    return best;
  }

  /** A new hit at p: a crushed point and n cracks running out of it. */
  hit(p: Pt, now: number, n = Math.round(rnd(6, 10)), power = 1) {
    const h: Hit = { x: p.x, y: p.y, rays: [], rings: [] };
    const hi = this.hits.push(h) - 1;
    const base = rnd(0, Math.PI * 2);
    for (let k = 0; k < n; k++) {
      const ang = base + ((k + rnd(-0.32, 0.32)) / n) * Math.PI * 2;
      h.rays.push({ ang, len: 0 });
      this.tips.push({ x: p.x + Math.cos(ang) * 3, y: p.y + Math.sin(ang) * 3, ang, w: rnd(1.1, 1.7) * power, life: rnd(60, 220) * power * this.spread, hit: hi, ray: k });
    }
    // the crushed middle: a few tiny chips
    for (let i = 0; i < 10; i++) {
      const a = rnd(0, Math.PI * 2);
      const d = rnd(1, 6);
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      const b = a + rnd(1, 2.2);
      this.add(x, y, x + Math.cos(b) * rnd(2, 5), y + Math.sin(b) * rnd(2, 5), 0.7, now);
    }
    this.version++;
  }

  private add(ax: number, ay: number, bx: number, by: number, w: number, born: number, ring = false) {
    if (this.segs.length >= this.maxSegs) return false;
    this.segs.push({ ax, ay, bx, by, w, born, ring });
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
        t.ang += Math.random() < 0.12 ? rnd(-0.35, 0.35) : rnd(-0.05, 0.05);
        const nx = t.x + Math.cos(t.ang) * step;
        const ny = t.y + Math.sin(t.ang) * step;
        if (!this.add(t.x, t.y, nx, ny, t.w, now)) return;
        t.x = nx;
        t.y = ny;
        t.life -= step;
        go -= step;
        if (t.ray >= 0) {
          const h = this.hits[t.hit];
          h.rays[t.ray].len = Math.hypot(nx - h.x, ny - h.y);
        }
        // now and then a crack forks
        if (Math.random() < 0.035 * step / 8 && t.life > 30) {
          const side = Math.random() < 0.5 ? 1 : -1;
          born.push({ x: nx, y: ny, ang: t.ang + side * rnd(0.35, 0.9), w: t.w * 0.7, life: t.life * rnd(0.35, 0.7), hit: t.hit, ray: -1 });
        }
        if (nx < -20 || ny < -20 || nx > W + 20 || ny > H + 20) t.life = 0;
      }
      t.w = Math.max(0.6, t.w * 0.985);
    }
    this.tips = this.tips.filter((t) => t.life > 0).concat(born).slice(-80);
    this.rings(now);
    this.version++;
  }

  /** Arcs around each hit joining neighbouring cracks, once they've run out far enough. */
  private rings(now: number) {
    for (const h of this.hits) {
      const n = h.rays.length;
      const reach = Math.min(...h.rays.map((r) => r.len));
      const next = 14 * Math.pow(1.75, h.rings.length) * rnd(0.85, 1.15);
      if (reach < next + 6 || h.rings.length > 4) continue;
      h.rings.push(next);
      for (let k = 0; k < n; k++) {
        if (Math.random() < 0.22 + h.rings.length * 0.08) continue;
        const a0 = h.rays[k].ang;
        let a1 = h.rays[(k + 1) % n].ang;
        while (a1 < a0) a1 += Math.PI * 2;
        const r0 = next * rnd(0.9, 1.1);
        const r1 = next * rnd(0.9, 1.1);
        const m = Math.max(2, Math.round(((a1 - a0) * next) / 7));
        let px = h.x + Math.cos(a0) * r0;
        let py = h.y + Math.sin(a0) * r0;
        for (let i = 1; i <= m; i++) {
          const f = i / m;
          const rr = r0 + (r1 - r0) * f + (i < m ? rnd(-1.5, 1.5) : 0);
          const x = h.x + Math.cos(a0 + (a1 - a0) * f) * rr;
          const y = h.y + Math.sin(a0 + (a1 - a0) * f) * rr;
          this.add(px, py, x, y, 0.8, now, true);
          px = x;
          py = y;
        }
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
      const ang = Math.atan2(b.y - a.y, b.x - a.x) + (Math.random() < 0.5 ? 1 : -1) * rnd(0.3, 0.8);
      this.tips.push({ x: b.x, y: b.y, ang, w: rnd(0.9, 1.3), life: rnd(60, 180), hit: 0, ray: -1 });
    }
    this.version++;
  }
}
