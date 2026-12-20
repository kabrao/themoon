export interface EmojiEntry {
  u: string;
  n: string;
  sc: string[];
  tags: string[];
  skins?: string[];
}
export interface EmojiGroup {
  name: string;
  emojis: EmojiEntry[];
}

let loading: Promise<EmojiGroup[]> | null = null;
let loaded: EmojiGroup[] | null = null;
let shortcodes: Map<string, string> | null = null;

// The emoji list lives at a fixed address (/emoji.json), not in a versioned code file, so it still
// loads in a tab that was opened before a release. A failed load is tried again next time.
export function loadEmoji(): Promise<EmojiGroup[]> {
  loading ??= fetch('/emoji.json', { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error(`emoji list: ${r.status}`);
      return r.json();
    })
    .then((m: any) => {
      const raw = m.groups as { name: string; emojis: any[] }[];
      const all = raw.map((g) => ({
        name: g.name,
        emojis: g.emojis.map((e) => ({ u: e[0], n: e[1], sc: e[2], tags: e[3], skins: e[4] }) as EmojiEntry),
      }));
      // shortcodes keep every emoji (a message can still say :shaking_face:), but the picker and
      // suggestions leave out the ones this device can only draw as an empty box
      shortcodes = new Map();
      for (const g of all) for (const e of g.emojis) for (const s of e.sc) shortcodes.set(s, e.u);
      const missing = missingEmoji(all);
      loaded = all.map((g) => ({ ...g, emojis: g.emojis.filter((e) => !missing.has(e.u)) })).filter((g) => g.emojis.length);
      return loaded;
    })
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
}

export function emojiLoaded(): EmojiGroup[] | null {
  return loaded;
}

/** ":smile:" -> "😄" (only after loadEmoji resolved) */
export function shortcodeToEmoji(name: string): string | null {
  return shortcodes?.get(name) ?? null;
}

export function withSkin(e: EmojiEntry, tone: number): string {
  return tone > 0 && e.skins ? e.skins[tone - 1] : e.u;
}

export function searchEmoji(q: string, limit = 60): EmojiEntry[] {
  if (!loaded) return [];
  const query = q.toLowerCase().replace(/^:|:$/g, '');
  if (!query) return [];
  const starts: EmojiEntry[] = [];
  const contains: EmojiEntry[] = [];
  for (const g of loaded) {
    for (const e of g.emojis) {
      if (e.sc.some((s) => s.startsWith(query)) || e.n.startsWith(query)) starts.push(e);
      else if (e.n.includes(query) || e.sc.some((s) => s.includes(query)) || e.tags.some((t) => t.startsWith(query))) contains.push(e);
      if (starts.length >= limit) return starts;
    }
  }
  return [...starts, ...contains].slice(0, limit);
}

// ---- which emoji can this device draw? ----
// A color emoji font ignores the fill color, a missing glyph (the box with hex digits in it) follows
// it. So each emoji is drawn twice, in two colors: if the pixels differ, it's not really there. A
// ZWJ sequence the font doesn't know falls apart into two or more pictures, so it's also too wide.
// Flags are left alone. The answer is kept per browser and emoji list, so this runs once.
const MISSING_KEY = 'themoon:emoji-missing:v1';

function missingEmoji(groups: EmojiGroup[]): Set<string> {
  const list = groups.flatMap((g) => g.emojis.map((e) => e.u));
  const stamp = `${navigator.userAgent}|${list.length}|${list[list.length - 1] ?? ''}`;
  try {
    const saved = JSON.parse(localStorage.getItem(MISSING_KEY) ?? 'null');
    if (saved && saved.stamp === stamp && Array.isArray(saved.missing)) return new Set(saved.missing);
  } catch {
    /* fall through and measure again */
  }
  const out = new Set<string>();
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size * 2;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return out;
    ctx.font = `${size - 4}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif`;
    ctx.textBaseline = 'top';
    const draw = (u: string, color: string) => {
      ctx.clearRect(0, 0, size * 2, size);
      ctx.fillStyle = color;
      ctx.fillText(u, 0, 2);
      return ctx.getImageData(0, 0, size * 2, size).data;
    };
    const drawable = (u: string) => {
      const a = draw(u, '#ff0000');
      const b = draw(u, '#0000ff');
      let ink = false;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i + 3] !== b[i + 3] || a[i] !== b[i] || a[i + 2] !== b[i + 2]) return false;
        if (a[i + 3]) ink = true;
      }
      return ink;
    };
    // no color emoji font at all: don't hide everything, leave the list as it is
    if (!drawable('\u{1F600}')) return out;
    const one = ctx.measureText('\u{1F600}').width;
    for (const u of list) {
      // flags stay: Windows writes them as two letters ("MA"), which still reads, and phones draw them
      if (/^[\u{1F1E6}-\u{1F1FF}]{2}$|^\u{1F3F4}[\u{E0061}-\u{E007F}]+$/u.test(u)) continue;
      if (ctx.measureText(u).width > one * 1.4 || !drawable(u)) out.add(u);
    }
    localStorage.setItem(MISSING_KEY, JSON.stringify({ stamp, missing: [...out] }));
  } catch {
    /* if anything goes wrong, show the whole list */
  }
  return out;
}
