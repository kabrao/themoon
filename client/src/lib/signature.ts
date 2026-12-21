// Every person gets a signature: a hue and a musical note, both worked out from their id.
// The same person always looks and sounds the same, on every device, so after a while you
// can tell who's talking from the color of their ring or the note of their ping.

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Gold is kept for the one key action, so names never land on gold, amber or yellow. The hues are
 * OKLCH, the same as the names' color (styles.css, --sig-l/--sig-c): gold is 86 in Cinematic night,
 * 85 in Quiet luxury and 63 in Simple, so every name stays at least 26° from the first two and 15°
 * from Simple's darker amber, while leaving room for friends to sit ~22-24° apart.
 */
const GOLD_FROM = 48;
const GOLD_TO = 112;

/**
 * 0..359. Spread with the golden angle so friends with close ids still look different, then
 * the whole wheel is squeezed evenly onto the hues outside the gold band, so no band of color
 * gets a double share.
 */
const SPAN = 360 - (GOLD_TO - GOLD_FROM);
/** A hash lands anywhere, so with ten friends two of them often share a color. Worked in the
 * 0..SPAN line (the wheel with the gold band cut out) so distances are fair. */
function rawSpot(id: string): number {
  return ((hash(id) * 137.508) % 360) * (SPAN / 360);
}
const toHue = (spot: number) => Math.round(spot < GOLD_FROM ? spot : spot + (GOLD_TO - GOLD_FROM)) % 360;

const placed = new Map<string, number>();
let placedKey = '';

/**
 * Everyone this device knows (friends, people in your spaces) gets a hue at least ~24° from the
 * others. People are placed oldest account first (ids grow with time), each at their own hash spot
 * or the nearest free one, so a person keeps their color when someone new turns up, and the same
 * group of friends sees the same colors on every device.
 */
export function placeSignatures(ids: string[]): void {
  const sorted = [...new Set(ids)].sort((a, b) => (a.length - b.length) || (a < b ? -1 : a > b ? 1 : 0));
  const key = sorted.join(',');
  if (key === placedKey) return;
  placedKey = key;
  placed.clear();
  const gap = Math.min(24, (SPAN / Math.max(1, sorted.length)) * 0.8);
  const taken: number[] = [];
  const dist = (a: number, b: number) => {
    const d = Math.abs(a - b) % SPAN;
    return Math.min(d, SPAN - d);
  };
  for (const id of sorted) {
    const base = rawSpot(id);
    let best = base;
    let bestScore = -1;
    // look outwards from the person's own spot, nearest first
    for (let step = 0; step <= SPAN / 2; step += 2) {
      for (const cand of step ? [base + step, base - step] : [base]) {
        const c = ((cand % SPAN) + SPAN) % SPAN;
        const room = taken.length ? Math.min(...taken.map((t) => dist(t, c))) : SPAN;
        if (room >= gap) {
          best = c;
          bestScore = Infinity;
          break;
        }
        if (room > bestScore) {
          bestScore = room;
          best = c;
        }
      }
      if (bestScore === Infinity) break;
    }
    taken.push(best);
    placed.set(id, toHue(best));
  }
}

export function signatureHue(id: string | null | undefined): number {
  if (!id) return 220;
  return placed.get(id) ?? toHue(rawSpot(id));
}

/** Index into the pentatonic scale used by sounds.ts (0..9). */
export function signatureNote(id: string | null | undefined): number {
  if (!id) return 4;
  return (hash(id) >>> 8) % 10;
}

/** Style for elements with the `sig` classes: sets the person's hue. */
export function sigStyle(id: string | null | undefined, extra?: React.CSSProperties): React.CSSProperties {
  return { ['--h']: signatureHue(id), ...extra } as React.CSSProperties;
}
