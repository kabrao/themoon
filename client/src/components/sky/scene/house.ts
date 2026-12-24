import * as THREE from 'three';
import { HOUSE_H, HOUSE_W, houseView } from '../../../lib/houseView';
import { BLOOM } from './bloom';
import { Screen, clamp, ease, loadTexture, smooth, type View, type World } from './engine';

/**
 * Moonhouse: a small house under a cherry tree, on a crescent moon over the clouds. The picture is
 * a still; what lives in it is the air. One coarse grid of wind covers the window: a breeze and
 * its gusts, plus whatever your pointer stirs up. The tree's branches lean with it, its blossoms
 * come loose in it, and every petal in the sky is carried by it. So brushing the tree shakes petals
 * off, sweeping the sky pushes them along, and pressing an empty spot blows them apart.
 *
 * Everything is in the picture's own units (1672 x 941, y down), so it's the same at any size.
 */

const COLS = 48;
const ROWS = 28;
/** wind speed that fills the 8 bits of the texture the branches read */
const FULL = 900;
/** the petals already lying on the moon: the line they lie on, left to right */
const GROUND: [number, number][] = [[1196, 678], [1235, 690], [1300, 699], [1380, 697], [1440, 684], [1492, 652]];
/** the sky is kept full in this many columns, each on its own, so a sweep or a shaken tree never leaves one side empty */
const PARTS = 6;
const HUNG = 0;
const FALLING = 1;
const LYING = 2;
const GONE = 3;

interface Petal {
  state: number;
  /** for a hung one: where it hangs */
  hx: number;
  hy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** nearer ones are bigger, faster and a little out of focus */
  z: number;
  size: number;
  /** turns: around its own length, end over end, and flat */
  a: number;
  b: number;
  c: number;
  va: number;
  vb: number;
  vc: number;
  phase: number;
  age: number;
  life: number;
  tint: number;
  show: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

const groundAt = (x: number) => {
  if (x < GROUND[0][0] || x > GROUND[GROUND.length - 1][0]) return null;
  let i = 0;
  while (GROUND[i + 1][0] < x) i++;
  const [x0, y0] = GROUND[i];
  const [x1, y1] = GROUND[i + 1];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};

const PICTURE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPic, uMask, uAir;
uniform vec2 uWin, uOff; uniform float uS, uT, uGust; uniform vec4 uArea;
const vec2 SIZE = vec2(${HOUSE_W}., ${HOUSE_H}.);
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 pic(vec2 p){ return texture2D(uPic, vec2(p.x / SIZE.x, 1. - p.y / SIZE.y)).rgb; }
vec3 mask(vec2 p){ return texture2D(uMask, vec2(p.x / SIZE.x, 1. - p.y / SIZE.y)).rgb; }
void main(){
  vec2 p = (vec2(vUv.x, 1. - vUv.y) * uWin + uOff) / uS;
  float above = max(0., -p.y);
  p.y = max(p.y, 3.);
  vec3 m = mask(p);
  vec2 air = (texture2D(uAir, (p - uArea.xy) / uArea.zw).rg - .502) * ${(FULL * 2).toFixed(1)};
  // the branches: a slow lean, a quicker shiver at the tips, and the wind itself
  vec2 lean = vec2(
    sin(uT * .8 + p.x * .017 + p.y * .012) * 1.5 + sin(uT * 2.3 + p.x * .06 - p.y * .03) * .55,
    sin(uT * 1.1 + p.x * .021) * .5 + sin(uT * 2.9 + p.x * .09) * .3) * (1. + uGust * 1.4);
  vec2 push = air * .022; push /= 1. + length(push) / 11.;
  vec3 c;
  if (m.r > .004) c = pic(p - (lean + push) * m.r);
  else if (m.b > .004) {
    // the clouds roll along: two copies half a beat apart, each fading out before it has gone far
    float f0 = fract(uT / 46.), f1 = fract(uT / 46. + .5);
    vec2 roll = vec2(-46., 0.) * m.b, puff = vec2(sin(p.y * .02 + uT * .11), cos(p.x * .011 + uT * .13)) * 4. * m.b;
    c = mix(pic(p - roll * (f0 - .5) + puff), pic(p - roll * (f1 - .5) + puff), abs(f0 * 2. - 1.));
  } else c = pic(p);
  // lamplight is never quite steady
  float lamp = sin(uT * 1.7 + p.x * .05) * .5 + sin(uT * 4.3 + p.x * .11) * .3 + sin(uT * 7.9) * .2;
  c *= 1. + m.g * lamp * .09;
  // above the picture (tall phones) there's only more of the same sky
  c = mix(c, vec3(.034, .008, .056), smoothstep(0., 40., above));
  c += (hash(gl_FragCoord.xy + fract(uT)) - .5) / 150.;
  gl_FragColor = vec4(c, 1.);
}`;

const PETAL_V = /* glsl */ `
attribute vec4 aAt; attribute vec4 aTurn; attribute vec3 aLook;
uniform vec2 uWin, uOff; uniform float uS;
varying vec2 vP; varying float vLight, vBack, vShow, vTint, vSoft, vWarm;
void main(){
  vec2 q = position.xy * 1.45;
  vP = q;
  float ca = cos(aTurn.x), sa = sin(aTurn.x), cb = cos(aTurn.y), sb = sin(aTurn.y), cc = cos(aTurn.z), sc = sin(aTurn.z);
  // a petal is a shallow cup, so even edge-on there's something to see
  vec3 v = vec3(q, dot(q, q) * .2);
  v = vec3(v.x * ca + v.z * sa, v.y, -v.x * sa + v.z * ca);
  v = vec3(v.x, v.y * cb - v.z * sb, v.y * sb + v.z * cb);
  v = vec3(v.x * cc - v.y * sc, v.x * sc + v.y * cc, v.z);
  vec3 n = vec3(sa, 0., ca);
  n = vec3(n.x, -n.z * sb, n.z * cb);
  n = vec3(n.x * cc - n.y * sc, n.x * sc + n.y * cc, n.z);
  vBack = step(n.z, 0.);
  n *= sign(n.z + .0001);
  vLight = .62 + .42 * max(0., dot(n, normalize(vec3(.55, -.5, .65)))) + .1 * n.z;
  vShow = aLook.x; vTint = aLook.y; vSoft = aLook.z;
  vec2 lamp = (aAt.xy - vec2(1405., 610.)) / vec2(150., 95.);
  vWarm = exp(-dot(lamp, lamp));
  vec2 p = (aAt.xy + v.xy * aAt.z) * uS - uOff;
  gl_Position = vec4(p.x / uWin.x * 2. - 1., 1. - p.y / uWin.y * 2., 0., 1.);
}`;

const PETAL_F = /* glsl */ `
precision highp float;
varying vec2 vP; varying float vLight, vBack, vShow, vTint, vSoft, vWarm;
void main(){
  // a cherry petal: narrow where it held on, round, with a small notch at the tip
  float t = clamp((vP.y + 1.) * .5, 0., 1.);
  float wide = .74 * pow(sin(3.14159 * pow(t, .74)), .72) + .05 * (1. - t);
  float tip = 1. - .3 * exp(-vP.x * vP.x * 60.);
  float d = max(abs(vP.x) - wide, max(vP.y - tip, -1. - vP.y));
  float e = max(fwidth(d) * .9, vSoft);
  float k = 1. - smoothstep(-e, e * .8, d);
  vec3 c = mix(vec3(.80, .42, .58), vec3(.98, .77, .85), clamp(vTint * .55 + t * .5, 0., 1.));
  c = mix(c, vec3(.72, .27, .44), smoothstep(.34, 0., t) * .65);
  c *= 1. - .07 * smoothstep(.55, 1., abs(sin(vP.x * 11. / (.4 + t)))) * (1. - vSoft);
  c = mix(c, c * vec3(.86, .74, .84), vBack);
  c *= vLight;
  c += vec3(.42, .2, .02) * vWarm * .55;
  k *= vShow;
  if (k < .004) discard;
  gl_FragColor = vec4(c * k, k);
}`;

export async function makeHouse(gl: THREE.WebGLRenderer): Promise<World> {
  const px = Math.max(innerWidth, (innerHeight * HOUSE_W) / HOUSE_H) * Math.min(2, devicePixelRatio || 1);
  const [pic, mask] = await Promise.all([loadTexture(gl, `/themes/moonhouse-${px > 2200 ? 4096 : 1920}.avif`), loadTexture(gl, '/themes/moonhouse-mask.webp', { mip: false })]);

  // ---- the air
  const N = COLS * ROWS;
  let ax = new Float32Array(N);
  let ay = new Float32Array(N);
  let bx = new Float32Array(N);
  let by = new Float32Array(N);
  const bytes = new Uint8Array(N * 4).fill(128);
  const air = new THREE.DataTexture(bytes, COLS, ROWS);
  air.minFilter = air.magFilter = THREE.LinearFilter;
  air.needsUpdate = true;
  /** the part of the picture the window shows */
  const area = { x: 0, y: 0, w: HOUSE_W, h: HOUSE_H };
  const out = [0, 0];
  const airAt = (x: number, y: number) => {
    const gx = clamp(((x - area.x) / area.w) * COLS - 0.5, 0, COLS - 1.001);
    const gy = clamp(((y - area.y) / area.h) * ROWS - 0.5, 0, ROWS - 1.001);
    const i = gx | 0;
    const j = gy | 0;
    const u = gx - i;
    const v = gy - j;
    const k = j * COLS + i;
    const mix = (f: Float32Array) => (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) + (f[k + COLS] * (1 - u) + f[k + COLS + 1] * u) * v;
    out[0] = mix(ax);
    out[1] = mix(ay);
    return out;
  };
  /** Adds to the air around a point. */
  const stir = (x: number, y: number, r: number, fn: (dx: number, dy: number, k: number) => [number, number]) => {
    const cw = area.w / COLS;
    const ch = area.h / ROWS;
    const reach = r * 2;
    for (let j = Math.max(0, Math.floor((y - reach - area.y) / ch)); j < Math.min(ROWS, (y + reach - area.y) / ch); j++)
      for (let i = Math.max(0, Math.floor((x - reach - area.x) / cw)); i < Math.min(COLS, (x + reach - area.x) / cw); i++) {
        const dx = area.x + (i + 0.5) * cw - x;
        const dy = area.y + (j + 0.5) * ch - y;
        const [px, py] = fn(dx, dy, Math.exp(-(dx * dx + dy * dy) / (r * r)));
        const k = j * COLS + i;
        ax[k] = clamp(ax[k] + px, -FULL, FULL);
        ay[k] = clamp(ay[k] + py, -FULL, FULL);
      }
  };
  const settle = (dt: number) => {
    const keep = Math.exp(-dt * 1.5);
    const spread = Math.min(0.2, dt * 2.6);
    let any = 0;
    for (let j = 0; j < ROWS; j++)
      for (let i = 0; i < COLS; i++) {
        const k = j * COLS + i;
        const l = i ? k - 1 : k;
        const r = i < COLS - 1 ? k + 1 : k;
        const u = j ? k - COLS : k;
        const d = j < ROWS - 1 ? k + COLS : k;
        bx[k] = (ax[k] + (ax[l] + ax[r] + ax[u] + ax[d] - 4 * ax[k]) * spread) * keep;
        by[k] = (ay[k] + (ay[l] + ay[r] + ay[u] + ay[d] - 4 * ay[k]) * spread) * keep;
        bytes[k * 4] = 128 + (bx[k] / FULL) * 127;
        bytes[k * 4 + 1] = 128 + (by[k] / FULL) * 127;
        any = Math.max(any, Math.abs(bx[k]), Math.abs(by[k]));
      }
    [ax, bx] = [bx, ax];
    [ay, by] = [by, ay];
    air.needsUpdate = true;
    return any;
  };

  // ---- the petals
  const HANGING = BLOOM.length / 2;
  const LOOSE = 1700;
  const list: Petal[] = [];
  for (let i = 0; i < HANGING + LOOSE; i++) {
    const hung = i < HANGING;
    list.push({
      state: hung ? HUNG : GONE,
      hx: hung ? BLOOM[i * 2] : 0,
      hy: hung ? BLOOM[i * 2 + 1] : 0,
      x: 0, y: 0, vx: 0, vy: 0, z: 1,
      size: rand(1.7, 2.9),
      a: rand(-0.9, 0.9), b: rand(-0.9, 0.9), c: rand(0, 6.28),
      va: 0, vb: 0, vc: 0,
      phase: rand(0, 6.28),
      age: 99, life: 0, tint: Math.random(), show: 0,
    });
  }
  const pool = list.slice(HANGING);
  let spare = 0;
  const take = () => {
    for (let i = 0; i < pool.length; i++) {
      spare = (spare + 1) % pool.length;
      if (pool[spare].state === GONE) return pool[spare];
    }
    return null;
  };
  /** One more petal in the air. */
  const loose = (x: number, y: number, z: number) => {
    const p = take();
    if (!p) return null;
    p.state = FALLING;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = rand(-30, 0);
    p.vy = rand(0, 20);
    p.size = rand(2.7, 4.1) * z;
    p.a = rand(0, 6.28);
    p.b = rand(0, 6.28);
    p.c = rand(0, 6.28);
    p.va = rand(-2.4, 2.4);
    p.vb = rand(0.9, 2.8) * (Math.random() < 0.5 ? -1 : 1);
    p.vc = rand(-0.9, 0.9);
    p.phase = rand(0, 6.28);
    p.tint = Math.random();
    p.age = 0;
    p.show = 0;
    return p;
  };
  /** most are about as far off as the tree, some further, a few close to your face */
  const depth = () => {
    const r = Math.random();
    return r < 0.34 ? rand(0.5, 0.85) : r < 0.95 ? rand(0.85, 1.35) : rand(1.9, 3.1);
  };
  const shed = () => {
    const i = (Math.random() * HANGING) | 0;
    return loose(BLOOM[i * 2] + rand(-4, 4), BLOOM[i * 2 + 1] + rand(-3, 6), rand(0.75, 1.25));
  };
  /** petals from other trees: out of the dark into one column of the sky, or in over the top of it */
  const waft = (col: number) => {
    const w = area.w / PARTS;
    loose(area.x + w * (col + Math.random()), Math.random() < 0.75 ? area.y + area.h * rand(0, 0.74) : area.y - 20, depth());
  };

  // ---- drawing them
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const at = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
  const turn = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
  for (const b of [at, turn, look]) b.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aAt', at);
  geo.setAttribute('aTurn', turn);
  geo.setAttribute('aLook', look);
  geo.instanceCount = 0;
  const uWin = { value: new THREE.Vector2(1, 1) };
  const uOff = { value: new THREE.Vector2() };
  const uS = { value: 1 };
  const uT = { value: 0 };
  const uGust = { value: 0 };
  const uArea = { value: new THREE.Vector4(0, 0, HOUSE_W, HOUSE_H) };
  const back = new Screen(PICTURE, { uPic: { value: pic }, uMask: { value: mask }, uAir: { value: air }, uWin, uOff, uS, uT, uGust, uArea });
  const mat = new THREE.ShaderMaterial({
    vertexShader: PETAL_V,
    fragmentShader: PETAL_F,
    uniforms: { uWin, uOff, uS },
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // ---- your hand. Listens to the whole window: the page is in front of the picture
  let hand: { x: number; y: number; at: number } | null = null;
  let steppedAt = 0;
  const here = (x: number, y: number) => ({ x: (x + uOff.value.x) / uS.value, y: (y + uOff.value.y) / uS.value });
  const awake = () => performance.now() - steppedAt < 250;
  const brush = (cx: number, cy: number) => {
    const now = performance.now();
    const p = here(cx, cy);
    const was = hand;
    hand = { ...p, at: now };
    if (!was || !awake() || now - was.at > 120) return;
    const gap = Math.max(8, now - was.at) / 1000;
    const dx = p.x - was.x;
    const dy = p.y - was.y;
    const far = Math.hypot(dx, dy);
    if (far < 0.5) return;
    const speed = Math.min(1500, far / gap);
    // a quick sweep jumps a long way between two events: stir all along it
    const steps = Math.min(12, Math.ceil(far / 36));
    const push = (Math.min(0.4, gap * 7) * speed) / far;
    for (let i = 1; i <= steps; i++) stir(was.x + (dx * i) / steps, was.y + (dy * i) / steps, 62, (_x, _y, k) => [dx * push * k, dy * push * k]);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') brush(e.clientX, e.clientY);
  };
  const onTouch = (e: TouchEvent) => brush(e.touches[0].clientX, e.touches[0].clientY);
  const letGo = () => {
    hand = null;
  };
  const onPress = (e: PointerEvent) => {
    if (e.button || !awake() || (e.target as Element | null)?.closest?.('button, a, input, textarea, [role="dialog"], [role="menu"]')) return;
    const p = here(e.clientX, e.clientY);
    stir(p.x, p.y, 105, (dx, dy, k) => {
      const r = Math.hypot(dx, dy) || 1;
      return [(dx / r) * 620 * k, (dy / r) * 620 * k - 120 * k];
    });
  };
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('touchmove', onTouch, { passive: true });
  addEventListener('touchend', letGo, { passive: true });
  addEventListener('pointerdown', onPress, { passive: true });

  let gustAt = 7;
  let gust = 0;
  let phone = false;
  let owed = 0;
  const inPart = new Float32Array(PARTS);
  const owes = new Float32Array(PARTS);
  let calm = false;

  const step = (dt: number, t: number) => {
    // a gust every so often: it comes up fast and dies down slowly
    if (t > gustAt + 5) gustAt = t + rand(5, 13);
    const want = t > gustAt ? smooth(gustAt, gustAt + 1.2, t) * (1 - smooth(gustAt + 2.4, gustAt + 5, t)) : 0;
    gust += (want - gust) * ease(dt, 3);
    uGust.value = gust;
    if (dt > 0) calm = settle(dt) < 1;

    inPart.fill(0);
    let up = 0;
    let lying = 0;
    const floor = area.y + area.h;
    for (const p of list) {
      p.age += dt;
      if (p.state === GONE) continue;
      const [wx, wy] = calm ? [0, 0] : airAt(p.state === HUNG ? p.hx : p.x, p.state === HUNG ? p.hy : p.y);
      const blow = Math.hypot(wx, wy);
      if (p.state === HUNG) {
        // the same lean as the branch in the picture, so it stays on it
        const k = 1 + gust * 1.4;
        let px = wx * 0.022;
        let py = wy * 0.022;
        const soft = 1 + Math.hypot(px, py) / 11;
        px /= soft;
        py /= soft;
        p.x = p.hx + (Math.sin(t * 0.8 + p.hx * 0.017 + p.hy * 0.012) * 1.5 + Math.sin(t * 2.3 + p.hx * 0.06 - p.hy * 0.03) * 0.55) * k + px;
        p.y = p.hy + (Math.sin(t * 1.1 + p.hx * 0.021) * 0.5 + Math.sin(t * 2.9 + p.hx * 0.09) * 0.3) * k + py;
        p.a = Math.sin(t * 1.3 + p.phase) * (0.5 + gust * 0.5);
        p.show = smooth(0, 1.6, p.age);
        if (blow > 95 && p.show > 0.8 && Math.random() < dt * Math.min(5, blow / 55)) {
          const q = loose(p.x, p.y, rand(0.8, 1.3));
          if (q) {
            q.vx = wx * 0.5;
            q.vy = wy * 0.5;
            q.show = 0.8;
            q.age = 0.5;
          }
          // a new one opens in its place a little later
          p.age = -rand(1.5, 6);
        }
        continue;
      }
      if (p.state === LYING) {
        lying++;
        p.show = Math.min(1, p.show + dt) * (1 - smooth(p.life - 3, p.life, p.age));
        if (blow > 70) {
          p.state = FALLING;
          p.vx = wx * 0.6;
          p.vy = Math.min(wy * 0.6, -rand(40, 110));
          p.vb = rand(2, 5);
          p.va = rand(-3, 3);
          p.age = 1;
        } else if (p.age > p.life) p.state = GONE;
        continue;
      }
      up++;
      // only the ones you can see count toward a full sky
      if (p.y > area.y - 25 && p.y < HOUSE_H * 0.92) {
        const col = Math.floor(((p.x - area.x) / area.w) * PARTS);
        if (col >= 0 && col < PARTS) inPart[col]++;
      }
      // falling: it slides on the air it lies flat on, and drops when it's edge-on
      const flat = Math.abs(Math.cos(p.a) * Math.cos(p.b));
      const eddy = Math.sin(p.x * 0.006 + t * 0.31) * Math.cos(p.y * 0.008 - t * 0.23);
      const tx = (-24 - gust * 92 + eddy * 26 + Math.sin(t * 1.4 + p.phase) * 17) * p.z + wx;
      const ty = (30 - flat * 13 - gust * 12 + Math.cos(p.x * 0.007 - t * 0.27) * 11) * p.z + wy;
      const grip = ease(dt, 2.6 + blow * 0.012);
      p.vx += (tx - p.vx) * grip;
      p.vy += (ty - p.vy) * grip;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const spin = 1 + gust * 0.8 + Math.min(4, blow / 90);
      p.a += p.va * spin * dt;
      p.b += p.vb * spin * dt;
      p.c += (p.vc + p.vx * 0.004) * dt;
      // out of the picture, or down into the clouds
      const sink = 1 - smooth(HOUSE_H * 0.86, HOUSE_H * 0.985, p.y - (p.z - 1) * 60);
      p.show = Math.min(smooth(0, 0.9, p.age), sink) * (p.z < 0.85 ? 0.72 : p.z > 1.8 ? 0.6 : 1);
      if (p.x < area.x - 40 || p.y > floor + 30 || sink <= 0 || p.y < area.y - 260 || p.x > area.x + area.w + 260) p.state = GONE;
      else if (p.vy > 0 && blow < 60 && p.z > 0.72 && p.z < 1.4 && lying < 260) {
        const g = groundAt(p.x);
        const mine = g === null ? 0 : g + ((p.phase / 6.28) * 22 - 9);
        if (g !== null && p.y >= mine && p.y - p.vy * dt < mine + 3) {
          p.state = LYING;
          p.age = 0;
          p.life = rand(9, 24);
          p.a = rand(-0.4, 0.4);
          p.b = rand(0.9, 1.25);
        }
      }
    }
    // keep every part of the sky as full as it should be, more in a gust, and fill it again soon after a sweep
    const full = ((phone ? 280 : 900) * (1 + gust * 0.35)) / PARTS;
    for (let c = 0; c < PARTS; c++) {
      if (inPart[c] < full) owes[c] = Math.min(10, owes[c] + dt * (3 + (full - inPart[c]) * 0.5));
      for (; owes[c] >= 1; owes[c]--) waft(c);
    }
    // and the tree always lets a few go
    if (up < pool.length * 0.75) owed += dt * (phone ? 6 : 12) * (1 + gust * 3);
    for (; owed >= 1; owed--) shed();

    uT.value = t;
    let n = 0;
    const put = (p: Petal) => {
      if (p.show <= 0.01) return;
      at.setXYZW(n, p.x, p.y, p.size, 0);
      turn.setXYZW(n, p.a, p.b, p.c, 0);
      look.setXYZ(n, p.show, p.tint, p.state === FALLING && p.z > 1.8 ? 0.16 + (p.z - 1.8) * 0.16 : 0);
      n++;
    };
    for (const p of list) if (p.state !== GONE && p.z < 1.8) put(p);
    for (const p of list) if (p.state !== GONE && p.z >= 1.8) put(p);
    geo.instanceCount = n;
    for (const b of [at, turn, look]) b.needsUpdate = true;
  };

  const ropes: { a: number; v: number }[] = [];

  let warm = false;
  return {
    maxRatio: 2,
    resize(v: View) {
      const { s, ox, oy } = houseView(v.w, v.h);
      uWin.value.set(v.w, v.h);
      uOff.value.set(ox, oy);
      uS.value = s;
      Object.assign(area, { x: ox / s, y: oy / s, w: v.w / s, h: v.h / s });
      uArea.value.set(area.x, area.y, area.w, area.h);
      ax.fill(0);
      ay.fill(0);
      phone = v.phone;
      if (warm) return;
      // it has been blowing for a while when you arrive
      warm = true;
      for (let i = 0; i < 200; i++) step(0.1, i * 0.1 - 20);
      gustAt = 4;
    },
    step(dt, t) {
      if (dt > 0) steppedAt = performance.now();
      step(dt, t);
    },
    draw(r) {
      back.draw(r);
      r.render(scene, cam);
    },
    swing(i, x, y, dt) {
      const r = (ropes[i] ??= { a: 0, v: 0 });
      const p = here(x, y);
      const t = uT.value;
      const [wx] = airAt(p.x, p.y);
      const rest = 4 * Math.sin(t * 0.8 + i * 2.1) + 5 * gust + clamp(-wx * 0.16, -46, 46);
      for (let k = 0; k < 4; k++) {
        r.v += ((rest - r.a) * 22 - r.v * 2.2) * (dt / 4);
        r.a += r.v * (dt / 4);
      }
      return clamp(r.a, -55, 55);
    },
    dispose() {
      removeEventListener('pointermove', onMove);
      removeEventListener('touchmove', onTouch);
      removeEventListener('touchend', letGo);
      removeEventListener('pointerdown', onPress);
      back.dispose();
      mat.dispose();
      geo.dispose();
      quad.dispose();
      for (const x of [pic, mask, air]) x.dispose();
    },
  };
}
