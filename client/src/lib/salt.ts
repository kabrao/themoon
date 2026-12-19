/**
 * "A pinch of salt": three small personality flavors that can be tried before one is picked.
 * Saved on the device in localStorage `themoon:salt` as words separated by spaces, and put on
 * <html data-salt="…"> so CSS can use [data-salt~='moonlight'].
 *  - moonlight: raised things catch the moon's light on their top edge, hover light comes from the moon's side
 *  - words:     the app speaks in nights ("Still up, Kabra?", "Last night", "Thursday night")
 *  - moments:   small answers when you send, react, point at a face or the moon
 */
export type Salt = 'moonlight' | 'words' | 'moments';
const KEY = 'themoon:salt';

export function salts(): Set<Salt> {
  try {
    return new Set((localStorage.getItem(KEY) ?? '').split(/[\s,]+/).filter(Boolean) as Salt[]);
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
