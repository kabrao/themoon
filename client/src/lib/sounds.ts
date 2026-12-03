import { getPrefs } from './prefs';

// All sounds are synthesized (no audio files): short, soft tones.
let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freqs: number[], opts: { dur?: number; gap?: number; type?: OscillatorType; vol?: number } = {}) {
  if (!getPrefs().sounds) return;
  const a = audio();
  if (!a) return;
  const dur = opts.dur ?? 0.09;
  const gap = opts.gap ?? 0.07;
  const vol = opts.vol ?? 0.07;
  let t = a.currentTime + 0.01;
  for (const f of freqs) {
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(a.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    t += gap;
  }
}

export const sounds = {
  message: () => tone([880, 1318], { dur: 0.12, gap: 0.08, vol: 0.05 }),
  join: () => tone([523, 784], { dur: 0.14, gap: 0.09, type: 'triangle' }),
  leave: () => tone([784, 523], { dur: 0.14, gap: 0.09, type: 'triangle' }),
  mute: () => tone([440, 330], { dur: 0.07, gap: 0.05, vol: 0.05 }),
  unmute: () => tone([330, 440], { dur: 0.07, gap: 0.05, vol: 0.05 }),
  deafen: () => tone([392, 294, 220], { dur: 0.07, gap: 0.05, vol: 0.05 }),
  undeafen: () => tone([220, 294, 392], { dur: 0.07, gap: 0.05, vol: 0.05 }),
  streamStart: () => tone([659, 880, 1046], { dur: 0.1, gap: 0.07, type: 'triangle', vol: 0.05 }),
  streamStop: () => tone([1046, 880, 659], { dur: 0.1, gap: 0.07, type: 'triangle', vol: 0.05 }),
};

/** Looping ringtone for incoming calls. Returns a stop function. */
export function ring(outgoing = false): () => void {
  if (!getPrefs().sounds) return () => {};
  let stopped = false;
  const play = () => {
    if (stopped) return;
    if (outgoing) tone([440, 440], { dur: 0.35, gap: 0.45, vol: 0.035 });
    else tone([659, 784, 988, 784], { dur: 0.16, gap: 0.14, type: 'triangle', vol: 0.06 });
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
