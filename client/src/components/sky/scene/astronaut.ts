import * as THREE from 'three';
import { Parts, softBox } from './parts';

const SUIT = '#e9e6de';
const FOLD = '#cfcbc1';
const PACK = '#dedbd2';
const GREY = '#7d8186';
const BOOT = '#8d99a6';
const DARK = '#2c2e31';

export interface Pose {
  /** how far off the ground */
  up: number;
  lean: number;
  twist: number;
  roll: number;
  hipL: number;
  hipR: number;
  kneeL: number;
  kneeR: number;
  armL: number;
  armR: number;
  outL: number;
  outR: number;
  elbowL: number;
  elbowR: number;
  head: number;
  nod: number;
}

export const REST: Pose = { up: 0, lean: 0.06, twist: 0, roll: 0, hipL: -0.06, hipR: 0.04, kneeL: 0.1, kneeR: 0.1, armL: -0.22, armR: -0.22, outL: 0.24, outR: 0.24, elbowL: -0.5, elbowR: -0.5, head: 0, nod: 0 };

/**
 * An astronaut in an Apollo moon suit, about 1.95 m tall with the helmet, facing +z. `stripe` is the
 * band on the arms, legs and helmet (Apollo 13 on, the commander's were red so you could tell who's
 * who; here each friend has their own colour).
 */
export class Astronaut {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  private chest = new THREE.Group();
  private headG = new THREE.Group();
  private j: Record<'hipL' | 'hipR' | 'kneeL' | 'kneeR' | 'armL' | 'armR' | 'elbowL' | 'elbowR', THREE.Group>;
  readonly hand = new THREE.Object3D();
  private now: Pose = { ...REST };

  constructor(cloth: THREE.Material, glass: THREE.Material, stripe: string, tool?: 'scoop' | null) {
    const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 5, 14);
    const band = (r: number, h = 0.045) => new THREE.CylinderGeometry(r, r, h, 16, 1, true);
    const limb = (len: number, r0: number, r1: number, bands: number[], stripeAt?: number) => {
      const p = new Parts();
      p.add(new THREE.CylinderGeometry(r0, r1, len, 14), SUIT, [0, -len / 2, 0]);
      p.add(new THREE.SphereGeometry(r0 * 1.02, 14, 9), SUIT);
      p.add(new THREE.SphereGeometry(r1 * 1.03, 14, 9), SUIT, [0, -len, 0]);
      for (const b of bands) p.add(new THREE.TorusGeometry(r0 + (r1 - r0) * b + 0.002, 0.012, 5, 14), FOLD, [0, -len * b, 0], [Math.PI / 2, 0, 0]);
      if (stripeAt !== undefined) p.add(band(r0 + (r1 - r0) * stripeAt + 0.008), stripe, [0, -len * stripeAt, 0]);
      return p;
    };

    // legs: thigh, shin and the big moon boot
    const leg = (side: number) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.125, 0.9, 0);
      hip.add(limb(0.4, 0.128, 0.108, [0.3, 0.75], 0.55).mesh(cloth));
      const knee = new THREE.Group();
      knee.position.y = -0.4;
      const p = limb(0.36, 0.108, 0.1, [0.25, 0.6]);
      p.add(softBox(0.17, 0.14, 0.33, 0.045), BOOT, [0, -0.415, 0.055]);
      p.add(softBox(0.18, 0.045, 0.35, 0.02), GREY, [0, -0.475, 0.055]);
      p.add(cap(0.095, 0.08), BOOT, [0, -0.33, 0]);
      knee.add(p.mesh(cloth));
      hip.add(knee);
      this.body.add(hip);
      return { hip, knee };
    };
    const L = leg(1);
    const R = leg(-1);

    // chest, life support pack, control box and hoses
    const t = new Parts();
    t.add(cap(0.205, 0.26), SUIT, [0, 0.27, 0], [0, 0, 0], [1.12, 1, 0.9]);
    t.add(new THREE.SphereGeometry(0.2, 16, 10), SUIT, [0, 0.0, 0], [0, 0, 0], [1.1, 0.8, 0.95]);
    t.add(new THREE.TorusGeometry(0.2, 0.018, 6, 20), FOLD, [0, 0.08, 0], [Math.PI / 2, 0, 0], [1.1, 0.92, 1]);
    t.add(softBox(0.52, 0.62, 0.25, 0.045), PACK, [0, 0.36, -0.31]);
    t.add(softBox(0.48, 0.21, 0.21, 0.045), PACK, [0, 0.79, -0.3]);
    t.add(softBox(0.36, 0.05, 0.02, 0.008), FOLD, [0, 0.44, -0.44]);
    t.add(softBox(0.3, 0.17, 0.11, 0.025), GREY, [0, 0.31, 0.215]);
    t.add(softBox(0.09, 0.07, 0.03, 0.01), DARK, [0.07, 0.32, 0.275]);
    for (const s of [1, -1]) {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.1, 0.2, 0.2), new THREE.Vector3(s * 0.22, 0.12, 0.2), new THREE.Vector3(s * 0.31, 0.16, 0.02), new THREE.Vector3(s * 0.25, 0.2, -0.2)]);
      t.add(new THREE.TubeGeometry(curve, 12, 0.017, 6), s > 0 ? '#3e5f8f' : '#8f3e3e');
      t.add(new THREE.SphereGeometry(0.115, 14, 9), SUIT, [s * 0.235, 0.44, 0]);
    }
    t.rod([0.2, 0.88, -0.36], [0.2, 1.2, -0.36], 0.005, GREY, 4);
    this.chest.position.y = 0.96;
    this.chest.add(t.mesh(cloth));
    this.body.add(this.chest);

    // helmet: a white shell around a gold visor
    const h = new Parts();
    h.add(new THREE.SphereGeometry(0.186, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.86), SUIT, [0, 0, -0.018], [-0.5, 0, 0], [1, 1.04, 1]);
    h.add(new THREE.TorusGeometry(0.16, 0.022, 7, 22), FOLD, [0, -0.15, 0], [Math.PI / 2, 0, 0]);
    h.add(new THREE.TorusGeometry(0.187, 0.016, 5, 22, Math.PI), stripe, [0, 0.0, -0.03], [0, 0, 0]);
    h.add(softBox(0.03, 0.11, 0.09, 0.012), PACK, [0.187, 0.01, 0.03]);
    h.add(softBox(0.03, 0.11, 0.09, 0.012), PACK, [-0.187, 0.01, 0.03]);
    this.headG.position.y = 0.7;
    this.headG.add(h.mesh(cloth));
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.176, 22, 14, 0, Math.PI, 0.55, 1.75), glass);
    visor.position.z = 0.022;
    visor.frustumCulled = false;
    this.headG.add(visor);
    this.chest.add(this.headG);

    // arms
    const arm = (side: number) => {
      const sh = new THREE.Group();
      sh.position.set(side * 0.265, 0.44, 0);
      sh.add(limb(0.29, 0.092, 0.08, [0.35, 0.8], 0.58).mesh(cloth));
      const el = new THREE.Group();
      el.position.y = -0.29;
      const p = limb(0.24, 0.08, 0.07, [0.3, 0.7]);
      p.add(new THREE.CylinderGeometry(0.068, 0.068, 0.04, 12), '#8f3a34', [0, -0.27, 0]);
      p.add(cap(0.056, 0.07), GREY, [0, -0.35, 0.01], [0.1, 0, 0]);
      p.add(cap(0.02, 0.05), GREY, [side * -0.05, -0.33, 0.035], [0.5, 0, side * -0.5]);
      if (tool === 'scoop' && side < 0) {
        p.rod([0, -0.36, -0.12], [0, -0.42, 0.75], 0.012, '#b9bcc0');
        p.add(softBox(0.1, 0.05, 0.14, 0.012), '#a5a8ac', [0, -0.43, 0.82]);
      }
      el.add(p.mesh(cloth));
      sh.add(el);
      this.chest.add(sh);
      return { sh, el };
    };
    const AL = arm(1);
    const AR = arm(-1);
    this.hand.position.set(0, -0.4, 0.05);
    AR.el.add(this.hand);

    this.j = { hipL: L.hip, hipR: R.hip, kneeL: L.knee, kneeR: R.knee, armL: AL.sh, armR: AR.sh, elbowL: AL.el, elbowR: AR.el };
    this.root.add(this.body);
    this.set(REST, 1);
  }

  /** Eases toward a pose: a suit is heavy and stiff, nothing in it snaps. */
  set(to: Partial<Pose>, k: number) {
    const p = this.now;
    for (const key of Object.keys(p) as (keyof Pose)[]) p[key] += ((to[key] ?? REST[key]) - p[key]) * k;
    // the lower foot touches the ground, whatever the legs do
    const reach = (hip: number, knee: number) => Math.cos(hip) * 0.4 + Math.cos(hip + knee) * 0.49;
    const low = Math.max(reach(p.hipL, p.kneeL), reach(p.hipR, p.kneeR));
    this.body.position.y = low - 0.89 + p.up;
    this.body.rotation.set(0, 0, p.roll);
    this.chest.rotation.set(p.lean, p.twist, 0);
    this.headG.rotation.set(p.nod, p.head, 0);
    this.j.hipL.rotation.x = p.hipL;
    this.j.hipR.rotation.x = p.hipR;
    this.j.kneeL.rotation.x = p.kneeL;
    this.j.kneeR.rotation.x = p.kneeR;
    this.j.armL.rotation.set(p.armL, 0, p.outL);
    this.j.armR.rotation.set(p.armR, 0, -p.outR);
    this.j.elbowL.rotation.x = p.elbowL;
    this.j.elbowR.rotation.x = p.elbowR;
  }
}
