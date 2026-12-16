import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type {
  CallState,
  ClientToServerEvents,
  PresenceStatus,
  ServerToClientEvents,
  StatusSetting,
  VoiceState,
} from '../../shared/types';
import { Permissions, hasPermission } from '../../shared/types';
import { channelAccess } from './access';
import { blockedEither, blockersAmong } from './blocks';
import { parseCookies, resolveSession, SESSION_COOKIE } from './auth';
import { config } from './config';
import { one, q } from './db';
import { log } from './lib/log';
import { hit } from './lib/rateLimit';
import { isSnowflake, snowflake } from './lib/snowflake';
import { buildReady } from './ready';
import { pushToUsers } from './push';
import { loadMessage } from './serialize';

type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { userId: string; sessionHash: string }>;
type Sock = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { userId: string; sessionHash: string }>;
type EventName = keyof ServerToClientEvents;
type Args<E extends EventName> = Parameters<ServerToClientEvents[E]>;

let io: IO | null = null;

export const room = {
  user: (id: string) => `user:${id}`,
  guild: (id: string) => `guild:${id}`,
  session: (hash: string) => `session:${hash}`,
};

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return origin === config.publicOrigin || config.extraOrigins.includes(origin);
}

// ---------------------------------------------------------------- emit helpers

export function emitToRooms<E extends EventName>(rooms: string[], event: E, ...args: Args<E>) {
  if (!io || rooms.length === 0) return;
  (io.to([...new Set(rooms)]) as any).emit(event, ...args);
}

export function emitToGuild<E extends EventName>(guildId: string, event: E, ...args: Args<E>) {
  emitToRooms([room.guild(guildId)], event, ...args);
}

export function emitToUsers<E extends EventName>(userIds: string[], event: E, ...args: Args<E>) {
  emitToRooms(userIds.map(room.user), event, ...args);
}

/** Emit to everyone who can see a channel: the guild room, or each DM recipient. */
export function emitToChannel<E extends EventName>(
  channel: { guild_id?: string | null; guildId?: string | null },
  recipientIds: string[],
  event: E,
  ...args: Args<E>
) {
  const gid = channel.guild_id ?? channel.guildId;
  if (gid) emitToGuild(gid, event, ...args);
  else emitToUsers(recipientIds, event, ...args);
}

/** Rooms of everyone who should hear about a user's profile/presence changes. */
export async function audienceRooms(userId: string): Promise<string[]> {
  const rows = await q<{ k: string; id: string }>(
    `select 'g' as k, guild_id as id from guild_members where user_id = $1
     union select 'u', other_id from relationships where user_id = $1 and type = 'friend'
     union select 'u', cr2.user_id from channel_recipients cr1
       join channel_recipients cr2 on cr2.channel_id = cr1.channel_id where cr1.user_id = $1`,
    [userId],
  );
  const rooms = rows.map((r) => (r.k === 'g' ? room.guild(r.id) : room.user(r.id)));
  rooms.push(room.user(userId));
  return [...new Set(rooms)];
}

export async function emitToAudience<E extends EventName>(userId: string, event: E, ...args: Args<E>) {
  emitToRooms(await audienceRooms(userId), event, ...args);
}

export function joinGuildRoom(userId: string, guildId: string) {
  io?.in(room.user(userId)).socketsJoin(room.guild(guildId));
}

export function leaveGuildRoom(userId: string, guildId: string) {
  io?.in(room.user(userId)).socketsLeave(room.guild(guildId));
}

export function closeGuildRoom(guildId: string) {
  io?.in(room.guild(guildId)).socketsLeave(room.guild(guildId));
}

export function disconnectSession(sessionHash: string) {
  io?.in(room.session(sessionHash)).disconnectSockets(true);
}

export async function disconnectUserExcept(userId: string, keepSessionHash?: string) {
  if (!io) return;
  const sockets = await io.in(room.user(userId)).fetchSockets();
  for (const s of sockets) if (s.data.sessionHash !== keepSessionHash) s.disconnect(true);
}

// ---------------------------------------------------------------- presence

const userSockets = new Map<string, Set<string>>();
const idleSockets = new Set<string>();
const statusSetting = new Map<string, StatusSetting>();
const lastPresence = new Map<string, PresenceStatus>();
const offlineTimers = new Map<string, NodeJS.Timeout>();

export function presenceOf(userId: string): PresenceStatus {
  const socks = userSockets.get(userId);
  if (!socks || socks.size === 0) return 'offline';
  const setting = statusSetting.get(userId) ?? 'online';
  if (setting === 'invisible') return 'offline';
  if (setting === 'dnd') return 'dnd';
  if (setting === 'idle') return 'idle';
  for (const s of socks) if (!idleSockets.has(s)) return 'online';
  return 'idle';
}

/** Has at least one live connection (an open tab or the desktop app). */
export function isOnline(userId: string): boolean {
  return (userSockets.get(userId)?.size ?? 0) > 0;
}

export function presencesFor(userIds: Iterable<string>): Record<string, PresenceStatus> {
  const out: Record<string, PresenceStatus> = {};
  for (const id of userIds) out[id] = presenceOf(id);
  return out;
}

async function broadcastPresence(userId: string) {
  const p = presenceOf(userId);
  if (lastPresence.get(userId) === p) return;
  lastPresence.set(userId, p);
  await emitToAudience(userId, 'presence', { userId, status: p });
}

export function setStatusSetting(userId: string, status: StatusSetting) {
  statusSetting.set(userId, status);
  void broadcastPresence(userId).catch((e) => log.warn('presence broadcast failed', e));
}

// ---------------------------------------------------------------- voice states

interface InternalVoice extends VoiceState {
  socketId: string;
  /** DM calls: everyone in the conversation */
  recipientIds: string[] | null;
  /** Whether this person may turn on camera / screen share here */
  canVideo: boolean;
}

const voice = new Map<string, InternalVoice>();
const voiceRemoval = new Map<string, NodeJS.Timeout>();

function publicVoice(v: InternalVoice): VoiceState {
  return {
    userId: v.userId,
    channelId: v.channelId,
    guildId: v.guildId,
    selfMute: v.selfMute,
    selfDeaf: v.selfDeaf,
    selfVideo: v.selfVideo,
    selfStream: v.selfStream,
    joinedAt: v.joinedAt,
  };
}

function emitVoice<E extends EventName>(v: InternalVoice, event: E, ...args: Args<E>) {
  if (v.guildId) emitToGuild(v.guildId, event, ...args);
  else emitToUsers(v.recipientIds ?? [v.userId], event, ...args);
}

export function voiceStatesFor(guildIds: Set<string>, channelIds: Set<string>): VoiceState[] {
  const out: VoiceState[] = [];
  for (const v of voice.values()) {
    if ((v.guildId && guildIds.has(v.guildId)) || channelIds.has(v.channelId)) out.push(publicVoice(v));
  }
  return out;
}

export function voiceStateOf(userId: string): VoiceState | null {
  const v = voice.get(userId);
  return v ? publicVoice(v) : null;
}

export function usersInVoiceChannel(channelId: string): string[] {
  return [...voice.values()].filter((v) => v.channelId === channelId).map((v) => v.userId);
}

/** Remove a user's voice state now (and tell their client to hang up if forceLeave). */
export async function dropVoice(userId: string, opts: { forceLeave?: string; onlyChannelId?: string; onlyGuildId?: string } = {}) {
  const v = voice.get(userId);
  if (!v) return;
  if (opts.onlyChannelId && v.channelId !== opts.onlyChannelId) return;
  if (opts.onlyGuildId && v.guildId !== opts.onlyGuildId) return;
  clearTimeout(voiceRemoval.get(userId));
  voiceRemoval.delete(userId);
  voice.delete(userId);
  if (opts.forceLeave && io) io.to(v.socketId).emit('voice:force-leave', { reason: opts.forceLeave });
  emitVoice(v, 'voice:remove', { userId, channelId: v.channelId });
  if (!v.guildId) await callMaybeEnd(v.channelId);
}

/** Everyone in voice channels of a guild that's being deleted, or a channel being deleted. */
export async function dropVoiceForChannel(channelId: string, reason: string) {
  for (const v of [...voice.values()]) if (v.channelId === channelId) await dropVoice(v.userId, { forceLeave: reason });
}

// ---------------------------------------------------------------- DM calls

interface InternalCall extends CallState {
  recipientIds: string[];
  participants: Set<string>;
  ringTimer?: NodeJS.Timeout;
}

const calls = new Map<string, InternalCall>();
const RING_MS = 45_000;

function publicCall(c: InternalCall): CallState {
  return { channelId: c.channelId, ringing: c.ringing, startedBy: c.startedBy, startedAt: c.startedAt, messageId: c.messageId };
}

export function callsFor(channelIds: Set<string>): CallState[] {
  return [...calls.values()].filter((c) => channelIds.has(c.channelId)).map(publicCall);
}

function startRing(call: InternalCall) {
  clearTimeout(call.ringTimer);
  call.ringTimer = setTimeout(() => {
    if (calls.get(call.channelId) !== call) return;
    call.ringing = [];
    emitToUsers(call.recipientIds, 'call:update', publicCall(call));
  }, RING_MS);
}

/**
 * Calls live in memory, so a server restart (every release) forgets them. When someone comes back
 * to a call that was going on, pick it up again from its "call" message instead of starting a new
 * one: no second call message, and nobody's phone rings again.
 */
async function resumeCall(v: InternalVoice): Promise<InternalCall | null> {
  const row = await one<{ id: string; author_id: string; created_at: Date; meta: any }>(
    `select id, author_id, created_at, meta from messages
      where channel_id = $1 and type = 'call' and meta->>'endedAt' is null and created_at > now() - interval '1 day'
      order by id desc limit 1`,
    [v.channelId],
  );
  if (!row) return null;
  const before: string[] = Array.isArray(row.meta?.participants) ? row.meta.participants.filter((x: unknown) => typeof x === 'string') : [];
  const call: InternalCall = {
    channelId: v.channelId,
    ringing: [],
    startedBy: row.author_id,
    startedAt: row.created_at.toISOString(),
    messageId: row.id,
    recipientIds: v.recipientIds ?? [],
    participants: new Set([...before, v.userId, ...usersInVoiceChannel(v.channelId)]),
  };
  calls.set(v.channelId, call);
  return call;
}

/**
 * After a restart, call messages whose call nobody came back to would say "ongoing" forever.
 * Run a little while after startup (once people had time to reconnect) to mark them ended.
 */
export async function endForgottenCalls() {
  const rows = await q<{ id: string; channel_id: string; meta: any }>(
    `select id, channel_id, meta from messages where type = 'call' and meta->>'endedAt' is null`,
  );
  for (const r of rows) {
    if (calls.get(r.channel_id)?.messageId === r.id) continue;
    await q('update messages set meta = $2 where id = $1', [
      r.id,
      JSON.stringify({ participants: Array.isArray(r.meta?.participants) ? r.meta.participants : [], endedAt: new Date().toISOString() }),
    ]);
    const msg = await loadMessage(r.id, null).catch(() => null);
    const rec = await q<{ user_id: string }>('select user_id from channel_recipients where channel_id = $1', [r.channel_id]);
    if (msg) emitToUsers(rec.map((x) => x.user_id), 'message:update', msg);
  }
}

async function callJoin(v: InternalVoice, rejoin = false) {
  const recipients = v.recipientIds ?? [];
  let call = calls.get(v.channelId) ?? (rejoin ? await resumeCall(v) : null);
  if (!call) {
    // Start a new call: drop a "call" system message into the DM.
    const messageId = snowflake();
    const startedAt = new Date().toISOString();
    await q(
      `insert into messages (id, channel_id, author_id, type, content, meta) values ($1, $2, $3, 'call', '', $4)`,
      [messageId, v.channelId, v.userId, JSON.stringify({ participants: [v.userId], endedAt: null })],
    );
    await q('update channels set last_message_id = $2 where id = $1', [v.channelId, messageId]);
    await q('update channel_recipients set hidden = false where channel_id = $1', [v.channelId]);
    // counts as an unread DM for the people being called
    await q(
      `insert into read_states (user_id, channel_id, last_read_id, mention_count)
         select user_id, $1, 0, 1 from channel_recipients where channel_id = $1 and user_id <> $2
       on conflict (user_id, channel_id) do update set mention_count = read_states.mention_count + 1`,
      [v.channelId, v.userId],
    );
    await q(
      `insert into read_states (user_id, channel_id, last_read_id) values ($1, $2, $3)
       on conflict (user_id, channel_id) do update set last_read_id = greatest(read_states.last_read_id, $3)`,
      [v.userId, v.channelId, messageId],
    );
    const blockers = await blockersAmong(v.userId, recipients);
    call = {
      channelId: v.channelId,
      ringing: recipients.filter((id) => id !== v.userId && !blockers.has(id) && !usersInVoiceChannel(v.channelId).includes(id)),
      startedBy: v.userId,
      startedAt,
      messageId,
      recipientIds: recipients,
      participants: new Set([v.userId, ...usersInVoiceChannel(v.channelId)]),
    };
    calls.set(v.channelId, call);
    const msg = await loadMessage(messageId, null);
    if (msg) emitToUsers(recipients, 'message:create', msg);
    startRing(call);
    void pushCall(call, v.userId).catch((e) => log.warn('call push failed', e));
  } else {
    call.participants.add(v.userId);
    call.ringing = call.ringing.filter((id) => id !== v.userId);
  }
  emitToUsers(call.recipientIds, 'call:update', publicCall(call));
}

/** Ring people's phones too if they don't have TheMoon open. */
async function pushCall(call: InternalCall, callerId: string) {
  if (!call.ringing.length) return;
  const caller = await one<{ username: string; display_name: string | null }>('select username, display_name from users where id = $1', [callerId]);
  await pushToUsers(call.ringing, {
    title: `${caller?.display_name || caller?.username || 'Someone'} is calling you`,
    body: 'Tap to open TheMoon and join the call.',
    url: `/channels/@me/${call.channelId}`,
    tag: `call${call.channelId}`,
    urgent: true,
  });
}

async function callMaybeEnd(channelId: string) {
  const call = calls.get(channelId);
  if (!call) return;
  if (usersInVoiceChannel(channelId).length > 0) return;
  clearTimeout(call.ringTimer);
  calls.delete(channelId);
  await q('update messages set meta = $2 where id = $1', [
    call.messageId,
    JSON.stringify({ participants: [...call.participants], endedAt: new Date().toISOString() }),
  ]).catch((e) => log.warn('call end update failed', e));
  const msg = await loadMessage(call.messageId, null).catch(() => null);
  if (msg) emitToUsers(call.recipientIds, 'message:update', msg);
  emitToUsers(call.recipientIds, 'call:delete', { channelId });
}

// ---------------------------------------------------------------- socket handlers

const bool = (v: unknown) => v === true;

async function handleVoiceJoin(socket: Sock, p: any, ack: (r: { ok: boolean; error?: string }) => void) {
  const reply = typeof ack === 'function' ? ack : () => {};
  const userId = socket.data.userId;
  if (!config.livekit.enabled) return reply({ ok: false, error: 'Voice is not set up on this server yet.' });
  if (!p || !isSnowflake(p.channelId)) return reply({ ok: false, error: 'Bad request.' });
  let access;
  try {
    access = await channelAccess(p.channelId, userId);
  } catch {
    return reply({ ok: false, error: 'Channel not found.' });
  }
  if (!access.isDm && access.channel.type !== 'voice') return reply({ ok: false, error: "That isn't a voice channel." });
  if (!hasPermission(access.perms, Permissions.CONNECT)) return reply({ ok: false, error: "You can't join this voice channel." });
  if (access.channel.type === 'dm') {
    const other = access.recipientIds.find((id) => id !== userId);
    if (other && (await blockedEither(userId, other))) return reply({ ok: false, error: "You can't call this person." });
  }
  // Starting a call rings everyone (and their phones), so don't let anyone start them nonstop.
  if (access.isDm && !calls.has(p.channelId) && p.rejoin !== true && !hit('call-start', userId, 5, 60_000)) {
    return reply({ ok: false, error: "You're starting calls too fast. Wait a minute and try again." });
  }

  clearTimeout(voiceRemoval.get(userId));
  voiceRemoval.delete(userId);

  const prev = voice.get(userId);
  if (prev && prev.socketId !== socket.id && io) {
    io.to(prev.socketId).emit('voice:force-leave', { reason: 'You joined voice from another device or tab.' });
  }
  if (prev && prev.channelId !== p.channelId) {
    voice.delete(userId);
    emitVoice(prev, 'voice:remove', { userId, channelId: prev.channelId });
    if (!prev.guildId) await callMaybeEnd(prev.channelId);
  }

  const v: InternalVoice = {
    userId,
    channelId: p.channelId,
    guildId: access.channel.guild_id ?? null,
    selfMute: bool(p.selfMute),
    selfDeaf: bool(p.selfDeaf),
    selfVideo: bool(p.selfVideo) && hasPermission(access.perms, Permissions.VIDEO),
    selfStream: bool(p.selfStream) && hasPermission(access.perms, Permissions.VIDEO),
    joinedAt: prev && prev.channelId === p.channelId ? prev.joinedAt : new Date().toISOString(),
    socketId: socket.id,
    recipientIds: access.isDm ? access.recipientIds : null,
    canVideo: hasPermission(access.perms, Permissions.VIDEO),
  };
  voice.set(userId, v);
  emitVoice(v, 'voice:state', publicVoice(v));
  if (access.isDm) await callJoin(v, p.rejoin === true);
  reply({ ok: true });
}

function handleVoiceUpdate(socket: Sock, p: any) {
  const v = voice.get(socket.data.userId);
  if (!v || v.socketId !== socket.id || !p) return;
  v.selfMute = bool(p.selfMute);
  v.selfDeaf = bool(p.selfDeaf);
  v.selfVideo = bool(p.selfVideo) && v.canVideo;
  v.selfStream = bool(p.selfStream) && v.canVideo;
  emitVoice(v, 'voice:state', publicVoice(v));
}

async function handleTyping(socket: Sock, channelId: unknown) {
  if (!isSnowflake(channelId)) return;
  const userId = socket.data.userId;
  if (!hit('typing', `${socket.id}:${channelId}`, 4, 5000)) return;
  try {
    const access = await channelAccess(channelId, userId);
    if (!hasPermission(access.perms, Permissions.SEND_MESSAGES)) return;
    const payload = { channelId, userId };
    if (access.channel.guild_id) socket.to(room.guild(access.channel.guild_id)).emit('typing', payload);
    else socket.to(access.recipientIds.map(room.user)).emit('typing', payload);
  } catch {
    /* no access */
  }
}

async function handleCallRing(socket: Sock, channelId: unknown) {
  if (!isSnowflake(channelId)) return;
  const call = calls.get(channelId);
  const userId = socket.data.userId;
  if (!call || !call.recipientIds.includes(userId)) return;
  if (!usersInVoiceChannel(channelId).includes(userId)) return;
  if (!hit('ring', userId, 5, 60_000)) return;
  const inCall = new Set(usersInVoiceChannel(channelId));
  const blockers = await blockersAmong(userId, call.recipientIds);
  call.ringing = call.recipientIds.filter((id) => !inCall.has(id) && !blockers.has(id));
  startRing(call);
  emitToUsers(call.recipientIds, 'call:update', publicCall(call));
}

function handleCallDecline(socket: Sock, channelId: unknown) {
  if (!isSnowflake(channelId)) return;
  const call = calls.get(channelId);
  const userId = socket.data.userId;
  if (!call || !call.ringing.includes(userId)) return;
  call.ringing = call.ringing.filter((id) => id !== userId);
  emitToUsers(call.recipientIds, 'call:update', publicCall(call));
}

async function onConnection(socket: Sock) {
  const userId = socket.data.userId;

  // Register presence + handlers synchronously so a fast disconnect can't leave a stale socket behind.
  let set = userSockets.get(userId);
  if (!set) userSockets.set(userId, (set = new Set()));
  set.add(socket.id);
  clearTimeout(offlineTimers.get(userId));
  offlineTimers.delete(userId);

  socket.on('typing', (cid) => void handleTyping(socket, cid));
  socket.on('voice:join', (p, ack) => void handleVoiceJoin(socket, p, ack).catch((e) => log.warn('voice:join', e)));
  socket.on('voice:update', (p) => handleVoiceUpdate(socket, p));
  socket.on('voice:leave', () => {
    const v = voice.get(userId);
    if (v && v.socketId === socket.id) void dropVoice(userId);
  });
  socket.on('call:ring', (cid) => void handleCallRing(socket, cid));
  socket.on('call:decline', (cid) => handleCallDecline(socket, cid));
  socket.on('presence:idle', (idle) => {
    if (idle === true) idleSockets.add(socket.id);
    else idleSockets.delete(socket.id);
    void broadcastPresence(userId).catch(() => {});
  });
  socket.on('disconnect', () => {
    idleSockets.delete(socket.id);
    const s = userSockets.get(userId);
    s?.delete(socket.id);
    if (!s || s.size === 0) {
      userSockets.delete(userId);
      clearTimeout(offlineTimers.get(userId));
      offlineTimers.set(
        userId,
        setTimeout(() => {
          offlineTimers.delete(userId);
          void broadcastPresence(userId).catch(() => {});
        }, 5000),
      );
    } else {
      void broadcastPresence(userId).catch(() => {});
    }
    // Give a dropped connection a few seconds to come back before removing them from voice.
    const v = voice.get(userId);
    if (v && v.socketId === socket.id) {
      clearTimeout(voiceRemoval.get(userId));
      voiceRemoval.set(
        userId,
        setTimeout(() => {
          voiceRemoval.delete(userId);
          const cur = voice.get(userId);
          if (cur && cur.socketId === socket.id) void dropVoice(userId);
        }, 15_000),
      );
    }
  });

  socket.join(room.user(userId));
  socket.join(room.session(socket.data.sessionHash));
  try {
    const guildRows = await q('select guild_id from guild_members where user_id = $1', [userId]);
    for (const g of guildRows) socket.join(room.guild(g.guild_id));
    const status = await one<{ status: StatusSetting }>('select status from users where id = $1', [userId]);
    statusSetting.set(userId, status?.status ?? 'online');
    if (socket.disconnected) return;
    const ready = await buildReady(userId);
    socket.emit('ready', ready);
  } catch (err) {
    log.error('failed to build ready payload', err);
    socket.disconnect(true);
    return;
  }
  await broadcastPresence(userId);
}

export function initRealtime(server: HttpServer): IO {
  io = new Server(server, {
    path: '/socket.io',
    serveClient: false,
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    allowRequest: (req, cb) => {
      cb(null, isAllowedOrigin(req.headers.origin));
    },
    cors: config.extraOrigins.length ? { origin: [config.publicOrigin, ...config.extraOrigins], credentials: true } : undefined,
  });

  io.use(async (socket, next) => {
    try {
      const token = parseCookies(socket.handshake.headers.cookie)[SESSION_COOKIE];
      const s = await resolveSession(token);
      if (!s) return next(new Error('unauthorized'));
      socket.data.userId = s.userId;
      socket.data.sessionHash = s.tokenHash;
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  io.on('connection', (socket) => {
    onConnection(socket).catch((err) => {
      log.error('socket connection error', err);
      socket.disconnect(true);
    });
  });
  return io;
}
