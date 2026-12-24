import * as THREE from 'three';

/** Someone who's around: they get a body in the scene, in their own colour. */
export interface Friend {
  id: string;
  name: string;
  color: string;
}

/** Where a room (or the greeting to start one) floats on the page, in CSS px from the window's corner. */
export interface Anchor {
  x: number;
  y: number;
  /** half the width of its orbit */
  r: number;
  main: boolean;
}

export interface View {
  w: number;
  h: number;
  /** canvas pixels per CSS pixel */
  ratio: number;
  phone: boolean;
}

export interface Label {
  id: string;
  text: string;
  x: number;
  y: number;
  /** 0 to 1 */
  show: number;
}

export interface World {
  /** pixel ratio this scene is worth drawing at */
  maxRatio: number;
  resize(v: View): void;
  friends?(list: Friend[]): void;
  rooms?(list: Anchor[]): void;
  step(dt: number, t: number): void;
  draw(r: THREE.WebGLRenderer): void;
  labels?(): Label[];
  /** Something on the page that hangs in this scene's wind, at (x, y) on screen: how far it swings now, in degrees. */
  swing?(i: number, x: number, y: number, dt: number): number;
  dispose(): void;
}

export type WorldMaker = (gl: THREE.WebGLRenderer) => Promise<World>;

/** About 30 pictures a second is smooth for slow things, and half the work of 60. */
const FRAME = 1000 / 30;

/**
 * Runs one scene on one canvas. `run(false)` holds the last picture and costs nothing at all.
 * If this computer can't keep up, it draws fewer pixels rather than fewer frames.
 */
export class Engine {
  private gl: THREE.WebGLRenderer;
  private raf = 0;
  private last = 0;
  private due = 0;
  private slow = 0;
  private quality = 1;
  private size = { w: 0, h: 0 };
  t = 0;
  onFrame?: (world: World, t: number) => void;
  onLost?: () => void;

  private constructor(
    readonly canvas: HTMLCanvasElement,
    gl: THREE.WebGLRenderer,
    readonly world: World,
  ) {
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.lost);
  }

  static async start(canvas: HTMLCanvasElement, make: WorldMaker) {
    const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
    gl.autoClear = false;
    try {
      return new Engine(canvas, gl, await make(gl));
    } catch (e) {
      gl.dispose();
      throw e;
    }
  }

  private lost = (e: Event) => {
    e.preventDefault();
    this.run(false);
    this.onLost?.();
  };

  resize(w: number, h: number) {
    if (!w || !h) return;
    this.size = { w, h };
    const ratio = Math.min(window.devicePixelRatio || 1, this.world.maxRatio) * this.quality;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h, false);
    this.world.resize({ w, h, ratio, phone: w < 768 });
    this.frame(0);
  }

  /** Moves everything on by `dt` seconds and draws it. */
  frame(dt: number) {
    this.t += dt;
    this.world.step(dt, this.t);
    this.world.draw(this.gl);
    this.onFrame?.(this.world, this.t);
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (now < this.due - 2) return;
    const gap = this.last ? now - this.last : FRAME;
    this.last = now;
    this.due = Math.max(this.due + FRAME, now);
    this.frame(Math.min(gap, 100) / 1000);
    // two seconds in a row of missed frames: fewer pixels
    this.slow = gap > FRAME * 1.6 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 45 && this.quality > 0.5) {
      this.slow = 0;
      this.quality *= 0.75;
      this.resize(this.size.w, this.size.h);
    }
  };

  run(on: boolean) {
    if (on === !!this.raf) return;
    if (on) {
      this.last = 0;
      this.due = 0;
      this.slow = 0;
      this.raf = requestAnimationFrame(this.tick);
    } else {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  stop() {
    this.run(false);
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.world.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
  }
}

export function loadTexture(gl: THREE.WebGLRenderer, url: string, o: { repeat?: boolean; mip?: boolean } = {}) {
  return new Promise<THREE.Texture>((ok, no) =>
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.NoColorSpace;
        t.wrapS = o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        t.generateMipmaps = o.mip ?? true;
        t.minFilter = o.mip === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
        t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
        gl.initTexture(t);
        ok(t);
      },
      undefined,
      no,
    ),
  );
}

/** One shader over the whole canvas. `uv` runs 0 to 1 from the bottom left. */
export class Screen {
  readonly mat: THREE.ShaderMaterial;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private geo = new THREE.BufferGeometry();

  constructor(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mat = new THREE.ShaderMaterial({
      uniforms,
      fragmentShader,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
      depthTest: false,
      depthWrite: false,
      ...more,
    });
    const m = new THREE.Mesh(this.geo, this.mat);
    m.frustumCulled = false;
    this.scene.add(m);
  }

  draw(gl: THREE.WebGLRenderer) {
    gl.render(this.scene, this.cam);
  }

  dispose() {
    this.mat.dispose();
    this.geo.dispose();
  }
}

/** Frees every geometry and material under `o`. */
export function free(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose();
  });
}

export const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const smooth = (a: number, b: number, v: number) => {
  const x = clamp((v - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
