import { getPrefs } from './prefs';
import { CrackNet, type Pt } from './crackNet';
import { winterFrame } from './winterGL';
import { glassFrame, glassOff } from './glassGL';
import { themeOf } from './theme';

/**
 * The boss-fight world, only with Impact (not Simple, not reduced motion, not in a hidden window).
 * The screen is a sheet of glass that reacts to what you do:
 * - Glass: every key taps the glass where you're typing. The first tap breaks it like a windshield;
 *   every tap after pushes the cracks further, so they keep spreading while you type. The pieces
 *   reflect the sky and catch a light that follows the mouse (glassGL.ts). Sending breaks it: the
 *   pieces fall away. Stop typing and the cracks fade.
 * - Weather when you're idle: usually black ice slowly freezes over the whole page (thick at the
 *   edges, clear in the middle), and moving the mouse cracks it, the cracks running on by
 *   themselves; now and then it snows instead: snow pours down from the top edge like sifted flour
 *   until it covers the screen like a floor, and the mouse leaves tyre tracks in it (winterGL.ts). A key, a click or the wheel clears
 *   it at once.
 */

const on = () => {
  const p = getPrefs();
  return p.transition === 'impact' && !themeOf(p.theme).still && !matchMedia('(prefers-reduced-motion: reduce)').matches && document.visibilityState === 'visible';
};
const now = () => performance.now();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
// for testing: localStorage themoon:boss-idle-ms, themoon:boss-weather ('ice' | 'snow'),
// themoon:boss-freeze-s (how long the ice or snow takes to cover)
const num = (k: string, d: number) => +(localStorage.getItem(k) ?? '') || d;
const idleMs = () => num('themoon:boss-idle-ms', 20000);
const coverSecs = () => num('themoon:boss-freeze-s', 30);
const LIGHT = -Math.PI * 0.75; // light from the top left

type Shard = { pts: Pt[]; x: number; y: number; vx: number; vy: number; rot: number; spin: number; born: number };
type Flake = { x: number; y: number; r: number; vy: number; sway: number; land: number };

let canvas: HTMLCanvasElement | null = null;
let g: CanvasRenderingContext2D | null = null;
let raf = 0;
let lastFrame = 0;
let lastDraw = 0;
let lastAct = now();
let typed = 0;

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
  }
  if (!raf) {
    lastFrame = now();
    raf = requestAnimationFrame(loop);
  }
}

/** Something happened: a key (at is where you're typing), a send, or a move between places. */
export function feel(kind: 'key' | 'send' | 'move', box?: HTMLElement, at?: Pt) {
  if (!on()) return;
  const t = now();
  lastAct = t;
  wake();
  if (kind === 'key' && box) {
    typed++;
    const r = box.getBoundingClientRect();
    tap(at ?? { x: r.left + 40, y: r.top + 20 }, box);
  }
  if (kind === 'send') shatter();
  ensure();
}

// ---- glass ----
const pane = new CrackNet(2400, 1.6, { glass: true });
let paneMain: HTMLElement | null = null;
let shards: Shard[] = [];
let breakFlash = -1e9;

function tap(at: Pt, box: HTMLElement) {
  const t = now();
  const level = Math.min(1, typed / 140);
  // a fresh hit where you're typing once you've moved on from the last one, otherwise this tap
  // drives the cracks further
  // (like a real windshield: one or two impact points, not a hit under every word)
  if (!pane.hits.length || (pane.nearestHit(at) > 380 && pane.hits.length < 3)) pane.hit(at, t, Math.round(rnd(7, 11)), 1 + level * 0.5);
  pane.grow(7 + level * 12, t);
  paneMain = box.closest('main');
}

// Paths for a crack network, rebuilt only when it changes.
// With a light (the mouse), each crack's wall catches it by how it faces that light.
type Paths = { v: number; lx: number; ly: number; dark: Path2D; lit: Path2D[]; ring: Path2D };
const paths = new WeakMap<CrackNet, Paths>();
function build(net: CrackNet, light?: Pt): Paths {
  const had = paths.get(net);
  if (had && had.v === net.version && (!light || Math.hypot(had.lx - light.x, had.ly - light.y) < 10)) return had;
  const p: Paths = { v: net.version, lx: light?.x ?? 0, ly: light?.y ?? 0, dark: new Path2D(), lit: [new Path2D(), new Path2D(), new Path2D(), new Path2D()], ring: new Path2D() };
  for (const s of net.segs) {
    p.dark.moveTo(s.ax + 0.8, s.ay + 0.8);
    p.dark.lineTo(s.bx + 0.8, s.by + 0.8);
    const a = Math.atan2(s.by - s.ay, s.bx - s.ax);
    const toLight = light ? Math.atan2(light.y - (s.ay + s.by) / 2, light.x - (s.ax + s.bx) / 2) : LIGHT;
    const near = light ? Math.max(0.25, 1 - Math.hypot(light.x - s.ax, light.y - s.ay) / 900) : 1;
    const lit = Math.pow(Math.abs(Math.sin(a - toLight)), 3) * near;
    const q = s.ring ? p.ring : p.lit[Math.min(3, Math.floor(lit * 4))];
    q.moveTo(s.ax, s.ay);
    q.lineTo(s.bx, s.by);
  }
  paths.set(net, p);
  return p;
}

// The cracks bend the page behind them: a displacement map (pushed one way on one side of each
// crack, the other way on the other side) used by an SVG filter on the chat.
let glassSvg: SVGSVGElement | null = null;
let mapCanvas: HTMLCanvasElement | null = null;
let mapDone = -1;
let mapAt = 0;
function unbend() {
  if (paneMain) paneMain.style.filter = '';
  mapDone = -1;
}
function refract(t: number) {
  const main = paneMain;
  if (!main?.isConnected || !pane.segs.length) return unbend();
  if (mapDone === pane.version || t - mapAt < 140) return;
  mapDone = pane.version;
  mapAt = t;
  const W = Math.round(innerWidth / 2);
  const H = Math.round(innerHeight / 2);
  if (!mapCanvas) mapCanvas = document.createElement('canvas');
  mapCanvas.width = W;
  mapCanvas.height = H;
  const m = mapCanvas.getContext('2d')!;
  m.fillStyle = 'rgb(128 128 0)';
  m.fillRect(0, 0, W, H);
  m.filter = 'blur(1px)';
  m.lineCap = 'round';
  m.lineWidth = 2.2;
  for (const s of pane.segs) {
    if (s.w < 0.8) continue;
    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    for (const side of [1, -1]) {
      m.strokeStyle = `rgb(${Math.round(128 + side * nx * 110)} ${Math.round(128 + side * ny * 110)} 0)`;
      m.beginPath();
      m.moveTo((s.ax + nx * side * 2.4) / 2, (s.ay + ny * side * 2.4) / 2);
      m.lineTo((s.bx + nx * side * 2.4) / 2, (s.by + ny * side * 2.4) / 2);
      m.stroke();
    }
  }
  if (!glassSvg?.isConnected) {
    const d = document.createElement('div');
    d.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="boss-glass" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feImage result="map" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="map" scale="9" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`;
    glassSvg = d.firstElementChild as SVGSVGElement;
    document.body.appendChild(glassSvg);
  }
  const r = main.getBoundingClientRect();
  const f = glassSvg.querySelector('filter')!;
  for (const [k, v] of [['x', 0], ['y', 0], ['width', r.width], ['height', r.height]] as const) f.setAttribute(k, String(v));
  const img = glassSvg.querySelector('feImage')!;
  for (const [k, v] of [['x', -r.left], ['y', -r.top], ['width', innerWidth], ['height', innerHeight]] as const) img.setAttribute(k, String(v));
  img.setAttribute('href', mapCanvas.toDataURL('image/png'));
  main.style.filter = 'url(#boss-glass)';
}

function shatter() {
  const t = now();
  // the pieces between neighbouring cracks and their rings fall out
  for (const h of pane.hits) {
    const n = h.rays.length;
    const bands = [0, ...h.rings, Infinity];
    for (let k = 0; k < n; k++) {
      const A = h.rays[k];
      const B = h.rays[(k + 1) % n];
      const top = Math.min(A.len, B.len);
      for (let i = 0; i < bands.length - 1 && bands[i] < top; i++) {
        const r0 = bands[i];
        const r1 = Math.min(bands[i + 1], top);
        let b = B.ang;
        while (b < A.ang) b += Math.PI * 2;
        const mid = (A.ang + b) / 2;
        piece(
          [
            { x: h.x + Math.cos(A.ang) * r0, y: h.y + Math.sin(A.ang) * r0 },
            { x: h.x + Math.cos(A.ang) * r1, y: h.y + Math.sin(A.ang) * r1 },
            { x: h.x + Math.cos(mid) * r1 * 1.02, y: h.y + Math.sin(mid) * r1 * 1.02 },
            { x: h.x + Math.cos(b) * r1, y: h.y + Math.sin(b) * r1 },
            { x: h.x + Math.cos(b) * r0, y: h.y + Math.sin(b) * r0 },
          ],
          h,
          t,
        );
      }
    }
  }
  // and small chips from along the rest of the cracks
  for (let i = 0; i < pane.segs.length && shards.length < 260; i += 14) {
    const s = pane.segs[i];
    const c = { x: (s.ax + s.bx) / 2, y: (s.ay + s.by) / 2 };
    const r = rnd(5, 14);
    const a = rnd(0, 6.3);
    piece([0, 1, 2].map((k) => ({ x: c.x + Math.cos(a + k * 2.1 + rnd(-0.4, 0.4)) * r, y: c.y + Math.sin(a + k * 2.1 + rnd(-0.4, 0.4)) * r })), c, t);
  }
  if (pane.segs.length) breakFlash = t;
  pane.clear();
  glassOff();
  unbend();
  typed = 0;
}
function piece(pts: Pt[], from: Pt, t: number) {
  const x = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const out = Math.atan2(y - from.y, x - from.x);
  const push = rnd(60, 240);
  shards.push({ pts: pts.map((p) => ({ x: p.x - x, y: p.y - y })), x, y, vx: Math.cos(out) * push, vy: Math.sin(out) * push - rnd(60, 240), rot: 0, spin: rnd(-6, 6), born: t });
}

function drawGlass(t: number, dt: number) {
  if (!g) return;
  const calm = t - lastAct;
  const fade = calm < 5000 ? 1 : Math.max(0, 1 - (calm - 5000) / 3000);
  if (fade <= 0 && pane.segs.length) {
    pane.clear();
    glassOff();
    unbend();
  }
  if (pane.segs.length) {
    const light = lastMouse ?? { x: innerWidth * 0.3, y: innerHeight * 0.2 };
    glassFrame(pane, light, fade, t);
    const p = build(pane, light);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // a dark hairline under each crack, a faint wide sheen, then the bright edge where it faces the light
    g.strokeStyle = `rgb(2 4 10 / ${0.5 * fade})`;
    g.lineWidth = 2.2;
    g.stroke(p.dark);
    g.strokeStyle = `rgb(200 220 255 / ${0.06 * fade})`;
    g.lineWidth = 5;
    for (const q of p.lit) g.stroke(q);
    g.lineWidth = 0.9;
    for (let k = 0; k < 4; k++) {
      g.strokeStyle = `rgb(245 249 255 / ${fade * (0.3 + 0.22 * k)})`;
      g.stroke(p.lit[k]);
    }
    g.strokeStyle = `rgb(235 243 255 / ${0.5 * fade})`;
    g.lineWidth = 0.8;
    g.stroke(p.ring);
    // a prism fringe on the brightest edges
    g.save();
    g.lineWidth = 0.7;
    g.translate(0.9, 0);
    g.strokeStyle = `rgb(120 200 255 / ${0.35 * fade})`;
    g.stroke(p.lit[3]);
    g.translate(-1.8, 0);
    g.strokeStyle = `rgb(255 190 150 / ${0.25 * fade})`;
    g.stroke(p.lit[3]);
    g.restore();
    // the newest bit of each crack flashes as it runs
    g.strokeStyle = 'rgb(255 255 255)';
    g.lineWidth = 1.6;
    for (let i = pane.segs.length - 1; i >= 0; i--) {
      const s = pane.segs[i];
      const age = t - s.born;
      if (age > 220) break;
      g.globalAlpha = (1 - age / 220) * fade;
      g.beginPath();
      g.moveTo(s.ax, s.ay);
      g.lineTo(s.bx, s.by);
      g.stroke();
    }
    g.globalAlpha = 1;
    if (localStorage.getItem("themoon:boss-bend") === "on") refract(t);
  }
  // a white flash where the glass breaks
  if (t - breakFlash < 120) {
    g.fillStyle = `rgb(255 255 255 / ${0.12 * (1 - (t - breakFlash) / 120)})`;
    g.fillRect(0, 0, innerWidth, innerHeight);
  }
  shards = shards.filter((s) => {
    const age = t - s.born;
    s.vy += 1500 * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.rot += s.spin * dt;
    const a = Math.max(0, 1 - age / 800);
    g!.save();
    g!.translate(s.x, s.y);
    g!.rotate(s.rot);
    g!.beginPath();
    g!.moveTo(s.pts[0].x, s.pts[0].y);
    for (const q of s.pts.slice(1)) g!.lineTo(q.x, q.y);
    g!.closePath();
    const glint = Math.pow(Math.max(0, Math.cos(s.rot * 2 + s.spin)), 6);
    g!.fillStyle = `rgb(220 232 255 / ${(0.06 + 0.32 * glint) * a})`;
    g!.fill();
    g!.lineWidth = 1;
    g!.strokeStyle = `rgb(245 249 255 / ${(0.45 + 0.5 * glint) * a})`;
    g!.stroke();
    g!.restore();
    return age < 800 && s.y < innerHeight + 80;
  });
}

// ---- weather: black ice or a floor of snow ----
let weather: 'ice' | 'snow' | null = null;
let cover = 0; // 0..1, how far the ice has frozen in
let melt = 1; // 1 while it's there, down to 0 as it clears
let melting = false;
let lastInput = now();
let lastMouse: Pt | null = null;
let mouseRun = 0;
let movedFor = 0; // how much the mouse has moved while it's there; enough of it clears it too
const ice = new CrackNet(1800, 0.7);
let wmap: HTMLCanvasElement | null = null;
let wg: CanvasRenderingContext2D | null = null;
let wDirty = false;
let iceDrawn = -1;
let snowOwed = 0;
let snowFront = 0; // how far down the screen the snow has poured (px)
let flakes: Flake[] = [];
let frostGlass: HTMLDivElement | null = null;

function wake() {
  lastInput = now();
  if (weather && !melting) melting = true;
}
function newMap() {
  wmap = document.createElement('canvas');
  wmap.width = Math.round(innerWidth / 2);
  wmap.height = Math.round(innerHeight / 2);
  wg = wmap.getContext('2d');
  if (wg) {
    wg.fillStyle = '#000';
    wg.fillRect(0, 0, wmap.width, wmap.height);
  }
  wDirty = true;
  iceDrawn = -1;
}
function blurEdges(amount: number) {
  // the page under the thick edges of the ice goes a little soft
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
function endWeather() {
  weather = null;
  ice.clear();
  flakes = [];
  wmap = null;
  wg = null;
  blurEdges(0);
  winterFrame(null, 0, null, false, 0);
}
function drawIceMap() {
  if (!wg || !wmap || iceDrawn === ice.version) return;
  iceDrawn = ice.version;
  wg.fillStyle = '#000';
  wg.fillRect(0, 0, wmap.width, wmap.height);
  wg.save();
  wg.scale(0.5, 0.5);
  wg.lineCap = 'round';
  const p = build(ice);
  // a soft frosty halo, then the white core
  wg.filter = 'blur(3px)';
  wg.strokeStyle = 'rgb(255 255 255 / 0.45)';
  wg.lineWidth = 9;
  wg.stroke(p.dark);
  wg.filter = 'none';
  wg.strokeStyle = '#fff';
  wg.lineWidth = 2;
  wg.stroke(p.dark);
  wg.restore();
  wDirty = true;
}
function drawWeather(t: number, dt: number) {
  if (!g) return;
  if (!weather && t - lastInput > idleMs()) {
    const forced = localStorage.getItem('themoon:boss-weather');
    weather = forced === 'snow' || forced === 'ice' ? forced : Math.random() < 0.25 ? 'snow' : 'ice';
    cover = 0;
    snowFront = 0;
    flakes = [];
    melt = 1;
    melting = false;
    movedFor = 0;
    lastMouse = null;
    ice.clear();
    newMap();
  }
  if (!weather || !wg || !wmap) return;
  if (melting) melt = Math.max(0, melt - dt / 1.1);
  if (melt <= 0) return endWeather();
  if (weather === 'ice') {
    cover = Math.min(1, cover + dt / coverSecs());
    // cracks keep running on their own for a moment after the mouse
    if (ice.tips.length) ice.grow(90 * dt, t);
    drawIceMap();
    blurEdges(cover * melt);
    winterFrame('ice', cover * melt, wmap, wDirty, t);
    wDirty = false;
    // crisp hairlines over the ice, so the cracks read sharp
    if (ice.segs.length) {
      const p = build(ice);
      g.lineCap = 'round';
      g.strokeStyle = `rgb(0 0 0 / ${0.35 * melt})`;
      g.lineWidth = 2;
      g.stroke(p.dark);
      g.lineWidth = 0.9;
      for (let k = 0; k < 4; k++) {
        g.strokeStyle = `rgb(240 248 255 / ${melt * (0.35 + 0.18 * k)})`;
        g.stroke(p.lit[k]);
      }
    }
  } else {
    // snow pours in from the top edge like sifted flour: a soft edge that creeps down the screen,
    // fine grains dusting down just ahead of it, and everything above it filling in
    if (!melting) {
      snowFront += (dt / coverSecs()) * innerHeight * 1.25;
      const H = wmap.height;
      const f = snowFront / 2;
      // (once it has covered everything it stops, so trails stay)
      if (snowFront < innerHeight + 400) snowOwed += dt * 255 * 4;
      if (snowOwed >= 2) {
        const add = Math.floor(snowOwed);
        snowOwed -= add;
        const end = f + 8;
        const grad = wg.createLinearGradient(0, 0, 0, end);
        grad.addColorStop(0, `rgb(${add} 0 0)`);
        grad.addColorStop(Math.max(0, (f - 8) / end), `rgb(${add} 0 0)`);
        grad.addColorStop(1, 'rgb(0 0 0)');
        wg.globalCompositeOperation = 'lighter';
        wg.fillStyle = grad;
        wg.fillRect(0, 0, wmap.width, Math.min(H, end));
        wg.globalCompositeOperation = 'source-over';
        wDirty = true;
      }
      if (snowFront < innerHeight + 80) {
        for (let k = 0; k < 10 && flakes.length < 400; k++) {
          flakes.push({ x: rnd(0, innerWidth), y: snowFront + rnd(-40, 20), r: rnd(0.5, 1.1), vy: rnd(40, 110), sway: rnd(0, 6), land: snowFront + rnd(5, 110) });
        }
      }
    }
    winterFrame('snow', melt, wmap, wDirty, t, lastMouse ? { x: lastMouse.x / innerWidth, y: lastMouse.y / innerHeight } : undefined);
    wDirty = false;
    g.fillStyle = `rgb(250 252 255 / ${0.75 * melt})`;
    flakes = flakes.filter((f) => {
      f.y += f.vy * dt;
      f.x += Math.sin(t / 700 + f.sway) * 6 * dt;
      g!.fillRect(f.x, f.y, f.r * 2, f.r * 2);
      if (f.y >= f.land && wg) {
        // it settles into the snow
        wg.globalCompositeOperation = 'lighter';
        wg.fillStyle = 'rgb(60 0 0)';
        wg.fillRect(f.x / 2, f.y / 2, 1, 1);
        wg.globalCompositeOperation = 'source-over';
        wDirty = true;
        return false;
      }
      return true;
    });
  }
}
function plough(a: Pt, b: Pt) {
  if (!wg) return;
  // like a tyre rolling through: a flat, pressed track with a tread pattern and only a small lip of
  // snow along its edges
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  const nx = -uy;
  const ny = ux;
  wg.save();
  wg.scale(0.5, 0.5);
  wg.lineCap = 'round';
  // the small lip
  wg.filter = 'blur(1px)';
  wg.globalCompositeOperation = 'lighter';
  wg.strokeStyle = 'rgb(16 0 0)';
  wg.lineWidth = 4;
  for (const side of [1, -1]) {
    wg.beginPath();
    wg.moveTo(a.x + nx * side * 14, a.y + ny * side * 14);
    wg.lineTo(b.x + nx * side * 14, b.y + ny * side * 14);
    wg.stroke();
  }
  wg.filter = 'none';
  // the track: pressed down to an even depth (darken keeps the lowest, so overlaps don't stripe)
  wg.globalCompositeOperation = 'darken';
  wg.lineCap = 'butt';
  wg.strokeStyle = 'rgb(150 255 255)';
  wg.lineWidth = 24;
  wg.beginPath();
  wg.moveTo(a.x - ux, a.y - uy);
  wg.lineTo(b.x + ux, b.y + uy);
  wg.stroke();
  // the tread: short grooves across it every few pixels, carried on from the last stroke
  wg.strokeStyle = 'rgb(118 255 255)';
  wg.lineWidth = 2.5;
  let d = (7 - (treadAt % 7)) % 7;
  wg.beginPath();
  for (; d <= l; d += 7) {
    const cx = a.x + ux * d;
    const cy = a.y + uy * d;
    for (const side of [1, -1]) {
      // two rows of slanted blocks, like a car tyre
      const ox = cx + nx * side * 6;
      const oy = cy + ny * side * 6;
      wg.moveTo(ox - nx * side * 4.5 - ux * 1.5, oy - ny * side * 4.5 - uy * 1.5);
      wg.lineTo(ox + nx * side * 4.5 + ux * 1.5, oy + ny * side * 4.5 + uy * 1.5);
    }
  }
  wg.stroke();
  treadAt += l;
  // and mark it packed (green)
  wg.globalCompositeOperation = 'lighter';
  wg.lineCap = 'round';
  wg.strokeStyle = 'rgb(0 255 0)';
  wg.lineWidth = 22;
  wg.beginPath();
  wg.moveTo(a.x, a.y);
  wg.lineTo(b.x, b.y);
  wg.stroke();
  wg.restore();
  wDirty = true;
}
let treadAt = 0;
function onMove(e: PointerEvent) {
  const p = { x: e.clientX, y: e.clientY };
  const prev = lastMouse;
  // the browser sends a move without moving when the page changes under a still mouse: not you
  if (prev && prev.x === p.x && prev.y === p.y) return;
  lastMouse = p;
  if (!weather || melting) {
    lastInput = now();
    return;
  }
  if (!prev) return;
  const d = Math.hypot(p.x - prev.x, p.y - prev.y);
  movedFor += d;
  mouseRun += d;
  const t = now();
  if (weather === 'ice' && cover > 0.12) {
    if (!ice.hits.length) ice.hit(p, t, 6, 0.8);
    if (mouseRun > 14) {
      mouseRun = 0;
      ice.scratch(prev, p, t);
    }
  } else if (weather === 'snow') plough(prev, p);
  lastAct = t;
  ensure();
  // a long while of moving (about 15 screen widths) clears it too
  if (movedFor > innerWidth * 15) wake();
}

function loop() {
  raf = 0;
  if (!canvas || !g) return;
  const t = now();
  lastFrame = t;
  // about 30 frames a second is plenty for this (dt is the time since the last drawing, not the
  // last animation frame, so things move at the speed they're meant to)
  if (t - lastDraw >= 30) {
    const dt = Math.min(0.1, (t - lastDraw) / 1000);
    lastDraw = t;
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (on()) {
      drawWeather(t, dt);
      drawGlass(t, dt);
    } else {
      pane.clear();
      glassOff();
      unbend();
      shards = [];
      if (weather) endWeather();
    }
  }
  const busy = pane.segs.length || shards.length || weather || t - breakFlash < 200;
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
