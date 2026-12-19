// "Deep space": looking away from the Milky Way. Very dark blue-black, a quiet field of tiny
// stars, a huge, barely-there interstellar cloud toward the lower right, and two small distant
// galaxies off to the right. Everything is placed in units of W, so it looks the same at any size.
import { makeNoise, rng, smooth } from '../noise.mjs';

// Gaussian integrated over a pixel: proper anti-aliased star profiles even at sigma < 1 px.
function erf(x) {
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}

export function paint(W, H) {
  const s = W / 1920; // one "1080p pixel"
  const A = makeNoise(11), B = makeNoise(23), C = makeNoise(37);
  // fbm with a rotation between octaves so the Perlin lattice never lines up into a grid
  const F = (N, x, y, o) => {
    let t = 0, a = 0.5;
    for (let i = 0; i < o; i++) {
      t += a * N.n2(x, y);
      const nx = 1.6 * x - 1.2 * y + 31.7, ny = 1.2 * x + 1.6 * y + 17.3;
      x = nx; y = ny; a *= 0.5;
    }
    return t;
  };
  const ridged = (N, x, y, o) => {
    let t = 0, a = 0.5, w = 1;
    for (let i = 0; i < o; i++) {
      let r = 1 - Math.abs(N.n2(x, y));
      r *= r;
      t += a * r * w;
      w = Math.min(1, r * 1.6);
      const nx = 1.6 * x - 1.2 * y + 5.3, ny = 1.2 * x + 1.6 * y + 41.9;
      x = nx; y = ny; a *= 0.5;
    }
    return t;
  };

  const f = new Float32Array(W * H * 3);
  const dust = new Float32Array(W * H); // extinction, also dims the stars behind it
  const aspect = H / W;
  const OX = +(process.env.OX ?? 5.3), OY = +(process.env.OY ?? 2.9);

  // ---- sky + cloud, computed on a half-size grid and blown up (it's all soft) ----
  const g = 2;
  const gw = Math.ceil(W / g) + 1, gh = Math.ceil(H / g) + 1;
  const lo = new Float32Array(gw * gh * 4);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const u = (i * g) / W, v = (j * g) / W; // v runs 0..aspect
      const k = (j * gw + i) * 4;
      // sky: deep blue-black, a touch lighter low down, darker in the top left
      const yv = v / aspect;
      let r = 4.6 + 1.6 * yv, gg = 6.5 + 2.0 * yv, b = 12.4 + 3.4 * yv;
      const tl = Math.exp(-((u * u) / 0.12 + (yv * yv) / 0.35));
      r -= 1.6 * tl; gg -= 2.0 * tl; b -= 3.6 * tl;

      // where the cloud lives: one asymmetric diagonal sweep, from lower centre to the upper right,
      // widening toward the right edge and fading out toward the centre
      const px = u * 2.2, py = v * 2.2;
      const qx = F(A, px * 0.7 + 1.7, py * 0.7 + 9.2, 4), qy = F(A, px * 0.7 + 8.3, py * 0.7 + 2.8, 4);
      const P0x = 0.38, P0y = 0.6, Dx = 0.66, Dy = -0.6, DL = Math.hypot(Dx, Dy);
      const rx0 = u - P0x, ry0 = v - P0y;
      const t = (rx0 * Dx + ry0 * Dy) / (DL * DL);
      let nd = (rx0 * -Dy + ry0 * Dx) / DL;
      nd += 0.07 * qx + 0.03 * F(C, px * 2.5 + 3.3, py * 2.5 + 8.8, 4); // ragged, uneven edges
      const wid = 0.05 + 0.17 * smooth(0.1, 1.1, t);
      const off = 0.03 * t; // the bright ridge drifts off the centre line, so the sides differ
      let M = Math.exp(-Math.pow((nd - off) / wid, 2)) * smooth(0.0, 0.6, t);
      M *= smooth(0.02, 0.6, u + 0.5 * yv - 0.2); // top-left third stays calm
      M = Math.min(1, M);

      let cl = 0, cr = 0, dd = 0;
      if (M > 0.005) {
        const wx = px + 0.9 * qx, wy = py + 0.9 * qy;
        const big = F(C, wx + OX, wy + OY, 8);
        // the sweep itself carries the shape; noise only modulates it, so no big enclosed holes
        const glow = Math.pow(M, 1.2) * (0.55 + 0.6 * smooth(-0.4, 0.45, big));
        const bil = F(B, wx * 3.1 + 7.7, wy * 3.1 + 1.9, 6);
        const bil2 = F(A, wx * 8.3 + 2.2, wy * 8.3 + 6.4, 4);
        const tex = Math.max(0.15, 0.7 + 0.9 * bil + 0.45 * bil2);
        cl = glow * tex;
        // dust: several smaller lanes and patches at different scales, never one big hole
        const d1 = F(B, wx * 3.3 + 21.3, wy * 3.3 + 2.1, 6);
        const d2 = F(C, wx * 5.0 + 11.9, wy * 5.0 + 4.4, 5);
        const d3 = ridged(A, wx * 3.4 + 2.7, wy * 3.4 + 9.5, 5);
        dd = M * (0.3 * smooth(0.1, 0.38, d1) + 0.3 * smooth(0.1, 0.36, d2) + 0.2 * smooth(0.5, 0.9, d3));
        // teal-blue gas with dusty rose patches
        cr = smooth(0.05, 0.5, F(C, px * 0.9 + 40.2, py * 0.9 + 11.5, 4) + 0.2 * glow);
      }
      dd = dd / (1 + 1.2 * dd); // no single patch gets inky black
      const ext = Math.exp(-dd * 2.2);
      const L = 100 * cl / (1 + 0.45 * cl) * ext;
      const tr = 0.40 + 0.46 * cr, tg = 0.72 - 0.15 * cr, tb = 0.88 - 0.32 * cr;
      // dust also eats a little of the background sky glow
      const se = 1 - 0.12 * dd;
      lo[k] = r * se + L * tr;
      lo[k + 1] = gg * se + L * tg;
      lo[k + 2] = b * se + L * tb;
      lo[k + 3] = dd;
    }
  }
  for (let y = 0; y < H; y++) {
    const fy = y / g, iy = Math.min(gh - 2, Math.floor(fy)), ay = fy - iy;
    for (let x = 0; x < W; x++) {
      const fx = x / g, ix = Math.min(gw - 2, Math.floor(fx)), ax = fx - ix;
      const a0 = (iy * gw + ix) * 4, a1 = a0 + 4, b0 = a0 + gw * 4, b1 = b0 + 4;
      const o = (y * W + x) * 3;
      for (let c = 0; c < 4; c++) {
        const val = (lo[a0 + c] * (1 - ax) + lo[a1 + c] * ax) * (1 - ay) + (lo[b0 + c] * (1 - ax) + lo[b1 + c] * ax) * ay;
        if (c < 3) f[o + c] = val; else dust[y * W + x] = val;
      }
    }
  }

  // ---- splat helpers ----
  const add = (x, y, rr, gg, bb) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const o = (y * W + x) * 3;
    f[o] += rr; f[o + 1] += gg; f[o + 2] += bb;
  };
  // pixel-integrated round gaussian
  const gauss = (cx, cy, sig, amp, col) => {
    const rad = Math.ceil(sig * 3.5 + 1);
    const x0 = Math.floor(cx - rad), x1 = Math.ceil(cx + rad), y0 = Math.floor(cy - rad), y1 = Math.ceil(cy + rad);
    const k = 1 / (Math.SQRT2 * sig);
    // amp is the peak of the continuous gaussian; integrated value over a pixel is scaled to match
    const norm = amp * 2 * Math.PI * sig * sig / 4;
    const wx = [];
    for (let x = x0; x <= x1; x++) wx.push(erf((x + 1 - cx) * k) - erf((x - cx) * k));
    for (let y = y0; y <= y1; y++) {
      const wy = erf((y + 1 - cy) * k) - erf((y - cy) * k);
      if (wy < 1e-5) continue;
      for (let x = x0; x <= x1; x++) {
        const w = wx[x - x0] * wy * norm;
        if (w < 0.002) continue;
        add(x, y, w * col[0], w * col[1], w * col[2]);
      }
    }
  };

  // star colours from a rough temperature, kept soft
  const starCol = (t) => {
    // t: 0 = cool orange, 0.5 = sun-white, 1 = hot blue
    const pts = [[1.0, 0.80, 0.62], [1.0, 0.90, 0.78], [1.0, 0.97, 0.93], [0.90, 0.94, 1.0], [0.78, 0.86, 1.0]];
    const p = Math.min(3.999, Math.max(0, t * 4)), i = Math.floor(p), a = p - i;
    return [0, 1, 2].map((c) => pts[i][c] * (1 - a) + pts[i + 1][c] * a);
  };

  const R = rng(4242);
  const dustAt = (x, y) => dust[Math.min(H - 1, Math.max(0, y | 0)) * W + Math.min(W - 1, Math.max(0, x | 0))];

  // ---- the star field ----
  // magnitudes follow a steep power law: many very faint stars, very few bright ones
  const NSTARS = 70000;
  const D = makeNoise(53);
  for (let i = 0; i < NSTARS; i++) {
    const x = R() * W, y = R() * H;
    // natural clumping: the density of faint stars drifts gently across the sky
    const dens = 0.45 + 0.55 * smooth(-0.35, 0.35, F(D, (x / W) * 3.1, (y / W) * 3.1, 4));
    if (R() > dens) { R(); R(); R(); R(); continue; }
    // N(>peak) ~ peak^-1.25, softly capped so only a few chosen stars are really bright
    let peak = 3.8 * Math.pow(1 - R(), -1 / 1.25);
    peak = 85 * (1 - Math.exp(-peak / 85));
    // top-left stays calm: fewer and dimmer stars there
    const ux = x / W, uy = y / H;
    const calm = Math.exp(-((ux * ux) / 0.06 + (uy * uy) / 0.14));
    peak *= 1 - 0.5 * calm;
    peak *= Math.exp(-dustAt(x, y) * 1.6);
    if (peak < 0.5) continue;
    const t = Math.min(1, Math.max(0, 0.5 + (R() + R() + R() - 1.5) * 0.55));
    const col = starCol(t);
    const sig = Math.max(0.45, s * 0.42) * (1 + 0.4 * Math.max(0, Math.log10(peak / 10)));
    gauss(x, y, sig, peak, col);
    if (peak > 30) {
      // seeing halo + a faint wide glow around the brightest
      gauss(x, y, sig * 3.2, peak * 0.035, col);
      gauss(x, y, sig * 10, peak * 0.006, col);
    }
  }

  // a handful of bright foreground stars, kept away from the top left
  const BR = [[0.63, 0.18, 150, 0.62], [0.91, 0.62, 190, 0.35], [0.47, 0.71, 120, 0.8], [0.76, 0.92, 140, 0.15], [0.29, 0.88, 110, 0.55], [0.97, 0.12, 120, 0.9]];
  for (const [bx, by, pk, t] of BR) {
    const col = starCol(t), x = bx * W, y = by * H, sig = s * 1.15;
    gauss(x, y, sig, pk, col);
    gauss(x, y, sig * 3.0, pk * 0.07, col);
    gauss(x, y, sig * 9, pk * 0.012, col);
    gauss(x, y, sig * 26, pk * 0.0015, col);
  }

  // ---- far-away faint galaxies: tiny elongated smudges, mostly on the right ----
  const smudge = (cx, cy, rad, q, pa, amp, col, sersic = 1) => {
    // go out until the profile has faded to nothing, so there's never a visible box edge
    const rmax = Math.pow(Math.log(Math.max(1.01, amp / 0.01)) / 1.7, sersic);
    const ext = Math.ceil(Math.min(rad * rmax, 60 * s) + 2);
    const c = Math.cos(pa), sn = Math.sin(pa);
    const SS = 3;
    for (let y = Math.floor(cy - ext); y <= cy + ext; y++)
      for (let x = Math.floor(cx - ext); x <= cx + ext; x++) {
        let acc = 0;
        for (let sy = 0; sy < SS; sy++)
          for (let sx = 0; sx < SS; sx++) {
            const dx = x + (sx + 0.5) / SS - cx, dy = y + (sy + 0.5) / SS - cy;
            const a = (dx * c + dy * sn) / rad, b = (-dx * sn + dy * c) / (rad * q);
            const r = Math.sqrt(a * a + b * b);
            acc += Math.exp(-Math.pow(r, 1 / sersic) * 1.7);
          }
        acc /= SS * SS;
        if (acc > 0.001) add(x, y, acc * amp * col[0], acc * amp * col[1], acc * amp * col[2]);
      }
  };
  const G = rng(777);
  for (let i = 0; i < 70; i++) {
    const ux = 0.35 + 0.65 * Math.pow(G(), 0.7), uy = 0.08 + 0.9 * G();
    const x = ux * W, y = uy * H;
    const rad = s * (0.9 + 1.8 * G() * G());
    const warm = G();
    const col = warm < 0.6 ? [1, 0.88, 0.74] : [0.85, 0.9, 1];
    const amp = (3 + 9 * G() * G()) * Math.exp(-dustAt(x, y) * 1.6);
    smudge(x, y, rad, 0.35 + 0.6 * G(), G() * Math.PI, amp, col, G() < 0.4 ? 2 : 1);
  }

  // ---- two small, realistic distant galaxies ----
  // a tilted two-armed spiral
  const spiral = (cx, cy, R0, incl, pa, bright) => {
    const ext = Math.ceil(R0 * 3.2);
    const c = Math.cos(pa), sn = Math.sin(pa), ci = Math.cos(incl);
    const SS = 4, tanp = Math.tan(0.30);
    const N = makeNoise(91);
    for (let y = Math.floor(cy - ext); y <= cy + ext; y++)
      for (let x = Math.floor(cx - ext); x <= cx + ext; x++) {
        let ar = 0, ag = 0, ab = 0;
        for (let sy = 0; sy < SS; sy++)
          for (let sx = 0; sx < SS; sx++) {
            const dx = x + (sx + 0.5) / SS - cx, dy = y + (sy + 0.5) / SS - cy;
            const a = (dx * c + dy * sn) / R0, b = (-dx * sn + dy * c) / (R0 * ci);
            const r = Math.sqrt(a * a + b * b) + 1e-6, th = Math.atan2(b, a);
            const bulge = Math.exp(-Math.pow(r / 0.17, 0.8) * 1.5);
            const nucleus = Math.exp(-(r * r) / (2 * 0.035 * 0.035));
            const disk = Math.exp(-r / 0.36) * smooth(1.3, 0.6, r);
            // arms: broad, low contrast, wobbling, broken up into knots like a real distant spiral
            const wob = 0.6 * N.fbm(a * 3 + 7, b * 3 + 2, 2);
            const ph = 2 * th - (2 / tanp) * Math.log(r) + wob;
            const arm = 0.5 + 0.5 * Math.cos(ph);
            const clump = Math.max(0, 0.7 + 0.9 * N.fbm(a * 7 + 3, b * 7 + 1, 4));
            // a dark dust lane hugging the inside of each arm, and one across the near side of the tilt
            const lane = 1 - 0.18 * Math.pow(0.5 + 0.5 * Math.cos(ph + 1.2), 5) * smooth(0.06, 0.3, r);
            const near = 1 - 0.35 * smooth(0.0, -0.25, b) * Math.exp(-Math.pow((Math.abs(b) - 0.12) / 0.08, 2)) * smooth(0.6, 0.15, Math.abs(a));
            const armL = disk * (0.62 + 0.32 * arm) * clump * lane;
            const halo = 0.04 * Math.exp(-r / 0.55);
            const nb = near;
            ar += (bulge * 1.0 + nucleus * 0.45 + armL * 0.72 + halo) * nb;
            ag += (bulge * 0.86 + nucleus * 0.42 + armL * 0.74 + halo) * nb;
            ab += (bulge * 0.68 + nucleus * 0.36 + armL * 0.84 + halo) * nb;
          }
        const n = SS * SS;
        if (ar + ab > 0.001 * n) add(x, y, (ar / n) * bright, (ag / n) * bright, (ab / n) * bright);
      }
  };
  spiral(0.715 * W, 0.2 * H, 46 * s, 1.08, -0.4, 120);
  // a small elliptical, smooth and warm, a little further down
  smudge(0.705 * W, 0.80 * H, 3.6 * s, 0.66, 0.9, 85, [1, 0.87, 0.7], 2);
  smudge(0.705 * W, 0.80 * H, 10 * s, 0.62, 0.9, 30, [1, 0.88, 0.74], 1.2);

  // ---- gentle vignette + grain ----
  let gs = 987654321;
  const GRAIN = +(process.env.GRAIN ?? 1.5);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = x / W - 0.5, dy = y / H - 0.5;
      const v = 1 - 0.32 * Math.pow(dx * dx + dy * dy, 1.2) * 2.3;
      const o = (y * W + x) * 3;
      // very fine sensor-like grain (mostly luminance). Invisible at normal brightness, but it
      // stops WebP from flattening the dark gradients into blocks.
      gs = (gs * 1103515245 + 12345) >>> 0;
      const n1 = gs / 4294967296;
      gs = (gs * 1103515245 + 12345) >>> 0;
      const n2 = gs / 4294967296;
      const gr = (n1 + n2 - 1) * GRAIN;
      f[o] = f[o] * v + gr; f[o + 1] = f[o + 1] * v + gr; f[o + 2] = f[o + 2] * v + gr * 1.2;
    }
  return f;
}
