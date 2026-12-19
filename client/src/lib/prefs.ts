import { create } from 'zustand';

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
  screenQuality: '720p30' | '1080p30' | '1080p60' | '1440p30';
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
  /** look of the whole app: Cinematic night, Quiet luxury or Simple (see lib/theme.ts) */
  theme: 'night' | 'luxe' | 'simple';
  /** taps, panels and the soft notes when friends talk or come online */
  uiSounds: boolean;
  /** 0..1, for every sound the app makes */
  soundVolume: number;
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
  screenQuality: '1080p30',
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
};

const KEY = 'themoon:prefs';

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = { ...DEFAULTS, ...JSON.parse(raw) } as Prefs;
      // the first dark theme was called "signal": it's Cinematic night now
      if (p.theme !== 'luxe' && p.theme !== 'simple') p.theme = 'night';
      return p;
    }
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
