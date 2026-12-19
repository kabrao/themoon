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
 * Styles (Settings → Look, sound and updates):
 * - focus: the chat row or space circle you tapped lifts off the page, glides to the middle and
 *   grows, then melts into a blur while the place it opens comes into focus behind it.
 * - moonlight: the new screen opens as a circle of light from where you clicked.
 * - drift: the sky turns sideways like a camera, the screens slide with depth.
 * - off: the old quick fade.
 */
export type TransitionStyle = 'focus' | 'moonlight' | 'drift' | 'off';
export const TRANSITIONS: { id: TransitionStyle; name: string; description: string }[] = [
  { id: 'focus', name: 'Focus', description: 'What you tap glides to the middle and grows, then the new place comes into focus behind it.' },
  { id: 'moonlight', name: 'Moonlight', description: 'The new place opens as a circle of light from where you clicked.' },
  { id: 'drift', name: 'Drift', description: 'The sky turns like a camera and places slide in with depth.' },
  { id: 'off', name: 'Off', description: 'A quick fade, nothing else.' },
];
export function normalizeTransition(v: unknown): TransitionStyle {
  return TRANSITIONS.some((t) => t.id === v) ? (v as TransitionStyle) : 'focus';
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
  /** the thing you clicked (a row, a tab, a space's circle), for Focus to lift */
  rect: { l: number; t: number; w: number; h: number } | null;
}
export const useSkyMove = create<{ move: SkyMove | null; place: 'home' | 'chat'; /** the move whose screens have started to swap */ go: number }>(() => ({
  move: null,
  go: 0,
  place: placeOf(location.pathname) === 'home' ? 'home' : 'chat',
}));

// where you last pressed and what, so a transition starts from there (keyboard moves start from the middle)
let lastPress: { x: number; y: number; t: number; el: HTMLElement | null } = { x: 0, y: 0, t: 0, el: null };
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target as Element | null;
      // a space is its circle; anything else is the row, tab or button you pressed
      const space = t?.closest?.('.space-item')?.querySelector<HTMLElement>('.space-icon');
      const el = space ?? t?.closest?.<HTMLElement>('a, button, [role="button"], [role="tab"], li') ?? null;
      lastPress = { x: e.clientX, y: e.clientY, t: performance.now(), el };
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
        const pressed = now - lastPress.t < 1500;
        // going home isn't opening something, so it's just the blur
        const hero = pressed && style === 'focus' && kind !== 'out' ? heroOf(lastPress.el) : null;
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
        root.dataset.vt = style;
        // while we compare versions of Focus (a, b or c); not a setting
        root.dataset.vtVariant = localStorage.getItem('themoon:vt-variant') || 'a';
        root.dataset.vtKind = kind;
        root.dataset.vtDir = dir > 0 ? 'fwd' : 'back';
        root.style.setProperty('--vt-x', `${move.x}px`);
        root.style.setProperty('--vt-y', `${move.y}px`);
        // the farthest corner from where it starts, so Moonlight's circle covers the screen
        const far = Math.hypot(Math.max(move.x, innerWidth - move.x), Math.max(move.y, innerHeight - move.y));
        root.style.setProperty('--vt-r', `${Math.ceil(far)}px`);
        // Focus: the thing you pressed becomes its own layer that glides to the middle and grows
        // (to about 60% of the window for a row, a third of the height for a circle), then blurs away
        if (hero) {
          const { el, r } = hero;
          const round = Math.abs(r.width - r.height) < 4;
          const goal = round ? Math.min(innerWidth, innerHeight) * 0.34 : Math.min(innerWidth * 0.62, r.width * 2.4, 760);
          root.style.setProperty('--hero-dx', `${innerWidth / 2 - (r.left + r.width / 2)}px`);
          root.style.setProperty('--hero-dy', `${innerHeight / 2 - (r.top + r.height / 2)}px`);
          root.style.setProperty('--hero-s', `${Math.max(1.15, goal / r.width).toFixed(3)}`);
          root.dataset.vtHero = round ? 'round' : 'card';
          el.classList.add('vt-hero');
          el.style.setProperty('view-transition-name', 'vt-hero');
          heroEl = el;
        }
        running?.skipTransition();
        const vt = doc.startViewTransition(() => {
          // the old picture of it is taken by now: let the page forget it before the new screen is captured
          dropHero();
          flushSync(() => {
            useSkyMove.setState({ move, place: to === 'home' ? 'home' : 'chat' });
            setState(next);
          });
        });
        running = vt;
        // the light starts with the screens, not while the old one is still being captured
        (vt as VT & { ready?: Promise<void> }).ready?.then(
          () => useSkyMove.setState({ go: move.id }),
          () => undefined,
        );
        vt.finished.finally(() => {
          if (running !== vt) return;
          running = null;
          dropHero();
          delete root.dataset.vt;
          delete root.dataset.vtHero;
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
