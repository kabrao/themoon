// Tonight's moon from real maps: NASA's LRO colour mosaic (as grey albedo) and LOLA elevation,
// both from NASA SVS's CGI Moon Kit (client/public/moon/CREDITS.md). Each pixel of the disc is
// turned into a point on the sphere, looked up in the maps and lit by tonight's sun, so the seas,
// rays and craters are the real ones and relief shows only where the light is low, as it does on
// the real moon. Until the maps arrive, callers keep the drawn moon from lib/sky.ts.

type RGB = [number, number, number];

/**
 * How each theme's moon is finished. The seas, craters and tonight's phase are the same real ones
 * in all of them; what changes is what it's made of.
 */
type Look = {
  /** colours for the light, from full shadow to the brightest rays: [how bright 0..1, colour] */
  ramp: [number, RGB][];
  /** how far apart the seas and the bright ground are (1 = as mapped) */
  contrast: number;
  /** relief lit softly from the top left whatever the phase, like a struck coin (0 = none) */
  emboss: number;
  /** how much darker the disc gets toward its edge, so it reads as a ball */
  limb: number;
  /** a thin line around the disc, so the bright side doesn't melt into a white page */
  outline: RGB | null;
  /** the side in shadow: its colour, how much the seas show in it, and how solid it is (0..1) */
  dark: RGB;
  darkSeas: number;
  darkAlpha: number;
};

export type MoonLook = 'night' | 'luxe' | 'simple' | 'simple-dark' | 'blackhole' | 'orbit' | 'moonhouse' | 'almanac';

const LOOKS: Record<MoonLook, Look> = {
  // Cinematic night: the moon as a long lens sees it, silver, with deep seas
  night: {
    ramp: [[0, [0, 0, 0]], [0.45, [98, 103, 114]], [0.8, [196, 199, 205]], [1, [250, 249, 245]]],
    contrast: 1.18,
    emboss: 0,
    limb: 0.12,
    outline: null,
    dark: [11, 13, 18],
    darkSeas: 0.9,
    darkAlpha: 0.55,
  },
  // Quiet luxury: struck in pale champagne gold, burnished on the high ground and dark in the seas
  luxe: {
    ramp: [[0, [20, 13, 6]], [0.3, [78, 62, 40]], [0.58, [158, 131, 88]], [0.82, [221, 200, 156]], [1, [253, 246, 228]]],
    contrast: 1.25,
    emboss: 0.5,
    limb: 0.3,
    outline: null,
    dark: [44, 36, 26],
    darkSeas: 0.7,
    darkAlpha: 0.85,
  },
  // Simple: printed in the theme's blue ink on white paper
  simple: {
    ramp: [[0, [33, 50, 94]], [0.35, [84, 107, 157]], [0.62, [156, 173, 207]], [0.86, [226, 232, 244]], [1, [255, 255, 255]]],
    contrast: 1.3,
    emboss: 0.12,
    limb: 0.14,
    outline: [92, 114, 162],
    dark: [43, 62, 108],
    darkSeas: 0.35,
    darkAlpha: 1,
  },
  // Simple dark: the same blue ink, on graphite. The seas are blue and the high ground nearly white
  'simple-dark': {
    ramp: [[0, [20, 26, 42]], [0.35, [70, 92, 142]], [0.62, [138, 160, 208]], [0.86, [212, 223, 245]], [1, [246, 249, 255]]],
    contrast: 1.3,
    emboss: 0.12,
    limb: 0.18,
    outline: null,
    dark: [34, 42, 64],
    darkSeas: 0.35,
    darkAlpha: 1,
  },
  // Black hole: lit by the disc, pearl over dusk-violet seas
  blackhole: {
    ramp: [[0, [6, 5, 8]], [0.3, [66, 58, 66]], [0.58, [150, 134, 132]], [0.82, [222, 204, 190]], [1, [255, 246, 234]]],
    contrast: 1.25,
    emboss: 0,
    limb: 0.26,
    outline: null,
    dark: [18, 15, 20],
    darkSeas: 0.8,
    darkAlpha: 0.9,
  },
  // From orbit: sharp and cool, as it looks with no air in the way
  orbit: {
    ramp: [[0, [0, 0, 0]], [0.45, [88, 104, 104]], [0.8, [190, 206, 203]], [1, [246, 252, 249]]],
    contrast: 1.35,
    emboss: 0,
    limb: 0.05,
    outline: null,
    dark: [10, 16, 17],
    darkSeas: 0.9,
    darkAlpha: 0.7,
  },
  // Moonhouse: the crescent's own stone, mauve in the shade and pale pink in the light
  moonhouse: {
    ramp: [[0, [12, 7, 16]], [0.32, [82, 62, 86]], [0.6, [160, 132, 158]], [0.84, [226, 200, 218]], [1, [255, 240, 248]]],
    contrast: 1.3,
    emboss: 0,
    limb: 0.22,
    outline: null,
    dark: [24, 16, 30],
    darkSeas: 0.8,
    darkAlpha: 0.85,
  },
  // Almanac: an engraving, dark green-black ink on paper
  almanac: {
    ramp: [[0, [26, 38, 32]], [0.35, [82, 98, 88]], [0.62, [150, 164, 152]], [0.86, [214, 221, 209]], [1, [238, 241, 232]]],
    contrast: 1.45,
    emboss: 0.3,
    limb: 0.2,
    outline: [62, 80, 70],
    dark: [38, 52, 45],
    darkSeas: 0.4,
    darkAlpha: 1,
  },
};

/** The look's colours as 256 steps, so shading a point is one lookup. */
function rampTable(ramp: Look['ramp']): Float32Array {
  const t = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let a = 0;
    while (a < ramp.length - 2 && v > ramp[a + 1][0]) a++;
    const [v0, c0] = ramp[a];
    const [v1, c1] = ramp[a + 1];
    const f = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
    for (let c = 0; c < 3; c++) t[i * 3 + c] = c0[c] + (c1[c] - c0[c]) * f;
  }
  return t;
}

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

/** The photo moon if the maps are already here, else null (no waiting). */
export function moonPhotoNow(S: number, phase: number, look: MoonLook = 'night'): string | null {
  if (!maps) return null;
  const step = Math.round(phase * 120) / 120;
  const key = `${S}:${step}:${look}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const url = render(maps, S, step, LOOKS[look]);
  if (url) cache.set(key, url);
  return url;
}

/** Loads the maps (once) and returns the photo moon, or null if they can't be loaded. */
export async function moonPhoto(S: number, phase: number, look?: MoonLook): Promise<string | null> {
  await loadMoonMaps();
  return moonPhotoNow(S, phase, look);
}

function render(M: Maps, S: number, step: number, look: Look): string | null {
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
  const lineAt = 1 - Math.max(3 / S, 0.03); // where the outline starts: about a pixel and a half in
  const table = rampTable(look.ramp);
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
    const relief = 0.25 + 0.75 * (1 - smooth(0.05, 0.6, mu0s));
    // slopes east and north from the elevation map
    const cosLat = Math.sqrt(X * X + Z * Z) || 1e-6;
    const cl = Math.max(0.15, cosLat);
    const de = ((sample(M.hgt, M.hw, M.hh, u + du, v) - sample(M.hgt, M.hw, M.hh, u - du, v)) * k) / cl;
    const dn = (sample(M.hgt, M.hw, M.hh, u, v - dv) - sample(M.hgt, M.hw, M.hh, u, v + dv)) * k;
    const he = de * relief;
    const hn = dn * relief;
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
    const alb = Math.min(1.35, Math.max(0.05, 0.8 + (g * norm * 0.8 - 0.8) * look.contrast));
    // slopes facing the top left are lit a little, slopes facing away darkened; it fades toward
    // the edge, where we look along the ground and slopes would only be noise
    const up = look.emboss ? 1 + look.emboss * Math.tanh((de - dn) * 0.9) * Z : 1;
    const rim = 1 - look.limb * Math.pow(1 - Z, 1.6);
    const b = Math.min(1, (alb * Math.min(1.25, light) * up * rim) / 1.06);
    const t = Math.round(b * 255) * 3;
    // the side in shadow: earthshine keeps a faint copy of the seas in it
    const es = (1 - lit) * (1 - look.darkSeas + look.darkSeas * alb);
    px[0] = Math.min(255, table[t] * lit + look.dark[0] * es);
    px[1] = Math.min(255, table[t + 1] * lit + look.dark[1] * es);
    px[2] = Math.min(255, table[t + 2] * lit + look.dark[2] * es);
    px[3] = lit + (1 - lit) * look.darkAlpha;
    if (look.outline) {
      const line = smooth(lineAt, 1, Math.sqrt(r2)) * lit;
      for (let c = 0; c < 3; c++) px[c] += (look.outline[c] - px[c]) * line;
    }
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
