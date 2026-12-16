// Blocking people, deleting your account, and DM calls surviving a server restart.
import type { ChildProcess } from 'node:child_process';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, launchServer, startServer } from './helpers';

const DB = (process.env.TEST_DATABASE_URL || 'postgres://themoon:themoon@127.0.0.1:5432/themoon_test').replace(/\/[^/]+$/, '/themoon_safety_test');
const UPLOADS = '/tmp/themoon-vitest-safety-uploads';
const PORT = 3215;
const LK_PORT = 3298;

let server: ChildProcess;
let fakeLivekit: http.Server;
const A = new Client('alice'); // admin, owns the space
const B = new Client('bob');
const C = new Client('carol');
const D = new Client('dave');
let gid = '';
let general: any;
let bobId = '';
let carolId = '';
let daveId = '';
let aliceId = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const env = () => ({ LIVEKIT_URL: `http://127.0.0.1:${LK_PORT}` });

function voiceJoin(c: Client, channelId: string, extra: Record<string, unknown> = {}): Promise<any> {
  return new Promise((resolve) => c.socket.emit('voice:join', { channelId, ...extra }, resolve));
}

beforeAll(async () => {
  fakeLivekit = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
  });
  await new Promise<void>((r) => fakeLivekit.listen(LK_PORT, '127.0.0.1', r));
  server = await startServer(PORT, DB, UPLOADS, env());
  aliceId = (await A.post('/api/auth/register', { username: 'alice', password: 'correct horse battery' })).body.user.id;
  const g = (await A.post('/api/guilds', { name: 'Moon Base' })).body;
  gid = g.guild.id;
  general = g.channels.find((c: any) => c.type === 'text');
  const inv = (await A.post(`/api/guilds/${gid}/invites`, {})).body.code;
  bobId = (await B.post('/api/auth/register', { username: 'bob', password: 'password123', invite: inv })).body.user.id;
  carolId = (await C.post('/api/auth/register', { username: 'carol', password: 'password123', invite: inv })).body.user.id;
  daveId = (await D.post('/api/auth/register', { username: 'dave', password: 'password123', invite: inv })).body.user.id;
  await Promise.all([A.connect(), B.connect(), C.connect(), D.connect()]);
}, 30_000);

afterAll(() => {
  for (const c of [A, B, C, D]) c.close();
  server?.kill('SIGTERM');
  fakeLivekit?.close();
});

describe('blocking', () => {
  let dm: any;

  it('blocking ends a friendship and shows up in the ready payload', async () => {
    expect((await B.post('/api/users/@me/relationships', { username: 'carol' })).status).toBe(200);
    expect((await C.put(`/api/users/@me/relationships/${bobId}`)).status).toBe(200);
    dm = (await B.post('/api/users/@me/channels', { recipientIds: [carolId] })).body;
    expect((await C.put(`/api/users/@me/blocks/${bobId}`)).status).toBe(200);
    await B.waitFor('relationship:remove', (d) => d.userId === carolId);
    await C.waitFor('block:update', (d) => d.userId === bobId && d.blocked === true);
    const fresh = new Client('carol2');
    fresh.cookie = C.cookie;
    const ready = await fresh.connect();
    fresh.close();
    expect(ready.blockedIds).toContain(bobId);
  });

  it('a blocked person cannot send friend requests, messages or calls', async () => {
    expect((await B.post('/api/users/@me/relationships', { username: 'carol' })).status).toBe(400);
    expect((await B.post(`/api/channels/${dm.id}/messages`, { content: 'hey' })).status).toBe(403);
    expect((await C.post(`/api/channels/${dm.id}/messages`, { content: 'hey' })).status).toBe(403);
    expect((await voiceJoin(B, dm.id)).ok).toBe(false);
    expect((await B.post('/api/users/@me/channels', { recipientIds: [carolId, daveId] })).status).toBe(403);
  });

  it('a blocked person does not ping you in a shared space', async () => {
    const before = C.events.length;
    expect((await B.post(`/api/channels/${general.id}/messages`, { content: `<@${carolId}> hi` })).status).toBe(201);
    await sleep(200);
    const ready = await (async () => {
      const f = new Client('carol3');
      f.cookie = C.cookie;
      const r = await f.connect();
      f.close();
      return r;
    })();
    const rs = ready.readStates.find((r: any) => r.channelId === general.id);
    expect(rs?.mentionCount ?? 0).toBe(0);
    expect(C.events.length).toBeGreaterThanOrEqual(before);
  });

  it('unblocking lets them talk again', async () => {
    expect((await C.del(`/api/users/@me/blocks/${bobId}`)).status).toBe(200);
    expect((await B.post(`/api/channels/${dm.id}/messages`, { content: 'hey again' })).status).toBe(201);
  });
});

describe('DM calls across a server restart', () => {
  it('coming back to a call after a restart does not ring again or post a second call message', async () => {
    const dm = (await A.post('/api/users/@me/channels', { recipientIds: [daveId] })).body;
    expect((await voiceJoin(A, dm.id)).ok).toBe(true);
    expect((await voiceJoin(D, dm.id)).ok).toBe(true);
    const callsBefore = (await A.get(`/api/channels/${dm.id}/messages`)).body.filter((m: any) => m.type === 'call');
    expect(callsBefore.length).toBe(1);

    // A release restarts the server: the call only lived in its memory.
    const exited = new Promise((r) => server.once('exit', r));
    server.kill('SIGTERM');
    await exited;
    server = await launchServer(PORT, DB, UPLOADS, env());
    A.close();
    D.close();
    await Promise.all([A.connect(), D.connect()]);
    A.events.length = 0; // only look at what happens after the restart
    D.events.length = 0;
    // Both apps announce they're still in the call (what voice.ts does after reconnecting).
    expect((await voiceJoin(A, dm.id, { rejoin: true })).ok).toBe(true);
    const upd = await D.waitFor('call:update', (c) => c.channelId === dm.id);
    expect(upd.ringing).toEqual([]);
    expect((await voiceJoin(D, dm.id, { rejoin: true })).ok).toBe(true);
    await sleep(200);
    const callsAfter = (await A.get(`/api/channels/${dm.id}/messages`)).body.filter((m: any) => m.type === 'call');
    expect(callsAfter.length).toBe(1);
    expect(D.events.some((e) => e.name === 'message:create' && e.data.type === 'call')).toBe(false);
  }, 30_000);
});

describe('deleting your account', () => {
  it('needs the right password and refuses while you own a space', async () => {
    expect((await D.post('/api/users/@me/delete', { password: 'wrong-password' })).status).toBe(400);
    const r = await A.post('/api/users/@me/delete', { password: 'correct horse battery' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('owns_guilds');
  });

  it('removes the person, their messages and their login', async () => {
    expect((await D.post(`/api/channels/${general.id}/messages`, { content: 'bye all' })).status).toBe(201);
    expect((await D.post('/api/users/@me/delete', { password: 'password123' })).status).toBe(200);
    const msgs = (await A.get(`/api/channels/${general.id}/messages`)).body;
    expect(msgs.some((m: any) => m.authorId === daveId)).toBe(false);
    const login = await new Client('x').post('/api/auth/login', { username: 'dave', password: 'password123' });
    expect(login.status).toBeGreaterThanOrEqual(400);
    expect((await D.get('/api/users/@me')).status).toBe(401);
    // The username is free again.
    const inv = (await A.post(`/api/guilds/${gid}/invites`, {})).body.code;
    const again = await new Client('y').post('/api/auth/register', { username: 'dave', password: 'password123', invite: inv });
    expect(again.status).toBe(201);
  });
});
