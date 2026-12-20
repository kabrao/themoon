import { create } from 'zustand';
import { getPrefs, setPrefs, usePrefs, type Prefs } from './prefs';
import { getSocket, onSocketReady } from './socket';
import { getState, useStore } from './store';
import type { Activity } from './types';

// "What you're playing": the desktop app reads the system's now playing (Spotify, a YouTube tab...)
// and this passes it on to the server, only while sharing is turned on in settings. Websites and
// phones can't see other apps, so they only show what friends' desktop apps report.

interface ActivityBridge {
  watch: (opts: { browsers: boolean } | null) => void;
  onChange: (cb: (a: Activity | null) => void) => () => void;
  onError: (cb: (why: string) => void) => () => void;
}

const desktop = (window as any).themoonDesktop as { platform?: string; activity?: ActivityBridge } | undefined;
const bridge = desktop?.activity;

/** 'ready': this app can do it. 'old-app': the desktop app needs an update. 'web': not the desktop app. */
export const activitySupport: 'ready' | 'old-app' | 'web' | 'unsupported' = !desktop
  ? 'web'
  : !bridge
    ? 'old-app'
    : desktop.platform === 'win32' || desktop.platform === 'linux'
      ? 'ready'
      : 'unsupported';

/** What this device is sharing right now, and why it stopped if something went wrong. */
export const useMyActivity = create<{ now: Activity | null; error: string | null }>(() => ({ now: null, error: null }));

/** Sharing is on for whoever is logged in right now (it's saved per computer, but for one account). */
export function sharingOn(p: Prefs = getPrefs()): boolean {
  const me = getState().me?.id;
  return p.shareActivity && !!me && p.shareActivityUser === me;
}

/** Turn sharing on or off for the account that's logged in. */
export function setSharing(on: boolean) {
  setPrefs({ shareActivity: on, shareActivityUser: on ? (getState().me?.id ?? '') : '' });
}

let started = false;
let lastSent = '';

function send(force = false) {
  const now = sharingOn() ? useMyActivity.getState().now : null;
  const key = now ? JSON.stringify(now) : '';
  if (!force && key === lastSent) return;
  const sock = getSocket();
  if (!sock?.connected) return;
  lastSent = key;
  sock.emit('activity:set', now);
}

function apply(p: Prefs) {
  if (!bridge) return;
  if (sharingOn(p)) {
    useMyActivity.setState({ error: null });
    bridge.watch({ browsers: p.shareBrowserMedia });
  } else {
    bridge.watch(null);
    useMyActivity.setState({ now: null, error: null });
    send();
  }
}

export function startActivitySharing() {
  if (started || !bridge) return;
  started = true;
  bridge.onChange((a) => {
    useMyActivity.setState({ now: a });
    send();
  });
  bridge.onError((why) => {
    useMyActivity.setState({ now: null, error: why });
    send();
  });
  // A new connection starts with nothing on the server's side: tell it again.
  onSocketReady(() => send(true));
  apply(getPrefs());
  usePrefs.subscribe((p, prev) => {
    if (p.shareActivity !== prev.shareActivity || p.shareActivityUser !== prev.shareActivityUser || p.shareBrowserMedia !== prev.shareBrowserMedia) apply(p);
  });
  // Logging out stops it; logging in again (maybe as someone else) checks whose setting it is.
  useStore.subscribe((s, prev) => {
    if (s.me?.id !== prev.me?.id) {
      lastSent = '';
      apply(getPrefs());
    }
  });
}

/** "Listening to", "Watching" */
export function activityVerb(a: Activity): string {
  return a.kind === 'watching' ? 'Watching' : 'Listening to';
}

/** One short line for lists: "Listening to Blinding Lights" */
export function activityLine(a: Activity): string {
  return `${activityVerb(a)} ${a.title}`;
}
