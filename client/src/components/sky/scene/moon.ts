import * as THREE from 'three';
import { rng } from '../../../lib/sky';
import { Astronaut, type Pose } from './astronaut';
import { clamp, ease, free, loadTexture, Screen, smooth, type Friend, type Label, type View, type World } from './engine';
import { Rover } from './rover';

/**
 * Moon landing: you're standing at Apollo 14's landing site (a real all-around photo) and slowly
 * looking around, while your friends' astronauts lope about, wave, dig, play catch and drive.
 *
 * The photo is a cylinder around you, so the people are drawn through the same cylinder: a point's
 * place on screen is just its direction, in degrees. That keeps their feet on the photo's ground
 * however far you look around. Directions are the photo's own, 0 at its left edge, clockwise.
 */

const DEG = Math.PI / 180;
/** the photo: how much of the way round it goes, and where its skyline is (client/scripts/theme-photos/panorama.py) */
const WIDE = 285.6;
const UP = 19.2;
const DOWN = 18.72;
const EYE = 1.5;
/** the sun is opposite your own shadow, low, like it was that morning */
const SUN_AT = 317;
const SUN_UP = 12.5;
const G = 1.62;
/** the lander: from and to (degrees), and how far away its feet are, so everyone passes behind it */
const LANDER = [213.9, 255.9, 6.5] as const;
/** where its body hides you completely */
const HIDDEN = [219, 250] as const;

const VERT = /* glsl */ `
uniform vec2 uHalf; uniform float uScale, uView, uHorizon, uFlat;
uniform vec3 uSun;
varying vec3 vN, vC, vP;
attribute vec3 color;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  if (uFlat > .5) w.xyz -= uSun * (max(w.y, 0.) / uSun.y);
  vP = w.xyz;
  vN = mat3(modelMatrix) * normal;
  vC = color;
  float d = length(w.xz);
  float a = degrees(atan(w.x, -w.z)) - uView;
  a = mod(a + 180., 360.) - 180.;
  float e = degrees(atan(w.y - ${EYE.toFixed(1)}, d));
  gl_Position = vec4(a * uScale / uHalf.x, (e * uScale + uHorizon) / uHalf.y, d / 60. - 1. - uFlat * -.0004, 1.);
}`;

const CLOTH = /* glsl */ `
uniform vec3 uSun; uniform float uShine;
varying vec3 vN, vC, vP;
void main(){
  vec3 n = normalize(vN);
  vec3 v = normalize(vec3(0., ${EYE.toFixed(1)}, 0.) - vP);
  float sun = max(dot(n, uSun), 0.);
  sun = smoothstep(0., .5, sun) * (.45 + .55 * sun);
  // light bounced off the bright dust fills the shadows from below
  float bounce = .055 + .1 * max(-n.y * .6 + .4, 0.) * max(dot(n.xz, -uSun.xz) * .3 + .7, 0.);
  vec3 h = normalize(uSun + v);
  float spec = pow(max(dot(n, h), 0.), 40.) * uShine;
  vec3 c = vC * (sun * .98 + bounce) + spec * .6;
  gl_FragColor = vec4(pow(c, vec3(.4545)) * .94, 1.);
}`;

const GLASS = /* glsl */ `
uniform vec3 uSun;
varying vec3 vN, vC, vP;
void main(){
  vec3 n = normalize(vN);
  vec3 v = normalize(vP - vec3(0., ${EYE.toFixed(1)}, 0.));
  vec3 r = reflect(v, n);
  // the gold visor mirrors the bright ground, the black sky and the sun
  float ground = smoothstep(.04, -.1, r.y) * (.3 + .5 * smoothstep(-1., 1., dot(normalize(r.xz + 1e-4), -uSun.xz)));
  float edge = pow(1. - max(dot(-v, n), 0.), 3.);
  vec3 c = vec3(1., .68, .26) * (ground * .62 + .018 + edge * .12) + vec3(1., .93, .78) * smoothstep(.985, .998, dot(r, uSun)) * 3.;
  gl_FragColor = vec4(pow(min(c, 1.), vec3(.4545)), 1.);
}`;

const GROUND = /* glsl */ `
uniform sampler2D uPano, uEarth; uniform vec2 uHalf; uniform float uScale, uView, uHorizon, uT, uFade; uniform vec4 uEarthAt;
varying vec2 vUv;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  vec2 px = (vUv * 2. - 1.) * uHalf;
  float az = px.x / uScale + uView;
  float el = (px.y - uHorizon) / uScale;
  vec2 uv = vec2(az / ${WIDE.toFixed(1)}, (el + ${DOWN.toFixed(2)}) / ${(UP + DOWN).toFixed(2)});
  vec3 c = vec3(0.);
  if (uv.y < 1.) c = texture2D(uPano, vec2(uv.x, max(uv.y, .002))).rgb;
  // stars: far fewer than there are, small and steady (no air up here to make them twinkle)
  float sky = smoothstep(.6, 3., el) * step(max(c.r, c.g), .06);
  if (sky > 0.) {
    vec2 g = vec2(az, el) * .62; vec2 id = floor(g); float q = h(id);
    if (q > .7) {
      vec2 o = vec2(h(id + 3.1), h(id + 7.7)) * .8 + .1;
      float d = length((g - id - o) / .62 * uScale);
      float s = q > .97 ? 1.25 : .72;
      c += vec3(.86, .92, 1.) * smoothstep(s + .75, s - .35, d) * sky * (q > .97 ? .85 : .16 + .5 * fract(q * 57.)) * (.86 + .14 * sin(uT * (.4 + q) + q * 90.));
    }
  }
  // the Earth, turning
  vec2 p = (px - uEarthAt.xy) / uEarthAt.z;
  float r2 = dot(p, p);
  if (r2 < 1.9) {
    float r = sqrt(r2);
    vec3 L = normalize(vec3(-.72, .3, .5));
    float aa = 1.2 / uEarthAt.z;
    if (r < 1. + aa) {
      vec3 n = vec3(p, sqrt(max(1. - r2, 0.)));
      float tl = .36; vec3 m = vec3(n.x * cos(tl) - n.y * sin(tl), n.x * sin(tl) + n.y * cos(tl), n.z);
      vec3 q = vec3(m.x, m.y * .94 + m.z * .34, m.z * .94 - m.y * .34);
      vec2 t = vec2(atan(q.x, q.z) / 6.28318 + .5 + uEarthAt.w, asin(clamp(q.y, -1., 1.)) / 3.14159 + .5);
      vec3 e = textureGrad(uEarth, t, vec2(.16 / uEarthAt.z, 0.), vec2(0., .32 / uEarthAt.z)).rgb;
      float day = smoothstep(-.1, .55, dot(n, L));
      float rim = pow(1. - n.z, 2.2);
      e = pow(e, vec3(.9)) * 1.2 * day + vec3(.25, .5, 1.) * rim * day * .8;
      c = mix(c, e, smoothstep(1. + aa, 1. - aa, r));
    }
    c += vec3(.2, .45, 1.) * .34 * exp(-max(r - 1., 0.) * 11.) * step(1., r) * smoothstep(-.5, .9, dot(p / max(r, .001), normalize(L.xy))) * smoothstep(1.37, 1., r);
  }
  // darker toward the bottom, where Your spaces is written
  c *= mix(1., .3, smoothstep(uFade, 0., vUv.y));
  gl_FragColor = vec4(c, 1.);
}`;

const MASK_F = /* glsl */ `
uniform sampler2D uMask, uPano; uniform vec2 uHalf; varying vec2 vU, vG; varying float vY; uniform float uFade;
void main(){ if (texture2D(uMask, vU).r < .5) discard; gl_FragColor = vec4(texture2D(uPano, vG).rgb * mix(1., .3, smoothstep(uFade, 0., vY)), 1.); }`;

type Doing = 'walk' | 'look' | 'wave' | 'hop' | 'dig' | 'catch' | 'chase';

interface Person {
  a: Astronaut;
  who: Friend | null;
  size: number;
  /** how far away this one stays: near, or behind the lander */
  lane: [number, number];
  pos: THREE.Vector3;
  heading: number;
  speed: number;
  doing: Doing;
  left: number;
  goal: [number, number];
  phase: number;
  t: number;
  mate: Person | null;
  shown: number;
  step: number;
  quick: number;
}

const polar = (at: number, d: number, y = 0) => new THREE.Vector3(Math.sin(at * DEG) * d, y, -Math.cos(at * DEG) * d);
const angleOf = (p: THREE.Vector3) => (Math.atan2(p.x, -p.z) / DEG + 360) % 360;
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

const CREW = ['#d8523f', '#4f8fd6', '#e0b23c', '#58b08a', '#a77bd8', '#e07fa6'];
const DUST = 700;

export async function makeMoon(gl: THREE.WebGLRenderer): Promise<World> {
  const [pano, mask, earth] = await Promise.all([loadTexture(gl, '/themes/moon-ground.avif'), loadTexture(gl, '/themes/moon-lander.webp', { mip: false }), loadTexture(gl, '/themes/earth-day.avif', { repeat: true })]);
  return new Moon(pano, mask, earth);
}

class Moon implements World {
  maxRatio = 1.5;
  private R = rng(20260);
  private u = {
    uHalf: { value: new THREE.Vector2(1, 1) },
    uScale: { value: 10 },
    uView: { value: 150 },
    uHorizon: { value: 0 },
    uSun: { value: polar(SUN_AT, 1, Math.tan(SUN_UP * DEG)).normalize() },
    uFade: { value: 0.3 },
    uT: { value: 0 },
  };
  private back: Screen;
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private cloth: THREE.ShaderMaterial;
  private metal: THREE.ShaderMaterial;
  private glass: THREE.ShaderMaterial;
  private dark: THREE.ShaderMaterial;
  private people: Person[] = [];
  private rover: Rover;
  private car = { pos: new THREE.Vector3(), heading: 1, speed: 0, turn: 0, goal: [0, 0] as [number, number], wave: 0, next: 6 };
  private ball: THREE.Mesh;
  private throwing = { from: null as Person | null, to: null as Person | null, t: 0, dur: 1, a: new THREE.Vector3(), b: new THREE.Vector3(), hold: 1 };
  private dust: THREE.Points;
  private grains = { v: new Float32Array(DUST * 3), life: new Float32Array(DUST), next: 0 };
  private v: View = { w: 1, h: 1, ratio: 1, phone: false };
  private lastFriends = '';

  constructor(pano: THREE.Texture, mask: THREE.Texture, earth: THREE.Texture) {
    const flat = (n: number) => ({ ...this.u, uFlat: { value: n } });
    this.back = new Screen(GROUND, { ...this.u, uPano: { value: pano }, uEarth: { value: earth }, uEarthAt: { value: new THREE.Vector4() } });
    this.cloth = new THREE.ShaderMaterial({ uniforms: { ...flat(0), uShine: { value: 0 } }, vertexShader: VERT, fragmentShader: CLOTH });
    this.metal = new THREE.ShaderMaterial({ uniforms: { ...flat(0), uShine: { value: 0.8 } }, vertexShader: VERT, fragmentShader: CLOTH, side: THREE.DoubleSide });
    this.glass = new THREE.ShaderMaterial({ uniforms: flat(0), vertexShader: VERT, fragmentShader: GLASS });
    this.dark = new THREE.ShaderMaterial({ uniforms: flat(1), vertexShader: VERT, fragmentShader: 'uniform float uFade; void main(){ gl_FragColor = vec4(.022, .022, .024, 1.); }', side: THREE.DoubleSide });

    // the lander's outline, standing at its own distance, so people can go behind it
    const lander = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: { ...this.u, uMask: { value: mask }, uPano: { value: pano } },
        fragmentShader: MASK_F,
        vertexShader: /* glsl */ `
          uniform vec2 uHalf; uniform float uScale, uView, uHorizon; varying vec2 vU, vG; varying float vY;
          void main(){
            vU = uv;
            float az = mix(${LANDER[0].toFixed(1)}, ${LANDER[1].toFixed(1)}, uv.x), el = mix(${(-DOWN).toFixed(2)}, ${UP.toFixed(2)}, uv.y);
            vG = vec2(az / ${WIDE.toFixed(1)}, uv.y);
            gl_Position = vec4((az - uView) * uScale / uHalf.x, (el * uScale + uHorizon) / uHalf.y, ${(LANDER[2] / 60).toFixed(4)} - 1., 1.);
            vY = gl_Position.y * .5 + .5;
          }`,
      }),
    );
    lander.frustumCulled = false;
    this.scene.add(lander);

    this.rover = new Rover(this.metal, this.cloth, this.glass, ['#e07fa6', '#4f8fd6']);
    this.addBody(this.rover.root);
    this.car.pos.copy(polar(178, 17));
    this.car.heading = (178 + 90) * DEG;
    this.car.goal = [205, 25];

    const g = new THREE.IcosahedronGeometry(0.13, 2);
    const c = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < c.length; i += 3) c.set([0.9, 0.16, 0.12], i);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.ball = new THREE.Mesh(g, this.cloth);
    this.ball.frustumCulled = false;
    const holder = new THREE.Group();
    holder.add(this.ball);
    this.addBody(holder);

    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3).fill(-99), 3));
    dg.setAttribute('life', new THREE.BufferAttribute(new Float32Array(DUST), 1));
    this.dust = new THREE.Points(
      dg,
      new THREE.ShaderMaterial({
        uniforms: { ...this.u, uRatio: { value: 1 } },
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          uniform vec2 uHalf; uniform float uScale, uView, uHorizon, uRatio; attribute float life; varying float vL;
          void main(){
            vL = life;
            float d = length(position.xz);
            float a = mod(degrees(atan(position.x, -position.z)) - uView + 180., 360.) - 180.;
            gl_Position = life > 0. ? vec4(a * uScale / uHalf.x, (degrees(atan(position.y - ${EYE.toFixed(1)}, d)) * uScale + uHorizon) / uHalf.y, d / 60. - 1.001, 1.) : vec4(9.);
            gl_PointSize = max(1.2, 2.6 * uScale / d) * uRatio;
          }`,
        fragmentShader: 'varying float vL; void main(){ float r = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(.62, .615, .6), smoothstep(.5, .1, r) * min(1., vL * 2.) * .5); }',
      }),
    );
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
    this.friends([]);
  }

  /** adds something and its shadow: the same shape again, laid flat along the sun's light */
  private addBody(o: THREE.Object3D) {
    const all: THREE.Mesh[] = [];
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) all.push(c as THREE.Mesh);
    });
    for (const m of all) {
      const s = new THREE.Mesh(m.geometry, this.dark);
      s.frustumCulled = false;
      s.renderOrder = -1;
      m.add(s);
    }
    this.scene.add(o);
  }

  friends(list: Friend[]) {
    const some = list.slice(0, 4);
    const key = some.map((f) => f.id + f.name + f.color).join();
    if (key === this.lastFriends && this.people.length) return;
    this.lastFriends = key;
    for (const p of this.people) {
      this.scene.remove(p.a.root);
      p.a.root.traverse((c) => (c as THREE.Mesh).geometry?.dispose());
    }
    this.people = [];
    this.throwing.from = this.throwing.to = null;
    // grown-ups first, then two little ones who are always there
    const grown: (Friend | null)[] = [...some];
    while (grown.length < 3) grown.push(null);
    const view = this.u.uView.value;
    const make = (who: Friend | null, i: number, size: number, lane: [number, number], at: number) => {
      const a = new Astronaut(this.cloth, this.glass, who?.color ?? CREW[i % CREW.length], i === 2 ? 'scoop' : null);
      a.root.scale.setScalar(size);
      this.addBody(a.root);
      const d = lane[0] + this.R() * (lane[1] - lane[0]);
      this.people.push({ a, who, size, lane, pos: polar(at, d), heading: this.R() * 6, speed: 0, doing: 'look', left: 0.5 + this.R() * 2.5, goal: [at, d], phase: this.R() * 6, t: this.R() * 9, mate: null, shown: 0, step: 0, quick: 0.9 + this.R() * 0.25 });
    };
    grown.forEach((f, i) => make(f, i, 1, i % 2 === 1 && i > 1 ? [21, 26] : [9.5, 13.5], view + [-16, 12, 26, -30, 2, 36][i]));
    make(null, 4, 0.64, [9, 12], view - 7);
    make(null, 2, 0.57, [9, 12], view - 4);
    const kids = this.people.slice(-2);
    kids[0].mate = kids[1];
    kids[1].mate = kids[0];
  }

  resize(v: View) {
    this.v = v;
    const { w, h } = v;
    this.u.uHalf.value.set(w / 2, h / 2);
    const horizon = v.phone ? 0.76 : 0.735;
    this.u.uHorizon.value = h * (0.5 - horizon);
    // the ground has to reach the bottom of the window, and a wide window shouldn't show too much at once
    this.u.uScale.value = Math.max(v.phone ? 0 : w / 118, (h * (1 - horizon)) / 18.4);
    this.u.uFade.value = v.phone ? 0.01 : 0.2;
    const e = this.back.mat.uniforms.uEarthAt.value as THREE.Vector4;
    e.z = v.phone ? 17 : clamp(w * 0.026, 30, 62);
    (this.dust.material as THREE.ShaderMaterial).uniforms.uRatio.value = v.ratio;
  }

  private half() {
    return this.v.w / 2 / this.u.uScale.value;
  }

  /** the open part of the window, right of the chats, in degrees: that's where people like to be */
  private stage(): [number, number] {
    const S = this.u.uScale.value;
    const v = this.u.uView.value;
    const left = this.v.phone ? 0.04 : this.v.w < 1000 ? 0.45 : 0.36;
    return [v + ((left - 0.5) * this.v.w) / S + 4, v + (0.5 * this.v.w) / S - 5];
  }

  private kick(p: THREE.Vector3, n: number, back: THREE.Vector3, power: number) {
    const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const g = this.grains;
    for (let i = 0; i < n; i++) {
      const k = (g.next = (g.next + 1) % DUST);
      pos.setXYZ(k, p.x + (this.R() - 0.5) * 0.14, 0.03, p.z + (this.R() - 0.5) * 0.14);
      const s = 0.4 + this.R() * 0.9;
      g.v[k * 3] = (back.x * s + (this.R() - 0.5) * 0.5) * power;
      g.v[k * 3 + 1] = (0.35 + this.R() * 0.95) * power;
      g.v[k * 3 + 2] = (back.z * s + (this.R() - 0.5) * 0.5) * power;
      g.life[k] = 1;
    }
  }

  step(dt: number, t: number) {
    // look around: slowly there and back, a little slower at the ends
    const view = 143 + 76 * Math.sin(2.7 + (t * Math.PI * 2) / 430) + 2.5 * Math.sin(t * 0.11);
    const half = this.half();
    const lim = Math.max(0, WIDE / 2 - half - 1);
    this.u.uView.value = clamp(view, WIDE / 2 - lim, WIDE / 2 + lim);
    this.u.uT.value = t;
    const e = this.back.mat.uniforms.uEarthAt.value as THREE.Vector4;
    // the Earth hangs still in the moon's sky; it only slides a little as you look around, so it's always there
    const f = (this.u.uView.value - 143) / 76;
    e.x = this.v.w * (this.v.phone ? 0.36 : 0.02) - f * this.v.w * 0.05;
    e.y = this.v.h * (this.v.phone ? -0.115 : 0.37) - f * f * 8;
    e.w = 0.02 - t / 240;
    if (!dt) dt = 0.0001;
    for (const p of this.people) this.live(p, dt);
    this.drive(dt, t);
    this.play(dt);
    this.fall(dt);
  }

  private kidsAt(): [number, number] {
    const [lo, hi] = this.stage();
    // near the middle of the open part, or left of the lander while that's in the way
    const mid = lo + (hi - lo) * (0.5 + 0.28 * Math.sin(this.u.uT.value * 0.045));
    const c = mid > HIDDEN[0] - 9 && mid < HIDDEN[1] + 9 ? (HIDDEN[0] - 11 > lo + 8 ? HIDDEN[0] - 11 : HIDDEN[1] + 11) : mid;
    return [c - 2, c + 2];
  }

  private inView(at: number, extra = 0) {
    return Math.abs(at - this.u.uView.value) < this.half() + extra;
  }

  private decide(p: Person) {
    const r = this.R();
    const kid = p.size < 0.9;
    p.t = 0;
    if (kid) {
      if (r < 0.55) {
        p.doing = 'chase';
        p.left = 6 + this.R() * 6;
        return;
      }
      p.doing = r < 0.8 ? 'hop' : 'wave';
      p.left = p.doing === 'hop' ? 3.6 : 3.4;
      return;
    }
    const last = p.doing;
    if (last === 'walk' || last === 'catch') {
      p.doing = r < 0.4 ? 'wave' : r < 0.6 ? 'look' : r < 0.8 ? 'dig' : 'hop';
      p.left = { wave: 4.2, look: 3 + this.R() * 3, dig: 7 + this.R() * 5, hop: 4.1 }[p.doing as 'wave' | 'look' | 'dig' | 'hop'];
      return;
    }
    // somewhere else that you can see
    p.doing = 'walk';
    p.left = 30;
    const [lo, hi] = this.stage();
    // of a few places, the one with the most room around it
    let best = -1;
    for (let i = 0; i < 14; i++) {
      const g: [number, number] = [lo + this.R() * (hi - lo), p.lane[0] + this.R() * (p.lane[1] - p.lane[0])];
      if (g[0] > HIDDEN[0] && g[0] < HIDDEN[1]) continue;
      const room = Math.min(...this.people.filter((o) => o !== p && o.size > 0.9).map((o) => Math.min(Math.abs(o.goal[0] - g[0]), Math.abs(angleOf(o.pos) - g[0]))), Math.abs(angleOf(this.people[this.people.length - 1].pos) - g[0]));
      if (room > best && Math.abs(g[0] - angleOf(p.pos)) > 5) {
        best = room;
        p.goal = g;
      }
    }
  }

  private live(p: Person, dt: number) {
    const view = this.u.uView.value;
    const at = angleOf(p.pos);
    const half = this.half();
    // left behind as you looked away: they come back in on the side you're turning to
    if (Math.abs(at - view) > half + 14) {
      const side = at > view ? -1 : 1;
      p.pos.copy(polar(view + side * (half + 7), p.lane[0] + this.R() * (p.lane[1] - p.lane[0])));
      p.doing = 'walk';
      p.left = 30;
      const [lo, hi] = this.stage();
      p.goal = [side > 0 ? hi - this.R() * 14 : lo + this.R() * 14, p.lane[0] + this.R() * (p.lane[1] - p.lane[0])];
      p.heading = Math.atan2(-side * Math.cos(at * DEG), -side * Math.sin(at * DEG));
      if (p.mate) p.mate.pos.copy(p.pos).add(polar(view + side * 90, 1.4));
    }
    p.t += dt;
    p.left -= dt;
    if (p.left <= 0) this.decide(p);

    let want = 0;
    let face: number | null = null;
    let to = p.pos;
    if (p.doing === 'walk') {
      to = polar(p.goal[0], p.goal[1]);
      const far = to.distanceTo(p.pos);
      if (far < 0.5) p.left = 0;
      want = Math.min(1.35 * p.quick, far * 0.8 + 0.2);
    } else if (p.doing === 'chase' && p.mate) {
      // round and round after each other, near one of the grown-ups
      const c = polar(clamp(angleOf(p.mate.pos), ...this.kidsAt()), 10.2);
      const a = p.t * 0.55 * p.quick + (p.size < 0.6 ? 2.6 : 0);
      to = c.add(new THREE.Vector3(Math.cos(a) * 2.6, 0, Math.sin(a) * 1.3));
      want = Math.min(1.7, to.distanceTo(p.pos) * 1.2);
    } else if (p.doing === 'catch' && p.mate) {
      face = Math.atan2(p.mate.pos.x - p.pos.x, p.mate.pos.z - p.pos.z);
    } else {
      const you = Math.atan2(-p.pos.x, -p.pos.z);
      if (p.doing === 'wave' || p.doing === 'hop') face = you + 0.12;
      else if (p.doing === 'dig') face = you + (p.phase % 2 > 1 ? 1.1 : -1.1);
      else face = you + Math.sin(p.phase) * 1.3;
    }
    if (want > 0.05) {
      const dir = Math.atan2(to.x - p.pos.x, to.z - p.pos.z);
      const off = turnTo(p.heading, dir);
      p.heading += clamp(off, -2.2 * dt, 2.2 * dt);
      want *= Math.max(0.12, Math.cos(off));
    } else if (face !== null) p.heading += clamp(turnTo(p.heading, face), -1.6 * dt, 1.6 * dt);
    p.speed += (want - p.speed) * ease(dt, 2.6);
    // nobody walks through anybody, or through the rover
    for (const o of this.people) {
      if (o === p) continue;
      this.apart(p, o.pos, 0.75 * (p.size + o.size), dt);
    }
    this.apart(p, this.car.pos, 2.6, dt);
    p.pos.x += Math.sin(p.heading) * p.speed * dt;
    p.pos.z += Math.cos(p.heading) * p.speed * dt;

    const pose = this.pose(p, dt);
    p.a.set(pose.p, ease(dt, pose.rate));
    p.a.root.position.copy(p.pos);
    p.a.root.rotation.y = p.heading;
    p.a.root.visible = Math.abs(at - view) < half + 12;
    const name = p.who && p.doing === 'wave' && p.t > 0.5 && p.left > 0.5;
    p.shown += ((name ? 1 : 0) - p.shown) * ease(dt, 5);
  }

  private apart(p: Person, from: THREE.Vector3, min: number, dt: number) {
    const dx = p.pos.x - from.x;
    const dz = p.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d >= min) return;
    const push = (min - d) * 1.6 * dt;
    // a step aside as well as back, so two people meeting head on go round each other
    p.pos.x += ((dx - dz * 0.7) / d) * push;
    p.pos.z += ((dz + dx * 0.7) / d) * push;
  }

  private pose(p: Person, dt: number): { p: Partial<Pose>; rate: number } {
    const s = Math.sin;
    if (p.speed > 0.12) {
      // the moon lope: push off, float, land, one leg after the other
      const k = clamp(p.speed / 1.35, 0.25, 1.25);
      p.phase += dt * (3.1 / Math.sqrt(p.size)) * (0.65 + 0.35 * k);
      const f = p.phase % Math.PI;
      const fly = f / Math.PI; // one push to the next
      const step = Math.floor(p.phase / Math.PI);
      if (step !== p.step) {
        p.step = step;
        if (p.speed > 0.5) this.kick(p.pos, 5, new THREE.Vector3(s(p.heading) * 0.5, 0, Math.cos(p.heading) * 0.5), 0.55);
      }
      const up = 4 * fly * (1 - fly) * 0.17 * k;
      const sw = Math.cos(p.phase);
      return {
        rate: 16,
        p: { up, lean: 0.17 * k + 0.05 * s(p.phase * 2), twist: 0.13 * sw, roll: 0.035 * s(p.phase), hipL: -0.12 - 0.5 * k * sw, hipR: -0.12 + 0.5 * k * sw, kneeL: 0.22 + 0.55 * k * Math.max(0, s(p.phase)), kneeR: 0.22 + 0.55 * k * Math.max(0, -s(p.phase)), armL: -0.35 + 0.42 * k * sw, armR: -0.35 - 0.42 * k * sw, outL: 0.34, outR: 0.34, elbowL: -0.75, elbowR: -0.75, nod: -0.06 },
      };
    }
    const sway = s(p.t * 1.1 + p.quick * 9);
    const base: Partial<Pose> = { lean: 0.07 + 0.02 * sway, twist: 0.05 * s(p.t * 0.7), roll: 0.012 * sway, head: 0.55 * s(p.t * 0.6 + p.quick * 20) };
    if (p.doing === 'wave' && p.left > 0.45) return { rate: 7, p: { ...base, head: 0, armR: -2.75, outR: 0.5 + 0.34 * s(p.t * 5.2), elbowR: -0.35 - 0.2 * s(p.t * 5.2 + 0.7), armL: -0.15, roll: 0.03 * s(p.t * 2.6), nod: -0.08 } };
    if (p.doing === 'hop') {
      // crouch, jump, hang there a while (a sixth of the weight), land in the knees; twice
      const T = 1.8;
      const u = (p.t % T) / T;
      const big = p.size < 0.9 ? 1.1 : 0.75;
      const crouch = u < 0.2 ? smooth(0, 0.14, u) * (1 - smooth(0.16, 0.2, u)) : u > 0.84 ? smooth(0.84, 0.88, u) * (1 - smooth(0.9, 1, u)) : 0;
      const a = clamp((u - 0.2) / 0.64, 0, 1);
      const air = 4 * a * (1 - a);
      const step = Math.floor(p.t / T) * 2 + (u > 0.84 ? 1 : 0);
      if (step !== p.step) {
        p.step = step;
        this.kick(p.pos, 14, new THREE.Vector3(), 0.7);
      }
      return { rate: 22, p: { up: air * big, lean: 0.06 + crouch * 0.35, hipL: -0.06 - crouch * 0.85 - air * 0.25, hipR: 0.0 - crouch * 0.85 + air * 0.1, kneeL: 0.1 + crouch * 1.5 + air * 0.55, kneeR: 0.1 + crouch * 1.5 + air * 0.25, armL: -0.3 + crouch * 0.9 - air * 1.6, armR: -0.3 + crouch * 0.9 - air * 1.6, outL: 0.3 + air * 0.75, outR: 0.3 + air * 0.75, elbowL: -0.4, elbowR: -0.4, nod: -0.05 } };
    }
    if (p.doing === 'dig') {
      const c = (p.t * 0.42) % 1;
      const down = smooth(0, 0.35, c) * (1 - smooth(0.55, 0.85, c));
      const flick = smooth(0.55, 0.66, c) * (1 - smooth(0.7, 0.95, c));
      const step = Math.floor(p.t * 0.42 + 0.4);
      if (step !== p.step) {
        p.step = step;
        const fwd = new THREE.Vector3(s(p.heading), 0, Math.cos(p.heading));
        this.kick(p.pos.clone().addScaledVector(fwd, 0.9 * p.size), 26, fwd, 1.1);
      }
      return { rate: 9, p: { lean: 0.3 + 0.32 * down, hipL: -0.55, hipR: 0.12, kneeL: 0.55, kneeR: 0.3, armR: -0.7 - 0.35 * down - 0.7 * flick, armL: -0.75 - 0.3 * down - 0.5 * flick, outL: 0.05, outR: 0.08, elbowR: -0.45 + 0.25 * down, elbowL: -0.6, twist: 0.2 * flick, nod: 0.18 } };
    }
    if (p.doing === 'catch') {
      const th = this.throwing;
      if (th.from === p && th.hold > 0) {
        const wind = 1 - smooth(0.05, 0.9, th.hold);
        return { rate: 10, p: { ...base, head: 0, armR: 0.2 - 2.5 * smooth(0.75, 1, wind) - 0.2, elbowR: -1 + 0.6 * smooth(0.75, 1, wind), twist: -0.3 * wind + 0.6 * smooth(0.8, 1, wind), hipL: -0.35, kneeL: 0.35 } };
      }
      const wait = th.to === p ? smooth(0.2, 0.7, th.t / th.dur) : 0;
      return { rate: 8, p: { ...base, head: 0, armL: -0.4 - 1.3 * wait, armR: -0.4 - 1.3 * wait, outL: 0.25 - 0.1 * wait, outR: 0.25 - 0.1 * wait, elbowL: -0.6, elbowR: -0.6, up: 0.0, nod: -0.15 * wait } };
    }
    return { rate: 4, p: base };
  }

  /** two people near each other and nothing on: a game of catch, long slow throws */
  private play(dt: number) {
    const th = this.throwing;
    const [a, b] = this.people;
    if (!a || !b) return;
    const ok = this.inView(angleOf(a.pos), -4) && this.inView(angleOf(b.pos), -4) && a.pos.distanceTo(b.pos) < 11 && a.pos.distanceTo(b.pos) > 2.5;
    if (!th.from) {
      this.ball.visible = false;
      if (ok && (a.doing === 'look' || b.doing === 'look') && a.doing !== 'walk' && b.doing !== 'walk') {
        for (const [p, m] of [
          [a, b],
          [b, a],
        ] as const) {
          p.doing = 'catch';
          p.mate = m;
          p.t = 0;
          p.left = 22;
        }
        th.from = a;
        th.to = b;
        th.hold = 1.8;
        th.t = 0;
      }
      return;
    }
    if (a.doing !== 'catch' || b.doing !== 'catch' || !ok) {
      th.from = th.to = null;
      for (const p of [a, b]) if (p.doing === 'catch') p.left = Math.min(p.left, 0.4);
      return;
    }
    this.ball.visible = true;
    if (th.hold > 0) {
      th.hold -= dt;
      th.from.a.hand.updateWorldMatrix(true, false);
      this.ball.position.setFromMatrixPosition(th.from.a.hand.matrixWorld);
      if (th.hold <= 0) {
        th.a.copy(this.ball.position);
        const to = th.to!;
        th.b.set(to.pos.x + Math.sin(to.heading) * 0.42, 1.35, to.pos.z + Math.cos(to.heading) * 0.42);
        th.dur = 1.5 + th.a.distanceTo(th.b) * 0.06;
        th.t = 0;
      }
      return;
    }
    th.t += dt;
    const k = Math.min(1, th.t / th.dur);
    this.ball.position.lerpVectors(th.a, th.b, k);
    this.ball.position.y += 0.5 * G * th.dur * th.dur * k * (1 - k);
    if (k >= 1) {
      [th.from, th.to] = [th.to, th.from];
      th.hold = 1.2;
    }
  }

  private drive(dt: number, t: number) {
    const c = this.car;
    const view = this.u.uView.value;
    const half = this.half();
    const at = angleOf(c.pos);
    if (Math.abs(at - view) > half + 16) {
      const side = at > view ? -1 : 1;
      const a = view + side * (half + 10);
      c.pos.copy(polar(a, 21));
      c.goal = [view + side * half * 0.5, 18];
      const g = polar(c.goal[0], c.goal[1]);
      c.heading = Math.atan2(g.x - c.pos.x, g.z - c.pos.z);
    }
    let g = polar(c.goal[0], c.goal[1]);
    if (g.distanceTo(c.pos) < 3.2) {
      // on to the next place: across, further out, back again
      const side = at > view ? -1 : 1;
      const [lo, hi] = this.stage();
      const a = clamp(side > 0 ? hi - this.R() * 18 : lo + this.R() * 18, 6, WIDE - 6);
      c.goal = [a, 14.5 + this.R() * 14];
      g = polar(c.goal[0], c.goal[1]);
    }
    const off = turnTo(c.heading, Math.atan2(g.x - c.pos.x, g.z - c.pos.z));
    c.turn += (clamp(off * 0.9, -0.42, 0.42) - c.turn) * ease(dt, 2.2);
    c.next -= dt;
    if (c.next < 0) {
      c.wave = 3.2;
      c.next = 16 + this.R() * 14;
    }
    c.wave = Math.max(0, c.wave - dt);
    const want = 2.5 - Math.abs(c.turn) * 2.2 + 0.25 * Math.sin(t * 0.4);
    c.speed += (want - c.speed) * ease(dt, 0.8);
    c.heading += (c.speed / 1.55) * Math.tan(c.turn) * dt;
    c.pos.x += Math.sin(c.heading) * c.speed * dt;
    c.pos.z += Math.cos(c.heading) * c.speed * dt;
    this.rover.root.position.copy(c.pos);
    this.rover.root.rotation.y = c.heading;
    this.rover.root.visible = Math.abs(at - view) < half + 14;
    this.rover.update(dt, c.speed, c.turn, smooth(0, 0.4, c.wave));
    if (this.rover.root.visible) {
      const back = new THREE.Vector3(-Math.sin(c.heading), 0, -Math.cos(c.heading));
      const n = dt * 26 * c.speed;
      this.rover.root.updateMatrixWorld();
      for (let i = 0; i < n; i++) if (this.R() < n - i) this.kick(this.rover.contacts[Math.floor(this.R() * 4)].clone().applyMatrix4(this.rover.root.matrixWorld), 1, back, 1 * (c.speed / 2.2));
    }
  }

  private fall(dt: number) {
    const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const life = this.dust.geometry.getAttribute('life') as THREE.BufferAttribute;
    const g = this.grains;
    for (let i = 0; i < DUST; i++) {
      if (g.life[i] <= 0) continue;
      g.v[i * 3 + 1] -= G * dt;
      const y = pos.getY(i) + g.v[i * 3 + 1] * dt;
      pos.setXYZ(i, pos.getX(i) + g.v[i * 3] * dt, y, pos.getZ(i) + g.v[i * 3 + 2] * dt);
      if (y < 0) g.life[i] = 0;
      life.setX(i, g.life[i]);
    }
    pos.needsUpdate = life.needsUpdate = true;
  }

  labels(): Label[] {
    const S = this.u.uScale.value;
    return this.people
      .filter((p) => p.who && p.shown > 0.02 && p.a.root.visible)
      .map((p) => {
        const d = Math.hypot(p.pos.x, p.pos.z);
        const a = angleOf(p.pos) - this.u.uView.value;
        return { id: p.who!.id, text: p.who!.name, show: p.shown, x: this.v.w / 2 + a * S, y: this.v.h / 2 - this.u.uHorizon.value - (Math.atan2(-EYE, d) / DEG) * S + 12 };
      });
  }

  draw(gl: THREE.WebGLRenderer) {
    gl.clear();
    this.back.draw(gl);
    gl.render(this.scene, this.cam);
  }

  dispose() {
    for (const k of ['uPano', 'uEarth']) (this.back.mat.uniforms[k].value as THREE.Texture).dispose();
    this.back.dispose();
    free(this.scene);
  }
}
