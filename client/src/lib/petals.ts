/**
 * Pink leaves falling on plain black, and the air they fall through. One coarse grid of wind covers
 * the window: a breeze and its gusts, plus whatever your pointer stirs up. They part around the
 * pointer, a sweep carries them off with it, and pressing an empty spot scatters them. Plain WebGL on
 * one see-through canvas.
 *
 * Sizes and speeds are in units of a 941-high window, so it looks the same on any screen.
 */

const COLS = 48;
const ROWS = 28;
/** the strongest the air can blow */
const FULL = 1100;
/** the sky is kept full in this many columns, each on its own, so a big sweep never leaves one side empty */
const PARTS = 6;
const MOST = 1500;
/** how far around the pointer they keep clear of it */
const REACH = 150;
const EACH = 10;

interface Petal {
  on: boolean;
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
  tint: number;
}

const random = Math.random;
const rand = (a: number, b: number) => a + random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);
const smooth = (a: number, b: number, v: number) => {
  const x = clamp((v - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};

const VERT = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aAt;   // x, y, size, how much it shows
layout(location=2) in vec4 aTurn; // three turns, tint
layout(location=3) in vec2 aSoft;
uniform vec2 uWin; uniform float uS;
out vec2 vP; out float vLight, vBack, vShow, vTint, vSoft;
void main(){
  vec2 q = aCorner * 1.45;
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
  // moonlight from the upper left, where home's moon is
  vLight = .58 + .46 * max(0., dot(n, normalize(vec3(-.55, -.55, .62)))) + .1 * n.z;
  vShow = aAt.w; vTint = aTurn.w; vSoft = aSoft.x;
  vec2 p = (aAt.xy + v.xy * aAt.z) * uS;
  // fainter behind the chats, so names and messages stay easy to read
  vShow *= uWin.x < 768. ? .6 : mix(.42, 1., smoothstep(.42, .53, aAt.x * uS / uWin.x));
  gl_Position = vec4(p.x / uWin.x * 2. - 1., 1. - p.y / uWin.y * 2., 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vP; in float vLight, vBack, vShow, vTint, vSoft; out vec4 o;
void main(){
  // a cherry petal: narrow where it held on, round, with a small notch at the tip
  float t = clamp((vP.y + 1.) * .5, 0., 1.);
  float wide = .74 * pow(max(0., sin(3.14159 * pow(t, .74))), .72) + .05 * (1. - t);
  float tip = 1. - .3 * exp(-vP.x * vP.x * 60.);
  float d = max(abs(vP.x) - wide, max(vP.y - tip, -1. - vP.y));
  float e = max(fwidth(d) * .9, vSoft);
  float k = 1. - smoothstep(-e, e * .8, d);
  vec3 c = mix(vec3(.80, .45, .60), vec3(.98, .79, .87), clamp(vTint * .55 + t * .5, 0., 1.));
  c = mix(c, vec3(.72, .29, .46), smoothstep(.34, 0., t) * .65);
  c *= 1. - .07 * smoothstep(.55, 1., abs(sin(vP.x * 11. / (.4 + t)))) * (1. - vSoft);
  c = mix(c, c * vec3(.84, .76, .88), vBack) * vLight;
  k *= vShow;
  o = vec4(c * k, k);
}`;

function program(gl: WebGL2RenderingContext) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'petals');
  return p;
}

export class Petals {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private uWin: WebGLUniformLocation | null;
  private uS: WebGLUniformLocation | null;
  private data = new Float32Array(MOST * EACH);
  private ax = new Float32Array(COLS * ROWS);
  private ay = new Float32Array(COLS * ROWS);
  private bx = new Float32Array(COLS * ROWS);
  private by = new Float32Array(COLS * ROWS);
  private calm = true;
  private list: Petal[] = Array.from({ length: MOST }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, z: 1, size: 1, a: 0, b: 0, c: 0, va: 0, vb: 0, vc: 0, phase: 0, age: 0, tint: 0 }));
  private next = 0;
  private owes = new Float32Array(PARTS);
  private inPart = new Float32Array(PARTS);
  private css = { w: 0, h: 0 };
  private w = 1;
  private h = 941;
  private s = 1;
  private t = 0;
  private gust = 0;
  private gustAt = 4;
  private raf = 0;
  private last = 0;
  private due = 0;
  private slow = 0;
  private quality = 1;
  private hand: { x: number; y: number; at: number } | null = null;

  /** Throws where there's no WebGL 2. */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.prog = program(gl);
    this.uWin = gl.getUniformLocation(this.prog, 'uWin');
    this.uS = gl.getUniformLocation(this.prog, 'uS');
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    [4, 4, 2].forEach((n, i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, EACH * 4, i * 16);
      gl.vertexAttribDivisor(i + 1, 1);
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    canvas.addEventListener('webglcontextlost', this.lost);
    // the page is in front of the sky, so listen to the whole window
    addEventListener('pointermove', this.onMove, { passive: true });
    addEventListener('touchmove', this.onTouch, { passive: true });
    addEventListener('touchend', this.letGo, { passive: true });
    addEventListener('pointerdown', this.onPress, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.letGo);
  }

  private lost = (e: Event) => {
    e.preventDefault();
    this.run(false);
  };

  resize(w: number, h: number) {
    if (!w || !h) return;
    const first = !this.css.w;
    this.css = { w, h };
    const ratio = Math.min(2, window.devicePixelRatio || 1) * this.quality;
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.s = Math.max(h / 941, w / 1672);
    if (w < 768) this.s = Math.max(0.8, this.s);
    this.w = w / this.s;
    this.h = h / this.s;
    this.ax.fill(0);
    this.ay.fill(0);
    // they have been falling for a while when you arrive
    if (first) for (let i = 0; i < 160; i++) this.step(0.1);
    this.draw();
  }

  // ---- the air

  private airAt(x: number, y: number): [number, number] {
    const gx = clamp((x / this.w) * COLS - 0.5, 0, COLS - 1.001);
    const gy = clamp((y / this.h) * ROWS - 0.5, 0, ROWS - 1.001);
    const i = gx | 0;
    const j = gy | 0;
    const u = gx - i;
    const v = gy - j;
    const k = j * COLS + i;
    const mix = (f: Float32Array) => (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) + (f[k + COLS] * (1 - u) + f[k + COLS + 1] * u) * v;
    return [mix(this.ax), mix(this.ay)];
  }

  /** Adds to the air around a point. */
  private stir(x: number, y: number, r: number, fn: (dx: number, dy: number, k: number) => [number, number]) {
    const cw = this.w / COLS;
    const ch = this.h / ROWS;
    for (let j = Math.max(0, Math.floor((y - r * 2) / ch)); j < Math.min(ROWS, (y + r * 2) / ch); j++)
      for (let i = Math.max(0, Math.floor((x - r * 2) / cw)); i < Math.min(COLS, (x + r * 2) / cw); i++) {
        const dx = (i + 0.5) * cw - x;
        const dy = (j + 0.5) * ch - y;
        const [px, py] = fn(dx, dy, Math.exp(-(dx * dx + dy * dy) / (r * r)));
        const k = j * COLS + i;
        this.ax[k] = clamp(this.ax[k] + px, -FULL, FULL);
        this.ay[k] = clamp(this.ay[k] + py, -FULL, FULL);
      }
    this.calm = false;
  }

  /** The stirred air spreads out and dies down. */
  private settle(dt: number) {
    if (this.calm) return;
    const { ax, ay, bx, by } = this;
    const keep = Math.exp(-dt * 1.7);
    const spread = Math.min(0.2, dt * 2.6);
    let most = 0;
    for (let j = 0; j < ROWS; j++)
      for (let i = 0; i < COLS; i++) {
        const k = j * COLS + i;
        const l = i ? k - 1 : k;
        const r = i < COLS - 1 ? k + 1 : k;
        const u = j ? k - COLS : k;
        const d = j < ROWS - 1 ? k + COLS : k;
        bx[k] = (ax[k] + (ax[l] + ax[r] + ax[u] + ax[d] - 4 * ax[k]) * spread) * keep;
        by[k] = (ay[k] + (ay[l] + ay[r] + ay[u] + ay[d] - 4 * ay[k]) * spread) * keep;
        most = Math.max(most, Math.abs(bx[k]), Math.abs(by[k]));
      }
    this.ax = bx;
    this.bx = ax;
    this.ay = by;
    this.by = ay;
    this.calm = most < 1;
  }

  // ---- your hand

  private brush(cx: number, cy: number) {
    const now = performance.now();
    const p = { x: cx / this.s, y: cy / this.s, at: now };
    const was = this.hand;
    this.hand = p;
    if (!was || !this.raf || now - was.at > 120) return;
    const gap = Math.max(4, now - was.at) / 1000;
    const dx = p.x - was.x;
    const dy = p.y - was.y;
    const far = Math.hypot(dx, dy);
    if (far < 0.5) return;
    const speed = Math.min(2200, far / gap);
    const push = (Math.min(0.6, gap * 12) * speed) / far;
    // a quick sweep jumps a long way between two events: stir all along it
    const steps = Math.min(12, Math.ceil(far / 50));
    for (let i = 1; i <= steps; i++) this.stir(was.x + (dx * i) / steps, was.y + (dy * i) / steps, 95, (ox, oy, k) => {
      // along with your hand, and out to both sides of it, like a boat through water
      const side = Math.sign(dx * oy - dy * ox) * 0.45;
      return [(dx - dy * side) * push * k, (dy + dx * side) * push * k];
    });
  }
  private onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') this.brush(e.clientX, e.clientY);
  };
  private onTouch = (e: TouchEvent) => this.brush(e.touches[0].clientX, e.touches[0].clientY);
  private letGo = () => {
    this.hand = null;
  };
  private onPress = (e: PointerEvent) => {
    if (e.button || !this.raf || (e.target as Element | null)?.closest?.('button, a, input, textarea, [role="dialog"], [role="menu"]')) return;
    this.stir(e.clientX / this.s, e.clientY / this.s, 190, (dx, dy, k) => {
      const r = Math.hypot(dx, dy) || 1;
      return [(dx / r) * 1300 * k, (dy / r) * 1300 * k - 160 * k];
    });
  };

  // ---- the petals

  /** One more, out of the dark into one column of the sky, or in over the top of it. */
  private add(col: number) {
    for (let i = 0; i < MOST; i++) {
      this.next = (this.next + 1) % MOST;
      const p = this.list[this.next];
      if (p.on) continue;
      const r = random();
      // most are a little way off, some further, a few close to your face
      const z = r < 0.34 ? rand(0.5, 0.85) : r < 0.96 ? rand(0.85, 1.35) : rand(1.9, 2.6);
      Object.assign(p, {
        on: true, z,
        x: (this.w / PARTS) * (col + random()),
        y: random() < 0.75 ? this.h * rand(0, 0.95) : -20,
        vx: rand(-30, 0), vy: rand(0, 20),
        size: rand(7, 11) * z,
        a: rand(0, 6.28), b: rand(0, 6.28), c: rand(0, 6.28),
        va: rand(-2.4, 2.4), vb: rand(0.9, 2.8) * (random() < 0.5 ? -1 : 1), vc: rand(-0.9, 0.9),
        phase: rand(0, 6.28), age: 0, tint: random(),
      });
      return;
    }
  }

  step(dt: number) {
    const t = (this.t += dt);
    // a gust every so often: it comes up fast and dies down slowly
    if (t > this.gustAt + 5) this.gustAt = t + rand(5, 13);
    const want = t > this.gustAt ? smooth(this.gustAt, this.gustAt + 1.2, t) * (1 - smooth(this.gustAt + 2.4, this.gustAt + 5, t)) : 0;
    const gust = (this.gust += (want - this.gust) * ease(dt, 3));
    this.settle(dt);
    this.inPart.fill(0);
    const hand = this.hand;
    for (const p of this.list) {
      if (!p.on) continue;
      p.age += dt;
      let [wx, wy] = this.calm ? [0, 0] : this.airAt(p.x, p.y);
      if (hand) {
        // they part around your pointer, moving or not
        const dx = p.x - hand.x;
        const dy = p.y - hand.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < REACH) {
          const k = (1 - d / REACH) * 520;
          wx += (dx / d) * k;
          wy += (dy / d) * k;
        }
      }
      const blow = Math.hypot(wx, wy);
      // it slides on the air it lies flat on, and drops when it's edge-on
      const flat = Math.abs(Math.cos(p.a) * Math.cos(p.b));
      const eddy = Math.sin(p.x * 0.006 + t * 0.31) * Math.cos(p.y * 0.008 - t * 0.23);
      const tx = (-24 - gust * 92 + eddy * 26 + Math.sin(t * 1.4 + p.phase) * 17) * p.z + wx;
      const ty = (30 - flat * 13 - gust * 12 + Math.cos(p.x * 0.007 - t * 0.27) * 11) * p.z + wy;
      const grip = ease(dt, 2.6 + blow * 0.012);
      p.vx += (tx - p.vx) * grip;
      p.vy += (ty - p.vy) * grip;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const spin = (1 + gust * 0.8 + Math.min(4, blow / 90)) * dt;
      p.a += p.va * spin;
      p.b += p.vb * spin;
      p.c += (p.vc + p.vx * 0.004) * dt;
      if (p.x < -60 || p.y > this.h + 60 || p.y < -200 || p.x > this.w + 200) p.on = false;
      else {
        const col = Math.floor((p.x / this.w) * PARTS);
        if (col >= 0 && col < PARTS) this.inPart[col]++;
      }
    }
    // as many per bit of sky on every window, more in a gust, and filled again soon after a sweep
    const full = (Math.min(1050, (this.w * this.h) / 2300) * (1 + gust * 0.3)) / PARTS;
    for (let c = 0; c < PARTS; c++) {
      if (this.inPart[c] < full) this.owes[c] = Math.min(10, this.owes[c] + dt * (3 + (full - this.inPart[c]) * 0.9));
      for (; this.owes[c] >= 1; this.owes[c]--) this.add(c);
    }
  }

  draw() {
    const { gl, data } = this;
    let n = 0;
    // the near, soft ones last, in front
    for (const near of [false, true])
      for (const p of this.list) {
        if (!p.on || p.z > 1.8 !== near) continue;
        const show = smooth(0, 0.9, p.age) * (p.z < 0.85 ? 0.72 : near ? 0.55 : 1);
        data.set([p.x, p.y, p.size, show, p.a, p.b, p.c, p.tint, near ? 0.16 + (p.z - 1.8) * 0.16 : 0, 0], n++ * EACH);
      }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.uWin, this.css.w, this.css.h);
    gl.uniform1f(this.uS, this.s);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * EACH);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (now < this.due - 2) return;
    // 30 pictures a second is plenty for falling; 60 while your hand is in it
    const frame = this.calm ? 1000 / 30 : 1000 / 60;
    const gap = this.last ? now - this.last : frame;
    this.last = now;
    this.due = Math.max(this.due + frame, now);
    this.step(Math.min(gap, 100) / 1000);
    this.draw();
    // a computer that can't keep up draws fewer pixels
    this.slow = gap > 54 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 45 && this.quality > 0.5) {
      this.slow = 0;
      this.quality *= 0.75;
      this.resize(this.css.w, this.css.h);
    }
  };

  /** `run(false)` holds the last picture and costs nothing. */
  run(on: boolean) {
    if (on === !!this.raf) return;
    this.last = this.due = this.slow = 0;
    this.hand = null;
    if (on) this.raf = requestAnimationFrame(this.tick);
    else {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  stop() {
    this.run(false);
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    removeEventListener('pointermove', this.onMove);
    removeEventListener('touchmove', this.onTouch);
    removeEventListener('touchend', this.letGo);
    removeEventListener('pointerdown', this.onPress);
    document.documentElement.removeEventListener('pointerleave', this.letGo);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
