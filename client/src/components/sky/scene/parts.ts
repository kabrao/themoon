import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

/** Collects simple shapes into one mesh with a colour per shape, so a whole arm or a whole rover is one draw. */
export class Parts {
  private list: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: string | number, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size)));
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(color);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    this.list.push(g);
    return this;
  }

  /** a rod from one point to another */
  rod(a: V3, b: V3, r: number, color: string | number, seg = 6) {
    const p = new THREE.Vector3(...a);
    const q = new THREE.Vector3(...b);
    const d = q.clone().sub(p);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    const m = p.add(q).multiplyScalar(0.5);
    return this.add(g, color, [m.x, m.y, m.z]);
  }

  mesh(material: THREE.Material) {
    const m = new THREE.Mesh(mergeGeometries(this.list), material);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false; // the moon's projection isn't the camera's own, so its culling would be wrong
    this.list = [];
    return m;
  }
}

/** A box with soft edges. */
export function softBox(w: number, h: number, d: number, r = 0.03): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const x = w / 2 - r;
  const y = h / 2 - r;
  s.absarc(x, y, r, 0, Math.PI / 2, false);
  s.absarc(-x, y, r, Math.PI / 2, Math.PI, false);
  s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5, false);
  s.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2, false);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - r * 2, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -(d - r * 2) / 2);
  return g;
}
