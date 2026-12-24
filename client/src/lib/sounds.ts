import { getPrefs } from './prefs';
import { signatureNote } from './signature';
import { themeOf } from './theme';

// Every sound is made right here with the Web Audio API: no audio files to download.
//
// The rules that keep it pleasant:
// - Every note comes from one pentatonic scale, so two sounds that overlap never clash.
// - Each person has their own note (lib/signature.ts): their pings sound like them.
// - Up means something arrived or started, down means it left or stopped.
// - Interface sounds (taps, panels) are much quieter than notifications, and can be turned off on their own.

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

function audio(): { a: AudioContext; out: GainNode } | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      // a gentle low-pass on everything takes the edge off the high notes
      const soften = ctx.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = 6500;
      master.connect(soften).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    master!.gain.value = Math.max(0, Math.min(1, getPrefs().soundVolume)) * 1.4;
    return { a: ctx, out: master! };
  } catch {
    return null;
  }
}

const simple = () => !!themeOf(getPrefs().theme).still;

/** A soft bell: one sine carrier, lightly frequency-modulated, fading out. */
function bell(freq: number, at: number, opts: { vol?: number; dur?: number; ratio?: number; index?: number } = {}) {
  const o = audio();
  if (!o) return;
  const { a, out } = o;
  const t = a.currentTime + 0.01 + at;
  const dur = opts.dur ?? 0.6;
  const vol = opts.vol ?? 0.08;
  const car = a.createOscillator();
  const g = a.createGain();
  car.type = 'sine';
  car.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (!simple()) {
    // FM shimmer that dies away faster than the tone itself: that's what makes it sound like glass
    const mod = a.createOscillator();
    const mg = a.createGain();
    mod.frequency.value = freq * (opts.ratio ?? 3.5);
    mg.gain.setValueAtTime(freq * (opts.index ?? 1.2), t);
    mg.gain.exponentialRampToValueAtTime(0.01, t + dur * 0.5);
    mod.connect(mg).connect(car.frequency);
    mod.start(t);
    mod.stop(t + dur + 0.05);
  }
  car.connect(g).connect(out);
  car.start(t);
  car.stop(t + dur + 0.05);
}

/** A breath of filtered noise that sweeps up (opening) or down (closing). */
function breath(up: boolean, vol = 0.05, dur = 0.16) {
  const o = audio();
  if (!o) return;
  const { a, out } = o;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 0.4, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = a.currentTime + 0.005;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.6;
  bp.frequency.setValueAtTime(up ? 700 : 2600, t);
  bp.frequency.exponentialRampToValueAtTime(up ? 2600 : 700, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t);
  src.stop(t + dur + 0.02);
}

/** A tiny click, for taps and switches. */
function tick(freq = 2200, vol = 0.025) {
  const o = audio();
  if (!o) return;
  const { a, out } = o;
  const t = a.currentTime + 0.003;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.03);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + 0.05);
}

const note = (i: number) => SCALE[Math.max(0, Math.min(SCALE.length - 1, i))];
const on = () => getPrefs().sounds;
const ui = () => getPrefs().sounds && getPrefs().uiSounds;

export const sounds = {
  /** Someone messaged you: their own note, then the note above it. */
  message: (authorId?: string | null) => {
    if (!on()) return;
    const n = signatureNote(authorId);
    bell(note(n), 0, { vol: 0.07, dur: 0.55 });
    bell(note(n + 2), 0.09, { vol: 0.05, dur: 0.7 });
  },
  /** Someone @mentioned you: their note with a bright fifth on top, a little louder. */
  mention: (authorId?: string | null) => {
    if (!on()) return;
    const n = signatureNote(authorId);
    bell(note(n), 0, { vol: 0.08, dur: 0.6 });
    bell(note(n + 3), 0.08, { vol: 0.07, dur: 0.7 });
    bell(note(n + 5), 0.16, { vol: 0.05, dur: 0.9 });
  },
  /** A friend said something in the chat you're looking at: just their note, very soft. */
  murmur: (authorId?: string | null) => {
    if (!ui()) return;
    bell(note(signatureNote(authorId)), 0, { vol: 0.022, dur: 0.35, index: 0.6 });
  },
  /** A friend just came online: their note, rising. */
  arrive: (userId?: string | null) => {
    if (!ui()) return;
    const n = signatureNote(userId);
    bell(note(n), 0, { vol: 0.025, dur: 0.4 });
    bell(note(n + 1), 0.07, { vol: 0.02, dur: 0.5 });
  },
  /** You sent a message: a quick soft lift. */
  send: () => {
    if (!ui()) return;
    bell(note(3), 0, { vol: 0.03, dur: 0.18, index: 0.5 });
    bell(note(5), 0.045, { vol: 0.025, dur: 0.25, index: 0.5 });
  },
  join: () => {
    if (!on()) return;
    [0, 2, 4].forEach((n, i) => bell(note(n), i * 0.08, { vol: 0.06, dur: 0.5 }));
  },
  leave: () => {
    if (!on()) return;
    [4, 2, 0].forEach((n, i) => bell(note(n), i * 0.08, { vol: 0.05, dur: 0.45 }));
  },
  mute: () => on() && (bell(note(2), 0, { vol: 0.05, dur: 0.15, index: 0.4 }), bell(note(0), 0.05, { vol: 0.05, dur: 0.2, index: 0.4 })),
  unmute: () => on() && (bell(note(0), 0, { vol: 0.05, dur: 0.15, index: 0.4 }), bell(note(2), 0.05, { vol: 0.05, dur: 0.2, index: 0.4 })),
  deafen: () => on() && [3, 1, 0].forEach((n, i) => bell(note(n), i * 0.05, { vol: 0.05, dur: 0.18, index: 0.4 })),
  undeafen: () => on() && [0, 1, 3].forEach((n, i) => bell(note(n), i * 0.05, { vol: 0.05, dur: 0.18, index: 0.4 })),
  streamStart: () => on() && [2, 4, 6].forEach((n, i) => bell(note(n), i * 0.07, { vol: 0.05, dur: 0.4 })),
  streamStop: () => on() && [6, 4, 2].forEach((n, i) => bell(note(n), i * 0.07, { vol: 0.045, dur: 0.4 })),
  /** Moving to another chat or page. */
  nav: () => ui() && tick(simple() ? 1500 : 2400, 0.02),
  /** A panel or window opening / closing. */
  open: () => ui() && (simple() ? tick(1300, 0.02) : breath(true)),
  close: () => ui() && (simple() ? tick(1000, 0.016) : breath(false, 0.035)),
  /** A switch turned on or off. */
  toggle: (v: boolean) => ui() && tick(v ? 2600 : 1600, 0.03),
  /** Played from Settings so you can hear the volume. */
  sample: () => {
    const n = signatureNote(String(Date.now()));
    bell(note(n), 0, { vol: 0.07, dur: 0.55 });
    bell(note(n + 2), 0.09, { vol: 0.05, dur: 0.7 });
  },
};

/** Looping ringtone for calls. Returns a stop function. */
export function ring(outgoing = false): () => void {
  if (!on()) return () => {};
  let stopped = false;
  const play = () => {
    if (stopped) return;
    if (outgoing) {
      bell(note(1), 0, { vol: 0.035, dur: 0.5, index: 0.5 });
      bell(note(1), 0.45, { vol: 0.03, dur: 0.5, index: 0.5 });
    } else {
      [2, 4, 6, 4].forEach((n, i) => bell(note(n), i * 0.14, { vol: 0.06, dur: 0.45 }));
    }
  };
  play();
  const t = setInterval(play, outgoing ? 2400 : 1800);
  return () => {
    stopped = true;
    clearInterval(t);
  };
}

/** Browsers block audio until the user interacts once; call this from a click handler. */
export function unlockAudio() {
  audio();
}
