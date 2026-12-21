/** temp merge version, rewritten below */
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
export const hasFeel = isFeel;

export function startFeel() {
  if (current) document.documentElement.dataset.feel = current;
  else delete document.documentElement.dataset.feel;
  window.addEventListener('storage', (e) => e.key === KEY && location.reload());
}
