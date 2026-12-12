// The app's mark is tonight's real moon. Phase math based on a known new moon + the mean synodic month.
const SYNODIC = 29.530588853;
const KNOWN_NEW = Date.UTC(2000, 0, 6, 18, 14); // 2000-01-06 18:14 UTC

/** 0 = new, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter */
export function moonPhase(date = new Date()): number {
  const days = (date.getTime() - KNOWN_NEW) / 86_400_000;
  const p = (days / SYNODIC) % 1;
  return p < 0 ? p + 1 : p;
}

export function moonIllumination(phase: number): number {
  return (1 - Math.cos(phase * 2 * Math.PI)) / 2;
}

/** Days until the next full moon (0 while it's full). */
export function daysUntilFull(phase: number): number {
  return (((0.5 - phase) % 1) + 1) % 1 * SYNODIC;
}

/** Days until the next new moon. */
export function daysUntilNew(phase: number): number {
  return ((1 - phase) % 1) * SYNODIC;
}

export function moonPhaseName(phase: number): string {
  if (phase < 0.0339 || phase > 0.9661) return 'New moon';
  if (phase < 0.216) return 'Waxing crescent';
  if (phase < 0.284) return 'First quarter';
  if (phase < 0.466) return 'Waxing gibbous';
  if (phase < 0.534) return 'Full moon';
  if (phase < 0.716) return 'Waning gibbous';
  if (phase < 0.784) return 'Last quarter';
  return 'Waning crescent';
}

/**
 * SVG path for the lit part of a moon disc centered at (c, c) with radius r.
 * Northern-hemisphere view: waxing lit on the right.
 */
export function litPath(phase: number, c: number, r: number): string {
  const waxing = phase <= 0.5;
  // terminator ellipse x-radius: r at new/full, 0 at quarters
  const k = Math.cos(phase * 2 * Math.PI); // 1 new, 0 quarter, -1 full
  const rx = Math.abs(k) * r;
  const top = `${c} ${c - r}`;
  const bottom = `${c} ${c + r}`;
  // outer limb: right half when waxing, left half when waning
  const limbSweep = waxing ? 1 : 0;
  // terminator bulges toward the lit side when gibbous (k < 0), away when crescent (k > 0)
  const termSweep = waxing ? (k > 0 ? 0 : 1) : k > 0 ? 1 : 0;
  return `M ${top} A ${r} ${r} 0 0 ${limbSweep} ${bottom} A ${rx} ${r} 0 0 ${termSweep} ${top} Z`;
}

/** Inline SVG markup (used for the favicon). */
export function moonSvg(phase: number, size = 64): string {
  const c = size / 2;
  const r = size * 0.44;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<circle cx="${c}" cy="${c}" r="${r}" fill="#1a2236"/>
<path d="${litPath(phase, c, r)}" fill="#f3ecd2"/>
</svg>`;
}

export function setMoonFavicon() {
  const link = document.getElementById('favicon') as HTMLLinkElement | null;
  if (!link) return;
  link.href = 'data:image/svg+xml,' + encodeURIComponent(moonSvg(moonPhase()));
}
