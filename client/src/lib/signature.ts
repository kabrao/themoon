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

/** Gold is kept for the one key action, so names never land on gold, amber or yellow. */
const GOLD_FROM = 25;
const GOLD_TO = 75;

/**
 * 0..359. Spread with the golden angle so friends with close ids still look different, then
 * the whole wheel is squeezed evenly onto the hues outside the gold band, so no band of color
 * gets a double share.
 */
export function signatureHue(id: string | null | undefined): number {
  if (!id) return 220;
  const spread = (hash(id) * 137.508) % 360;
  const h = (spread * (360 - (GOLD_TO - GOLD_FROM))) / 360;
  return Math.round(h < GOLD_FROM ? h : h + (GOLD_TO - GOLD_FROM)) % 360;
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
