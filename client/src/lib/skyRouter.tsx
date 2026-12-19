import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Router, UNSAFE_createBrowserHistory as createBrowserHistory, type Location } from 'react-router';
import { create } from 'zustand';
import { getPrefs } from './prefs';
import { HOME, useTabs } from './tabs';
import { feel } from './bossWorld';

/**
 * Moving between places (home, a chat, a topic, a room) plays a short "space" transition instead
 * of a hard cut, using the browser's View Transitions: the old screen is kept as a picture while
 * the new one comes in. The live sky behind everything has its own layer, so it keeps moving
 * through the transition (styles: `[data-vt]` in styles.css, the sky's part in sky/LiveSky.tsx).
 *
 * The look is Focus: the chat row, tab or space circle you tapped lifts off the page as its own
 * layer and moves while the page itself stays sharp, only fading from the old place to the new.
 * Three ways it moves (Settings → Look, sound and updates → Sky and motion):
 * - glide: it glides to the middle and grows, then melts away as the new place appears.
 * - depth: the page sinks back into the dark, it comes forward to the middle and holds a beat.
 * - lift: it lifts where it is and swells from there (the quickest).
 * - impact: a hit. What you tapped punches up and glows in its own colour, the page and sky flinch
 *   (a dip, then a flare in that colour), a shockwave ring runs out from it, and the new place
 *   lands with a rumble that settles. Typing rumbles too (lib/bossFx.ts).
 * - off: a quick fade, nothing else.
 * And a speed (relaxed, normal, quick) that scales every part of it the same way. Moves made from
 * the keyboard or from search are always quick and don't lift anything, so looking for something
 * never waits on an animation.
 */
export type TransitionStyle = 'glide' | 'depth' | 'lift' | 'impact' | 'off';
export const TRANSITIONS: { id: TransitionStyle; name: string; description: string }[] = [
  { id: 'glide', name: 'Glide', description: 'What you tap glides to the middle and grows as the new place appears.' },
  { id: 'depth', name: 'Depth', description: 'The page sinks back and what you tap comes forward, then the new place rises.' },
  { id: 'lift', name: 'Lift', description: 'What you tap lifts where it is and swells. The quickest.' },
  { id: 'impact', name: 'Impact', description: 'A hit in the colour of what you tap, a shockwave through the sky, a rumble. Typing rumbles too. Loud, for fun.' },
  { id: 'off', name: 'Off', description: 'A quick fade, nothing else.' },
];
export function normalizeTransition(v: unknown): TransitionStyle {
  return TRANSITIONS.some((t) => t.id === v) ? (v as TransitionStyle) : 'glide';
}
export type TransitionSpeed = 'relaxed' | 'normal' | 'quick';
export const SPEEDS: { id: TransitionSpeed; name: string; k: number }[] = [
  { id: 'relaxed', name: 'Relaxed', k: 1.3 },
  { id: 'normal', name: 'Normal', k: 1 },
  { id: 'quick', name: 'Quick', k: 0.6 },
];
const QUICK = 0.6;
export function speedOf(v: unknown): number {
  return SPEEDS.find((x) => x.id === v)?.k ?? 1;
}

/** What's playing right now, for the sky and the overlay (null when nothing is). */
export interface SkyMove {
  id: number;
  style: Exclude<TransitionStyle, 'off'>;
  /** where it starts, in px from the top left of the window */
  x: number;
  y: number;
  /** 1 forward / right, -1 back / left */
  dir: 1 | -1;
  /** 'in' going into a chat from home, 'out' back home, 'across' chat to chat */
  kind: 'in' | 'out' | 'across';
  /** the thing you clicked (a row, a tab, a space's circle), to lift */
  rect: { l: number; t: number; w: number; h: number } | null;
}
export const useSkyMove = create<{ move: SkyMove | null; place: 'home' | 'chat' }>(() => ({
  move: null,
  place: placeOf(location.pathname) === 'home' ? 'home' : 'chat',
}));

// where you last pressed and what, so a transition starts from there (keyboard moves start from the middle)
let lastPress: { x: number; y: number; t: number; el: HTMLElement | null; quick: boolean } = { x: 0, y: 0, t: 0, el: null, quick: false };
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target as Element | null;
      // a space is its circle; anything else is the row, tab or button you pressed
      const space = t?.closest?.('.space-item')?.querySelector<HTMLElement>('.space-icon');
      const el = space ?? t?.closest?.<HTMLElement>('a, button, [role="button"], [role="tab"], li') ?? null;
      // a pick in search, a menu or a popup is a jump, not a step: keep it quick and plain
      const quick = !!t?.closest?.('[role="dialog"], [role="menu"], [role="listbox"], .glass');
      lastPress = { x: e.clientX, y: e.clientY, t: performance.now(), el, quick };
    },
    { capture: true, passive: true },
  );
}

/** The thing to lift for Focus: what you pressed, if it's still on screen and not huge. */
function heroOf(el: HTMLElement | null) {
  if (!el?.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8 || r.width > innerWidth * 0.8 || r.height > innerHeight * 0.5) return null;
  if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return null;
  // only things with a picture (a chat row, a tab, a space's circle): a bare word floating to the
  // middle looks lost, so text-only buttons just get the blur
  if (!el.classList.contains('space-icon') && !el.querySelector('img, svg, .rounded-full')) return null;
  return { el, r };
}

/** The "place" a path is: home, or the chat / space it shows (so ?query changes don't count). */
function placeOf(pathname: string): string {
  const p = pathname.replace(/\/$/, '');
  if (p === HOME || p === '' || p === '/channels') return 'home';
  const m = /^\/channels\/([^/]+)(?:\/([^/?#]+))?/.exec(p);
  if (!m) return p;
  return m[2] ?? m[1];
}

function tabIndex(pathname: string): number {
  const p = pathname.replace(/\/$/, '');
  if (placeOf(p) === 'home') return -1;
  const tabs = useTabs.getState().tabs;
  const i = tabs.findIndex((t) => t.path === p || placeOf(t.path) === placeOf(p));
  return i < 0 ? tabs.length : i;
}

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
type VT = { finished: Promise<void>; skipTransition: () => void };
type DocVT = Document & { startViewTransition?: (cb: () => void) => VT };

let moveId = 0;
let heroEl: HTMLElement | null = null;
function dropHero() {
  if (!heroEl) return;
  heroEl.classList.remove('vt-hero');
  heroEl.style.removeProperty('view-transition-name');
  heroEl = null;
}
/** Impact's colour: the colour of what you tapped (a space's circle, a chat's picture), so the hit
 * belongs to it; the moon's colour when it has none. */
function colourOf(el: HTMLElement | null): string {
  const fallback = '#e4e7ee';
  if (!el) return fallback;
  const solid = (c: string) => {
    const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/.exec(c);
    if (!m || (m[4] !== undefined && +m[4] < 0.5)) return null;
    const [r, g, b] = [+m[1], +m[2], +m[3]];
    // greys (cards, the page) aren't a colour; skip them
    return Math.max(r, g, b) - Math.min(r, g, b) > 30 ? `rgb(${r} ${g} ${b})` : null;
  };
  const img = el.querySelector('img');
  if (img?.complete && img.naturalWidth) {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 8;
      const g = c.getContext('2d', { willReadFrequently: true });
      g?.drawImage(img, 0, 0, 8, 8);
      const d = g?.getImageData(0, 0, 8, 8).data;
      if (d) {
        let r = 0, gg = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) (r += d[i], gg += d[i + 1], b += d[i + 2], n++);
        if (n) {
          const hit = solid(`rgb(${r / n | 0}, ${gg / n | 0}, ${b / n | 0})`);
          if (hit) return hit;
        }
      }
    } catch {
      // a picture from another site can't be read; fall through
    }
  }
  for (const x of [el, ...el.querySelectorAll<HTMLElement>('.rounded-full, .space-icon *')]) {
    const cs = getComputedStyle(x);
    // a gradient's first colour counts too (generated pictures are gradients)
    const hit = solid(cs.backgroundColor) ?? solid(cs.backgroundImage);
    if (hit) return hit;
  }
  return fallback;
}

/** Impact's shockwave: two rings in that colour, as one layer (it only exists in the new picture). */
let ringEl: HTMLDivElement | null = null;
function showRing(fx: number, fy: number) {
  dropRing();
  const R = Math.hypot(Math.max(fx, innerWidth - fx), Math.max(fy, innerHeight - fy));
  const d = document.createElement('div');
  d.className = 'vt-ring';
  d.setAttribute('aria-hidden', 'true');
  d.style.cssText = `left:${fx - R}px;top:${fy - R}px;width:${R * 2}px;height:${R * 2}px`;
  document.body.appendChild(d);
  ringEl = d;
}
function dropRing() {
  ringEl?.remove();
  ringEl = null;
  burstEl?.remove();
  burstEl = null;
  waveEl?.remove();
  waveEl = null;
}

/**
 * The rare wave: about one move in 40 with Impact (never twice in 10 minutes), a big wave rolls
 * across the screen carrying a picture, and the new place is behind it. The picture is
 * /easter/wave-rider.png when that file exists (drop one in client/public/easter/), otherwise a
 * small boat of our own. For testing, localStorage themoon:easter = 'wave' plays it every time.
 */
const RIDER = '/easter/wave-rider.png';
let rider: HTMLImageElement | null = null;
if (typeof window !== 'undefined') {
  const img = new Image();
  img.onload = () => (rider = img);
  img.src = RIDER;
}
function rareWave() {
  if (localStorage.getItem('themoon:easter') === 'wave') return true;
  const last = +(localStorage.getItem('themoon:easter-last') ?? 0);
  if (Date.now() - last < 10 * 60_000 || Math.random() > 1 / 40) return false;
  localStorage.setItem('themoon:easter-last', String(Date.now()));
  return true;
}
const BOAT = `<svg viewBox="0 0 120 100" xmlns="http://www.w3.org/2000/svg"><path d="M58 8 L58 70" stroke="#3b2a1e" stroke-width="3"/><path d="M60 10 C84 22 92 46 88 66 L60 66 Z" fill="#f4efe4"/><path d="M56 16 C40 30 36 50 38 64 L56 64 Z" fill="#e6dfd0"/><path d="M58 8 L74 12 L58 16 Z" fill="#e4e7ee"/><path d="M14 68 L106 68 C100 84 88 92 60 92 C32 92 20 84 14 68 Z" fill="#6b3f22"/><path d="M14 68 L106 68 L103 74 L17 74 Z" fill="#8a5530"/></svg>`;
let waveEl: HTMLDivElement | null = null;

// The wave is painted once (the first time it's needed, or in a quiet moment after load) into a
// canvas, then just slides across: a deep body with streaks of moving water, a see-through lip lit
// from behind, lacy foam on the crest and a mist of spray. Shapes in a 700 x 900 box, stretched.
const SEA = {
  swell: 'M0 470 C160 450 330 400 470 330 C540 296 590 300 640 360 C670 400 690 600 700 900 L0 900 Z',
  body: 'M0 330 C180 300 360 230 470 150 C520 112 560 90 600 92 C650 95 690 120 698 160 C700 175 690 182 680 176 C668 168 650 160 632 172 C612 186 602 220 604 280 C606 420 630 620 660 900 L0 900 Z',
  face: 'M632 172 C612 186 602 220 604 280 C606 420 630 620 660 900 L606 900 C578 640 564 420 568 280 C572 214 596 178 632 172 Z',
  foam: 'M440 168 C500 120 560 84 604 86 C656 90 700 122 699 166 C699 182 686 186 678 178 C672 170 664 166 654 170 C660 150 640 130 610 128 C570 126 530 150 490 176 C470 186 450 184 440 168 Z',
  crest: 'M300 250 C380 200 440 160 500 120 C540 96 570 86 604 86 C656 90 700 122 699 166',
};
function noiseCanvas(w: number, h: number, cell: number, octaves: number) {
  // value noise, a few octaves: the raw stuff of water streaks and foam
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  const img = x.createImageData(w, h);
  const G = 64;
  const grid = new Float32Array(G * G).map(() => Math.random());
  const at = (i: number, j: number) => grid[((j % G) + G) % G * G + (((i % G) + G) % G)];
  const vn = (px: number, py: number) => {
    const i = Math.floor(px);
    const j = Math.floor(py);
    let fx = px - i;
    let fy = py - j;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
    return a + (b - a) * fy;
  };
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      let v = 0;
      let amp = 0.5;
      let f = 1 / cell;
      for (let o = 0; o < octaves; o++) {
        v += amp * vn(px * f + o * 17.3, py * f + o * 9.1);
        amp *= 0.5;
        f *= 2;
      }
      const k = (py * w + px) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.min(255, v * 255);
      img.data[k + 3] = 255;
    }
  x.putImageData(img, 0, 0);
  return c;
}
let seaPic: HTMLCanvasElement | null = null;
function paintSea() {
  const W = Math.round(innerWidth * 0.7);
  const H = innerHeight;
  if (seaPic && seaPic.width === Math.round(W * 1.15) && seaPic.height === H) return seaPic;
  // 15% wider than the wave's box, so the lip and its spray can reach past it
  const c = document.createElement('canvas');
  c.width = Math.round(W * 1.15);
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return c;
  const sx = W / 700;
  const sy = H / 900;
  const P = (d: string) => {
    const out = new Path2D();
    out.addPath(new Path2D(d), new DOMMatrix([sx, 0, 0, sy, 0, 0]));
    return out;
  };
  const swell = P(SEA.swell);
  const body = P(SEA.body);
  const face = P(SEA.face);
  const foam = P(SEA.foam);
  const lin = (x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) => {
    const gr = g.createLinearGradient(x0 * sx, y0 * sy, x1 * sx, y1 * sy);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    return gr;
  };
  const streaks = noiseCanvas(256, 128, 22, 4);
  const lace = noiseCanvas(256, 256, 6, 4);

  // the wave's shadow thrown ahead of it, then the swell behind, then the body
  g.save();
  g.filter = `blur(${Math.round(30 * sx)}px)`;
  g.translate(28 * sx, 10 * sy);
  g.fillStyle = 'rgb(0 0 0 / 0.5)';
  g.fill(body);
  g.restore();
  g.fillStyle = lin(0, 0, 700, 0, [[0, 'rgb(5 24 46 / 0.75)'], [1, 'rgb(10 46 80 / 0.9)']]);
  g.fill(swell);
  g.fillStyle = lin(0, 0, 700, 300, [[0, 'rgb(6 30 56 / 0)'], [0.25, '#07264a'], [0.7, '#0e4a78'], [1, '#1a75a6']]);
  g.fill(body);
  // moving water: noise stretched along the slope of the wave, laid over softly
  g.save();
  g.clip(body);
  g.globalCompositeOperation = 'soft-light';
  g.globalAlpha = 0.75;
  g.translate(W * 0.3, H * 0.5);
  g.rotate(-0.42);
  g.drawImage(streaks, -W, -H * 0.9, W * 2.4, H * 1.8);
  g.restore();
  // glints running along the slope
  g.save();
  g.clip(body);
  g.lineCap = 'round';
  for (let i = 0; i < 40; i++) {
    const y0 = 260 + Math.random() * 640;
    const x0 = Math.random() * 520;
    const len = 40 + Math.random() * 140;
    const dy = -len * (0.45 + Math.random() * 0.15);
    g.strokeStyle = `rgb(190 235 250 / ${(0.03 + Math.random() * 0.09).toFixed(3)})`;
    g.lineWidth = 0.6 + Math.random() * 1.6;
    g.beginPath();
    g.moveTo(x0 * sx, y0 * sy);
    g.quadraticCurveTo((x0 + len * 0.5) * sx, (y0 + dy * 0.4) * sy, (x0 + len) * sx, (y0 + dy) * sy);
    g.stroke();
  }
  g.restore();
  // the face: thin water lit from behind, green-blue, with water pouring down it
  g.fillStyle = lin(600, 900, 640, 170, [[0, '#0d466e'], [0.5, '#1d7aa3'], [0.82, '#45aecb'], [1, '#9fe4ec']]);
  g.fill(face);
  g.save();
  g.clip(face);
  // the face melts into the body on its left: no hard edge, it's all one sheet of water
  g.fillStyle = lin(566, 0, 640, 0, [[0, 'rgb(11 62 100 / 0.95)'], [0.45, 'rgb(11 62 100 / 0.35)'], [1, 'rgb(11 62 100 / 0)']]);
  g.fillRect(0, 0, c.width, H);
  g.globalCompositeOperation = 'soft-light';
  g.globalAlpha = 0.5;
  g.drawImage(streaks, 560 * sx, 160 * sy, 110 * sx, 760 * sy);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  for (let i = 0; i < 14; i++) {
    const k = Math.random();
    g.strokeStyle = `rgb(225 250 255 / ${(0.04 + Math.random() * 0.14).toFixed(3)})`;
    g.lineWidth = 0.5 + Math.random() * 1.8;
    g.beginPath();
    const x0 = 572 + k * 50;
    g.moveTo(x0 * sx, (190 + Math.random() * 40) * sy);
    g.bezierCurveTo((x0 - 6) * sx, 320 * sy, (x0 + 4) * sx, 520 * sy, (x0 + 30 + k * 20) * sx, (500 + Math.random() * 400) * sy);
    g.stroke();
  }
  g.restore();
  // shadow under the lip
  g.save();
  g.clip(body);
  const sh = g.createRadialGradient(640 * sx, 200 * sy, 0, 640 * sx, 200 * sy, 90 * sx);
  sh.addColorStop(0, 'rgb(2 12 26 / 0.55)');
  sh.addColorStop(1, 'rgb(2 12 26 / 0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, W, H);
  g.restore();

  // foam: a solid core on the crest, lace spilling down from it (noise, thresholded)
  const f = document.createElement('canvas');
  f.width = c.width;
  f.height = H;
  const fg = f.getContext('2d')!;
  fg.filter = `blur(${Math.max(4, 10 * sx)}px)`;
  fg.strokeStyle = '#fff';
  fg.lineWidth = 34 * sx;
  fg.lineCap = 'round';
  fg.stroke(P(SEA.crest));
  fg.lineWidth = 26 * sx;
  fg.stroke(P('M640 150 C620 190 610 240 612 300'));
  fg.filter = 'none';
  const lt = document.createElement('canvas');
  lt.width = lace.width;
  lt.height = lace.height;
  const lx = lt.getContext('2d')!;
  const li = lace.getContext('2d')!.getImageData(0, 0, lace.width, lace.height);
  for (let i = 0; i < li.data.length; i += 4) {
    const v = li.data[i] / 255;
    const a = Math.max(0, Math.min(1, (v - 0.5) / 0.2)) * 0.8;
    li.data[i] = li.data[i + 1] = li.data[i + 2] = 255;
    li.data[i + 3] = a * 255;
  }
  lx.putImageData(li, 0, 0);
  // tile the lace over the whole picture first, then keep the foam only where there's lace
  const tiles = document.createElement('canvas');
  tiles.width = c.width;
  tiles.height = H;
  const tg = tiles.getContext('2d')!;
  for (let ty = 0; ty < H; ty += 384) for (let tx = 0; tx < c.width; tx += 384) tg.drawImage(lt, tx, ty, 384, 384);
  fg.globalCompositeOperation = 'destination-in';
  fg.drawImage(tiles, 0, 0);
  // lace only lies on the water, never out in the air
  fg.fillStyle = '#000';
  const onWater = new Path2D();
  onWater.addPath(body);
  onWater.addPath(foam);
  fg.fill(onWater);
  g.save();
  g.filter = 'blur(0.7px)';
  g.drawImage(f, 0, 0);
  g.restore();
  g.save();
  g.shadowColor = 'rgb(255 255 255 / 0.6)';
  g.shadowBlur = 14;
  g.fillStyle = lin(440, 90, 700, 180, [[0, 'rgb(230 245 250 / 0.85)'], [0.6, '#f4fbff'], [1, '#ffffff']]);
  g.fill(foam);
  g.restore();
  // spray and mist off the lip
  g.save();
  g.filter = 'blur(0.6px)';
  for (let i = 0; i < 180; i++) {
    const a = Math.random() * Math.PI - Math.PI * 0.9;
    const d = Math.pow(Math.random(), 1.6) * 120;
    const px = 650 + Math.cos(a) * d + Math.random() * 40;
    const py = 120 + Math.sin(a) * d * 0.8;
    g.fillStyle = `rgb(245 252 255 / ${(0.2 + Math.random() * 0.7).toFixed(2)})`;
    g.beginPath();
    g.arc(px * sx, py * sy, (0.5 + Math.random() * 2.2) * Math.min(sx, 1.2), 0, Math.PI * 2);
    g.fill();
  }
  g.filter = 'none';
  for (let i = 0; i < 6; i++) {
    const mx = (600 + Math.random() * 100) * sx;
    const my = (60 + Math.random() * 100) * sy;
    const r = (30 + Math.random() * 50) * sx;
    const m = g.createRadialGradient(mx, my, 0, mx, my, r);
    m.addColorStop(0, 'rgb(240 250 255 / 0.18)');
    m.addColorStop(1, 'rgb(240 250 255 / 0)');
    g.fillStyle = m;
    g.fillRect(mx - r, my - r, r * 2, r * 2);
  }
  g.restore();
  seaPic = c;
  return c;
}
function showWave() {
  const d = document.createElement('div');
  d.className = 'vt-wave';
  d.setAttribute('aria-hidden', 'true');
  const sea = paintSea();
  const pic = document.createElement('canvas');
  pic.className = 'vt-wave-sea';
  pic.width = sea.width;
  pic.height = sea.height;
  pic.getContext('2d')?.drawImage(sea, 0, 0);
  d.appendChild(pic);
  const r = document.createElement('div');
  r.className = 'vt-wave-rider';
  if (rider) r.appendChild(rider.cloneNode());
  else r.innerHTML = BOAT;
  d.appendChild(r);
  document.body.appendChild(d);
  waveEl = d;
}
// paint the wave in a quiet moment after load, so the rare move that shows it doesn't wait
if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
  setTimeout(() => requestIdleCallback(() => getPrefs().transition === 'impact' && paintSea()), 4000);
}
/** Impact's spark spray: short streaks thrown out from the hit, in its colour, drawn once. */
let burstEl: HTMLCanvasElement | null = null;
function showBurst(fx: number, fy: number, colour: string) {
  const S = 520;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  c.className = 'vt-burst';
  c.setAttribute('aria-hidden', 'true');
  c.style.cssText = `left:${fx - S / 2}px;top:${fy - S / 2}px;width:${S}px;height:${S}px`;
  const g = c.getContext('2d');
  if (g) {
    g.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      const r0 = 30 + Math.random() * 90;
      const len = 14 + Math.random() * 60;
      g.strokeStyle = Math.random() < 0.35 ? '#fff' : colour;
      g.lineWidth = 1.2 + Math.random() * 2.6;
      g.globalAlpha = 0.6 + Math.random() * 0.4;
      g.beginPath();
      g.moveTo(S / 2 + Math.cos(a) * r0, S / 2 + Math.sin(a) * r0);
      g.lineTo(S / 2 + Math.cos(a) * (r0 + len), S / 2 + Math.sin(a) * (r0 + len));
      g.stroke();
    }
  }
  document.body.appendChild(c);
  burstEl = c;
}
let lastImpact = 0;
let impactColour = '#e4e7ee';
let lastStart = 0;
let running: VT | null = null;

/** Like BrowserRouter, but moving to another place plays the chosen transition. */
export function SkyRouter({ children }: { children: ReactNode }) {
  const historyRef = useRef<ReturnType<typeof createBrowserHistory>>(null);
  if (!historyRef.current) historyRef.current = createBrowserHistory({ window, v5Compat: true });
  const history = historyRef.current;
  const [state, setState] = useState<{ action: typeof history.action; location: Location }>({ action: history.action, location: history.location });

  useLayoutEffect(
    () =>
      history.listen((next) => {
        const doc = document as DocVT;
        const from = placeOf(window.__skyLast ?? state.location.pathname);
        const to = placeOf(next.location.pathname);
        window.__skyLast = next.location.pathname;
        const style = normalizeTransition(getPrefs().transition);
        const theme = getPrefs().theme;
        const now = performance.now();
        const plain = () => {
          useSkyMove.setState({ place: to === 'home' ? 'home' : 'chat' });
          setState(next);
        };
        // Redirects (a space opening its last topic), the same place, keys held down, reduced
        // motion, the Simple theme and old browsers just switch.
        if (
          from === to ||
          next.action === 'REPLACE' ||
          style === 'off' ||
          theme === 'simple' ||
          reduced() ||
          !doc.startViewTransition ||
          document.visibilityState !== 'visible' ||
          now - lastStart < 140
        ) {
          return plain();
        }
        lastStart = now;
        const kind: SkyMove['kind'] = to === 'home' ? 'out' : from === 'home' ? 'in' : 'across';
        const a = tabIndex(window.__skyPrev ?? '');
        const b = tabIndex(next.location.pathname);
        const dir: 1 | -1 = kind === 'out' ? -1 : kind === 'in' ? 1 : b < a ? -1 : 1;
        const pressed = now - lastPress.t < 1500 && !lastPress.quick;
        // the rare one: now and then, with Impact, a wave carries you across instead
        const wave = style === 'impact' && pressed && kind !== 'out' && rareWave();
        // going home isn't opening something, so nothing lifts
        const hero = pressed && kind !== 'out' && !wave ? heroOf(lastPress.el) : null;
        const move: SkyMove = {
          id: ++moveId,
          style,
          x: pressed ? lastPress.x : innerWidth / 2,
          y: pressed ? lastPress.y : innerHeight / 2,
          dir,
          kind,
          rect: hero ? { l: hero.r.left, t: hero.r.top, w: hero.r.width, h: hero.r.height } : null,
        };
        const root = document.documentElement;
        // Impact doesn't need a picture to lift: a tab or a word gets the hit too
        // big hits back to back would just be noise: one every 0.7 s, the rest glide quietly
        const impact = style === 'impact' && pressed && kind !== 'out' && now - lastImpact > 700;
        if (impact) {
          lastImpact = now;
          feel('move');
        }
        const lively = !!hero || impact;
        root.dataset.vt = wave ? 'wave' : impact ? 'impact' : hero ? (style === 'impact' ? 'glide' : style) : 'plain';
        // keyboard and search moves are always quick
        root.style.setProperty('--vt-k', String(lively ? speedOf(getPrefs().transitionSpeed) : Math.min(QUICK, speedOf(getPrefs().transitionSpeed))));
        root.dataset.vtKind = kind;
        root.dataset.vtDir = dir > 0 ? 'fwd' : 'back';
        // the thing you pressed becomes its own layer that glides to the middle and grows
        // (to about 60% of the window for a row, a third of the height for a circle), then blurs away
        if (hero) {
          const { el, r } = hero;
          const round = Math.abs(r.width - r.height) < 4;
          const goal = round ? Math.min(innerWidth, innerHeight) * 0.34 : Math.min(innerWidth * 0.62, r.width * 2.4, 760);
          root.style.setProperty('--hero-dx', `${innerWidth / 2 - (r.left + r.width / 2)}px`);
          root.style.setProperty('--hero-dy', `${innerHeight / 2 - (r.top + r.height / 2)}px`);
          root.style.setProperty('--hero-s', `${Math.max(1.15, goal / r.width).toFixed(3)}`);
          el.classList.add('vt-hero');
          el.style.setProperty('view-transition-name', 'vt-hero');
          heroEl = el;
        }
        const focus = hero ? { x: hero.r.left + hero.r.width / 2, y: hero.r.top + hero.r.height / 2 } : { x: move.x, y: move.y };
        if (impact) {
          root.style.setProperty('--vt-ox', `${focus.x}px`);
          root.style.setProperty('--vt-oy', `${focus.y}px`);
          impactColour = colourOf(hero?.el ?? lastPress.el);
          root.style.setProperty('--vt-c', impactColour);
        }
        running?.skipTransition();
        const vt = doc.startViewTransition(() => {
          // the old picture of it is taken by now: let the page forget it before the new screen is captured
          dropHero();
          // the shockwave exists only in the new picture, so they get their own layer on top of the old page
          if (wave) showWave();
          else if (impact) {
            showRing(focus.x, focus.y);
            showBurst(focus.x, focus.y, impactColour);
          }
          flushSync(() => {
            useSkyMove.setState({ move, place: to === 'home' ? 'home' : 'chat' });
            setState(next);
          });
        });
        running = vt;
        vt.finished.finally(() => {
          if (running !== vt) return;
          running = null;
          dropHero();
          dropRing();
          delete root.dataset.vt;
          delete root.dataset.vtKind;
          delete root.dataset.vtDir;
          if (useSkyMove.getState().move?.id === move.id) useSkyMove.setState({ move: null });
        });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history],
  );
  // remember where we were for the next move's direction
  useLayoutEffect(() => {
    window.__skyPrev = state.location.pathname;
    window.__skyLast = state.location.pathname;
  }, [state.location.pathname]);

  return (
    <Router location={state.location} navigationType={state.action} navigator={history}>
      {children}
    </Router>
  );
}

declare global {
  interface Window {
    __skyLast?: string;
    __skyPrev?: string;
  }
}
