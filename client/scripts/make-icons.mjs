// Renders the app icon (a crescent moon on night blue) to PNGs for the web app and desktop app.
import fs from 'node:fs';
import sharp from 'sharp';

function litPath(phase, c, r) {
  const waxing = phase <= 0.5;
  const k = Math.cos(phase * 2 * Math.PI);
  const rx = Math.abs(k) * r;
  const limb = waxing ? 1 : 0;
  const term = waxing ? (k > 0 ? 0 : 1) : k > 0 ? 1 : 0;
  return `M ${c} ${c - r} A ${r} ${r} 0 0 ${limb} ${c} ${c + r} A ${rx} ${r} 0 0 ${term} ${c} ${c - r} Z`;
}

function svg(size, { maskable = false } = {}) {
  const c = size / 2;
  const r = size * (maskable ? 0.27 : 0.33);
  const radius = maskable ? 0 : size * 0.22;
  const p = litPath(0.13, c, r);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <radialGradient id="bg" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="#1a2038"/><stop offset="1" stop-color="#0a0d1a"/></radialGradient>
    <radialGradient id="lit" cx="70%" cy="35%" r="80%"><stop offset="0" stop-color="#fbf1d6"/><stop offset="0.7" stop-color="#f1dca7"/><stop offset="1" stop-color="#dcc282"/></radialGradient>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${size * 0.035}"/></filter>
  </defs>
  <rect width="${size}" height="${size}" rx="${radius}" fill="url(#bg)"/>
  <circle cx="${c}" cy="${c}" r="${r}" fill="#222943"/>
  <path d="${p}" fill="#f1dca7" opacity="0.5" filter="url(#glow)"/>
  <path d="${p}" fill="url(#lit)"/>
</svg>`;
}

fs.mkdirSync('public', { recursive: true });
fs.writeFileSync('public/favicon.svg', svg(64));
await sharp(Buffer.from(svg(192))).png().toFile('public/icon-192.png');
await sharp(Buffer.from(svg(512))).png().toFile('public/icon-512.png');
await sharp(Buffer.from(svg(512, { maskable: true }))).png().toFile('public/icon-maskable-512.png');
fs.mkdirSync('../desktop/build', { recursive: true });
await sharp(Buffer.from(svg(1024))).png().toFile('../desktop/build/icon.png');
await sharp(Buffer.from(svg(64))).resize(32, 32).png().toFile('../desktop/build/tray.png');

// Windows .ico: one PNG per size, packed into the ICO container.
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map((s) => sharp(Buffer.from(svg(s))).png().toBuffer()));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  header.writeUInt8(s >= 256 ? 0 : s, e);
  header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt16LE(1, e + 4);
  header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(pngs[i].length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
fs.writeFileSync('../desktop/build/icon.ico', Buffer.concat([header, ...pngs]));
console.log('icons written');
