// Roles, timeouts and space history: the safety holes found in the Dec 2026 review stay closed.
import type { ChildProcess } from 'node:child_process';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Permissions } from '../../shared/types';
import { Client, startServer } from './helpers';

const DB = (process.env.TEST_DATABASE_URL || 'postgres://themoon:themoon@127.0.0.1:5432/themoon_test').replace(/\/[^/]+$/, '/themoon_moderation_test');
const UPLOADS = '/tmp/themoon-vitest-moderation-uploads';
const PORT = 3216;
const LK_PORT = 3297;

let server: ChildProcess;
let fakeLivekit: http.Server;
/** What the server asked the (fake) voice server to do. */
const lkCalls: { path: string; body: any }[] = [];
const A = new Client('alice'); // owns the space
const B = new Client('bob'); // gets the Mod role
const C = new Client('carol'); // a regular member
let gid = '';
let general: any;
let room: any;
let bobId = '';
let carolId = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function voiceJoin(c: Client, channelId: string): Promise<any> {
  return new Promise((resolve) => c.socket.emit('voice:join', { channelId }, resolve));
}

beforeAll(async () => {
  fakeLivekit = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      let body: any = null;
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
      lkCalls.push({ path: req.url ?? '', body });
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
  });
  await new Promise<void>((r) => fakeLivekit.listen(LK_PORT, '127.0.0.1', r));
  server = await startServer(PORT, DB, UPLOADS, { LIVEKIT_URL: `http://127.0.0.1:${LK_PORT}` });
  await A.post('/api/auth/register', { username: 'alice', password: 'correct horse battery' });
  const g = (await A.post('/api/guilds', { name: 'Moon Base' })).body;
  gid = g.guild.id;
  general = g.channels.find((c: any) => c.type === 'text');
  room = g.channels.find((c: any) => c.type === 'voice');
  const inv = (await A.post(`/api/guilds/${gid}/invites`, {})).body.code;
  bobId = (await B.post('/api/auth/register', { username: 'bob', password: 'password123', invite: inv })).body.user.id;
  carolId = (await C.post('/api/auth/register', { username: 'carol', password: 'password123', invite: inv })).body.user.id;
  await Promise.all([A.connect(), B.connect(), C.connect()]);
}, 30_000);

afterAll(() => {
  for (const c of [A, B, C]) c.close();
  server?.kill('SIGTERM');
  fakeLivekit?.close();
});

describe('roles', () => {
  let modId = '';
  let adminId = '';

  it('new spaces do not let everyone ping @everyone', async () => {
    const everyone = await findDefaultRole();
    expect(everyone.permissions & Permissions.MENTION_EVERYONE).toBe(0);
    const r = await C.post(`/api/channels/${general.id}/messages`, { content: '@everyone hi' });
    expect(r.status).toBe(201);
    expect(r.body.mentionEveryone).toBe(false);
  });

  it("a mod can't give themselves a lower role that holds powers they don't have", async () => {
    // Made in this order, "Admin" ends up BELOW "Mod" (new roles start at the bottom).
    modId = (await A.post(`/api/guilds/${gid}/roles`, { name: 'Mod', permissions: Permissions.MANAGE_ROLES | Permissions.KICK_MEMBERS })).body.id;
    adminId = (await A.post(`/api/guilds/${gid}/roles`, { name: 'Admin', permissions: Permissions.ADMINISTRATOR })).body.id;
    expect((await A.patch(`/api/guilds/${gid}/members/${bobId}`, { roles: [modId] })).status).toBe(200);
    const self = await B.patch(`/api/guilds/${gid}/members/${bobId}`, { roles: [modId, adminId] });
    expect(self.status).toBe(403);
    const other = await B.patch(`/api/guilds/${gid}/members/${carolId}`, { roles: [adminId] });
    expect(other.status).toBe(403);
  });

  it('a refused role change leaves the nickname alone', async () => {
    const r = await B.patch(`/api/guilds/${gid}/members/${bobId}`, { nickname: 'sneaky', roles: [modId, adminId] });
    expect(r.status).toBe(403);
    // Re-read Bob with an empty update: the nickname must not have been saved.
    const again = await B.patch(`/api/guilds/${gid}/members/${bobId}`, {});
    expect(again.body.nickname).toBeNull();
  });

  it('taking Speak away mid-call is sent to the voice server right away', async () => {
    expect((await voiceJoin(C, room.id)).ok).toBe(true);
    await sleep(300); // let the check that runs right after joining finish first
    lkCalls.length = 0;
    // Turn off Speak for everyone in the space.
    const defaultRole = await findDefaultRole();
    const res = await A.patch(`/api/guilds/${gid}/roles/${defaultRole.id}`, {
      permissions: defaultRole.permissions & ~Permissions.SPEAK,
    });
    expect(res.status).toBe(200);
    const state = await C.waitFor('voice:state', (v) => v.userId === carolId && v.selfMute === true);
    expect(state.selfMute).toBe(true);
    for (let i = 0; i < 40 && !lkCalls.some((c) => c.path.includes('UpdateParticipant')); i++) await sleep(50);
    const call = lkCalls.find((c) => c.path.includes('UpdateParticipant'));
    expect(call).toBeTruthy();
    expect(call!.body.identity).toBe(carolId);
    // The mic is gone; the camera is still allowed.
    const sources = JSON.stringify(call!.body.permission.canPublishSources);
    expect(sources).not.toMatch(/MICROPHONE|\b2\b/);
    expect(sources).toMatch(/CAMERA|\b1\b/);
    // Put it back for the next tests.
    await A.patch(`/api/guilds/${gid}/roles/${defaultRole.id}`, { permissions: defaultRole.permissions });
    C.socket.emit('voice:leave');
  });
});

async function findDefaultRole(): Promise<{ id: string; permissions: number }> {
  const c = new Client('peek');
  c.cookie = A.cookie;
  await c.connect();
  const ready = c.events.find((e) => e.name === 'ready')?.data;
  c.close();
  const g = (ready?.guilds ?? []).find((x: any) => x.guild.id === gid);
  return g.roles.find((r: any) => r.isDefault);
}

describe('timeouts', () => {
  it('a timed-out member can read but not post, react or talk', async () => {
    const msg = (await A.post(`/api/channels/${general.id}/messages`, { content: 'hello' })).body;
    const r = await A.put(`/api/guilds/${gid}/members/${carolId}/timeout`, { minutes: 5, reason: 'cool off' });
    expect(r.status).toBe(200);
    expect(r.body.timeoutUntil).toBeTruthy();
    expect((await C.post(`/api/channels/${general.id}/messages`, { content: 'nope' })).status).toBe(403);
    expect((await C.put(`/api/channels/${general.id}/messages/${msg.id}/reactions/${encodeURIComponent('👍')}`)).status).toBe(403);
    expect((await C.get(`/api/channels/${general.id}/messages`)).status).toBe(200);
    // Joining a room still works (to listen), but the token can't publish anything.
    const tok = await C.post('/api/voice/token', { channelId: room.id });
    expect(tok.status).toBe(200);
    const grant = JSON.parse(Buffer.from(tok.body.token.split('.')[1], 'base64url').toString()).video;
    expect(grant.canPublish).toBe(false);
  });

  it("only people above them can time someone out, and admins can't be", async () => {
    expect((await C.put(`/api/guilds/${gid}/members/${bobId}/timeout`, { minutes: 5 })).status).toBe(403);
    expect((await B.put(`/api/guilds/${gid}/members/${bobId}/timeout`, { minutes: 5 })).status).toBe(400);
  });

  it('a timed-out mod loses their mod powers too', async () => {
    expect((await A.put(`/api/guilds/${gid}/members/${bobId}/timeout`, { minutes: 5 })).status).toBe(200);
    expect((await B.del(`/api/guilds/${gid}/members/${carolId}/timeout`)).status).toBe(403);
    expect((await B.put(`/api/guilds/${gid}/members/${carolId}/timeout`, { minutes: 5 })).status).toBe(403);
    expect((await A.del(`/api/guilds/${gid}/members/${bobId}/timeout`)).status).toBe(200);
  });

  it('leaving and coming back keeps the timeout', async () => {
    expect((await C.del(`/api/guilds/${gid}/members/@me`)).status).toBe(200);
    const inv = (await A.post(`/api/guilds/${gid}/invites`, {})).body.code;
    expect((await C.post(`/api/invites/${inv}`)).status).toBeLessThan(300);
    expect((await C.post(`/api/channels/${general.id}/messages`, { content: 'sneaky' })).status).toBe(403);
  });

  it('ending a timeout gives everything back', async () => {
    const r = await A.del(`/api/guilds/${gid}/members/${carolId}/timeout`);
    expect(r.status).toBe(200);
    expect(r.body.timeoutUntil).toBeNull();
    expect((await C.post(`/api/channels/${general.id}/messages`, { content: 'back' })).status).toBe(201);
  });
});

describe('invites', () => {
  it('people who make invites see only their own; managers see all', async () => {
    await C.post(`/api/guilds/${gid}/invites`, {});
    const mine = await C.get(`/api/guilds/${gid}/invites`);
    expect(mine.status).toBe(200);
    expect(mine.body.length).toBe(1);
    expect(mine.body.every((i: any) => i.inviterId === carolId)).toBe(true);
    const all = await A.get(`/api/guilds/${gid}/invites`);
    expect(all.body.length).toBeGreaterThan(1);
  });
});

describe('history', () => {
  it('records who did what, in order, and only mods can read it', async () => {
    expect((await C.get(`/api/guilds/${gid}/history`)).status).toBe(403);
    const r = await A.get(`/api/guilds/${gid}/history`);
    expect(r.status).toBe(200);
    const actions = r.body.entries.map((e: any) => e.action);
    expect(actions).toContain('member.timeout');
    expect(actions).toContain('member.timeout_end');
    expect(actions).toContain('member.roles');
    expect(actions).toContain('role.create');
    expect(actions).toContain('role.update');
    const t = r.body.entries.find((e: any) => e.action === 'member.timeout' && e.targetUserId === carolId);
    expect(t.details.reason).toBe('cool off');
    expect(t.targetUserId).toBe(carolId);
    expect(r.body.users.some((u: any) => u.id === carolId)).toBe(true);
    // Newest first
    const ids = r.body.entries.map((e: any) => BigInt(e.id));
    expect([...ids].sort((a, b) => (a > b ? -1 : 1))).toEqual(ids);
    // Bob has Kick people, so he can read it too.
    expect((await B.get(`/api/guilds/${gid}/history?kind=member`)).body.entries.every((e: any) => e.action.startsWith('member.'))).toBe(true);
  });

  it('a ban keeps its reason and can delete recent messages', async () => {
    await C.post(`/api/channels/${general.id}/messages`, { content: 'spam' });
    const r = await A.put(`/api/guilds/${gid}/bans/${carolId}`, { reason: 'spam', deleteMessageHours: 1 });
    expect(r.status).toBe(200);
    const msgs = (await A.get(`/api/channels/${general.id}/messages`)).body;
    expect(msgs.some((m: any) => m.authorId === carolId)).toBe(false);
    const h = (await A.get(`/api/guilds/${gid}/history?kind=member`)).body.entries[0];
    expect(h.action).toBe('member.ban');
    expect(h.details).toMatchObject({ reason: 'spam', deletedHours: 1 });
  });
});
