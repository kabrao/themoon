import * as THREE from 'three';
import { Fleet } from './craft';
import { loadTexture, Screen, type Anchor, type View, type World } from './engine';

/**
 * From orbit: the night side of the Earth turning under you, from a real map of its city lights.
 * It starts over Morocco and heads west, over the ocean to Québec, across America and the Pacific,
 * and round again in about ten minutes. There's always a dawn waiting just behind the edge.
 */

/** the camera: how far from the middle of the Earth (in Earth radii), and the latitude it's over */
const FAR = 1.82;
const LAT = 15;
const START = -4;

const EARTH = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uLights, uClouds, uDay; uniform vec2 uHalf, uAim; uniform float uT, uLon, uPx, uBlink; uniform vec4 uShade, uRooms[4], uBolt[3], uFall; uniform float uFallAt;
const float PI = 3.14159265;
float h1(float p){ return fract(sin(p * 127.1) * 43758.5453); }
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h1(i), h1(i + 1.), f); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
void main(){
  vec2 px = (vUv * 2. - 1.) * uHalf;
  // a pinhole camera, tipped so the edge of the Earth runs across the window, and leaning a little
  vec2 q = (px - uAim) * uPx;
  float c = cos(.13), s = sin(.13); q = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  float lift = asin(1. / ${FAR.toFixed(2)});
  vec3 fw = vec3(0., sin(lift), -cos(lift)), up = vec3(0., cos(lift), sin(lift)), eye = vec3(0., 0., ${FAR.toFixed(2)});
  vec3 d = normalize(fw + vec3(1., 0., 0.) * q.x + up * q.y);
  float b = dot(eye, d), k = b * b - dot(eye, eye) + 1.;
  float near = sqrt(max(dot(eye, eye) - b * b, 0.)); // how close this ray comes to the middle
  vec3 close = normalize(eye - d * b);
  // the light: a sun just behind the edge, to the right
  vec3 sun = normalize(vec3(.62, .74, -1.4));
  float dawn = pow(clamp(dot(close, normalize(vec3(.55, .83, 0.))), 0., 1.), 7.);
  vec3 col = vec3(0.);
  float edge = smoothstep(-.0006, .0012, k);
  if (k > 0.) {
    vec3 p = eye - d * (b + sqrt(k));
    float up1 = dot(p, -d);
    // to a place on the map: tip by the latitude, then turn by the longitude
    float la = ${((LAT * Math.PI) / 180).toFixed(4)};
    vec3 m = vec3(p.x, p.y * cos(la) + p.z * sin(la), -p.y * sin(la) + p.z * cos(la));
    float lon = atan(m.x, m.z), lat = asin(clamp(m.y, -1., 1.));
    vec2 uv = vec2(lon / (2. * PI) + .5 + uLon, lat / PI + .5);
    vec2 gx = dFdx(uv), gy = dFdy(uv); gx.x -= floor(gx.x + .5); gy.x -= floor(gy.x + .5);
    float day = smoothstep(-.12, .3, dot(p, sun));
    vec3 land = pow(textureGrad(uDay, uv, gx, gy).rgb, vec3(1.25));
    float cl = textureGrad(uClouds, uv + vec2(uT * .00006, 0.), gx, gy).r;
    float cl2 = textureGrad(uClouds, uv * vec2(1., 1.) + vec2(uT * .00006 + .0009, .0012), gx, gy).r;
    // moonlight on land, sea and cloud
    vec3 moonl = vec3(.36, .5, .72);
    col = land * moonl * .085 + vec3(.002, .006, .014);
    col = mix(col, moonl * (.07 + .2 * clamp(cl - cl2 + .3, 0., 1.)), cl * .6);
    // the cities. Haze spreads each one a little, and they shimmer through the air near the edge
    float li = textureGrad(uLights, uv, gx * .7, gy * .7).r;
    float haze = textureLod(uLights, uv, 3.2).r;
    float wide = textureLod(uLights, uv, 5.).r;
    float shim = li > .02 ? .86 + .28 * n2(uv * vec2(2600., 1300.) + uT * vec2(.9, .7)) : 1.;
    vec3 lamp = mix(vec3(1., .66, .34), vec3(1., .9, .76), smoothstep(.2, .85, li + .3 * n2(uv * 700.)));
    float seen = (1. - cl * .72) * smoothstep(.02, .3, up1);
    col += lamp * pow(li, 1.12) * 1.7 * shim * seen;
    col += vec3(1., .62, .32) * (haze * .3 + wide * .22) * (.45 + .55 * seen);
    // storms, far off
    for (int i = 0; i < 3; i++) if (uBolt[i].z > 0.) { vec2 e = uv - uBolt[i].xy; e.x -= floor(e.x + .5); e.x *= 2. * cos(lat); float r = length(e); col += vec3(.72, .76, 1.) * uBolt[i].z * (exp(-r * r * 26000.) * .9 + exp(-r * r * 2600.) * .28) * (.3 + cl); }
    // day begins at the far edge
    col = mix(col, (land * 1.3 + cl * .8) * vec3(1., .82, .7), day * .55);
    float rim = pow(1. - up1, 5.5);
    col += (vec3(.07, .2, .48) * (.5 + 1.5 * dawn) + vec3(.5, .55, .7) * dawn * .6) * rim;
  }
  // the air above the edge: a thin blue line, brighter toward the dawn, with the faint green of airglow over it
  float alt = near - 1.;
  float out1 = 1. - edge;
  vec3 air = vec3(0.);
  if (b < 0.) {
    float a = max(alt, 0.);
    air += mix(vec3(.12, .36, .9), vec3(.62, .82, 1.), dawn) * exp(-a * 95.) * (.42 + 3.4 * dawn);
    air += vec3(1., .74, .5) * exp(-a * 210.) * dawn * 2.6;
    air += vec3(.2, .42, 1.) * exp(-a * 17.) * (.05 + .3 * dawn);
    air += vec3(.24, .5, .3) * exp(-pow((a - .021) * 260., 2.)) * .14;
  }
  // stars, still behind everything
  if (out1 > 0. && b < 0.) {
    vec2 sg = px / 26. + vec2(uLon * 40., 0.); vec2 id = floor(sg); float z = h(id);
    if (z > .62) { float r = length(sg - id - vec2(h(id + 1.7), h(id + 4.1)) * .8 - .1) * 26.; float sz = z > .965 ? 1.5 : .95; air += vec3(.85, .92, 1.) * smoothstep(sz + .4, .2, r) * (z > .965 ? .9 : .12 + .4 * fract(z * 43.)) * (.8 + .2 * sin(uT * (.6 + z) + z * 70.)) * smoothstep(.0, .06, alt); }
  }
  // the northern lights stand on the far edge: folded curtains that sway, with fine rays running along them
  float an = atan(close.x, close.y);
  float aur = 0.; vec3 ac = vec3(0.);
  if (b < 0. && alt > -.03 && alt < .16) for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float x = an * 5.5 + fi * 2.7 + uLon * 26.;
    float sway = n1(x * 1.3 + uT * .06 + fi * 9.) + .5 * n1(x * 3.7 - uT * .09);
    float foot = -.004 + .017 * fi + .02 * (sway - .75);
    float a = alt - foot;
    float tall = .035 + .055 * n1(x * 2.1 + uT * .05 + 4.);
    float ray = .55 + .45 * n1(an * 260. + sway * 30. + fi * 40. + uT * .35) * (.6 + .4 * n1(an * 90. - uT * .5));
    float body = smoothstep(-.004, .003, a) * exp(-max(a, 0.) / tall * 2.6);
    float on = smoothstep(.32, .8, n1(x * .8 - uT * .025 + fi * 5.) * (.75 + .4 * n1(uT * .12 + fi * 3.)));
    float v = body * ray * on * (1. - .22 * fi);
    ac += mix(vec3(.16, .95, .5), vec3(.52, .24, .85), smoothstep(.1, 1.1, a / tall)) * v;
  }
  ac *= smoothstep(1.15, .5, abs(an + .22)) * 1.15 * step(b, 0.);
  col = mix(air, col + air * .3 * exp(min(alt, 0.) * 55.), edge) + ac * mix(1., .3, edge);
  // now and then a shooting star, seen from above
  if (uFallAt < 1.) { vec2 a = uFall.xy, dir = uFall.zw; float L = length(dir); vec2 u = dir / L; vec2 r = px - a; float along = dot(r, u), off = abs(dot(r, vec2(-u.y, u.x))); float head = uFallAt * L * 1.25; float tail = (along - head) / (L * .34); float g = step(tail, 0.) * exp(tail * 3.2) * step(0., along) * smoothstep(1., .75, along / L); col += vec3(.8, .95, .9) * g * exp(-off * off * .7) * .9; }
  // quiet where the words are
  float side = mix(1., uShade.x, smoothstep(uShade.y, uShade.y - .2, vUv.x));
  float low = mix(1., uShade.z, smoothstep(uShade.w, uShade.w * .5, vUv.y));
  col *= side * low;
  vec2 at = vUv * uHalf * 2.;
  for (int i = 0; i < 4; i++) { vec2 e = (at - uRooms[i].xy) / max(uRooms[i].zw, 1.); float r = dot(e, e); if (r < 2.4) col *= 1. - .74 * exp(-r * r); }
  col = 1. - exp(-col * 1.25);
  gl_FragColor = vec4(pow(col, vec3(.72)) + (h(px + fract(uT)) - .5) / 200., 1.);
}`;

export async function makeOrbit(gl: THREE.WebGLRenderer): Promise<World> {
  const [lights, clouds, day] = await Promise.all(['earth-lights', 'clouds', 'earth-day'].map((n) => loadTexture(gl, `/themes/${n}.avif`, { repeat: true })));
  return new Orbit(lights, clouds, day);
}

class Orbit implements World {
  maxRatio = 1.25;
  private u = {
    uHalf: { value: new THREE.Vector2(1, 1) },
    uAim: { value: new THREE.Vector2() },
    uT: { value: 0 },
    uLon: { value: START / 360 },
    uPx: { value: 0.001 },
    uShade: { value: new THREE.Vector4() },
    uRooms: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uBolt: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
    uFall: { value: new THREE.Vector4() },
    uFallAt: { value: 9 },
  };
  private pass: Screen;
  private fleet = new Fleet({ key: [0.98, 0.94, 0.9], fill: [0.07, 0.13, 0.2], from: new THREE.Vector2() });
  private lon = START;
  private nextFall = 5;
  private fallFor = 1;
  private v: View = { w: 1, h: 1, ratio: 1, phone: false };

  constructor(lights: THREE.Texture, clouds: THREE.Texture, day: THREE.Texture) {
    this.pass = new Screen(EARTH, { ...this.u, uLights: { value: lights }, uClouds: { value: clouds }, uDay: { value: day } });
  }

  resize(v: View) {
    this.v = v;
    this.u.uHalf.value.set(v.w / 2, v.h / 2);
    this.u.uPx.value = 0.74 / Math.max(v.h, v.w * 0.62);
    // the top of the Earth: right of the chats, about the middle of the window
    this.u.uAim.value.set(v.phone ? 0 : v.w * 0.14, v.phone ? v.h * -0.03 : v.h * 0.06);
    this.u.uShade.value.set(...((v.phone ? [1, 0, 0.7, 0.4] : [0.07, 0.52, 0.42, 0.22]) as [number, number, number, number]));
    this.fleet.resize(v);
    this.fleet.look.from.set(v.w * 1.02, v.h * 0.3);
  }

  rooms(list: Anchor[]) {
    this.fleet.place(list);
    this.u.uRooms.value.forEach((v, i) => {
      const a = list[i];
      if (a) v.set(a.x, this.v.h - a.y - a.r * 0.14, a.r * 1.2, a.r * 0.72);
      else v.set(0, 0, 0, 0);
    });
  }

  step(dt: number, t: number) {
    this.u.uT.value = t;
    // heading west, and quicker over the big dark oceans
    const at = ((this.lon % 360) + 540) % 360 - 180;
    const sea = Math.max(bump(at, -38, 17), bump(at, -172, 38));
    this.lon -= dt * (0.42 + 0.75 * sea);
    this.u.uLon.value = this.lon / 360;
    this.storms(dt, t);
    if (dt) {
      this.u.uFallAt.value += dt / this.fallFor;
      this.nextFall -= dt;
      if (this.nextFall < 0) {
        this.nextFall = 9 + Math.random() * 14;
        this.fallFor = 0.7 + Math.random() * 0.6;
        const { w, h } = this.v;
        const len = 90 + Math.random() * 130;
        const a = -0.5 - Math.random() * 0.7;
        this.u.uFall.value.set((Math.random() * 0.8 - 0.25) * w, (0.1 + Math.random() * 0.3) * h, Math.cos(a) * len, Math.sin(a) * len);
        this.u.uFallAt.value = 0;
      }
    }
    this.fleet.step(dt, t);
  }

  /** lightning: a few quick flickers in one place, then quiet, then somewhere else */
  private storms(dt: number, t: number) {
    this.u.uBolt.value.forEach((b, i) => {
      b.w -= dt;
      if (b.w <= 0) {
        b.w = 5 + Math.random() * 8;
        b.x = this.lon / 360 + 0.5 + (Math.random() - 0.4) * 0.2;
        b.y = 0.5 + (4 + Math.random() * 34) / 180;
      }
      const s = b.w < 1.4 ? Math.sin(t * 43 + i * 7) * Math.sin(t * 17 + i) : 0;
      b.z = Math.max(0, s - 0.35) * 1.7;
    });
  }

  draw(gl: THREE.WebGLRenderer) {
    gl.clear();
    this.pass.draw(gl);
    this.fleet.draw(gl);
  }

  dispose() {
    for (const k of ['uLights', 'uClouds', 'uDay']) (this.pass.mat.uniforms[k].value as THREE.Texture).dispose();
    this.pass.dispose();
    this.fleet.dispose();
  }
}

const bump = (v: number, mid: number, half: number) => {
  const d = Math.abs(((v - mid + 540) % 360) - 180) / half;
  return d >= 1 ? 0 : (1 - d * d) ** 2;
};
