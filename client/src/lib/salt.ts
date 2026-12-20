/**
 * "A pinch of salt": three small personality flavors that can be tried before one is picked.
 * kabra picked all three (Dec 19 2026), so all three are on unless the device saved its own list in
 * localStorage `themoon:salt` (words separated by spaces, "none" for none), and put on
 * <html data-salt="…"> so CSS can use [data-salt~='moonlight'].
 *  - moonlight: raised things catch the moon's light on their top edge, hover light comes from the moon's side
 *  - words:     the app speaks in nights ("Still up, Kabra?", "Last night", "Thursday night")
 *  - moments:   small answers when you send, react, point at a face or the moon
 */
export type Salt = 'moonlight' | 'words' | 'moments';
const KEY = 'themoon:salt';
const ALL: Salt[] = ['moonlight', 'words', 'moments'];

export function salts(): Set<Salt> {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === null) return new Set(ALL);
    return new Set(saved.split(/[\s,]+/).filter((w) => (ALL as string[]).includes(w)) as Salt[]);
  } catch {
    return new Set();
  }
}

export const hasSalt = (s: Salt) => salts().has(s);

export function startSalt() {
  const apply = () => {
    document.documentElement.dataset.salt = [...salts()].join(' ');
  };
  apply();
  window.addEventListener('storage', (e) => e.key === KEY && location.reload());
}
