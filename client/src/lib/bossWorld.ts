import { getPrefs } from './prefs';
import { lavaFrame } from './lavaGL';

/**
 * The boss-fight world, only with Impact (not Simple, not reduced motion, not in a hidden window).
 * The screen reacts to what you do, on one canvas over the app that only draws while something is
 * showing:
 * - Glass: typing hits the screen above the message box, each hit a spiderweb of cracks that catch
 *   the light; sending shatters them into shards that tumble away. Stop typing and the cracks fade.
 * - Lava: everything you do (keys, sends, moving between places) heats things up. Hot, the edges
 *   glow; hotter, molten lava rises along the bottom with heat haze above it (lavaGL.ts). It cools
 *   when you calm down.
 * - Weather when you're idle: usually frost creeps in from the edges, and when you come back the
 *   frost cracks along your mouse and then melts. Now and then it snows instead: flakes fall and
 *   settle, and your mouse leaves footprints in it.
 * Everything stays toward the edges, so the middle of the screen (what you're reading) stays clear.
 */

const on = () => {
  const p = getPrefs();
  return p.transition === 'impact' && p.theme !== 'simple' && !matchMedia('(prefers-reduced-motion: reduce)').matches && document.visibilityState === 'visible';
};
const now = () => performance.now();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
// for testing: localStorage themoon:boss-idle-ms and themoon:boss-weather ('frost' | 'snow')
const idleMs = () => +(localStorage.getItem('themoon:boss-idle-ms') ?? '') || 20000;

type Pt = { x: number; y: number };
type Crack = { pts: Pt[]; born: number; grow: number; fall: number; vy: number };
type Flake = { x: number; y: number; r: number; vy: number; sway: number };
type Print = { x: number; y: number; a: number; left: boolean; born: number };

let canvas: HTMLCanvasElement | null = null;
let g: CanvasRenderingContext2D | null = null;
let raf = 0;
let lastFrame = 0;
let lastDraw = 0;

// state
let heat = 0; // 0..100, lava
let lastAct = now();
let lastHot = now(); // only keys, sends and moves heat things up; the mouse doesn't
let typed = 0; // keys since the last send, for the glass
let cracks: Crack[] = [];
let weather: 'frost' | 'snow' | null = null;
let freeze = 0; // 0..1, how far the frost or snow has come in
let melting = false;
let lastInput = now();
let lastMouse: Pt | null = null;
let mouseRun = 0; // px moved since the last crack branch or footprint
let stepLeft = false;
let flakes: Flake[] = [];
let prints: Print[] = [];
let frostTex: HTMLCanvasElement | null = null;
let thawing = false;

function ensure() {
  if (!canvas?.isConnected) {
    canvas = document.createElement('canvas');
    canvas.className = 'boss-world';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    g = canvas.getContext('2d');
  }
  if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    frostTex = null;
  }
  if (!raf) {
    lastFrame = now();
    raf = requestAnimationFrame(loop);
  }
}

/** Something happened: a key, a send, or a move between places. */
export function feel(kind: 'key' | 'send' | 'move', box?: HTMLElement) {
  if (!on()) return;
  heat = Math.min(100, heat + (kind === 'key' ? 1.1 : kind === 'send' ? 7 : 9));
  lastAct = now();
  lastHot = now();
  wake();
  if (kind === 'key' && box) {
    typed++;
    if (typed % 12 === 0) crackFrom(box);
  }
  if (kind === 'send') shatter();
  ensure();
}

// ---- glass ----
// A hit makes a spiderweb: jagged rays from a crushed centre, rings joining them. Each crack is drawn
// the way a real one looks: a dark hairline, a thin bright edge that only catches the light where it
// faces it (light from the top left), and a faint prism fringe. Sending breaks the webs into shards
// that tumble away, glinting as they turn.
type Web = { c: Pt; R: number; born: number; rays: Pt[][]; rings: Pt[][]; crumbs: Pt[][] };
type Shard = { pts: Pt[]; x: number; y: number; vx: number; vy: number; rot: number; spin: number; born: number };
let webs: Web[] = [];
let shards: Shard[] = [];
const LIGHT = -Math.PI * 0.75; // light from the top left

function rayAt(ray: Pt[], c: Pt, r: number): Pt {
  // the point where a ray crosses radius r from the centre
  for (let i = 1; i < ray.length; i++) {
    const d = Math.hypot(ray[i].x - c.x, ray[i].y - c.y);
    if (d >= r) {
      const d0 = Math.hypot(ray[i - 1].x - c.x, ray[i - 1].y - c.y);
      const k = d === d0 ? 1 : (r - d0) / (d - d0);
      return { x: ray[i - 1].x + (ray[i].x - ray[i - 1].x) * k, y: ray[i - 1].y + (ray[i].y - ray[i - 1].y) * k };
    }
  }
  return ray[ray.length - 1];
}
function jag(a: Pt, b: Pt, bow: number): Pt[] {
  // a crack between two points: a few kinks and a slight bow, never a straight line
  const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 9));
  const nx = -(b.y - a.y);
  const ny = b.x - a.x;
  const l = Math.hypot(nx, ny) || 1;
  const pts = [a];
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const off = Math.sin(k * Math.PI) * bow + rnd(-1.6, 1.6);
    pts.push({ x: a.x + (b.x - a.x) * k + (nx / l) * off, y: a.y + (b.y - a.y) * k + (ny / l) * off });
  }
  pts.push(b);
  return pts;
}
function crackFrom(box: HTMLElement) {
  const r = box.getBoundingClientRect();
  const level = Math.min(1, typed / 120);
  // spread the hits out along the box, never two on top of each other
  let c: Pt = { x: rnd(r.left + 40, r.right - 40), y: r.top - rnd(6, 40) };
  for (let i = 0; i < 8 && webs.some((w) => Math.abs(w.c.x - c.x) < 170); i++) c = { x: rnd(r.left + 40, r.right - 40), y: r.top - rnd(6, 40) };
  const R = rnd(70, 120) * (1 + level * 0.9);
  const n = 9 + Math.floor(Math.random() * 6);
  const rays: Pt[][] = [];
  const angles: number[] = [];
  for (let k = 0; k < n; k++) angles.push(((k + rnd(-0.3, 0.3)) / n) * Math.PI * 2);
  for (const a0 of angles) {
    let a = a0;
    // rays heading down over the message box stay short, so what you type stays readable
    const len = R * rnd(0.5, 1.15) * (Math.sin(a0) > 0.3 ? 0.35 : 1);
    const pts: Pt[] = [{ x: c.x + Math.cos(a) * rnd(3, 7), y: c.y + Math.sin(a) * rnd(3, 7) }];
    for (let d = 6; d < len; ) {
      const step = rnd(8, 18);
      a += rnd(-0.12, 0.12);
      const p = pts[pts.length - 1];
      pts.push({ x: p.x + Math.cos(a) * step, y: p.y + Math.sin(a) * step });
      d += step;
    }
    rays.push(pts);
  }
  const rings: Pt[][] = [];
  for (const f of [0.12, 0.24, 0.4, 0.62]) {
    for (let k = 0; k < n; k++) {
      if (Math.random() < 0.2 + f * 0.4) continue;
      const r0 = R * f * rnd(0.85, 1.15);
      const A = rays[k];
      const B = rays[(k + 1) % n];
      const lenA = Math.hypot(A[A.length - 1].x - c.x, A[A.length - 1].y - c.y);
      const lenB = Math.hypot(B[B.length - 1].x - c.x, B[B.length - 1].y - c.y);
      if (r0 > lenA || r0 > lenB) continue;
      // a concentric crack is a rough arc around the hit, not a straight bridge
      const pa = rayAt(A, c, r0);
      const pb = rayAt(B, c, r0 * rnd(0.92, 1.08));
      const a0 = Math.atan2(pa.y - c.y, pa.x - c.x);
      let a1 = Math.atan2(pb.y - c.y, pb.x - c.x);
      while (a1 < a0) a1 += Math.PI * 2;
      const r1 = Math.hypot(pb.x - c.x, pb.y - c.y);
      const m = Math.max(3, Math.round(((a1 - a0) * r0) / 7));
      const arc = [pa];
      for (let i = 1; i < m; i++) {
        const k = i / m;
        const rr = r0 + (r1 - r0) * k + rnd(-1.8, 1.8);
        arc.push({ x: c.x + Math.cos(a0 + (a1 - a0) * k) * rr, y: c.y + Math.sin(a0 + (a1 - a0) * k) * rr });
      }
      arc.push(pb);
      rings.push(arc);
    }
  }
  // the crushed middle: tiny chips
  const crumbs: Pt[][] = [];
  for (let i = 0; i < 16; i++) {
    const a = rnd(0, Math.PI * 2);
    const d = rnd(1, 9);
    const p = { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d };
    const b = a + rnd(1, 2.2);
    crumbs.push([p, { x: p.x + Math.cos(b) * rnd(2, 5), y: p.y + Math.sin(b) * rnd(2, 5) }]);
  }
  webs.push({ c, R, born: now(), rays, rings, crumbs });
  if (webs.length > 4) webs.shift();
}
function shatter() {
  const t = now();
  for (const w of webs) {
    // pieces between neighbouring rays, cut at the rings
    const n = w.rays.length;
    const bands = [0, 0.12, 0.24, 0.4, 0.62, 1].map((f) => w.R * f);
    for (let k = 0; k < n; k++) {
      const A = w.rays[k];
      const B = w.rays[(k + 1) % n];
      for (let i = 0; i < bands.length - 1; i++) {
        const lenA = Math.hypot(A[A.length - 1].x - w.c.x, A[A.length - 1].y - w.c.y);
        if (bands[i] > lenA) break;
        const pts = [rayAt(A, w.c, bands[i]), rayAt(A, w.c, bands[i + 1]), rayAt(B, w.c, bands[i + 1]), rayAt(B, w.c, bands[i])];
        const x = pts.reduce((s, p) => s + p.x, 0) / 4;
        const y = pts.reduce((s, p) => s + p.y, 0) / 4;
        const out = Math.atan2(y - w.c.y, x - w.c.x);
        const push = rnd(60, 220);
        shards.push({ pts: pts.map((p) => ({ x: p.x - x, y: p.y - y })), x, y, vx: Math.cos(out) * push, vy: Math.sin(out) * push - rnd(80, 260), rot: 0, spin: rnd(-6, 6), born: t });
      }
    }
  }
  webs = [];
  for (const c of cracks) if (!c.fall) (c.fall = t), (c.vy = rnd(-120, 40));
  typed = 0;
}

// a crack in the light: dark hairline, then a bright edge only where it faces the light
function crackLine(pts: Pt[], m: number, alpha: number, width = 1) {
  if (!g || m < 2) return;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = `rgb(2 4 10 / ${0.55 * alpha})`;
  g.lineWidth = 2.4 * width;
  path(pts, m, 0.8);
  g.strokeStyle = `rgb(200 220 255 / ${0.07 * alpha})`;
  g.lineWidth = 5 * width;
  path(pts, m, 0);
  // bright edge, in a few strengths so it stays cheap
  const buckets: Path2D[] = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
  for (let i = 1; i < m; i++) {
    const a = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
    const lit = Math.pow(Math.abs(Math.sin(a - LIGHT)), 3);
    const b = buckets[Math.min(3, Math.floor(lit * 4))];
    b.moveTo(pts[i - 1].x, pts[i - 1].y);
    b.lineTo(pts[i].x, pts[i].y);
  }
  g.lineWidth = 0.9 * width;
  for (let k = 0; k < 4; k++) {
    const a = alpha * (0.35 + 0.22 * k);
    g.strokeStyle = `rgb(245 249 255 / ${a})`;
    g.stroke(buckets[k]);
  }
  // a faint prism fringe on the most lit edges
  g.save();
  g.lineWidth = 0.7 * width;
  g.translate(0.9, 0);
  g.strokeStyle = `rgb(120 200 255 / ${0.35 * alpha})`;
  g.stroke(buckets[3]);
  g.translate(-1.8, 0);
  g.strokeStyle = `rgb(255 190 150 / ${0.25 * alpha})`;
  g.stroke(buckets[3]);
  g.restore();
}
function cut(pts: Pt[], c: Pt, reach: number) {
  // how many points of a ray are within reach of the centre (the web grows outward)
  let m = 0;
  while (m < pts.length && Math.hypot(pts[m].x - c.x, pts[m].y - c.y) <= reach) m++;
  return m;
}
function drawCracks(t: number, dt: number) {
  if (!g) return;
  const calm = t - lastAct > 2500;
  const fade = calm ? Math.max(0, 1 - (t - lastAct - 2500) / 3500) : 1;
  if (fade <= 0) webs = [];
  for (const w of webs) {
    // the crack runs out from the hit fast, like a real one
    const grow = Math.min(1, (t - w.born) / 220);
    const reach = w.R * 1.2 * (1 - Math.pow(1 - grow, 3));
    // the crushed middle catches light as a soft white spot
    const glow = g.createRadialGradient(w.c.x, w.c.y, 0, w.c.x, w.c.y, 16);
    glow.addColorStop(0, `rgb(235 242 255 / ${0.32 * fade})`);
    glow.addColorStop(1, 'rgb(235 242 255 / 0)');
    g.fillStyle = glow;
    g.fillRect(w.c.x - 16, w.c.y - 16, 32, 32);
    for (const cr of w.crumbs) crackLine(cr, 2, fade * 0.8, 0.8);
    for (const ray of w.rays) crackLine(ray, cut(ray, w.c, reach), fade);
    for (const ring of w.rings) {
      const d = Math.hypot(ring[0].x - w.c.x, ring[0].y - w.c.y);
      if (reach > d) crackLine(ring, Math.min(ring.length, 1 + Math.ceil(((reach - d) / 30) * ring.length)), fade * 0.85, 0.85);
    }
  }
  shards = shards.filter((s) => {
    const age = t - s.born;
    s.vy += 1500 * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.rot += s.spin * dt;
    const a = Math.max(0, 1 - age / 750);
    g!.save();
    g!.translate(s.x, s.y);
    g!.rotate(s.rot);
    g!.beginPath();
    g!.moveTo(s.pts[0].x, s.pts[0].y);
    for (const p of s.pts.slice(1)) g!.lineTo(p.x, p.y);
    g!.closePath();
    // a glint as the piece turns toward the light
    const glint = Math.pow(Math.max(0, Math.cos(s.rot * 2 + s.spin)), 6);
    g!.fillStyle = `rgb(220 232 255 / ${(0.05 + 0.3 * glint) * a})`;
    g!.fill();
    g!.lineWidth = 1;
    g!.strokeStyle = `rgb(245 249 255 / ${(0.45 + 0.5 * glint) * a})`;
    g!.stroke();
    g!.restore();
    return age < 750 && s.y < innerHeight + 80;
  });
  // the frost's mouse cracks and anything older
  cracks = cracks.filter((c) => {
    if (c.fall) {
      c.vy += 1800 * dt;
      for (const p of c.pts) p.y += c.vy * dt;
      return t - c.fall < 600;
    }
    return !calm || t - lastAct < 6000;
  });
  for (const c of cracks) {
    const shown = Math.min(1, (t - c.born) / c.grow);
    const m = Math.max(2, Math.ceil(c.pts.length * shown));
    let alpha = c.fall ? 1 - (t - c.fall) / 600 : 1;
    if (calm && !c.fall) alpha *= fade;
    crackLine(c.pts, m, alpha);
  }
}
function path(pts: Pt[], m: number, off: number) {
  if (!g) return;
  g.beginPath();
  g.moveTo(pts[0].x + off, pts[0].y + off);
  for (let i = 1; i < m; i++) g.lineTo(pts[i].x + off, pts[i].y + off);
  g.stroke();
}

// ---- lava (drawn by the graphics card, lavaGL.ts) ----
let lavaLive = false;
function drawLava(t: number, dt: number) {
  // cools quickly once you calm down: a few seconds from molten to nothing
  if (t - lastHot > 1200) heat = Math.max(0, heat - 14 * dt);
  lavaLive = lavaFrame(heat / 100, t, dt);
}

// ---- weather ----
function wake() {
  lastInput = now();
  if (weather && freeze > 0) melting = true;
}
function makeFrost(W: number, H: number) {
  // feathery ice: crystals grow in from the edges and branch like ferns, finer at every level, over
  // a fine grain of frozen droplets. Drawn once, then only shown through a growing frame.
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  if (!x) return c;
  x.lineCap = 'round';
  const grow = (px: number, py: number, a: number, len: number, w: number, depth: number) => {
    let qx = px;
    let qy = py;
    const steps = 4;
    for (let s = 0; s < steps; s++) {
      const nx = qx + (Math.cos(a) * len) / steps;
      const ny = qy + (Math.sin(a) * len) / steps;
      x.lineWidth = w;
      x.globalAlpha = 0.25 + 0.4 * w;
      x.beginPath();
      x.moveTo(qx, qy);
      x.lineTo(nx, ny);
      x.stroke();
      if (depth > 0) {
        const side = len * rnd(0.28, 0.42);
        grow(nx, ny, a + rnd(0.9, 1.15), side, w * 0.6, depth - 1);
        grow(nx, ny, a - rnd(0.9, 1.15), side, w * 0.6, depth - 1);
      }
      qx = nx;
      qy = ny;
      a += rnd(-0.12, 0.12);
    }
  };
  x.strokeStyle = 'rgb(236 245 255)';
  for (let i = 0; i < 260; i++) {
    const edge = Math.floor(Math.random() * 4);
    const d = Math.pow(Math.random(), 2.4) * Math.min(W, H) * 0.32;
    const px = edge === 0 ? d : edge === 1 ? W - d : Math.random() * W;
    const py = edge === 2 ? d : edge === 3 ? H - d : Math.random() * H;
    // grow inward, roughly away from the nearest edge
    const inward = edge === 0 ? 0 : edge === 1 ? Math.PI : edge === 2 ? Math.PI / 2 : -Math.PI / 2;
    grow(px, py, inward + rnd(-1.1, 1.1), rnd(30, 110), rnd(0.8, 1.6), 2);
  }
  // frozen droplets: a fine grain, densest at the edges
  x.fillStyle = 'rgb(240 248 255)';
  for (let i = 0; i < 9000; i++) {
    const edge = Math.floor(Math.random() * 4);
    const d = Math.pow(Math.random(), 1.8) * Math.min(W, H) * 0.4;
    const px = edge === 0 ? d : edge === 1 ? W - d : Math.random() * W;
    const py = edge === 2 ? d : edge === 3 ? H - d : Math.random() * H;
    x.globalAlpha = rnd(0.08, 0.45);
    x.fillRect(px, py, rnd(0.6, 1.6), rnd(0.6, 1.6));
  }
  return c;
}
// the frosted glass itself: the page behind the edges goes soft and milky, like breath on a window
let frostGlass: HTMLDivElement | null = null;
function glass(amount: number) {
  if (amount <= 0) {
    frostGlass?.remove();
    frostGlass = null;
    return;
  }
  if (!frostGlass?.isConnected) {
    frostGlass = document.createElement('div');
    frostGlass.className = 'boss-frost';
    frostGlass.setAttribute('aria-hidden', 'true');
    document.body.appendChild(frostGlass);
  }
  frostGlass.style.setProperty('--f', amount.toFixed(3));
}
function edgeMask(W: number, H: number, amount: number, colour: string) {
  if (!g) return;
  // a frame that thickens with amount; the middle (what you're reading) stays clear
  const inner = Math.max(W, H) * (0.75 - amount * 0.3);
  const grad = g.createRadialGradient(W / 2, H / 2, inner * 0.45, W / 2, H / 2, inner);
  grad.addColorStop(0, 'rgb(0 0 0 / 0)');
  grad.addColorStop(1, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
}
function drawWeather(t: number, dt: number) {
  if (!g || !canvas) return;
  const W = canvas.width;
  const H = canvas.height;
  if (!weather && t - lastInput > idleMs()) {
    const forced = localStorage.getItem('themoon:boss-weather');
    weather = forced === 'snow' || forced === 'frost' ? forced : Math.random() < 0.25 ? 'snow' : 'frost';
    freeze = 0;
    melting = false;
    heat = Math.min(heat, 30);
  }
  if (!weather) return;
  if (melting) freeze = Math.max(0, freeze - dt / (weather === 'frost' ? 2.2 : 3.5));
  else freeze = Math.min(1, freeze + dt / 3.5);
  if (freeze <= 0 && melting) {
    weather = null;
    glass(0);
    cracks = cracks.filter((c) => c.fall);
    prints = [];
    flakes = [];
    return;
  }
  if (weather === 'frost') {
    if (!frostTex) frostTex = makeFrost(W, H);
    glass(freeze);
    // the ice, shown through a frame that grows with freeze
    g.save();
    g.globalAlpha = Math.min(1, freeze * 1.2);
    g.drawImage(frostTex, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    edgeMask(W, H, freeze, 'rgb(0 0 0 / 1)');
    g.restore();
    edgeMask(W, H, freeze, `rgb(205 225 250 / ${0.16 * freeze})`);
  } else {
    // snow: flakes at three depths (far ones small and sharp, near ones big and out of focus), a
    // soft drift along the bottom, footprints pressed into it
    edgeMask(W, H, freeze * 0.8, `rgb(235 242 255 / ${0.22 * freeze})`);
    if (!melting && flakes.length < 220 * freeze && Math.random() < 0.95) {
      const z = Math.random();
      const near = z > 0.92;
      flakes.push({ x: rnd(-20, W), y: -20, r: near ? rnd(7, 14) : z > 0.6 ? rnd(1.6, 3) : rnd(0.7, 1.5), vy: near ? rnd(110, 170) : 25 + z * 70, sway: rnd(0, 6) });
    }
    flakes = flakes.filter((f) => {
      f.y += f.vy * dt;
      f.x += (Math.sin(t / 900 + f.sway) * 10 + 8) * dt * (f.r > 6 ? 2 : 1);
      if (f.r > 6) {
        // close to the eye: a soft round blur
        const b = g!.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        b.addColorStop(0, 'rgb(255 255 255 / 0.28)');
        b.addColorStop(0.6, 'rgb(255 255 255 / 0.12)');
        b.addColorStop(1, 'rgb(255 255 255 / 0)');
        g!.fillStyle = b;
        g!.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      } else {
        g!.fillStyle = `rgb(255 255 255 / ${f.r > 1.5 ? 0.9 : 0.55})`;
        g!.beginPath();
        g!.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        g!.fill();
      }
      return f.y < H - (f.r > 6 ? -20 : freeze * 24);
    });
    // the drift: lit from above, shadowed blue underneath, with a bright rim on its top
    const drift = freeze * 42;
    const top = (x: number) => H - drift - Math.sin(x / 110 + 1) * 6 - Math.sin(x / 37) * 2.5;
    const dg = g.createLinearGradient(0, H - drift - 10, 0, H);
    dg.addColorStop(0, `rgb(248 251 255 / ${0.95 * freeze})`);
    dg.addColorStop(0.5, `rgb(214 226 245 / ${0.92 * freeze})`);
    dg.addColorStop(1, `rgb(160 178 210 / ${0.9 * freeze})`);
    g.fillStyle = dg;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) g.lineTo(x, top(x));
    g.lineTo(W, H);
    g.fill();
    g.strokeStyle = `rgb(255 255 255 / ${0.8 * freeze})`;
    g.lineWidth = 1.2;
    g.beginPath();
    for (let x = 0; x <= W; x += 16) (x ? g.lineTo(x, top(x)) : g.moveTo(x, top(x)));
    g.stroke();
    // footprints: packed snow left behind, a soft print with a brighter rim and a few loose crumbs
    prints = prints.filter((p) => t - p.born < 8000);
    for (const p of prints) {
      const a = (1 - (t - p.born) / 8000) * Math.min(1, freeze * 1.5);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a + Math.PI / 2);
      g.translate(p.left ? -6 : 6, 0);
      g.beginPath();
      // a shoe sole: wide toe, narrow waist, round heel
      g.moveTo(0, -9);
      g.bezierCurveTo(5.2, -9, 5.4, -1, 3.4, 3);
      g.bezierCurveTo(2.6, 5, 4.2, 8, 3.4, 11);
      g.bezierCurveTo(2.8, 14, -2.8, 14, -3.4, 11);
      g.bezierCurveTo(-4.2, 8, -2.6, 5, -3.4, 3);
      g.bezierCurveTo(-5.4, -1, -5.2, -9, 0, -9);
      const f = g.createLinearGradient(-4, -9, 4, 12);
      f.addColorStop(0, `rgb(235 242 255 / ${0.34 * a})`);
      f.addColorStop(1, `rgb(200 214 240 / ${0.22 * a})`);
      g.fillStyle = f;
      g.fill();
      g.lineWidth = 0.8;
      g.strokeStyle = `rgb(250 252 255 / ${0.55 * a})`;
      g.stroke();
      g.fillStyle = `rgb(245 249 255 / ${0.5 * a})`;
      for (let i = 0; i < 5; i++) g.fillRect(Math.sin(p.born + i * 7) * 7, Math.cos(p.born * 3 + i) * 12, 1.2, 1.2);
      g.restore();
    }
  }
}
function onMove(e: PointerEvent) {
  const p = { x: e.clientX, y: e.clientY };
  const prev = lastMouse;
  // the browser sends a move without moving when the page changes under a still mouse: not you
  if (prev && prev.x === p.x && prev.y === p.y) return;
  lastMouse = p;
  if (weather && freeze > 0.05 && prev) {
    const d = Math.hypot(p.x - prev.x, p.y - prev.y);
    mouseRun += d;
    const a = Math.atan2(p.y - prev.y, p.x - prev.x);
    if (weather === 'frost' && mouseRun > 26) {
      // the frost cracks along where the mouse goes, with short side branches
      mouseRun = 0;
      const pts = jag(prev, p, rnd(-6, 6));
      cracks.push({ pts, born: now(), grow: 60, fall: 0, vy: 0 });
      if (Math.random() < 0.6) {
        const b = a + (Math.random() < 0.5 ? 1 : -1) * rnd(0.7, 1.3);
        const l = rnd(14, 46);
        cracks.push({ pts: jag(p, { x: p.x + Math.cos(b) * l, y: p.y + Math.sin(b) * l }, rnd(-3, 3)), born: now(), grow: 100, fall: 0, vy: 0 });
      }
    } else if (weather === 'snow' && mouseRun > 30) {
      mouseRun = 0;
      stepLeft = !stepLeft;
      prints.push({ x: p.x, y: p.y, a, left: stepLeft, born: now() });
    }
    lastAct = now();
    ensure();
  }
  // moving counts as coming back, but only after the frost has cracked a little
  if (weather && freeze > 0 && !melting) {
    if (!thawing) {
      thawing = true;
      setTimeout(() => {
        thawing = false;
        wake();
      }, 900);
    }
  } else lastInput = now();
}

function loop() {
  raf = 0;
  if (!canvas || !g) return;
  const t = now();
  const dt = Math.min(0.05, (t - lastFrame) / 1000);
  lastFrame = t;
  // about 30 frames a second is plenty for this
  if (t - lastDraw >= 30) {
    lastDraw = t;
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (on()) {
      drawWeather(t, dt);
      drawLava(t, dt);
      drawCracks(t, dt);
    } else {
      cracks = [];
      webs = [];
      shards = [];
      heat = 0;
      lavaLive = lavaFrame(0, t, 1);
      weather = null;
      glass(0);
    }
  }
  const busy = cracks.length || webs.length || shards.length || lavaLive || heat > 0 || weather;
  if (busy) raf = requestAnimationFrame(loop);
  else {
    canvas.remove();
    canvas = null;
    g = null;
  }
}

// keep an eye on idleness only while Impact is on: a light timer, no drawing until something shows
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', onMove, { passive: true });
  for (const ev of ['keydown', 'pointerdown', 'wheel'] as const) window.addEventListener(ev, wake, { passive: true, capture: true });
  setInterval(() => {
    if (on() && !raf && now() - lastInput > idleMs()) ensure();
  }, 2000);
}
