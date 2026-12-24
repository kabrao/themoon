import type { ThemeId } from './theme';
import { create } from 'zustand';

/** the night sky pictures, baked ahead of time (client/scripts/sky-bake) */
export type SkyPicture = 'today-hd' | 'core' | 'deep' | 'horizon';
export const SKY_PICTURES: SkyPicture[] = ['today-hd', 'core', 'deep', 'horizon'];

// Per-device settings, saved in this browser only.
export interface Prefs {
  inputDeviceId: string;
  outputDeviceId: string;
  videoDeviceId: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  /** RNNoise: strong noise removal on top of (instead of) the browser's own */
  strongNoise: boolean;
  /** mic volume multiplier, 0..2 */
  inputGain: number;
  inputMode: 'voice' | 'ptt';
  pttKey: string; // KeyboardEvent.code
  pttReleaseDelay: number;
  /** Ctrl+Shift+M / Ctrl+Shift+D mute and deafen while in a call */
  voiceHotkeys: boolean;
  /** per-user volume 0..1 (keyed by user id) */
  userVolumes: Record<string, number>;
  /** per-user volume of their screen share's sound, 0..1 (keyed by user id) */
  streamVolumes: Record<string, number>;
  /** screen share size and frame rate */
  screenSize: '720p' | '1080p' | '1440p';
  screenFps: 30 | 60 | 120;
  /** test: screen share in H.264 so the graphics card can encode it (1080p max) */
  screenGpu: boolean;
  desktopNotifications: boolean;
  sounds: boolean;
  /** per-guild: 'all' | 'mentions' | 'none' */
  guildNotify: Record<string, 'all' | 'mentions' | 'none'>;
  collapsedCategories: Record<string, boolean>;
  showMembers: boolean;
  compact: boolean;
  chatFontSize: number;
  recentEmoji: string[];
  skinTone: number; // 0 = default, 1..5
  animateAlways: boolean;
  /** look of the whole app (see lib/theme.ts) */
  theme: ThemeId;
  /** taps, panels and the soft notes when friends talk or come online */
  uiSounds: boolean;
  /** 0..1, for every sound the app makes */
  soundVolume: number;
  /** Cinematic night's sky moves (twinkling stars, a slow drift, shooting stars). Off keeps it still to save power. */
  liveSky: boolean;
  /** cherry petals falling over Cinematic night's sky on home (lib/petals.ts) */
  petals: boolean;
  /** which night sky picture sits behind Cinematic night (see components/sky/LiveSky.tsx) */
  skyPicture: SkyPicture;
  /** how moving between places looks (see lib/skyRouter.tsx) */
  transition: 'glide' | 'depth' | 'lift' | 'impact' | 'off';
  /** how fast those transitions play */
  transitionSpeed: 'relaxed' | 'normal' | 'quick';
  /** desktop app: show people what you're playing (Spotify and other music apps). Off until you turn it on. */
  shareActivity: boolean;
  /** the account that turned it on: someone else logging in on this computer doesn't share by accident */
  shareActivityUser: string;
  /** ...and media playing in a browser (YouTube, any site) */
  shareBrowserMedia: boolean;
}

const DEFAULTS: Prefs = {
  inputDeviceId: 'default',
  outputDeviceId: 'default',
  videoDeviceId: '',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  strongNoise: true,
  inputGain: 1,
  inputMode: 'voice',
  pttKey: 'Backquote',
  pttReleaseDelay: 200,
  voiceHotkeys: true,
  userVolumes: {},
  streamVolumes: {},
  screenSize: '1080p',
  screenFps: 30,
  screenGpu: gpuByDefault(),
  desktopNotifications: true,
  sounds: true,
  guildNotify: {},
  collapsedCategories: {},
  showMembers: true,
  compact: false,
  chatFontSize: 15,
  recentEmoji: [],
  skinTone: 0,
  animateAlways: false,
  theme: 'night',
  uiSounds: true,
  soundVolume: 0.6,
  liveSky: true,
  petals: true,
  skyPicture: 'core',
  transition: 'lift',
  transitionSpeed: 'quick',
  shareActivity: false,
  shareActivityUser: '',
  shareBrowserMedia: false,
};

const KEY = 'themoon:prefs';

/**
 * The graphics card encodes screen shares by default in the Windows desktop app: tested on kabra's
 * RTX 5070 Ti, 1080p at 57 fps on the card against 23 to 40 fps on the CPU. If a card can't, the
 * share moves to VP8 by itself and this turns off on that device.
 */
function gpuByDefault(): boolean {
  return (globalThis as any).themoonDesktop?.platform === 'win32';
}

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      const p = { ...DEFAULTS, ...saved } as Prefs;
      // screen share used to be one choice like "1080p60"; it's a size and a frame rate now
      if (typeof saved.screenQuality === 'string' && !saved.screenSize) {
        const m = /^(720p|1080p|1440p)(30|60)$/.exec(saved.screenQuality);
        if (m) {
          p.screenSize = m[1] as Prefs['screenSize'];
          p.screenFps = Number(m[2]) as Prefs['screenFps'];
        }
      }
      delete (p as any).screenQuality;
      if (!SKY_PICTURES.includes(p.skyPicture)) p.skyPicture = DEFAULTS.skyPicture;
      // Dec 2026: Lift at Quick became the default. Anyone still on the old default (Glide at
      // Normal) moves over once; a style someone picked on purpose stays.
      if (!localStorage.getItem('themoon:motion-v2')) {
        localStorage.setItem('themoon:motion-v2', '1');
        if (p.transition === 'glide' && p.transitionSpeed === 'normal') {
          p.transition = 'lift';
          p.transitionSpeed = 'quick';
          localStorage.setItem(KEY, JSON.stringify(p));
        }
      }
      // Dec 2026: the graphics card became the default in the Windows desktop app. Everyone there
      // moves over once (the old test setting was off for almost everyone).
      if (!localStorage.getItem('themoon:gpu-v2')) {
        localStorage.setItem('themoon:gpu-v2', '1');
        if (gpuByDefault() && !p.screenGpu) {
          p.screenGpu = true;
          localStorage.setItem(KEY, JSON.stringify(p));
        }
      }
      // the first dark theme was called "signal": it's Cinematic night now
      if ((p.theme as string) === 'signal') p.theme = 'night';
      return p;
    }
  } catch {
    /* storage unavailable */
  }
  // A new install already starts with today's defaults: the one-time moves above don't apply.
  try {
    localStorage.setItem('themoon:gpu-v2', '1');
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULTS };
}

export const usePrefs = create<Prefs>(() => load());

export function setPrefs(patch: Partial<Prefs> | ((p: Prefs) => Partial<Prefs>)) {
  usePrefs.setState((p) => (typeof patch === 'function' ? patch(p) : patch));
  try {
    localStorage.setItem(KEY, JSON.stringify(usePrefs.getState()));
  } catch {
    /* ignore */
  }
}

export const getPrefs = usePrefs.getState;

export function pushRecentEmoji(e: string) {
  setPrefs((p) => ({ recentEmoji: [e, ...p.recentEmoji.filter((x) => x !== e)].slice(0, 32) }));
}
