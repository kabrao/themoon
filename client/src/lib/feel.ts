/**
 * "Feels like home" concepts (Dec 2026), tried side by side before one becomes the default.
 * A device picks one with localStorage `themoon:home-feel` (`lamp`, `fridge` or `porch`), read once
 * at start and put on <html data-feel="…"> so CSS can use [data-feel='lamp']. Nothing saved = today's app.
 *  - lamp: same layout, but warm inside: a low lamplight pool, warmer neutrals, bigger everything
 */
export type Feel = 'lamp' | 'fridge' | 'porch';
const KEY = 'themoon:home-feel';
const ALL: Feel[] = ['lamp', 'fridge', 'porch'];

function read(): Feel | null {
  try {
    const v = localStorage.getItem(KEY);
    return v && (ALL as string[]).includes(v) ? (v as Feel) : null;
  } catch {
    return null;
  }
}

const current = read();

export const feel = () => current;
export const isFeel = (f: Feel) => current === f;

export function startFeel() {
  if (current) document.documentElement.dataset.feel = current;
  else delete document.documentElement.dataset.feel;
  window.addEventListener('storage', (e) => e.key === KEY && location.reload());
}
