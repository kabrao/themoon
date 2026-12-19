// Shared helpers for the sky painters (same noise as client/src/lib/sky.ts).
export function makeNoise(seed = 1) {
  const p = new Uint8Array(512);
  const perm = [...Array(256).keys()];
  let s = (seed * 9301 + 49297) % 2147483647;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  const g = (h, x, y) => {
    switch (h & 7) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      case 3: return -x - y;
      case 4: return x;
      case 5: return -x;
      case 6: return y;
      default: return -y;
    }
  };
  const n2 = (x, y) => {
    const fx = Math.floor(x), fy = Math.floor(y);
    const X = fx & 255, Y = fy & 255;
    x -= fx; y -= fy;
    const u = fade(x), v = fade(y);
    const a = p[X] + Y, b = p[X + 1] + Y;
    return lerp(lerp(g(p[a], x, y), g(p[b], x - 1, y), u), lerp(g(p[a + 1], x, y - 1), g(p[b + 1], x - 1, y - 1), u), v);
  };
  const fbm = (x, y, o = 5) => {
    let t = 0, a = 0.5, f = 1;
    for (let i = 0; i < o; i++) { t += a * n2(x * f, y * f); f *= 2.03; a *= 0.5; }
    return t;
  };
  return { n2, fbm };
}
export function rng(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
