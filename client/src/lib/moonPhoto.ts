// Tonight's moon from real maps: NASA's LRO colour mosaic (as grey albedo) and LOLA elevation,
// both from NASA SVS's CGI Moon Kit (client/public/moon/CREDITS.md). Each pixel of the disc is
// turned into a point on the sphere, looked up in the maps and lit by tonight's sun, so the seas,
// rays and craters are the real ones and relief shows only where the light is low, as it does on
// the real moon. Until the maps arrive, callers keep the drawn moon from lib/sky.ts.

type Maps = { alb: Uint8ClampedArray; aw: number; ah: number; hgt: Uint8ClampedArray; hw: number; hh: number; mean: number };

let maps: Maps | null = null;
let loading: Promise<Maps | null> | null = null;
const cache = new Map<string, string>();

function grey(src: string): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth;
      cv.height = img.naturalHeight;
      const c = cv.getContext('2d', { willReadFrequently: true });
      if (!c) return reject(new Error('no canvas'));
      c.drawImage(img, 0, 0);
      const rgba = c.getImageData(0, 0, cv.width, cv.height).data;
      const data = new Uint8ClampedArray(cv.width * cv.height);
      for (let i = 0, j = 0; j < data.length; i += 4, j++) data[j] = rgba[i];
      resolve({ data, w: cv.width, h: cv.height });
    };
    img.onerror = () => reject(new Error('moon map failed: ' + src));
    img.src = src;
  });
}

export function loadMoonMaps(): Promise<Maps | null> {
  if (maps) return Promise.resolve(maps);
  if (!loading) {
    loading = Promise.all([grey('/moon/albedo.webp'), grey('/moon/height.webp')])
      .then(([a, h]) => {
        // mean albedo of the near side, so brightness is set by the real map, not a guess
        let sum = 0;
        let n = 0;
        for (let y = Math.floor(a.h * 0.25); y < a.h * 0.75; y += 4)
          for (let x = Math.floor(a.w * 0.25); x < a.w * 0.75; x += 4) {
            sum += a.data[y * a.w + x];
            n++;
          }
        maps = { alb: a.data, aw: a.w, ah: a.h, hgt: h.data, hw: h.w, hh: h.h, mean: sum / n / 255 };
        return maps;
      })
      .catch(() => null);
  }
  return loading;
}

/** Bilinear lookup in an equirectangular map; u wraps, v clamps. Returns 0..1. */
function sample(d: Uint8ClampedArray, w: number, h: number, u: number, v: number): number {
  const fx = (((u % 1) + 1) % 1) * w - 0.5;
  const fy = Math.min(h - 1, Math.max(0, v * h - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const xa = ((x0 % w) + w) % w;
  const xb = (xa + 1) % w;
  const yb = Math.min(h - 1, y0 + 1);
  const r0 = d[y0 * w + xa] + (d[y0 * w + xb] - d[y0 * w + xa]) * tx;
  const r1 = d[yb * w + xa] + (d[yb * w + xb] - d[yb * w + xa]) * tx;
  return (r0 + (r1 - r0) * ty) / 255;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The photo moon if the maps are already here, else null (no waiting). Same arguments as moonImage. */
export function moonPhotoNow(S: number, phase: number, tint: [number, number, number] = [236, 234, 226]): string | null {
  if (!maps) return null;
  const step = Math.round(phase * 120) / 120;
  const key = `${S}:${step}:${tint.join(',')}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const url = render(maps, S, step, tint);
  if (url) cache.set(key, url);
  return url;
}

/** Loads the maps (once) and returns the photo moon, or null if they can't be loaded. */
export async function moonPhoto(S: number, phase: number, tint?: [number, number, number]): Promise<string | null> {
  await loadMoonMaps();
  return moonPhotoNow(S, phase, tint);
}

function render(M: Maps, S: number, step: number, tint: [number, number, number]): string | null {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  if (!c) return null;
  const img = c.createImageData(S, S);
  const d = img.data;
  // Each pixel averages n x n points. One point per pixel skips most of the map on a small moon,
  // and what it happens to land on shows as noise.
  const n = Math.min(4, Math.max(2, Math.round(380 / S)));
  const N = S * n;
  // the sun: 0 new, 0.25 first quarter (lit on the right, as seen from the north), 0.5 full
  const ph = ((180 - step * 360) * Math.PI) / 180;
  const Lx = Math.sin(ph);
  const Lz = Math.cos(ph);
  const TAU = Math.PI * 2;
  // The step used to read slopes: one pixel of the elevation map, or of the moon where that's
  // bigger, so a small moon shows broad relief instead of slopes finer than it can draw.
  const du = Math.max(1 / M.hw, 1 / (Math.PI * S));
  const dv = du * 2;
  const k = 0.0045 / du; // elevation map units -> slope; tuned so mountains at the terminator read
  const w = 0.62; // how much of the light follows Lommel-Seeliger (flat full moon) vs Lambert
  const norm = 1 / Math.max(0.2, M.mean);
  const px = [0, 0, 0, 0]; // the point just shaded: red, green, blue (0..255) and alpha (0..1)

  const shade = (x: number, y: number, r2: number) => {
    const X = x;
    const Y = -y;
    const Z = Math.sqrt(Math.max(0, 1 - r2));
    const lon = Math.atan2(X, Z);
    const lat = Math.asin(Math.max(-1, Math.min(1, Y)));
    const u = 0.5 + lon / TAU;
    const v = 0.5 - lat / Math.PI;
    const g = sample(M.alb, M.aw, M.ah, u, v);
    const mu0s = X * Lx + Z * Lz; // the smooth sphere, for a clean shadow line
    // relief reads near the shadow line; under a high sun, rims cast almost no shadow
    const relief = k * (0.25 + 0.75 * (1 - smooth(0.05, 0.6, mu0s)));
    // slopes east and north from the elevation map
    const cosLat = Math.sqrt(X * X + Z * Z) || 1e-6;
    const cl = Math.max(0.15, cosLat);
    const he = ((sample(M.hgt, M.hw, M.hh, u + du, v) - sample(M.hgt, M.hw, M.hh, u - du, v)) * relief) / cl;
    const hn = (sample(M.hgt, M.hw, M.hh, u, v - dv) - sample(M.hgt, M.hw, M.hh, u, v + dv)) * relief;
    const sl = X / cosLat;
    const cn = Z / cosLat;
    const sa = Y;
    // east = (cos lon, 0, -sin lon); north = (-sin lat sin lon, cos lat, -sin lat cos lon)
    const bz = he * sl + hn * sa * cn;
    // Near the edge we look along the ground, so even a gentle slope could tip past facing us. No
    // ground we can see faces away, and it came out as black specks. Ease the slope off as it
    // gets close, so every point keeps facing us (nz stays above 0).
    const ease = bz < 0 ? Z / (Z - bz + 1e-6) : 1;
    let nx = X + (hn * sa * sl - he * cn) * ease;
    let ny = Y - hn * cosLat * ease;
    let nz = Z + bz * ease;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const mu0 = Math.max(0, nx * Lx + nz * Lz);
    const mu = Math.max(0.02, nz);
    // high ground catches the sun a little past the shadow line, low ground loses it a little
    // before, so the line is ragged like the real one instead of a ruler-straight cut
    const hh = sample(M.hgt, M.hw, M.hh, u, v) - 0.5;
    const lit = smooth(-0.03, 0.09, mu0s + hh * 0.22);
    const light = ((w * (2 * mu0)) / (mu0 + mu) + (1 - w) * mu0) * lit;
    const alb = Math.min(1.35, g * norm * 0.8);
    const b = alb * Math.min(1.25, light);
    // earthshine: the dark side keeps a faint blue-grey copy of the seas
    const es = (1 - lit) * alb * 0.075;
    px[0] = Math.min(255, tint[0] * b + es * 150);
    px[1] = Math.min(255, tint[1] * b + es * 165);
    px[2] = Math.min(255, tint[2] * b + es * 200);
    px[3] = lit + (1 - lit) * 0.55;
  };

  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      let R = 0;
      let G = 0;
      let B = 0;
      let A = 0;
      for (let q = 0; q < n; q++)
        for (let p = 0; p < n; p++) {
          const x = ((i * n + p + 0.5) / N) * 2 - 1;
          const y = ((j * n + q + 0.5) / N) * 2 - 1;
          const r2 = x * x + y * y;
          if (r2 >= 1) continue; // off the disc: averaging in nothing is what smooths the edge
          shade(x, y, r2);
          // weigh colour by alpha, so see-through points don't darken their neighbours
          R += px[0] * px[3];
          G += px[1] * px[3];
          B += px[2] * px[3];
          A += px[3];
        }
      if (!A) continue;
      const o = (j * S + i) * 4;
      d[o] = R / A;
      d[o + 1] = G / A;
      d[o + 2] = B / A;
      d[o + 3] = (255 * A) / (n * n);
    }
  c.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}
