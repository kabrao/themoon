// Procedural pictures of the real night: tonight's moon (shaded, with maria and craters) and the
// Cinematic night sky (a faint Milky Way, stars and moonlight). Both are drawn once and cached.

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
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const g = (h: number, x: number, y: number) => {
    switch (h & 7) {
      case 0:
        return x + y;
      case 1:
        return -x + y;
      case 2:
        return x - y;
      case 3:
        return -x - y;
      case 4:
        return x;
      case 5:
        return -x;
      case 6:
        return y;
      default:
        return -y;
    }
  };
  const n2 = (x: number, y: number) => {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const X = fx & 255;
    const Y = fy & 255;
    x -= fx;
    y -= fy;
    const u = fade(x);
    const v = fade(y);
    const a = p[X] + Y;
    const b = p[X + 1] + Y;
    return lerp(lerp(g(p[a], x, y), g(p[b], x - 1, y), u), lerp(g(p[a + 1], x, y - 1), g(p[b + 1], x - 1, y - 1), u), v);
  };
  const fbm = (x: number, y: number, o = 5) => {
    let t = 0;
    let a = 0.5;
    let f = 1;
    for (let i = 0; i < o; i++) {
      t += a * n2(x * f, y * f);
      f *= 2.03;
      a *= 0.5;
    }
    return t;
  };
  return { n2, fbm };
}

export function rng(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ the moon

const MARIA: [number, number, number, number, number][] = [
  [-0.36, -0.3, 0.3, 0.22, 0.7],
  [-0.58, 0.02, 0.26, 0.48, 0.55],
  [0.06, -0.3, 0.15, 0.14, 0.7],
  [0.28, -0.06, 0.22, 0.17, 0.7],
  [0.58, -0.3, 0.12, 0.1, 0.55],
  [0.42, 0.3, 0.14, 0.16, 0.55],
  [-0.14, 0.38, 0.2, 0.12, 0.5],
  [0.14, 0.22, 0.1, 0.1, 0.45],
  [-0.24, 0.02, 0.14, 0.16, 0.45],
  [-0.05, -0.08, 0.08, 0.08, 0.4],
];

const moonCache = new Map<string, string>();

/**
 * Tonight's moon as a picture (a data URL), S pixels across. phase is 0..1 (0 new, 0.25 first
 * quarter, 0.5 full). The dark side keeps a faint earthshine and is half see-through, so it sits
 * in the sky instead of punching a hole in it.
 */
export function moonImage(S: number, phase: number, tint: [number, number, number] = [236, 234, 226]): string {
  // a few steps per cycle is plenty: the picture only changes visibly every few hours
  const step = Math.round(phase * 120) / 120;
  const key = `${S}:${step}:${tint.join(',')}`;
  const hit = moonCache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  if (!c) return '';
  const img = c.createImageData(S, S);
  const d = img.data;
  const N = makeNoise(11);
  const R = rng(5);
  const craters: [number, number, number][] = [];
  for (let i = 0; i < 45; i++) {
    const a = R() * 6.283;
    const r = Math.sqrt(R()) * 0.95;
    craters.push([Math.cos(a) * r, Math.sin(a) * r, 0.01 + Math.pow(R(), 4) * 0.06]);
  }
  craters.push([-0.12, 0.66, 0.05]); // Tycho
  const ph = ((180 - step * 360) * Math.PI) / 180;
  const L = [Math.sin(ph), 0, Math.cos(ph)];
  const height = (x: number, y: number) => {
    let h = N.fbm(x * 6 + 3, y * 6 + 7, 4) * 0.05;
    for (const [cx, cy, cr] of craters) {
      const dd = Math.hypot(x - cx, y - cy) / cr;
      if (dd < 1.4) h += dd < 1 ? -(1 - dd * dd) * cr * 0.9 : Math.max(0, 1 - (dd - 1) / 0.4) * cr * 0.5;
    }
    return h;
  };
  for (let j = 0; j < S; j++)
    for (let i = 0; i < S; i++) {
      const x = ((i + 0.5) / S) * 2 - 1;
      const y = ((j + 0.5) / S) * 2 - 1;
      const r2 = x * x + y * y;
      const k = (j * S + i) * 4;
      const edge = Math.min(1, Math.max(0, ((1 - Math.sqrt(r2)) * S) / 2 + 0.5));
      if (edge <= 0) {
        d[k + 3] = 0;
        continue;
      }
      const z = Math.sqrt(Math.max(0, 1 - r2));
      let m = 0;
      for (const [mx, my, rx, ry, st] of MARIA) {
        const e = Math.hypot((x - mx) / rx, (y - my) / ry) + N.fbm(x * 5, y * 5, 3) * 0.55;
        m += st * (1 - smooth(0.55, 1.1, e));
      }
      m = Math.min(1, m);
      let alb = 0.86 + N.fbm(x * 9, y * 9, 5) * 0.16 - m * 0.34;
      const ty = Math.hypot(x + 0.12, y - 0.66);
      alb += Math.max(0, 0.14 - ty * 0.5) * 1.4;
      const e = 0.012;
      const hx = (height(x + e, y) - height(x - e, y)) / (2 * e);
      const hy = (height(x, y + e) - height(x, y - e)) / (2 * e);
      const mu0s = x * L[0] + z * L[2];
      // relief only reads near the terminator: where the sun is high, crater rims cast almost no
      // shadow, so the real moon looks flat and patchy there, not bubbly
      const relief = 0.9 * (0.12 + 0.88 * (1 - smooth(0.02, 0.55, mu0s)));
      const nx = x - hx * relief * z;
      const ny = y - hy * relief * z;
      const nl = Math.hypot(nx, ny, z);
      const mu0 = (nx * L[0] + ny * L[1] + z * L[2]) / nl;
      const lit = smooth(-0.03, 0.05, mu0s);
      const ls = (Math.max(0, mu0) / (Math.max(0, mu0) + z + 0.05)) * 2;
      const b = alb * (0.32 + 0.9 * Math.min(1.1, ls)) * lit;
      const limb = 0.82 + 0.18 * Math.pow(z, 0.4);
      d[k] = Math.min(255, tint[0] * b * limb + (1 - lit) * alb * 34);
      d[k + 1] = Math.min(255, tint[1] * b * limb + (1 - lit) * alb * 38);
      d[k + 2] = Math.min(255, tint[2] * b * limb + (1 - lit) * alb * 50);
      d[k + 3] = 255 * edge * (lit + (1 - lit) * 0.5);
    }
  c.putImageData(img, 0, 0);
  const url = cv.toDataURL('image/png');
  moonCache.set(key, url);
  return url;
}

// ------------------------------------------------------------------ the Cinematic night sky

/**
 * Paints the night sky into a canvas of W x H css pixels: deep blue-black, a faint Milky Way from
 * the lower middle to the top right, fine stars (more of them in the band), and a silver moonlight
 * wash around (mx, my), the moon. The top `clear` pixels stay plain, so the tab strip's open tab
 * melts into the sky with no seam.
 */
export function paintNightSky(cv: HTMLCanvasElement, W: number, H: number, mx: number, my: number, clear: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  const c = cv.getContext('2d');
  if (!c) return;
  const N = makeNoise(3);
  const N2 = makeNoise(8);
  const sc = 4;
  const w = Math.ceil(W / sc);
  const h = Math.ceil(H / sc);
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const oc = off.getContext('2d');
  if (!oc) return;
  const im = oc.createImageData(w, h);
  const d = im.data;
  const P0 = [0.34 * W, 1.18 * H];
  const P1 = [1.04 * W, -0.2 * H];
  const dx = P1[0] - P0[0];
  const dy = P1[1] - P0[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i * sc;
      const y = j * sc;
      const v = y / H;
      const k = (j * w + i) * 4;
      const top = smooth(clear * 0.6, clear + 90, y);
      const vv = Math.pow(v, 1.3);
      let r = 7 + 5 * vv;
      let g = 10 + 7 * vv;
      let b = 19 + 12 * vv;
      // moonlight from the moon's side, warm silver
      const md = Math.hypot((x - mx) / W, ((y - my) / W) * 1.15);
      const wash = Math.exp(-md * md * 3.2) * top;
      r += 26 * wash;
      g += 24 * wash;
      b += 22 * wash;
      // the Milky Way
      const px = x - P0[0];
      const py = y - P0[1];
      const t = (px * ux + py * uy) / len;
      const dist = (px * -uy + py * ux) / W;
      const wid = 0.085 + 0.03 * N.fbm(t * 3, 1.7, 3);
      const core = Math.exp(-Math.pow(dist / wid, 2));
      if (core > 0.004) {
        const cloud = 0.5 + 0.6 * N.fbm((x / W) * 4, (y / W) * 4, 6);
        const lane = smooth(0, 0.18, Math.abs(N2.fbm((x / W) * 5 + 2, (y / W) * 5, 5) + dist * 2.2));
        const along = 0.45 + 0.55 * Math.exp(-Math.pow((t - 0.55) / 0.32, 2));
        const dens = core * Math.max(0, cloud) * along * (0.35 + 0.65 * lane) * top * 1.35;
        const inner = Math.exp(-Math.pow(dist / (wid * 0.45), 2)) * along;
        const warm = Math.min(1, inner * 1.1);
        r += dens * (16 + 22 * warm);
        g += dens * (19 + 16 * warm);
        b += dens * (28 + 6 * warm);
        const neb = Math.max(0, N.fbm((x / W) * 2.5 + 9, (y / W) * 2.5, 4) + 0.05) * core * along * top;
        r += neb * 16;
        g += neb * 6;
        b += neb * 10;
      }
      const air = Math.pow(v, 6);
      r += 6 * air;
      g += 8 * air;
      b += 12 * air;
      d[k] = r;
      d[k + 1] = g;
      d[k + 2] = b;
      d[k + 3] = 255;
    }
  oc.putImageData(im, 0, 0);
  c.imageSmoothingQuality = 'high';
  c.drawImage(off, 0, 0, W * dpr, H * dpr);
  c.scale(dpr, dpr);
  const R = rng(19);
  const cols = ['255,246,232', '222,232,255', '255,228,205', '236,242,255', '210,222,255'];
  const star = (x: number, y: number, s: number, a: number) => {
    if (y < clear) return;
    const col = cols[Math.floor(R() * cols.length)];
    if (s > 1.3) {
      const gr = c.createRadialGradient(x, y, 0, x, y, s * 5);
      gr.addColorStop(0, `rgba(${col},${a * 0.35})`);
      gr.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = gr;
      c.beginPath();
      c.arc(x, y, s * 5, 0, 7);
      c.fill();
    }
    c.fillStyle = `rgba(${col},${a})`;
    c.beginPath();
    c.arc(x, y, s, 0, 7);
    c.fill();
  };
  const n = Math.round((W * H) / 700);
  for (let i = 0; i < n; i++) {
    const x = R() * W;
    const y = R() * H;
    const q = R();
    star(x, y, q < 0.015 ? 1.4 + R() * 0.5 : q < 0.12 ? 0.8 + R() * 0.3 : 0.45 + R() * 0.3, q < 0.015 ? 0.85 : 0.18 + R() * 0.42);
  }
  for (let i = 0; i < n * 2.2; i++) {
    const t = R();
    const o = (R() + R() + R() - 1.5) * 0.09 * W;
    const x = P0[0] + dx * t - uy * o;
    const y = P0[1] + dy * t + ux * o;
    if (x < 0 || y < 0 || x > W || y > H) continue;
    star(x, y, 0.35 + R() * 0.35, 0.12 + R() * 0.35);
  }
}
