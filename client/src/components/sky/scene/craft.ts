import * as THREE from 'three';
import { free, type Anchor, type View } from './engine';
import { Parts, softBox } from './parts';

/**
 * The rooms as small spacecraft: each live room has its own, floating just above its name and faces.
 * The scene moves the craft and the page's words together (--float-x/y on the room), so they stay one thing.
 */

const WHITE = '#e4e2dc';
const GREY = '#8c9096';
const DARK = '#34373c';
const GOLD = '#c79a4a';
const CELL = '#23365c';
const LIT = '#ffe2a8'; // windows glow (see the shader: this exact colour gives its own light)

/** a round station with a turning ring: the busiest room */
function station(m: THREE.Material) {
  const g = new THREE.Group();
  const hub = new Parts();
  hub.add(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 20), WHITE);
  hub.add(new THREE.CylinderGeometry(0.13, 0.2, 0.12, 20), GREY, [0, 0.37, 0]);
  hub.add(new THREE.CylinderGeometry(0.2, 0.12, 0.12, 20), GREY, [0, -0.37, 0]);
  hub.add(new THREE.TorusGeometry(0.202, 0.012, 6, 26), GOLD, [0, 0.14, 0], [Math.PI / 2, 0, 0]);
  hub.add(new THREE.TorusGeometry(0.202, 0.012, 6, 26), GOLD, [0, -0.14, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    hub.add(new THREE.BoxGeometry(0.045, 0.05, 0.02), LIT, [Math.sin(a) * 0.2, 0.05, Math.cos(a) * 0.2], [0, a, 0]);
  }
  hub.rod([0, 0.42, 0], [0, 0.95, 0], 0.012, GREY);
  hub.add(new THREE.SphereGeometry(0.17, 18, 6, 0, Math.PI * 2, 0, 0.9), WHITE, [0, 0.72, 0], [Math.PI, 0, 0]);
  // two long solar wings
  for (const s of [1, -1]) {
    hub.rod([0, -0.42 * 1, 0], [s * 0.3, -0.62, 0], 0.014, GREY);
    hub.rod([s * 0.3, -0.62, 0], [s * 1.18, -0.62, 0], 0.012, GREY);
    for (let i = 0; i < 4; i++) hub.add(softBox(0.19, 0.34, 0.014, 0.006), CELL, [s * (0.43 + i * 0.21), -0.62, 0], [0.5, 0, 0]);
  }
  g.add(hub.mesh(m));
  const ring = new Parts();
  ring.add(new THREE.TorusGeometry(0.78, 0.088, 14, 60), WHITE, [0, 0, 0], [Math.PI / 2, 0, 0], [1, 1, 1.15]);
  ring.add(new THREE.TorusGeometry(0.78, 0.092, 14, 60), GREY, [0, 0, 0], [Math.PI / 2, 0, 0], [1, 1, 0.25]);
  for (let i = 0; i < 44; i++) {
    if (i % 11 > 7) continue;
    const a = (i / 44) * Math.PI * 2;
    ring.add(new THREE.BoxGeometry(0.05, 0.042, 0.02), LIT, [Math.sin(a) * 0.862, 0.045, Math.cos(a) * 0.862], [-0.3, a, 0]);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    ring.rod([Math.sin(a) * 0.18, 0, Math.cos(a) * 0.18], [Math.sin(a) * 0.72, 0, Math.cos(a) * 0.72], 0.035, WHITE, 8);
    ring.add(softBox(0.26, 0.2, 0.2, 0.04), WHITE, [Math.sin(a + 0.78) * 0.78, 0, Math.cos(a + 0.78) * 0.78], [0, a + 0.78, 0]);
  }
  const turn = ring.mesh(m);
  turn.name = 'turn';
  g.add(turn);
  return g;
}

/** a classic satellite: gold body, blue wings, a dish */
function satellite(m: THREE.Material) {
  const p = new Parts();
  p.add(softBox(0.42, 0.5, 0.42, 0.03), GOLD);
  p.add(softBox(0.36, 0.08, 0.36, 0.02), WHITE, [0, 0.29, 0]);
  p.add(softBox(0.36, 0.08, 0.36, 0.02), GREY, [0, -0.29, 0]);
  for (const y of [-0.1, 0.08]) p.add(new THREE.BoxGeometry(0.2, 0.06, 0.02), LIT, [0, y, 0.212]);
  for (const s of [1, -1]) {
    p.rod([s * 0.2, 0, 0], [s * 0.42, 0, 0], 0.018, GREY);
    for (let i = 0; i < 3; i++) {
      p.add(softBox(0.27, 0.46, 0.016, 0.006), CELL, [s * (0.56 + i * 0.29), 0, 0]);
      for (const y of [-0.12, 0, 0.12]) p.add(new THREE.BoxGeometry(0.26, 0.006, 0.02), '#6f86b8', [s * (0.56 + i * 0.29), y, 0]);
    }
  }
  p.rod([0, 0.3, 0], [0, 0.48, 0.05], 0.016, GREY);
  p.add(new THREE.SphereGeometry(0.24, 22, 7, 0, Math.PI * 2, 0, 0.95), WHITE, [0, 0.4, 0.16], [Math.PI + 0.9, 0, 0]);
  p.rod([0, 0.5, 0.08], [0, 0.66, 0.34], 0.008, GREY);
  p.rod([0.12, -0.33, 0], [0.2, -0.75, 0.05], 0.007, GREY);
  const g = new THREE.Group();
  g.add(p.mesh(m));
  return g;
}

/** a little crew capsule with a round heat shield and a service module */
function capsule(m: THREE.Material) {
  const p = new Parts();
  p.add(new THREE.CylinderGeometry(0.13, 0.36, 0.42, 26), WHITE, [0, 0.33, 0]);
  p.add(new THREE.SphereGeometry(0.135, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), GREY, [0, 0.54, 0]);
  p.add(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 26), DARK, [0, 0.1, 0]);
  p.add(new THREE.CylinderGeometry(0.34, 0.34, 0.46, 26), GREY, [0, -0.15, 0]);
  p.add(new THREE.CylinderGeometry(0.343, 0.343, 0.1, 26), GOLD, [0, -0.1, 0]);
  p.add(new THREE.CylinderGeometry(0.09, 0.19, 0.2, 20, 1, true), DARK, [0, -0.46, 0]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2;
    p.add(new THREE.BoxGeometry(0.1, 0.1, 0.03), LIT, [Math.sin(a) * 0.262, 0.3, Math.cos(a) * 0.262], [-0.5, a, 0]);
  }
  for (const s of [1, -1]) {
    p.rod([s * 0.32, -0.15, 0], [s * 0.5, -0.15, 0], 0.016, GREY);
    for (let i = 0; i < 2; i++) p.add(softBox(0.27, 0.36, 0.016, 0.006), CELL, [s * (0.64 + i * 0.29), -0.15, 0], [0.35, 0, 0]);
  }
  const g = new THREE.Group();
  g.add(p.mesh(m));
  return g;
}

/** a space telescope: a long tube with its lid open */
function telescope(m: THREE.Material) {
  const p = new Parts();
  const lie: [number, number, number] = [0, 0, Math.PI / 2];
  p.add(new THREE.CylinderGeometry(0.21, 0.21, 0.78, 26), WHITE, [0.12, 0, 0], lie);
  p.add(new THREE.CylinderGeometry(0.27, 0.27, 0.4, 26), GREY, [-0.42, 0, 0], lie);
  p.add(new THREE.CylinderGeometry(0.18, 0.18, 0.02, 24), DARK, [0.515, 0, 0], lie);
  p.add(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 24), WHITE, [0.62, 0.22, 0], [0, 0, 0.75]);
  for (const x of [-0.1, 0.16, 0.42]) p.add(new THREE.TorusGeometry(0.212, 0.01, 6, 26), GOLD, [x, 0, 0], [0, Math.PI / 2, 0]);
  for (let i = 0; i < 3; i++) p.add(new THREE.BoxGeometry(0.06, 0.05, 0.02), LIT, [-0.52 + i * 0.1, 0.04, 0.268]);
  for (const s of [1, -1]) {
    p.rod([-0.05, 0, s * 0.2], [-0.05, s * 0.36, s * 0.3], 0.014, GREY);
    p.add(softBox(0.78, 0.24, 0.016, 0.006), CELL, [0, s * 0.45, s * 0.3], [s * 0.2, 0, 0]);
  }
  const g = new THREE.Group();
  g.add(p.mesh(m));
  return g;
}

const SMALL = [satellite, capsule, telescope];

interface Craft {
  body: THREE.Group;
  /** which kind of thing it is, so a room keeps its craft while the page moves around */
  kind: string;
  x: number;
  y: number;
  r: number;
  seed: number;
  show: number;
}

export interface Look {
  /** the light on them, what fills the shadows, and where on the page the light is */
  key: [number, number, number];
  fill: [number, number, number];
  from: THREE.Vector2;
}

export class Fleet {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(0, 1, 0, -1, -500, 500);
  private mat: THREE.ShaderMaterial;
  private list: Craft[] = [];
  private phone = false;

  constructor(readonly look: Look) {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uKey: { value: new THREE.Vector3(...look.key) }, uFill: { value: new THREE.Vector3(...look.fill) }, uFrom: { value: new THREE.Vector3() }, uLamp: { value: new THREE.Vector3() } },
      vertexShader: 'attribute vec3 color; varying vec3 vN, vC, vP; void main(){ vC = color; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uKey, uFill, uFrom; varying vec3 vN, vC, vP;
        void main(){
          vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
          vec3 l = normalize(vec3(uFrom.xy - vP.xy, 130.));
          float d = dot(n, l);
          float lit = smoothstep(-.12, .85, d);
          float spec = pow(max(dot(n, normalize(l + vec3(0., 0., 1.))), 0.), 28.);
          float rim = pow(1. - abs(n.z), 3.) * smoothstep(-.3, .6, d);
          vec3 c = vC * (uKey * lit * .95 + uFill * (.7 + .3 * n.y)) + uKey * (spec * .22 + rim * .16);
          // windows: someone's home
          float w = step(.99, vC.r) * step(vC.b, .5) * step(.6, vC.g);
          c = mix(c, vec3(1., .78, .42) * 1.15, w);
          gl_FragColor = vec4(pow(min(c, 1.), vec3(.4545)), 1.);
        }`,
    });
  }

  resize(v: View) {
    this.phone = v.phone;
    this.cam.right = v.w;
    this.cam.bottom = -v.h;
    this.cam.updateProjectionMatrix();
  }

  place(rooms: Anchor[]) {
    if (this.phone) rooms = [];
    rooms.forEach((a, i) => {
      const kind = a.main ? 'main' : `small${(i + 2) % SMALL.length}`;
      let c = this.list[i];
      if (!c || c.kind !== kind) {
        if (c) this.drop(c);
        const body = (a.main ? station : SMALL[(i + 2) % SMALL.length])(this.mat);
        this.scene.add(body);
        c = this.list[i] = { body, kind, x: a.x, y: a.y, r: a.r, seed: i * 2.4 + 0.7, show: 0 };
      }
      c.x = a.x;
      c.y = a.y;
      c.r = a.r;
    });
    while (this.list.length > rooms.length) this.drop(this.list.pop()!);
  }

  private drop(c: Craft) {
    this.scene.remove(c.body);
    c.body.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
  }

  /** how far room `i` has floated from its place, px (the page's words move by the same) */
  static drift(i: number, t: number): [number, number] {
    const s = i * 2.4 + 0.7;
    return [6 * Math.sin(t * 0.21 + s * 1.7) + 2 * Math.sin(t * 0.47 + s), 7 * Math.sin(t * 0.33 + s) + 2.5 * Math.sin(t * 0.61 + s * 2.3)];
  }

  step(dt: number, t: number) {
    this.mat.uniforms.uFrom.value.set(this.look.from.x, -this.look.from.y, 0);
    this.list.forEach((c, i) => {
      const [dx, dy] = Fleet.drift(i, t);
      const main = c.kind === 'main';
      c.show = dt ? Math.min(1, c.show + dt * 1.2) : 1; // held still: just there
      const size = c.r * (main ? 0.44 : 0.5) * (0.6 + 0.4 * c.show);
      c.body.position.set(c.x + dx, -(c.y + dy) + c.r * 0.36 + size * (main ? 0.78 : 0.95), 0);
      c.body.scale.setScalar(size);
      const s = c.seed;
      c.body.rotation.set(0.36 + 0.1 * Math.sin(t * 0.17 + s), (main ? 0.4 : -0.5) + 0.42 * Math.sin(t * 0.13 + s) + (main ? 0 : 0.2 * Math.sin(t * 0.07)), (main ? -0.14 : 0.16) + 0.08 * Math.sin(t * 0.23 + s * 1.3));
      const turn = c.body.getObjectByName('turn');
      if (turn) turn.rotation.y = t * 0.32;
    });
  }

  draw(gl: THREE.WebGLRenderer) {
    gl.render(this.scene, this.cam);
  }

  dispose() {
    free(this.scene);
    this.mat.dispose();
  }
}
