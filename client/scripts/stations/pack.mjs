/**
 * Squeezes what build.py wrote into one .glb (each part stored once, craft are lists of where the parts go) and three
 * small pictures.
 *
 *   node pack.mjs <folder with raw.json, raw.bin and the atlas> <out folder>
 */
import { readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import sharp from 'sharp';

const [, , from, to] = process.argv;
await MeshoptEncoder.ready;
mkdirSync(to, { recursive: true });
const raw = JSON.parse(readFileSync(`${from}/raw.json`, 'utf8'));
const bin = readFileSync(`${from}/raw.bin`);
const EXT = 'KHR_meshopt_compression';
const UV = 16; // corners are stored as a 16th of the atlas position (half a texel fine), so strips can run on past the edge
const SPAN = 6; // and points as a 6th of their place: an 18th of a pixel fine at the biggest size, and it packs much smaller

const json = {
  asset: { version: '2.0', generator: 'TheMoon client/scripts/stations' },
  extensionsUsed: [EXT, 'KHR_mesh_quantization'],
  extensionsRequired: [EXT, 'KHR_mesh_quantization'],
  scene: 0,
  scenes: [{ nodes: [] }],
  nodes: [],
  meshes: [],
  accessors: [],
  bufferViews: [],
  buffers: [],
};
const chunks = [];
let size = 0;
let plainSize = 0;

function view(bytes, count, stride, mode, filter) {
  const packed = mode === 'TRIANGLES' ? MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode, 1) : MeshoptEncoder.encodeVertexBufferLevel(bytes, count, stride, 3, 1);
  const pad = (4 - (packed.length % 4)) % 4;
  json.bufferViews.push({
    buffer: 1,
    byteOffset: plainSize,
    byteLength: count * stride,
    ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}),
    extensions: { [EXT]: { buffer: 0, byteOffset: size, byteLength: packed.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } },
  });
  chunks.push(Buffer.from(packed), Buffer.alloc(pad));
  size += packed.length + pad;
  plainSize += Math.ceil((count * stride) / 4) * 4;
  return json.bufferViews.length - 1;
}
const accessor = (a) => json.accessors.push(a) - 1;
const f32 = (at, n) => new Float32Array(bin.buffer, bin.byteOffset + at, n);

const cost = { shape: 0, shade: 0 };
const maps = {};
const mesh = {};
// all parts share four long lists, so the file spends its bytes on shapes and not on bookkeeping
const all = { pos: [], nor: [], uv: [], idx: [] };
let first = 0;
let corner = 0;
for (const [name, p] of Object.entries(raw.parts)) {
  const idx = new Uint32Array(bin.buffer.slice(bin.byteOffset + p.i, bin.byteOffset + p.i + p.tris * 12));
  const [remap, n] = MeshoptEncoder.reorderMesh(idx, true, true);
  if (n > 65535) throw new Error(`${name} is too big`);
  maps[name] = { remap, n };
  const pos = new Int16Array(n * 4);
  const nor = new Float32Array(n * 4);
  const uv = new Uint16Array(n * 2);
  const P = f32(p.p, p.verts * 3);
  const N = f32(p.n, p.verts * 3);
  const Tx = f32(p.t, p.verts * 2);
  const lo = [9e9, 9e9, 9e9];
  const hi = [-9e9, -9e9, -9e9];
  for (let i = 0; i < p.verts; i++) {
    const j = remap[i];
    if (j === 0xffffffff) continue;
    for (let k = 0; k < 3; k++) {
      const q = Math.round((P[i * 3 + k] / SPAN) * 32767);
      pos[j * 4 + k] = q;
      lo[k] = Math.min(lo[k], q);
      hi[k] = Math.max(hi[k], q);
      nor[j * 4 + k] = N[i * 3 + k];
    }
    uv[j * 2] = Math.round((Tx[i * 2] / UV) * 65535);
    uv[j * 2 + 1] = Math.round((Tx[i * 2 + 1] / UV) * 65535);
  }
  if (process.env.COST) {
    const b = [MeshoptEncoder.encodeVertexBufferLevel(new Uint8Array(pos.buffer), n, 8, 3, 1), MeshoptEncoder.encodeVertexBufferLevel(MeshoptEncoder.encodeFilterOct(nor, n, 4, 8), n, 4, 3, 1), MeshoptEncoder.encodeVertexBufferLevel(new Uint8Array(uv.buffer), n, 4, 3, 1), MeshoptEncoder.encodeIndexBuffer(new Uint8Array(Uint16Array.from(idx).buffer), idx.length, 2)].map((x) => x.length);
    console.log(`${(b.reduce((x, y) => x + y) / 1024).toFixed(1).padStart(6)} KB  ${name}: ${p.tris} triangles, ${n} points  [${b}]`);
  }
  all.pos.push(pos);
  all.nor.push(nor);
  all.uv.push(uv);
  all.idx.push(Uint16Array.from(idx));
  mesh[name] =
    json.meshes.push({
      primitives: [
        {
          attributes: {
            POSITION: accessor({ bufferView: 0, byteOffset: first * 8, componentType: 5122, normalized: true, count: n, type: 'VEC3', min: lo, max: hi }),
            NORMAL: accessor({ bufferView: 1, byteOffset: first * 4, componentType: 5120, normalized: true, count: n, type: 'VEC3' }),
            TEXCOORD_0: accessor({ bufferView: 2, byteOffset: first * 4, componentType: 5123, normalized: true, count: n, type: 'VEC2' }),
          },
          indices: accessor({ bufferView: 3, byteOffset: corner * 2, componentType: 5123, count: idx.length, type: 'SCALAR' }),
        },
      ],
    }) - 1;
  first += n;
  corner += idx.length;
}
const join = (list, Kind) => {
  const out = new Kind(list.reduce((s, a) => s + a.length, 0));
  let at = 0;
  for (const a of list) {
    out.set(a, at);
    at += a.length;
  }
  return out;
};
const bytes = (a) => new Uint8Array(a.buffer);
view(bytes(join(all.pos, Int16Array)), first, 8, 'ATTRIBUTES');
view(MeshoptEncoder.encodeFilterOct(join(all.nor, Float32Array), first, 4, 8), first, 4, 'ATTRIBUTES', 'OCTAHEDRAL');
view(bytes(join(all.uv, Uint16Array)), first, 4, 'ATTRIBUTES');
view(bytes(join(all.idx, Uint16Array)), corner, 2, 'TRIANGLES');
cost.shape = size;

const node = (n) => json.nodes.push(n) - 1;
for (const [name, c] of Object.entries(raw.crafts)) {
  // light and shade are worked out per place, not per part
  const rows = bin.subarray(c.rows, c.rows + c.verts * 4);
  const total = c.items.reduce((s, i) => s + maps[i.part].n, 0);
  const out = new Uint8Array(total * 4);
  let a = 0;
  let b = 0;
  let tris = 0;
  for (const it of c.items) {
    const { remap, n } = maps[it.part];
    const p = raw.parts[it.part];
    tris += p.tris;
    for (let i = 0; i < p.verts; i++) {
      const j = remap[i];
      if (j === 0xffffffff) continue;
      const r = (a + i) * 4;
      const o = (b + j) * 4;
      out[o] = Math.min(255, Math.round(rows[r] / 6) * 6); // some forty steps of shade are plenty
      out[o + 1] = Math.min(255, Math.round(rows[r + 1] / 6) * 6);
      out[o + 2] = rows[r + 2];
      out[o + 3] = rows[r + 3];
    }
    a += p.verts;
    b += n;
  }
  const was = size;
  const shade = accessor({ bufferView: view(out, total, 4, 'ATTRIBUTES'), componentType: 5121, normalized: true, count: total, type: 'VEC4' });
  cost.shade += size - was;
  const groups = [...new Set(c.items.map((i) => i.group))];
  // positions are kept as a share of SPAN: the places put that back
  const kids = c.items.map((it) => node({ mesh: mesh[it.part], matrix: it.m.map((x, k) => (k < 12 ? x * SPAN : x)) }));
  json.scenes[0].nodes.push(node({ name, children: kids, extras: { shade, uv: UV, groups, group: c.items.map((i) => groups.indexOf(i.group)), lights: c.lights, joints: c.joints, ...(c.flight ? { flight: c.flight } : {}) } }));
  console.log(`${name}: ${tris} triangles, ${total} points, ${c.items.length} parts`);
}

json.buffers = [{ byteLength: size }, { byteLength: plainSize, extensions: { [EXT]: { fallback: true } } }];
const round = (_, v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(4) : v);
let text = Buffer.from(JSON.stringify(json, round));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(20);
head.write('glTF', 0);
head.writeUInt32LE(2, 4);
head.writeUInt32LE(20 + text.length + 8 + size, 8);
head.writeUInt32LE(text.length, 12);
head.write('JSON', 16);
const h2 = Buffer.alloc(8);
h2.writeUInt32LE(size, 0);
h2.write('BIN\0', 4);
writeFileSync(`${to}/stations.glb`, Buffer.concat([head, text, h2, ...chunks]));

const SIZE = 1536; // drawn at 2048, more than anyone will ever see at these sizes
const Q = { color: 62, relief: 60, finish: 50 };
for (const [n, quality] of Object.entries(Q)) await sharp(`${from}/${n}.png`).resize(SIZE, SIZE, { kernel: 'lanczos3' }).avif({ quality, chromaSubsampling: '4:4:4', effort: process.env.FAST ? 2 : 6 }).toFile(`${to}/${n}.avif`);
const kb = (f) => `${f} ${Math.round(statSync(`${to}/${f}`).size / 1024)} KB`;
console.log(`shapes ${cost.shape >> 10} KB, shade ${cost.shade >> 10} KB, lists ${text.length >> 10} KB`);
console.log(['stations.glb', 'color.avif', 'relief.avif', 'finish.avif'].map(kb).join(', '));
