/**
 * "Make it feel like home" (Dec 2026): concepts tried side by side before one becomes the default.
 * A device picks one with localStorage `themoon:home-feel` (`lamp`, `fridge` or `porch`); anything
 * else is today's home. Put on <html data-feel="…"> so CSS can use [data-feel='fridge'].
 *  - fridge: "the wall": home keeps a loose wall of what friends shared lately (photos, GIFs, a line
 *    someone pinned or everyone loved, what someone's listening to), like a fridge door at night.
 */
export type Feel = 'lamp' | 'fridge' | 'porch';
const KEY = 'themoon:home-feel';
const ALL: Feel[] = ['lamp', 'fridge', 'porch'];

export function feel(): Feel | null {
  try {
    const v = localStorage.getItem(KEY);
    return v && (ALL as string[]).includes(v) ? (v as Feel) : null;
  } catch {
    return null;
  }
}

export const hasFeel = (f: Feel) => feel() === f;

export function startFeel() {
  const f = feel();
  if (f) document.documentElement.dataset.feel = f;
  else delete document.documentElement.dataset.feel;
  window.addEventListener('storage', (e) => e.key === KEY && location.reload());
}
