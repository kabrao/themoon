// Integration tests: boots the real server against a throwaway database and drives it over HTTP + Socket.IO.
// Needs Postgres (docker compose -f docker-compose.dev.yml up -d gives you one). The test database is
// dropped and re-created on every run. Point it elsewhere with TEST_DATABASE_URL=postgres://... npm test
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { io as ioc, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PORT = 3211;
const BASE = `http://127.0.0.1:${PORT}`;
const DB = process.env.TEST_DATABASE_URL || 'postgres://themoon:themoon@127.0.0.1:5432/themoon_test';
const UPLOADS = '/tmp/themoon-vitest-uploads';

let server: ChildProcess;

class Client {
  cookie = '';
  sockets: Socket[] = [];
  events: { name: string; data: any }[] = [];
  constructor(public name: string) {}

  async req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const init: RequestInit = { method, headers: { ...headers } };
    if (this.cookie) (init.headers as any).cookie = this.cookie;
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      (init.headers as any)['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(BASE + url, init);
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const pair = c.split(';')[0];
      if (pair.startsWith('tm_session=')) this.cookie = pair.endsWith('=') ? '' : pair;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, body: json, headers: res.headers, raw: text };
  }
  get = (u: string) => this.req('GET', u);
  post = (u: string, b?: unknown, h?: Record<string, string>) => this.req('POST', u, b ?? {}, h);
  patch = (u: string, b?: unknown) => this.req('PATCH', u, b ?? {});
  put = (u: string, b?: unknown) => this.req('PUT', u, b ?? {});
  del = (u: string, b?: unknown) => this.req('DELETE', u, b);

  connect(): Promise<any> {
    return new Promise((resolve, reject) => {
      const s = ioc(BASE, { transports: ['websocket'], extraHeaders: { cookie: this.cookie }, forceNew: true });
      this.sockets.push(s);
      s.onAny((name, data) => this.events.push({ name, data }));
      s.once('ready', resolve);
      s.once('connect_error', reject);
    });
  }
  get socket() {
    return this.sockets[this.sockets.length - 1];
  }
  async waitFor(name: string, pred: (d: any) => boolean = () => true, ms = 8000): Promise<any> {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const e = this.events.find((x) => x.name === name && pred(x.data));
      if (e) {
        this.events.splice(this.events.indexOf(e), 1);
        return e.data;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`${this.name}: timed out waiting for ${name}`);
  }
  close() {
    for (const s of this.sockets) s.close();
  }
}

const A = new Client('alice');
const B = new Client('bob');
const C = new Client('carol');
let guild: any;
let general: any;
let voiceCh: any;
let inviteCode = '';

beforeAll(async () => {
  const dbName = new URL(DB).pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(dbName)) throw new Error(`Unexpected test database name: ${dbName}`);
  const adminUrl = new URL(DB);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`drop database if exists ${dbName} with (force)`);
  await admin.query(`create database ${dbName}`);
  await admin.end();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
  server = spawn('npx', ['tsx', 'src/index.ts'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: DB,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      UPLOAD_DIR: UPLOADS,
      PUBLIC_URL: BASE,
      LIVEKIT_API_KEY: 'devkey',
      LIVEKIT_API_SECRET: 'secret_secret_secret_secret_secret_secret',
      LIVEKIT_URL: 'http://127.0.0.1:1', // not running in tests
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // own process group, so afterAll stops the real server too (see helpers.ts)
  });
  let log = '';
  server.stdout!.on('data', (d) => (log += d));
  server.stderr!.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start:\n' + log);
}, 30_000);

afterAll(() => {
  A.close();
  B.close();
  C.close();
  try {
    if (server?.pid) process.kill(-server.pid, 'SIGTERM');
  } catch {
    server?.kill('SIGTERM');
  }
});

describe('auth', () => {
  it('first user becomes admin without an invite', async () => {
    const cfg = await A.get('/api/config');
    expect(cfg.body.needsSetup).toBe(true);
    const r = await A.post('/api/auth/register', { username: 'Alice', password: 'correct horse battery', displayName: 'Alice ✨' });
    expect(r.status).toBe(201);
    expect(r.body.user.username).toBe('alice');
    expect(r.body.user.isAdmin).toBe(true);
    expect(A.cookie).toMatch(/^tm_session=/);
  });

  it('others need an invite', async () => {
    const r = await B.post('/api/auth/register', { username: 'bob', password: 'password123' });
    expect(r.status).toBe(403);
  });

  it('rejects bad logins and bad usernames', async () => {
    expect((await B.post('/api/auth/login', { username: 'alice', password: 'wrong-password' })).status).toBe(400);
    expect((await B.post('/api/auth/login', { username: 'nobody', password: 'wrong-password' })).status).toBe(400);
    expect((await A.post('/api/auth/register', { username: 'bad name!', password: 'password123' })).status).toBe(400);
  });

  it('blocks cross-site requests (CSRF)', async () => {
    const r = await A.post('/api/guilds', { name: 'evil' }, { origin: 'https://evil.example' });
    expect(r.status).toBe(403);
  });

  it('requires auth for the API', async () => {
    const anon = new Client('anon');
    expect((await anon.get('/api/users/@me')).status).toBe(401);
  });
});

describe('guilds, invites, roles', () => {
  it('creates a server with default channels', async () => {
    const r = await A.post('/api/guilds', { name: 'Moon Base' });
    expect(r.status).toBe(201);
    guild = r.body;
    expect(guild.guild.name).toBe('Moon Base');
    general = guild.channels.find((c: any) => c.type === 'text');
    voiceCh = guild.channels.find((c: any) => c.type === 'voice');
    expect(general.name).toBe('general');
    expect(voiceCh).toBeTruthy();
    expect(guild.roles.find((r: any) => r.isDefault).id).toBe(guild.guild.id);
  });

  it('invites friends', async () => {
    const r = await A.post(`/api/guilds/${guild.guild.id}/invites`, { maxAgeSeconds: 3600, maxUses: 5 });
    expect(r.status).toBe(201);
    inviteCode = r.body.code;
    const anon = new Client('anon');
    const preview = await anon.get(`/api/invites/${inviteCode}`);
    expect(preview.status).toBe(200);
    expect(preview.body.guild.name).toBe('Moon Base');
    const reg = await B.post('/api/auth/register', { username: 'bob', password: 'password123', invite: `https://x/invite/${inviteCode}` });
    expect(reg.status).toBe(201);
    expect(reg.body.guildId).toBe(guild.guild.id);
    const regC = await C.post('/api/auth/register', { username: 'carol', password: 'password123', invite: inviteCode });
    expect(regC.status).toBe(201);
  });

  it('delivers ready over sockets', async () => {
    const readyA = await A.connect();
    expect(readyA.guilds).toHaveLength(1);
    expect(readyA.guilds[0].members.length).toBe(3);
    expect(readyA.presences[readyA.user.id]).toBe('online');
    const readyB = await B.connect();
    expect(readyB.user.username).toBe('bob');
    await C.connect();
  });

  it('enforces permissions and role hierarchy', async () => {
    const gid = guild.guild.id;
    const bId = (await B.get('/api/users/@me')).body.id;
    // bob can't make channels yet
    expect((await B.post(`/api/guilds/${gid}/channels`, { name: 'secret', type: 'text' })).status).toBe(403);
    // alice makes a Mods role with Manage Channels + Kick and gives it to bob
    const role = await A.post(`/api/guilds/${gid}/roles`, { name: 'Mods', color: 0xf4d27a, permissions: (1 << 3) | (1 << 4), hoist: true });
    expect(role.status).toBe(201);
    const assign = await A.patch(`/api/guilds/${gid}/members/${bId}`, { roles: [role.body.id] });
    expect(assign.status).toBe(200);
    expect(assign.body.roles).toEqual([role.body.id]);
    const upd = await B.waitFor('member:update', (m) => m.userId === bId);
    expect(upd.roles).toContain(role.body.id);
    const ch = await B.post(`/api/guilds/${gid}/channels`, { name: 'Memes And Stuff', type: 'text' });
    expect(ch.status).toBe(201);
    expect(ch.body.name).toBe('memes-and-stuff');
    // bob can't kick the owner
    const aId = (await A.get('/api/users/@me')).body.id;
    expect((await B.del(`/api/guilds/${gid}/members/${aId}`)).status).toBe(403);
    // bob can't hand out permissions he doesn't have (admin)
    expect((await B.post(`/api/guilds/${gid}/roles`, { name: 'x', permissions: 1 })).status).toBe(403);
  });
});

describe('messages', () => {
  let msgId = '';
  it('sends, mentions, and delivers in realtime', async () => {
    const aId = (await A.get('/api/users/@me')).body.id;
    const r = await B.post(`/api/channels/${general.id}/messages`, { content: `hey <@${aId}> look **at this**`, nonce: 'n1' });
    expect(r.status).toBe(201);
    msgId = r.body.id;
    expect(r.body.mentions).toEqual([aId]);
    const ev = await A.waitFor('message:create', (m) => m.id === msgId);
    expect(ev.content).toContain('**at this**');
    expect(ev.nonce).toBe('n1');
    const ready = await new Promise<any>((resolve) => {
      const s = ioc(BASE, { transports: ['websocket'], extraHeaders: { cookie: A.cookie }, forceNew: true });
      s.once('ready', (d) => {
        s.close();
        resolve(d);
      });
    });
    const rs = ready.readStates.find((x: any) => x.channelId === general.id);
    expect(rs.mentionCount).toBe(1);
  });

  it('acks, edits, reacts, replies, deletes', async () => {
    expect((await A.post(`/api/channels/${general.id}/ack`, { messageId: msgId })).status).toBe(200);
    const edit = await B.patch(`/api/channels/${general.id}/messages/${msgId}`, { content: 'edited!' });
    expect(edit.body.editedAt).toBeTruthy();
    expect((await A.patch(`/api/channels/${general.id}/messages/${msgId}`, { content: 'hijack' })).status).toBe(403);
    const react = await A.put(`/api/channels/${general.id}/messages/${msgId}/reactions/${encodeURIComponent('🔥')}`);
    expect(react.status).toBe(200);
    expect((await A.put(`/api/channels/${general.id}/messages/${msgId}/reactions/abc`)).status).toBe(400);
    const ev = await B.waitFor('reaction:add', (e) => e.messageId === msgId);
    expect(ev.emoji).toBe('🔥');
    const reply = await A.post(`/api/channels/${general.id}/messages`, { content: 'nice', replyToId: msgId });
    expect(reply.body.replyTo.id).toBe(msgId);
    expect(reply.body.type).toBe('reply');
    const list = await C.get(`/api/channels/${general.id}/messages?limit=10`);
    expect(list.status).toBe(200);
    const listed = list.body.find((m: any) => m.id === msgId);
    expect(listed.reactions[0].userIds).toHaveLength(1);
    // carol (no Manage Messages) can't delete bob's message
    expect((await C.del(`/api/channels/${general.id}/messages/${msgId}`)).status).toBe(403);
    expect((await B.del(`/api/channels/${general.id}/messages/${msgId}`)).status).toBe(200);
    await A.waitFor('message:delete', (e) => e.id === msgId);
  });

  it('paginates', async () => {
    for (let i = 0; i < 5; i++) await C.post(`/api/channels/${general.id}/messages`, { content: `msg ${i}` });
    const page1 = await C.get(`/api/channels/${general.id}/messages?limit=3`);
    expect(page1.body.map((m: any) => m.content)).toEqual(['msg 2', 'msg 3', 'msg 4']);
    const page2 = await C.get(`/api/channels/${general.id}/messages?limit=3&before=${page1.body[0].id}`);
    expect(page2.body.at(-1).content).toBe('msg 1');
  });

  it('strips EXIF from photo uploads and protects files', async () => {
    const jpeg = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#335' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'SecretPhone', Software: 'leak' } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeTruthy();
    const fd = new FormData();
    fd.append('payload_json', JSON.stringify({ content: 'pic' }));
    fd.append('files', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'photo.jpg');
    fd.append('files', new Blob([Buffer.from('<script>alert(1)</script>')], { type: 'text/html' }), 'evil.html');
    const r = await A.post(`/api/channels/${general.id}/messages`, fd);
    expect(r.status).toBe(201);
    const [img, html] = r.body.attachments;
    expect(img.width).toBe(2400);
    expect(img.previewUrl).toBeTruthy();
    const file = await fetch(BASE + img.url, { headers: { cookie: A.cookie } });
    expect(file.status).toBe(200);
    const buf = Buffer.from(await file.arrayBuffer());
    expect((await sharp(buf).metadata()).exif).toBeFalsy();
    const h = await fetch(BASE + html.url, { headers: { cookie: A.cookie } });
    expect(h.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(h.headers.get('content-security-policy')).toContain('sandbox');
    expect((await fetch(BASE + img.url)).status).toBe(401);
  });
});

describe('profiles', () => {
  it('uploads animated avatars', async () => {
    const w = 40, h = 40, n = 3;
    const raw = Buffer.alloc(w * h * n * 3);
    for (let f = 0; f < n; f++) for (let i = 0; i < w * h; i++) raw[(f * w * h + i) * 3] = f * 100;
    const gif = await sharp(raw, { raw: { width: w, height: h * n, channels: 3, pageHeight: h } as any }).gif({ delay: [100, 100, 100] }).toBuffer();
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(gif)], { type: 'image/gif' }), 'a.gif');
    const r = await A.post('/api/users/@me/avatar', fd);
    expect(r.status).toBe(200);
    expect(r.body.avatarAnimated).toBe(true);
    const anim = await fetch(`${BASE}/files/${r.body.avatar}.webp`, { headers: { cookie: B.cookie } });
    expect(anim.status).toBe(200);
    const meta = await sharp(Buffer.from(await anim.arrayBuffer()), { animated: true }).metadata();
    expect(meta.pages).toBe(3);
    expect((await fetch(`${BASE}/files/${r.body.avatar}_s.webp`, { headers: { cookie: B.cookie } })).status).toBe(200);
    const ev = await B.waitFor('user:update', (u) => u.username === 'alice');
    expect(ev.avatar).toBe(r.body.avatar);
  });

  it('cuts the part of the picture you framed, and keeps GIFs moving', async () => {
    // left half red, right half blue
    const w = 200, h = 100;
    const raw = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) raw[i * 3 + ((i % w) < 100 ? 0 : 2)] = 255;
    const png = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'a.png');
    fd.append('crop', JSON.stringify({ x: 100, y: 0, w: 100, h: 100 }));
    const r = await A.post('/api/users/@me/avatar', fd);
    expect(r.status).toBe(200);
    const pic = await sharp(Buffer.from(await (await fetch(`${BASE}/files/${r.body.avatar}.webp`, { headers: { cookie: A.cookie } })).arrayBuffer()));
    const { data, info } = await pic.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(512);
    const mid = ((256 * 512) + 256) * 3;
    expect(data[mid + 2]).toBeGreaterThan(200); // blue
    expect(data[mid]).toBeLessThan(60);

    // zoomed out past the edges: the extra space is see-through
    const fd2 = new FormData();
    fd2.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'a.png');
    fd2.append('crop', JSON.stringify({ x: 0, y: -50, w: 200, h: 200 }));
    const r2 = await A.post('/api/users/@me/avatar', fd2);
    expect(r2.status).toBe(200);
    const raw2 = await sharp(Buffer.from(await (await fetch(`${BASE}/files/${r2.body.avatar}.webp`, { headers: { cookie: A.cookie } })).arrayBuffer()))
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(raw2.data[3]).toBe(0); // top-left corner is clear
    expect(raw2.data[((256 * 512) + 256) * 4 + 3]).toBe(255); // middle is solid

    // animated, cropped: still 3 frames
    const gw = 60, gh = 40, n = 3;
    const graw = Buffer.alloc(gw * gh * n * 3);
    for (let f = 0; f < n; f++) for (let i = 0; i < gw * gh; i++) graw[(f * gw * gh + i) * 3] = f * 100;
    const gif = await sharp(graw, { raw: { width: gw, height: gh * n, channels: 3, pageHeight: gh } as any }).gif({ delay: [100, 100, 100] }).toBuffer();
    const fd3 = new FormData();
    fd3.append('file', new Blob([new Uint8Array(gif)], { type: 'image/gif' }), 'a.gif');
    fd3.append('crop', JSON.stringify({ x: 10, y: 0, w: 40, h: 40 }));
    const r3 = await A.post('/api/users/@me/avatar', fd3);
    expect(r3.status).toBe(200);
    expect(r3.body.avatarAnimated).toBe(true);
    const meta = await sharp(Buffer.from(await (await fetch(`${BASE}/files/${r3.body.avatar}.webp`, { headers: { cookie: A.cookie } })).arrayBuffer()), { animated: true }).metadata();
    expect(meta.pages).toBe(3);
    expect(meta.width).toBe(384);
    // moving pictures can't be turned
    const fdTurn = new FormData();
    fdTurn.append('file', new Blob([new Uint8Array(gif)], { type: 'image/gif' }), 'a.gif');
    fdTurn.append('crop', JSON.stringify({ x: 0, y: 0, w: 40, h: 40, r: 90 }));
    expect((await A.post('/api/users/@me/avatar', fdTurn)).status).toBe(400);

    // nonsense crops are refused
    const fd4 = new FormData();
    fd4.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'a.png');
    fd4.append('crop', JSON.stringify({ x: 5000, y: 5000, w: 100, h: 100 }));
    expect((await A.post('/api/users/@me/avatar', fd4)).status).toBe(400);
  });

  it('crops phone photos the way they show upright', async () => {
    // stored sideways (left red, right blue) with an EXIF note to turn it: upright it's red on top
    const raw = Buffer.alloc(200 * 100 * 3);
    for (let i = 0; i < 200 * 100; i++) raw[i * 3 + ((i % 200) < 100 ? 0 : 2)] = 255;
    const jpg = await sharp(raw, { raw: { width: 200, height: 100, channels: 3 } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(jpg)], { type: 'image/jpeg' }), 'p.jpg');
    fd.append('crop', JSON.stringify({ x: 0, y: 0, w: 100, h: 100 }));
    const r = await A.post('/api/users/@me/avatar', fd);
    expect(r.status).toBe(200);
    const px = await sharp(Buffer.from(await (await fetch(`${BASE}/files/${r.body.avatar}.webp`, { headers: { cookie: A.cookie } })).arrayBuffer()))
      .removeAlpha().resize(4, 4).raw().toBuffer();
    expect(px[0]).toBeGreaterThan(200); // red
    expect(px[2]).toBeLessThan(60);
  });

  it('turns a still picture a quarter before cutting it', async () => {
    // left red, right blue; turned clockwise it's red on top
    const raw = Buffer.alloc(200 * 100 * 3);
    for (let i = 0; i < 200 * 100; i++) raw[i * 3 + ((i % 200) < 100 ? 0 : 2)] = 255;
    const png = await sharp(raw, { raw: { width: 200, height: 100, channels: 3 } }).png().toBuffer();
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'p.png');
    fd.append('crop', JSON.stringify({ x: 0, y: 0, w: 100, h: 100, r: 90 }));
    const r = await A.post('/api/users/@me/avatar', fd);
    expect(r.status).toBe(200);
    const px = await sharp(Buffer.from(await (await fetch(`${BASE}/files/${r.body.avatar}.webp`, { headers: { cookie: A.cookie } })).arrayBuffer()))
      .removeAlpha().resize(4, 4).raw().toBuffer();
    expect(px[0]).toBeGreaterThan(200);
    expect(px[2]).toBeLessThan(60);
    const bad = new FormData();
    bad.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'p.png');
    bad.append('crop', JSON.stringify({ x: 0, y: 0, w: 100, h: 100, r: 45 }));
    expect((await A.post('/api/users/@me/avatar', bad)).status).toBe(400);
  });

  it('only takes GIF-search pictures from the GIF services', async () => {
    for (const url of ['https://example.com/a.gif', 'http://static.klipy.com/a.gif', 'https://127.0.0.1/a.gif', 'file:///etc/passwd']) {
      const r = await A.post('/api/users/@me/avatar/gif', { url });
      expect(r.status, url).toBe(400);
      expect((await A.post(`/api/guilds/${general.guildId}/icon/gif`, { url })).status, url).toBe(400);
    }
  });

  it('rejects SVG avatars', async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'image/svg+xml' }), 'x.svg');
    expect((await A.post('/api/users/@me/avatar', fd)).status).toBe(400);
  });

  it('keeps recent pictures so you can switch back', async () => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#336699' } }).png().toBuffer();
    const upload = async () => {
      const fd = new FormData();
      fd.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'p.png');
      const r = await C.post('/api/users/@me/avatar', fd);
      expect(r.status).toBe(200);
      return r.body.avatar as string;
    };
    const fileStatus = async (key: string) => (await fetch(`${BASE}/files/${key}.webp`, { headers: { cookie: C.cookie } })).status;
    const recent = async () => ((await C.get('/api/users/@me/avatar/recent')).body as any[]).map((p) => p.key);

    // changing it keeps the old one, files and all
    const p1 = await upload();
    expect(await recent()).toEqual([]);
    const p2 = await upload();
    const list = (await C.get('/api/users/@me/avatar/recent')).body;
    expect(list).toEqual([{ key: p1, animated: false, createdAt: expect.any(String) }]);
    expect(await fileStatus(p1)).toBe(200);

    // switching back swaps the two
    const r = await C.post('/api/users/@me/avatar/restore', { key: p1 });
    expect(r.status).toBe(200);
    expect(r.body.avatar).toBe(p1);
    expect(await recent()).toEqual([p2]);
    expect((await A.waitFor('user:update', (u) => u.username === 'carol' && u.avatar === p1)).avatar).toBe(p1);

    // removing it keeps it too
    expect((await C.del('/api/users/@me/avatar')).body.avatar).toBeNull();
    expect(await recent()).toEqual([p1, p2]);
    expect((await C.get('/api/users/@me/banner/recent')).body).toEqual([]);

    // only your own recent pictures can come back
    expect((await B.post('/api/users/@me/avatar/restore', { key: p1 })).status).toBe(404);
    expect((await C.post('/api/users/@me/avatar/restore', { key: 'avatars/1/nope' })).status).toBe(404);
    expect((await C.post('/api/users/@me/banner/restore', { key: p1 })).status).toBe(404);

    // forgetting one removes its files
    expect((await C.del(`/api/users/@me/avatar/recent/${encodeURIComponent(p2)}`)).status).toBe(204);
    expect(await recent()).toEqual([p1]);
    expect(await fileStatus(p2)).toBe(404);
  });

  it('keeps only the last 5 recent pictures', async () => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#996633' } }).png().toBuffer();
    const fileStatus = async (key: string) => (await fetch(`${BASE}/files/${key}.webp`, { headers: { cookie: C.cookie } })).status;
    const [p1] = ((await C.get('/api/users/@me/avatar/recent')).body as any[]).map((p) => p.key);
    const keys: string[] = [];
    for (let i = 0; i < 7; i++) {
      const fd = new FormData();
      fd.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'p.png');
      keys.push((await C.post('/api/users/@me/avatar', fd)).body.avatar);
    }
    // current is keys[6]; the list was p1, keys[0..5], so p1 and keys[0] fell off the end
    const recent = ((await C.get('/api/users/@me/avatar/recent')).body as any[]).map((p) => p.key);
    expect(recent).toEqual([keys[5], keys[4], keys[3], keys[2], keys[1]]);
    expect(await fileStatus(p1)).toBe(404);
    expect(await fileStatus(keys[0])).toBe(404);
    expect(await fileStatus(keys[1])).toBe(200);

    // forget them all; the current one stays
    expect((await C.del('/api/users/@me/avatar/recent')).status).toBe(204);
    expect((await C.get('/api/users/@me/avatar/recent')).body).toEqual([]);
    expect(await fileStatus(keys[5])).toBe(404);
    expect(await fileStatus(keys[6])).toBe(200);
  });

  it('updates profile + status', async () => {
    const r = await B.patch('/api/users/@me', { bio: 'hello moon', accentColor: 0x123456, status: 'dnd' });
    expect(r.body.bio).toBe('hello moon');
    // pronouns were taken off profiles: old pages that still send them are ignored, and nothing shows them
    const old = await B.patch('/api/users/@me', { pronouns: 'he/him' });
    expect(old.status).toBe(200);
    expect(old.body.pronouns).toBeUndefined();
    const p = await A.waitFor('presence', (e) => e.status === 'dnd');
    expect(p.status).toBe('dnd');
  });

  it('shares what someone is playing, cleaned up, and hides it while invisible', async () => {
    const bId = (await B.get('/api/users/@me')).body.id;
    B.socket.emit('activity:set', { kind: 'listening', title: '  Blinding\u202e  Lights ', by: 'The Weeknd', source: 'Spotify', extra: 'nope' });
    const a = await A.waitFor('activity', (e) => e.userId === bId && e.activity);
    expect(a.activity).toEqual({ kind: 'listening', title: 'Blinding Lights', by: 'The Weeknd', source: 'Spotify' });

    // Someone connecting later gets it with everything else.
    const late = new Client('alice-late');
    late.cookie = A.cookie;
    const ready = await late.connect();
    expect(ready.activities[bId]?.title).toBe('Blinding Lights');
    late.close();

    // Invisible hides it, coming back shows it again.
    await B.patch('/api/users/@me', { status: 'invisible' });
    expect((await A.waitFor('activity', (e) => e.userId === bId)).activity).toBeNull();
    await B.patch('/api/users/@me', { status: 'dnd' });
    expect((await A.waitFor('activity', (e) => e.userId === bId)).activity?.source).toBe('Spotify');

    // Nonsense counts as nothing playing.
    B.socket.emit('activity:set', { kind: 'hacking', title: 'x', source: 'y' } as any);
    expect((await A.waitFor('activity', (e) => e.userId === bId)).activity).toBeNull();
    B.socket.emit('activity:set', { kind: 'watching', title: 'x'.repeat(500), by: '', source: 'YouTube' });
    expect((await A.waitFor('activity', (e) => e.userId === bId)).activity.title).toHaveLength(128);
    B.socket.emit('activity:set', null);
    expect((await A.waitFor('activity', (e) => e.userId === bId)).activity).toBeNull();

    // Blocking hides it both ways; other people still see it.
    expect((await A.put(`/api/users/@me/blocks/${bId}`)).status).toBeLessThan(300);
    A.events.length = 0;
    C.events.length = 0;
    B.socket.emit('activity:set', { kind: 'listening', title: 'Secret song', by: '', source: 'Spotify' });
    expect((await C.waitFor('activity', (e) => e.userId === bId)).activity.title).toBe('Secret song');
    await new Promise((r) => setTimeout(r, 300));
    expect(A.events.some((e) => e.name === 'activity' && e.data.userId === bId)).toBe(false);
    const lateA = new Client('alice-late-2');
    lateA.cookie = A.cookie;
    expect((await lateA.connect()).activities[bId]).toBeUndefined();
    lateA.close();
    await A.del(`/api/users/@me/blocks/${bId}`);
    B.socket.emit('activity:set', null);
    await C.waitFor('activity', (e) => e.userId === bId && !e.activity);
  });
});

describe('friends and DMs', () => {
  it('friend requests', async () => {
    const r = await A.post('/api/users/@me/relationships', { username: 'bob' });
    expect(r.status).toBe(200);
    const inc = await B.waitFor('relationship:update', (e) => e.relationship.type === 'incoming');
    const accept = await B.put(`/api/users/@me/relationships/${inc.user.id}`);
    expect(accept.status).toBe(200);
    await A.waitFor('relationship:update', (e) => e.relationship.type === 'friend');
  });

  let dm: any;
  it('DMs', async () => {
    const bId = (await B.get('/api/users/@me')).body.id;
    const r = await A.post('/api/users/@me/channels', { recipientIds: [bId] });
    expect(r.status).toBe(201);
    dm = r.body;
    const created = await B.waitFor('channel:create', (c) => c.id === dm.id);
    expect(created.hidden).toBe(true);
    const again = await A.post('/api/users/@me/channels', { recipientIds: [bId] });
    expect(again.body.id).toBe(dm.id);
    await A.post(`/api/channels/${dm.id}/messages`, { content: 'psst' });
    const unhide = await B.waitFor('channel:update', (c) => c.id === dm.id);
    expect(unhide.hidden).toBe(false);
    await B.waitFor('message:create', (m) => m.channelId === dm.id);
    // carol can't read it
    expect((await C.get(`/api/channels/${dm.id}/messages`)).status).toBe(404);
  });

  it('a resend with the same nonce gives back the first message, and deleting an unread one takes its badge back', async () => {
    const first = await A.post(`/api/channels/${dm.id}/messages`, { content: 'oops wrong chat', nonce: 'resend-1' });
    expect(first.status).toBe(201);
    const again = await A.post(`/api/channels/${dm.id}/messages`, { content: 'oops wrong chat', nonce: 'resend-1' });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.nonce).toBe('resend-1');
    const list = (await A.get(`/api/channels/${dm.id}/messages`)).body as any[];
    expect(list.filter((m) => m.content === 'oops wrong chat')).toHaveLength(1);
    // B hasn't opened the DM: deleting it lowers B's badge and moves the chat's latest message back.
    expect((await A.del(`/api/channels/${dm.id}/messages/${first.body.id}`)).status).toBe(200);
    const gone = await B.waitFor('message:delete', (d) => d.id === first.body.id);
    expect(gone.lastMessageId).not.toBe(first.body.id);
    const rs = await B.waitFor('read:update', (r) => r.channelId === dm.id);
    expect(rs.mentionCount).toBe(1); // "psst" is still unread
  });

  it('DM calls ring and end', async () => {
    // Do not disturb (set in the profile test above) isn't rung: back to online first.
    expect((await B.patch('/api/users/@me', { status: 'online' })).status).toBe(200);
    await A.waitFor('presence', (e) => e.status === 'online');
    const tok = await A.post('/api/voice/token', { channelId: dm.id });
    expect(tok.status).toBe(200);
    expect(tok.body.token.split('.')).toHaveLength(3);
    const ack = await A.socket.emitWithAck('voice:join', { channelId: dm.id, selfMute: false, selfDeaf: false, selfVideo: false, selfStream: false });
    expect(ack.ok).toBe(true);
    const call = await B.waitFor('call:update', (c) => c.channelId === dm.id);
    const bId = (await B.get('/api/users/@me')).body.id;
    expect(call.ringing).toEqual([bId]);
    const callMsg = await B.waitFor('message:create', (m) => m.type === 'call');
    B.socket.emit('call:decline', dm.id);
    const declined = await A.waitFor('call:update', (c) => c.ringing.length === 0);
    expect(declined.ringing).toEqual([]);
    expect(declined.declined).toEqual([bId]);
    A.socket.emit('voice:leave');
    await B.waitFor('call:delete', (c) => c.channelId === dm.id);
    const ended = await B.waitFor('message:update', (m) => m.id === callMsg.id);
    expect(ended.call.endedAt).toBeTruthy();
  });
});

describe('voice channels', () => {
  it('tracks voice state and blocks outsiders', async () => {
    const ack = await B.socket.emitWithAck('voice:join', { channelId: voiceCh.id, selfMute: true, selfDeaf: false, selfVideo: false, selfStream: false });
    expect(ack.ok).toBe(true);
    const vs = await C.waitFor('voice:state', (v) => v.channelId === voiceCh.id);
    expect(vs.selfMute).toBe(true);
    B.socket.emit('voice:update', { selfMute: false, selfDeaf: false, selfVideo: true, selfStream: true });
    const upd = await C.waitFor('voice:state', (v) => v.selfStream === true);
    expect(upd.selfVideo).toBe(true);
    // outsider (new account in another server) gets no token
    const D = new Client('dave');
    const inv2 = await A.post(`/api/guilds/${guild.guild.id}/invites`, {});
    await D.post('/api/auth/register', { username: 'dave', password: 'password123', invite: inv2.body.code });
    await D.del(`/api/guilds/${guild.guild.id}/members/@me`);
    expect((await D.post('/api/voice/token', { channelId: voiceCh.id })).status).toBe(404);
    expect((await D.get(`/api/channels/${general.id}/messages`)).status).toBe(404);
  });

  it('watches a page together: one leader, state relayed, friends control only when allowed', async () => {
    const bId = (await B.get('/api/users/@me')).body.id;
    expect((await C.socket.emitWithAck('voice:join', { channelId: voiceCh.id, selfMute: true, selfDeaf: false, selfVideo: false, selfStream: false })).ok).toBe(true);
    expect((await B.socket.emitWithAck('watch:start', { url: 'javascript:alert(1)' })).ok).toBe(false);
    expect((await B.socket.emitWithAck('watch:start', { url: 'https://user:pw@example.com/x' })).ok).toBe(false);
    // nothing on someone's own network (their router page) or this server itself
    for (const url of ['http://192.168.0.1/', 'http://[::1]:8080/']) {
      expect((await B.socket.emitWithAck('watch:start', { url })).ok).toBe(false);
    }
    expect((await B.socket.emitWithAck('watch:start', { url: 'https://example.com/watch/1' })).ok).toBe(true);
    const ses = await C.waitFor('watch:session', (p) => p.channelId === voiceCh.id && p.session);
    expect(ses.session.hostId).toBe(bId);
    expect(ses.session.allowControl).toBe(false);
    // only one leader per room
    expect((await C.socket.emitWithAck('watch:start', { url: 'https://example.com/other' })).ok).toBe(false);
    const got = await C.socket.emitWithAck('watch:get');
    expect(got.session.url).toBe('https://example.com/watch/1');
    expect(typeof got.now).toBe('number');
    // the leader's position reaches the others, stamped with the server's clock
    B.socket.emit('watch:state', { t: 42.5, paused: false, rate: 1 });
    const st = await C.waitFor('watch:state', (p) => p.t === 42.5);
    expect(st.paused).toBe(false);
    expect(Math.abs(st.at - Date.now())).toBeLessThan(5000);
    // a friend can't drive it, and their requests go nowhere until the leader allows it
    C.socket.emit('watch:state', { t: 1, paused: true, rate: 1 });
    C.socket.emit('watch:nav', { url: 'https://example.com/evil' });
    C.socket.emit('watch:req', { action: 'pause', t: 10 });
    await expect(B.waitFor('watch:req', () => true, 700)).rejects.toThrow();
    expect((await C.socket.emitWithAck('watch:get')).session.url).toBe('https://example.com/watch/1');
    B.socket.emit('watch:control', true);
    await C.waitFor('watch:session', (p) => p.session?.allowControl === true);
    C.socket.emit('watch:req', { action: 'seek', t: 99 });
    const req = await B.waitFor('watch:req', (r) => r.action === 'seek');
    expect(req.t).toBe(99);
    // the leader moves to the next episode
    B.socket.emit('watch:nav', { url: 'https://example.com/watch/2', title: 'Episode 2' });
    const nav = await C.waitFor('watch:session', (p) => p.session?.url === 'https://example.com/watch/2');
    expect(nav.session.title).toBe('Episode 2');
    B.socket.emit('watch:stop');
    await C.waitFor('watch:session', (p) => p.channelId === voiceCh.id && p.session === null);
    C.socket.emit('voice:leave');
  });

  it('kicking removes from server and voice', async () => {
    const bId = (await B.get('/api/users/@me')).body.id;
    const r = await A.del(`/api/guilds/${guild.guild.id}/members/${bId}`);
    expect(r.status).toBe(200);
    await B.waitFor('guild:delete', (g) => g.id === guild.guild.id);
    await B.waitFor('voice:force-leave');
    await C.waitFor('voice:remove', (v) => v.userId === bId);
    expect((await B.get(`/api/channels/${general.id}/messages`)).status).toBe(404);
  });
});

describe('web push', () => {
  it('stores a subscription and drops it on logout', async () => {
    const E = new Client('erin');
    const inv = await A.post(`/api/guilds/${guild.guild.id}/invites`, {});
    expect((await E.post('/api/auth/register', { username: 'erin', password: 'password123', invite: inv.body.code })).status).toBe(201);
    const key = await E.get('/api/push/key');
    expect(typeof key.body.publicKey).toBe('string');
    expect(key.body.publicKey.length).toBeGreaterThan(40);
    const sub = {
      endpoint: 'https://push.example.invalid/abc123',
      keys: { p256dh: 'BOr3Z2qQ7Hs8fFJ9sE6m0', auth: 'c2VjcmV0MTIz' },
      guildNotify: { [guild.guild.id]: 'all' },
    };
    expect((await E.post('/api/push/subscribe', sub)).status).toBe(200);
    expect((await E.post('/api/push/subscribe', { ...sub, endpoint: 'http://insecure.invalid/x' })).status).toBe(400);
    const db = new pg.Client({ connectionString: DB });
    await db.connect();
    try {
      expect((await db.query('select guild_notify from push_subscriptions')).rows[0].guild_notify[guild.guild.id]).toBe('all');
      // A message while erin is offline tries to push (the fake endpoint fails quietly) and still sends.
      expect((await A.post(`/api/channels/${general.id}/messages`, { content: 'hello erin' })).status).toBe(201);
      await E.post('/api/auth/logout');
      expect((await db.query('select count(*)::int as n from push_subscriptions')).rows[0].n).toBe(0);
    } finally {
      await db.end();
    }
  });
});

describe('two-step login', () => {
  it('sets up, asks for a code at login, accepts a backup code once, and turns off', async () => {
    const { totpAt, currentStep } = await import('../src/totp');
    const F = new Client('frank');
    const inv = await A.post(`/api/guilds/${guild.guild.id}/invites`, {});
    expect((await F.post('/api/auth/register', { username: 'frank', password: 'password123', invite: inv.body.code })).status).toBe(201);
    expect((await F.post('/api/users/@me/mfa/setup', { password: 'wrong-password' })).status).toBe(400);
    const setup = await F.post('/api/users/@me/mfa/setup', { password: 'password123' });
    expect(setup.status).toBe(200);
    expect(setup.body.otpauthUrl).toContain('otpauth://totp/');
    expect(setup.body.qrSvg).toContain('<svg');
    const secret = setup.body.secret;
    expect((await F.post('/api/users/@me/mfa/enable', { code: '000000' })).status).toBe(400);
    const on = await F.post('/api/users/@me/mfa/enable', { code: totpAt(secret, currentStep()) });
    expect(on.status).toBe(200);
    expect(on.body.backupCodes).toHaveLength(10);
    expect((await F.get('/api/users/@me')).body.mfaEnabled).toBe(true);

    // Logging in now needs a code.
    const G = new Client('frank-2');
    const first = await G.post('/api/auth/login', { username: 'frank', password: 'password123' });
    expect(first.body.mfaRequired).toBe(true);
    expect(G.cookie).toBe('');
    expect((await G.post('/api/auth/login/mfa', { ticket: first.body.ticket, code: '123456' })).status).toBe(400);
    const ok = await G.post('/api/auth/login/mfa', { ticket: first.body.ticket, code: on.body.backupCodes[0] });
    expect(ok.status).toBe(200);
    expect(ok.body.usedBackupCode).toBe(true);
    expect((await G.get('/api/users/@me')).status).toBe(200);
    // The same ticket and the same backup code don't work twice.
    expect((await G.post('/api/auth/login/mfa', { ticket: first.body.ticket, code: on.body.backupCodes[0] })).status).toBe(400);
    const again = await new Client('frank-3').post('/api/auth/login', { username: 'frank', password: 'password123' });
    expect((await G.post('/api/auth/login/mfa', { ticket: again.body.ticket, code: on.body.backupCodes[0] })).status).toBe(400);

    // Turning it off needs the password and a code.
    expect((await F.post('/api/users/@me/mfa/disable', { password: 'password123', code: '000000' })).status).toBe(400);
    expect((await F.post('/api/users/@me/mfa/disable', { password: 'password123', code: on.body.backupCodes[1] })).status).toBe(200);
    expect((await F.get('/api/users/@me')).body.mfaEnabled).toBe(false);
    const plain = await new Client('frank-4').post('/api/auth/login', { username: 'frank', password: 'password123' });
    expect(plain.body.user?.username).toBe('frank');
  });
});
