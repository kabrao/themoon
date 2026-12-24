import * as THREE from 'three';
import { rng } from '../../../lib/sky';
import { Fleet } from './craft';
import { Screen, type Anchor, type View, type World } from './engine';

/**
 * Black hole: home hangs in front of it, and the rooms float around it as small craft.
 *
 * Following the light properly (rays bent by a Schwarzschild black hole) is too much
 * work for every picture, but it only has to be done once: where each pixel's ray crosses the disc,
 * and which way it leaves, never change while the camera is still. So that's traced once per window
 * size into two textures, and each frame only looks up what the gas and the stars are doing there.
 */

const IN = 2.75;
const OUT = 14;
/** how far the disc leans, as the page sees it */
const ROLL = -0.2;

const TRACE = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oHits;
layout(location = 1) out vec4 oSky;
in vec2 vUv;
uniform vec2 uHalf, uAt; uniform float uUnit;
const float D = 30.;
vec3 acc(vec3 p, float h2){ float r2 = dot(p, p); return p * (-1.5 * h2 / (r2 * r2 * sqrt(r2))); }
void main(){
  vec2 px = (vUv * 2. - 1.) * uHalf - uAt;
  float c = cos(${ROLL.toFixed(3)}), s = sin(${ROLL.toFixed(3)});
  px = vec2(px.x * c + px.y * s, -px.x * s + px.y * c) / uUnit;
  float el = 0.105;
  vec3 eye = vec3(0., D * sin(el), -D * cos(el));
  vec3 fw = -normalize(eye), right = normalize(cross(vec3(0., 1., 0.), fw)), up = cross(fw, right);
  vec3 d = normalize(fw + (right * px.x + up * px.y) / D), p = eye;
  vec3 hv = cross(p, d); float h2 = dot(hv, hv);
  vec4 hits = vec4(0.); int n = 0; bool fell = false;
  vec2 slope = vec2(0.);
  for (int i = 0; i < 420; i++) {
    float r = length(p);
    if (r < 1.002) { fell = true; break; }
    if (r > 34. && dot(p, d) > 0.) break;
    float dt = .05 * r * (r < 4.5 ? .42 : 1.);
    vec3 a1 = acc(p, h2), v2 = d + a1 * dt * .5, a2 = acc(p + d * dt * .5, h2), v3 = d + a2 * dt * .5, a3 = acc(p + v2 * dt * .5, h2), v4 = d + a3 * dt, a4 = acc(p + v3 * dt, h2);
    vec3 np = p + (d + 2. * v2 + 2. * v3 + v4) * dt / 6., nd = d + (a1 + 2. * a2 + 2. * a3 + a4) * dt / 6.;
    if (p.y * np.y < 0. && n < 2) {
      vec3 m = mix(p, np, p.y / (p.y - np.y));
      float R = length(m.xz);
      float an = atan(m.z, m.x);
      if (n == 0) { hits.xy = vec2(R, an); slope.x = abs(normalize(d).y); } else { hits.zw = vec2(R, an); slope.y = abs(normalize(d).y); }
      n++;
    }
    p = np; d = nd;
  }
  oHits = hits;
  d = normalize(d);
  // which way it leaves (0 = it fell in), and how flat the light crossed the disc
  oSky = fell ? vec4(0., 0., 0., slope.x) : vec4(atan(d.x, d.z), asin(d.y) + 4., slope.y, slope.x);
}`;

const SHADE = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uHits, uSky, uGas; uniform float uT, uUnit; uniform vec2 uHalf, uAt;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec4 gas(float r, float a, float slope){
  if (r < ${IN.toFixed(2)} || r > ${OUT.toFixed(2)}) return vec4(0.);
  float v = log(r / ${IN.toFixed(2)}) / ${Math.log(OUT / IN).toFixed(4)};
  // the gas nearer in goes round faster. Turning it for good would wind it into a blur, so there are
  // two copies half a beat apart, each fading out before it has wound up too far
  float w = 2.1 / pow(r, 1.5);
  float lanes = 0., P = 22.;
  for (int i = 0; i < 2; i++) {
    float b = uT / P + float(i) * .5, f = fract(b);
    float turn = (a + 7. / pow(r, .9) + w * (f - .5) * P) / 6.28318;
    vec2 q = vec2(turn + floor(b) * .37 + float(i) * .21, v);
    float k = textureGrad(uGas, q * vec2(1., 1.), vec2(.002, 0.), vec2(0., .0025)).r * .62 + textureGrad(uGas, q * vec2(3., 1.7) + .3, vec2(.004, 0.), vec2(0., .004)).r * .38;
    lanes += k * (1. - abs(f * 2. - 1.));
  }
  // where both copies are half there the contrast drops: put it back
  lanes = smoothstep(.3, .72, lanes);
  float edge = smoothstep(${IN.toFixed(2)}, ${(IN + 0.4).toFixed(2)}, r) * (1. - smoothstep(${(OUT * 0.3).toFixed(2)}, ${OUT.toFixed(2)}, r));
  float heat = pow(${IN.toFixed(2)} / r, 1.35);
  float dens = edge * (.12 + 1. * lanes);
  float dop = pow(1. + .3 * -cos(a) / sqrt(r), 3.);
  float hot = heat * (.5 + .8 * lanes) * dop, k = min(hot, 1.);
  // pearl near the hole, then sand, then a dusty violet far out
  vec3 c = mix(vec3(.36, .27, .47), vec3(.86, .62, .5), smoothstep(.03, .36, k));
  c = mix(c, vec3(1., .93, .84), smoothstep(.34, .95, k));
  return vec4(c * 2.3 * hot * dens, 1. - exp(-dens * (1.1 + .3 / (slope + .1))));
}
vec3 stars(vec2 q){
  vec3 c = vec3(0.);
  // gravity moves the stars about but they stay points: measure in screen pixels, not in sky
  vec2 jx = dFdx(q), jy = dFdy(q); float det = jx.x * jy.y - jx.y * jy.x;
  if (abs(det) < 1e-12) return c;
  // next to the edge the whole sky is squeezed into a few pixels: only so many of its stars fit
  float room = smoothstep(14., 2., abs(det) * uUnit * uUnit * 900.);
  for (int l = 0; l < 2; l++) {
    float n = l == 0 ? 26. : 60.;
    vec2 g = q * n + float(l) * 7.3, id = floor(g);
    float z = h(id);
    if (z < (l == 0 ? .8 : .72)) continue;
    vec2 at = vec2(h(id + 2.3), h(id + 5.9)) * .7 + .15;
    vec2 e = (g - id - at) / n; float d = length(vec2(e.x * jy.y - e.y * jy.x, e.y * jx.x - e.x * jx.y) / det);
    float b = l == 0 ? 1. : .42;
    c += mix(vec3(.75, .85, 1.), vec3(1., .9, .8), h(id + 9.)) * b * room * smoothstep(l == 0 ? 1.9 : 1.4, .3, d) * (.75 + .25 * sin(uT * (.5 + z) + z * 80.));
  }
  return c;
}
void main(){
  vec4 H = texture(uHits, vUv), S = texture(uSky, vUv);
  vec4 g1 = gas(H.x, H.y, S.w), g2 = g1.a > .985 ? vec4(0.) : gas(H.z, H.w, S.z);
  // right by the edge of the dark the whole disc is squeezed into less than a pixel, which only
  // sparkles: leave that out, and draw the thin ring it would make as one smooth line
  float f1 = 1. - smoothstep(1.2, 4., fwidth(H.x) * step(1., H.x)), f2 = 1. - smoothstep(1.2, 4., fwidth(H.z) * step(1., H.z));
  g1 *= f1; g2 *= f2;
  vec3 c = g1.rgb * g1.a + (1. - g1.a) * g2.rgb * g2.a;
  float open = (1. - g1.a) * (1. - g2.a);
  if (S.y > 1. && open > .02) {
    vec2 q = vec2(S.x + uT * .0035, S.y - 4.);
    vec3 st = stars(q);
    // a breath of far-off cloud, so the dark isn't flat
    float cl = texture(uGas, q * vec2(.16, .3) + .1).r * texture(uGas, q * vec2(.31, .5) + .6).r;
    st += vec3(.16, .15, .3) * smoothstep(.12, .5, cl) * .22;
    c += st * open;
  }
  vec2 at = (vUv * 2. - 1.) * uHalf - uAt;
  float ring = abs(length(at) - 2.637 * uUnit);
  c += vec3(1., .9, .78) * smoothstep(1.5, .2, ring) * .34 * (1. - g1.a) * (.75 + .25 * sin(atan(at.y, at.x) * 2. + uT * .3));
  o = vec4(c, 1.);
}`;

const BLUR = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uDir;
void main(){ vec3 c = vec3(0.); float w = 0.; for (int i = -7; i <= 7; i++) { float k = exp(-float(i * i) / 18.); c += min(texture(uTex, vUv + uDir * float(i)).rgb, vec3(3.)) * k; w += k; } o = vec4(c / w, 1.); }`;

const FINISH = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex, uGlow; uniform float uT; uniform vec4 uShade, uRooms[4]; uniform vec2 uHalf;
float n(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = texture(uTex, vUv).rgb + texture(uGlow, vUv).rgb * .5;
  c = 1. - exp(-c * 1.15);
  c = pow(c, vec3(.74));
  // the chats' side and the strip with Your spaces stay quiet
  float side = mix(1., uShade.x, smoothstep(uShade.y, uShade.y - .17, vUv.x));
  float low = mix(1., uShade.z, smoothstep(uShade.w, uShade.w * .45, vUv.y));
  c *= min(side, low) * mix(.82, 1., side);
  // and a soft dark behind the words of the smaller rooms
  vec2 px = vUv * uHalf * 2.;
  for (int i = 0; i < 4; i++) { vec2 d = (px - uRooms[i].xy) / max(uRooms[i].zw, 1.); float r = dot(d, d); if (r < 2.4) c *= 1. - .72 * exp(-r * r); }
  o = vec4(c + (n(vUv * 917. + fract(uT)) - .5) / 200., 1.);
}`;

/** Streaks of gas, once: seamless round the disc, and finer the further you look. */
function gasTexture() {
  const W = 1024;
  const H = 512;
  const R = rng(1409);
  const out = new Float32Array(W * H);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < 6; o++) {
    const nx = 3 * 2 ** o;
    const ny = 5 * 2 ** o;
    const g = new Float32Array(nx * ny).map(() => R());
    for (let y = 0; y < H; y++) {
      const fy = (y / H) * ny;
      const y0 = Math.floor(fy);
      let v = fy - y0;
      v = v * v * (3 - 2 * v);
      const a = (y0 % ny) * nx;
      const b = ((y0 + 1) % ny) * nx;
      for (let x = 0; x < W; x++) {
        const fx = (x / W) * nx;
        const x0 = Math.floor(fx);
        let u = fx - x0;
        u = u * u * (3 - 2 * u);
        const x1 = (x0 + 1) % nx;
        out[y * W + x] += amp * ((g[a + x0] * (1 - u) + g[a + x1] * u) * (1 - v) + (g[b + x0] * (1 - u) + g[b + x1] * u) * v);
      }
    }
    total += amp;
    amp *= 0.62;
  }
  const px = new Uint8Array(W * H);
  for (let i = 0; i < px.length; i++) px[i] = Math.min(255, Math.max(0, ((out[i] / total - 0.5) * 1.9 + 0.5) * 255));
  const t = new THREE.DataTexture(px, W, H, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export async function makeHole(gl: THREE.WebGLRenderer): Promise<World> {
  if (!gl.getContext().getExtension('EXT_color_buffer_float')) throw new Error('no float textures');
  return new Hole();
}

const glsl3 = { glslVersion: THREE.GLSL3, vertexShader: 'out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }' };

class Hole implements World {
  maxRatio = 1.25;
  private map = new THREE.WebGLRenderTarget(1, 1, { count: 2, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  private light = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private glow = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
  private gas = gasTexture();
  private trace = new Screen(TRACE, { uHalf: { value: new THREE.Vector2() }, uAt: { value: new THREE.Vector2() }, uUnit: { value: 60 } }, glsl3);
  private shade = new Screen(SHADE, { uHits: { value: this.map.textures[0] }, uSky: { value: this.map.textures[1] }, uGas: { value: this.gas }, uT: { value: 0 }, uUnit: { value: 60 }, uHalf: this.trace.mat.uniforms.uHalf, uAt: this.trace.mat.uniforms.uAt }, glsl3);
  private blur = new Screen(BLUR, { uTex: { value: null }, uDir: { value: new THREE.Vector2() } }, glsl3);
  private finish = new Screen(FINISH, { uTex: { value: this.light.texture }, uGlow: { value: this.glow[1].texture }, uT: { value: 0 }, uShade: { value: new THREE.Vector4() }, uHalf: this.trace.mat.uniforms.uHalf, uRooms: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) } }, glsl3);
  private stale = true;
  private fleet = new Fleet({ key: [1, 0.9, 0.78], fill: [0.1, 0.1, 0.2], from: new THREE.Vector2() });

  resize(v: View) {
    const W = Math.round(v.w * v.ratio);
    const H = Math.round(v.h * v.ratio);
    this.map.setSize(W, H);
    this.light.setSize(W, H);
    for (const g of this.glow) g.setSize(Math.ceil(W / 8), Math.ceil(H / 8));
    const unit = v.phone ? v.w / 7.2 : Math.min(v.h * 0.083, v.w * 0.056);
    // its middle: to the right of the chats, a little above the middle of the window
    const x = v.phone ? 0 : v.w * 0.19;
    const y = v.phone ? v.h * -0.155 : v.h * 0.1;
    const t = this.trace.mat.uniforms;
    t.uHalf.value.set(v.w / 2, v.h / 2);
    t.uAt.value.set(x, y);
    t.uUnit.value = unit;
    this.shade.mat.uniforms.uUnit.value = unit;
    this.finish.mat.uniforms.uShade.value.set(...(v.phone ? [1, 0, 0.5, 0.2] : [0.12, 0.55, 0.35, 0.24]));
    this.fleet.resize(v);
    this.fleet.look.from.set(v.w / 2 + x, v.h / 2 - y);
    this.stale = true;
  }

  rooms(list: Anchor[]) {
    this.fleet.place(list);
    (this.finish.mat.uniforms.uRooms.value as THREE.Vector4[]).forEach((v, i) => {
      const a = list[i];
      if (a && !a.main) v.set(a.x, this.trace.mat.uniforms.uHalf.value.y * 2 - a.y - a.r * 0.12, a.r * 1.25, a.r * 0.85);
      else v.set(0, 0, 0, 0);
    });
  }

  step(dt: number, t: number) {
    this.shade.mat.uniforms.uT.value = t;
    this.finish.mat.uniforms.uT.value = t;
    this.fleet.step(dt, t);
  }

  draw(gl: THREE.WebGLRenderer) {
    if (this.stale) {
      gl.setRenderTarget(this.map);
      this.trace.draw(gl);
      this.stale = false;
    }
    gl.setRenderTarget(this.light);
    this.shade.draw(gl);
    const b = this.blur.mat.uniforms;
    b.uTex.value = this.light.texture;
    b.uDir.value.set(1 / this.glow[0].width, 0);
    gl.setRenderTarget(this.glow[0]);
    this.blur.draw(gl);
    b.uTex.value = this.glow[0].texture;
    b.uDir.value.set(0, 1 / this.glow[0].height);
    gl.setRenderTarget(this.glow[1]);
    this.blur.draw(gl);
    gl.setRenderTarget(null);
    gl.clear();
    this.finish.draw(gl);
    this.fleet.draw(gl);
  }

  dispose() {
    for (const x of [this.map, this.light, ...this.glow, this.gas, this.trace, this.shade, this.blur, this.finish, this.fleet]) x.dispose();
  }
}
