import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type {
  Activity,
  CallState,
  ClientToServerEvents,
  PresenceStatus,
  ServerToClientEvents,
  StatusSetting,
  VoiceState,
  WatchSession,
} from '../../shared/types';
import { Limits, Permissions, hasPermission } from '../../shared/types';
import { channelAccess, guildAccess } from './access';
import { blockedEither, blockedEitherWay, blockersAmong } from './blocks';
import { parseCookies, resolveSession, SESSION_COOKIE } from './auth';
import { config } from './config';
import { one, q } from './db';
import { log } from './lib/log';
import { hit } from './lib/rateLimit';
import { removeFromVoiceRoom, updateVoicePermissions } from './livekit';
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

/**
 * Sent just before the server closes a connection because its session is over (logged out, signed
 * out everywhere, password changed, account disabled). The client must not reconnect after it.
 * Not in ServerToClientEvents yet, hence the cast.
 */
export const SESSION_ENDED = 'session:ended';

export function disconnectSession(sessionHash: string) {
  if (!io) return;
  const r = io.in(room.session(sessionHash));
  (r as any).emit(SESSION_ENDED, { reason: 'logged_out' });
  r.disconnectSockets(true);
}

export async function disconnectUserExcept(userId: string, keepSessionHash?: string) {
  if (!io) return;
  const sockets = await io.in(room.user(userId)).fetchSockets();
  for (const s of sockets) {
    if (s.data.sessionHash === keepSessionHash) continue;
    (s as any).emit(SESSION_ENDED, { reason: 'logged_out' });
    s.disconnect(true);
  }
}

// ---------------------------------------------------------------- presence

const userSockets = new Map<string, Set<string>>();
const idleSockets = new Set<string>();
/** Connections whose window is hidden: they still count as online, but their phone gets notified. */
const hiddenSockets = new Set<string>();
const statusSetting = new Map<string, StatusSetting>();
const lastPresence = new Map<string, PresenceStatus>();
const offlineTimers = new Map<string, NodeJS.Timeout>();

export function presenceOf(userId: string): PresenceStatus {
  const socks = userSockets.get(userId);
  // Just dropped (a reload, a blip): they're still shown as before for a few seconds. Saying "offline"
  // here told anyone loading the page then that they were offline, and nothing ever corrected it.
  if (!socks || socks.size === 0) return offlineTimers.has(userId) ? (lastPresence.get(userId) ?? 'offline') : 'offline';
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

/**
 * Actually using TheMoon right now: at least one connection that isn't idle. A desktop app sitting
 * in the tray counts as not active, so their phone still gets notifications.
 */
export function isActive(userId: string): boolean {
  const socks = userSockets.get(userId);
  if (!socks) return false;
  for (const s of socks) if (!idleSockets.has(s) && !hiddenSockets.has(s)) return true;
  return false;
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
  // Invisible hides what you're playing too; coming back shows it again.
  void broadcastActivity(userId).catch((e) => log.warn('activity broadcast failed', e));
}

// ---------------------------------------------------------------- activity (what someone is playing)

// Only in memory: what each person's devices last said they're playing, one entry per connection
// (the newest wins). Gone when that connection closes. Hidden while they look offline (invisible),
// and never shown to anyone they blocked or who blocked them.
const activities = new Map<string, Map<string, { activity: Activity; at: number }>>();
const lastActivity = new Map<string, string>();

export function activityOf(userId: string): Activity | null {
  if (presenceOf(userId) === 'offline') return null;
  let best: { activity: Activity; at: number } | null = null;
  for (const e of activities.get(userId)?.values() ?? []) if (!best || e.at > best.at) best = e;
  return best?.activity ?? null;
}

/** What these people are playing, as `viewerId` may see it. */
export async function activitiesFor(viewerId: string, userIds: Iterable<string>): Promise<Record<string, Activity>> {
  const out: Record<string, Activity> = {};
  for (const id of userIds) {
    const a = activityOf(id);
    if (a) out[id] = a;
  }
  if (Object.keys(out).length) for (const id of await blockedEitherWay(viewerId)) delete out[id];
  return out;
}

async function broadcastActivity(userId: string) {
  const a = activityOf(userId);
  const key = a ? JSON.stringify(a) : '';
  if ((lastActivity.get(userId) ?? '') === key) return;
  if (key) lastActivity.set(userId, key);
  else lastActivity.delete(userId);
  if (!io) return;
  const [rooms, hidden] = await Promise.all([audienceRooms(userId), blockedEitherWay(userId)]);
  let target = io.to(rooms);
  if (hidden.length) target = target.except(hidden.map(room.user));
  target.emit('activity', { userId, activity: a });
}

/** One line of text from a player: no control characters, no runs of spaces, cut to size. */
function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return [...v.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('');
}

/** Checks what a client says it's playing. Anything odd becomes null (nothing). */
export function parseActivity(raw: unknown): Activity | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind === 'watching' ? 'watching' : r.kind === 'listening' ? 'listening' : null;
  const title = cleanText(r.title, Limits.ACTIVITY_TEXT_MAX);
  const source = cleanText(r.source, Limits.ACTIVITY_SOURCE_MAX);
  if (!kind || !title || !source) return null;
  return { kind, title, by: cleanText(r.by, Limits.ACTIVITY_TEXT_MAX), source };
}

function setActivity(userId: string, socketId: string, a: Activity | null) {
  let mine = activities.get(userId);
  if (a) {
    if (!mine) activities.set(userId, (mine = new Map()));
    mine.set(socketId, { activity: a, at: Date.now() });
  } else {
    mine?.delete(socketId);
    if (mine && mine.size === 0) activities.delete(userId);
  }
  void broadcastActivity(userId).catch((e) => log.warn('activity broadcast failed', e));
}

// ---------------------------------------------------------------- voice states

interface InternalVoice extends VoiceState {
  socketId: string;
  /** DM calls: everyone in the conversation */
  recipientIds: string[] | null;
  /** Whether this person may turn on camera / screen share here */
  canVideo: boolean;
  /** Whether this person may talk here (if not, they always show as muted) */
  canSpeak: boolean;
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

// ---------------------------------------------------------------- watching together

// One session per call, kept in memory only: a restart ends it (people just start it again).
const watches = new Map<string, WatchSession>();
/** When each session's leader last showed signs of life (their app talks every second or so). */
const watchSeen = new Map<string, number>();
const WATCH_SILENT_MS = 75_000;

/**
 * Addresses in someone's own home or company network, or this server: a call member mustn't be
 * able to make friends' apps open their router page (or TheMoon itself) in the watch view.
 */
function isLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost' || /\.(localhost|local|internal|lan|home|arpa)$/.test(h) || !h.includes('.') && !h.includes(':')) return true;
  if (h === new URL(config.publicUrl).hostname.toLowerCase()) return true;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (h.includes(':')) return h === '::' || h === '::1' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('::ffff:');
  return false;
}

/** A web page anyone may open: http(s) only, no passwords in it, not on a local network, not too long. */
export function cleanWatchUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    if (isLocalHost(u.hostname) && process.env.WATCH_ALLOW_LOCAL !== '1') return null;
    return u.toString();
  } catch {
    return null;
  }
}

const cleanTitle = (raw: unknown) => (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 200) : '');

function watchAudience(channelId: string): string[] {
  return usersInVoiceChannel(channelId);
}

function emitWatchSession(channelId: string, extra: string[] = []) {
  const session = watches.get(channelId) ?? null;
  emitToUsers([...new Set([...watchAudience(channelId), ...extra])], 'watch:session', { channelId, session });
}

/** The leader left the call (or moved to another one): the session ends. */
function endWatchFor(userId: string, channelId?: string) {
  for (const [cid, w] of watches) {
    if (w.hostId !== userId || (channelId && cid !== channelId)) continue;
    watches.delete(cid);
    watchSeen.delete(cid);
    emitWatchSession(cid, [userId]);
  }
}

// A leader whose app went quiet (closed the page, crashed, reloaded and never reopened it) doesn't
// keep the room's watch together forever.
setInterval(() => {
  const now = Date.now();
  for (const [cid, w] of watches) {
    if (now - (watchSeen.get(cid) ?? 0) > WATCH_SILENT_MS) endWatchFor(w.hostId, cid);
  }
}, 15_000).unref();

/** Your session, if you're in a call with one, checked against who is really in the call. */
function watchOf(userId: string): { me: InternalVoice; w: WatchSession | null } | null {
  const me = voice.get(userId);
  if (!me) return null;
  const w = watches.get(me.channelId) ?? null;
  if (w && voice.get(w.hostId)?.channelId !== me.channelId) {
    watches.delete(me.channelId);
    watchSeen.delete(me.channelId);
    emitWatchSession(me.channelId);
    return { me, w: null };
  }
  if (w && w.hostId === userId) watchSeen.set(me.channelId, Date.now());
  return { me, w };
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
  endWatchFor(userId, v.channelId);
  if (opts.forceLeave && io) io.to(v.socketId).emit('voice:force-leave', { reason: opts.forceLeave });
  emitVoice(v, 'voice:remove', { userId, channelId: v.channelId });
  if (!v.guildId) await callMaybeEnd(v.channelId);
}

/**
 * Roles changed in a space: re-check everyone in its rooms right away, so taking away Speak, Camera
 * or Join rooms works on people who are already in a call (not only the next time they join).
 * onlyUserId: just that person (their roles changed). Best effort; errors are logged.
 */
const refreshSeq = new Map<string, number>();

export async function refreshVoicePermissions(guildId: string, onlyUserId?: string) {
  const inRoom = [...voice.values()].filter((v) => v.guildId === guildId && (!onlyUserId || v.userId === onlyUserId));
  await Promise.all(
    inRoom.map(async (v) => {
      // Only the newest check for a person may write: two quick changes can finish out of order.
      const seq = (refreshSeq.get(v.userId) ?? 0) + 1;
      refreshSeq.set(v.userId, seq);
      const stale = () => refreshSeq.get(v.userId) !== seq || voice.get(v.userId) !== v;
      try {
        const access = await guildAccess(guildId, v.userId).catch(() => null);
        if (stale()) return; // a newer check is running, or they left or moved while we checked
        if (!access || !hasPermission(access.perms, Permissions.CONNECT)) {
          await dropVoice(v.userId, { forceLeave: "You can't be in this room anymore.", onlyChannelId: v.channelId });
          await removeFromVoiceRoom(v.channelId, v.userId);
          return;
        }
        const canVideo = hasPermission(access.perms, Permissions.VIDEO);
        const canSpeak = hasPermission(access.perms, Permissions.SPEAK);
        const before = { m: v.selfMute, sv: v.selfVideo, ss: v.selfStream };
        v.canVideo = canVideo;
        v.canSpeak = canSpeak;
        if (!canVideo) {
          v.selfVideo = false;
          v.selfStream = false;
        }
        if (!canSpeak) v.selfMute = true;
        if (before.m !== v.selfMute || before.sv !== v.selfVideo || before.ss !== v.selfStream) emitVoice(v, 'voice:state', publicVoice(v));
        await updateVoicePermissions(v.channelId, v.userId, access.perms);
        if (refreshSeq.get(v.userId) === seq) refreshSeq.delete(v.userId);
      } catch (err) {
        log.warn('voice permission refresh failed', err);
      }
    }),
  );
}

/**
 * Keep a DM call's member list in step with the group (someone added or removed), so call and voice
 * updates reach the right people. People who were added hear about a call that's going on.
 */
export function setCallRecipients(channelId: string, recipientIds: string[]) {
  const call = calls.get(channelId);
  if (call) {
    const added = recipientIds.filter((id) => !call.recipientIds.includes(id));
    call.recipientIds = [...recipientIds];
    call.ringing = call.ringing.filter((id) => recipientIds.includes(id));
    if (added.length) emitToUsers(added, 'call:update', publicCall(call));
  }
  for (const v of voice.values()) {
    if (v.channelId !== channelId || !v.recipientIds) continue;
    const added = recipientIds.filter((id) => !v.recipientIds!.includes(id));
    v.recipientIds = [...recipientIds];
    if (added.length) emitToUsers(added, 'voice:state', publicVoice(v));
  }
}

/** Everyone in voice channels of a guild that's being deleted, or a channel being deleted. */
export async function dropVoiceForChannel(channelId: string, reason: string) {
  for (const v of [...voice.values()]) if (v.channelId === channelId) await dropVoice(v.userId, { forceLeave: reason });
}

// ---------------------------------------------------------------- DM calls

interface InternalCall extends CallState {
  recipientIds: string[];
  participants: Set<string>;
  declinedBy: Set<string>;
  ringTimer?: NodeJS.Timeout;
}

const calls = new Map<string, InternalCall>();
const RING_MS = 45_000;

function publicCall(c: InternalCall): CallState {
  return { channelId: c.channelId, ringing: c.ringing, declined: [...c.declinedBy], startedBy: c.startedBy, startedAt: c.startedAt, messageId: c.messageId };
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
interface OngoingCallRow {
  id: string;
  author_id: string;
  created_at: Date;
  meta: any;
}

/** The "call" message of a call that was going on before a restart, if any. */
async function findOngoingCall(channelId: string): Promise<OngoingCallRow | null> {
  return one<OngoingCallRow>(
    `select id, author_id, created_at, meta from messages
      where channel_id = $1 and type = 'call' and meta->>'endedAt' is null and created_at > now() - interval '1 day'
      order by id desc limit 1`,
    [channelId],
  );
}

function resumeCall(v: InternalVoice, row: OngoingCallRow): InternalCall {
  const before: string[] = Array.isArray(row.meta?.participants) ? row.meta.participants.filter((x: unknown) => typeof x === 'string') : [];
  const call: InternalCall = {
    channelId: v.channelId,
    ringing: [],
    startedBy: row.author_id,
    startedAt: row.created_at.toISOString(),
    messageId: row.id,
    recipientIds: v.recipientIds ?? [],
    participants: new Set([...before, v.userId, ...usersInVoiceChannel(v.channelId)]),
    declinedBy: new Set(),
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

const CALL_STARTS = 5; // per minute
const tooManyCalls = "You're starting calls too fast. Wait a minute and try again.";

/**
 * Join (or start) the DM call. ongoing: a call from before a restart to pick up again.
 * startCounted: the caller already counted this against the call-start limit.
 * Returns false if this would start a new call and the person is over the limit.
 */
async function callJoin(v: InternalVoice, ongoing: OngoingCallRow | null, startCounted: boolean): Promise<boolean> {
  const recipients = v.recipientIds ?? [];
  let call = calls.get(v.channelId) ?? (ongoing ? resumeCall(v, ongoing) : null);
  if (!call) {
    // Starting a call rings everyone (and their phones), so don't let anyone start them nonstop.
    if (!startCounted && !hit('call-start', v.userId, CALL_STARTS, 60_000)) return false;
    // Start a new call. Put it in memory and ring first, then write the "call" message: the ring
    // used to wait for six database writes. Being in memory right away also means two people
    // calling each other at the same moment end up in one call, not two.
    const messageId = snowflake();
    const startedAt = new Date().toISOString();
    const blockers = await blockersAmong(v.userId, recipients);
    const existing = calls.get(v.channelId);
    if (existing) {
      // The other person started it while we were checking blocks: just join theirs.
      existing.participants.add(v.userId);
      existing.ringing = existing.ringing.filter((id) => id !== v.userId);
      emitToUsers(existing.recipientIds, 'call:update', publicCall(existing));
      return true;
    }
    const newCall: InternalCall = {
      channelId: v.channelId,
      ringing: recipients.filter(
        (id) => id !== v.userId && !blockers.has(id) && !usersInVoiceChannel(v.channelId).includes(id) && presenceOf(id) !== 'dnd',
      ),
      startedBy: v.userId,
      startedAt,
      messageId,
      recipientIds: recipients,
      participants: new Set([v.userId, ...usersInVoiceChannel(v.channelId)]),
      declinedBy: new Set(),
    };
    call = newCall;
    calls.set(v.channelId, newCall);
    emitToUsers(recipients, 'call:update', publicCall(newCall));
    startRing(newCall);
    await q(
      `insert into messages (id, channel_id, author_id, type, content, meta) values ($1, $2, $3, 'call', '', $4)`,
      [messageId, v.channelId, v.userId, JSON.stringify({ participants: [v.userId], endedAt: null })],
    );
    await Promise.all([
      q('update channels set last_message_id = $2 where id = $1', [v.channelId, messageId]),
      q('update channel_recipients set hidden = false where channel_id = $1', [v.channelId]),
      // counts as an unread DM for the people being called
      q(
        `insert into read_states (user_id, channel_id, last_read_id, mention_count)
           select user_id, $1, 0, 1 from channel_recipients where channel_id = $1 and user_id <> $2
         on conflict (user_id, channel_id) do update set mention_count = read_states.mention_count + 1`,
        [v.channelId, v.userId],
      ),
      q(
        `insert into read_states (user_id, channel_id, last_read_id) values ($1, $2, $3)
         on conflict (user_id, channel_id) do update set last_read_id = greatest(read_states.last_read_id, $3)`,
        [v.userId, v.channelId, messageId],
      ),
    ]);
    if (calls.get(v.channelId) !== newCall) {
      // Everyone left while the message was being written (callMaybeEnd found no row to close then).
      await q('update messages set meta = $2 where id = $1', [
        messageId,
        JSON.stringify({ participants: [...newCall.participants], endedAt: new Date().toISOString() }),
      ]);
      const ended = await loadMessage(messageId, null);
      if (ended) emitToUsers(recipients, 'message:create', ended);
      return true;
    }
    const msg = await loadMessage(messageId, null);
    if (msg) emitToUsers(recipients, 'message:create', msg);
    emitToUsers([v.userId], 'read:update', { channelId: v.channelId, lastReadId: messageId, mentionCount: 0 });
    void pushCall(call, v.userId).catch((e) => log.warn('call push failed', e));
  } else {
    call.participants.add(v.userId);
    call.ringing = call.ringing.filter((id) => id !== v.userId);
  }
  emitToUsers(call.recipientIds, 'call:update', publicCall(call));
  return true;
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
    JSON.stringify({
      participants: [...call.participants],
      declined: [...call.declinedBy].filter((id) => !call.participants.has(id)),
      endedAt: new Date().toISOString(),
    }),
  ]).catch((e) => log.warn('call end update failed', e));
  const msg = await loadMessage(call.messageId, null).catch(() => null);
  if (msg) emitToUsers(call.recipientIds, 'message:update', msg);
  emitToUsers(call.recipientIds, 'call:delete', { channelId });
}

// ---------------------------------------------------------------- socket handlers

const bool = (v: unknown) => v === true;

type Reply = (r: { ok: boolean; error?: string }) => void;

/** Per-connection flood guard for socket events (generous enough for normal use). */
function allow(socket: Sock, event: string, max = 20, windowMs = 1000): boolean {
  return hit(`ws:${event}`, socket.id, max, windowMs);
}

async function handleVoiceJoin(socket: Sock, p: any, reply: Reply) {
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
  // Will this start a new call (which rings everyone)? Check the limit before showing them in voice.
  // A rejoin after a restart picks up the call that was going on; if there's none, it's a new call.
  let ongoing: OngoingCallRow | null = null;
  let startCounted = false;
  if (access.isDm && !calls.has(p.channelId)) {
    if (p.rejoin === true) ongoing = await findOngoingCall(p.channelId);
    if (!ongoing) {
      if (!hit('call-start', userId, CALL_STARTS, 60_000)) return reply({ ok: false, error: tooManyCalls });
      startCounted = true;
    }
  }
  // The connection dropped while we were checking: don't leave a ghost in voice.
  if (socket.disconnected) return reply({ ok: false, error: 'You got disconnected. Try again.' });

  clearTimeout(voiceRemoval.get(userId));
  voiceRemoval.delete(userId);

  const prev = voice.get(userId);
  if (prev && prev.socketId !== socket.id && io) {
    io.to(prev.socketId).emit('voice:force-leave', { reason: 'You joined voice from another device or tab.' });
  }
  if (prev && prev.channelId !== p.channelId) {
    voice.delete(userId);
    endWatchFor(userId, prev.channelId);
    emitVoice(prev, 'voice:remove', { userId, channelId: prev.channelId });
    if (!prev.guildId) await callMaybeEnd(prev.channelId);
  }

  const v: InternalVoice = {
    userId,
    channelId: p.channelId,
    guildId: access.channel.guild_id ?? null,
    selfMute: bool(p.selfMute) || !hasPermission(access.perms, Permissions.SPEAK),
    selfDeaf: bool(p.selfDeaf),
    selfVideo: bool(p.selfVideo) && hasPermission(access.perms, Permissions.VIDEO),
    selfStream: bool(p.selfStream) && hasPermission(access.perms, Permissions.VIDEO),
    joinedAt: prev && prev.channelId === p.channelId ? prev.joinedAt : new Date().toISOString(),
    socketId: socket.id,
    recipientIds: access.isDm ? access.recipientIds : null,
    canVideo: hasPermission(access.perms, Permissions.VIDEO),
    canSpeak: hasPermission(access.perms, Permissions.SPEAK),
  };
  voice.set(userId, v);
  emitVoice(v, 'voice:state', publicVoice(v));
  if (access.isDm) {
    let joined = false;
    let error = tooManyCalls;
    try {
      joined = await callJoin(v, ongoing, startCounted);
    } catch (err) {
      log.warn('call join failed', err);
      error = "Couldn't start the call. Try again.";
    }
    if (!joined) {
      await dropVoice(userId, { onlyChannelId: v.channelId }).catch((e) => log.warn('voice drop failed', e));
      return reply({ ok: false, error });
    }
  }
  reply({ ok: true });
  // Roles or a timeout may have changed between getting the voice token and now (the token still
  // carries the old grants): check again now that they're in the room.
  if (v.guildId) void refreshVoicePermissions(v.guildId, userId);
}

function handleVoiceUpdate(socket: Sock, p: any) {
  const v = voice.get(socket.data.userId);
  if (!v || v.socketId !== socket.id || !p) return;
  const next = {
    selfMute: bool(p.selfMute) || !v.canSpeak,
    selfDeaf: bool(p.selfDeaf),
    selfVideo: bool(p.selfVideo) && v.canVideo,
    selfStream: bool(p.selfStream) && v.canVideo,
  };
  // Only tell everyone when something actually changed.
  if (next.selfMute === v.selfMute && next.selfDeaf === v.selfDeaf && next.selfVideo === v.selfVideo && next.selfStream === v.selfStream) return;
  Object.assign(v, next);
  emitVoice(v, 'voice:state', publicVoice(v));
}

async function handleTyping(socket: Sock, channelId: unknown) {
  // Keyed on the connection only (not the channel), and checked before touching the database.
  if (!allow(socket, 'typing', 5, 5000)) return;
  if (!isSnowflake(channelId)) return;
  const userId = socket.data.userId;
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
  call.ringing = call.recipientIds.filter((id) => !inCall.has(id) && !blockers.has(id) && presenceOf(id) !== 'dnd');
  call.declinedBy.clear();
  startRing(call);
  emitToUsers(call.recipientIds, 'call:update', publicCall(call));
}

function handleCallDecline(socket: Sock, channelId: unknown) {
  if (!isSnowflake(channelId)) return;
  const call = calls.get(channelId);
  const userId = socket.data.userId;
  if (!call || !call.ringing.includes(userId)) return;
  call.ringing = call.ringing.filter((id) => id !== userId);
  call.declinedBy.add(userId);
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

  // voice:join and voice:leave run one at a time, in order, so a leave sent while a join is still
  // checking things can't be skipped (which left people stuck in voice, or a call ringing for nobody).
  let voiceQueue: Promise<void> = Promise.resolve();
  const inOrder = (fn: () => Promise<void>) => {
    voiceQueue = voiceQueue.then(fn).catch((e) => log.warn('voice event failed', e));
  };

  socket.on('typing', (cid) => void handleTyping(socket, cid).catch((e) => log.warn('typing', e)));
  socket.on('voice:join', (p, ack) => {
    let replied = false;
    const reply: Reply = (r) => {
      if (replied || typeof ack !== 'function') return;
      replied = true;
      ack(r);
    };
    if (!allow(socket, 'voice:join', 10, 10_000)) return reply({ ok: false, error: "You're joining too fast. Wait a few seconds." });
    inOrder(() =>
      handleVoiceJoin(socket, p, reply).catch((e) => {
        log.warn('voice:join', e);
        reply({ ok: false, error: "Couldn't join voice. Try again." });
      }),
    );
  });
  socket.on('voice:update', (p) => {
    if (allow(socket, 'voice:update')) handleVoiceUpdate(socket, p);
  });
  socket.on('stream:seen', (p) => {
    // A viewer's measurements, every few seconds. Only passed on between two people in the same
    // call, and only to someone who is actually sharing their screen there.
    if (!allow(socket, 'stream:seen', 20, 5000) || !p || !isSnowflake(p.to)) return;
    const me = voice.get(userId);
    const them = voice.get(p.to);
    if (!me || me.socketId !== socket.id || !them || them.channelId !== me.channelId || !them.selfStream) return;
    const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);
    io?.to(them.socketId).emit('stream:seen', { from: userId, width: num(p.width, 8192), height: num(p.height, 8192), fps: num(p.fps, 240), kbps: num(p.kbps, 100_000) });
  });
  socket.on('watch:start', (p, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!allow(socket, 'watch:start', 5, 10_000)) return reply({ ok: false, error: 'Slow down a little.' });
    const cur = watchOf(userId);
    if (!cur || cur.me.socketId !== socket.id) return reply({ ok: false, error: 'Join a call first.' });
    const url = cleanWatchUrl(p?.url);
    if (!url) return reply({ ok: false, error: 'That doesn’t look like a web address.' });
    if (cur.w && cur.w.hostId !== userId) return reply({ ok: false, error: 'Someone is already leading watch together here.' });
    watches.set(cur.me.channelId, { channelId: cur.me.channelId, hostId: userId, url, title: cleanTitle(p?.title), allowControl: cur.w?.allowControl ?? false, startedAt: new Date().toISOString() });
    watchSeen.set(cur.me.channelId, Date.now());
    emitWatchSession(cur.me.channelId);
    reply({ ok: true });
  });
  socket.on('watch:stop', () => {
    if (!allow(socket, 'watch:stop', 5, 5000)) return;
    const cur = watchOf(userId);
    if (cur?.w && cur.w.hostId === userId) endWatchFor(userId, cur.me.channelId);
  });
  socket.on('watch:get', (ack) => {
    if (typeof ack !== 'function' || !allow(socket, 'watch:get', 30, 10_000)) return;
    ack({ session: watchOf(userId)?.w ?? null, now: Date.now() });
  });
  socket.on('watch:nav', (p) => {
    if (!allow(socket, 'watch:nav', 10, 5000)) return;
    const cur = watchOf(userId);
    const url = cleanWatchUrl(p?.url);
    if (!cur?.w || cur.w.hostId !== userId || cur.me.socketId !== socket.id || !url) return;
    if (cur.w.url === url && cur.w.title === cleanTitle(p?.title)) return;
    cur.w.url = url;
    cur.w.title = cleanTitle(p?.title);
    emitWatchSession(cur.me.channelId);
  });
  socket.on('watch:state', (p) => {
    if (!allow(socket, 'watch:state', 20, 5000) || !p) return;
    const cur = watchOf(userId);
    if (!cur?.w || cur.w.hostId !== userId || cur.me.socketId !== socket.id) return;
    const t = Number(p.t);
    const rate = Number(p.rate);
    if (!Number.isFinite(t) || t < 0 || t > 1e6 || !Number.isFinite(rate) || rate < 0.25 || rate > 4) return;
    const others = watchAudience(cur.me.channelId).filter((id) => id !== userId);
    emitToUsers(others, 'watch:state', { channelId: cur.me.channelId, t, paused: p.paused === true, rate, at: Date.now() });
  });
  socket.on('watch:control', (allowed) => {
    if (!allow(socket, 'watch:control', 10, 5000)) return;
    const cur = watchOf(userId);
    if (!cur?.w || cur.w.hostId !== userId) return;
    cur.w.allowControl = allowed === true;
    emitWatchSession(cur.me.channelId);
  });
  socket.on('watch:req', (p) => {
    if (!allow(socket, 'watch:req', 20, 5000) || !p) return;
    const cur = watchOf(userId);
    if (!cur?.w || !cur.w.allowControl || cur.w.hostId === userId || cur.me.socketId !== socket.id) return;
    const action = p.action;
    if (action === 'nav') {
      const url = cleanWatchUrl(p.url);
      if (url) emitToUsers([cur.w.hostId], 'watch:req', { from: userId, action, url });
    } else if (action === 'play' || action === 'pause' || action === 'seek') {
      const t = Number(p.t);
      emitToUsers([cur.w.hostId], 'watch:req', { from: userId, action, ...(Number.isFinite(t) && t >= 0 && t <= 1e6 ? { t } : {}) });
    }
  });
  socket.on('voice:leave', () => {
    if (!allow(socket, 'voice:leave')) return;
    inOrder(async () => {
      const v = voice.get(userId);
      if (v && v.socketId === socket.id) await dropVoice(userId);
    });
  });
  socket.on('call:ring', (cid) => {
    if (allow(socket, 'call:ring')) void handleCallRing(socket, cid).catch((e) => log.warn('call:ring', e));
  });
  socket.on('call:decline', (cid) => {
    if (allow(socket, 'call:decline')) handleCallDecline(socket, cid);
  });
  socket.on('presence:idle', (idle) => {
    if (!allow(socket, 'presence:idle')) return;
    const nowIdle = idle === true;
    if (idleSockets.has(socket.id) === nowIdle) return; // nothing changed
    if (nowIdle) idleSockets.add(socket.id);
    else idleSockets.delete(socket.id);
    void broadcastPresence(userId).catch((e) => log.warn('presence broadcast failed', e));
  });
  socket.on('presence:hidden', (hidden) => {
    if (!allow(socket, 'presence:hidden')) return;
    if (hidden === true) hiddenSockets.add(socket.id);
    else hiddenSockets.delete(socket.id);
  });
  socket.on('activity:set', (a) => {
    // A desktop app checks every few seconds and only sends changes, so this is plenty.
    if (!allow(socket, 'activity:set', 30, 10_000)) return;
    setActivity(userId, socket.id, parseActivity(a));
  });
  socket.on('disconnect', () => {
    idleSockets.delete(socket.id);
    hiddenSockets.delete(socket.id);
    const mine = activities.get(userId);
    if (mine?.delete(socket.id) && mine.size === 0) activities.delete(userId);
    const s = userSockets.get(userId);
    s?.delete(socket.id);
    if (!s || s.size === 0) {
      userSockets.delete(userId);
      clearTimeout(offlineTimers.get(userId));
      offlineTimers.set(
        userId,
        setTimeout(() => {
          offlineTimers.delete(userId);
          void broadcastPresence(userId).catch((e) => log.warn('presence broadcast failed', e));
          void broadcastActivity(userId).catch((e) => log.warn('activity broadcast failed', e));
        }, 5000),
      );
    } else {
      void broadcastPresence(userId).catch((e) => log.warn('presence broadcast failed', e));
      void broadcastActivity(userId).catch((e) => log.warn('activity broadcast failed', e));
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
          if (cur && cur.socketId === socket.id) {
            void dropVoice(userId).catch((e) => log.warn('voice drop failed', e));
            // They didn't come back: also cut the media connection, which can outlive the socket.
            void removeFromVoiceRoom(cur.channelId, userId).catch((e) => log.warn('livekit remove failed', e));
          }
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
    // Not a logout: the client should try again (it reconnects unless it got 'session:ended').
    (socket as any).emit('ready:error', { message: "Couldn't load your data. Retrying..." });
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
      (socket as any).emit('ready:error', { message: "Couldn't load your data. Retrying..." });
      socket.disconnect(true);
    });
  });
  return io;
}
