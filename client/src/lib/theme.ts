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

const THEME_COLOR: Record<ThemeId, string> = { signal: '#141a40', simple: '#f4f4fa' };

type Desktop = { titleBarOverlay?: boolean; setTheme?: (t: string) => void } | undefined;
const desktop = () => (window as unknown as { themoonDesktop?: Desktop }).themoonDesktop;

function apply(theme: ThemeId) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  // the desktop app on Windows has no title bar: the page's top band is it, and the window buttons match the theme
  if (desktop()?.titleBarOverlay) {
    root.dataset.frame = 'overlay';
    desktop()?.setTheme?.(theme);
  }
}

function mix(a: number[], b: number[], t: number) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

// The color of the sky right now, roughly, from your own clock: an indigo night, a violet dawn,
// a clear blue day, a rose dusk. Never black. Not a weather report, just the mood of the hour.
const SKY: [number, number[], number[]][] = [
  // hour, top color, glow color
  [0, [22, 26, 66], [140, 130, 240]],
  [5, [26, 24, 68], [170, 140, 240]],
  [7, [38, 28, 70], [255, 170, 130]],
  [10, [20, 32, 72], [120, 170, 250]],
  [16, [22, 30, 70], [140, 170, 250]],
  [19, [38, 26, 70], [250, 140, 170]],
  [21, [24, 24, 66], [160, 135, 245]],
  [24, [22, 26, 66], [140, 130, 240]],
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
  root.setProperty('--sky-glow', `rgb(${glow.join(' ')} / 0.14)`);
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
