import { pointAt, type CrackNet, type Hit, type Pt } from "./crackNet";

/**
 * The broken glass itself, under the crack lines bossWorld.ts draws (see
 * live-sky/round-5-references/glass.md). What sells real broken glass is that every piece sits at a
 * slightly different angle, so each one reflects the room differently, and a light catches whole
 * pieces at once, one flashing while its neighbour stays dark. So:
 *  - a piece map: every piece between two cracks and two rings is filled with its own tilt;
 *  - each piece reflects the night sky (a different patch per piece) and a light that follows the
 *    mouse: move it and different pieces glint;
 *  - the crushed middle of each hit is milky and crazed with tiny cracks.
 * The page behind can't be bent from here (no page pixels), so the glass lives through reflections.
 */

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `precision mediump float;
uniform vec2 res;        // page size (px)
uniform sampler2D map;   // piece map: tilt in R/G, how much glass in A
uniform sampler2D sky;
uniform vec2 light;      // the mouse (page px)
uniform vec4 hits[4];    // x, y, crushed radius, 0
uniform float fade;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cracks(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    float dd = length(g + 0.15 + 0.7 * hash2(i + g) - f);
    if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) { f2 = dd; }
  }
  return f2 - f1;
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x, res.y * 0.5 - gl_FragCoord.y) / (res * 0.5);
  vec2 px = uv * res;
  vec4 m = texture2D(map, uv);
  // the crushed middle of each hit: milky, crazed with tiny cracks
  float crush = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 h = hits[i];
    if (h.z > 0.0) crush = max(crush, step(length(px - h.xy), h.z));
  }
  if (m.a < 0.01 && crush <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec2 tilt = (m.rg - 0.5) * 2.0;
  vec3 N = normalize(vec3(tilt * 0.2, 1.0));
  // each piece reflects a different patch of the night sky
  vec3 sk = texture2D(sky, clamp(uv * 0.92 + 0.04 + tilt * 0.08, 0.0, 1.0)).rgb;
  // a light hanging over the mouse: pieces facing it flash as a whole
  vec3 L = normalize(vec3(light - px, 420.0) * vec3(1.0, -1.0, 1.0));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float nh = max(dot(vec3(N.x, -N.y, N.z), H), 0.0);
  float spec = pow(nh, 400.0) * 1.2 + pow(nh, 60.0) * 0.12;
  // and a soft light from the top left, so the pieces read even with the mouse away
  float amb = 0.02 + 0.11 * pow(smoothstep(-0.5, 1.0, dot(tilt, vec2(-0.7, -0.7))), 2.0);
  vec3 col = (sk * 1.6 + vec3(amb) * vec3(0.85, 0.92, 1.0) + vec3(spec) * vec3(0.95, 0.97, 1.0)) * m.a;
  float a = m.a * (0.05 + spec * 0.3);
  // crushed glass: white, with dense short cracks running out from the hit and tiny rings
  float milk = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 h = hits[i];
    if (h.z <= 0.0) continue;
    vec2 v = px - h.xy;
    float d = length(v);
    float ang = atan(v.y, v.x);
    float rays = smoothstep(0.72, 0.95, noise(vec2(ang * 22.0, d / 30.0 + float(i) * 7.0)));
    float rings = smoothstep(0.8, 0.97, noise(vec2(ang * 3.0, d / 2.2)));
    float core = smoothstep(h.z * 0.3, 0.0, d);
    float k = smoothstep(h.z, h.z * 0.2, d);
    milk = max(milk, k * (0.18 + 0.55 * max(rays, rings * 0.7)) + core * 0.6);
  }
  col += vec3(0.9, 0.94, 1.0) * milk;
  a += milk * 0.7;
  gl_FragColor = vec4(col, min(a, 1.0)) * fade;
}`;

let canvas: HTMLCanvasElement | null = null;
let gl: WebGLRenderingContext | null = null;
let u: Record<string, WebGLUniformLocation | null> = {};
let mapTex: WebGLTexture | null = null;
let skyTex: WebGLTexture | null = null;
let pieceMap: HTMLCanvasElement | null = null;
let mapVersion = -1;
let mapAt = 0;
let skyAt = 0;
let failed = false;

function setup() {
  if (failed) return false;
  if (canvas?.isConnected && gl) return true;
  canvas = document.createElement("canvas");
  canvas.className = "boss-glass";
  canvas.setAttribute("aria-hidden", "true");
  gl = canvas.getContext("webgl", {
    premultipliedAlpha: true,
    alpha: true,
    antialias: false,
  });
  if (!gl) {
    failed = true;
    return false;
  }
  const g = gl;
  const sh = (type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS))
      console.warn("glass shader", g.getShaderInfoLog(s));
    return s;
  };
  const prog = g.createProgram()!;
  g.attachShader(prog, sh(g.VERTEX_SHADER, VERT));
  g.attachShader(prog, sh(g.FRAGMENT_SHADER, FRAG));
  g.linkProgram(prog);
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) {
    failed = true;
    return false;
  }
  g.useProgram(prog);
  const buf = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, buf);
  g.bufferData(
    g.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    g.STATIC_DRAW,
  );
  const loc = g.getAttribLocation(prog, "p");
  g.enableVertexAttribArray(loc);
  g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  u = {};
  for (const k of ["res", "map", "sky", "light", "hits", "fade"])
    u[k] = g.getUniformLocation(prog, k);
  const tex = (unit: number) => {
    const t = g.createTexture();
    g.activeTexture(g.TEXTURE0 + unit);
    g.bindTexture(g.TEXTURE_2D, t);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    return t;
  };
  mapTex = tex(0);
  skyTex = tex(1);
  g.uniform1i(u.map, 0);
  g.uniform1i(u.sky, 1);
  mapVersion = -1;
  skyAt = 0;
  document.body.appendChild(canvas);
  return true;
}

// a stable tilt for each piece, so it doesn't flicker when the map is redrawn
function tiltOf(hi: number, k: number, band: number) {
  const s = Math.sin(hi * 91.7 + k * 12.9898 + band * 78.233) * 43758.5453;
  const a = (s - Math.floor(s)) * Math.PI * 2;
  const s2 = Math.sin(hi * 17.1 + k * 4.1414 + band * 9.77) * 24634.6345;
  const r = 0.35 + 0.65 * (s2 - Math.floor(s2));
  return [Math.cos(a) * r, Math.sin(a) * r];
}

// the stretch of a crack between two distances from its hit
function stretch(h: Hit, k: number, r0: number, r1: number): Pt[] {
  const out: Pt[] = [];
  for (const p of h.rays[k].pts) {
    const d = Math.hypot(p.x - h.x, p.y - h.y);
    if (d > r0 && d < r1) out.push(p);
  }
  return out;
}

function drawMap(net: CrackNet) {
  const W = Math.ceil(innerWidth / 2);
  const H = Math.ceil(innerHeight / 2);
  if (!pieceMap) pieceMap = document.createElement("canvas");
  if (pieceMap.width !== W || pieceMap.height !== H) {
    pieceMap.width = W;
    pieceMap.height = H;
  }
  const g = pieceMap.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, H);
  g.setTransform(0.5, 0, 0, 0.5, 0, 0);
  net.hits.forEach((h, hi) => {
    const n = h.rays.length;
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      let inner: Pt[] = [{ x: h.x, y: h.y }];
      let band = 0;
      const fill = (pts: Pt[], style: string | CanvasGradient) => {
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
        g.closePath();
        g.fillStyle = style;
        g.fill();
      };
      const col = (alpha: number) => {
        const [tx, ty] = tiltOf(hi, k, band);
        return `rgb(${Math.round(128 + tx * 127)} ${Math.round(128 + ty * 127)} 255 / ${alpha})`;
      };
      const dist = (p: Pt) => Math.hypot(p.x - h.x, p.y - h.y);
      for (let i = 0; i < h.arcs.length; i++) {
        const arc = h.arcs[i][k];
        if (!arc) continue;
        const a0 = inner[0];
        const a1 = inner[inner.length - 1];
        const pts = [
          a0,
          ...stretch(h, k, dist(a0), dist(arc[0])),
          ...arc,
          ...stretch(h, k1, dist(a1), dist(arc[arc.length - 1])).reverse(),
          ...inner.slice(1).reverse(),
        ];
        fill(inner.length === 1 ? [inner[0], ...pts.slice(1)] : pts, col(1));
        inner = arc;
        band++;
      }
      // past the last ring the cracks are still open: the piece fades out towards their ends
      const ra = dist(inner[0]);
      const rb = dist(inner[inner.length - 1]);
      const endA = h.rays[k].pts[h.rays[k].pts.length - 1];
      const endB = h.rays[k1].pts[h.rays[k1].pts.length - 1];
      const reach = Math.min(dist(endA), dist(endB));
      if (reach <= Math.max(ra, rb) + 4) continue;
      const pts = [
        inner[0],
        ...stretch(h, k, ra, reach),
        pointAt(h, k, reach),
        pointAt(h, k1, reach),
        ...stretch(h, k1, rb, reach).reverse(),
        ...inner.slice(1).reverse(),
      ];
      const grad = g.createRadialGradient(
        h.x,
        h.y,
        Math.max(ra, rb),
        h.x,
        h.y,
        reach,
      );
      grad.addColorStop(0, col(1));
      grad.addColorStop(1, col(0));
      fill(pts, grad);
    }
  });
}

function makeSky() {
  const src = document.querySelector<HTMLCanvasElement>("canvas.ls-base");
  if (src && src.width > 0) return src;
  // no live sky (or it's off): a plain dark gradient to reflect
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 64, 64);
  grad.addColorStop(0, "#1b2236");
  grad.addColorStop(0.5, "#080b14");
  grad.addColorStop(1, "#03040a");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Draw the glass for this crack network; light is where the mouse is. */
export function glassFrame(net: CrackNet, light: Pt, fade: number, t: number) {
  if (!net.hits.length) return glassOff();
  if (!setup() || !gl || !canvas) return;
  const W = Math.ceil(innerWidth / 2);
  const H = Math.ceil(innerHeight / 2);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
    skyAt = 0;
  }
  if (mapVersion !== net.version && t - mapAt > 90) {
    mapVersion = net.version;
    mapAt = t;
    drawMap(net);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mapTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pieceMap!,
    );
  }
  if (!skyAt) {
    skyAt = t;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, skyTex);
    try {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        makeSky(),
      );
    } catch {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([6, 8, 14, 255]),
      );
    }
  }
  const hits = new Float32Array(16);
  net.hits
    .slice(0, 4)
    .forEach((h, i) =>
      hits.set([h.x, h.y, 16 + h.rays.length * 1.6, 0], i * 4),
    );
  gl.viewport(0, 0, W, H);
  gl.uniform2f(u.res, innerWidth, innerHeight);
  gl.uniform2f(u.light, light.x, light.y);
  gl.uniform4fv(u.hits, hits);
  gl.uniform1f(u.fade, fade);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

export function glassOff() {
  if (canvas) {
    canvas.remove();
    canvas = null;
    gl = null;
    mapVersion = -1;
  }
}
