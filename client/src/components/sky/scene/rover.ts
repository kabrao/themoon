import * as THREE from 'three';
import { Astronaut } from './astronaut';
import { Parts, softBox } from './parts';

const FRAME = '#a9acae';
const GOLD = '#b8863b';
const FENDER = '#b5542a';
const WHITE = '#dcd9d0';
const DARK = '#3a3c3f';

/** The Lunar Roving Vehicle, 3.1 m long, driving toward +z. */
export class Rover {
  readonly root = new THREE.Group();
  private frame = new THREE.Group();
  private wheels: { spin: THREE.Object3D; steer: THREE.Group; front: boolean }[] = [];
  private crew: Astronaut[] = [];
  /** wheel contact points behind which dust flies, in the rover's own space */
  readonly contacts: THREE.Vector3[] = [];

  constructor(metal: THREE.Material, cloth: THREE.Material, glass: THREE.Material, stripes: [string, string]) {
    const p = new Parts();
    p.add(softBox(0.95, 0.1, 2.9, 0.03), FRAME, [0, 0.5, 0]);
    p.add(softBox(1.5, 0.045, 1.0, 0.015), FRAME, [0, 0.53, -0.05]);
    p.add(softBox(0.82, 0.24, 0.62, 0.03), GOLD, [0, 0.66, 1.08]);
    p.add(softBox(0.75, 0.06, 0.55, 0.02), WHITE, [0, 0.8, 1.08]);
    for (const s of [1, -1]) {
      // seats: a webbed frame with a back
      p.add(softBox(0.5, 0.05, 0.48, 0.02), WHITE, [s * 0.4, 0.8, -0.18]);
      p.add(softBox(0.5, 0.56, 0.04, 0.018), WHITE, [s * 0.4, 1.1, -0.46], [-0.16, 0, 0]);
      for (const x of [-0.2, 0.2]) {
        p.rod([s * 0.4 + x, 0.54, 0.02], [s * 0.4 + x, 0.8, 0.02], 0.014, FRAME);
        p.rod([s * 0.4 + x, 0.54, -0.42], [s * 0.4 + x, 1.36, -0.52], 0.014, FRAME);
      }
      p.rod([s * 0.68, 0.55, 0.52], [s * 0.68, 0.92, 0.3], 0.014, FRAME);
    }
    // the console and its hand controller
    p.rod([0, 0.55, 0.42], [0, 1.02, 0.34], 0.03, FRAME);
    p.add(softBox(0.34, 0.26, 0.16, 0.02), DARK, [0, 1.12, 0.36], [-0.25, 0, 0]);
    p.add(softBox(0.09, 0.05, 0.22, 0.015), WHITE, [0, 0.98, 0.1]);
    // tool rack and bags at the back
    p.add(softBox(1.05, 0.62, 0.22, 0.04), WHITE, [0, 0.98, -1.2]);
    p.add(softBox(0.4, 0.3, 0.28, 0.05), '#c9c5ba', [0.28, 0.72, -0.86]);
    p.add(softBox(0.36, 0.26, 0.28, 0.05), '#c2bdb0', [-0.28, 0.7, -0.86]);
    for (const x of [-0.42, -0.1, 0.24, 0.44]) p.rod([x, 0.8, -1.33], [x + 0.03, 1.55 + x * 0.2, -1.36], 0.012, FRAME);
    // the gold umbrella antenna, the low antenna and the TV camera at the front
    p.rod([-0.36, 0.6, 1.36], [-0.36, 2.05, 1.36], 0.018, FRAME);
    const dish = new THREE.SphereGeometry(0.62, 26, 6, 0, Math.PI * 2, 0, 0.75);
    p.add(dish, '#a88a62', [-0.36, 1.62, 1.36], [0, 0, 0]);
    p.rod([-0.36, 2.0, 1.36], [-0.36, 2.55, 1.36], 0.008, FRAME, 4);
    p.rod([0.4, 0.6, 1.36], [0.4, 1.3, 1.36], 0.016, FRAME);
    p.add(softBox(0.14, 0.16, 0.34, 0.02), WHITE, [0.4, 1.38, 1.38]);
    p.add(new THREE.CylinderGeometry(0.05, 0.06, 0.14, 12), DARK, [0.4, 1.38, 1.6], [Math.PI / 2, 0, 0]);
    // suspension arms and fenders
    for (const z of [1.14, -1.14])
      for (const s of [1, -1]) {
        p.rod([s * 0.42, 0.52, z - 0.1], [s * 0.86, 0.42, z], 0.022, FRAME);
        p.rod([s * 0.42, 0.44, z + 0.1], [s * 0.86, 0.38, z], 0.022, FRAME);
        p.add(new THREE.CylinderGeometry(0.47, 0.47, 0.27, 20, 1, true, -0.95 + (z > 0 ? 0.25 : -0.25), 1.9), FENDER, [s * 0.95, 0.42, z], [0, Math.PI / 2, Math.PI / 2]);
      }
    this.frame.add(p.mesh(metal));
    this.root.add(this.frame);

    // wire wheels: a mesh tyre with metal treads around a dark hub
    const wheel = new Parts();
    wheel.add(new THREE.TorusGeometry(0.345, 0.062, 8, 30), '#8a8d90', [0, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1.75]);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      wheel.add(new THREE.BoxGeometry(0.2, 0.012, 0.05), '#c6c9cb', [0, Math.cos(a) * 0.408, Math.sin(a) * 0.408], [a, 0, (i % 2 ? 1 : -1) * 0.3]);
    }
    wheel.add(new THREE.CylinderGeometry(0.27, 0.27, 0.05, 24), '#55585b', [0, 0, 0], [0, 0, Math.PI / 2]);
    wheel.add(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 14), '#b9bcbe', [0, 0, 0], [0, 0, Math.PI / 2]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      wheel.add(new THREE.BoxGeometry(0.07, 0.17, 0.035), '#a4a7a9', [0, Math.cos(a) * 0.19, Math.sin(a) * 0.19], [a, 0, 0]);
    }
    const one = wheel.mesh(metal);
    for (const z of [1.14, -1.14])
      for (const s of [1, -1]) {
        const steer = new THREE.Group();
        steer.position.set(s * 0.95, 0.41, z);
        const spin = one.clone();
        steer.add(spin);
        this.root.add(steer);
        this.wheels.push({ spin, steer, front: z > 0 });
        this.contacts.push(new THREE.Vector3(s * 0.95, 0.05, z - 0.3));
      }

    // two on board, seated: knees up, hands forward
    stripes.forEach((c, i) => {
      const a = new Astronaut(cloth, glass, c);
      a.root.position.set(i ? -0.4 : 0.4, 0, -0.18);
      a.root.scale.setScalar(0.97);
      this.frame.add(a.root);
      this.crew.push(a);
    });
  }

  private rolled = 0;
  private t = 0;

  update(dt: number, speed: number, turn: number, wave: number) {
    this.t += dt;
    this.rolled += (speed * dt) / 0.41;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.rolled;
      w.steer.rotation.y = w.front ? turn : -turn; // all four wheels steer
    }
    // it rides on soft springs over uneven ground, and in a sixth of the weight it floats a little
    const v = Math.min(1, Math.abs(speed) / 1.5);
    const n = (f: number, o: number) => Math.sin(this.t * f + o) * 0.6 + Math.sin(this.t * f * 1.73 + o * 2.1) * 0.4;
    this.frame.position.y = n(3.1, 0) * 0.035 * v;
    this.frame.rotation.set(n(2.3, 1) * 0.028 * v, 0, n(2.7, 2) * 0.03 * v - turn * 0.06 * v);
    this.crew.forEach((a, i) => {
      a.set({ hipL: -1.42, hipR: -1.42, kneeL: 1.15, kneeR: 1.15, lean: -0.1 + n(2.3, 1.4) * 0.03 * v, armL: -0.95, armR: i === 1 && wave > 0 ? -2.6 : -0.9, outR: i === 1 && wave > 0 ? 0.5 + Math.sin(this.t * 5) * 0.28 : 0.2, elbowL: -0.5, elbowR: i === 1 && wave > 0 ? -0.5 : -0.55, head: i ? -0.5 * wave : -turn * 1.2, nod: 0.05 }, Math.min(1, dt * 5));
      a.body.position.y = -0.02 + n(3.1, -0.5) * 0.02 * v;
    });
  }
}
