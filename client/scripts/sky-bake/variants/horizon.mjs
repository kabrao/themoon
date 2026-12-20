// "Over the hills": a long-exposure landscape astrophoto. The Milky Way rises from behind
// distant hills just right of center and arches up toward the top right, with star clouds,
// dark dust lanes and a warm core near the horizon. Faint airglow and a far-off town glow sit
// on the horizon, and stars thin and redden toward it (extinction).
//
// Everything is placed in coordinates normalised by the width (nx = x / W, ny = y / W), so the
// picture is the same at any size. Light is added up in linear units and only turned into
// display values at the very end, so stars and glows mix like they do on a camera sensor.

// ---------- noise: hashed gradient noise, no lattice period, so it never tiles ----------
const GX = new Float32Array(256), GY = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const a = (i / 256) * Math.PI * 2 + 0.37;
  GX[i] = Math.cos(a);
  GY[i] = Math.sin(a);
}
function hash(ix, iy, seed) {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) & 255;
}
function gnoise(x, y, seed) {
  const fx = Math.floor(x), fy = Math.floor(y);
  const tx = x - fx, ty = y - fy;
  const u = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
  const v = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
  const h00 = hash(fx, fy, seed), h10 = hash(fx + 1, fy, seed);
  const h01 = hash(fx, fy + 1, seed), h11 = hash(fx + 1, fy + 1, seed);
  const a = GX[h00] * tx + GY[h00] * ty;
  const b = GX[h10] * (tx - 1) + GY[h10] * ty;
  const c = GX[h01] * tx + GY[h01] * (ty - 1);
  const d = GX[h11] * (tx - 1) + GY[h11] * (ty - 1);
  const ab = a + (b - a) * u, cd = c + (d - c) * u;
  return (ab + (cd - ab) * v) * 1.41;
}
// fbm with a rotation between octaves (hides the grid direction)
const RC = Math.cos(0.83), RS = Math.sin(0.83);
function fbm(x, y, oct, seed, gain = 0.5) {
  let t = 0, a = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    t += a * gnoise(x, y, seed + i * 101);
    norm += a;
    const nx = (x * RC - y * RS) * 2.01 + 3.1, ny = (x * RS + y * RC) * 2.01 - 1.7;
    x = nx; y = ny; a *= gain;
  }
  return t / norm;
}
// ridged fbm: sharp bright creases, used (inverted) for dust filaments
function ridged(x, y, oct, seed) {
  let t = 0, a = 1, norm = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(gnoise(x, y, seed + i * 131));
    n *= n;
    n *= w;
    w = Math.min(1, n * 1.6);
    t += a * n; norm += a;
    const nx = (x * RC - y * RS) * 2.03 - 5.3, ny = (x * RS + y * RC) * 2.03 + 2.9;
    x = nx; y = ny; a *= 0.52;
  }
  return t / norm;
}
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const toLin = (d) => Math.pow(d / 255, 2.2);
// erf (Abramowitz-Stegun 7.1.26), for pixel-area-integrated gaussians
function erf(x) {
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}

// ---------- the scene ----------
export function paint(W, H) {
  const S = W / 1920; // pixels per reference pixel
  const A = H / W; // picture height in width units
  const N = W * H;
  const sky = new Float32Array(N * 3); // linear light
  const tau = new Float32Array(N); // dust optical depth (for stars)
  const dens = new Float32Array(N); // band brightness before dust (where Milky Way stars go)

  // horizon line (in width units). The hills sit on it.
  const yH = 0.884 * A;

  // ---- hill ridgelines, per column with 4 sub-samples for anti-aliasing ----
  const SUB = 4;
  const layers = [
    // far, mid, near
    { base: 0.874, amp: 0.034, seed: 11, rough: 0.55, fine: 900, col: [11, 15, 25], haze: 1 },
    { base: 0.9, amp: 0.045, seed: 23, rough: 0.6, fine: 1400, col: [6, 8, 14], haze: 0.45 },
    { base: 0.935, amp: 0.06, seed: 37, rough: 0.62, fine: 2200, col: [2.4, 3.0, 5.5], haze: 0.12 },
  ];
  const ridge = layers.map((L) => {
    const r = new Float32Array(W * SUB);
    for (let i = 0; i < W * SUB; i++) {
      const nx = (i + 0.5) / SUB / W;
      // big shapes: a few soft ridges and valleys, plus ridged peaks, plus fine jaggedness
      let h = 0.55 * fbm(nx * 2.2, L.seed * 0.37, 3, L.seed);
      h += 0.45 * (ridged(nx * 5.5, L.seed * 1.3, 5, L.seed + 7) - 0.45);
      // fine detail (rocks, tree tops on the near ridge) in absolute width units
      h += 0.14 * (ridged(nx * 19, L.seed * 2.1, 4, L.seed + 30) - 0.4);
      h += 0.045 * fbm(nx * L.fine * 0.12, L.seed + 0.5, 5, L.seed + 50, L.rough);
      // keep a lower notch where the galactic core comes up (x ~ 0.62)
      h -= 0.35 * Math.exp(-Math.pow((nx - 0.63) / 0.12, 2));
      // the near ridge climbs toward the left edge, framing the picture
      if (L.seed === 37) h += 0.5 * sstep(0.35, 0.0, nx) + 0.25 * sstep(0.8, 1.05, nx);
      if (L.seed === 23) h += 0.25 * sstep(0.55, 0.95, nx);
      r[i] = (L.base - L.amp * h * 1.6) * A * W; // in pixels (y of ridge)
    }
    return r;
  });

  // ---- Milky Way frame ----
  const B = [0.6, yH + 0.03]; // base of the band (core, a bit below the horizon)
  const T = [0.94, -0.08];
  const bx = T[0] - B[0], by = T[1] - B[1], blen = Math.hypot(bx, by);
  const ux = bx / blen, uy = by / blen;
  const core = [0.6, yH + 0.005];

  // per-row extinction (airmass) and sky gradient
  const extR = new Float32Array(H), extG = new Float32Array(H), extB = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    const ny = (y + 0.5) / W;
    const alt = Math.max(0.3, (65 * (yH - ny)) / yH); // degrees above the horizon
    const s = Math.sin((alt * Math.PI) / 180);
    const X = Math.min(14, 1 / (s + 0.15 * Math.pow(alt + 3.885, -1.253)));
    extR[y] = Math.pow(10, -0.4 * 0.09 * (X - 1));
    extG[y] = Math.pow(10, -0.4 * 0.13 * (X - 1));
    extB[y] = Math.pow(10, -0.4 * 0.19 * (X - 1));
  }

  const skyTop = [7, 10, 19].map(toLin);
  const skyLow = [13, 18, 31].map(toLin);
  const airglow = [0.58, 1.0, 0.6].map((v) => v * toLin(18));
  const amberGlow = [1.0, 0.78, 0.45].map((v) => v * toLin(15));
  const town = [1.0, 0.64, 0.36].map((v) => v * toLin(44));
  const townX = 0.17;

  for (let y = 0; y < H; y++) {
    const ny = (y + 0.5) / W;
    const hgt = (yH - ny) / yH; // 1 at top, 0 at horizon
    const er = Math.sqrt(extR[y]), eg = Math.sqrt(extG[y]), eb = Math.sqrt(extB[y]);
    const eM = Math.pow(extG[y], 0.35), erM = eM * 1.02, egM = eM, ebM = eM * 0.95;
    for (let x = 0; x < W; x++) {
      const nx = (x + 0.5) / W;
      const k = (y * W + x) * 3;
      // --- background sky: deep blue-black, a little lighter toward the horizon ---
      const g = Math.pow(clamp01(1 - hgt), 2.4);
      let r = skyTop[0] + (skyLow[0] - skyTop[0]) * g;
      let gg = skyTop[1] + (skyLow[1] - skyTop[1]) * g;
      let b = skyTop[2] + (skyLow[2] - skyTop[2]) * g;
      // very large, faint sky variation so it isn't a flat gradient
      const big = fbm(nx * 1.3, ny * 1.3, 3, 901);
      const bm = 1 + 0.12 * big;
      r *= bm; gg *= bm; b *= bm;
      // airglow: thin desaturated green band a few degrees up, with slow banding of its own
      const hy = (yH - ny) / A; // height above horizon as fraction of picture height
      const ag = Math.exp(-Math.pow((hy - 0.05) / 0.04, 2)) * (0.75 + 0.35 * fbm(nx * 3, hy * 4, 3, 77));
      const agLow = Math.exp(-Math.pow(hy / 0.035, 2)) * (0.85 + 0.25 * fbm(nx * 5, 3.3, 2, 78));
      r += airglow[0] * ag + amberGlow[0] * agLow;
      gg += airglow[1] * ag + amberGlow[1] * agLow;
      b += airglow[2] * ag + amberGlow[2] * agLow;
      // distant town glow on the left horizon
      const tdx = (nx - townX) / 0.2, tdy = Math.max(0, hy) / 0.075;
      const tw = Math.exp(-tdx * tdx - tdy) * (0.85 + 0.15 * fbm(nx * 4, hy * 6, 2, 55));
      r += town[0] * tw; gg += town[1] * tw; b += town[2] * tw;

      // --- Milky Way ---
      const px = nx - B[0], py = ny - B[1];
      const s = (px * ux + py * uy) / blen; // 0 at base, 1 at top right
      let d = px * -uy + py * ux; // signed distance across the band
      d -= 0.05 * s * (1 - s); // slight arch
      d += 0.012 * fbm(s * 3, 7.7, 3, 333); // wobble
      const wid = 0.075 + 0.045 * (1 - clamp01(s)) + 0.012 * fbm(s * 4, 1.1, 2, 444);
      const env = Math.exp(-Math.pow(d / (wid * 2.6), 2));
      let dust = 0;
      if (env > 0.002) {
        // domain warp for flowing star clouds
        // band frame (along, across), stretched along the galactic plane like real star clouds
        const ga = s * blen * 0.75, gc = d * 1.35;
        const wx = ga * 3 + 0.9 * fbm(nx * 3.5, ny * 3.5, 3, 501);
        const wy = gc * 3 + 0.9 * fbm(nx * 3.5 + 7, ny * 3.5, 3, 502);
        const cl = fbm(wx * 2.2, wy * 2.2, 6, 510, 0.55); // -1..1
        let clouds = clamp01(0.45 + 1.1 * cl);
        clouds = clouds * clouds * (1.6 - 0.6 * clouds);
        const knots = Math.pow(clamp01(fbm(wx * 5, wy * 5, 4, 515) * 1.3 + 0.2), 2); // smaller bright star clouds
        // granular texture at two fine scales, so a 100% crop still shows structure
        const g1 = fbm(nx * 34, ny * 34, 3, 520), g2 = fbm(nx * 140, ny * 140, 2, 521);
        const mottle = Math.max(0.25, 0.85 + 0.4 * g1 + 0.12 * g2);
        const glowCore = Math.exp(-Math.pow(d / wid, 2));
        const glowWide = Math.exp(-Math.pow(d / (wid * 2.2), 2));
        const along = 0.55 + 0.45 * Math.exp(-Math.pow(Math.max(0, s) / 0.45, 2));
        const fadeTop = sstep(1.12, 0.75, s);
        const I = (glowCore * (0.12 + 1.25 * clouds + 0.8 * knots * clouds) * mottle + glowWide * 0.09 * (0.8 + 0.3 * g1)) * along * fadeTop;
        // galactic bulge near the horizon: warm, bright, round
        const cdx = (nx - core[0]) / 0.115, cdy = (ny - core[1]) / 0.1;
        const bulgeG = Math.exp(-(cdx * cdx + cdy * cdy));
        const bulge = Math.pow(bulgeG, 1.5) * (0.5 + 0.6 * clouds + 0.4 * knots) * mottle * 1.1;
        dens[y * W + x] = I + bulge * 1.3;
        // dust: a main rift down the band, plus filaments and patches with defined edges
        const off = 0.18 * wid * fbm(s * 5, 3.3, 3, 610) - 0.1 * wid;
        const riftW = wid * (0.24 + 0.12 * fbm(s * 6, 9.1, 2, 611));
        const rift = Math.exp(-Math.pow((d - off) / riftW, 2)) * sstep(-0.25, -0.05, s) * sstep(0.95, 0.55, s);
        const da = s * blen * 0.6, dc = d * 1.5;
        const dwx = da * 6 + 0.6 * fbm(nx * 5, ny * 5, 3, 620) + 0.09 * fbm(nx * 30, ny * 30, 3, 622);
        const dwy = dc * 6 + 0.6 * fbm(nx * 5 + 3, ny * 5, 3, 621) + 0.09 * fbm(nx * 30 + 5, ny * 30, 3, 623);
        const fil = ridged(dwx * 2.2, dwy * 2.2, 6, 630);
        const fil2 = ridged(dwx * 5.5 + 9, dwy * 5.5, 4, 635);
        const patches = sstep(0.02, 0.15, fbm(dwx * 1.4, dwy * 1.4, 7, 640));
        const brk = clamp01(0.55 + 0.9 * fbm(nx * 9, ny * 9, 3, 650));
        const fineD = fbm(nx * 90, ny * 90, 3, 660) + 0.5 * fbm(nx * 260, ny * 260, 2, 661);
        dust =
          rift * (0.95 + 0.7 * patches) * (0.5 + 0.5 * brk) * (0.7 + 0.5 * Math.pow(fil, 1.5)) +
          Math.pow(fil, 3) * 1.4 * glowWide * (0.25 + 0.75 * patches) +
          Math.pow(fil2, 3) * 0.8 * glowWide * patches +
          patches * 0.38 * glowWide;
        // the core gets its own crisp lanes rising out of the horizon
        const cl1 = ridged(dc * 6 + 2 + 0.3 * fbm(nx * 8, ny * 8, 3, 681), da * 2.2, 5, 680);
        dust += bulgeG * (Math.pow(sstep(0.6, 0.92, cl1), 1.3) * 1.5 + sstep(0.12, 0.3, fbm(dwx * 1.6, dwy * 1.6, 6, 690)) * 0.8);
        dust *= env * Math.max(0, 0.85 + 0.5 * fineD);
        const Tr = Math.exp(-dust * 0.88), Tg = Math.exp(-dust * 0.95), Tb = Math.exp(-dust);
        // colour: blue-white band, warmer toward the core
        const warm = clamp01(bulge * 1.2 + (1 - clamp01(s * 1.8)) * 0.4);
        const amp = toLin(51);
        const bulgeAmp = toLin(118);
        r += (I * amp * (0.84 + 0.2 * warm) + bulge * bulgeAmp * 1.0) * Tr * erM;
        gg += (I * amp * (0.94 + 0.04 * warm) + bulge * bulgeAmp * 0.94) * Tg * egM;
        b += (I * amp * (1.14 - 0.24 * warm) + bulge * bulgeAmp * 0.84) * Tb * ebM;
        // faint reddish emission patches near the core (very restrained)
        const em = Math.pow(clamp01(fbm(nx * 7 + 4, ny * 7, 4, 700) * 1.6 - 0.25), 2) * glowCore * sstep(0.6, 0.1, s);
        r += em * toLin(14) * 0.9 * Tr * er;
        gg += em * toLin(14) * 0.25 * Tg * eg;
        b += em * toLin(14) * 0.35 * Tb * eb;
      }
      tau[y * W + x] = dust;
      // vignette (lens fall-off)
      const vx = nx - 0.5, vy = (ny - A * 0.5) / A;
      const vig = 1 - 0.28 * (vx * vx * 1.6 + vy * vy * 1.2);
      sky[k] = r * vig;
      sky[k + 1] = gg * vig;
      sky[k + 2] = b * vig;
    }
  }

  // ---- stars ----
  const R = rng(20261219);
  const SQ2 = Math.SQRT2;
  const wxBuf = new Float32Array(400), wyBuf = new Float32Array(400);
  let fMin = 0.0022;
  function splat(cx, cy, flux, sigRef, cr, cg, cb) {
    // cx, cy in pixels; flux in reference-pixel units (so it scales with area)
    const sig = sigRef * S;
    const F = flux * S * S;
    const rad = Math.ceil(sig * 3.2);
    const x0 = Math.floor(cx) - rad, y0 = Math.floor(cy) - rad;
    const n = rad * 2 + 2;
    if (n > 400) return;
    for (let i = 0; i < n; i++) {
      const a = (x0 + i - cx) / (sig * SQ2), b2 = (x0 + i + 1 - cx) / (sig * SQ2);
      wxBuf[i] = 0.5 * (erf(b2) - erf(a));
      const c = (y0 + i - cy) / (sig * SQ2), e = (y0 + i + 1 - cy) / (sig * SQ2);
      wyBuf[i] = 0.5 * (erf(e) - erf(c));
    }
    for (let j = 0; j < n; j++) {
      const yy = y0 + j;
      if (yy < 0 || yy >= H) continue;
      const wy = wyBuf[j] * F;
      if (wy < 1e-7) continue;
      const er = extR[yy], eg = extG[yy], eb = extB[yy];
      for (let i = 0; i < n; i++) {
        const xx = x0 + i;
        if (xx < 0 || xx >= W) continue;
        const w = wxBuf[i] * wy;
        if (w < 1e-7) continue;
        const p = yy * W + xx;
        const t = tau[p];
        const k = p * 3;
        sky[k] += w * cr * er * Math.exp(-t * 0.8);
        sky[k + 1] += w * cg * eg * Math.exp(-t * 0.91);
        sky[k + 2] += w * cb * eb * Math.exp(-t);
      }
    }
  }
  function starColor() {
    const q = R();
    // mostly white-blue with some yellow / orange, kept gentle
    if (q < 0.18) return [1.0, 0.86, 0.7];
    if (q < 0.4) return [1.0, 0.95, 0.86];
    if (q < 0.75) return [0.92, 0.96, 1.0];
    return [0.82, 0.9, 1.04];
  }
  function sampleFlux(alpha, cap) {
    const u = Math.max(1e-6, R());
    return Math.min(cap, fMin * Math.pow(u, -1 / alpha));
  }
  function sigFor(f) {
    return 0.48 + 0.32 * clamp01(Math.log10(f / 0.0011) / 2.9);
  }
  // keep the top-left (greeting) calm: fewer and fainter stars there
  const calm = (nx, ny) => 1 - 0.45 * Math.exp(-Math.pow(nx / 0.28, 2) - Math.pow(ny / (0.22 * A), 2));

  // background field, uniform
  const nBg = 115000;
  fMin = 0.0011;
  for (let i = 0; i < nBg; i++) {
    const nx = R(), ny = R() * A;
    const f = sampleFlux(1.22, 1.4) * calm(nx, ny);
    const c = starColor();
    if (ny > 0.95 * A) continue;
    splat(nx * W, ny * W, f, sigFor(f * extG[Math.min(H - 1, (ny * W) | 0)]), c[0], c[1], c[2]);
  }
  // Milky Way stars, placed by rejection against the band's own brightness map
  const nMw = 2000000;
  fMin = 0.0024;
  let placed = 0, tries = 0;
  while (placed < nMw && tries < nMw * 40) {
    tries++;
    const x = R() * W, y = R() * H;
    const p = Math.min(1, dens[(y | 0) * W + (x | 0)] * 0.42);
    if (p <= 0 || R() > p) continue;
    placed++;
    const f = sampleFlux(1.55, 0.5);
    const c = starColor();
    splat(x, y, f, sigFor(f), c[0], c[1], c[2]);
  }
  // a handful of bright stars with a soft photographic bloom
  const bright = [];
  while (bright.length < 14) {
    const nx = 0.03 + R() * 0.94, ny = (0.04 + R() * 0.74) * A;
    if (nx < 0.34 && ny < 0.3 * A) continue; // calm corner
    if (bright.some((b) => Math.hypot(b[0] - nx, b[1] - ny) < 0.09)) continue;
    bright.push([nx, ny]);
  }
  for (const [nx, ny] of bright) {
    const f = 0.7 + R() * 1.6;
    const c = starColor();
    splat(nx * W, ny * W, f, 0.95, c[0], c[1], c[2]);
    splat(nx * W, ny * W, f * 0.06, 3.2, c[0], c[1], c[2]);
    splat(nx * W, ny * W, f * 0.03, 9, c[0], c[1], c[2]);
  }

  // ---- hills, composited far to near ----
  const covs = new Float32Array(3);
  const townL = town.map((v) => v * 0.5);
  for (let x = 0; x < W; x++) {
    const nx = (x + 0.5) / W;
    const townW = Math.exp(-Math.pow((nx - townX) / 0.22, 2));
    for (let li = 0; li < 3; li++) {
      const rr = ridge[li];
      let top = Infinity;
      for (let s = 0; s < SUB; s++) top = Math.min(top, rr[x * SUB + s]);
      layers[li].top = Math.floor(top);
    }
    const yStart = Math.max(0, Math.min(layers[0].top, layers[1].top, layers[2].top));
    for (let y = yStart; y < H; y++) {
      const k = (y * W + x) * 3;
      let r = sky[k], g = sky[k + 1], b = sky[k + 2];
      for (let li = 0; li < 3; li++) {
        const L = layers[li], rr = ridge[li];
        let cov = 0;
        for (let s = 0; s < SUB; s++) cov += clamp01(y + 1 - rr[x * SUB + s]);
        cov /= SUB;
        if (cov <= 0) continue;
        // depth below this ridge (in reference pixels): haze is strongest at the ridge top
        const depth = (y - rr[x * SUB + 1]) / S;
        const hz = L.haze * Math.exp(-Math.max(0, depth) / 60);
        const texture = 1 + 0.18 * fbm(nx * 40, (y / W) * 40, 3, 900 + li) * (li === 2 ? 0.3 : 1);
        const base = L.col;
        let hr = toLin(base[0]) * texture * (0.75 + 0.25 * hz) + townL[0] * townW * hz * hz * 1.2;
        let hg = toLin(base[1]) * texture * (0.75 + 0.25 * hz) + townL[1] * townW * hz * hz * 1.2;
        let hb = toLin(base[2]) * texture * (0.75 + 0.25 * hz) + townL[2] * townW * hz * hz * 1.2;
        r += (hr - r) * cov; g += (hg - g) * cov; b += (hb - b) * cov;
      }
      sky[k] = r; sky[k + 1] = g; sky[k + 2] = b;
    }
  }

  // ---- to display values ----
  const out = sky;
  for (let i = 0; i < N * 3; i++) {
    const L = out[i];
    const c = 1 - Math.exp(-L * 1.0);
    out[i] = 255 * Math.pow(c, 1 / 2.2);
  }
  return out;
}
