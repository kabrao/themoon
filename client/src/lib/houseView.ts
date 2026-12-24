/** The Moonhouse picture's own size. Everything in its scene is placed in these units. */
export const HOUSE_W = 1672;
export const HOUSE_H = 941;
/** the lit windows: what you press to join */
export const HOUSE_DOOR = { x: 1390, y: 616 };

/**
 * Where the Moonhouse picture lies in a window of w by h: a point (x, y) of the picture is at
 * (x * s - ox, y * s - oy) on screen. It covers the window with the moon always whole; on a tall
 * phone the moon would be cut off, so there it's as wide as the screen, low down, under plain sky.
 */
export function houseView(w: number, h: number) {
  const cover = Math.max(w / HOUSE_W, h / HOUSE_H);
  if (w < 768 && h > w) {
    const s = Math.min(cover, (w * 0.94) / 570);
    return { s, ox: 1352 * s - w / 2, oy: HOUSE_H * s - h };
  }
  const s = cover;
  const spareX = HOUSE_W * s - w;
  const ox = Math.min(spareX, Math.max(0.824 * spareX, 1650 * s - w));
  return { s, ox, oy: 0.654 * (HOUSE_H * s - h) };
}
