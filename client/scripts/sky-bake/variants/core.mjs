// "Galactic core": the bright heart of the Milky Way on a dark summer night, painted like a
// long-exposure astrophoto. Warm bulge right of centre, cooler star clouds along a diagonal band
// to the top right, cut by winding dust rifts, a few faint rose emission patches, and a dense,
// fine star field. Everything is defined in coordinates normalised by W, so 1920 and 4096 wide
// bakes show the same picture (the bigger one just resolves finer detail).
import { makeNoise, rng, smooth } from '../noise.mjs';

// ---------- helpers ----------
const ROT = 0.83, CR = Math.cos(ROT), SR = Math.sin(ROT);
// fbm with a rotation per octave (no axis-aligned grid look) and an anti-alias cutoff: octaves
// whose wavelength gets close to a pixel fade out instead of aliasing.
function fbm(n2, x, y, oct, fmax, gain = 0.5, lac = 2.07) {
  let t = 0, a = 1, f = 1, norm = 0, px = x, py = y;
  for (let i = 0; i < oct; i++) {
    let w = 1;
    if (f > fmax * 0.5) { w = 1 - (f - fmax * 0.5) / (fmax * 0.5); if (w <= 0) break; }
    t += a * w * n2(px * f + i * 17.3, py * f - i * 9.1);
    norm += a;
    const nx = px * CR - py * SR; py = px * SR + py * CR; px = nx;
    f *= lac; a *= gain;
  }
  return t / norm;
}
// ridged: thin bright creases where the noise crosses zero, for filamentary dust
function ridged(n2, x, y, oct, fmax, gain = 0.55, lac = 2.03) {
  let t = 0, a = 1, f = 1, norm = 0, px = x, py = y, prev = 1;
  for (let i = 0; i < oct; i++) {
    let w = 1;
    if (f > fmax * 0.5) { w = 1 - (f - fmax * 0.5) / (fmax * 0.5); if (w <= 0) break; }
    let r = 1 - Math.abs(n2(px * f + i * 5.7, py * f + i * 11.9) * 1.6);
    r = r < 0 ? 0 : r;
    r = r * r;
    t += a * w * r * (0.35 + 0.65 * prev);
    prev = r;
    norm += a;
    const nx = px * CR - py * SR; py = px * SR + py * CR; px = nx;
    f *= lac; a *= gain;
  }
  return t / norm;
}
function erf(x) {
  const s = x < 0 ? -1 : 1; x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}
const gauss = (x, s) => Math.exp(-(x * x) / (s * s));

// ---------- the galaxy layout (normalised: x = px/W, y = py/W) ----------
const CX = 0.655, CY = 0.395;                 // galactic core, right of centre, lower middle
const AX = 0.60, AY = -0.80;                  // band direction, toward the top right
const NX = -AY, NY = AX;                      // perpendicular
function bandCoords(x, y, wob) {
  const dx = x - CX, dy = y - CY;
  const t = dx * AX + dy * AY;                // along the band (+ = toward top right)
  let d = dx * NX + dy * NY;                  // across it
  d -= 0.10 * t * t + wob;                    // a gentle curve and wobble
  return [t, d];
}

export function paint(W, H) {
  const S = W / 1920;
  const fmax = W / 2.6;                       // highest noise frequency we let through (cycles per W)
  const A = makeNoise(11), B = makeNoise(23), C = makeNoise(37), D = makeNoise(51), E = makeNoise(67);
  const n2a = A.n2, n2b = B.n2, n2c = C.n2, n2d = D.n2, n2e = E.n2;
  const f = new Float32Array(W * H * 3);
  const tau = new Float32Array(W * H);       // dust optical depth, reused for the stars
  const lum = new Float32Array(W * H);       // unresolved star-light density, guides star placement
  const sky = new Float32Array(W * H * 3);   // background sky, kept apart until the dust is done
  const emA = new Float32Array(W * H);       // emission strength

  // 1-D wobble of the band and the rift path, by position along the band
  const wobble = (t) => 0.022 * fbm(n2e, t * 2.2, 3.1, 4, 1e9);
  const riftOff = (t) => 0.012 + 0.03 * fbm(n2e, t * 3.4, 7.7, 4, 1e9);

  // rose emission patches (few, faint) and one bluish reflection haze, in normalised coords
  const neb = [
    { x: 0.618, y: 0.338, r: 0.015, a: 1.0 },  // a Lagoon-like patch just above-left of the core
    { x: 0.630, y: 0.330, r: 0.007, a: 0.8 },
    { x: 0.742, y: 0.262, r: 0.022, a: 0.5 },  // fainter, up the band
    { x: 0.905, y: 0.065, r: 0.028, a: 0.35 },
  ];
  // bright star-cloud knots (like the Small Sagittarius Star Cloud): denser, brighter star fields
  const knots = [
    { x: 0.706, y: 0.322, r: 0.017, a: 1.0 },
    { x: 0.622, y: 0.372, r: 0.011, a: 0.6 },
    { x: 0.684, y: 0.432, r: 0.010, a: 0.55 },
    { x: 0.800, y: 0.205, r: 0.021, a: 0.6 },
    { x: 0.885, y: 0.105, r: 0.024, a: 0.5 },
  ];
  // small isolated dark globules scattered around the rift
  const glob = [];
  {
    const G = rng(777);
    for (let q = 0; q < 30; q++) {
      const t = -0.26 + 0.72 * G();
      const d = 0.012 + 0.03 * fbm(n2e, t * 3.4, 7.7, 4, 1e9) + (G() - 0.5) * 0.16 * (0.6 + G());
      const x = CX + t * AX + d * NX, y = CY + t * AY + d * NY;
      glob.push({ x, y, r: 0.0015 + 0.0045 * G() * G(), a: 0.10 + 0.22 * G() });
    }
  }

  for (let j = 0; j < H; j++) {
    const y = j / W, v = j / H;
    for (let i = 0; i < W; i++) {
      const x = i / W, k = j * W + i, o = k * 3;
      // ---- night sky background: deep blue-black, a touch of warm airglow low down
      const air = Math.pow(v, 3.2);
      let br = 3.2 + 4.5 * air, bg = 4.6 + 4.8 * air, bb = 9.5 + 4.2 * air;
      // slightly darker, calmer top left
      const tl = Math.exp(-((x - 0.05) ** 2 + (y - 0.02) ** 2) / 0.12);
      br -= 0.8 * tl; bg -= 1.0 * tl; bb -= 1.6 * tl;
      // very soft large-scale sky variation, so the background isn't a flat fill
      const sv = fbm(n2d, x * 1.6, y * 1.6, 3, fmax / 1.6);
      br += 0.6 * sv; bg += 0.7 * sv; bb += 1.0 * sv;

      const [t, d] = bandCoords(x, y, wobble((x - CX) * AX + (y - CY) * AY));
      // ---- unresolved star light
      const along = 0.32 + 0.68 * Math.exp(-Math.abs(t) / 0.42);          // brightest at the core
      const wid = 0.082 + 0.022 * Math.exp(-(t * t) / 0.03) + 0.014 * Math.max(0, t);
      const disk = Math.exp(-(d * d) / (wid * wid)) * along;
      const halo = Math.exp(-Math.abs(d) / 0.16) * (0.25 + 0.75 * along) * 0.34;
      const bulge = Math.exp(-((t / 0.14) ** 2 + (d / 0.10) ** 2));
      const bulge2 = Math.exp(-((t / 0.05) ** 2 + (d / 0.04) ** 2));
      const glow = Math.exp(-((t / 0.2) ** 2 + (d / 0.16) ** 2));
      const band = disk + halo + 1.9 * bulge + 1.5 * bulge2;

      let Lr = 0, Lg = 0, Lb = 0, td = 0;
      if (band > 0.012) {
        // star clouds: log-normal clumps from a domain-warped fbm, so they look like
        // cauliflower-ish clouds rather than smooth fog
        const wx = fbm(n2a, x * 3 + 5.2, y * 3 + 1.3, 4, fmax / 3);
        const wy = fbm(n2a, x * 3 - 3.1, y * 3 + 8.4, 4, fmax / 3);
        const c1 = fbm(n2b, t * 4.8 + 0.8 * wx, d * 6.8 + 0.8 * wy, 8, fmax / 6.8, 0.56);
        const c2 = fbm(n2c, x * 28 + 2 * wx, y * 28 + 2 * wy, 6, fmax / 28, 0.55);
        const c3 = fbm(n2d, x * 140 + wx, y * 140 + wy, 4, fmax / 140, 0.6);
        const cloud = Math.exp(2.0 * c1 + 1.15 * c2 + 0.35 * c3 - 0.5);
        let kn = 0;
        for (let q = 0; q < knots.length; q++) {
          const n = knots[q], dx = x - n.x, dy = y - n.y, r2 = n.r * n.r;
          const q2 = (dx * dx + dy * dy) / r2;
          if (q2 < 12) kn += n.a * Math.exp(-q2) * (0.55 + 0.45 * Math.exp(-q2 * 3));
        }
        const L = band * cloud + kn * Math.exp(0.9 * c2 + 0.3 * c3) * 0.9;
        // colour: blue-white star clouds, cream/amber toward the bulge
        const warm = Math.min(1, 1.2 * bulge + 0.6 * bulge2 + 0.1 * disk);
        const cr = 0.76 + 0.34 * warm, cg = 0.86 + 0.09 * warm, cb = 1.08 - 0.40 * warm;
        Lr = L * cr; Lg = L * cg; Lb = L * cb;
        // a smooth, unmottled glow around the core so the bulge radiates rather than sits flat
        Lr += glow * 0.42 + bulge2 * 0.35; Lg += glow * 0.36 + bulge2 * 0.27; Lb += glow * 0.27 + bulge2 * 0.15;

        // ---- dust: a thresholded, domain-warped fractal, so lane edges break into torn,
        // fractal tendrils instead of soft strokes. The rift path only biases the threshold.
        const dm = Math.exp(-(d * d) / ((wid * 1.8) ** 2)) * (0.5 + 0.5 * along) + 0.35 * bulge;
        if (dm > 0.01) {
          const ux = x + 0.05 * wx, uy = y + 0.05 * wy;
          const tt = t + 0.04 * wx, dd = d + 0.04 * wy;
          const ro = riftOff(t);
          const lw = 0.012 + 0.012 * smooth(-0.1, 0.4, t);
          const split = smooth(-0.05, 0.35, t) * 0.04;
          const l1 = Math.exp(-(((d - ro - split) / lw) ** 2));
          const l2 = Math.exp(-(((d - ro + split * 0.9) / (lw * 0.75)) ** 2)) * smooth(0.0, 0.18, t);
          const fade = t > -0.28 ? 1 : Math.exp(-(((t + 0.28) / 0.1) ** 2));
          const lanes = Math.max(l1, 0.9 * l2) * fade
            * (0.45 + 0.75 * smooth(-0.3, 0.3, fbm(n2e, tt * 7 + 1.9, dd * 14 - 4.4, 4, fmax / 14)));  // breaks and knots along the lane
          // a few dark clouds on the near side of the bulge
          const bl = Math.exp(-(((t + 0.03) / 0.06) ** 2 + ((d + 0.035) / 0.03) ** 2)) * 0.5
                   + Math.exp(-(((t - 0.07) / 0.05) ** 2 + ((d - 0.05) / 0.025) ** 2)) * 0.35;
          // big shapes stretched along the galactic plane, fine edges isotropic (no brushed look)
          const D1 = 0.85 * fbm(n2c, tt * 5.6 + 0.3 * wx, dd * 8.4 + 0.3 * wy, 4, fmax / 8.4, 0.62)
                   + 0.30 * fbm(n2b, ux * 40 + 3.3, uy * 40 - 1.1, 7, fmax / 40, 0.62);
          const D2 = fbm(n2d, tt * 2.2 + 7.7, dd * 3.2 - 2.2, 5, fmax / 3.2, 0.5);
          let gb = 0;
          for (let q = 0; q < glob.length; q++) {
            const n = glob[q], dx = x - n.x, dy = y - n.y, q2 = (dx * dx + dy * dy) / (n.r * n.r);
            if (q2 < 9) gb += n.a * Math.exp(-q2);
          }
          const field = D1 + 0.44 * lanes + 0.08 * bl - 0.10 + 0.22 * D2 + gb * (0.5 + 1.2 * fbm(n2b, ux * 300, uy * 300, 3, fmax / 300) + 0.5);
          // filaments: isotropic ridged noise (small warp) gives wisps and fingers that leave the
          // lanes at all angles; they only grow where there is dust nearby
          const fr = ridged(n2d, ux * 13 + 0.15 * wx, uy * 13 + 0.15 * wy, 7, fmax / 13);
          const fr2 = ridged(n2a, ux * 34 + 5.1, uy * 34 - 2.6, 5, fmax / 34);
          const near = smooth(-0.22, 0.14, field);
          const wisps = (1.1 * smooth(0.48, 0.82, fr) + 0.6 * smooth(0.52, 0.86, fr2)) * near;
          // inner texture: thin, see-through spots even inside the densest lanes
          const holes = 0.5 + 0.62 * smooth(-0.35, 0.35, fbm(n2a, ux * 70 + 1.7, uy * 70 + 6.2, 6, fmax / 70, 0.6));
          const dense = (0.6 * smooth(-0.02, 0.12, field) + 1.6 * smooth(0.12, 0.38, field)) * holes;
          td = dm * (dense + wisps + 0.3 * smooth(-0.35, 0.05, D2 + 0.4 * lanes));
          td = 2.1 * (1 - Math.exp(-td / 2.1));   // soft cap: nothing goes flat black
        }
        lum[k] = L;

        // ---- emission: faint, desaturated rose
        let em = 0;
        for (let q = 0; q < neb.length; q++) {
          const n = neb[q];
          const g = Math.exp(-((x - n.x) ** 2 + (y - n.y) ** 2) / (n.r * n.r));
          if (g > 0.002) em += g * n.a;
        }
        if (em > 0.002) {
          const tex = smooth(-0.5, 0.5, fbm(n2a, x * 30 + 4, y * 30, 5, fmax / 30, 0.5));
          emA[k] = em * (0.6 + 0.5 * tex) + 0.3 * em * em;
        }
      }
      tau[k] = td;
      f[o] = Lr; f[o + 1] = Lg; f[o + 2] = Lb;
      sky[o] = br; sky[o + 1] = bg; sky[o + 2] = bb;
    }
  }

  // ---------- soften the dust a little: a blurred copy mixed with the crisp one gives dense
  // cores with smoky, semi-transparent envelopes instead of ink-blot edges
  {
    const r = Math.max(1, Math.round(1.8 * S));
    const tmp = new Float32Array(W * H), bl = new Float32Array(W * H);
    const box = (src, dst, horiz) => {
      const n = horiz ? W : H, m = horiz ? H : W, st = horiz ? 1 : W, ls = horiz ? W : 1;
      for (let a = 0; a < m; a++) {
        const base = a * ls;
        let acc = 0;
        for (let q = -r; q <= r; q++) acc += src[base + Math.min(n - 1, Math.max(0, q)) * st];
        for (let q = 0; q < n; q++) {
          dst[base + q * st] = acc / (2 * r + 1);
          acc += src[base + Math.min(n - 1, q + r + 1) * st] - src[base + Math.max(0, q - r) * st];
        }
      }
    };
    box(tau, tmp, true); box(tmp, bl, false); box(bl, tmp, true); box(tmp, bl, false);
    for (let k = 0; k < W * H; k++) tau[k] = 0.65 * tau[k] + 0.35 * bl[k];
  }

  // ---------- compose: dust (with reddening), emission, tone stretch, over the sky
  for (let k = 0; k < W * H; k++) {
    const o = k * 3, td = tau[k];
    let Lr = f[o] * Math.exp(-td * 0.88), Lg = f[o + 1] * Math.exp(-td * 0.97), Lb = f[o + 2] * Math.exp(-td * 1.07);
    lum[k] *= Math.exp(-td * 0.97);
    const em = emA[k];
    if (em > 0) {
      const te = Math.exp(-td * 0.12);
      Lr += em * 0.60 * te; Lg += em * 0.31 * te; Lb += em * 0.40 * te;
    }
    // asinh-like stretch on luminance, keeping hue: lifts the faint outer band, holds the core
    const Y = 0.3 * Lr + 0.55 * Lg + 0.15 * Lb;
    const g = Y > 1e-6 ? 95 * Math.log1p(1.1 * Y) / (1.1 * Y) : 95;
    f[o] = sky[o] + g * Lr;
    f[o + 1] = sky[o + 1] + g * Lg;
    f[o + 2] = sky[o + 2] + g * Lb;
  }

  // ---------- stars ----------
  const R = rng(4242);
  const add = (cx, cy, sig, er, eg, eb) => {
    // pixel-integrated gaussian (separable, erf), so tiny stars don't shimmer or alias
    const rad = Math.ceil(sig * 3.2 + 0.5);
    const x0 = Math.max(0, Math.floor(cx) - rad), x1 = Math.min(W - 1, Math.floor(cx) + rad);
    const y0 = Math.max(0, Math.floor(cy) - rad), y1 = Math.min(H - 1, Math.floor(cy) + rad);
    if (x0 > x1 || y0 > y1) return;
    const s2 = 1 / (Math.SQRT2 * sig);
    const wxs = [], wys = [];
    for (let xx = x0; xx <= x1; xx++) wxs.push(0.5 * (erf((xx + 1 - cx) * s2) - erf((xx - cx) * s2)));
    for (let yy = y0; yy <= y1; yy++) wys.push(0.5 * (erf((yy + 1 - cy) * s2) - erf((yy - cy) * s2)));
    for (let yy = y0; yy <= y1; yy++) {
      const wy = wys[yy - y0];
      if (wy < 1e-5) continue;
      for (let xx = x0; xx <= x1; xx++) {
        const w = wy * wxs[xx - x0];
        if (w < 1e-6) continue;
        const o = (yy * W + xx) * 3;
        f[o] += er * w; f[o + 1] += eg * w; f[o + 2] += eb * w;
      }
    }
  };
  // star colours: mostly white, some blue-white, some pale gold/orange (desaturated)
  const starCol = (warmBias) => {
    const q = R() * (1 - 0.35 * warmBias) + 0.35 * warmBias;
    if (q < 0.30) return [0.80, 0.88, 1.0];
    if (q < 0.62) return [0.95, 0.96, 1.0];
    if (q < 0.84) return [1.0, 0.95, 0.86];
    return [1.0, 0.84, 0.66];
  };
  const area = S * S;
  // brightness from a power law: lots of faint stars, very few bright ones
  const flux = (lo, alpha, cap) => Math.min(cap, lo * Math.pow(1 - R() * 0.99999, -1 / alpha));
  const place = (x, y, fl, warmBias) => {
    const px = x * W, py = y * W;
    if (px < 0 || py < 0 || px >= W || py >= H) return;
    const k = Math.floor(py) * W + Math.floor(px);
    const tr = Math.exp(-tau[k] * 1.15);
    if (tr < 0.02) return;
    const e = fl * tr;
    // apparent size grows a little with brightness, like real optics
    const sig = S * (0.48 + 0.16 * Math.log10(1 + e / 20));
    const col = starCol(warmBias);
    const E = e * area * 2 * Math.PI * (0.48 * 0.48);
    // a dust-reddened star is warmer
    const red = 1 - Math.min(0.4, tau[k] * 0.25);
    add(px, py, sig, E * col[0], E * col[1] * (0.5 + 0.5 * red), E * col[2] * red);
    if (e > 160) {                             // soft bloom for the handful of bright ones
      const hb = (e - 160) * area * 0.9;
      add(px, py, sig * 4.5, hb * col[0], hb * col[1], hb * col[2] * red);
    }
  };
  const Hn = H / W;
  // 1) general field, everywhere (a bit thinner in the calm top left)
  const nField = 24000;
  for (let n = 0; n < nField; n++) {
    const x = R(), y = R() * Hn;
    const calm = 1 - 0.45 * Math.exp(-((x - 0.08) ** 2 + (y - 0.05) ** 2) / 0.05);
    if (R() > calm) continue;
    place(x, y, flux(7, 1.2, 260), 0);
  }
  // 2) the Milky Way's resolved stars: placed by the star-light density (rejection sampling),
  //    so they crowd into the star clouds and thin out over the dust
  const nBand = 300000;
  let placed = 0, tries = 0;
  while (placed < nBand && tries < nBand * 30) {
    tries++;
    const x = R(), y = R() * Hn;
    const k = Math.min(H - 1, Math.floor(y * W)) * W + Math.min(W - 1, Math.floor(x * W));
    const p = Math.min(1, Math.pow(lum[k] / 1.4, 1.5) * Math.exp(0.9 * fbm(n2e, x * 22 + 3, y * 22 - 8, 4, 1e9) - 0.1));
    if (R() > p) continue;
    placed++;
    const bz = Math.exp(-((x - CX) ** 2 + (y - CY) ** 2) / 0.012);
    place(x, y, flux(3.5, 1.35, 200), bz);
  }
  // 2b) unresolved-ish micro stars in the band: they give the star clouds their grain
  placed = 0; tries = 0;
  while (placed < 520000 && tries < 520000 * 30) {
    tries++;
    const x = R(), y = R() * Hn;
    const k = Math.min(H - 1, Math.floor(y * W)) * W + Math.min(W - 1, Math.floor(x * W));
    if (R() > Math.min(1, Math.pow(lum[k] / 1.2, 1.3) * Math.exp(0.9 * fbm(n2e, x * 22 + 3, y * 22 - 8, 4, 1e9) - 0.1))) continue;
    placed++;
    place(x, y, 1.4 + 2.6 * R() * R(), 0.5);
  }
  // 2c) the knots' own resolved stars: denser and a little brighter
  for (const n of knots) {
    const cnt = Math.round(14000 * n.a * (n.r / 0.017) ** 2);
    for (let q = 0; q < cnt; q++) {
      const rr = n.r * 0.8 * Math.sqrt(-2 * Math.log(1 - R() * 0.9999)), an = R() * 6.2832;
      place(n.x + rr * Math.cos(an), n.y + rr * Math.sin(an), flux(3, 1.35, 150), 0.3);
    }
  }
  // 3) a carpet of very faint stars over the whole sky, the way a long exposure records it
  const nFaint = 140000;
  for (let n = 0; n < nFaint; n++) {
    const x = R(), y = R() * Hn;
    place(x, y, 1.2 + 2.2 * R() * R(), 0);
  }
  // fine sensor-like grain (scaled with brightness, like shot noise). It also stops the WebP
  // encoder from flattening the dark sky into visible blocks.
  let gs = 987654321;
  const rnd = () => { gs ^= gs << 13; gs ^= gs >>> 17; gs ^= gs << 5; return (gs >>> 0) / 4294967296; };
  for (let k = 0; k < W * H; k++) {
    const o = k * 3;
    const lumv = 0.3 * f[o] + 0.55 * f[o + 1] + 0.15 * f[o + 2];
    const amp = 0.9 + 0.025 * lumv;
    const nz = (rnd() + rnd() + rnd() - 1.5) * amp;
    const cz = (rnd() - 0.5) * 0.35 * amp;   // a whisper of colour noise
    f[o] += nz + cz; f[o + 1] += nz; f[o + 2] += nz - cz;
  }
  return f;
}
