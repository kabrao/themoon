import * as THREE from 'three';

/** Where a craft floats, in CSS px from the window's top left. */
export interface Berth {
  /** the room's id: the same room always gets the same craft */
  id: string;
  x: number;
  y: number;
  /** the craft stays inside this radius whichever way it's turned */
  r: number;
  /** the busiest room, the big one */
  main: boolean;
  /** how many are inside */
  people: number;
  /** which model, if the page wants to decide (stations.ts) */
  kind?: number;
  /** the thin orbit its people sit on, px, measured from the craft's middle */
  ring?: { y: number; rx: number; ry: number };
}

/** A box on the page, CSS px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the page has where, so the scene can sit around it. */
export interface Layout {
  berths: Berth[];
  /** the space the rooms share; null while they're stacked and scroll */
  field: Box | null;
  /** words that lie on the picture */
  words: Box[];
}

export interface View {
  w: number;
  h: number;
  /** canvas pixels per CSS pixel */
  ratio: number;
  /** the same for the picture behind, which can be drawn smaller */
  back: number;
  phone: boolean;
}

export interface World {
  /** pixel ratio the picture behind is worth drawing at */
  maxRatio: number;
  resize(v: View): void;
  layout(l: Layout): void;
  /** `still`: nothing moves by itself, only what a hand does */
  step(dt: number, t: number, still: boolean): void;
  draw(r: THREE.WebGLRenderer): void;
  /** how far a craft has floated from its place, px */
  drift(id: string): [number, number];
  /** the pointer is here (-1 to 1, from the window's middle) */
  lean(x: number, y: number): void;
  hover(id: string | null, x: number, y: number): void;
  /** `null` is the picture itself. `x` and `y`: where on the page it's held */
  grab(id: string | null, x: number, y: number): void;
  drag(id: string | null, dx: number, dy: number, dt: number): void;
  drop(id: string | null): void;
  /** the models have loaded too (the picture behind doesn't wait for them) */
  whole: Promise<void>;
  /** something is being held, or still turning after it was let go */
  busy(): boolean;
  dispose(): void;
}

export type WorldMaker = (gl: THREE.WebGLRenderer) => Promise<World>;

/** About 30 pictures a second is smooth for slow things, and half the work of 60. In your hand it's 60. */
const FRAME = 1000 / 30;
const QUICK = 1000 / 60;

/**
 * Runs one scene on one canvas. While `idle` is off nothing moves by itself: the last picture stays and costs
 * nothing, until a hand touches something (`wake`). If this computer can't keep up, the picture behind is
 * drawn with fewer pixels rather than fewer frames.
 */
export class Engine {
  private gl: THREE.WebGLRenderer;
  private raf = 0;
  private last = 0;
  private due = 0;
  private slow = 0;
  private quality = 1;
  private size = { w: 0, h: 0 };
  private idle = false;
  t = 0;
  onFrame?: (world: World) => void;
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
    const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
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
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(dpr, 2);
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h, false);
    this.world.resize({ w, h, ratio, back: Math.min(dpr, this.world.maxRatio) * this.quality, phone: w < 768 });
    this.frame(0);
  }

  /** Moves everything on by `dt` seconds and draws it. */
  frame(dt: number) {
    if (this.idle) this.t += dt;
    this.world.step(dt, this.t, !this.idle);
    this.world.draw(this.gl);
    this.onFrame?.(this.world);
  }

  private tick = (now: number) => {
    const busy = this.world.busy();
    if (!this.idle && !busy) return this.stopLoop();
    this.raf = requestAnimationFrame(this.tick);
    if (now < this.due - 2) return;
    const step = busy ? QUICK : FRAME;
    const gap = this.last ? now - this.last : step;
    this.last = now;
    this.due = Math.max(this.due + step, now);
    this.frame(Math.min(gap, 100) / 1000);
    // two seconds in a row of missed frames: fewer pixels
    this.slow = gap > FRAME * 1.6 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 45 && this.quality > 0.5) {
      this.slow = 0;
      this.quality *= 0.75;
      this.resize(this.size.w, this.size.h);
    }
  };

  private stopLoop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** May things move by themselves? */
  run(on: boolean) {
    this.idle = on;
    if (on) this.wake();
    else if (!this.world.busy()) this.stopLoop();
  }

  /** A hand is on something: draw until it has come to rest. */
  wake() {
    if (this.raf) return;
    this.last = 0;
    this.due = 0;
    this.slow = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  stop() {
    this.stopLoop();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.world.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
  }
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
      glslVersion: THREE.GLSL3,
      vertexShader: 'out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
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

export const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
