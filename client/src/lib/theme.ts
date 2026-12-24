import { getPrefs, usePrefs } from './prefs';
import type { MoonLook } from './moonPhoto';

export type ThemeId = 'night' | 'luxe' | 'simple' | 'simple-dark' | 'blackhole' | 'orbit' | 'landing' | 'moonhouse' | 'almanac';

/**
 * A theme changes the whole look, not just colors. Colors and surfaces are in styles.css (the first
 * three) and styles/themes.css; what a theme does differently is said here, so the rest of the app
 * asks for a trait ("does it keep still?") instead of naming themes.
 */
export interface Theme {
  id: ThemeId;
  name: string;
  description: string;
  /** dark words on a light page */
  light?: boolean;
  /** no transitions between places, and the plainer, softer sounds */
  still?: boolean;
  /** how home draws live rooms. 'house' is one room at a time over the scene's house */
  rooms: 'halos' | 'cards' | 'house';
  /** the scene has a moon of its own, so there's none by the greeting */
  ownMoon?: boolean;
  /** what's behind the whole app: the live night sky, or a living scene, on home only (components/sky/scene) */
  behind?: 'live-sky' | 'scene';
  /** there's ground along the bottom of home with things happening on it: rooms sit higher */
  ground?: boolean;
  /** the scene's credit, shown under the theme picker */
  credit?: string;
  /** the app's mark: how the moon is finished, or the Earth where you're standing on the moon */
  moon: MoonLook | 'earth';
  /** the top band (--color-dusk-0), for the browser's theme color */
  band: string;
  /** which of the desktop app's window button colors to ask for. Apps up to 1.12.2 know only these
   *  three; styles/themes.css eases the band into that color under the buttons, so there's no seam. */
  buttons: 'night' | 'luxe' | 'simple';
}

export const THEMES: Theme[] = [
  {
    id: 'night',
    name: 'Cinematic night',
    description: 'A real night sky with the Milky Way and tonight’s moon. Live rooms glow softly, with your friends on a thin orbit.',
    rooms: 'halos',
    behind: 'live-sky',
    moon: 'night',
    band: '#04060c',
    buttons: 'night',
  },
  {
    id: 'luxe',
    name: 'Quiet luxury',
    description: 'Warm charcoal and one soft gold light. Live rooms sit on glass cards, with calm serif headings and lots of room.',
    rooms: 'cards',
    moon: 'luxe',
    band: '#0b0a08',
    buttons: 'luxe',
  },
  {
    id: 'simple',
    name: 'Simple',
    description: 'Light and plain. No sky, it stays still, soft sounds.',
    light: true,
    still: true,
    rooms: 'cards',
    moon: 'simple',
    band: '#e9e9f3',
    buttons: 'simple',
  },
  {
    id: 'simple-dark',
    name: 'Simple dark',
    description: 'Simple with the lights off. Plain graphite, one clear blue, no sky, and it stays still.',
    still: true,
    rooms: 'cards',
    moon: 'simple-dark',
    band: '#0e0f12',
    buttons: 'night',
  },
  {
    id: 'blackhole',
    name: 'Black hole',
    description: 'You’re floating in front of a black hole while its disc of light turns. Every live room is a small spacecraft.',
    rooms: 'halos',
    behind: 'scene',
    moon: 'blackhole',
    band: '#040305',
    buttons: 'night',
  },
  {
    id: 'orbit',
    name: 'From orbit',
    description: 'The Earth turns below you at night: city lights, clouds and northern lights, from Morocco to Québec and on around.',
    rooms: 'halos',
    behind: 'scene',
    credit: 'From orbit: Solar System Scope (CC BY 4.0) and NASA',
    moon: 'orbit',
    band: '#030607',
    buttons: 'night',
  },
  {
    id: 'landing',
    name: 'Moon landing',
    description: 'You’re standing on the moon, looking around. Friends who are online walk about in their own color, and wave.',
    rooms: 'halos',
    behind: 'scene',
    ground: true,
    credit: 'Moon landing: NASA (Apollo 14, Blue Marble), clouds by Solar System Scope (CC BY 4.0)',
    moon: 'earth',
    band: '#060607',
    buttons: 'night',
  },
  {
    id: 'moonhouse',
    name: 'Moonhouse',
    description: 'A little house under a cherry tree, on a crescent moon above the clouds. Brush the tree or sweep the sky, and the petals fly.',
    rooms: 'house',
    behind: 'scene',
    ownMoon: true,
    moon: 'moonhouse',
    band: '#07040c',
    buttons: 'night',
  },
  {
    id: 'almanac',
    name: 'Almanac',
    description: 'A page from an old moon almanac: soft grey-green paper, dark ink and thin rules instead of cards.',
    light: true,
    still: true,
    rooms: 'cards',
    moon: 'almanac',
    band: '#d9ddd3',
    buttons: 'simple',
  },
];

const BY_ID = new Map(THEMES.map((t) => [t.id as string, t]));

/** Old saved values (the first dark theme was called "signal") become today's themes. */
export function normalizeTheme(v: unknown): ThemeId {
  return BY_ID.get(String(v))?.id ?? 'night';
}

export const themeOf = (v: unknown): Theme => BY_ID.get(String(v)) ?? THEMES[0];

/** The theme in use, for components. */
export const useTheme = () => themeOf(usePrefs((p) => p.theme));

type Desktop = { titleBarOverlay?: boolean; setTheme?: (t: string) => void } | undefined;
const desktop = () => (window as unknown as { themoonDesktop?: Desktop }).themoonDesktop;

function apply(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.band);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme.light ? 'light' : 'dark');
  // the desktop app on Windows has no title bar: the page's top band is it, and the window buttons match the theme
  if (desktop()?.titleBarOverlay) {
    root.dataset.frame = 'overlay';
    desktop()?.setTheme?.(theme.buttons);
  }
}

let started = false;
/** Call once at startup: applies the saved theme and follows changes. */
export function startTheme() {
  if (started) return;
  started = true;
  apply(themeOf(getPrefs().theme));
  usePrefs.subscribe((p, prev) => {
    if (p.theme !== prev.theme) apply(themeOf(p.theme));
  });
}
