import { moonIllumination, moonPhase } from './moon';
import { getPrefs, usePrefs } from './prefs';

export type ThemeId = 'signal' | 'simple';

export const THEMES: { id: ThemeId; name: string; description: string }[] = [
  {
    id: 'signal',
    name: 'Moonrise',
    description:
      'Deep night colors with moonlight. Each friend has their own color and note, the background follows the real sky and moon over you, and busy chats glow warmer.',
  },
  {
    id: 'simple',
    name: 'Simple',
    description: 'Light and quiet. No glow, gentle motion, soft sounds.',
  },
];

const THEME_COLOR: Record<ThemeId, string> = { signal: '#0a0e19', simple: '#f4f4fa' };

function apply(theme: ThemeId) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

function mix(a: number[], b: number[], t: number) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

// The color of the sky right now, roughly, from your own clock: deep night, a violet dawn,
// a cool blue day, a rose dusk. Not a weather report, just the mood of the hour.
const SKY: [number, number[], number[]][] = [
  // hour, top color, glow color
  [0, [10, 14, 26], [120, 140, 220]],
  [5, [13, 14, 30], [160, 140, 230]],
  [7, [22, 18, 32], [255, 170, 130]],
  [10, [11, 17, 32], [120, 160, 240]],
  [16, [12, 17, 32], [130, 165, 240]],
  [19, [24, 16, 32], [240, 130, 160]],
  [21, [11, 13, 28], [140, 130, 230]],
  [24, [10, 14, 26], [120, 140, 220]],
];

function updateSky() {
  const d = new Date();
  const h = d.getHours() + d.getMinutes() / 60;
  let i = 0;
  while (i < SKY.length - 2 && SKY[i + 1][0] <= h) i++;
  const [h0, top0, glow0] = SKY[i];
  const [h1, top1, glow1] = SKY[i + 1];
  const t = (h - h0) / (h1 - h0 || 1);
  const top = mix(top0, top1, t);
  const glow = mix(glow0, glow1, t);
  const phase = moonPhase(d);
  const lit = moonIllumination(phase);
  const root = document.documentElement.style;
  root.setProperty('--sky-top', `rgb(${top.join(' ')})`);
  root.setProperty('--sky-glow', `rgb(${glow.join(' ')} / 0.08)`);
  // the moon's light: brighter near full moon, and it travels across as the phase grows
  root.setProperty('--moon-light', `rgb(var(--accent-rgb) / ${(0.04 + lit * 0.06).toFixed(3)})`);
  root.setProperty('--moon-x', `${Math.round(15 + phase * 70)}%`);
}

let started = false;
/** Call once at startup: applies the saved theme and keeps the sky up to date. */
export function startTheme() {
  if (started) return;
  started = true;
  apply(getPrefs().theme);
  updateSky();
  setInterval(updateSky, 5 * 60 * 1000);
  usePrefs.subscribe((p, prev) => {
    if (p.theme !== prev.theme) apply(p.theme);
  });
}
