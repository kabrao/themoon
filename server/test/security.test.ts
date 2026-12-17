// Security tests: an outsider (Mallory, in a different server) and a plain member (Bob) try to reach
// things they shouldn't. Each test is an attack that must fail. Run with the rest: npm test
import type { ChildProcess } from 'node:child_process';
import { io as ioc } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, Client, startServer } from './helpers';

const DB = (process.env.TEST_DATABASE_URL || 'postgres://themoon:themoon@127.0.0.1:5432/themoon_test').replace(/\/[^/]+$/, '/themoon_sec_test');

let server: ChildProcess;
const A = new Client('alice'); // admin, owns "Moon Base"
const B = new Client('bob'); // plain member of Moon Base
const M = new Client('mallory'); // outsider: only in her own server
let gid = '';
let general: any;
let voiceCh: any;
let aliceId = '';
let bobId = '';
let malloryId = '';
let secretMsg: any;
let attachmentUrl = '';
let dmWithBob: any;

const decodeJwt = (t: string) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());

beforeAll(async () => {
  server = await startServer(3212, DB, '/tmp/themoon-vitest-sec-uploads');

  aliceId = (await A.post('/api/auth/register', { username: 'alice', password: 'correct horse battery' })).body.user.id;
  const g = (await A.post('/api/guilds', { name: 'Moon Base' })).body;
  gid = g.guild.id;
  general = g.channels.find((c: any) => c.type === 'text');
  voiceCh = g.channels.find((c: any) => c.type === 'voice');
  const inv = (await A.post(`/api/guilds/${gid}/invites`, {})).body.code;
  bobId = (await B.post('/api/auth/register', { username: 'bob', password: 'password123', invite: inv })).body.user.id;

  // Mallory joins with an invite to a second server that Alice also made, then that server is irrelevant.
  const other = (await A.post('/api/guilds', { name: 'Lobby' })).body;
  const inv2 = (await A.post(`/api/guilds/${other.guild.id}/invites`, {})).body.code;
  malloryId = (await M.post('/api/auth/register', { username: 'mallory', password: 'password123', invite: inv2 })).body.user.id;

  secretMsg = (await A.post(`/api/channels/${general.id}/messages`, { content: 'the secret plan' })).body;
  const fd = new FormData();
  fd.append('payload_json', JSON.stringify({ content: 'file' }));
  fd.append('files', new Blob([Buffer.from('top secret notes')], { type: 'text/plain' }), 'notes.txt');
  const withFile = await A.req('POST', `/api/channels/${general.id}/messages`, fd);
  attachmentUrl = withFile.body.attachments[0].url;
  dmWithBob = (await A.post('/api/users/@me/channels', { recipientIds: [bobId] })).body;
  await A.post(`/api/channels/${dmWithBob.id}/messages`, { content: 'just between us' });
}, 30_000);

afterAll(() => {
  A.close();
  B.close();
  M.close();
  server?.kill('SIGTERM');
});

describe('logged out', () => {
  const anon = new Client('anon');
  it('gets 401 on every private API route', async () => {
    const routes: [string, string][] = [
      ['GET', '/api/users/@me'],
      ['GET', '/api/users/@me/sessions'],
      ['GET', `/api/channels/${general.id}/messages`],
      ['POST', `/api/channels/${general.id}/messages`],
      ['POST', '/api/guilds'],
      ['GET', '/api/admin/users'],
      ['POST', '/api/voice/token'],
      ['GET', '/api/gifs/trending'],
      ['POST', '/api/push/subscribe'],
    ];
    for (const [m, u] of routes) expect((await anon.req(m, u, m === 'GET' ? undefined : {})).status, `${m} ${u}`).toBe(401);
  });

  it("can't download uploaded files", async () => {
    expect((await anon.get(attachmentUrl)).status).toBe(401);
  });

  it("can't open a realtime connection", async () => {
    const s = ioc(BASE, { transports: ['websocket'], forceNew: true, reconnection: false });
    const err = await new Promise<string>((resolve) => {
      s.once('connect_error', (e) => resolve(e.message));
      s.once('ready', () => resolve('connected'));
    });
    s.close();
    expect(err).toBe('unauthorized');
  });

  it("can't use a made-up or tampered session cookie", async () => {
    const fake = new Client('fake');
    fake.cookie = 'tm_session=' + 'A'.repeat(43);
    expect((await fake.get('/api/users/@me')).status).toBe(401);
    fake.cookie = A.cookie + 'x';
    expect((await fake.get('/api/users/@me')).status).toBe(401);
  });

  it('gets the same answer for a wrong password and an unknown user', async () => {
    const a = await anon.post('/api/auth/login', { username: 'alice', password: 'nope-nope-nope' });
    const b = await anon.post('/api/auth/login', { username: 'nobody-here', password: 'nope-nope-nope' });
    expect(a.status).toBe(b.status);
    expect(a.body).toEqual(b.body);
  });

  it("can't use a made-up password reset link", async () => {
    expect((await anon.get('/api/auth/reset/' + 'x'.repeat(32))).status).toBe(404);
    expect((await anon.post('/api/auth/reset', { token: 'x'.repeat(32), password: 'new-password-123' })).status).toBe(404);
  });
});

describe('cross-site requests (CSRF)', () => {
  it('blocks a foreign or "null" Origin', async () => {
    for (const origin of ['https://evil.example', 'null', BASE + '.evil.example']) {
      expect((await A.post('/api/guilds', { name: 'x' }, { origin })).status, origin).toBe(403);
    }
  });
  it('blocks cross-site requests that send no Origin', async () => {
    expect((await A.post('/api/guilds', { name: 'x' }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  });
  it('sets the session cookie HttpOnly and SameSite', async () => {
    const r = await fetch(BASE + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'bob', password: 'password123' }),
    });
    const c = r.headers.getSetCookie().join(';');
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Lax/i);
  });
  it('refuses a realtime connection from another site', async () => {
    const s = ioc(BASE, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { cookie: A.cookie, origin: 'https://evil.example' } });
    const r = await new Promise<string>((resolve) => {
      s.once('connect_error', () => resolve('refused'));
      s.once('ready', () => resolve('connected'));
    });
    s.close();
    expect(r).toBe('refused');
  });
});

describe('an outsider (IDOR)', () => {
  it("can't read, search or post in a server she isn't in", async () => {
    expect((await M.get(`/api/channels/${general.id}/messages`)).status).toBe(404);
    expect((await M.get(`/api/channels/${general.id}/pins`)).status).toBe(404);
    expect((await M.get(`/api/channels/${general.id}/search?q=secret`)).status).toBe(404);
    expect((await M.post(`/api/channels/${general.id}/messages`, { content: 'hi' })).status).toBe(404);
    expect((await M.post(`/api/channels/${general.id}/ack`, { messageId: secretMsg.id })).status).toBe(404);
    expect((await M.put(`/api/channels/${general.id}/messages/${secretMsg.id}/reactions/${encodeURIComponent('👍')}`)).status).toBe(404);
    expect((await M.del(`/api/channels/${general.id}/messages/${secretMsg.id}`)).status).toBe(404);
  });

  it("can't read someone else's DMs", async () => {
    expect((await M.get(`/api/channels/${dmWithBob.id}/messages`)).status).toBe(404);
    expect((await M.put(`/api/channels/${dmWithBob.id}/recipients/${malloryId}`)).status).toBe(404);
  });

  it("can't download files from that server", async () => {
    expect((await M.get(attachmentUrl)).status).toBe(404);
  });

  it("can't manage that server", async () => {
    expect((await M.patch(`/api/guilds/${gid}`, { name: 'pwned' })).status).toBe(404);
    expect((await M.get(`/api/guilds/${gid}/invites`)).status).toBe(404);
    expect((await M.post(`/api/guilds/${gid}/invites`, {})).status).toBe(404);
    expect((await M.post(`/api/guilds/${gid}/roles`, {})).status).toBe(404);
    expect((await M.del(`/api/guilds/${gid}/members/${bobId}`)).status).toBe(404);
    expect((await M.patch(`/api/channels/${general.id}`, { name: 'pwned' })).status).toBe(404);
  });

  it("can't get a voice token for a channel she can't see", async () => {
    // Voice is "enabled" in tests (fake LiveKit), so the only thing stopping her is access.
    expect((await M.post('/api/voice/token', { channelId: voiceCh.id })).status).toBe(404);
    expect((await M.post('/api/voice/token', { channelId: dmWithBob.id })).status).toBe(404);
  });

  it("can't join voice or send typing over the realtime connection", async () => {
    await M.connect();
    const r = await new Promise<any>((resolve) => M.socket.emit('voice:join', { channelId: voiceCh.id }, resolve));
    expect(r.ok).toBe(false);
    await B.connect();
    M.socket.emit('typing', general.id);
    await new Promise((r) => setTimeout(r, 300));
    expect(B.events.find((e) => e.name === 'typing' && e.data.userId === malloryId)).toBeUndefined();
  });

  it("can't see profiles or DM people she shares nothing with", async () => {
    // Mallory and Bob share no server and aren't friends.
    expect((await M.get(`/api/users/${bobId}/profile`)).status).toBe(404);
    expect((await M.post('/api/users/@me/channels', { recipientIds: [bobId] })).status).toBe(403);
  });

  it("can't reach admin tools", async () => {
    expect((await M.get('/api/admin/users')).status).toBe(403);
    expect((await M.patch(`/api/admin/users/${malloryId}`, { isAdmin: true })).status).toBe(403);
    expect((await M.post(`/api/admin/users/${aliceId}/reset-link`)).status).toBe(403);
  });

  it("can't make herself admin through the profile (mass assignment)", async () => {
    await M.patch('/api/users/@me', { isAdmin: true, is_admin: true, username: 'alice', id: aliceId });
    const meRow = (await M.get('/api/users/@me')).body;
    expect(meRow.isAdmin).toBe(false);
    expect(meRow.username).toBe('mallory');
    expect(meRow.id).toBe(malloryId);
  });

  it("can't end someone else's session", async () => {
    const aliceSessions = (await A.get('/api/users/@me/sessions')).body;
    await M.del(`/api/users/@me/sessions/${aliceSessions[0].id}`);
    expect((await A.get('/api/users/@me')).status).toBe(200);
  });
});

describe('a plain member (privilege escalation)', () => {
  it("can't kick, ban or manage roles", async () => {
    expect((await B.del(`/api/guilds/${gid}/members/${aliceId}`)).status).toBe(403);
    expect((await B.put(`/api/guilds/${gid}/bans/${aliceId}`, {})).status).toBe(403);
    expect((await B.post(`/api/guilds/${gid}/roles`, { name: 'boss', permissions: 1 })).status).toBe(403);
    expect((await B.patch(`/api/guilds/${gid}/roles/${gid}`, { permissions: 1 })).status).toBe(403);
    expect((await B.post(`/api/guilds/${gid}/transfer`, { userId: bobId })).status).toBe(403);
    expect((await B.del(`/api/guilds/${gid}`)).status).toBe(403);
  });

  it("can't edit or delete other people's messages", async () => {
    expect((await B.patch(`/api/channels/${general.id}/messages/${secretMsg.id}`, { content: 'edited' })).status).toBe(403);
    expect((await B.del(`/api/channels/${general.id}/messages/${secretMsg.id}`)).status).toBe(403);
    expect((await B.put(`/api/channels/${general.id}/pins/${secretMsg.id}`)).status).toBe(403);
  });

  it("can't use a message id from another channel", async () => {
    const dmMsg = (await A.post(`/api/channels/${dmWithBob.id}/messages`, { content: 'dm' })).body;
    // Bob owns no permission to touch a guild message through the DM channel he can see.
    expect((await B.del(`/api/channels/${dmWithBob.id}/messages/${secretMsg.id}`)).status).toBe(404);
    expect((await B.put(`/api/channels/${dmWithBob.id}/pins/${secretMsg.id}`)).status).toBe(404);
    expect(dmMsg.id).toBeTruthy();
  });

  it("with Manage Roles, still can't hand out permissions he doesn't have or roles above his own", async () => {
    const mods = (await A.post(`/api/guilds/${gid}/roles`, { name: 'Mods', permissions: 1 << 2 })).body; // Manage Roles only
    const admins = (await A.post(`/api/guilds/${gid}/roles`, { name: 'Admins', permissions: 1 })).body; // Administrator
    await A.patch(`/api/guilds/${gid}/roles`, { order: [admins.id, mods.id] });
    expect((await A.patch(`/api/guilds/${gid}/members/${bobId}`, { roles: [mods.id] })).status).toBe(200);

    expect((await B.patch(`/api/guilds/${gid}/members/${bobId}`, { roles: [mods.id, admins.id] })).status).toBe(403);
    expect((await B.patch(`/api/guilds/${gid}/roles/${gid}`, { permissions: 1 })).status).toBe(403);
    expect((await B.post(`/api/guilds/${gid}/roles`, { name: 'sneaky', permissions: 1 })).status).toBe(403);
    expect((await B.patch(`/api/guilds/${gid}/roles/${mods.id}`, { permissions: (1 << 2) | 1 })).status).toBe(403);
    expect((await B.patch(`/api/guilds/${gid}/roles`, { order: [mods.id, admins.id] })).status).toBe(403);
    expect((await B.patch(`/api/guilds/${gid}/members/${aliceId}`, { roles: [] })).status).toBe(403);
    // clean up
    await A.patch(`/api/guilds/${gid}/members/${bobId}`, { roles: [] });
  });
});

describe('files and uploads', () => {
  it('rejects path tricks on /files', async () => {
    for (const p of [
      '/files/avatars/..%2f..%2f..%2fetc%2fpasswd',
      '/files/avatars/../../etc/passwd',
      '/files/..%2fattachments/x.webp',
      '/files/avatars/%2e%2e/%2e%2e/package.json',
      `/files/attachments/${general.id}/..%2f..%2f/x`,
    ]) {
      const r = await A.get(p);
      // fetch() folds plain "../" itself, so "/files/avatars/../../etc/passwd" arrives as "/etc/passwd",
      // which gets the website's page when the client is built. That's fine: no file leaks.
      const spaPage = r.status === 200 && String(r.headers.get('content-type')).includes('text/html');
      if (!spaPage) expect([400, 404], p).toContain(r.status);
      expect(r.raw).not.toMatch(/root:|"dependencies"/);
    }
  });

  it('refuses an SVG or HTML file as an avatar', async () => {
    for (const [type, body, name] of [
      ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'a.svg'],
      ['image/png', '<html><script>alert(1)</script></html>', 'a.png'],
    ]) {
      const fd = new FormData();
      fd.append('file', new Blob([Buffer.from(body)], { type }), name);
      expect((await B.req('POST', '/api/users/@me/avatar', fd)).status, name).toBe(400);
    }
  });

  it('serves uploads with a sandbox CSP and nosniff', async () => {
    const r = await A.get(attachmentUrl);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toMatch(/sandbox/);
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it("refuses a file sent to a channel she can't see", async () => {
    const fd = new FormData();
    fd.append('files', new Blob([Buffer.alloc(2 * 1024 * 1024)], { type: 'application/octet-stream' }), 'big.bin');
    const r = await M.req('POST', `/api/channels/${general.id}/messages`, fd);
    expect(r.status).toBe(404);
  });
});

describe('sessions and access that ends', () => {
  it('voice tokens are short-lived, so a kicked person can’t reconnect for hours', async () => {
    const r = await B.post('/api/voice/token', { channelId: voiceCh.id });
    expect(r.status).toBe(200);
    const { exp } = decodeJwt(r.body.token);
    expect(exp - Date.now() / 1000).toBeLessThanOrEqual(15 * 60);
  });

  it('a kicked member loses access straight away, files included', async () => {
    const fileOk = await B.get(attachmentUrl);
    expect(fileOk.status).toBe(200); // warms the access cache
    expect((await A.del(`/api/guilds/${gid}/members/${bobId}`)).status).toBe(200);
    expect((await B.get(`/api/channels/${general.id}/messages`)).status).toBe(404);
    expect((await B.get(attachmentUrl)).status).toBe(404);
    B.events.length = 0;
    await A.post(`/api/channels/${general.id}/messages`, { content: 'after the kick' });
    await new Promise((r) => setTimeout(r, 300));
    expect(B.events.find((e) => e.name === 'message:create' && e.data.content === 'after the kick')).toBeUndefined();
  });

  it('a banned member can’t come back with an invite', async () => {
    await A.put(`/api/guilds/${gid}/bans/${bobId}`, {});
    const inv = (await A.post(`/api/guilds/${gid}/invites`, {})).body.code;
    expect((await B.post(`/api/invites/${inv}`)).status).toBe(403);
  });

  it('logging out kills the session', async () => {
    const X = new Client('x');
    await X.post('/api/auth/login', { username: 'mallory', password: 'password123' });
    const cookie = X.cookie;
    expect((await X.post('/api/auth/logout')).status).toBe(200);
    X.cookie = cookie;
    expect((await X.get('/api/users/@me')).status).toBe(401);
  });

  it('a disabled account is logged out everywhere', async () => {
    expect((await A.patch(`/api/admin/users/${malloryId}`, { disabled: true })).status).toBe(200);
    expect((await M.get('/api/users/@me')).status).toBe(401);
    expect((await M.post('/api/auth/login', { username: 'mallory', password: 'password123' })).status).toBe(403);
  });
});
