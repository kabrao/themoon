import { getPrefs } from './prefs';

/**
 * The boss-fight world, only with Impact (not Simple, not reduced motion, not in a hidden window).
 * The screen reacts to what you do, on one canvas over the app that only draws while something is
 * showing:
 * - Glass: typing cracks the screen around the message box, more the longer you go; sending
 *   shatters it (the shards drop away). Stop typing and the cracks fade.
 * - Lava: everything you do (keys, sends, moving between places) heats things up. Hot, the edges
 *   glow; hotter, lava drips from the top and pools along the bottom. It cools when you calm down.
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
type Drip = { x: number; len: number; max: number; w: number; v: number };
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
let drips: Drip[] = [];
let pool = 0;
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
    if (typed % 9 === 0 && cracks.length < 14) crackFrom(box);
  }
  if (kind === 'send') shatter();
  ensure();
}

// ---- glass ----
function crackFrom(box: HTMLElement) {
  const r = box.getBoundingClientRect();
  // the first ones start on the box's edge, later ones also branch off older cracks
  const old = cracks.filter((c) => !c.fall);
  const from: Pt =
    old.length && Math.random() < 0.5
      ? old[Math.floor(Math.random() * old.length)].pts.at(-1)!
      : { x: rnd(r.left + 20, r.right - 20), y: r.top + rnd(-2, 4) };
  const level = Math.min(1, typed / 120);
  const n = 2 + Math.floor(Math.random() * 2) + Math.round(level * 2);
  for (let k = 0; k < n; k++) {
    let a = -Math.PI / 2 + rnd(-1.4, 1.4);
    const pts = [from];
    let p = from;
    const len = rnd(60, 160) * (1 + level * 1.5);
    for (let d = 0; d < len; ) {
      const step = rnd(8, 22);
      a += rnd(-0.5, 0.5);
      p = { x: p.x + Math.cos(a) * step, y: p.y + Math.sin(a) * step };
      pts.push(p);
      d += step;
    }
    cracks.push({ pts, born: now(), grow: rnd(90, 180), fall: 0, vy: 0 });
  }
}
function shatter() {
  const t = now();
  for (const c of cracks) if (!c.fall) (c.fall = t), (c.vy = rnd(-120, 40));
  typed = 0;
}
function drawCracks(t: number, dt: number) {
  if (!g) return;
  const calm = t - lastAct > 2500;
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
    if (calm && !c.fall) alpha *= Math.max(0, 1 - (t - lastAct - 2500) / 3500);
    // a dark line under a bright one: reads as a crack in glass, not a scribble
    g.lineJoin = 'round';
    g.strokeStyle = `rgb(0 0 0 / ${0.45 * alpha})`;
    g.lineWidth = 2.2;
    path(c.pts, m, 1);
    g.strokeStyle = `rgb(235 240 255 / ${0.75 * alpha})`;
    g.lineWidth = 1;
    path(c.pts, m, 0);
  }
}
function path(pts: Pt[], m: number, off: number) {
  if (!g) return;
  g.beginPath();
  g.moveTo(pts[0].x + off, pts[0].y + off);
  for (let i = 1; i < m; i++) g.lineTo(pts[i].x + off, pts[i].y + off);
  g.stroke();
}

// ---- lava ----
function drawLava(t: number, dt: number) {
  if (!g || !canvas) return;
  const W = canvas.width;
  const H = canvas.height;
  // cools quickly once you calm down: a few seconds from melting to nothing
  if (t - lastHot > 1200) heat = Math.max(0, heat - 14 * dt);
  const glow = Math.max(0, (heat - 30) / 70);
  if (glow > 0) {
    const grad = g.createLinearGradient(0, H, 0, H * 0.55);
    grad.addColorStop(0, `rgb(255 90 20 / ${0.42 * glow})`);
    grad.addColorStop(1, 'rgb(255 90 20 / 0)');
    g.fillStyle = grad;
    g.fillRect(0, H * 0.55, W, H * 0.45);
    for (const x0 of [0, W]) {
      const side = g.createLinearGradient(x0, 0, x0 === 0 ? W * 0.12 : W * 0.88, 0);
      side.addColorStop(0, `rgb(255 70 10 / ${0.28 * glow})`);
      side.addColorStop(1, 'rgb(255 70 10 / 0)');
      g.fillStyle = side;
      g.fillRect(x0 === 0 ? 0 : W * 0.88, 0, W * 0.12, H);
    }
  }
  // melting: a molten lip along the top with a few uneven drips, a pool along the bottom
  const melt = Math.max(0, (heat - 60) / 40);
  if (melt > 0 && drips.length < 2 + melt * 9 && Math.random() < dt * (1 + melt * 4)) {
    drips.push({ x: rnd(0, W), len: 0, max: rnd(18, 70) * (0.6 + melt * 0.8), w: rnd(2.5, 9), v: rnd(14, 40) });
  }
  drips = drips.filter((d) => {
    d.len = Math.min(d.max, d.len + d.v * dt * (melt > 0 ? 1 : -3));
    return d.len > 0;
  });
  const lip = melt * 7;
  if (lip > 0.5 || drips.length) {
    g.beginPath();
    g.moveTo(0, 0);
    for (let x = 0; x <= W; x += 18) g.lineTo(x, lip + Math.sin(x / 41 + t / 900) * lip * 0.4 + Math.sin(x / 13) * lip * 0.2);
    g.lineTo(W, 0);
    g.closePath();
    const tg = g.createLinearGradient(0, 0, 0, lip * 1.6 + 2);
    tg.addColorStop(0, '#a3200c');
    tg.addColorStop(0.6, '#ff7a1a');
    tg.addColorStop(1, '#ffc35a');
    g.fillStyle = tg;
    g.shadowColor = '#ff6a00';
    g.shadowBlur = 12;
    g.fill();
    g.shadowBlur = 0;
  }
  for (const d of drips) lavaDrop(d.x + Math.sin(t / 600 + d.x) * 1.5, lip * 0.6, d.w, d.len);
  pool += ((melt * 34) - pool) * Math.min(1, dt * (melt > 0 ? 0.8 : 1.5));
  if (pool > 1) {
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 24) g.lineTo(x, H - pool - Math.sin(x / 70 + t / 500) * 4 - Math.sin(x / 23 + t / 300) * 2);
    g.lineTo(W, H);
    g.closePath();
    const lg = g.createLinearGradient(0, H - pool - 8, 0, H);
    lg.addColorStop(0, '#ffd166');
    lg.addColorStop(0.25, '#ff7a1a');
    lg.addColorStop(1, '#a3200c');
    g.fillStyle = lg;
    g.shadowColor = '#ff6a00';
    g.shadowBlur = 18;
    g.fill();
    g.shadowBlur = 0;
  }
}
function lavaDrop(x: number, y: number, w: number, len: number) {
  if (!g) return;
  // a thin neck that swells into a round bead at the end, like something molten about to fall
  const bead = w * (0.7 + Math.min(1, len / 60) * 0.5);
  const lg = g.createLinearGradient(x - bead, 0, x + bead, 0);
  lg.addColorStop(0, '#8f1a0a');
  lg.addColorStop(0.45, '#ffb347');
  lg.addColorStop(0.6, '#ffe08a');
  lg.addColorStop(1, '#8f1a0a');
  g.fillStyle = lg;
  g.shadowColor = '#ff6a00';
  g.shadowBlur = 10;
  g.beginPath();
  g.moveTo(x - w, y);
  g.quadraticCurveTo(x - w * 0.25, y + len * 0.5, x - bead * 0.55, y + len - bead);
  g.arc(x, y + len - bead * 0.55, bead * 0.62, Math.PI * 0.85, Math.PI * 0.15, true);
  g.quadraticCurveTo(x + w * 0.25, y + len * 0.5, x + w, y);
  g.closePath();
  g.fill();
  g.shadowBlur = 0;
}

// ---- weather ----
function wake() {
  lastInput = now();
  if (weather && freeze > 0) melting = true;
}
function makeFrost(W: number, H: number) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  if (!x) return c;
  x.strokeStyle = 'rgb(232 242 255 / 0.9)';
  x.lineCap = 'round';
  for (let i = 0; i < 1400; i++) {
    // crystals crowd the edges
    const edge = Math.floor(Math.random() * 4);
    const d = Math.pow(Math.random(), 2.2) * Math.min(W, H) * 0.45;
    const px = edge === 0 ? d : edge === 1 ? W - d : Math.random() * W;
    const py = edge === 2 ? d : edge === 3 ? H - d : Math.random() * H;
    let a = Math.random() * Math.PI * 2;
    const len = rnd(10, 46);
    x.globalAlpha = rnd(0.25, 0.8);
    x.lineWidth = rnd(0.9, 2);
    x.beginPath();
    x.moveTo(px, py);
    let qx = px;
    let qy = py;
    for (let s = 0; s < 3; s++) {
      const nx = qx + Math.cos(a) * len / 3;
      const ny = qy + Math.sin(a) * len / 3;
      x.lineTo(nx, ny);
      // little fern twigs
      x.moveTo(nx, ny);
      x.lineTo(nx + Math.cos(a + 0.8) * len / 5, ny + Math.sin(a + 0.8) * len / 5);
      x.moveTo(nx, ny);
      x.lineTo(nx + Math.cos(a - 0.8) * len / 5, ny + Math.sin(a - 0.8) * len / 5);
      x.moveTo(nx, ny);
      qx = nx;
      qy = ny;
      a += rnd(-0.3, 0.3);
    }
    x.stroke();
  }
  return c;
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
    cracks = cracks.filter((c) => c.fall);
    prints = [];
    flakes = [];
    return;
  }
  if (weather === 'frost') {
    if (!frostTex) frostTex = makeFrost(W, H);
    // the frost texture, shown through a frame that grows with freeze
    g.save();
    g.globalAlpha = freeze;
    g.drawImage(frostTex, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    edgeMask(W, H, freeze, 'rgb(0 0 0 / 1)');
    g.restore();
    edgeMask(W, H, freeze, `rgb(215 232 255 / ${0.4 * freeze})`);
  } else {
    // snow: a soft white dusting at the edges, flakes falling, a drift along the bottom
    edgeMask(W, H, freeze * 0.9, `rgb(240 245 255 / ${0.42 * freeze})`);
    if (!melting && flakes.length < 160 * freeze && Math.random() < 0.9) flakes.push({ x: rnd(0, W), y: -6, r: rnd(1, 3.2), vy: rnd(30, 80), sway: rnd(0, 6) });
    g.fillStyle = 'rgb(255 255 255 / 0.85)';
    flakes = flakes.filter((f) => {
      f.y += f.vy * dt;
      f.x += Math.sin(t / 700 + f.sway) * 12 * dt;
      g!.beginPath();
      g!.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      g!.fill();
      return f.y < H - freeze * 20;
    });
    const drift = freeze * 38;
    g.fillStyle = `rgb(240 245 255 / ${0.9 * freeze})`;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 30) g.lineTo(x, H - drift - Math.sin(x / 90) * 5 - Math.sin(x / 31) * 2);
    g.lineTo(W, H);
    g.fill();
    // footprints, fading with time
    prints = prints.filter((p) => t - p.born < 8000);
    for (const p of prints) {
      const a = (1 - (t - p.born) / 8000) * Math.min(1, freeze * 1.5);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a + Math.PI / 2);
      g.translate(p.left ? -6 : 6, 0);
      g.fillStyle = `rgb(150 165 195 / ${0.8 * a})`;
      g.beginPath();
      g.ellipse(0, 0, 5.5, 9.5, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(0, 13.5, 4.4, 4.8, 0, 0, Math.PI * 2);
      g.fill();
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
      const pts = [prev, { x: (prev.x + p.x) / 2 + rnd(-6, 6), y: (prev.y + p.y) / 2 + rnd(-6, 6) }, p];
      cracks.push({ pts, born: now(), grow: 60, fall: 0, vy: 0 });
      if (Math.random() < 0.6) {
        const b = a + (Math.random() < 0.5 ? 1 : -1) * rnd(0.7, 1.3);
        const l = rnd(14, 46);
        cracks.push({ pts: [p, { x: p.x + Math.cos(b) * l * 0.5 + rnd(-4, 4), y: p.y + Math.sin(b) * l * 0.5 + rnd(-4, 4) }, { x: p.x + Math.cos(b) * l, y: p.y + Math.sin(b) * l }], born: now(), grow: 100, fall: 0, vy: 0 });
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
      drips = [];
      heat = 0;
      pool = 0;
      weather = null;
    }
  }
  const busy = cracks.length || drips.length || pool > 1 || heat > 30 || weather;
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
