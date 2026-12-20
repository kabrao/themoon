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
uniform vec2 mouse;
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
    // R = how deep the snow is, G = where it's been pressed down by the mouse.
    vec4 m0 = texture2D(map, uv);
    if (m0.r < 0.01) { gl_FragColor = vec4(0.0); return; }
    // heights from a blurred map (no stamped brush edges), and a wide blur for occlusion
    float h = 0.0, wide = 0.0, low = 1.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
      h += texture2D(map, uv + vec2(float(i), float(j)) * texel * 1.5).r;
      wide += texture2D(map, uv + vec2(float(i), float(j)) * texel * 7.0).r;
    }
    h /= 9.0;
    for (int k = 0; k < 4; k++) {
      vec2 o = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(-1.0, 0.0) : k == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
      low = min(low, texture2D(map, uv + o * texel * 14.0).r);
    }
    wide /= 9.0;
    float pressed = m0.g;
    vec2 st = texel * 2.5;
    float hx = texture2D(map, uv + vec2(st.x, 0.0)).r - texture2D(map, uv - vec2(st.x, 0.0)).r;
    float hy = texture2D(map, uv + vec2(0.0, st.y)).r - texture2D(map, uv - vec2(0.0, st.y)).r;
    // grain at three sizes, much smoother where it's pressed
    float gs = 0.12 * (1.0 - 0.7 * pressed) * smoothstep(0.1, 0.5, h);
    // rotated so the noise never lines up into a grid
    vec2 gpx = mat2(0.8, -0.6, 0.6, 0.8) * px * 2.0;
    float g1 = noise(gpx / 6.0) - 0.5, g2 = noise(gpx / 18.0) - 0.5, g3 = noise(gpx / 48.0) - 0.5;
    float g1x = noise((gpx + vec2(2.0, 0.0)) / 6.0) - 0.5 - g1;
    float g2x = noise((gpx + vec2(6.0, 0.0)) / 18.0) - 0.5 - g2;
    float g1y = noise((gpx + vec2(0.0, 2.0)) / 6.0) - 0.5 - g1;
    float g2y = noise((gpx + vec2(0.0, 6.0)) / 18.0) - 0.5 - g2;
    // (a thin dusting has no relief of its own: only deeper snow shows slopes)
    float rel = smoothstep(0.3, 0.5, low); // a pressed track still has snow under it; the pouring edge doesn't
    vec3 N = normalize(vec3(-hx * 5.0 * rel - (g1x * 0.6 + g2x) * gs * 4.0, -hy * 5.0 * rel - (g1y * 0.6 + g2y) * gs * 4.0, 1.0));
    // low light from the top left, so the relief reads; wrap lighting so shadows never go black
    vec3 L = normalize(vec3(-0.62, 0.55, 0.55));
    float diff = clamp((dot(N, L) + 0.4) / 1.4, 0.0, 1.0);
    // cheap self-shadow: is the snow higher a few steps toward the light?
    float sh = 0.0;
    for (int k = 1; k <= 5; k++) {
      vec2 q = uv + normalize(L.xy) * texel * float(k) * 3.0;
      sh = max(sh, texture2D(map, q).r - h - float(k) * 0.035);
    }
    float lit = diff * (1.0 - smoothstep(0.0, 0.12, sh) * 0.55 * rel);
    // occlusion: lower than its surroundings reads as a trough, and troughs go blue
    float ao = clamp((wide - h) * 3.5, 0.0, 1.0) * rel;
    vec3 top = vec3(1.0, 0.985, 0.96);
    vec3 blue = vec3(0.63, 0.75, 0.93);
    vec3 col = mix(blue * 0.82, top, lit);
    col = mix(col, blue * (0.75 + 0.25 * lit), ao * 0.7 * (1.0 - 0.7 * lit));
    // a soft blue glow along steep walls, light passing through the snow
    float steep = clamp(length(vec2(hx, hy)) * 7.0, 0.0, 1.0) * rel;
    col += vec3(0.03, 0.07, 0.13) * steep * (1.0 - lit);
    // pressed snow: smoother and a little grey
    col = mix(col, col * vec3(0.86, 0.88, 0.92), pressed * 0.8);
    col += (g3 * 0.04 + g1 * 0.02) * (1.0 - pressed);
    // clumps on the banks thrown up beside a trail
    float bank = clamp((h - wide) * 6.0, 0.0, 1.0) * (1.0 - pressed) * rel;
    float clump = smoothstep(0.78, 0.88, noise(gpx / 7.0)) * bank;
    float clumpSh = smoothstep(0.78, 0.88, noise((gpx + vec2(3.0, -3.0)) / 7.0)) * bank;
    col = col * (1.0 - clumpSh * 0.25) + vec3(0.08) * clump;
    // sparkle, the way sand glitters in Journey: a tiny mirror per cell that only flashes when
    // it reflects the light straight at you; the mouse moving shifts which ones catch it
    vec2 cell = floor(px / 1.5);
    vec3 G = normalize(vec3(hash(cell) - 0.5, hash(cell + 7.1) - 0.5, 1.6));
    vec3 V = normalize(vec3(mouse * 0.6, 1.0));
    float spark = step(0.9985, dot(reflect(-L, G), V)) * (1.0 - pressed) * lit * smoothstep(0.3, 0.6, h);
    col += vec3(1.0) * spark * 1.4;
        // where it's thin it's a dusting of separate grains, like sifted flour
    float thr = 1.0 - smoothstep(0.0, 0.5, h) * 1.15;
    float dust = smoothstep(thr - 0.12, thr + 0.12, hash(floor(px)));
    float a = max(mix(dust * 0.85, 1.0, smoothstep(0.25, 0.6, h)) * smoothstep(0.02, 0.12, h), pressed * smoothstep(0.0, 0.08, m0.r) * 0.94) * amount;
    gl_FragColor = vec4(min(col, vec3(1.0)) * a, a);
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
  for (const k of ['res', 't', 'amount', 'mode', 'map', 'texel', 'mouse']) u[k] = gl.getUniformLocation(prog, k);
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
export function winterFrame(mode: 'ice' | 'snow' | null, amount: number, map: HTMLCanvasElement | null, upload: boolean, t: number, mouse = { x: 0.5, y: 0.5 }) {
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
  gl.uniform2f(u.mouse, mouse.x * 2 - 1, 1 - mouse.y * 2);
  gl.uniform1f(u.amount, amount);
  gl.uniform1f(u.mode, mode === 'ice' ? 0 : 1);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
