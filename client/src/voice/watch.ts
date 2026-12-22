// Watch together: someone in a call opens a web page (an anime site, YouTube...) and everyone's own
// copy plays in step with theirs. The page itself lives in the desktop app (desktop/watch.js),
// sealed off from TheMoon; this file is the go-between: it talks to the server and tells the
// desktop app what to do.
//
// The person who starts it leads: their video's position goes out every second (and right away when
// they play, pause or jump). Everyone else's copy follows it. If the leader lets friends control,
// a friend's play / pause / jump / new episode is sent to the leader and happens there, so it
// reaches everyone.
import { createWithEqualityFn } from 'zustand/traditional';
import { getSocket, onSocketReady, setWatchHooks } from '../lib/socket';
import { getState } from '../lib/store';
import type { WatchRequest, WatchSession, WatchState } from '../lib/types';
import { useVoice } from './voice';

interface DesktopWatch {
  open(url: string): void;
  close(): void;
  setBounds(b: { x: number; y: number; width: number; height: number } | null): void;
  navigate(url: string): void;
  command(c: { action: 'play' | 'pause' | 'seek' | 'wake'; t?: number }): void;
  follow(s: { t: number; paused: boolean; rate: number; at: number }): void;
  reload(): void;
  fullScreen?(on: boolean): void;
  forgetSignIns?(): void;
  onEvent(cb: (m: any) => void): () => void;
}

/** The desktop app's watch together part, or null (website, or a desktop app from before 1.12). */
export function desktopWatch(): DesktopWatch | null {
  return ((window as any).themoonDesktop?.watch as DesktopWatch | undefined) ?? null;
}

export interface WatchVideo {
  t: number;
  paused: boolean;
  rate: number;
  duration: number | null;
  /** the player hides its video until someone presses play once: we press it for you */
  asleep: boolean;
  /** an ad is playing in your copy (everyone else waits) */
  ad: boolean;
}

interface WatchUI {
  /** the session in your call, if there is one */
  session: WatchSession | null;
  /** your own copy is open (the leader's always is) */
  joined: boolean;
  /** the page you're on and its title (for the leader: what everyone follows) */
  url: string;
  title: string;
  video: WatchVideo | null;
  /** friends: how far you are from the leader, in seconds (+ ahead, - behind) */
  drift: number | null;
  error: string | null;
  /** you're on a sign-in page in your copy */
  signingIn: boolean;
  /** the page fills the whole screen */
  big: boolean;
}

export const useWatch = createWithEqualityFn<WatchUI>()(() => ({
  session: null,
  joined: false,
  url: '',
  title: '',
  video: null,
  drift: null,
  error: null,
  signingIn: false,
  big: false,
}));

const siteOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return 'that site';
  }
};
const myId = () => getState().me?.id ?? null;
const amLeader = () => {
  const s = useWatch.getState().session;
  return !!s && s.hostId === myId();
};

// ---------------------------------------------------------------- the clock

// server clock = Date.now() + offset. Measured with a few quick round trips; the fastest one wins.
let offset = 0;
let samples: { rtt: number; off: number }[] = [];
function measureClock(times = 5) {
  const sock = getSocket();
  if (!sock) return;
  let n = 0;
  const once = () => {
    const t0 = Date.now();
    sock.emit('watch:get', ({ now }) => {
      const rtt = Date.now() - t0;
      samples.push({ rtt, off: now + rtt / 2 - Date.now() });
      if (samples.length > 12) samples = samples.slice(-12);
      offset = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
      if (++n < times) window.setTimeout(once, 250);
    });
  };
  once();
}

// ---------------------------------------------------------------- opening and closing your copy

/** Same page? (The part after # is only a place on the page.) */
const sameUrl = (a: string, b: string) => a.split('#')[0] === b.split('#')[0];
let navTimer: number | undefined;
let corrections: number[] = []; // when we last sent a friend's copy back to the leader's page

let quietUntil = 0; // after asking the leader for something, don't snap back for a moment
let loadedAt = 0; // when we last told the copy to load a page (it may redirect a moment later)
let clockTimer: number | undefined;

function openCopy(url: string) {
  const w = desktopWatch();
  if (!w) return;
  w.open(url);
  loadedAt = Date.now();
  useWatch.setState({ joined: true, url, error: null, video: null, drift: null });
  samples = [];
  measureClock();
  window.clearInterval(clockTimer);
  clockTimer = window.setInterval(() => measureClock(3), 30_000);
}

function closeCopy() {
  desktopWatch()?.close();
  window.clearInterval(clockTimer);
  useWatch.setState({ joined: false, url: '', title: '', video: null, drift: null, big: false });
}

/** Start watching a page in your call. Returns an error to show, or null. */
export function startWatch(raw: string): Promise<string | null> {
  let url = raw.trim();
  if (!url) return Promise.resolve('Paste the address of the page first.');
  if (!/^[a-z]+:\/\//i.test(url)) url = `https://${url}`;
  if (!/^https?:\/\//i.test(url)) return Promise.resolve('That doesn’t look like a web address.');
  if (!desktopWatch()) return Promise.resolve('Watching together needs the newest TheMoon desktop app.');
  const sock = getSocket();
  if (!sock) return Promise.resolve('You’re offline right now.');
  return new Promise((resolve) => {
    sock.emit('watch:start', { url }, (res) => {
      if (!res.ok) return resolve(res.error ?? 'Couldn’t start it.');
      openCopy(url);
      resolve(null);
    });
  });
}

/** Leader: end it for everyone. Friend: close your copy (you can join again). */
export function leaveWatch() {
  if (amLeader()) getSocket()?.emit('watch:stop');
  closeCopy();
}

/** A friend opens their own copy of what the leader is watching. */
export function joinWatch() {
  const s = useWatch.getState().session;
  if (!s || amLeader()) return;
  openCopy(s.url);
}

export function setFriendsControl(on: boolean) {
  if (amLeader()) getSocket()?.emit('watch:control', on);
}

/** Where your copy sits on the screen (CSS pixels of this page), or null to hide it. */
export function placeCopy(rect: DOMRect | null) {
  desktopWatch()?.setBounds(rect && rect.width > 2 && rect.height > 2 ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : null);
}

export function wakeCopy() {
  desktopWatch()?.command({ action: 'wake' });
}
export function fullScreenCopy(on: boolean) {
  desktopWatch()?.fullScreen?.(on);
}
/** Sign out of every site in the watch page (on this PC). */
export function forgetSignIns() {
  desktopWatch()?.forgetSignIns?.();
}
export function reloadCopy() {
  desktopWatch()?.reload();
}

// ---------------------------------------------------------------- what the server says

function onSession({ channelId, session }: { channelId: string; session: WatchSession | null }) {
  if (channelId !== useVoice.getState().channelId) return;
  const before = useWatch.getState();
  useWatch.setState({ session });
  if (!session) {
    if (before.joined) closeCopy();
    return;
  }
  // The leader moved to another page (or episode): friends' copies follow. (Only when the leader's
  // page changed: a friend's copy may sit on a slightly different address after a redirect.)
  if (before.joined && session.hostId !== myId() && !sameUrl(session.url, before.session?.url ?? '') && !sameUrl(session.url, before.url)) {
    useWatch.setState({ url: session.url });
    loadedAt = Date.now();
    desktopWatch()?.navigate(session.url);
  }
}

function onState(s: { channelId: string } & WatchState) {
  const w = useWatch.getState();
  if (!w.joined || !w.session || s.channelId !== w.session.channelId || amLeader()) return;
  if (Date.now() < quietUntil) return;
  desktopWatch()?.follow({ t: s.t, paused: s.paused, rate: s.rate, at: s.at - offset });
}

// Leader only: a friend asks for something (the server only passes it on while friends may control).
function onRequest(r: { from: string } & WatchRequest) {
  const w = useWatch.getState();
  if (!w.joined || !amLeader() || !w.session?.allowControl) return;
  const d = desktopWatch();
  if (!d) return;
  if (r.action === 'nav' && r.url) d.navigate(r.url);
  else if (r.action === 'play') d.command({ action: 'play' });
  else if (r.action === 'pause') d.command({ action: 'pause', t: r.t });
  else if (r.action === 'seek' && typeof r.t === 'number') d.command({ action: 'seek', t: r.t });
}

// ---------------------------------------------------------------- what your copy says

let lastSent = 0;
function sendState(v: WatchVideo | null) {
  if (!v || !amLeader()) return;
  lastSent = Date.now();
  getSocket()?.emit('watch:state', { t: v.t, paused: v.paused, rate: v.rate });
}

function onCopyEvent(m: any) {
  if (!m) return;
  const w = useWatch.getState();
  if (!w.joined) return;
  const leader = amLeader();
  if (m.kind === 'video') {
    const v: WatchVideo | null = m.video ? { t: +m.video.t || 0, paused: !!m.video.paused, rate: +m.video.rate || 1, duration: m.video.duration ?? null, asleep: !!m.video.asleep, ad: !!m.video.ad } : null;
    useWatch.setState({ video: v, drift: leader ? null : typeof m.drift === 'number' ? m.drift : null });
    if (leader && Date.now() - lastSent > 700) sendState(v);
  } else if (m.kind === 'user') {
    // Someone pressed play / pause / jumped on the page itself.
    if (leader) {
      // send it now, not on the next tick
      const v = useWatch.getState().video;
      if (v) {
        const next = { ...v, t: +m.t || 0, paused: m.action === 'pause' ? true : m.action === 'play' ? false : v.paused };
        useWatch.setState({ video: next });
        sendState(next);
      }
    } else if (w.session?.allowControl) {
      quietUntil = Date.now() + 1500;
      getSocket()?.emit('watch:req', { action: m.action, t: +m.t || 0 });
    }
    // Not allowed: the next update from the leader puts your copy back.
  } else if (m.kind === 'nav') {
    const url = String(m.url || '');
    const title = String(m.title || '');
    // on Google's sign-in page: that's yours alone, nothing to share or correct
    if (m.signIn) return useWatch.setState({ signingIn: true, error: null });
    useWatch.setState({ title, error: null, signingIn: false });
    if (!url) return;
    if (leader) {
      // Tell everyone, once things settle (some sites rewrite their address a few times while loading).
      useWatch.setState({ url });
      window.clearTimeout(navTimer);
      navTimer = window.setTimeout(() => {
        const s = useWatch.getState();
        if (amLeader() && s.session && (!sameUrl(s.url, s.session.url) || (s.title && s.title !== s.session.title))) getSocket()?.emit('watch:nav', { url: s.url, title: s.title });
      }, 1200);
      return;
    }
    useWatch.setState({ url });
    const ses = w.session;
    // Same page as the leader, a redirect right after we loaded it, or the site changing its own
    // address: nothing to do.
    if (!ses || sameUrl(url, ses.url) || Date.now() - loadedAt < 4000 || !m.byUser) return;
    if (ses.allowControl) {
      quietUntil = Date.now() + 1500;
      getSocket()?.emit('watch:req', { action: 'nav', url });
      return;
    }
    // Only the leader changes the page: go back to theirs (but never fight the page forever).
    corrections = corrections.filter((t) => Date.now() - t < 60_000);
    if (corrections.length >= 3) return;
    corrections.push(Date.now());
    const back = ses.url;
    window.setTimeout(() => {
      loadedAt = Date.now();
      desktopWatch()?.navigate(back);
    }, 300);
  } else if (m.kind === 'forgot') {
    reloadCopy();
  } else if (m.kind === 'big') {
    useWatch.setState({ big: !!m.on });
  } else if (m.kind === 'refused') {
    useWatch.setState({ error: `Your copy can’t follow to ${siteOf(String(m.url || ''))}. Ask whoever started it to start it again there.` });
  } else if (m.kind === 'crashed' || m.kind === 'failed') {
    useWatch.setState({ error: m.kind === 'crashed' ? 'The page crashed. Reload it.' : 'The page didn’t load.' });
  }
}

// ---------------------------------------------------------------- wiring

let started = false;
/** Called once at startup. */
export function initWatch() {
  if (started) return;
  started = true;
  setWatchHooks({ onSession, onState, onRequest });
  desktopWatch()?.onEvent(onCopyEvent);
  const refresh = () => {
    const ch = useVoice.getState().channelId;
    if (!ch) return;
    getSocket()?.emit('watch:get', ({ session }) => {
      if (useVoice.getState().channelId === ch) onSession({ channelId: ch, session });
    });
  };
  // A new call (or none): close your copy, then see what's going on in the new one.
  let lastCh: string | null = useVoice.getState().channelId;
  useVoice.subscribe((s) => {
    if (s.channelId === lastCh) return;
    lastCh = s.channelId;
    if (useWatch.getState().joined) closeCopy();
    useWatch.setState({ session: null });
    refresh();
  });
  onSocketReady(refresh);
}
