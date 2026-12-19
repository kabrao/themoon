/**
 * Impact frames: for a split second the picture turns into a few held, stark drawings, the way an
 * anime cuts to the hit. Three looks to choose from (localStorage themoon:impact-frame until one is
 * picked for good):
 * - ink: black and white, flipping negative → positive → negative, then back to normal
 * - colour: the same in two tones of what you hit, flipping between them
 * - flash: blown out to white, then crushed to dark, then a negative, then back
 * Each drawing is held (no easing between them), about 70 ms each, and nothing stays behind.
 */

export type FrameLook = 'ink' | 'colour' | 'flash' | 'none';

export function frameLook(): FrameLook {
  const v = localStorage.getItem('themoon:impact-frame');
  return v === 'colour' || v === 'flash' || v === 'none' ? v : 'ink';
}

/** The hue (degrees) of a CSS colour, to tint the colour look. */
function hueOf(colour: string) {
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return 40;
  c.fillStyle = colour;
  const hex = c.fillStyle as string;
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return 40;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 40;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

export function frames(look: FrameLook, colour = '#e4e7ee'): Keyframe[] {
  const ink = 'grayscale(1) contrast(9)';
  if (look === 'colour') {
    // sepia sits near 40°, so turn it round to the colour's hue
    const tint = `grayscale(1) contrast(7) sepia(1) hue-rotate(${Math.round(hueOf(colour) - 40)}deg) saturate(5)`;
    return [
      { filter: tint, offset: 0 },
      { filter: `${tint} invert(1)`, offset: 0.3 },
      { filter: tint, offset: 0.6 },
      { filter: 'none', offset: 0.85 },
      { filter: 'none', offset: 1 },
    ];
  }
  if (look === 'flash') {
    return [
      { filter: 'grayscale(1) brightness(3.2) contrast(1.8)', offset: 0 },
      { filter: 'grayscale(1) brightness(0.3) contrast(3)', offset: 0.28 },
      { filter: `${ink} invert(1)`, offset: 0.56 },
      { filter: 'none', offset: 0.84 },
      { filter: 'none', offset: 1 },
    ];
  }
  return [
    { filter: `${ink} invert(1)`, offset: 0 },
    { filter: ink, offset: 0.3 },
    { filter: `${ink} invert(1)`, offset: 0.6 },
    { filter: 'none', offset: 0.85 },
    { filter: 'none', offset: 1 },
  ];
}

/** Held drawings, never eased: each one stays put until the next. */
export const FRAME_TIMING: KeyframeAnimationOptions = { duration: 260, easing: 'steps(1, end)' };
