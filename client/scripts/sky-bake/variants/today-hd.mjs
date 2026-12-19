// "Today, sharper": the same sky as today (deep blue-black, Milky Way from the lower middle to the
// top right, silver moonlight top left, a faint air glow along the bottom), but painted at full
// resolution: dust lanes that break the band into star clouds, a band built from many tiny stars,
// and crisp, pixel-integrated stars with a realistic spread of colour and brightness.
// Every feature is laid out in W-relative units, so 1920x1080 and 4096x2304 show the same picture.
import { makeNoise, rng, smooth } from '../noise.mjs';

// Fractal noise with each octave rotated and offset, so the Perlin lattice never lines up.
function makeFbm(seed) {
  const N = makeNoise(seed);
  const C = [], S = [], OX = [], OY = [];
  for (let i = 0; i < 10; i++) {
    const a = 0.61 + i * 1.13;
    C.push(Math.cos(a)); S.push(Math.sin(a)); OX.push(i * 17.31 + 3.7); OY.push(i * 9.73 + 1.3);
  }
  return (x, y, oct = 5, gain = 0.5) => {
    let t = 0, a = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      const xr = (x * C[i] - y * S[i]) * f + OX[i], yr = (x * S[i] + y * C[i]) * f + OY[i];
      t += a * N.n2(xr, yr);
      norm += a; a *= gain; f *= 2.07;
    }
    return (t / norm) * 1.6; // roughly -1..1
  };
}

// erf (Abramowitz & Stegun 7.1.26) for pixel-integrated gaussian stars.
function erf(x) {
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}

// Star colour from a 0 (hot, blue) .. 1 (cool, orange) temperature, kept gentle like a real photo.
const TEMP = [
  [0.0, [168, 192, 255]],
  [0.3, [214, 226, 255]],
  [0.5, [250, 248, 246]],
  [0.7, [255, 232, 200]],
  [0.85, [255, 212, 165]],
  [1.0, [255, 186, 130]],
];
function tempColor(t, sat) {
  let i = 0;
  while (i < TEMP.length - 2 && t > TEMP[i + 1][0]) i++;
  const [t0, c0] = TEMP[i], [t1, c1] = TEMP[i + 1];
  const k = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const v = c0[c] + (c1[c] - c0[c]) * k;
    out[c] = (255 + (v - 255) * sat) / 255;
  }
  // normalise so colour doesn't change brightness much
  const l = 0.3 * out[0] + 0.55 * out[1] + 0.15 * out[2];
  return [out[0] / l, out[1] / l, out[2] / l];
}

export function paint(W, H) {
  const s = W / 1920;
  const f = new Float32Array(W * H * 3);
  const T = new Float32Array(W * H); // dust transmission
  const D = new Float32Array(W * H); // band star density
  const W1 = makeFbm(11), W2 = makeFbm(12), CL = makeFbm(13), MD = makeFbm(14), FN = makeFbm(15);
  const LN = makeFbm(16), FL = makeFbm(17), NB = makeFbm(18), WD = makeFbm(19), ED = makeFbm(20);
  const N = makeNoise(3);

  const mx = 0.14 * W, my = 0.2 * H;
  const P0 = [0.34 * W, 1.18 * H], P1 = [1.04 * W, -0.2 * H];
  const dx = P1[0] - P0[0], dy = P1[1] - P0[1], len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
  const wash = new Float32Array(W * H);
  const BR = new Float32Array(W * H);

  // Width profile along the band, sampled once.
  const WN = 512, widT = new Float32Array(WN + 1);
  for (let i = 0; i <= WN; i++) { const t = i / WN; widT[i] = 0.088 + 0.03 * N.fbm(t * 3, 1.7, 3); }

  let dmax = 0;
  for (let y = 0; y < H; y++) {
    const v = y / H, vv = Math.pow(v, 1.3), air = Math.pow(v, 6);
    for (let x = 0; x < W; x++) {
      const p = y * W + x, k = p * 3;
      const nx = (x + 0.5) / W, ny = (y + 0.5) / W;
      let r = 6.5 + 5 * vv, g = 9.5 + 7 * vv, b = 18 + 12 * vv;
      const md = Math.hypot((x - mx) / W, ((y - my) / W) * 1.15);
      const wsh = Math.exp(-md * md * 3.2);
      wash[p] = wsh;
      r += 26 * wsh; g += 24.5 * wsh; b += 23 * wsh;
      r += 6 * air; g += 8 * air; b += 12 * air;

      const px = x - P0[0], py = y - P0[1];
      const t = (px * ux + py * uy) / len, dist = (px * -uy + py * ux) / W;
      const tc = Math.min(WN, Math.max(0, t * WN)) | 0;
      const wid = widT[tc];
      const core = Math.exp(-Math.pow(dist / wid, 2));
      // the band's faint outer halo, so it fades into the sky instead of stopping
      const broad = Math.exp(-Math.pow(dist / (wid * 2.3), 2)) * (0.5 + 0.5 * Math.exp(-Math.pow((t - 0.55) / 0.4, 2)));
      const bm = broad * (0.75 + 0.25 * N.n2(nx * 3 + 4, ny * 3));
      r += 3.6 * bm; g += 4.2 * bm; b += 6 * bm;
      BR[p] = broad;
      let tr = 1;
      if (core > 0.003) {
        // gentle domain warp so the structure flows instead of looking like noise
        const wx = nx + 0.035 * W1(nx * 2.6, ny * 2.6, 4), wy = ny + 0.035 * W2(nx * 2.6 + 7, ny * 2.6, 4);
        const along = 0.45 + 0.55 * Math.exp(-Math.pow((t - 0.55) / 0.32, 2));
        const inner = Math.exp(-Math.pow(dist / (wid * 0.45), 2)) * along;
        const warm = Math.min(1, inner * 1.1);

        // star clouds: big knots, mid clumps, fine mottling
        const c1 = CL(wx * 4, wy * 4, 5);
        const c2 = MD(wx * 13, wy * 13, 4);
        const c3 = FN(wx * 42, wy * 42, 3);
        let cloud = 0.58 + 0.62 * c1 + 0.42 * c2 + 0.2 * c3;
        cloud = Math.max(0, cloud);
        cloud = cloud * cloud * 0.8 + cloud * 0.2;
        const dens = core * along * cloud;

        // dust: the main rift (zero line of a noise field tilted across the band) with
        // ragged edges, plus thin filaments and patchy clumps.
        const edge = 0.028 * ED(wx * 30, wy * 30, 4) + 0.012 * ED(wx * 90 + 4, wy * 90, 2);
        const L = Math.abs(LN(wx * 4.2 + 2, wy * 4.2, 5) * 0.62 + dist * 2.4 + edge);
        const rift = Math.exp(-Math.pow(L / 0.085, 2)) * (0.55 + 0.45 * smooth(-0.4, 0.5, WD(wx * 3 + 9, wy * 3, 3)));
        const fil1 = Math.abs(FL(wx * 9, wy * 9, 5) + 0.25 * edge * 10);
        const fil = Math.exp(-Math.pow(fil1 / 0.075, 2)) * smooth(-0.1, 0.6, WD(wx * 5, wy * 5 + 3, 3));
        const clump = smooth(0.15, 0.6, WD(wx * 8 + 13, wy * 8, 4));
        const tau = (2.1 * rift + 0.9 * fil + 0.7 * clump) * Math.pow(core, 0.6);
        tr = Math.exp(-tau);

        const e = dens * 1.6;
        // dust reddens what it lets through
        const tR = Math.pow(tr, 0.82), tG = Math.pow(tr, 0.95), tB = Math.pow(tr, 1.12);
        r += e * (15 + 33 * warm) * tR; g += e * (18 + 22 * warm) * tG; b += e * (27 + 2 * warm) * tB;
        const neb = Math.max(0, NB(wx * 2.5 + 9, wy * 2.5, 5) + 0.02) * core * along;
        r += neb * 15 * tR; g += neb * 5 * tG; b += neb * 9 * tB;

        const dd = dens * tr;
        D[p] = dd;
        if (dd > dmax) dmax = dd;
      }
      T[p] = tr;
      f[k] = r; f[k + 1] = g; f[k + 2] = b;
    }
  }

  // ---- stars ----
  const R = rng(4242);
  const wx = new Float32Array(2048), wy = new Float32Array(2048);
  const SQ2 = Math.SQRT2;
  const splat = (cx, cy, A, sig, col) => {
    // A: peak-ish brightness (0..255 scale) at 1920; flux keeps it equal at any size
    const flux = A * 2 * Math.PI * sig * sig;
    const rad = Math.ceil(sig * 3.2 + 1);
    const x0 = Math.max(0, Math.floor(cx) - rad), x1 = Math.min(W - 1, Math.floor(cx) + rad);
    const y0 = Math.max(0, Math.floor(cy) - rad), y1 = Math.min(H - 1, Math.floor(cy) + rad);
    if (x0 > x1 || y0 > y1) return;
    const is = 1 / (sig * SQ2);
    for (let xx = x0; xx <= x1; xx++) wx[xx - x0] = 0.5 * (erf((xx + 1 - cx) * is) - erf((xx - cx) * is));
    for (let yy = y0; yy <= y1; yy++) wy[yy - y0] = 0.5 * (erf((yy + 1 - cy) * is) - erf((yy - cy) * is));
    for (let yy = y0; yy <= y1; yy++) {
      const fy = flux * wy[yy - y0];
      if (fy < 0.01) continue;
      let o = (yy * W + x0) * 3;
      for (let xx = x0; xx <= x1; xx++, o += 3) {
        const q = fy * wx[xx - x0];
        f[o] += q * col[0]; f[o + 1] += q * col[1]; f[o + 2] += q * col[2];
      }
    }
  };
  const sampleTemp = () => {
    const u = R();
    if (u < 0.12) return R() * 0.3; // hot blue
    if (u < 0.7) return 0.35 + R() * 0.3; // white / yellow-white
    if (u < 0.93) return 0.62 + R() * 0.2; // yellow-orange
    return 0.82 + R() * 0.18; // orange giants
  };
  const at = (x, y) => (Math.min(H - 1, y | 0) * W + Math.min(W - 1, x | 0));
  const baseSig = 0.42 * s;

  // 1) unresolved grain: very many faint stars that make the band's glow grainy
  const NG = 1700000;
  for (let n = 0, tries = 0; n < NG && tries < NG * 80; tries++) {
    const x = R() * W, y = R() * H, p = at(x, y);
    const dn = D[p] / dmax;
    if (R() > dn * Math.sqrt(dn)) continue;
    n++;
    const A = Math.min(16, 1.7 * Math.pow(R(), -0.38)) * (1 - 0.5 * wash[p]);
    splat(x, y, A, baseSig, tempColor(sampleTemp(), 0.35));
  }
  // 2) resolved band stars
  const NB2 = 160000;
  for (let n = 0, tries = 0; n < NB2 && tries < NB2 * 40; tries++) {
    const x = R() * W, y = R() * H, p = at(x, y);
    if (R() * dmax > D[p] * 0.85 + dmax * 0.03) continue;
    n++;
    const A = Math.min(150, 5 * Math.pow(R(), -1 / 1.6)) * Math.sqrt(T[p]) * (1 - 0.5 * wash[p]);
    const sig = baseSig * (1 + 0.12 * Math.log2(1 + A / 40));
    splat(x, y, A, sig, tempColor(sampleTemp(), 0.5));
  }
  // 3) field stars everywhere
  const NF = 52000;
  for (let n = 0; n < NF; n++) {
    const x = R() * W, y = R() * H, p = at(x, y);
    const A = Math.min(230, 5.5 * Math.pow(R(), -1 / 1.45)) * (0.4 + 0.6 * T[p]) * (1 - 0.55 * wash[p]);
    const sig = baseSig * (1 + 0.16 * Math.log2(1 + A / 40));
    splat(x, y, A, sig, tempColor(sampleTemp(), 0.6));
  }
  // 3b) the star field thickens toward the band
  for (let n = 0, tries = 0; n < 30000 && tries < 600000; tries++) {
    const x = R() * W, y = R() * H, p = at(x, y);
    if (R() > BR[p]) continue;
    n++;
    const A = Math.min(120, 5 * Math.pow(R(), -1 / 1.5)) * (0.4 + 0.6 * T[p]) * (1 - 0.55 * wash[p]);
    const sig = baseSig * (1 + 0.16 * Math.log2(1 + A / 40));
    splat(x, y, A, sig, tempColor(sampleTemp(), 0.6));
  }
  // 4) a handful of bright stars with a soft halo (the app adds its own twinkling ones)
  for (let n = 0; n < 16; n++) {
    let x, y;
    do { x = R() * W; y = R() * H; } while (Math.hypot(x / W - 0.14, (y / H - 0.2) * 0.56) < 0.2);
    const A = 260 + R() * 420;
    const col = tempColor(sampleTemp(), 0.75);
    splat(x, y, A, baseSig * 1.55, col);
    splat(x, y, A * 0.05, 3.5 * s, col);
    splat(x, y, A * 0.008, 11 * s, col);
  }

  // a whisper of photographic grain (about 1 level) so the encoder keeps texture, never flat blocks
  const G = rng(777);
  for (let p = 0; p < W * H; p++) {
    const gn = (G() + G() + G() - 1.5) * 1.6;
    const k = p * 3;
    f[k] += gn; f[k + 1] += gn; f[k + 2] += gn * 1.1;
  }
  // soft shoulder so bright cores roll off instead of clipping hard
  for (let i = 0; i < f.length; i++) {
    const v = f[i];
    if (v > 170) f[i] = 170 + 85 * (1 - Math.exp(-(v - 170) / 85));
  }
  return f;
}
