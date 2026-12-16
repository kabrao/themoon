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
      loaded = raw.map((g) => ({
        name: g.name,
        emojis: g.emojis.map((e) => ({ u: e[0], n: e[1], sc: e[2], tags: e[3], skins: e[4] })),
      }));
      shortcodes = new Map();
      for (const g of loaded) for (const e of g.emojis) for (const s of e.sc) shortcodes.set(s, e.u);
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
