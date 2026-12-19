import { create } from 'zustand';
import { getPrefs, usePrefs, type Prefs } from './prefs';
import { getSocket, onSocketReady } from './socket';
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

let started = false;
let lastSent = '';

function send(force = false) {
  const now = getPrefs().shareActivity ? useMyActivity.getState().now : null;
  const key = now ? JSON.stringify(now) : '';
  if (!force && key === lastSent) return;
  const sock = getSocket();
  if (!sock?.connected) return;
  lastSent = key;
  sock.emit('activity:set', now);
}

function apply(p: Prefs) {
  if (!bridge) return;
  if (p.shareActivity) {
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
    if (p.shareActivity !== prev.shareActivity || p.shareBrowserMedia !== prev.shareBrowserMedia) apply(p);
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
