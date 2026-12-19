import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Router, UNSAFE_createBrowserHistory as createBrowserHistory, type Location } from 'react-router';
import { create } from 'zustand';
import { getPrefs } from './prefs';
import { HOME, useTabs } from './tabs';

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
 * - impact: an anime impact frame, built the way animators do it: on contact, three held drawings
 *   (black ink, flipped to paper for one drawing, black again) in stark two-tone, with focus lines
 *   redrawn for each drawing; then a hard cut to the new place with a stepped shake.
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
  { id: 'impact', name: 'Impact', description: 'An ink-dark beat with speed lines, then a hard cut. Loud, for fun.' },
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
/** Impact's focus lines: three different hand-drawn-looking sets, one for each held drawing of the
 * impact (animators redraw them every drawing, which is what makes them crackle instead of slide). */
let linesEls: HTMLCanvasElement[] = [];
function drawLines(g: CanvasRenderingContext2D, W: number, H: number, fx: number, fy: number) {
  const far = Math.hypot(Math.max(fx, W - fx), Math.max(fy, H - fy)) + 40;
  const near = Math.min(W, H);
  g.fillStyle = '#fff';
  let a = Math.random() * 0.05;
  while (a < Math.PI * 2) {
    // each spike starts off screen and tapers to a point; the clear middle around the hit is ragged
    const r0 = near * (0.27 + Math.random() * 0.17) * (Math.random() < 0.2 ? 1.35 : 1);
    const w = (Math.random() < 0.1 ? 7 : 1.2 + Math.random() * 3.2) / far;
    g.beginPath();
    g.moveTo(fx + Math.cos(a) * r0, fy + Math.sin(a) * r0);
    g.lineTo(fx + Math.cos(a - w) * far, fy + Math.sin(a - w) * far);
    g.lineTo(fx + Math.cos(a + w) * far, fy + Math.sin(a + w) * far);
    g.closePath();
    g.fill();
    a += 0.016 + Math.random() * 0.06;
  }
}
function showLines(fx: number, fy: number) {
  dropLines();
  for (const id of ['a', 'b', 'c']) {
    const c = document.createElement('canvas');
    c.width = innerWidth;
    c.height = innerHeight;
    c.className = 'vt-lines';
    c.style.setProperty('view-transition-name', `vt-lines-${id}`);
    c.setAttribute('aria-hidden', 'true');
    const g = c.getContext('2d');
    if (g) drawLines(g, c.width, c.height, fx, fy);
    document.body.appendChild(c);
    linesEls.push(c);
  }
}
function dropLines() {
  for (const c of linesEls) c.remove();
  linesEls = [];
}
let lastImpact = 0;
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
        // going home isn't opening something, so nothing lifts
        const hero = pressed && kind !== 'out' ? heroOf(lastPress.el) : null;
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
        // Impact doesn't need a picture to lift: a tab or a word gets the speed lines too
        // at most one every 1.5 s: it has a bright drawing in it, and it must never strobe
        const impact = style === 'impact' && pressed && kind !== 'out' && now - lastImpact > 1500;
        if (impact) lastImpact = now;
        const lively = !!hero || impact;
        root.dataset.vt = impact ? 'impact' : hero ? style : 'plain';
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
        }
        running?.skipTransition();
        const vt = doc.startViewTransition(() => {
          // the old picture of it is taken by now: let the page forget it before the new screen is captured
          dropHero();
          // the speed lines exist only in the new picture, so they get their own layer on top of the old page
          if (impact) showLines(focus.x, focus.y);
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
          dropLines();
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
