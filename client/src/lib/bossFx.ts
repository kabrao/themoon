import { getPrefs } from './prefs';
import { feel } from './bossWorld';
import { frameLook, frames, FRAME_TIMING } from './impactFrames';
import { themeOf } from './theme';

/**
 * Boss-fight effects, only when Moving between places is set to Impact (not Simple, not reduced
 * motion). Typing: every key rumbles the message box, throws sparks from where you're typing and
 * adds to a combo; the faster you go the hotter it gets (white, moon, amber, red), the harder it
 * shakes and the bigger the counter. Sending: the box punches, two shockwaves and a burst of sparks
 * go off, the chat shakes, and your message slams in.
 *
 * Sparks are drawn on one canvas over the app that only runs while sparks are alive, so it costs
 * nothing when you're not typing. Styles: .boss-* in styles.css.
 */
export function bossOn() {
  const p = getPrefs();
  return p.transition === 'impact' && !themeOf(p.theme).still && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---- sparks ----
type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; w: number; g: number };
let sparks: Spark[] = [];
let canvas: HTMLCanvasElement | null = null;
let raf = 0;
let lastT = 0;

function ensureCanvas() {
  if (canvas?.isConnected) return canvas;
  canvas = document.createElement('canvas');
  canvas.className = 'boss-sparks';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  return canvas;
}

function frame() {
  const c = canvas;
  if (!c) return;
  const t = performance.now();
  const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
  lastT = t;
  const g = c.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  sparks = sparks.filter((s) => (s.life -= dt) > 0);
  for (const s of sparks) {
    s.vy += s.g * dt;
    s.vx *= 1 - 1.8 * dt;
    s.vy *= 1 - 1.2 * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    const k = s.life / s.max;
    g.strokeStyle = s.c;
    g.globalAlpha = Math.min(1, k * 1.6);
    g.lineWidth = s.w * (0.4 + k * 0.6);
    g.beginPath();
    g.moveTo(s.x, s.y);
    g.lineTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
    g.stroke();
  }
  g.globalAlpha = 1;
  if (sparks.length) raf = requestAnimationFrame(frame);
  else {
    raf = 0;
    c.remove();
    canvas = null;
  }
}

/** Throw n sparks from (x, y). spread is the cone in radians around angle (full circle by default). */
export function burst(x: number, y: number, colour: string, n: number, speed = 420, angle = -Math.PI / 2, spread = Math.PI * 2, gravity = 900) {
  const c = ensureCanvas();
  if (c.width !== innerWidth || c.height !== innerHeight) {
    c.width = innerWidth;
    c.height = innerHeight;
  }
  for (let i = 0; i < n; i++) {
    const a = angle + (Math.random() - 0.5) * spread;
    const v = speed * (0.35 + Math.random() * 0.9);
    const max = 0.35 + Math.random() * 0.45;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, c: colour, w: 1.2 + Math.random() * 2.2, g: gravity });
  }
  if (sparks.length > 600) sparks.splice(0, sparks.length - 600);
  if (!raf) {
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

// ---- typing ----
let heat = 0;
let combo = 0;
let lastKey = 0;
let cool: ReturnType<typeof setTimeout> | undefined;
let counter: HTMLDivElement | null = null;

const HEAT = ['#e4e7ee', '#f5e6b8', '#ffc65c', '#ff8a3d', '#ff4d4d'];
const heatColour = () => HEAT[Math.min(HEAT.length - 1, Math.floor(heat / 5))];

/** Where the caret is on screen, near enough: the end of the current line of text. */
function caretPoint(ta: HTMLTextAreaElement) {
  const r = ta.getBoundingClientRect();
  const cs = getComputedStyle(ta);
  const pl = parseFloat(cs.paddingLeft) || 0;
  const pt = parseFloat(cs.paddingTop) || 0;
  const lh = parseFloat(cs.lineHeight) || 22;
  const before = ta.value.slice(0, ta.selectionStart ?? ta.value.length);
  const lines = before.split('\n');
  const m = document.createElement('canvas').getContext('2d');
  let w = 0;
  if (m) {
    m.font = cs.font;
    w = m.measureText(lines[lines.length - 1]).width;
  }
  const inner = ta.clientWidth - pl * 2;
  const wraps = inner > 0 ? Math.floor(w / inner) : 0;
  const row = lines.length - 1 + wraps;
  const x = r.left + pl + (inner > 0 ? w % inner : w);
  const y = r.top + pt + row * lh + lh / 2 - ta.scrollTop;
  return { x: Math.min(r.right - 6, x), y: Math.max(r.top + 6, Math.min(r.bottom - 6, y)) };
}

// The combo counter: big, up in the empty corner under your picture, like a fighting game's hit
// counter. A metal number that heats with your speed, HITS under it, a shine that sweeps across on
// every hit, and a word that slams in at milestones.
const WORDS: [number, string][] = [
  [15, 'Nice'],
  [30, 'Fierce'],
  [50, 'Brutal'],
  [80, 'Savage'],
  [120, 'Unstoppable'],
  [180, 'Legendary'],
];
let lastWord = 0;
function showCombo(_box: HTMLElement) {
  if (combo < 4) return;
  if (!counter?.isConnected) {
    counter = document.createElement('div');
    counter.className = 'boss-combo';
    counter.setAttribute('aria-hidden', 'true');
    counter.innerHTML = '<div class="boss-combo-n"></div><div class="boss-combo-hits">hits</div><div class="boss-combo-word"></div>';
    document.body.appendChild(counter);
    counter.animate([{ transform: 'translateX(60px) skewX(-12deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)' });
    lastWord = 0;
  }
  const c = heatColour();
  const size = Math.min(96, 54 + combo * 0.35);
  counter.style.setProperty('--heat-c', c);
  counter.style.setProperty('--size', `${size}px`);
  counter.dataset.hot = heat > 15 ? 'max' : heat > 8 ? 'hot' : '';
  const n = counter.querySelector<HTMLElement>('.boss-combo-n')!;
  n.textContent = String(combo);
  const j = 1 + heat * 0.12;
  n.animate(
    [
      { transform: `scale(1.45) translate(${(Math.random() - 0.5) * 6 * j}px, ${(Math.random() - 0.5) * 6 * j}px) rotate(${(Math.random() - 0.5) * 8}deg)`, filter: 'brightness(2.2)' },
      { transform: 'scale(0.94)', filter: 'brightness(1.2)', offset: 0.4 },
      { transform: 'none', filter: 'none' },
    ],
    { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
  );
  const w = WORDS.filter(([k]) => combo >= k).pop();
  if (w && w[0] !== lastWord) {
    lastWord = w[0];
    const el = counter.querySelector<HTMLElement>('.boss-combo-word')!;
    el.textContent = w[1];
    el.animate(
      [
        { transform: 'translateX(-80px) skewX(-20deg) scale(1.6)', opacity: 0, filter: 'brightness(3)' },
        { transform: 'translateX(4px) skewX(-8deg) scale(0.96)', opacity: 1, filter: 'brightness(1.6)', offset: 0.35 },
        { transform: 'none', opacity: 1, filter: 'none' },
      ],
      { duration: 380, easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)', fill: 'both' },
    );
    counter.animate([{ filter: `drop-shadow(0 0 30px ${c})` }, { filter: 'none' }], { duration: 500 });
    const r = n.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, c, 24, 420, Math.PI, Math.PI * 2, 500);
  }
}

function dropCombo(fly = false) {
  const c = counter;
  counter = null;
  if (!c) return;
  c.animate(fly ? [{ transform: 'none', opacity: 1, filter: 'brightness(1)' }, { transform: 'scale(1.25) skewX(-10deg)', opacity: 1, filter: 'brightness(2.5)', offset: 0.2 }, { transform: 'translateX(80px) skewX(-18deg)', opacity: 0 }] : [{ opacity: 1 }, { transform: 'translateY(-10px)', opacity: 0 }], {
    duration: fly ? 460 : 400,
    easing: 'ease-out',
  }).finished.finally(() => c.remove());
}

function rumble(box: HTMLElement, ta: HTMLTextAreaElement, back: boolean) {
  const now = performance.now();
  // heat cools by half every 0.6 s without a key
  heat = Math.min(25, heat * Math.pow(0.5, (now - lastKey) / 600) + 1);
  combo = back ? combo : combo + 1;
  lastKey = now;
  const a = 1 + heat * 0.16;
  const x = (Math.random() * 2 - 1) * a;
  const y = (Math.random() * 2 - 1) * a * 0.7;
  const rot = (Math.random() * 2 - 1) * heat * 0.03;
  box.animate([{ transform: `translate(${x}px, ${y}px) rotate(${rot}deg)` }, { transform: 'none' }], { duration: 110, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  if (heat > 12) {
    const main = box.closest('main');
    const s = (heat - 12) * 0.15;
    main?.animate([{ transform: `translate(${(Math.random() * 2 - 1) * s}px, ${(Math.random() * 2 - 1) * s}px)` }, { transform: 'none' }], { duration: 100 });
  }
  const p = caretPoint(ta);
  if (back) burst(p.x, p.y, '#8a93a8', 3, 160, Math.PI / 2, 1.6, 600);
  else {
    burst(p.x, p.y, heatColour(), 3 + Math.floor(heat / 3), 220 + heat * 14, -Math.PI / 2, 1.9, 700);
    feel('key', box, p);
  }
  box.classList.add('boss-hot');
  box.style.setProperty('--heat', heat.toFixed(1));
  box.style.setProperty('--heat-c', heatColour());
  showCombo(box);
  clearTimeout(cool);
  cool = setTimeout(() => {
    box.style.setProperty('--heat', '0');
    heat = 0;
    combo = 0;
    dropCombo();
  }, 900);
}

function hit(box: HTMLElement, ta: HTMLTextAreaElement) {
  const r = box.getBoundingClientRect();
  const power = 1 + Math.min(combo, 60) / 30; // 1 to 3
  const c = heatColour();
  box.animate(
    [
      { transform: 'scale(1)' },
      { transform: `scale(${1 + 0.05 * power}) translateY(-3px)`, offset: 0.15 },
      { transform: 'scale(0.975)', offset: 0.42 },
      { transform: 'scale(1.01)', offset: 0.7 },
      { transform: 'scale(1)' },
    ],
    { duration: 460, easing: 'ease-out' },
  );
  const p = caretPoint(ta);
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  for (const [i, col] of [
    [0, '#e4e7ee'],
    [1, c],
  ] as const) {
    const R = Math.max(r.width * 0.7, 280) * power * (1 - i * 0.25);
    const ring = document.createElement('div');
    ring.className = 'boss-ring';
    ring.setAttribute('aria-hidden', 'true');
    ring.style.cssText = `left:${cx - R}px;top:${cy - R}px;width:${R * 2}px;height:${R * 2}px;--ring:${col}`;
    document.body.appendChild(ring);
    ring
      .animate([{ transform: 'scale(0.08)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 560, delay: i * 70, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)', fill: 'backwards' })
      .finished.finally(() => ring.remove());
  }
  burst(p.x, p.y, c, Math.round(26 * power), 520 * Math.sqrt(power), -Math.PI / 2, Math.PI * 1.3, 1100);
  burst(cx, r.top, '#e4e7ee', Math.round(14 * power), 380, -Math.PI / 2, Math.PI, 900);
  const main = box.closest('main') ?? document.querySelector('main');
  const s = 6 * power;
  main?.animate(
    [
      { transform: 'none', filter: 'brightness(1.25)' },
      { transform: `translate(${-s}px, ${s * 0.6}px)`, offset: 0.1 },
      { transform: `translate(${s * 0.8}px, ${-s * 0.5}px)`, offset: 0.24, filter: 'brightness(1)' },
      { transform: `translate(${-s * 0.5}px, ${s * 0.3}px)`, offset: 0.42 },
      { transform: `translate(${s * 0.3}px, ${-s * 0.1}px)`, offset: 0.62 },
      { transform: `translate(${-s * 0.1}px, 0)`, offset: 0.8 },
      { transform: 'none' },
    ],
    { duration: 520, easing: 'linear' },
  );
  // impact frames on the chat at the moment of the hit
  const look = frameLook();
  if (look !== 'none') main?.animate(frames(look, c), FRAME_TIMING);
  slamNext(c, power);
  feel('send', box);
  heat = 0;
  combo = 0;
  dropCombo(true);
  box.style.setProperty('--heat', '0');
}

/** Your message, when it shows up in the chat, slams in with sparks off its picture. */
function slamNext(colour: string, power: number) {
  const list = document.querySelector('main') ?? document.body;
  const seen = new Set([...list.querySelectorAll('[id^="msg-"]')].map((e) => e.id));
  const obs = new MutationObserver(() => {
    const fresh = [...list.querySelectorAll<HTMLElement>('[id^="msg-"]')].filter((e) => !seen.has(e.id)).pop();
    if (!fresh) return;
    obs.disconnect();
    fresh.animate(
      [
        { transform: `scale(${1 + 0.06 * power}) translateY(-14px)`, filter: `brightness(1.8) drop-shadow(0 0 12px ${colour})`, opacity: 0.4 },
        { transform: 'scale(0.99) translateY(1px)', filter: `brightness(1.2) drop-shadow(0 0 6px ${colour})`, opacity: 1, offset: 0.35 },
        { transform: 'none', filter: 'none', opacity: 1 },
      ],
      { duration: 520, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
    const r = fresh.getBoundingClientRect();
    burst(r.left + 40, r.top + r.height / 2, colour, Math.round(12 * power), 300, 0, Math.PI * 0.9, 500);
  });
  obs.observe(list, { childList: true, subtree: true });
  setTimeout(() => obs.disconnect(), 2500);
}

if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || !bossOn()) return;
      const t = e.target as HTMLElement | null;
      if (t?.tagName !== 'TEXTAREA') return;
      const box = t.closest<HTMLElement>('.composer-box');
      if (!box) return;
      const ta = t as HTMLTextAreaElement;
      if (e.key === 'Enter' && !e.shiftKey) {
        // not when picking from the @ list, and not on an empty box
        if (document.querySelector('[role="listbox"]') || !ta.value.trim()) return;
        hit(box, ta);
      } else if (e.key.length === 1 || e.key === 'Backspace') {
        // after the key lands, so the caret is where the new letter is
        requestAnimationFrame(() => rumble(box, ta, e.key === 'Backspace'));
      }
    },
    { capture: true, passive: true },
  );
}
