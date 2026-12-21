import { getPrefs, usePrefs } from './prefs';

/**
 * Themes change the whole look, not just colors: Cinematic night is a real night sky with live
 * rooms as soft halos of light, Quiet luxury is warm charcoal with one soft gold light and live
 * rooms as glass cards, Simple is light and plain.
 */
export type ThemeId = 'night' | 'luxe' | 'simple';

export const THEMES: { id: ThemeId; name: string; description: string }[] = [
  {
    id: 'night',
    name: 'Cinematic night',
    description: 'A real night sky with the Milky Way and tonight’s moon. Live rooms glow softly, with your friends on a thin orbit.',
  },
  {
    id: 'luxe',
    name: 'Quiet luxury',
    description: 'Warm charcoal and one soft gold light. Live rooms sit on glass cards, with calm serif headings and lots of room.',
  },
  {
    id: 'simple',
    name: 'Simple',
    description: 'Light and plain. No sky, it stays still, soft sounds.',
  },
];

/** Old saved values (the first dark theme was called "signal") become today's themes. */
export function normalizeTheme(v: unknown): ThemeId {
  return v === 'luxe' || v === 'simple' ? v : 'night';
}

// the color of the top band, for the browser's theme color and the desktop app's window buttons
const THEME_COLOR: Record<ThemeId, string> = { night: '#04060c', luxe: '#0b0a08', simple: '#e9e9f3' };

type Desktop = { titleBarOverlay?: boolean; setTheme?: (t: string) => void } | undefined;
const desktop = () => (window as unknown as { themoonDesktop?: Desktop }).themoonDesktop;

function apply(theme: ThemeId) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme === 'simple' ? 'light' : 'dark');
  // the desktop app on Windows has no title bar: the page's top band is it, and the window buttons match the theme
  if (desktop()?.titleBarOverlay) {
    root.dataset.frame = 'overlay';
    desktop()?.setTheme?.(theme);
  }
}

let started = false;
/** Call once at startup: applies the saved theme and follows changes. */
export function startTheme() {
  if (started) return;
  started = true;
  apply(normalizeTheme(getPrefs().theme));
  usePrefs.subscribe((p, prev) => {
    if (p.theme !== prev.theme) apply(normalizeTheme(p.theme));
  });
}
