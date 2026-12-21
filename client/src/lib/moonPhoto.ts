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

/**
 * Small moons are painted several times bigger and averaged down. One sample per pixel lands on
 * single crater walls, which left black specks and a jagged edge on a normal (1x) monitor.
 */
function render(M: Maps, out: number, step: number, tint: [number, number, number]): string | null {
  const n = Math.max(1, Math.min(6, Math.ceil(900 / out)));
  const S = out * n;
  const d = new Float32Array(S * S * 4);
  // the sun: 0 new, 0.25 first quarter (lit on the right, as seen from the north), 0.5 full
  const ph = ((180 - step * 360) * Math.PI) / 180;
  const Lx = Math.sin(ph);
  const Lz = Math.cos(ph);
  const TAU = Math.PI * 2;
  // relief strength and the step used to read slopes: about one map pixel of the elevation map
  const du = 1 / M.hw;
  const dv = 1 / M.hh;
  const k = 0.008 * M.hw; // elevation map units -> slope; tuned so mountains at the terminator read
  const w = 0.62; // how much of the light follows Lommel-Seeliger (flat full moon) vs Lambert
  const norm = 1 / Math.max(0.2, M.mean);
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const x = ((i + 0.5) / S) * 2 - 1;
      const y = ((j + 0.5) / S) * 2 - 1;
      const r2 = x * x + y * y;
      const o = (j * S + i) * 4;
      const edge = Math.min(1, Math.max(0, ((1 - Math.sqrt(r2)) * S) / 2 + 0.5));
      if (edge <= 0) {
        d[o + 3] = 0;
        continue;
      }
      const X = x;
      const Y = -y;
      const Z = Math.sqrt(Math.max(0, 1 - r2));
      const lon = Math.atan2(X, Z);
      const lat = Math.asin(Math.max(-1, Math.min(1, Y)));
      const u = 0.5 + lon / TAU;
      const v = 0.5 - lat / Math.PI;
      const g = sample(M.alb, M.aw, M.ah, u, v);
      // slopes east and north from the elevation map
      const cl = Math.max(0.15, Math.cos(lat));
      const he = (sample(M.hgt, M.hw, M.hh, u + du, v) - sample(M.hgt, M.hw, M.hh, u - du, v)) * k / cl;
      const hn = (sample(M.hgt, M.hw, M.hh, u, v - dv) - sample(M.hgt, M.hw, M.hh, u, v + dv)) * k;
      const sl = Math.sin(lon);
      const cn = Math.cos(lon);
      const sa = Math.sin(lat);
      // east = (cos lon, 0, -sin lon); north = (-sin lat sin lon, cos lat, -sin lat cos lon)
      let nx = X - he * cn + hn * sa * sl;
      let ny = Y - hn * Math.cos(lat);
      let nz = Z + he * sl + hn * sa * cn;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const mu0 = Math.max(0, nx * Lx + nz * Lz);
      const mu = Math.max(0.02, nz);
      const mu0s = X * Lx + Z * Lz; // the smooth sphere, for a clean shadow line
      // high ground catches the sun a little past the shadow line, low ground loses it a little
      // before, so the line is ragged like the real one instead of a ruler-straight cut
      const hh = sample(M.hgt, M.hw, M.hh, u, v) - 0.5;
      const lit = smooth(-0.03, 0.09, mu0s + hh * 0.22);
      const light = (w * (2 * mu0) / (mu0 + mu) + (1 - w) * mu0) * lit;
      const alb = Math.min(1.35, g * norm * 0.8);
      const b = alb * Math.min(1.25, light);
      // earthshine: the dark side keeps a faint blue-grey copy of the seas
      const es = (1 - lit) * alb * 0.075;
      d[o] = Math.min(255, tint[0] * b + es * 150);
      d[o + 1] = Math.min(255, tint[1] * b + es * 165);
      d[o + 2] = Math.min(255, tint[2] * b + es * 200);
      d[o + 3] = 255 * edge * (lit + (1 - lit) * 0.55);
    }
  const cv = document.createElement('canvas');
  cv.width = cv.height = out;
  const c = cv.getContext('2d');
  if (!c) return null;
  const img = c.createImageData(out, out);
  for (let j = 0; j < out; j++)
    for (let i = 0; i < out; i++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const o = ((j * n + y) * S + i * n + x) * 4;
          const w = d[o + 3];
          r += d[o] * w;
          g += d[o + 1] * w;
          b += d[o + 2] * w;
          a += w;
        }
      const o = (j * out + i) * 4;
      if (!a) continue;
      img.data[o] = r / a;
      img.data[o + 1] = g / a;
      img.data[o + 2] = b / a;
      img.data[o + 3] = a / (n * n);
    }
  c.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}
