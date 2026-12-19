// Bakes one sky picture to a file, offline, so the app never paints it at runtime.
//   node client/scripts/sky-bake/bake.mjs <variant> <width> <height> <out.png|out.avif|out.webp> [quality]
// The app uses <name>-1920.avif, <name>-4096.avif and <name>-thumb.webp from client/public/sky/
// (./bake-all.sh makes all of them).
// A variant is variants/<name>.mjs exporting paint(W, H) -> Float32Array of W*H*3 linear-ish
// 0..255 RGB values (they can go above 255; they're clamped). The bake adds a tiny dither so the
// dark gradients don't band, then hands raw pixels to ffmpeg.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const [name, w, h, out, q = '88'] = process.argv.slice(2);
if (!name || !w || !h || !out) {
  console.error('usage: bake.mjs <variant> <width> <height> <out> [quality]');
  process.exit(1);
}
const W = +w, H = +h;
const mod = await import(pathToFileURL(path.join(import.meta.dirname, 'variants', `${name}.mjs`)).href);
const t0 = Date.now();
const f = mod.paint(W, H);
const px = Buffer.alloc(W * H * 3);
let s = 12345;
for (let i = 0; i < W * H * 3; i++) {
  s = (s * 1103515245 + 12345) & 0x7fffffff;
  const dither = (s / 0x7fffffff - 0.5) * 1.2;
  px[i] = Math.max(0, Math.min(255, Math.round(f[i] + dither)));
}
const args = ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-'];
// AVIF, 10-bit and full colour: the dark gradients stay smooth and the faint stars survive at a
// fraction of the size (WebP at q88 turns the dark sky into blocks and drops faint stars).
if (out.endsWith('.avif')) args.push('-c:v', 'libaom-av1', '-still-picture', '1', '-crf', String(Math.round((100 - +q) * 1.5) || 18), '-cpu-used', '4', '-pix_fmt', 'yuv444p10le');
else if (out.endsWith('.webp')) args.push('-c:v', 'libwebp', '-quality', q, '-compression_level', '6', '-preset', 'picture');
args.push('-frames:v', '1', out);
const r = spawnSync('ffmpeg', args, { input: px, maxBuffer: 1 << 30 });
if (r.status !== 0) {
  console.error(r.stderr.toString());
  process.exit(1);
}
console.log(`${name}: ${W}x${H} painted in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${out}`);
