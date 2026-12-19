// Today's sky (client/src/lib/sky.ts paintNightSky) as it is now, for comparison: the same maths,
// painted at a quarter of the size and blown up, exactly like the app does.
import { makeNoise, rng, smooth } from '../noise.mjs';

export function paint(W, H, opts = {}) {
  const sc = opts.sc ?? 4;
  const N = makeNoise(3), N2 = makeNoise(8);
  const w = Math.ceil(W / sc), h = Math.ceil(H / sc);
  const lo = new Float32Array(w * h * 3);
  const mx = 0.14 * W, my = 0.2 * H;
  const P0 = [0.34 * W, 1.18 * H], P1 = [1.04 * W, -0.2 * H];
  const dx = P1[0] - P0[0], dy = P1[1] - P0[1], len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i * sc, y = j * sc, v = y / H, k = (j * w + i) * 3;
      const vv = Math.pow(v, 1.3);
      let r = 7 + 5 * vv, g = 10 + 7 * vv, b = 19 + 12 * vv;
      const md = Math.hypot((x - mx) / W, ((y - my) / W) * 1.15);
      const wash = Math.exp(-md * md * 3.2);
      r += 26 * wash; g += 24 * wash; b += 22 * wash;
      const px = x - P0[0], py = y - P0[1];
      const t = (px * ux + py * uy) / len, dist = (px * -uy + py * ux) / W;
      const wid = 0.085 + 0.03 * N.fbm(t * 3, 1.7, 3);
      const core = Math.exp(-Math.pow(dist / wid, 2));
      if (core > 0.004) {
        const cloud = 0.5 + 0.6 * N.fbm((x / W) * 4, (y / W) * 4, 6);
        const lane = smooth(0, 0.18, Math.abs(N2.fbm((x / W) * 5 + 2, (y / W) * 5, 5) + dist * 2.2));
        const along = 0.45 + 0.55 * Math.exp(-Math.pow((t - 0.55) / 0.32, 2));
        const dens = core * Math.max(0, cloud) * along * (0.35 + 0.65 * lane) * 1.35;
        const inner = Math.exp(-Math.pow(dist / (wid * 0.45), 2)) * along;
        const warm = Math.min(1, inner * 1.1);
        r += dens * (16 + 22 * warm); g += dens * (19 + 16 * warm); b += dens * (28 + 6 * warm);
        const neb = Math.max(0, N.fbm((x / W) * 2.5 + 9, (y / W) * 2.5, 4) + 0.05) * core * along;
        r += neb * 16; g += neb * 6; b += neb * 10;
      }
      const air = Math.pow(v, 6);
      lo[k] = r + 6 * air; lo[k + 1] = g + 8 * air; lo[k + 2] = b + 12 * air;
    }
  // blow it up (bilinear), like drawImage does
  const f = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const fx = Math.min(w - 1.001, x / sc), fy = Math.min(h - 1.001, y / sc);
      const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
      for (let c = 0; c < 3; c++) {
        const a = lo[(iy * w + ix) * 3 + c], b = lo[(iy * w + ix + 1) * 3 + c];
        const cc = lo[((iy + 1) * w + ix) * 3 + c], d = lo[((iy + 1) * w + ix + 1) * 3 + c];
        f[(y * W + x) * 3 + c] = (a * (1 - ax) + b * ax) * (1 - ay) + (cc * (1 - ax) + d * ax) * ay;
      }
    }
  // stars, as soft discs
  const R = rng(19);
  const cols = [[255, 246, 232], [222, 232, 255], [255, 228, 205], [236, 242, 255], [210, 222, 255]];
  const star = (x, y, s, a) => {
    const col = cols[Math.floor(R() * cols.length)];
    const rad = s > 1.3 ? s * 5 : s + 1;
    for (let yy = Math.floor(y - rad); yy <= Math.ceil(y + rad); yy++)
      for (let xx = Math.floor(x - rad); xx <= Math.ceil(x + rad); xx++) {
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const d = Math.hypot(xx - x, yy - y);
        let k = Math.max(0, Math.min(1, s + 0.5 - d)) * a;
        if (s > 1.3) k += Math.max(0, 1 - d / (s * 5)) * a * 0.35;
        const o = (yy * W + xx) * 3;
        for (let c = 0; c < 3; c++) f[o + c] += (col[c] - f[o + c]) * Math.min(1, k);
      }
  };
  const n = Math.round((W * H) / 700);
  for (let i = 0; i < n; i++) {
    const x = R() * W, y = R() * H, q = R();
    star(x, y, q < 0.015 ? 1.4 + R() * 0.5 : q < 0.12 ? 0.8 + R() * 0.3 : 0.45 + R() * 0.3, q < 0.015 ? 0.85 : 0.18 + R() * 0.42);
  }
  for (let i = 0; i < n * 2.2; i++) {
    const t = R(), o = (R() + R() + R() - 1.5) * 0.09 * W;
    const x = P0[0] + dx * t - uy * o, y = P0[1] + dy * t + ux * o;
    if (x < 0 || y < 0 || x > W || y > H) continue;
    star(x, y, 0.35 + R() * 0.35, 0.12 + R() * 0.35);
  }
  return f;
}
