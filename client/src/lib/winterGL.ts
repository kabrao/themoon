/**
 * Impact's winter, drawn by the graphics card on one canvas over the app (bossWorld.ts drives it):
 *
 * - Black ice: a sheet of dark, glassy ice freezes over the whole page from the edges in, slowly.
 *   It's thicker (less see-through) at the edges and clear enough in the middle to read through,
 *   with trapped bubbles, faint streaks, a sheen and a frosty fringe on the freezing front. Its
 *   cracks come from a map (white lines on black) that bossWorld draws as the mouse cracks it.
 * - Snow: a floor of snow over the whole screen. Its depth comes from a map (white = deep) that
 *   bossWorld builds up as it snows and ploughs with the mouse; here it's lit from the top left,
 *   so trails have shaded walls and bright rims, with fine grain and the odd glint.
 *
 * If WebGL isn't there, nothing shows.
 */

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `precision mediump float;
uniform vec2 res;
uniform float t;
uniform float amount;
uniform float mode;
uniform sampler2D map;
uniform vec2 texel;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / res;
  vec2 px = gl_FragCoord.xy;
  if (mode < 0.5) {
    // ---- black ice ----
    float e = min(min(uv.x, 1.0 - uv.x) * res.x, min(uv.y, 1.0 - uv.y) * res.y) / (0.5 * min(res.x, res.y));
    e = clamp(e, 0.0, 1.0);
    // ice forms in patches that spread and join (sooner at the edges), never a neat frame
    vec2 cc = uv - 0.5;
    float ell = 1.0 - clamp(length(cc * vec2(res.x / res.y, 1.0)) * 1.6, 0.0, 1.0);
    e = mix(e, ell, 0.5);
    float n = fbm(px / 140.0) * 0.65 + fbm(px / 25.0) * 0.35;
    float front = amount * 1.7 - 0.15 - (n - 0.5) * 1.4;
    float frozen = smoothstep(e - 0.03, e + 0.03, front);
    if (frozen <= 0.0) { gl_FragColor = vec4(0.0); return; }
    // thick at the edges, clear in the middle
    float a = mix(0.86, 0.3, smoothstep(0.0, 0.95, e));
    vec3 col = vec3(0.008, 0.016, 0.03);
    // faint streaks frozen into it, and trapped bubbles
    float s = fbm(vec2(px.x * 0.004 + px.y * 0.002, px.y * 0.02));
    col += vec3(0.03, 0.05, 0.07) * smoothstep(0.55, 0.85, s);
    float b = noise(px / 3.5);
    float bub = smoothstep(0.86, 0.95, b) * smoothstep(0.35, 0.7, fbm(px / 60.0));
    col += vec3(0.35, 0.45, 0.55) * bub * 0.35;
    // a broad sheen across the surface
    // glossy: a broad soft sheen and a sharper reflection, like a dark polished surface
    float band = uv.x * 0.8 + (1.0 - uv.y) * 0.6 - 0.55 - 0.04 * sin(t * 0.15);
    col += vec3(0.3, 0.4, 0.5) * exp(-band * band * 18.0) * 0.1;
    float b2 = band + 0.32;
    col += vec3(0.55, 0.65, 0.75) * exp(-b2 * b2 * 900.0) * 0.18 * (0.6 + 0.4 * noise(px / 30.0));
    // a frosty fringe where it's still freezing
    float fringe = smoothstep(0.05, 0.0, abs(e - front)) * smoothstep(0.55, 0.8, noise(px / 2.5)) * (1.0 - smoothstep(0.8, 1.0, amount));
    col += vec3(0.55, 0.68, 0.8) * fringe * 0.25;
    a = max(a, fringe * 0.4);
    // cracks: white, frosted inside the ice, with a soft halo
    float c = texture2D(map, uv).r;
    col = mix(col, vec3(0.82, 0.9, 0.97), c * 0.85);
    a = max(a, c * 0.92);
    a *= frozen;
    gl_FragColor = vec4(col * a, a);
  } else {
    // ---- snow ----
    float d = texture2D(map, uv).r;
    if (d < 0.01) { gl_FragColor = vec4(0.0); return; }
    // the snow's surface: the depth map plus soft lumps where it's deep
    vec2 o = texel * res;
    float lump = smoothstep(0.25, 0.8, d) * 0.1;
    float hx1 = texture2D(map, uv + vec2(texel.x, 0.0)).r + lump * fbm((px + vec2(o.x, 0.0)) / 26.0);
    float hx0 = texture2D(map, uv - vec2(texel.x, 0.0)).r + lump * fbm((px - vec2(o.x, 0.0)) / 26.0);
    float hy1 = texture2D(map, uv + vec2(0.0, texel.y)).r + lump * fbm((px + vec2(0.0, o.y)) / 26.0);
    float hy0 = texture2D(map, uv - vec2(0.0, texel.y)).r + lump * fbm((px - vec2(0.0, o.y)) / 26.0);
    vec3 nrm = normalize(vec3(-(hx1 - hx0) * 9.0, -(hy1 - hy0) * 9.0, 1.0));
    vec3 L = normalize(vec3(-0.55, 0.6, 0.75));
    float diff = clamp(dot(nrm, L), 0.0, 1.0);
    vec3 lit = vec3(0.98, 0.985, 1.0);
    vec3 shade = vec3(0.6, 0.68, 0.86);
    vec3 col = mix(shade, lit, smoothstep(0.25, 0.95, diff));
    col *= 0.9 + 0.1 * noise(px * 0.7) + 0.05 * fbm(px / 40.0);
    // glints: tiny ice crystals catching the light, twinkling slowly
    float h = hash(floor(px / 2.0));
    col += vec3(1.0) * step(0.9965, h) * (0.5 + 0.5 * sin(t * 2.0 + h * 60.0)) * diff;
    float a = smoothstep(0.03, 0.7, d) * amount;
    gl_FragColor = vec4(col * a, a);
  }
}`;

let canvas: HTMLCanvasElement | null = null;
let gl: WebGLRenderingContext | null = null;
let failed = false;
let tex: WebGLTexture | null = null;
const u: Record<string, WebGLUniformLocation | null> = {};

function setup() {
  if (failed) return false;
  if (canvas?.isConnected && gl) return true;
  canvas = document.createElement('canvas');
  canvas.className = 'boss-winter';
  canvas.setAttribute('aria-hidden', 'true');
  gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) {
    console.warn('winter: no webgl');
    return (failed = true), false;
  }
  const sh = (type: number, src: string) => {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('winter shader', gl.getProgramInfoLog(prog));
    return (failed = true), false;
  }
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  for (const k of ['res', 't', 'amount', 'mode', 'map', 'texel']) u[k] = gl.getUniformLocation(prog, k);
  tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.uniform1i(u.map, 0);
  document.body.appendChild(canvas);
  return true;
}

/** Draw one frame. mode null takes it all away. upload: the map changed since the last frame. */
export function winterFrame(mode: 'ice' | 'snow' | null, amount: number, map: HTMLCanvasElement | null, upload: boolean, t: number) {
  if (!mode || amount <= 0 || !map) {
    canvas?.remove();
    canvas = null;
    gl = null;
    return;
  }
  if (!setup() || !gl || !canvas) return;
  const W = Math.round(innerWidth / 2);
  const H = Math.round(innerHeight / 2);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
    upload = true;
  }
  gl.viewport(0, 0, W, H);
  if (upload) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
  }
  gl.uniform2f(u.res, W, H);
  gl.uniform2f(u.texel, 1 / map.width, 1 / map.height);
  gl.uniform1f(u.t, t / 1000);
  gl.uniform1f(u.amount, amount);
  gl.uniform1f(u.mode, mode === 'ice' ? 0 : 1);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
