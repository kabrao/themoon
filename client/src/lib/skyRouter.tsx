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
 * - warp: the stars stretch past you, the old screen falls away and the new one arrives from far.
 * - moonlight: the new screen opens as a circle of light from where you clicked.
 * - drift: the sky turns sideways like a camera, the screens slide with depth.
 * - off: the old quick fade.
 */
export type TransitionStyle = 'warp' | 'moonlight' | 'drift' | 'off';
export const TRANSITIONS: { id: TransitionStyle; name: string; description: string }[] = [
  { id: 'warp', name: 'Warp', description: 'The stars stretch past you and the new place arrives from far away.' },
  { id: 'moonlight', name: 'Moonlight', description: 'The new place opens as a circle of light from where you clicked.' },
  { id: 'drift', name: 'Drift', description: 'The sky turns like a camera and places slide in with depth.' },
  { id: 'off', name: 'Off', description: 'A quick fade, nothing else.' },
];
export function normalizeTransition(v: unknown): TransitionStyle {
  return v === 'warp' || v === 'drift' || v === 'off' || v === 'moonlight' ? v : 'moonlight';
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
}
export const useSkyMove = create<{ move: SkyMove | null; place: 'home' | 'chat'; /** the move whose screens have started to swap */ go: number }>(() => ({
  move: null,
  go: 0,
  place: placeOf(location.pathname) === 'home' ? 'home' : 'chat',
}));

// where you last pressed, so Moonlight opens from there (keyboard moves open from the middle)
let lastPress = { x: 0, y: 0, t: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => (lastPress = { x: e.clientX, y: e.clientY, t: performance.now() }), { capture: true, passive: true });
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
        const move: SkyMove = {
          id: ++moveId,
          style,
          x: pressed ? lastPress.x : innerWidth / 2,
          y: pressed ? lastPress.y : innerHeight / 2,
          dir,
          kind,
        };
        const root = document.documentElement;
        root.dataset.vt = style;
        root.dataset.vtKind = kind;
        root.dataset.vtDir = dir > 0 ? 'fwd' : 'back';
        root.style.setProperty('--vt-x', `${move.x}px`);
        root.style.setProperty('--vt-y', `${move.y}px`);
        // the farthest corner from where it starts, so Moonlight's circle covers the screen
        const far = Math.hypot(Math.max(move.x, innerWidth - move.x), Math.max(move.y, innerHeight - move.y));
        root.style.setProperty('--vt-r', `${Math.ceil(far)}px`);
        running?.skipTransition();
        const vt = doc.startViewTransition(() => {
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
