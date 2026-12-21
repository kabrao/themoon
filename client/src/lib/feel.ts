/**
 * "Make it feel like home" (Dec 2026): concepts that can be tried side by side before one becomes
 * the default. A device picks one in localStorage `themoon:home-feel` (`porch`, …), read like
 * lib/salt.ts and put on <html data-feel="…">. Nothing saved = today's app exactly.
 *  - porch: your people are the heart of home. Friends sit together under the room they're in,
 *    with big faces, their own time, what they're up to, and a warm light on the ones who are around.
 */
export type Feel = 'porch' | 'lamp' | 'fridge';
const KEY = 'themoon:home-feel';
const ALL: Feel[] = ['porch', 'lamp', 'fridge'];

export function homeFeel(): Feel | null {
  try {
    const v = localStorage.getItem(KEY)?.trim() as Feel | undefined;
    return v && ALL.includes(v) ? v : null;
  } catch {
    return null;
  }
}

export const hasFeel = (f: Feel) => homeFeel() === f;

export function startFeel() {
  const f = homeFeel();
  if (f) document.documentElement.dataset.feel = f;
  else delete document.documentElement.dataset.feel;
  window.addEventListener('storage', (e) => e.key === KEY && location.reload());
}
