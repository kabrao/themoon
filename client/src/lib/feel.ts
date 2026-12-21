/**
 * Home feels like home (Dec 2026): a warm, larger, lived-in home is the default. It mixes three
 * ideas that were first tried side by side:
 *  - lamp: a low warm light where you sit, creamier neutrals, everything a size larger
 *  - porch: your people sit under the name of the room they're in, big faces, what they're up to
 *  - the wall: photos friends posted lately, as prints beside Your spaces (Settings → Look and motion)
 * It's on <html data-feel="home">, so CSS can use [data-feel='home'].
 *
 * Internal off switch only (no setting): localStorage `themoon:home-feel` = `off` brings back the
 * old, calmer home exactly as it was (halos, smaller sizes), for comparing or if something breaks.
 */
const KEY = 'themoon:home-feel';

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

const on = read();

/** The warm, lived-in home is on (it is, unless this device turned it off). */
export const homeFeel = () => on;

export function startFeel() {
  if (on) document.documentElement.dataset.feel = 'home';
  else delete document.documentElement.dataset.feel;
  window.addEventListener('storage', (e) => e.key === KEY && location.reload());
}
