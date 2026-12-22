import { io, type Socket } from 'socket.io-client';
import { get } from './api';
import { avatarUrl } from './urls';
import { checkForNewVersion, setLoadedVersion } from './freshness';
import { syncPush, startPush } from './push';
import { desktopNotify, isLookingAt, updateTitle, windowFocused } from './notify';
import { getPrefs } from './prefs';
import { sounds } from './sounds';
import * as S from './store';
import type { ClientToServerEvents, Message, ServerToClientEvents, StreamSeen, WatchRequest, WatchSession, WatchState } from './types';
import { toast } from './ui';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | null = null;
let isReady = false;
let queue: [string, any[]][] = [];
let navigateFn: ((path: string) => void) | null = null;
let voiceHooks: { onReady?: () => void; onForceLeave?: (reason: string) => void; onStreamSeen?: (p: StreamSeen & { from: string }) => void } = {};

export function setNavigate(fn: (path: string) => void) {
  navigateFn = fn;
  startPush((path) => navigateFn?.(path));
}

export function setVoiceHooks(h: typeof voiceHooks) {
  voiceHooks = h;
}

// Watch together lives in voice/watch.ts, which sets these (it imports this file, not the other way round).
let watchHooks: {
  onSession?: (p: { channelId: string; session: WatchSession | null }) => void;
  onState?: (p: { channelId: string } & WatchState) => void;
  onRequest?: (p: { from: string } & WatchRequest) => void;
} = {};
export function setWatchHooks(h: typeof watchHooks) {
  watchHooks = h;
}

const readyListeners = new Set<() => void>();
/** Runs after every (re)connect, once the server has sent everything. Returns an unsubscribe. */
export function onSocketReady(fn: () => void): () => void {
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}

export function getSocket(): AppSocket | null {
  return socket;
}

function shouldNotify(m: Message): { notify: boolean; mention: boolean } {
  const s = S.getState();
  const me = s.me;
  if (!me || m.authorId === me.id || S.isBlocked(m.authorId)) return { notify: false, mention: false };
  const ch = s.channels[m.channelId];
  if (!ch) return { notify: false, mention: false };
  const isDm = ch.type === 'dm' || ch.type === 'group_dm';
  // System messages (joins, pins, calls...) never pop a notification; in DMs they still count as unread.
  const system = m.type !== 'default' && m.type !== 'reply';
  let mention = isDm || (!system && (m.mentions.includes(me.id) || m.mentionEveryone));
  if (!mention && !system && ch.guildId && m.mentionRoles.length) {
    const mine = s.members[ch.guildId]?.[me.id]?.roles ?? [];
    mention = m.mentionRoles.some((r) => mine.includes(r));
  }
  let notify = !system && mention;
  if (ch.guildId && !system) {
    const level = getPrefs().guildNotify[ch.guildId] ?? 'mentions';
    if (level === 'none') notify = false;
    if (level === 'all') notify = true;
  }
  if (me.status === 'dnd') notify = false;
  return { notify, mention };
}

function onMessageCreate(m: Message) {
  S.addMessage(m);
  const s = S.getState();
  const { notify, mention } = shouldNotify(m);
  const looking = isLookingAt(m.channelId);
  if (mention && !looking) S.bumpMention(m.channelId);
  if (looking && m.authorId && m.authorId !== s.me?.id && !S.isBlocked(m.authorId) && windowFocused()) sounds.murmur(m.authorId);
  if (notify && !looking) {
    const ch = s.channels[m.channelId];
    const author = S.displayName(s, m.authorId, ch?.guildId);
    const where = ch?.guildId ? `${ch.name} (${s.guilds[ch.guildId]?.name ?? ''})` : null;
    if (mention) sounds.mention(m.authorId);
    else sounds.message(m.authorId);
    if (!windowFocused()) {
      const text = m.content || (m.attachments.length ? 'Sent an attachment' : m.embeds.length ? 'Sent a GIF' : '');
      desktopNotify({
        title: where ? `${author} in ${where}` : author,
        body: text.replace(/<a?:(\w+):\d+>/g, ':$1:').replace(/<@!?(\d+)>/g, (_, id) => '@' + S.displayName(s, id, ch?.guildId)),
        icon: avatarUrl(s.users[m.authorId ?? '']),
        tag: `ch${m.channelId}`, // same tag as the phone push, so the two replace each other instead of stacking
        url: ch?.guildId ? `/channels/${ch.guildId}/${ch.id}` : `/channels/@me/${m.channelId}`,
        onClick: () => navigateFn?.(ch?.guildId ? `/channels/${ch.guildId}/${ch.id}` : `/channels/@me/${m.channelId}`),
      });
    }
  }
  updateTitle();
}

const handlers: { [K in keyof ServerToClientEvents]: ServerToClientEvents[K] } = {
  ready: () => {},
  'self:update': (u) => S.setMe(u),
  'user:update': (u) => S.upsertUser(u),
  'guild:create': (g) => {
    S.addGuild(g);
    for (const c of g.channels) S.upsertChannel(c);
  },
  'guild:update': (g) => S.updateGuild(g),
  'guild:delete': ({ id }) => {
    const name = S.getState().guilds[id]?.name;
    S.removeGuild(id);
    if (location.pathname.startsWith(`/channels/${id}`)) {
      navigateFn?.('/channels/@me');
      if (name) toast(`You're no longer in ${name}.`);
    }
    updateTitle();
  },
  'channel:create': (c) => S.upsertChannel(c),
  'channel:update': (c) => S.upsertChannel(c),
  'channel:delete': ({ id, guildId }) => {
    S.removeChannel(id);
    if (location.pathname.endsWith(`/${id}`)) navigateFn?.(guildId ? `/channels/${guildId}` : '/channels/@me');
  },
  'role:upsert': (r) => S.upsertRole(r),
  'role:delete': ({ id, guildId }) => S.removeRole(guildId, id),
  'emoji:upsert': (e) => S.upsertEmoji(e),
  'emoji:delete': ({ id, guildId }) => S.removeEmoji(guildId, id),
  'member:add': ({ member, user, presence }) => S.upsertMember(member, user, presence),
  'member:update': (m) => S.upsertMember(m),
  'member:remove': ({ guildId, userId }) => S.removeMember(guildId, userId),
  'message:create': onMessageCreate,
  'message:update': (m) => S.updateMessage(m),
  'message:delete': ({ id, channelId, lastMessageId }) => S.deleteMessage(channelId, id, lastMessageId),
  'reaction:add': (p) => S.reactionChange(p, true),
  'reaction:remove': (p) => S.reactionChange(p, false),
  typing: ({ channelId, userId }) => {
    if (userId !== S.getState().me?.id && !S.isBlocked(userId)) S.setTyping(channelId, userId, Date.now() + 9000);
  },
  presence: ({ userId, status }) => {
    const st = S.getState();
    const was = st.presences[userId] ?? 'offline';
    S.setPresence(userId, status);
    if (was === 'offline' && status !== 'offline' && st.relationships[userId]?.type === 'friend') sounds.arrive(userId);
  },
  activity: ({ userId, activity }) => S.setActivity(userId, activity),
  'voice:state': (v) => S.setVoiceState(v),
  'voice:remove': ({ userId, channelId }) => S.removeVoiceState(userId, channelId),
  'voice:force-leave': ({ reason }) => voiceHooks.onForceLeave?.(reason),
  'stream:seen': (p) => voiceHooks.onStreamSeen?.(p),
  'watch:session': (p) => watchHooks.onSession?.(p),
  'watch:state': (p) => watchHooks.onState?.(p),
  'watch:req': (p) => watchHooks.onRequest?.(p),
  'call:update': (c) => S.setCall(c),
  'call:delete': ({ channelId }) => S.removeCall(channelId),
  'read:update': (r) => {
    S.setReadState(r);
    updateTitle();
  },
  'relationship:update': ({ relationship, user }) => {
    const prev = S.getState().relationships[relationship.userId];
    S.setRelationship(relationship, user);
    if (relationship.type === 'incoming' && !prev) {
      toast(`${user.displayName || user.username} sent you a friend request.`);
      sounds.message();
    }
  },
  'relationship:remove': ({ userId }) => S.removeRelationship(userId),
  'block:update': ({ userId, blocked, user }) => {
    S.setBlocked(userId, blocked, user);
    if (blocked) S.setActivity(userId, null);
  },
};

function dispatch(event: string, args: any[]) {
  const h = (handlers as any)[event];
  if (!h) return;
  try {
    h(...args);
  } catch (err) {
    console.error('event handler failed', event, err);
  }
}

let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = 3000;
let sessionEnded = false;

/**
 * The server closed the connection on purpose (restart hiccup, a failed start-up, ...). Socket.IO
 * doesn't reconnect by itself after that, so try again with a growing wait (3 s up to 30 s).
 * Not after a logout: the server sends 'session:ended' first, and we also check the session.
 */
function scheduleReconnect(s: AppSocket, onUnauthorized: () => void) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(async () => {
    retryTimer = null;
    if (socket !== s || sessionEnded || s.connected) return;
    try {
      await get('/users/@me'); // a 401 here logs out through the API's listener
    } catch (err: any) {
      if (err?.status === 401) {
        onUnauthorized();
        return;
      }
      retryDelay = Math.min(retryDelay * 2, 30_000);
      scheduleReconnect(s, onUnauthorized); // server unreachable: try again later
      return;
    }
    if (socket !== s || sessionEnded || s.connected) return;
    retryDelay = Math.min(retryDelay * 2, 30_000);
    s.connect();
  }, retryDelay);
}

let offlineHooked = false;

export function connectSocket(onUnauthorized: () => void) {
  if (socket) return socket;
  sessionEnded = false;
  retryDelay = 3000;
  const s = (socket = io({ path: '/socket.io', transports: ['websocket', 'polling'], withCredentials: true }) as AppSocket);
  socket.on('connect', () => S.setConnected(true));
  // The browser knows at once when the network drops; the live connection would only notice when its
  // heartbeat times out (about half a minute). So show "Reconnecting" now, and close the dead
  // connection so it starts reconnecting (and messages wait to be sent) right away.
  if (!offlineHooked) {
    offlineHooked = true;
    window.addEventListener('offline', () => {
      if (!socket) return;
      S.setConnected(false);
      socket.io.engine?.close();
    });
  }
  socket.on('disconnect', (reason) => {
    isReady = false;
    S.setConnected(false);
    if (reason === 'io server disconnect') scheduleReconnect(s, onUnauthorized);
  });
  // Logged out (here or from another device): the server says so before closing the connection.
  (socket as unknown as Socket).on('session:ended', () => {
    sessionEnded = true;
    if (retryTimer) clearTimeout(retryTimer);
    onUnauthorized();
  });
  socket.on('connect_error', (err) => {
    if (err.message === 'unauthorized') onUnauthorized();
  });
  socket.on('ready', (p) => {
    retryDelay = 3000;
    S.applyReady(p);
    isReady = true;
    const q = queue;
    queue = [];
    for (const [e, a] of q) dispatch(e, a);
    updateTitle();
    voiceHooks.onReady?.();
    for (const fn of readyListeners) fn();
    void syncPush();
    // A new connection starts out "active" on the server: tell it again if we're idle or hidden.
    if (idle) s.emit('presence:idle', true);
    if (document.visibilityState === 'hidden') s.emit('presence:hidden', true);
    // Send what failed while the connection was down.
    void import('./chat').then((m) => m.retryOfflineSends());
    setLoadedVersion(S.getState().config?.version);
    void checkForNewVersion();
  });
  socket.onAny((event: string, ...args: any[]) => {
    if (event === 'ready') return;
    if (!isReady) queue.push([event, args]);
    else dispatch(event, args);
  });
  return socket;
}

export function disconnectSocket() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  socket?.disconnect();
  socket = null;
  isReady = false;
  queue = [];
}

export function emitTyping(channelId: string) {
  socket?.emit('typing', channelId);
}

// ---- idle detection: "idle" after 10 minutes without input
let idle = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
function setIdle(v: boolean) {
  if (idle === v) return;
  idle = v;
  socket?.emit('presence:idle', v);
}
function activity() {
  if (idle) setIdle(false);
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => setIdle(true), 10 * 60_000);
}
function visibilityChanged() {
  socket?.emit('presence:hidden', document.visibilityState === 'hidden');
}
export function startIdleWatch() {
  document.addEventListener('visibilitychange', visibilityChanged);
  for (const ev of ['mousemove', 'keydown', 'pointerdown', 'wheel', 'touchstart']) {
    window.addEventListener(ev, activity, { passive: true });
  }
  activity();
}

setInterval(() => S.pruneTyping(), 1500);
