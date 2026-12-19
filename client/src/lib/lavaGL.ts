import { burst } from './bossFx';

/**
 * Impact's lava, drawn by the graphics card: a band of molten rock along the bottom of the window
 * (crust plates drifting over glowing cracks, a bright surface line, a red glow above it), and
 * hot air rising off it that gently warps the page above, like heat haze over a road.
 *
 * - The lava is one WebGL shader on a canvas the height of the band only (cheap), behind the app
 *   (over the sky, under the chat, so the messages and the message box sit on top of it), at about
 *   30 frames a second, and only while it's hot (bossWorld.ts drives it with lavaFrame()).
 * - The shimmer is an SVG filter on the chat (<main>): moving noise, strongest just above the lava
 *   and gone a third of the way up, so the messages stay readable. Two copies of the noise slide up
 *   half a cycle apart and cross-fade, so the rising never jumps.
 * - If WebGL isn't there, there's no lava band, and nothing else changes.
 */

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `precision mediump float;
uniform vec2 res;
uniform float t;
uniform float level;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / res;
  float x = gl_FragCoord.x / res.y;
  // the surface: slow swells plus a little chop
  float surf = level * (0.8 + 0.14 * fbm(vec2(x * 1.3, t * 0.12)) + 0.04 * sin(x * 5.0 + t * 0.7));
  float y = uv.y;
  if (y > surf + 0.35) { gl_FragColor = vec4(0.0); return; }
  vec2 p = gl_FragCoord.xy / res.y * 4.0;
  // the rock flows: noise warped by noise, drifting sideways and slowly churning
  vec2 q = vec2(fbm(p * 0.7 + vec2(0.0, t * 0.04)), fbm(p * 0.7 + vec2(5.2, 1.3) - vec2(t * 0.035, 0.0)));
  float n = fbm(p + 1.8 * q + vec2(t * 0.025, -t * 0.01));
  // real lava is mostly black crust: it glows only in thin cracks between the plates, and in a few
  // open pools where the crust has split wide
  float vein = pow(1.0 - min(abs(n - 0.5) * 2.0, 1.0), 9.0);
  float wide = fbm(p * 0.45 + q * 0.6 - vec2(t * 0.02, 0.0));
  float pool = smoothstep(0.58, 0.68, wide);
  float molten = max(vein, pool);
  // crust: dark, rough, a little dull red where it's thin
  float grain = fbm(p * 9.0 + q);
  vec3 rock = vec3(0.035, 0.018, 0.014) + vec3(0.06, 0.035, 0.03) * grain;
  float warmth = pow(1.0 - min(abs(n - 0.5) * 2.0, 1.0), 3.0);
  rock += vec3(0.32, 0.05, 0.0) * warmth * 0.5;
  // molten: deep red at the edges, orange, then yellow-white only at the very hottest
  float swirl = fbm(p * 2.2 + q * 2.0 + vec2(-t * 0.08, t * 0.03));
  float hotness = clamp(molten * (0.65 + 0.5 * swirl), 0.0, 1.0);
  vec3 hot = mix(vec3(0.45, 0.04, 0.005), vec3(0.95, 0.32, 0.03), smoothstep(0.1, 0.6, hotness));
  hot = mix(hot, vec3(1.0, 0.72, 0.3), smoothstep(0.75, 1.0, hotness) * 0.8);
  vec3 col = mix(rock, hot, smoothstep(0.05, 0.5, molten));
  float depth = clamp((surf - y) / max(surf, 0.001), 0.0, 1.0);
  col *= 0.75 + 0.4 * (1.0 - depth);
  float inside = smoothstep(surf + 0.006, surf - 0.006, y);
  // a hot bright skin right at the surface
  float skin = exp(-abs(y - surf) * 90.0) * inside;
  col += vec3(0.95, 0.35, 0.06) * skin * 0.35;
  float above = max(y - surf, 0.0);
  float glow = exp(-above * 10.0) * (1.0 - inside) * 0.5;
  vec3 g = vec3(1.0, 0.33, 0.06) * glow;
  float a = max(inside, glow);
  gl_FragColor = vec4(col * inside + g, a);
}`;

let canvas: HTMLCanvasElement | null = null;
let gl: WebGLRenderingContext | null = null;
let prog: WebGLProgram | null = null;
let uRes: WebGLUniformLocation | null = null;
let uT: WebGLUniformLocation | null = null;
let uLevel: WebGLUniformLocation | null = null;
let failed = false;
let level = 0;
let lastEmber = 0;

function setup() {
  if (failed) return false;
  if (canvas?.isConnected && gl) return true;
  canvas = document.createElement('canvas');
  canvas.className = 'boss-lava';
  canvas.setAttribute('aria-hidden', 'true');
  gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return (failed = true), false;
  const sh = (type: number, src: string) => {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    return s;
  };
  prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return (failed = true), false;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  uRes = gl.getUniformLocation(prog, 'res');
  uT = gl.getUniformLocation(prog, 't');
  uLevel = gl.getUniformLocation(prog, 'level');
  document.body.appendChild(canvas);
  return true;
}

// ---- heat haze ----
let hazeSvg: SVGSVGElement | null = null;
let hazeOn: HTMLElement | null = null;
const MASK = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="100" preserveAspectRatio="none"><defs><linearGradient id="m" x1="0" x2="0" y1="0" y2="1"><stop offset="0.35" stop-color="#000"/><stop offset="0.85" stop-color="#fff"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="10" height="100" fill="url(#m)"/></svg>',
)}`;
function haze() {
  if (hazeSvg?.isConnected) return hazeSvg;
  const d = document.createElement('div');
  d.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="boss-heat" x="0" y="0" width="1" height="1.6" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.009 0.035" numOctaves="2" seed="7" result="n"/>
<feOffset in="n" dy="0" result="a"/>
<feOffset in="n" dy="0" result="b"/>
<feComposite in="a" in2="b" operator="arithmetic" k1="0" k2="0.5" k3="0.5" k4="0" result="mix"/>
<feImage href="${MASK}" x="0" y="0" width="100%" height="62.5%" preserveAspectRatio="none" result="mask"/>
<feComposite in="mix" in2="mask" operator="arithmetic" k1="1" k2="0" k3="-0.5" k4="0.5" result="disp"/>
<feDisplacementMap in="SourceGraphic" in2="disp" scale="0" xChannelSelector="R" yChannelSelector="G"/>
</filter></svg>`;
  hazeSvg = d.firstElementChild as SVGSVGElement;
  document.body.appendChild(hazeSvg);
  return hazeSvg;
}
function setHaze(amount: number, t: number) {
  const main = document.querySelector<HTMLElement>('main');
  if (amount <= 0.01 || !main) {
    if (hazeOn) hazeOn.style.removeProperty('filter');
    hazeOn = null;
    return;
  }
  const svg = haze();
  const h = main.clientHeight || innerHeight;
  // the noise slides up; two copies half a cycle apart cross-fade so it never jumps back
  const cycle = h * 0.5;
  const phase = ((t / 1000) * 0.18) % 1;
  const pb = (phase + 0.5) % 1;
  const [a, b, mix, , , disp] = svg.querySelectorAll('filter > *');
  a.setAttribute('dy', String(-phase * cycle));
  b.setAttribute('dy', String(-pb * cycle));
  const wa = 1 - Math.abs(2 * phase - 1);
  mix.setAttribute('k2', wa.toFixed(3));
  mix.setAttribute('k3', (1 - wa).toFixed(3));
  disp.setAttribute('scale', (amount * 14).toFixed(2));
  if (hazeOn !== main) {
    if (hazeOn) hazeOn.style.removeProperty('filter');
    main.style.filter = 'url(#boss-heat)';
    hazeOn = main;
  }
}

/** One frame of lava; hot01 is 0 (cold) to 1 (melting). Returns whether it still needs frames. */
export function lavaFrame(hot01: number, t: number, dt: number) {
  const goal = Math.max(0, (hot01 - 0.25) / 0.75);
  level += (goal - level) * Math.min(1, dt * (goal > level ? 2 : 0.8));
  if (level < 0.004) {
    level = 0;
    canvas?.remove();
    canvas = null;
    gl = null;
    setHaze(0, t);
    delete document.documentElement.dataset.lava;
    return false;
  }
  if (!setup() || !gl || !canvas) return false;
  const H = Math.round(innerHeight * 0.32);
  if (canvas.width !== innerWidth || canvas.height !== H) {
    canvas.width = innerWidth;
    canvas.height = H;
    gl.viewport(0, 0, innerWidth, H);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(uRes, innerWidth, H);
  gl.uniform1f(uT, t / 1000);
  gl.uniform1f(uLevel, level * 0.8);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  setHaze(level, t);
  document.documentElement.dataset.lava = '';
  document.documentElement.style.setProperty('--lava', level.toFixed(3));
  // embers drift up off the surface now and then
  if (level > 0.3 && t - lastEmber > 140 / level) {
    lastEmber = t;
    burst(Math.random() * innerWidth, innerHeight - H * level * 0.8 * 0.85, Math.random() < 0.5 ? '#ffb347' : '#ff7a1a', 1, 70, -Math.PI / 2, 0.8, -60);
  }
  return true;
}
