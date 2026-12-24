import * as THREE from 'three';
import { rng } from '../../../lib/sky';
import { Screen, clamp, ease, type Layout, type View, type World } from './engine';
import { Stations } from './stations';

/**
 * Black hole: home hangs in front of one that fills the window, and you can turn it.
 *
 * Light near a black hole runs along curves. Following every pixel's ray for every picture would be far too
 * much work, but a black hole that doesn't spin is the same from every side: each ray stays in one flat
 * plane, and its path depends on one number only, how far off the middle it was aimed (`b`). So all the
 * paths there are fit in one small table (how far out is a ray, after going round by an angle), made once.
 * Where a ray meets the disc is then a single look-up, from any side, at any size. That's what lets the view
 * drift, lean and be dragged around live.
 *
 * Lengths are in units of the hole's own radius (the horizon is at 1).
 */

/** rays aimed closer to the middle than this never come back: the edge of the dark */
const EDGE = 1.5 * Math.sqrt(3);
const IN = 2.9;
const OUT = 12.5;
/** how far away we are */
const FAR = 46;
const B_MAX = 26;
const PHI_MAX = Math.PI * 3.05;
const NB = 1024;
const NP = 768;

/** Every path light can take past the hole. Red: 1 / distance; green: how fast that changes with the angle. */
function paths() {
  const px = new Float32Array(NB * NP * 2);
  const out = new Float32Array(NB);
  const sub = 2;
  const h = PHI_MAX / (NP - 1) / sub;
  const acc = (u: number) => -u + 1.5 * u * u;
  for (let i = 0; i < NB; i++) {
    // close together near the edge of the dark, where a hair's breadth decides everything
    const t = (i / (NB - 1)) * 2 - 1;
    const b = Math.max(1e-3, t < 0 ? EDGE * (1 - t * t) : EDGE + (B_MAX - EDGE) * t * t);
    let u = 1 / FAR;
    let v = Math.sqrt(1 / (b * b) - u * u + u * u * u);
    let state = 0; // 1 fell in, 2 got away
    for (let j = 0; j < NP; j++) {
      const o = (j * NB + i) * 2;
      px[o] = state === 1 ? 1.4 : state === 2 ? -0.02 : u;
      px[o + 1] = state ? 0 : v;
      for (let k = 0; k < sub && !state; k++) {
        const v2 = v + acc(u) * h * 0.5;
        const a2 = acc(u + v * h * 0.5);
        const v3 = v + a2 * h * 0.5;
        const a3 = acc(u + v2 * h * 0.5);
        const v4 = v + a3 * h;
        const a4 = acc(u + v3 * h);
        const nu = u + ((v + 2 * v2 + 2 * v3 + v4) * h) / 6;
        const nv = v + ((acc(u) + 2 * a2 + 2 * a3 + a4) * h) / 6;
        if (nu > 1.4) state = 1;
        else if (nu < 0) {
          state = 2;
          out[i] = (j * sub + k + u / (u - nu)) * h; // the direction it leaves in, for the stars behind
        }
        u = nu;
        v = nv;
      }
    }
  }
  const tex = (data: Float32Array, w: number, hh: number, format: THREE.PixelFormat) => {
    const x = new THREE.DataTexture(data, w, hh, format, THREE.FloatType);
    x.minFilter = x.magFilter = THREE.LinearFilter;
    x.needsUpdate = true;
    return x;
  };
  return { path: tex(px, NB, NP, THREE.RGFormat), out: tex(out, NB, 1, THREE.RedFormat) };
}

const f = (v: number) => v.toFixed(5);

const SHADE = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uPath, uOut, uGas;
uniform float uT, uUnit; uniform vec2 uHalf, uAt; uniform mat3 uCam; uniform vec4 uShade;
const float TAU = 6.2831853;
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

/** the gas at a point of the disc (flat coordinates), and how much of the light behind it it stops */
vec4 gas(vec2 P, vec2 dx, vec2 dy, float slope, float along){
  float r = length(P);
  float soft = max(abs(dot(P, dx)), abs(dot(P, dy))) / r * .8;
  if (r < ${f(IN)} - soft || r > ${f(OUT)}) return vec4(0.);
  float a = atan(P.y, P.x) / TAU, v = log(r / ${f(IN)}) / ${f(Math.log(OUT / IN))};
  // one pixel's reach on the disc, in turns and in depth: the gas is only as fine as the screen can show
  float ir = 1. / (r * r), kv = 1. / ${f(Math.log(OUT / IN))};
  vec2 gx = vec2((P.x * dx.y - P.y * dx.x) * ir / TAU, dot(P, dx) * ir * kv), gy = vec2((P.x * dy.y - P.y * dy.x) * ir / TAU, dot(P, dy) * ir * kv);
  // the gas nearer in goes round faster. Turning it for good would wind it into a blur, so there are
  // two copies half a beat apart, each fading out before it has wound up too far
  float w = 1.15 / pow(r, 1.5), P0 = 26.;
  float broad = 0., fine = 0.;
  for (int i = 0; i < 2; i++) {
    float b = uT / P0 + float(i) * .5, ff = fract(b), k = 1. - abs(ff * 2. - 1.);
    // it trails behind itself in long spirals
    float turn = a + (w * (ff - .5) * P0) / TAU - .62 * v + float(i) * .37 + floor(b) * .381;
    vec2 q = vec2(turn, v);
    vec4 t1 = textureGrad(uGas, q * vec2(1., 1.), gx, gy);
    vec4 t2 = textureGrad(uGas, q * vec2(3., 2.) + vec2(.31, .17), gx * vec2(3., 2.), gy * vec2(3., 2.));
    broad += k * t1.r; fine += k * (t1.g * .5 + t2.g * .5);
  }
  // where both copies are half there the contrast drops: put it back
  broad = smoothstep(.22, .78, broad); fine = smoothstep(.2, .8, fine);
  float lanes = mix(broad, fine, .52);
  float rim = smoothstep(${f(IN)} - soft, ${f(IN + 0.5)} + soft, r), far = 1. - smoothstep(${f(OUT * 0.36)}, ${f(OUT * 0.98)}, r + (broad - .5) * 3.4);
  float dens = rim * far * (.05 + 1.25 * lanes * lanes);
  float heat = pow(${f(IN)} / r, 1.7);
  // coming toward us it's brighter and whiter, going away it's dimmer and redder
  float beta = sqrt(.5 / (r - 1.)), g = sqrt(max(1. - 1.5 / r, .01)) / (1. - .62 * beta * along);
  float hot = heat * (.35 + 1.1 * lanes) * pow(g, 3.) * 2.2;
  float k = clamp(pow(hot, .42), 0., 1.25);
  vec3 c = mix(vec3(.4, .11, .045), vec3(.98, .47, .17), smoothstep(.12, .5, k));
  c = mix(c, vec3(1., .74, .43), smoothstep(.42, .84, k));
  c = mix(c, vec3(1., .9, .74), smoothstep(.8, 1.25, k));
  float tau = dens * (.55 + .5 / (abs(slope) + .16));
  return vec4(c * (hot * 2.6 + .03), 1. - exp(-tau));
}

vec3 stars(vec3 d){
  // on the faces of a cube, so there's no pole for them to bunch up around
  vec3 ad = abs(d); vec2 q; float face;
  if (ad.x > ad.y && ad.x > ad.z) { q = d.yz / d.x; face = d.x > 0. ? 0. : 1.; }
  else if (ad.y > ad.z) { q = d.xz / d.y; face = d.y > 0. ? 2. : 3.; }
  else { q = d.xy / d.z; face = d.z > 0. ? 4. : 5.; }
  vec3 c = vec3(0.);
  // gravity moves the stars about but they stay points: measure in screen pixels, not in sky
  vec2 jx = dFdx(q), jy = dFdy(q); float det = jx.x * jy.y - jx.y * jy.x;
  if (abs(det) < 1e-13) return c;
  float room = smoothstep(9., 1.5, abs(det) * uUnit * uUnit * 900.);
  for (int l = 0; l < 3; l++) {
    float n = l == 0 ? 11. : l == 1 ? 27. : 58.;
    vec2 g = q * n + float(l) * 7.3 + face * 31.7, id = floor(g);
    float z = h1(id);
    if (z < (l == 0 ? .7 : .5)) continue;
    vec2 at = vec2(h1(id + 2.3), h1(id + 5.9)) * .8 + .1;
    vec2 e = (g - id - at) / n; float d2 = length(vec2(e.x * jy.y - e.y * jy.x, e.y * jx.x - e.x * jx.y) / det);
    float m = h1(id + 4.4), b = (l == 0 ? 2.2 : l == 1 ? .8 : .32) * (.3 + m * m), size = l == 0 ? 1.1 + m * .5 : .95;
    c += mix(vec3(.72, .83, 1.), vec3(1., .86, .7), h1(id + 9.)) * b * room * exp(-d2 * d2 / (size * size)) * (.8 + .2 * sin(uT * (.4 + z) + z * 80.));
  }
  return c;
}

float col(float b){
  float x = b < ${f(EDGE)} ? .5 - .5 * sqrt(1. - b / ${f(EDGE)}) : .5 + .5 * sqrt((min(b, ${f(B_MAX)}) - ${f(EDGE)}) / ${f(B_MAX - EDGE)});
  return (x * ${f(NB - 1)} + .5) / ${f(NB)};
}
float row(float p){ return (p / ${f(PHI_MAX)} * ${f(NP - 1)} + .5) / ${f(NP)}; }

void main(){
  vec2 q = ((vUv * 2. - 1.) * uHalf - uAt) / uUnit;
  float m = max(length(q), 1e-4);
  float b = ${f(FAR / Math.sqrt(1 - 1 / FAR))} * m / sqrt(m * m + ${f(FAR * FAR)});
  float bx = col(b);
  vec3 e1 = uCam[2], s = (uCam[0] * q.x + uCam[1] * q.y) / m;
  // the angle (going round from us) at which this ray's plane cuts the disc
  float ph = mod(atan(-e1.y, s.y), 3.14159265);
  // the chats' side and the strip with Your spaces stay quiet: only the stars go on there
  float quiet = mix(1., uShade.x, pow(smoothstep(uShade.y + .15, uShade.y, vUv.x), .45)) * mix(1., uShade.z, smoothstep(uShade.w, uShade.w * .3, vUv.y));
  vec3 c = vec3(0.); float open = 1.;
  for (int i = 0; i < 2; i++) {
    float p = ph + float(i) * 3.14159265;
    vec3 rh = cos(p) * e1 + sin(p) * s, th = -sin(p) * e1 + cos(p) * s;
    vec2 uv = texture(uPath, vec2(bx, row(p))).rg;
    float r = 1. / max(uv.x, .01);
    vec2 P = rh.xz * r, dx = dFdx(P), dy = dFdy(P);
    vec4 g = vec4(0.);
    if (i == 1 && b < ${f(EDGE + 0.7)}) {
      // the whole disc once more, squeezed into a few pixels round the dark: look several times inside each one
      const int N = 6;
      float px = 1.15 / uUnit / float(N);
      vec2 last = P;
      for (int j = 0; j <= N; j++) {
        vec2 v = texture(uPath, vec2(col(b + (float(j) - .5 * float(N)) * px), row(p))).rg;
        float R = 1. / max(v.x, .01);
        vec2 Q = rh.xz * R;
        if (j > 0 && v.x > ${f(1 / OUT)}) {
          vec3 dir = normalize(-v.y * R * rh + th);
          vec4 k = gas(Q, Q - last, th.xz * R * px, dir.y, dot(normalize(vec2(-Q.y, Q.x)), dir.xz));
          g += vec4(k.rgb * k.a, k.a);
        }
        last = Q;
      }
      g /= float(N);
      g.rgb /= max(g.a, 1e-4);
    } else if (uv.x > ${f(1 / OUT)} && open > .015) {
      vec3 dir = normalize(-uv.y * r * rh + th); // which way the light is going there
      g = gas(P, dx, dy, dir.y, dot(normalize(vec2(-P.y, P.x)), dir.xz));
    }
    // seen round the back and from below, it's dimmer: the words down there need the dark. It comes in as you
    // turn past the edge of the disc, so nothing jumps there
    float under = mix(1., .34, smoothstep(2.64, 3.14, p) * smoothstep(.2, -1.6, q.y) * smoothstep(${f(EDGE)}, ${f(EDGE + 0.6)}, m));
    c += open * g.rgb * g.a * quiet * under;
    open *= 1. - g.a;
  }
  // light that went right round the hole piles up in one thin ring at the edge of the dark
  float wide = max(.011, .62 / uUnit), off = (b - ${f(EDGE + 0.012)}) / wide;
  c += vec3(1., .8, .56) * exp(-off * off) * open * quiet * (.62 + .38 * dot(normalize(s), vec3(uCam[0]) * -.8)) * 1.5 * min(1., .02 / wide);
  if (b > ${f(EDGE)} && open > .02) {
    float e = texture(uOut, vec2(bx, .5)).r;
    vec3 d = normalize(cos(e) * e1 + sin(e) * s);
    vec3 st = stars(d);
    // a breath of far-off dust, so the dark isn't flat
    float cl = texture(uGas, d.xy * vec2(.23, .31) + .1).b * texture(uGas, d.zy * vec2(.37, .29) + .6).b;
    st += vec3(.016, .015, .024) * smoothstep(.16, .6, cl);
    c += st * open * smoothstep(${f(EDGE)}, ${f(EDGE + 0.05)}, b) * mix(.45, 1., quiet);
  }
  o = vec4(c, 1.);
}`;

const DOWN = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uFirst;
vec3 s(vec2 d){ vec3 c = texture(uTex, vUv + d * uPx).rgb; return uFirst > .5 ? min(c, vec3(9.)) : c; }
void main(){
  vec3 c = s(vec2(0.)) * .125;
  c += (s(vec2(-1., -1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1., 1.))) * .125;
  c += (s(vec2(-2., 0.)) + s(vec2(2., 0.)) + s(vec2(0., -2.)) + s(vec2(0., 2.))) * .0625;
  c += (s(vec2(-2., -2.)) + s(vec2(2., -2.)) + s(vec2(-2., 2.)) + s(vec2(2., 2.))) * .03125;
  o = vec4(c, 1.);
}`;

const UP = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
void main(){
  vec3 c = texture(uTex, vUv).rgb * 4.;
  c += (texture(uTex, vUv + vec2(-1., 0.) * uPx).rgb + texture(uTex, vUv + vec2(1., 0.) * uPx).rgb + texture(uTex, vUv + vec2(0., -1.) * uPx).rgb + texture(uTex, vUv + vec2(0., 1.) * uPx).rgb) * 2.;
  c += texture(uTex, vUv + vec2(-1., -1.) * uPx).rgb + texture(uTex, vUv + vec2(1., -1.) * uPx).rgb + texture(uTex, vUv + vec2(-1., 1.) * uPx).rgb + texture(uTex, vUv + vec2(1., 1.) * uPx).rgb;
  o = vec4(c / 16., 1.);
}`;

const FINISH = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex, uGlow; uniform float uT; uniform vec4 uDark[8]; uniform float uHow[8]; uniform vec2 uHalf;
float n(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 film(vec3 x){ return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main(){
  vec3 c = texture(uTex, vUv).rgb + texture(uGlow, vUv).rgb * .055;
  // a soft dark behind each room's words, and a lighter one behind its craft, so they stand out
  // whichever way the disc has been turned
  vec2 px = vUv * uHalf * 2.;
  for (int i = 0; i < 8; i++) { vec2 d = (px - uDark[i].xy) / max(uDark[i].zw, 1.); float r = dot(d, d); if (r < 4.) c *= 1. - uHow[i] * exp(-r * r); }
  c = pow(film(c * .62), vec3(.4545));
  o = vec4(c + (n(vUv * 917. + fract(uT)) - .5) / 160., 1.);
}`;

/** The gas, once, seamless round the disc. Red: broad lanes; green: fine threads; blue: soft cloud. */
function gasTexture() {
  const W = 2048;
  const H = 512;
  const R = rng(1409);
  const noise = (nx: number, ny: number, octaves: number, fall: number, ridge: boolean) => {
    const out = new Float32Array(W * H);
    let amp = 1;
    let total = 0;
    for (let o = 0; o < octaves; o++) {
      const g = new Float32Array(nx * ny).map(() => R());
      for (let y = 0; y < H; y++) {
        const fy = (y / H) * ny;
        const y0 = Math.floor(fy);
        let v = fy - y0;
        v = v * v * v * (v * (v * 6 - 15) + 10);
        const a = (y0 % ny) * nx;
        const b = ((y0 + 1) % ny) * nx;
        for (let x = 0; x < W; x++) {
          const fx = (x / W) * nx;
          const x0 = Math.floor(fx);
          let u = fx - x0;
          u = u * u * u * (u * (u * 6 - 15) + 10);
          const x1 = (x0 + 1) % nx;
          const n = (g[a + x0] * (1 - u) + g[a + x1] * u) * (1 - v) + (g[b + x0] * (1 - u) + g[b + x1] * u) * v;
          out[y * W + x] += amp * (ridge ? 1 - Math.abs(n * 2 - 1) : n);
        }
      }
      total += amp;
      amp *= fall;
      nx *= 2;
      ny *= 2;
    }
    // stretched to use the whole range
    let lo = 9;
    let hi = -9;
    for (let i = 0; i < out.length; i++) {
      out[i] /= total;
      if (out[i] < lo) lo = out[i];
      if (out[i] > hi) hi = out[i];
    }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
    return out;
  };
  const broad = noise(3, 9, 5, 0.55, false);
  const fine = noise(5, 44, 4, 0.6, true);
  const cloud = noise(6, 4, 5, 0.55, false);
  const px = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    px[i * 4] = broad[i] * 255;
    px[i * 4 + 1] = fine[i] * 255;
    px[i * 4 + 2] = cloud[i] * 255;
    px[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });

export async function makeHole(gl: THREE.WebGLRenderer): Promise<World> {
  const x = gl.getContext();
  if (!x.getExtension('EXT_color_buffer_float') || !x.getExtension('OES_texture_float_linear')) throw new Error('no float textures');
  return new Hole(Stations.load(gl));
}

const NOWHERE: [number, number] = [0, 0];

/** Where the view comes to rest: a little above the disc, and leaning. */
const REST = { el: 0.058, roll: -0.12 };

class Hole implements World {
  maxRatio = 1.5;
  private table = paths();
  private gas = gasTexture();
  private light = half();
  private glow = [0, 1, 2, 3, 4, 5].map(half);
  private size = { uHalf: { value: new THREE.Vector2() }, uAt: { value: new THREE.Vector2() }, uUnit: { value: 60 } };
  private shade = new Screen(SHADE, { ...this.size, uPath: { value: this.table.path }, uOut: { value: this.table.out }, uGas: { value: this.gas }, uT: { value: 0 }, uCam: { value: new THREE.Matrix3() }, uShade: { value: new THREE.Vector4() } });
  private down = new Screen(DOWN, { uTex: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  private up = new Screen(UP, { uTex: { value: null }, uPx: { value: new THREE.Vector2() } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  private finish = new Screen(FINISH, { uTex: { value: this.light.texture }, uGlow: { value: this.glow[0].texture }, uT: { value: 0 }, uHalf: this.size.uHalf, uDark: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uHow: { value: new Array(8).fill(0) } });

  private view: View = { w: 1, h: 1, ratio: 1, back: 1, phone: false };
  /** where its middle is, px from the window's top left, and how big the dark is */
  private at = { x: 0, y: 0, r: 0 };
  private goal = { x: 0, y: 0, r: 0 };
  private el = REST.el;
  private az = 0;
  private spin = { el: 0, az: 0 };
  private held = false;
  /** seconds since it was last touched */
  private alone = 99;
  private pointer = { x: 0, y: 0 };
  private leaning = { x: 0, y: 0 };
  private back = new THREE.Vector3();
  private right = new THREE.Vector3();
  private top = new THREE.Vector3();

  /** the spacecraft, once they've loaded */
  private craft: Stations | null = null;
  private berths: Layout['berths'] = [];
  private gone = false;
  whole: Promise<void>;

  constructor(craft: Promise<Stations>) {
    this.whole = craft.then((c) => {
      if (this.gone) return c.dispose();
      c.resize(this.view);
      c.place(this.berths);
      this.craft = c;
    });
  }

  resize(v: View) {
    this.view = v;
    const W = Math.round(v.w * v.back);
    const H = Math.round(v.h * v.back);
    this.light.setSize(W, H);
    this.glow.forEach((g, i) => g.setSize(Math.max(2, W >> (i + 1)), Math.max(2, H >> (i + 1))));
    this.size.uHalf.value.set(v.w / 2, v.h / 2);
    this.shade.mat.uniforms.uShade.value.set(...(v.phone ? [1, 0, 0.5, 0.2] : [0.022, 0.43, 0.12, 0.25]));
    this.craft?.resize(v);
    this.aim();
    Object.assign(this.at, this.goal);
  }

  /** The dark is about as tall as the space for the rooms, and hangs right behind them. */
  private aim(l?: Layout) {
    const { w, h, phone } = this.view;
    const field = l?.field;
    const main = l?.berths[0];
    // on a phone it scrolls with the rooms, whose craft floats in its upper half
    if (field && phone) Object.assign(this.goal, { x: w * 0.5, y: field.y + field.h + 5, r: w * 0.455 });
    else if (field && field.w > 0) Object.assign(this.goal, { x: field.x + field.w / 2, y: field.y + field.h * 0.495, r: Math.min(field.h * 0.476, field.w * 0.45) });
    else if (phone) Object.assign(this.goal, { x: w * 0.5, y: h * 0.655, r: w * 0.4 });
    // a narrow window: the rooms are stacked, and it hangs behind the first
    else if (main) Object.assign(this.goal, { x: main.x, y: main.y + main.r * 1.1, r: Math.min(w * 0.26, h * 0.32) });
    else Object.assign(this.goal, { x: w * 0.72, y: h * 0.46, r: Math.min(h * 0.345, w * 0.225) });
  }

  layout(l: Layout) {
    this.aim(l);
    // the light starts where the chats end
    if (!this.view.phone) this.shade.mat.uniforms.uShade.value.y = l.field ? (l.field.x + this.view.w * -0.03) / this.view.w : 0.43;
    if (!this.at.r || !this.seen || (this.view.phone && l.field)) Object.assign(this.at, this.goal);
    this.berths = l.berths;
    this.craft?.place(l.berths);
    const u = this.finish.mat.uniforms;
    (u.uDark.value as THREE.Vector4[]).forEach((v, i) => {
      const b = l.words[i];
      const c = l.berths[i - 4];
      u.uHow.value[i] = i < 4 ? (b ? 0.94 : 0) : c ? 0.62 : 0;
      if (i < 4 && b) v.set(b.x + b.w / 2, this.view.h - b.y - b.h / 2, b.w * 0.62 + 24, b.h * 0.62 + 20);
      else if (c) v.set(c.x, this.view.h - c.y, c.r * 1.25, c.r * 1.2);
    });
  }
  private seen = false;

  step(dt: number, t: number, still: boolean) {
    this.seen ||= dt > 0;
    const k = still ? 1 : ease(dt, 5);
    this.at.x += (this.goal.x - this.at.x) * k;
    this.at.y += (this.goal.y - this.at.y) * k;
    this.at.r += (this.goal.r - this.at.r) * k;

    // turned by hand: it keeps going for a while, then finds its way back to its best side
    if (!this.held) {
      this.alone += dt;
      this.az += this.spin.az * dt;
      this.el = clamp(this.el + this.spin.el * dt, -1.35, 1.35);
      const slow = Math.exp(-dt * 0.9);
      this.spin.az *= slow;
      this.spin.el *= slow;
      if (this.alone > 2.5) this.el += (REST.el - this.el) * ease(dt, 0.6 * clamp((this.alone - 2.5) / 2.5, 0, 1));
    }
    // it leans a little toward the pointer
    const l = ease(dt, 2.2);
    this.leaning.x += (this.pointer.x - this.leaning.x) * l;
    this.leaning.y += (this.pointer.y - this.leaning.y) * l;

    let el = this.el + 0.012 * Math.sin(t * 0.11) + this.leaning.y * 0.014;
    // exactly from the side the disc would be a hairline and its light would blink out: skip over that
    if (Math.abs(el) < 0.005) el = el < 0 ? -0.005 : 0.005;
    const az = this.az - this.leaning.x * 0.05;
    const roll = REST.roll + 0.01 * Math.sin(t * 0.083 + 1) + this.leaning.x * 0.012;
    const back = this.back.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const right = this.right.set(Math.cos(az), 0, -Math.sin(az));
    const up = this.top.copy(back).cross(right);
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    this.shade.mat.uniforms.uCam.value.set(
      right.x * c - up.x * s, right.x * s + up.x * c, back.x,
      right.y * c - up.y * s, right.y * s + up.y * c, back.y,
      right.z * c - up.z * s, right.z * s + up.z * c, back.z,
    );
    const x = this.at.x - this.leaning.x * 7;
    const y = this.at.y - this.leaning.y * 5;
    this.size.uAt.value.set(x - this.view.w / 2, this.view.h / 2 - y);
    this.size.uUnit.value = this.at.r / EDGE;
    this.shade.mat.uniforms.uT.value = t;
    this.finish.mat.uniforms.uT.value = t;
    this.craft?.hole(x, y, this.at.r);
    this.craft?.step(dt, t, still);
  }

  lean(x: number, y: number) {
    this.pointer.x = x;
    this.pointer.y = y;
  }
  drift(id: string) {
    return this.craft?.drift(id) ?? NOWHERE;
  }
  hover(id: string | null, x: number, y: number) {
    this.craft?.hover(id, x, y);
  }
  grab(id: string | null, x: number, y: number) {
    if (id !== null) return this.craft?.grab(id, x, y);
    this.held = true;
    this.spin.az = this.spin.el = 0;
  }
  drag(id: string | null, dx: number, dy: number, dt: number) {
    if (id !== null) return this.craft?.drag(id, dx, dy, dt);
    // a sideways pull carries the gas and the stars round with it, a pull down shows more of the disc's top
    const az = -dx * 0.0042;
    const el = dy * 0.0036;
    this.az += az;
    this.el = clamp(this.el + el, -1.35, 1.35);
    const k = ease(dt, 22);
    this.spin.az += (az / dt - this.spin.az) * k;
    this.spin.el += (el / dt - this.spin.el) * k;
    this.alone = 0;
  }
  drop(id: string | null) {
    if (id !== null) return this.craft?.drop(id);
    this.held = false;
    this.alone = 0;
  }
  busy() {
    return this.held || this.alone < 12 || !!this.craft?.busy();
  }

  draw(gl: THREE.WebGLRenderer) {
    gl.setRenderTarget(this.light);
    this.shade.draw(gl);
    // the glow: smaller and smaller pictures, then added back up, so light spreads far and falls off softly
    const d = this.down.mat.uniforms;
    let from = this.light;
    this.glow.forEach((g, i) => {
      d.uTex.value = from.texture;
      d.uPx.value.set(1 / from.width, 1 / from.height);
      d.uFirst.value = i ? 0 : 1;
      gl.setRenderTarget(g);
      this.down.draw(gl);
      from = g;
    });
    const u = this.up.mat.uniforms;
    for (let i = this.glow.length - 1; i > 0; i--) {
      u.uTex.value = this.glow[i].texture;
      u.uPx.value.set(1 / this.glow[i].width, 1 / this.glow[i].height);
      gl.setRenderTarget(this.glow[i - 1]);
      this.up.draw(gl);
    }
    gl.setRenderTarget(null);
    gl.clear();
    this.finish.draw(gl);
    this.craft?.draw(gl);
  }

  dispose() {
    this.gone = true;
    for (const x of [this.light, ...this.glow, this.table.path, this.table.out, this.gas, this.shade, this.down, this.up, this.finish, this.craft]) x?.dispose();
  }
}
