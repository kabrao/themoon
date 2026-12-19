/**
 * Impact's meltdown, built from how real lava looks (see live-sky/round-5-references/magma.md):
 * a molten flow creeps down through the messages.
 *  - Ahead of it the messages heat up: they turn orange, glow and sag a little (real DOM rows,
 *    so the words you read are the ones that melt).
 *  - The leading edge is a band of bright molten rock with a thin white-yellow rim, in rounded toes;
 *    a few toes stretch into drips, and drips pinch off into beads that fall and pool.
 *  - Behind it the surface crusts over into dark plates (Voronoi cells) that drift with the flow.
 *    Only the cracks between plates glow, bright and wide near the front, dull red and thin further
 *    back, like a cooling pahoehoe flow.
 *  - Then everything cools to black and lifts away.
 * One WebGL canvas at half size, only over the message list, never over the box you write in.
 */

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `precision mediump float;
uniform vec2 res;
uniform vec4 rect;       // message list: left, top, width, height (page px, from the top)
uniform float t;
uniform float front;     // how far down the front has come (px from the list's top)
uniform float cool;      // 0 while molten, 1 once it has set and gone
uniform vec4 fingers[8]; // x, half width, length (list px)
uniform vec4 beads[8];   // x, y, radius (list px)
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
// distance to the nearest crack between plates (F2 - F1 of a Voronoi pattern)
float cracks(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = 0.15 + 0.7 * hash2(i + g);
    float dd = length(g + o - f);
    if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) { f2 = dd; }
  }
  return f2 - f1;
}
// temperature to colour, like a black body: black, deep red, orange, yellow, nearly white
vec3 heat(float T) {
  T = clamp(T, 0.0, 1.0);
  vec3 c = mix(vec3(0.0), vec3(0.4, 0.015, 0.0), smoothstep(0.0, 0.3, T));
  c = mix(c, vec3(1.0, 0.28, 0.02), smoothstep(0.3, 0.55, T));
  c = mix(c, vec3(1.0, 0.68, 0.2), smoothstep(0.55, 0.8, T));
  return mix(c, vec3(1.0, 0.95, 0.8), smoothstep(0.8, 1.0, T));
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
void main() {
  vec2 px = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) * 2.0;
  vec2 q = px - rect.xy;
  if (q.x < 0.0 || q.y < 0.0 || q.x > rect.z || q.y > rect.w) { gl_FragColor = vec4(0.0); return; }
  // the front: rounded toes from warped noise, plus a few stretched drips
  vec2 w = vec2(fbm(q / 170.0 + 2.1), fbm(q / 170.0 + 4.3));
  float edge = front + (fbm(vec2(q.x / 110.0, t * 0.12) + w * 1.3) - 0.5) * 130.0;
  float sd = q.y - edge; // < 0 inside the flow
  // drips: a tapering neck down to a heavier rounded tip, melted into the edge
  for (int i = 0; i < 8; i++) {
    vec4 f = fingers[i];
    if (f.y <= 0.0 || f.z <= 1.0) continue;
    vec2 a0 = vec2(f.x, front - 10.0);
    float h = clamp((q.y - a0.y) / (f.z + 10.0), 0.0, 1.0);
    float dc = length(q - vec2(f.x, a0.y + h * (f.z + 10.0))) - f.y * mix(0.45, 1.0, h * h);
    sd = smin(sd, dc, 16.0);
  }
  for (int i = 0; i < 8; i++) {
    vec4 b = beads[i];
    if (b.z <= 0.0) continue;
    sd = smin(sd, length(q - b.xy) - b.z, 12.0);
  }
  float d = -sd;
  float glowOn = 1.0 - smoothstep(0.0, 0.55, cool); // the light dies first
  float gone = 1.0 - smoothstep(0.45, 1.0, cool);   // then the black crust lifts away
  float hot = exp(-max(d, 0.0) / 120.0) * glowOn;
  vec3 col = vec3(0.0);
  float a = 0.0;
  if (d > 0.0) {
    // crust: dark plates that drift down with the flow; thin near the front, so it glows through
    // big plates everywhere, smaller ones in some patches; crack width wanders along each crack
    vec2 cp = q / 96.0 + w * 0.8 + vec2(0.0, -t * 0.15);
    float cr = cracks(cp);
    float patch = smoothstep(0.42, 0.62, noise(q / 260.0 + 7.0));
    float cr2 = mix(9.0, cracks(q / 36.0 + w * 1.6 + vec2(5.2, -t * 0.32)), patch);
    float width = mix(0.03, 0.13, hot) * (0.45 + 1.1 * noise(q / 38.0));
    float crack = 1.0 - smoothstep(0.0, width, cr);
    crack = max(crack, (1.0 - smoothstep(0.0, width * 1.6, cr2)) * 0.75);
    float cr3 = cracks(q / 15.0 + w * 3.0);
    float fine = (1.0 - smoothstep(0.0, 0.05, cr3)) * smoothstep(0.08, 0.2, cr) * 0.45;
    // lumpy skin, lit from the top left, with a little gloss
    float h0 = fbm(q / 14.0);
    float hx = fbm((q + vec2(3.0, 0.0)) / 14.0) - h0;
    float hy = fbm((q + vec2(0.0, 3.0)) / 14.0) - h0;
    vec3 N = normalize(vec3(-hx * 9.0, -hy * 9.0, 1.0));
    vec3 L = normalize(vec3(-0.5, -0.6, 0.62));
    float lit = max(dot(N, L), 0.0);
    float spec = pow(max(dot(reflect(-L, N), vec3(0.0, 0.0, 1.0)), 0.0), 30.0);
    vec3 skin = vec3(0.035, 0.03, 0.03) * (0.5 + lit) + vec3(0.25, 0.22, 0.2) * spec * 0.35;
    skin += heat(0.42) * hot * 0.22 * (1.0 - smoothstep(0.0, 0.35, cr));
    float T = mix(0.22, 0.95, hot) * (0.85 + 0.3 * noise(q / 9.0 + t));
    col = skin + heat(T) * max(crack, fine * hot) * (0.35 + 0.65 * glowOn);
    // right behind the rim it hasn't crusted yet: bright molten rock with flow streaks
    float molten = smoothstep(34.0, 10.0, d) * glowOn;
    float streak = fbm(vec2(q.x / 10.0, q.y / 46.0 - t * 1.4) + w);
    col = mix(col, heat(0.66 + 0.24 * streak), molten);
    a = smoothstep(0.0, 2.0, d);
  }
  // the rim: thin and nearly white
  float rim = exp(-abs(d) / 2.2) * glowOn;
  col += heat(0.85 + 0.15 * rim) * rim;
  // light thrown onto the page ahead: a close hot glow and a wide faint warmth
  float ahead = max(-d, 0.0);
  vec3 glow = (heat(0.55) * exp(-ahead / 22.0) * 0.32 + heat(0.4) * exp(-ahead / 120.0) * 0.12) * glowOn;
  a *= gone;
  col *= gone;
  gl_FragColor = vec4(col * a + glow * (1.0 - a) + rim * heat(0.9) * (1.0 - a) * 0.6, a);
}`;

function makeCanvas() {
  const canvas = document.createElement("canvas");
  canvas.className = "boss-melt";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl", {
    premultipliedAlpha: true,
    alpha: true,
    antialias: false,
  });
  if (!gl) return null;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      console.warn("melt shader", gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u: Record<string, WebGLUniformLocation | null> = {};
  for (const k of ["res", "rect", "t", "front", "cool", "fingers", "beads"])
    u[k] = gl.getUniformLocation(prog, k);
  document.body.appendChild(canvas);
  return { canvas, gl, u };
}

type Finger = { x: number; w: number; len: number; max: number; speed: number; drops: number };
type Bead = { x: number; y: number; r: number; vy: number };
let running = false;

/** Melt the message list once. Returns false if it's already melting or there's nothing to melt. */
export function meltdown() {
  if (running) return false;
  const list = document.querySelector<HTMLElement>(
    '[role="log"][aria-label="Messages"]',
  );
  if (!list) return false;
  const c = makeCanvas();
  if (!c) return false;
  const { canvas, gl, u } = c;
  running = true;
  const rows = Array.from(
    list.firstElementChild?.children ?? [],
  ) as HTMLElement[];
  const t0 = performance.now();
  let last = t0;
  const CREEP = 3400;
  const HOLD = 600;
  const SET = 1500;
  const fingers: Finger[] = [];
  const beads: Bead[] = [];
  let prevFront = -80;
  const step = () => {
    const now = performance.now();
    const t = now - t0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const r = list.getBoundingClientRect();
    // fast to catch, then a slow creep
    const k = Math.min(1, t / CREEP);
    const front = (1 - Math.pow(1 - k, 1.7)) * (r.height + 120) - 80;
    const frontSpeed = (front - prevFront) / Math.max(dt, 0.001);
    prevFront = front;
    const cool = t < CREEP + HOLD ? 0 : Math.min(1, (t - CREEP - HOLD) / SET);
    // a few toes stretch into drips; a long drip pinches off a bead and pulls back
    if (t < CREEP - 400 && fingers.length < 6 && Math.random() < 2.5 * dt) {
      fingers.push({
        x: 40 + Math.random() * (r.width - 80),
        w: 7 + Math.random() * 9,
        len: 0,
        max: 70 + Math.random() * 110,
        speed: 60 + Math.random() * 90,
        drops: 0,
      });
    }
    for (const f of fingers) {
      if (cool > 0) {
        f.len *= Math.pow(0.9, dt * 60);
        continue;
      }
      f.len = Math.min(f.len + f.speed * dt, f.max * 1.05);
      if (f.len > f.max && f.drops < 2) {
        f.drops++;
        if (beads.length < 8)
          beads.push({
            x: f.x,
            y: front + f.len + f.w * 0.6,
            r: f.w * 0.75,
            vy: Math.max(frontSpeed, 0) + 40,
          });
        f.len *= 0.45;
        f.max *= 0.8;
      }
    }
    for (const b of beads) {
      b.vy += 900 * dt;
      b.y += b.vy * dt;
      if (b.y > r.height - b.r) {
        b.y = r.height - b.r;
        b.vy = 0;
      }
    }
    // the messages ahead of the front heat up, glow and sag; they cool back with the flow
    const back = 1 - cool;
    for (const row of rows) {
      const rr = row.getBoundingClientRect();
      if (rr.bottom < r.top || rr.top > r.bottom) continue;
      const gap = rr.top - r.top - front;
      const h = gap > 150 ? 0 : Math.min(1, 1 - gap / 150) * back;
      if (h <= 0.01) {
        if (row.style.filter) {
          row.style.filter = "";
          row.style.transform = "";
        }
        continue;
      }
      row.style.transformOrigin = "50% 0";
      row.style.transform = `translateY(${(h * h * 7).toFixed(1)}px) scaleY(${(1 + h * h * 0.07).toFixed(3)})`;
      row.style.filter = `sepia(${h.toFixed(2)}) saturate(${(1 + h * 5).toFixed(2)}) hue-rotate(-14deg) brightness(${(1 + h * 0.7).toFixed(2)})`;
    }
    const W = Math.round(innerWidth / 2);
    const H = Math.round(innerHeight / 2);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const fa = new Float32Array(32);
    fingers.forEach((f, i) => fa.set([f.x, f.w, f.len, 0], i * 4));
    const ba = new Float32Array(32);
    beads.forEach((b, i) => ba.set([b.x, b.y, b.r * (1 - cool), 0], i * 4));
    gl.viewport(0, 0, W, H);
    gl.uniform2f(u.res, W, H);
    gl.uniform4f(u.rect, r.left, r.top, r.width, r.height);
    gl.uniform1f(u.t, t / 1000);
    gl.uniform1f(u.front, front);
    gl.uniform1f(u.cool, cool);
    gl.uniform4fv(u.fingers, fa);
    gl.uniform4fv(u.beads, ba);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (t < CREEP + HOLD + SET && list.isConnected) requestAnimationFrame(step);
    else {
      canvas.remove();
      for (const row of rows) {
        row.style.filter = "";
        row.style.transform = "";
        row.style.transformOrigin = "";
      }
      running = false;
    }
  };
  requestAnimationFrame(step);
  return true;
}
