import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Berth, View } from './engine';

/**
 * The rooms as spacecraft: a wheel, a satellite, a long truss station and a garden under glass. You can take one by the
 * hand and spin it. The models are made by the scripts in client/scripts/stations.
 *
 * Each craft is drawn on its own small picture first (twice as fine as the page on a normal screen, with its own shadow
 * and its own tone), then laid over what's on the canvas. So it stays crisp at 110 px and nothing else on the canvas changes.
 */

export const KINDS = ['wheel', 'satellite', 'truss', 'garden'] as const;

const DIR = '/themes/stations/';
/** how far the camera is, in craft radii: a long lens */
const LENS = 7;
/** room round a craft for its glow, in radii */
const ROOM = 1.22;
/** the room's own paint, one of these */
const PAINT = ['#e8a77e', '#8fb6ab', '#d9b45f', '#9aa9d6', '#d4909a', '#a9b98a'];

interface Joint {
  at: THREE.Vector3;
  axis: THREE.Vector3;
}
interface Model {
  name: string;
  parts: Map<string, THREE.BufferGeometry>;
  joints: Record<string, Joint>;
  lights: Map<string, THREE.BufferGeometry>;
  /** the ferry's round trip: evenly spaced points, and where its nose points in port */
  flight?: { path: Float32Array; nose: THREE.Vector3 };
}
const LEGS = 160;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const x = clamp((v - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

// ---------------------------------------------------------------- light

/** What a craft sees around it: the hole behind it, its disc of light, black sky, and a soft cool light on our side. */
const SKY = /* glsl */ `
varying vec3 vDir;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec3 d = normalize(vDir);
  float c = cos(-.2), s = sin(-.2);
  vec3 q = vec3(d.x * c + d.y * s, -d.x * s + d.y * c, d.z);
  float away = acos(clamp(-q.z, -1., 1.));           // from the hole's middle
  float lon = atan(q.x, -q.z), lat = asin(clamp(q.y, -1., 1.));
  vec3 pearl = vec3(1., .86, .68), sand = vec3(1., .62, .38), dusk = vec3(.45, .34, .62);
  // light bent round the hole: a bright ring, brightest on top
  float turn = atan(q.y, q.x);
  float lanes = .55 + .9 * n(vec2(turn * 2., away * 34.));
  float ring = smoothstep(.40, .47, away) * exp(-max(0., away - .47) * 5.2);
  vec3 col = mix(sand, pearl, exp(-max(0., away - .47) * 6.)) * ring * lanes * (7. + 9. * smoothstep(-.3, 1., sin(turn)));
  // the disc itself: a thin belt all the way round, strongest near the hole, faint on our side
  float belt = exp(-pow(abs(lat) / (.05 + .05 * smoothstep(0., 2.5, abs(lon))), 1.6));
  float along = mix(.055, 1., exp(-pow(abs(lon) / 1.05, 2.)));
  col += mix(sand, pearl, along) * belt * along * (.6 + .8 * n(vec2(lon * 3., lat * 60.))) * 26.;
  col += sand * exp(-abs(lat) * 5.) * along * .9;
  col *= smoothstep(.36, .44, away) * .98 + .02 * step(.36, away);
  // our side: a big soft cool light up on the left, a little warmth from below
  float soft = exp(-pow(acos(clamp(dot(d, normalize(vec3(-.45, .62, .75))), -1., 1.)) / .62, 2.));
  col += vec3(.50, .68, 1.) * soft * 1.5;
  float low = exp(-pow(acos(clamp(dot(d, normalize(vec3(.5, -.7, .55))), -1., 1.)) / .6, 2.));
  col += vec3(1., .70, .46) * low * .30;
  col += dusk * .035 + vec3(.5, .6, 1.) * .03 * smoothstep(-.4, 1., d.y);
  // a few stars
  vec2 g = vec2(lon, lat) * 26.; vec2 id = floor(g);
  col += vec3(.9, .95, 1.) * step(.985, h(id)) * smoothstep(.3, .0, length(fract(g) - .5)) * 1.6;
  gl_FragColor = vec4(col, 1.);
}`;

function skyMap(gl: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 48, 32);
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, fragmentShader: SKY, vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }' });
  s.add(new THREE.Mesh(geo, mat));
  const make = new THREE.PMREMGenerator(gl);
  const t = make.fromScene(s, 0, 0.1, 100, { size: 256 });
  make.dispose();
  geo.dispose();
  mat.dispose();
  return t;
}

/** film-like tone (ACES, fitted by Stephen Hill) and out as plain screen values */
const TONE = /* glsl */ `
vec3 film(vec3 c){
  c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c;
  c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .432951) + .238081);
  c = clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
}`;

interface Shared {
  uTime: { value: number };
  uLit: { value: number };
  uSeed: { value: number };
  uPaint: { value: THREE.Color };
  uHover: { value: number };
  uExposure: { value: number };
}

function hullMaterial(tex: Record<'color' | 'relief' | 'finish', THREE.Texture>, own: Shared, glass: boolean) {
  const m = new THREE.MeshStandardMaterial({ map: tex.color, roughness: 1, metalness: 1 });
  if (glass) {
    m.transparent = true;
    m.depthWrite = false;
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
  }
  m.customProgramCacheKey = () => `station${glass}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own, { uRelief: { value: tex.relief }, uFinish: { value: tex.finish } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 shade; varying vec4 vShade; varying float vRim;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uRelief, uFinish; uniform float uTime, uLit, uSeed, uHover, uExposure; uniform vec3 uPaint;
        varying vec4 vShade;
        float h1(float n){ return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
        ${TONE}
        /** is this window lit? A few go on and off over the minutes; more are lit when more people are in */
        float lit(float id){
          float a = h1(id), T = 70. + 160. * h1(id + .31), t = uTime / T + a * 57., k = floor(t), f = smoothstep(0., 1.4 / T, fract(t));
          float was = h1(id + (k - 1.) * 1.37), now = h1(id + k * 1.37);
          return mix(smoothstep(uLit + .02, uLit - .02, was), smoothstep(uLit + .02, uLit - .02, now), f);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec3 cT = texture2D(map, vMapUv).rgb, rT = texture2D(uRelief, vMapUv).rgb, fT = texture2D(uFinish, vMapUv).rgb;
        float who = floor(vShade.b * 255. + .5), lamp = step(254.5, who), paint = step(253.5, who) * (1. - lamp), cell = step(252.5, who) * step(who, 253.5);
        float open = vShade.r;
        diffuseColor.rgb = cT * mix(vec3(1.), uPaint, paint) * (.86 + .28 * vShade.a) * mix(vec3(.62, .55, .49), vec3(1.), smoothstep(.12, .8, open));
        // windows are dark glass that somebody may have lit
        float glow = fT.r, on = mix(lit(floor(vMapUv.x * 32.) + who * 1.73 + uSeed), 1., lamp);
        vec3 room = cT * cT * vec3(1.15, .92, .7) * glow * mix(.015, 2.1, on) * (1. + lamp * .5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .014, .018), smoothstep(.03, .3, glow));`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        vec2 lean = rT.xy * 2. - 254. / 255.;
        // seen from far away small bumps become roughness, so foil and bolts never sparkle or go flat
        float spread = clamp(rT.z * rT.z - dot(lean, lean), 0., .5);
        float roughnessFactor = pow(pow(max(fT.g, .05), 4.) + spread * .9, .25);`,
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fT.b * (1. - smoothstep(.03, .3, glow));')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        {
          vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vMapUv), s1 = dFdy(vMapUv);
          vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
          vec3 T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
          float det = max(dot(T, T), dot(B, B));
          float k = det == 0. ? 0. : inversesqrt(det);
          normal = normalize((T * lean.x + B * lean.y) * k + normal * sqrt(max(.05, 1. - dot(lean, lean))));
        }`,
      )
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = room;')
      // solar cells: dark blue glass that gives back a blue-white, never plain white
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = mix(material.specularF90, .28, cell); material.specularColorBlended = mix(material.specularColorBlended, vec3(.035, .06, .13) + diffuseColor.rgb * .25, cell);')
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(open, material.diffuseContribution);
        float nv = saturate(dot(geometryNormal, geometryViewDir));
        reflectedLight.indirectSpecular *= computeMultiBounceOcclusion(computeSpecularOcclusion(nv, open, material.roughness), material.specularColorBlended);
        reflectedLight.directDiffuse *= smoothstep(-.1, .45, open);
        reflectedLight.directSpecular *= smoothstep(.0, .5, open);
        // pools of light from the craft's own lamps and windows
        reflectedLight.indirectDiffuse += material.diffuseContribution * vec3(1., .70, .42) * vShade.g * vShade.g * (1.1 + .9 * uLit) * 2.6;`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        outgoingLight += vec3(1., .86, .66) * uHover * pow(1. - nv, 3.) * open * .55;
        ${
          glass
            ? // only what it reflects, and a breath of tint
              'vec3 seen = film(totalSpecular * uExposure * .8); gl_FragColor = vec4(seen + vec3(.010, .013, .014), min(1., max(seen.r, max(seen.g, seen.b)) * .75 + .05));'
            : 'gl_FragColor = vec4(film(outgoingLight * uExposure), 1.);'
        }`,
      )
      .replace('#include <tonemapping_fragment>', '')
      .replace('#include <colorspace_fragment>', '')
      .replace('#include <premultiplied_alpha_fragment>', '')
      .replace('#include <dithering_fragment>', '');
  };
  return m;
}

// ---------------------------------------------------------------- the files

async function loadModels(): Promise<Model[]> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const file = await loader.loadAsync(`${DIR}stations.glb`);
  const out: Model[] = [];
  for (const craft of file.scene.children) {
    const extra = craft.userData as {
      shade: number;
      uv: number;
      groups: string[];
      group: number[];
      lights: { p: [number, number, number]; kind: string; group: string }[];
      joints: Record<string, { at: [number, number, number]; axis: [number, number, number] }>;
      flight?: { nose: [number, number, number]; points: [number, number, number][] };
    };
    const shade = (await file.parser.getDependency('accessor', extra.shade)) as THREE.BufferAttribute;
    const lists = new Map<string, THREE.BufferGeometry[]>();
    const v = new THREE.Vector3();
    const turn = new THREE.Matrix3();
    const joint = (g: string) => extra.joints[g]?.at ?? [0, 0, 0];
    let at = 0;
    craft.children.forEach((node, i) => {
      node.updateMatrix();
      const src = (node as THREE.Mesh).geometry;
      const P = src.getAttribute('position');
      const N = src.getAttribute('normal');
      const T = src.getAttribute('uv');
      const count = P.count;
      const group = extra.groups[extra.group[i]];
      const o = joint(group);
      const pos = new Float32Array(count * 3);
      const nor = new Int8Array(count * 4);
      const uv = new Float32Array(count * 2);
      turn.getNormalMatrix(node.matrix);
      for (let j = 0; j < count; j++) {
        v.fromBufferAttribute(P, j).applyMatrix4(node.matrix);
        pos[j * 3] = v.x - o[0];
        pos[j * 3 + 1] = v.y - o[1];
        pos[j * 3 + 2] = v.z - o[2];
        v.fromBufferAttribute(N, j).applyMatrix3(turn).normalize();
        nor[j * 4] = Math.round(v.x * 127);
        nor[j * 4 + 1] = Math.round(v.y * 127);
        nor[j * 4 + 2] = Math.round(v.z * 127);
        uv[j * 2] = T.getX(j) * extra.uv;
        uv[j * 2 + 1] = T.getY(j) * extra.uv;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('shade', new THREE.BufferAttribute((shade.array as Uint8Array).slice(at * 4, (at + count) * 4), 4, true));
      const idx = Array.from(src.index!.array);
      if (node.matrix.determinant() < 0) for (let k = 0; k < idx.length; k += 3) [idx[k], idx[k + 1]] = [idx[k + 1], idx[k]];
      g.setIndex(idx);
      at += count;
      const list = lists.get(group);
      if (list) list.push(g);
      else lists.set(group, [g]);
    });
    const parts = new Map<string, THREE.BufferGeometry>();
    for (const [group, list] of lists) {
      parts.set(group, mergeGeometries(list));
      list.forEach((g) => g.dispose());
    }
    const lights = new Map<string, THREE.BufferGeometry>();
    for (const group of new Set(extra.lights.map((l) => l.group))) {
      const mine = extra.lights.filter((l) => l.group === group);
      const o = joint(group);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(mine.flatMap((l) => [l.p[0] - o[0], l.p[1] - o[1], l.p[2] - o[2]]), 3));
      g.setAttribute('kind', new THREE.Float32BufferAttribute(mine.flatMap((l, i) => [['red', 'green', 'white', 'amber', 'warm'].indexOf(l.kind), i * 0.37]), 2));
      lights.set(group, g);
    }
    let flight: Model['flight'];
    if (extra.flight) {
      const curve = new THREE.CatmullRomCurve3(extra.flight.points.map((p) => new THREE.Vector3(...p)));
      curve.arcLengthDivisions = 600;
      flight = { nose: new THREE.Vector3(...extra.flight.nose), path: new Float32Array(curve.getSpacedPoints(LEGS).flatMap((p) => p.toArray())) };
    }
    out.push({
      flight,
      name: craft.name,
      parts,
      lights,
      joints: Object.fromEntries(Object.entries(extra.joints).map(([k, j]) => [k, { at: new THREE.Vector3(...j.at), axis: new THREE.Vector3(...j.axis) }])),
    });
  }
  file.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  return out;
}

function loadPicture(gl: THREE.WebGLRenderer, name: string, colour: boolean) {
  return new THREE.TextureLoader().loadAsync(`${DIR}${name}.avif`).then((t) => {
    t.flipY = false;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    gl.initTexture(t);
    return t;
  });
}

// ---------------------------------------------------------------- one craft

const Y = new THREE.Vector3(0, 1, 0);
const turnBy = (q: THREE.Quaternion, w: THREE.Vector3, dt: number, tmp: THREE.Quaternion, axis: THREE.Vector3) => {
  const a = w.length() * dt;
  if (a < 1e-9) return;
  q.premultiply(tmp.setFromAxisAngle(axis.copy(w).normalize(), a)).normalize();
};
/** the turn that takes b to a, as axis times angle */
const between = (a: THREE.Quaternion, b: THREE.Quaternion, out: THREE.Vector3, tmp: THREE.Quaternion) => {
  tmp.copy(b).conjugate().premultiply(a);
  if (tmp.w < 0) tmp.set(-tmp.x, -tmp.y, -tmp.z, -tmp.w);
  const s = Math.hypot(tmp.x, tmp.y, tmp.z);
  return out.set(tmp.x, tmp.y, tmp.z).multiplyScalar(s < 1e-7 ? 2 : (2 * Math.atan2(s, tmp.w)) / s);
};

/** its good side (tilt towards us, lean), and how it turns when left alone: all the way round, or back and forth */
const POSE: Record<string, { tilt: number; lean: number; yaw: number; round: number; sweep: number; exposure: number }> = {
  wheel: { tilt: 0.42, lean: -0.2, yaw: 0.35, round: 0.055, sweep: 0, exposure: 1 },
  satellite: { tilt: 0.3, lean: 0.24, yaw: -0.5, round: 0, sweep: 0.55, exposure: 1 },
  truss: { tilt: 0.34, lean: -0.12, yaw: 0.45, round: 0, sweep: 0.5, exposure: 1 },
  garden: { tilt: 0.3, lean: 0.12, yaw: 0, round: 0.045, sweep: 0, exposure: 1 },
};

/** how long a spin from the hand lasts, seconds to fall to a third */
const GLIDE = 1.9;
const STEP = 1 / 120;

const T1 = new THREE.Quaternion();
const T2 = new THREE.Quaternion();
const T3 = new THREE.Quaternion();
const V1 = new THREE.Vector3();
const V2 = new THREE.Vector3();
const V3 = new THREE.Vector3();
const E1 = new THREE.Euler();

class Craft {
  readonly body = new THREE.Group();
  private groups: { name: string; g: THREE.Group; joint?: Joint }[] = [];
  private off: [number, number] = [0, 0];
  readonly paint: THREE.Color;
  readonly seed: number;
  private pose: (typeof POSE)[string];
  // where it is on the page
  x: number;
  y: number;
  r: number;
  ring: Float64Array = new Float64Array(3);
  ringOn = 0;
  berth: Berth;
  show = 0;
  gone = false;
  // how it's turned
  private q = new THREE.Quaternion();
  private spin = new THREE.Vector3();
  private feel = new THREE.Vector3();
  private quiet = 0;
  private home = 1;
  private yaw0 = 0;
  private clock: number;
  private float: number;
  held = false;
  private px = 0;
  private py = 0;
  // the small sign that you can take it
  hot = false;
  hover = 0;
  private hx = 0;
  private hy = 0;
  private lean = new THREE.Vector2();
  lit: number;
  time: number;
  target: THREE.WebGLRenderTarget | null = null;

  constructor(
    readonly model: Model,
    b: Berth,
    hull: THREE.Material,
    glass: THREE.Material,
    lamps: THREE.Material,
  ) {
    const h = hash(b.id);
    this.berth = b;
    this.seed = h % 977;
    this.paint = new THREE.Color(PAINT[(h >>> 8) % PAINT.length]);
    this.pose = POSE[model.name];
    this.clock = (h % 1000) * 0.83;
    this.float = (h % 777) * 0.31;
    this.time = (h % 5000) * 1.7;
    this.x = b.x;
    this.y = b.y;
    this.r = b.r;
    this.lit = this.wantLit();
    if (b.ring) this.ring.set([b.ring.y, b.ring.rx, b.ring.ry]);
    for (const [name, geo] of model.parts) {
      const g = this.group(name);
      const clear = name === 'glass';
      const m = new THREE.Mesh(geo, clear ? glass : hull);
      m.castShadow = m.receiveShadow = !clear;
      m.renderOrder = clear ? 3 : 0;
      m.frustumCulled = false;
      g.add(m);
    }
    for (const [name, geo] of model.lights) {
      const p = new THREE.Points(geo, lamps);
      p.frustumCulled = false;
      p.renderOrder = 5;
      this.group(name).add(p);
    }
    this.idle(this.clock, this.q);
    this.body.visible = false;
  }

  private group(name: string) {
    const had = this.groups.find((o) => o.name === name);
    if (had) return had.g;
    const g = new THREE.Group();
    const joint = this.model.joints[name];
    if (joint) g.position.copy(joint.at);
    this.groups.push({ name, g, joint });
    this.body.add(g);
    return g;
  }

  private wantLit() {
    return 0.34 + 0.56 * (1 - Math.exp(-this.berth.people / 3));
  }

  /** how it's turned when nobody touches it, at time t */
  private idle(t: number, out: THREE.Quaternion) {
    const p = this.pose;
    const s = this.seed;
    E1.set(p.tilt + 0.05 * Math.sin(t * 0.13 + s) + 0.03 * Math.sin(t * 0.071 + s * 2), 0, p.lean + 0.05 * Math.sin(t * 0.097 + s * 1.7) + 0.025 * Math.sin(t * 0.041 + s), 'ZXY');
    const yaw = p.yaw + this.yaw0 + p.round * t + p.sweep * (0.7 * Math.sin(t * 0.061 + s) + 0.3 * Math.sin(t * 0.0373 + s * 3));
    return out.setFromEuler(E1).multiply(T3.setFromAxisAngle(Y, yaw));
  }

  move(b: Berth) {
    this.berth = b;
    this.gone = false;
  }

  /** straight to its place, no easing */
  settle() {
    this.x = this.berth.x;
    this.y = this.berth.y;
    this.r = this.berth.r;
    this.lit = this.wantLit();
    this.show = this.gone ? 0 : 1;
    const g = this.berth.ring;
    if (g) this.ring.set([g.y, g.rx, g.ry]);
    this.ringOn = g ? 1 : 0;
  }

  grab(x?: number, y?: number) {
    this.held = true;
    this.spin.set(0, 0, 0);
    this.feel.set(0, 0, 0);
    this.quiet = 0;
    this.home = 0;
    const [dx, dy] = this.drift();
    this.px = x === undefined ? 0 : (x - this.x - dx) / this.r;
    this.py = y === undefined ? 0 : -(y - this.y - dy) / this.r;
  }

  /** rolls it under the finger: the spot you hold goes where the finger goes */
  drag(dx: number, dy: number, dt: number) {
    if (!this.held) return;
    let ux = dx / this.r;
    let uy = -dy / this.r;
    const n = Math.max(1, Math.ceil(Math.hypot(ux, uy) / 0.05));
    ux /= n;
    uy /= n;
    V3.set(0, 0, 0);
    for (let i = 0; i < n; i++) {
      const mx = this.px + ux / 2;
      const my = this.py + uy / 2;
      // the spot on a ball a little smaller than its reach; past the edge it keeps rolling
      const R = 0.8;
      const d = Math.hypot(mx, my);
      const k = d > R * 0.9 ? (R * 0.9) / d : 1;
      const x = (mx * k) / R;
      const y = (my * k) / R;
      const z = Math.sqrt(1 - x * x - y * y);
      const vx = ux / R;
      const vy = uy / R;
      const vz = -(x * vx + y * vy) / z;
      V1.set(y * vz - z * vy, z * vx - x * vz, x * vy - y * vx);
      V3.add(V1);
      turnBy(this.q, V1, 1, T1, V2);
      this.px += ux;
      this.py += uy;
    }
    const t = Math.max(dt, 1 / 1000);
    this.feel.lerp(V3.multiplyScalar(1 / t), ease(t, 28));
    this.quiet = 0;
  }

  drop() {
    if (!this.held) return;
    this.held = false;
    this.spin.copy(this.feel);
    const s = this.spin.length();
    if (s > 16) this.spin.multiplyScalar(16 / s);
  }

  point(x?: number, y?: number) {
    this.hx = x === undefined ? 0 : clamp((x - this.x) / this.r, -1, 1);
    this.hy = y === undefined ? 0 : clamp((y - this.y) / this.r, -1, 1);
  }

  get busy() {
    return this.held || this.spin.lengthSq() > 0.0036 || (this.hot ? this.hover < 0.98 : this.hover > 0.02);
  }

  step(dt: number, still: boolean) {
    if (dt <= 0) return this.settle();
    // on the page
    const k = ease(dt, 5);
    this.x += (this.berth.x - this.x) * k;
    this.y += (this.berth.y - this.y) * k;
    this.r += (this.berth.r - this.r) * k;
    const g = this.berth.ring;
    if (g) {
      this.ring[0] += (g.y - this.ring[0]) * k;
      this.ring[1] += (g.rx - this.ring[1]) * k;
      this.ring[2] += (g.ry - this.ring[2]) * k;
    }
    this.ringOn = clamp(this.ringOn + (g && !this.gone ? dt : -dt) * 1.4, 0, 1);
    this.show = still && !this.gone ? 1 : clamp(this.show + (this.gone ? -dt / 0.55 : dt / 1.3), 0, 1);
    this.lit += (this.wantLit() - this.lit) * ease(dt, 0.8);
    this.hover += ((this.hot || this.held ? 1 : 0) - this.hover) * ease(dt, 9);
    this.lean.x += ((this.hot && !this.held ? this.hx : 0) - this.lean.x) * ease(dt, 6);
    this.lean.y += ((this.hot && !this.held ? this.hy : 0) - this.lean.y) * ease(dt, 6);
    if (!still) {
      this.time += dt;
      if (!this.held) this.float += dt;
    }
    const n = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    for (let i = 0; i < n; i++) this.turn(dt / n, still);
  }

  private turn(dt: number, still: boolean) {
    if (this.held) {
      // resting the finger lets the speed out of it
      this.quiet += dt;
      if (this.quiet > 0.045) this.feel.multiplyScalar(Math.exp(-dt / 0.05));
      return;
    }
    const was = this.spin.length();
    if (was > 0) {
      // air-like at speed, a touch of grip at the end so it really comes to rest
      const now = Math.max(0, was * Math.exp(-dt / (still ? 0.45 : GLIDE)) - 0.02 * dt);
      this.spin.multiplyScalar(now / was);
      turnBy(this.q, this.spin, dt, T1, V2);
    }
    if (still) return;
    if (this.spin.lengthSq() < 0.6) this.home = Math.min(1, this.home + dt / 5.5);
    if (this.home <= 0) return;
    this.clock += dt * this.home;
    // models that turn all the way round only need righting, not winding back
    if (this.home < 0.4 && this.pose.round) this.matchYaw();
    this.idle(this.clock, T2);
    const e = between(T2, this.q, V1, T1);
    const s = smooth(0, 1, this.home);
    const far = e.length();
    // slowly: never faster than a quarter turn in six seconds
    const rate = Math.min(1.1 * s, far > 1e-6 ? (0.26 * s) / far : 9);
    turnBy(this.q, e.multiplyScalar(rate), dt, T1, V2);
  }

  private matchYaw() {
    const was = this.yaw0;
    this.yaw0 = 0;
    this.idle(this.clock, T2);
    T1.copy(T2).conjugate().multiply(this.q);
    this.yaw0 = 2 * Math.atan2(T1.y, T1.w);
    if (Math.hypot(T1.y, T1.w) < 0.05) this.yaw0 = was; // upside down exactly: any way round will do
  }

  drift(): [number, number] {
    const t = this.float;
    const s = this.seed;
    this.off[0] = 2.6 * Math.sin(t * 0.21 + s * 1.7) + 1.2 * Math.sin(t * 0.47 + s);
    this.off[1] = 3.2 * Math.sin(t * 0.33 + s) + 1.4 * Math.sin(t * 0.61 + s * 2.3);
    return this.off;
  }

  /** puts the parts where they belong for this picture */
  dress(out: THREE.Quaternion) {
    const t = this.time;
    const s = this.seed;
    for (let i = 0; i < this.groups.length; i++) {
      const { name, g, joint } = this.groups[i];
      if (!joint) continue;
      if (name === 'ferry') {
        this.fly(g);
        continue;
      }
      const a =
        name === 'ring' ? t * 0.16
        : name === 'dish' ? 0.9 * Math.sin(t * 0.083 + s) + 0.35 * Math.sin(t * 0.19 + s * 2)
        : 0.3 * Math.sin(t * 0.047 + s) + 0.1;
      g.quaternion.setFromAxisAngle(joint.axis, a);
    }
    E1.set(this.lean.y * 0.09, this.lean.x * 0.09, 0);
    out.setFromEuler(E1).multiply(this.q);
    this.body.quaternion.copy(out);
    const v = 1 - (1 - this.show) ** 3;
    this.body.scale.setScalar(0.72 + 0.28 * v);
  }

  /** the ferry: every few minutes it backs out of its port, goes round once and comes home */
  private fly(g: THREE.Group) {
    const { path, nose } = this.model.flight!;
    const s = this.seed;
    const every = 170 + (s % 90);
    const far = 0.5 * path.length; // longer trips take longer
    const lasts = 34 + far * 0.03;
    const u = clamp((((this.time + s * 13) % every) - 20) / lasts, 0, 1);
    // gently out of port, steady round, gently in again
    const e = u * u * u * (u * (u * 6 - 15) + 10);
    const k = e * LEGS;
    const i = Math.min(LEGS - 1, Math.floor(k));
    const f = k - i;
    const a = i * 3;
    g.position.set(path[a] + (path[a + 3] - path[a]) * f, path[a + 1] + (path[a + 4] - path[a + 1]) * f, path[a + 2] + (path[a + 5] - path[a + 2]) * f);
    // nose first once it's clear of the port
    const p = Math.max(0, i - 2) * 3;
    const n = Math.min(LEGS, i + 3) * 3;
    V1.set(path[n] - path[p], path[n + 1] - path[p + 1], path[n + 2] - path[p + 2]).normalize();
    T1.setFromUnitVectors(nose, V1);
    g.quaternion.identity().slerp(T1, smooth(0.045, 0.16, e) * smooth(0.985, 0.9, e));
  }

  /** test and debug: how it's turned */
  get turned() {
    return this.q;
  }
  get speed() {
    return this.spin;
  }
}

// ---------------------------------------------------------------- all of them

const LAMPS = [
  [1.0, 0.16, 0.1],
  [0.2, 1.0, 0.45],
  [1.0, 0.95, 0.88],
  [1.0, 0.6, 0.22],
  [1.0, 0.74, 0.4],
];

export class Stations {
  private list = new Map<string, Craft>();
  private order: Craft[] = [];
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(20, 1, LENS - 1.6, LENS + 1.6);
  private sun = new THREE.DirectionalLight('#ffdfb4', 1);
  /** the far side of the disc, from below and behind: the thin warm edge on the dark side */
  private edge = new THREE.DirectionalLight('#ffb07a', 1);
  private behind = new THREE.Color();
  private view: View = { w: 1, h: 1, ratio: 1, back: 1, phone: false };
  private at = { x: 0, y: 0, r: 200 };
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private lay: THREE.Scene;
  private layMat: THREE.ShaderMaterial;
  private ringScene: THREE.Scene;
  private ringMat: THREE.ShaderMaterial;
  private turned = new THREE.Quaternion();

  private constructor(
    private models: Model[],
    private tex: Record<'color' | 'relief' | 'finish', THREE.Texture>,
    private sky: THREE.WebGLRenderTarget,
    private own: Shared,
    private hull: THREE.Material,
    private glass: THREE.Material,
    private lamps: THREE.ShaderMaterial,
  ) {
    this.scene.environment = sky.texture;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -1.03;
    c.right = c.top = 1.03;
    c.near = 1;
    c.far = 5;
    this.sun.shadow.radius = 2.6;
    this.sun.shadow.bias = -0.0012;
    this.sun.shadow.normalBias = 0.006;
    this.scene.add(this.sun, this.sun.target, this.edge, this.edge.target);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const over: THREE.ShaderMaterialParameters = {
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    };
    this.layMat = new THREE.ShaderMaterial({
      ...over,
      uniforms: { uPic: { value: null }, uPart: { value: 1 }, uShow: { value: 1 }, uPx: { value: 1 } },
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform sampler2D uPic; uniform float uPart, uShow, uPx;
        vec3 soft(vec2 p, float lod, float r){
          vec3 c = vec3(0.);
          for (int i = 0; i < 8; i++) { float a = float(i) * .7854 + lod; c += textureLod(uPic, p + vec2(cos(a), sin(a)) * r, lod).rgb; }
          return c * .125;
        }
        void main(){
          vec2 p = vUv * uPart;
          vec4 c = textureLod(uPic, p, 0.);
          // a little light spills over in the lens
          float l = log2(uPx) - 5.4;
          vec3 g = soft(p, l, .012 * uPart) * .6 + soft(p, l + 1.4, .035 * uPart) * .55;
          c.rgb += g * g * .30 * smoothstep(1., .8, max(abs(vUv.x - .5), abs(vUv.y - .5)) * 2.);
          gl_FragColor = c * uShow;
        }`,
    });
    this.lay = new THREE.Scene();
    const m = new THREE.Mesh(geo, this.layMat);
    m.frustumCulled = false;
    this.lay.add(m);
    this.ringMat = new THREE.ShaderMaterial({
      ...over,
      uniforms: { uHalf: { value: new THREE.Vector2() }, uR: { value: new THREE.Vector2() }, uSide: { value: 1 }, uShow: { value: 1 }, uGlint: { value: 0 }, uFine: { value: 1 } },
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform vec2 uHalf, uR; uniform float uSide, uShow, uGlint, uFine;
        void main(){
          vec2 p = (vUv * 2. - 1.) * uHalf;
          float side = -p.y * uSide; if (side < 0.) discard;
          vec2 q = p / uR; float f = length(q);
          float d = abs((f - 1.) * f / max(length(p / (uR * uR)), 1e-5));
          float w = 1.15 * .5, line = clamp((w - d) * uFine + .5, 0., 1.);
          float front = smoothstep(-1., 1., -q.y);
          float a = atan(q.x, -q.y), g = abs(mod(a - uGlint + 3.14159, 6.28318) - 3.14159);
          float shine = exp(-g * g * 26.) * (.35 + .65 * front);
          float k = line * (mix(.10, .46, front) + shine * .5) + exp(-d * d * .10) * shine * .10;
          gl_FragColor = vec4(mix(vec3(.92, .86, .80), vec3(1., .90, .74), front) * k, k * .6) * uShow;
        }`,
    });
    this.ringScene = new THREE.Scene();
    const rm = new THREE.Mesh(geo, this.ringMat);
    rm.frustumCulled = false;
    this.ringScene.add(rm);
  }

  static async load(gl: THREE.WebGLRenderer): Promise<Stations> {
    const [models, color, relief, finish] = await Promise.all([loadModels(), loadPicture(gl, 'color', true), loadPicture(gl, 'relief', false), loadPicture(gl, 'finish', false)]);
    const tex = { color, relief, finish };
    const own: Shared = { uTime: { value: 0 }, uLit: { value: 0.5 }, uSeed: { value: 0 }, uPaint: { value: new THREE.Color() }, uHover: { value: 0 }, uExposure: { value: 1 } };
    const lamps = new THREE.ShaderMaterial({
      uniforms: { uTime: own.uTime, uSeed: own.uSeed, uSize: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `
        attribute vec2 kind; uniform float uTime, uSeed, uSize; varying vec3 vC;
        void main(){
          vec4 p = modelViewMatrix * vec4(position, 1.);
          p.z += .035; // in front of the thing it sits on
          gl_Position = projectionMatrix * p;
          float t = uTime + uSeed + kind.y * 7.;
          float slow = .55 + .45 * sin(t * 1.1), pulse = pow(max(0., sin(t * .9)), 24.);
          float k = kind.x < 1.5 ? slow : kind.x < 2.5 ? .12 + pulse : kind.x < 3.5 ? .5 + .2 * sin(t * .5) : .8;
          vec3 c = kind.x < .5 ? vec3(${LAMPS[0]}) : kind.x < 1.5 ? vec3(${LAMPS[1]}) : kind.x < 2.5 ? vec3(${LAMPS[2]}) : kind.x < 3.5 ? vec3(${LAMPS[3]}) : vec3(${LAMPS[4]});
          vC = c * k;
          gl_PointSize = uSize * (kind.x > 1.5 && kind.x < 2.5 ? 1.25 : 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main(){
          float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard;
          float core = smoothstep(.16, .06, d), halo = pow(1. - d, 3.) * .42;
          gl_FragColor = vec4(vC * halo + mix(vC, vec3(1.), .6) * core * min(1., dot(vC, vec3(.6))), 0.);
        }`,
    });
    return new Stations(models, tex, skyMap(gl), own, hullMaterial(tex, own, false), hullMaterial(tex, own, true), lamps);
  }

  resize(v: View) {
    this.view = v;
  }

  hole(x: number, y: number, radius: number) {
    this.at.x = x;
    this.at.y = y;
    this.at.r = Math.max(1, radius);
  }

  place(list: Berth[]) {
    for (const c of this.order) c.gone = true;
    for (const b of list) {
      const c = this.list.get(b.id);
      if (c && (b.kind === undefined || this.models[b.kind % this.models.length] === c.model)) c.move(b);
      else {
        if (c) this.forget(c);
        const model = this.models[(b.kind ?? hash(b.id)) % this.models.length];
        const n = new Craft(model, b, this.hull, this.glass, this.lamps);
        this.list.set(b.id, n);
        this.order.push(n);
        this.scene.add(n.body);
      }
    }
  }

  private forget(c: Craft) {
    c.target?.dispose();
    this.scene.remove(c.body);
    this.order.splice(this.order.indexOf(c), 1);
    if (this.list.get(c.berth.id) === c) this.list.delete(c.berth.id);
  }

  step(dt: number, _t: number, still: boolean) {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const c = this.order[i];
      c.step(dt, still);
      if (c.gone && c.show <= 0) this.forget(c);
    }
  }

  drift(id: string): [number, number] {
    return this.list.get(id)?.drift() ?? [0, 0];
  }

  hover(id: string | null, x?: number, y?: number) {
    for (const [k, c] of this.list) {
      c.hot = k === id;
      if (c.hot) c.point(x, y);
    }
  }

  grab(id: string, x?: number, y?: number) {
    this.list.get(id)?.grab(x, y);
  }

  drag(id: string, dx: number, dy: number, dt: number) {
    this.list.get(id)?.drag(dx, dy, dt);
  }

  drop(id: string) {
    this.list.get(id)?.drop();
  }

  busy() {
    for (const c of this.order) if (c.busy) return true;
    return false;
  }

  draw(gl: THREE.WebGLRenderer) {
    if (!this.order.length) return;
    const back = gl.getRenderTarget();
    const shadows = gl.shadowMap.enabled;
    const type = gl.shadowMap.type;
    const clear = gl.autoClear;
    const behind = gl.getClearColor(this.behind);
    const solid = gl.getClearAlpha();
    gl.setClearColor(0x000000, 0);
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    for (const c of this.order) this.one(gl, c, back);
    gl.shadowMap.enabled = shadows;
    gl.shadowMap.type = type;
    gl.autoClear = clear;
    gl.setClearColor(behind, solid);
    gl.setRenderTarget(back);
    gl.setViewport(0, 0, this.view.w, this.view.h);
  }

  private one(gl: THREE.WebGLRenderer, c: Craft, back: THREE.WebGLRenderTarget | null) {
    const { w, h, ratio } = this.view;
    const show = 1 - (1 - c.show) ** 2;
    if (show <= 0.002 || c.r < 2) return;
    const off = c.drift();
    const cx = (c.x + off[0]) * ratio;
    const cy = (c.y + off[1]) * ratio;
    const R = c.r * ratio * 0.985; // canvas px for a craft radius of 1
    if (cx + R * 1.3 < 0 || cy + R * 1.3 < 0 || cx - R * 1.3 > w * ratio || cy - R * 1.3 > h * ratio) return;
    // a square of whole canvas px round it; what's left over goes into the camera, so it glides without blurring
    const half = Math.ceil(R * ROOM) + 1;
    const x0 = Math.floor(cx) - half;
    const y0 = Math.floor(cy) - half;
    const size = half * 2;
    const fine = size * 2 <= 1100 ? 2 : 1;
    const need = size * fine;
    const have = Math.ceil((Math.max(c.berth.r * ratio * ROOM * 2 + 6, size) * fine) / 64) * 64;
    if (!c.target || c.target.width < need || c.target.width > have + 128) {
      c.target?.dispose();
      c.target = new THREE.WebGLRenderTarget(have, have, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    }

    // the camera looks straight at it; one unit at its middle is exactly R px
    const cam = this.cam;
    const u = half / R;
    const near = cam.near / LENS;
    const ox = (cx - Math.floor(cx)) / R;
    const oy = (cy - Math.floor(cy)) / R;
    cam.position.set(0, 0, LENS);
    cam.projectionMatrix.makePerspective((-u - ox) * near, (u - ox) * near, (u + oy) * near, (-u + oy) * near, cam.near, cam.far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    // the light comes from where the hole is, from this craft's place on the page
    const vx = clamp((this.at.x - c.x) / (this.at.r * 2.4), -1.6, 1.6);
    const vy = clamp(-(this.at.y - c.y) / (this.at.r * 2.4), -1.6, 1.6);
    this.sun.position.set(vx * 0.9 + (vx < 0 ? -0.35 : 0.35), vy * 0.7 + 0.75, -0.05).normalize().multiplyScalar(3);
    this.sun.intensity = 7.4;
    this.edge.position.set(-vx * 0.5 - (vx < 0 ? -0.7 : 0.7), vy * 0.4 - 0.4, -0.62).normalize().multiplyScalar(3);
    this.edge.intensity = 5;
    this.scene.environmentRotation.set(Math.atan(vy * 0.8), -Math.atan(vx * 0.8), 0, 'YXZ');
    this.scene.environmentIntensity = 1;

    const o = this.own;
    o.uTime.value = c.time;
    o.uLit.value = c.lit;
    o.uSeed.value = c.seed;
    o.uPaint.value.copy(c.paint);
    o.uHover.value = c.hover;
    o.uExposure.value = POSE[c.model.name].exposure;
    this.lamps.uniforms.uSize.value = Math.max(9, R * fine * 0.13);

    for (const k of this.order) k.body.visible = k === c;
    c.dress(this.turned);
    const t = c.target;
    t.viewport.set(0, 0, need, need);
    t.scissorTest = false;
    gl.setRenderTarget(t);
    gl.clear(true, true, false);
    gl.render(this.scene, cam);
    c.body.visible = false;

    gl.setRenderTarget(back);
    this.halo(gl, c, cx, cy, ratio, -1, show);
    gl.setViewport(x0 / ratio, h - (y0 + size) / ratio, size / ratio, size / ratio);
    const l = this.layMat.uniforms;
    l.uPic.value = t.texture;
    l.uPart.value = need / t.width;
    l.uPx.value = need;
    l.uShow.value = show;
    gl.render(this.lay, this.flat);
    this.halo(gl, c, cx, cy, ratio, 1, show);
  }

  /** half of the thin ring people sit on: the far half goes behind the craft */
  private halo(gl: THREE.WebGLRenderer, c: Craft, cx: number, cy: number, ratio: number, side: number, show: number) {
    if (c.ringOn <= 0 || c.ring[1] < 2) return;
    const rx = c.ring[1] * ratio;
    const ry = c.ring[2] * ratio;
    const hx = Math.ceil(rx) + 8;
    const hy = Math.ceil(ry) + 8;
    const x = Math.round(cx);
    const y = Math.round(cy + c.ring[0] * ratio);
    gl.setViewport((x - hx) / ratio, this.view.h - (y + hy) / ratio, (hx * 2) / ratio, (hy * 2) / ratio);
    const u = this.ringMat.uniforms;
    u.uHalf.value.set(hx / ratio, hy / ratio);
    u.uR.value.set(rx / ratio, ry / ratio);
    u.uSide.value = side;
    u.uFine.value = ratio;
    u.uShow.value = show * c.ringOn;
    u.uGlint.value = (c.time * 0.23 + c.seed) % 6.28318;
    gl.render(this.ringScene, this.flat);
  }

  /** for tests: how a craft is turned and how fast it spins */
  peek(id: string) {
    const c = this.list.get(id);
    return c && { q: c.turned, w: c.speed, busy: c.busy };
  }

  /** for tests: turns a craft to an exact position and leaves it there */
  pose(id: string, q: THREE.Quaternion) {
    this.list.get(id)?.turned.copy(q);
  }

  dispose() {
    for (const c of [...this.order]) this.forget(c);
    for (const m of this.models) {
      m.parts.forEach((g) => g.dispose());
      m.lights.forEach((g) => g.dispose());
    }
    Object.values(this.tex).forEach((t) => t.dispose());
    this.sky.dispose();
    this.hull.dispose();
    this.glass.dispose();
    this.lamps.dispose();
    this.layMat.dispose();
    this.ringMat.dispose();
    this.sun.dispose();
    this.edge.dispose();
    (this.lay.children[0] as THREE.Mesh).geometry.dispose();
  }
}
