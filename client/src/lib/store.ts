import { createWithEqualityFn } from 'zustand/traditional';
import { shallow } from 'zustand/shallow';
import type {
  Activity,
  AppConfig,
  CallState,
  Channel,
  CustomEmoji,
  Guild,
  GuildBundle,
  Member,
  Message,
  PresenceStatus,
  PublicUser,
  ReadState,
  ReadyPayload,
  Relationship,
  Role,
  SelfUser,
  VoiceState,
} from './types';
import { snowCmp, snowGt } from './format';

export interface ChatMessage extends Message {
  /** optimistic, not yet confirmed by the server */
  pending?: boolean;
  failed?: boolean;
  /** why it failed, shown on the message */
  error?: string;
  /** upload progress 0..1 for pending messages with files */
  progress?: number;
  localFiles?: { name: string; size: number }[];
}

export interface ChannelMessages {
  items: ChatMessage[];
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
  /** true after a reconnect: refetch the newest page next time it's opened */
  stale: boolean;
  /** true after jumping to an old message: newer messages exist that aren't loaded yet */
  hasNewer: boolean;
}

export interface State {
  config: AppConfig | null;
  me: SelfUser | null;
  ready: boolean;
  connected: boolean;

  users: Record<string, PublicUser>;
  guilds: Record<string, Guild>;
  guildOrder: string[];
  roles: Record<string, Record<string, Role>>;
  members: Record<string, Record<string, Member>>;
  emojis: Record<string, Record<string, CustomEmoji>>;
  channels: Record<string, Channel>;
  messages: Record<string, ChannelMessages>;
  presences: Record<string, PresenceStatus>;
  /** What people are playing right now (only those sharing it) */
  activities: Record<string, Activity>;
  voice: Record<string, VoiceState>;
  calls: Record<string, CallState>;
  readStates: Record<string, ReadState>;
  relationships: Record<string, Relationship>;
  /** People I've blocked */
  blocked: Record<string, true>;
  typing: Record<string, Record<string, number>>;
}

const initial: State = {
  config: null,
  me: null,
  ready: false,
  connected: false,
  users: {},
  guilds: {},
  guildOrder: [],
  roles: {},
  members: {},
  emojis: {},
  channels: {},
  messages: {},
  presences: {},
  activities: {},
  voice: {},
  calls: {},
  readStates: {},
  relationships: {},
  blocked: {},
  typing: {},
};

export const useStore = createWithEqualityFn<State>()(() => ({ ...initial }), Object.is);

/** Equality for small derived values (arrays/objects built inside selectors). */
export const jsonEq = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
export { shallow };
export const getState = useStore.getState;
const set = useStore.setState;

const byId = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x])) as Record<string, T>;

function emptyChannelMessages(): ChannelMessages {
  return { items: [], hasMore: true, loading: false, loaded: false, stale: false, hasNewer: false };
}

function sortMessages(items: ChatMessage[]): ChatMessage[] {
  const real = items.filter((m) => !m.pending && !m.failed).sort((a, b) => snowCmp(a.id, b.id));
  const local = items.filter((m) => m.pending || m.failed);
  return [...real, ...local];
}

// ------------------------------------------------------------------ bootstrap

export function resetStore(keepConfig = true) {
  const cfg = getState().config;
  set({ ...initial, config: keepConfig ? cfg : null });
}

export function setConfig(config: AppConfig) {
  set({ config });
}

export function setMe(me: SelfUser | null) {
  set((s) => ({ me, users: me ? { ...s.users, [me.id]: me } : s.users }));
}

function bundleState(s: State, b: GuildBundle) {
  return {
    guilds: { ...s.guilds, [b.guild.id]: b.guild },
    roles: { ...s.roles, [b.guild.id]: byId(b.roles) },
    members: { ...s.members, [b.guild.id]: Object.fromEntries(b.members.map((m) => [m.userId, m])) },
    emojis: { ...s.emojis, [b.guild.id]: byId(b.emojis) },
  };
}

export function applyReady(p: ReadyPayload) {
  set((s) => {
    const next: Partial<State> = {
      me: p.user,
      ready: true,
      users: byId(p.users),
      guilds: {},
      roles: {},
      members: {},
      emojis: {},
      guildOrder: p.guilds.map((g) => g.guild.id),
      channels: {},
      presences: p.presences,
      activities: p.activities ?? {},
      voice: Object.fromEntries(p.voiceStates.map((v) => [v.userId, v])),
      calls: Object.fromEntries(p.calls.map((c) => [c.channelId, c])),
      readStates: Object.fromEntries(p.readStates.map((r) => [r.channelId, r])),
      relationships: Object.fromEntries(p.relationships.map((r) => [r.userId, r])),
      blocked: Object.fromEntries((p.blockedIds ?? []).map((id) => [id, true as const])),
      typing: {},
    };
    next.users![p.user.id] = p.user;
    let acc: State = { ...s, ...next } as State;
    for (const b of p.guilds) acc = { ...acc, ...bundleState(acc, b) };
    const channels: Record<string, Channel> = {};
    for (const b of p.guilds) for (const c of b.channels) channels[c.id] = c;
    for (const c of p.privateChannels) channels[c.id] = c;
    // Keep loaded messages but mark them stale (we may have missed some while disconnected).
    // Messages still sending or failed (with Retry) stay too, so uploads in progress aren't lost.
    const messages: Record<string, ChannelMessages> = {};
    for (const [cid, cm] of Object.entries(s.messages)) {
      if (channels[cid]) messages[cid] = { ...cm, stale: true };
    }
    return { ...acc, channels, messages };
  });
}

// ------------------------------------------------------------------ users / presence

export function upsertUser(u: PublicUser) {
  set((s) => {
    const users = { ...s.users, [u.id]: { ...s.users[u.id], ...u } };
    const me = s.me && s.me.id === u.id ? { ...s.me, ...u } : s.me;
    return { users, me };
  });
}

export function setPresence(userId: string, status: PresenceStatus) {
  set((s) => ({ presences: { ...s.presences, [userId]: status } }));
}

export function setActivity(userId: string, activity: Activity | null) {
  set((s) => {
    const activities = { ...s.activities };
    if (activity) activities[userId] = activity;
    else delete activities[userId];
    return { activities };
  });
}

// ------------------------------------------------------------------ guilds

export function addGuild(p: GuildBundle & { users: PublicUser[]; presences: Record<string, PresenceStatus>; activities?: Record<string, Activity>; voiceStates: VoiceState[] }) {
  set((s) => {
    const channels = { ...s.channels };
    for (const c of p.channels) channels[c.id] = c;
    const users = { ...s.users };
    for (const u of p.users) users[u.id] = u;
    const voice = { ...s.voice };
    for (const v of p.voiceStates) voice[v.userId] = v;
    return {
      ...bundleState(s, p),
      guildOrder: s.guildOrder.includes(p.guild.id) ? s.guildOrder : [...s.guildOrder, p.guild.id],
      channels,
      users,
      presences: { ...s.presences, ...p.presences },
      activities: { ...s.activities, ...p.activities },
      voice,
    };
  });
}

export function updateGuild(g: Guild) {
  set((s) => ({ guilds: { ...s.guilds, [g.id]: g } }));
}

export function removeGuild(id: string) {
  set((s) => {
    const guilds = { ...s.guilds };
    delete guilds[id];
    const channels = Object.fromEntries(Object.entries(s.channels).filter(([, c]) => c.guildId !== id));
    const messages = Object.fromEntries(Object.entries(s.messages).filter(([cid]) => channels[cid]));
    const voice = Object.fromEntries(Object.entries(s.voice).filter(([, v]) => v.guildId !== id));
    const { [id]: _r, ...roles } = s.roles;
    const { [id]: _m, ...members } = s.members;
    const { [id]: _e, ...emojis } = s.emojis;
    return { guilds, channels, messages, voice, roles, members, emojis, guildOrder: s.guildOrder.filter((g) => g !== id) };
  });
}

export function upsertRole(r: Role) {
  set((s) => ({ roles: { ...s.roles, [r.guildId]: { ...s.roles[r.guildId], [r.id]: r } } }));
}

export function removeRole(guildId: string, id: string) {
  set((s) => {
    const list = { ...s.roles[guildId] };
    delete list[id];
    return { roles: { ...s.roles, [guildId]: list } };
  });
}

export function upsertEmoji(e: CustomEmoji) {
  set((s) => ({ emojis: { ...s.emojis, [e.guildId]: { ...s.emojis[e.guildId], [e.id]: e } } }));
}

export function removeEmoji(guildId: string, id: string) {
  set((s) => {
    const list = { ...s.emojis[guildId] };
    delete list[id];
    return { emojis: { ...s.emojis, [guildId]: list } };
  });
}

export function upsertMember(m: Member, user?: PublicUser, presence?: PresenceStatus) {
  set((s) => ({
    members: { ...s.members, [m.guildId]: { ...s.members[m.guildId], [m.userId]: m } },
    users: user ? { ...s.users, [user.id]: user } : s.users,
    presences: presence ? { ...s.presences, [m.userId]: presence } : s.presences,
  }));
}

export function removeMember(guildId: string, userId: string) {
  set((s) => {
    const list = { ...s.members[guildId] };
    delete list[userId];
    return { members: { ...s.members, [guildId]: list } };
  });
}

// ------------------------------------------------------------------ channels

export function upsertChannel(c: Channel) {
  set((s) => ({ channels: { ...s.channels, [c.id]: { ...s.channels[c.id], ...c } } }));
}

export function removeChannel(id: string) {
  set((s) => {
    const channels = { ...s.channels };
    delete channels[id];
    const messages = { ...s.messages };
    delete messages[id];
    return { channels, messages };
  });
}

// ------------------------------------------------------------------ messages

export function setChannelMessages(channelId: string, fn: (cm: ChannelMessages) => ChannelMessages) {
  set((s) => ({ messages: { ...s.messages, [channelId]: fn(s.messages[channelId] ?? emptyChannelMessages()) } }));
}

/**
 * Merge fetched messages into a channel's list.
 * - replace: drop the loaded messages and show only these (plus anything still sending or failed).
 * - refresh: these are the newest page, fetched after a reconnect. If they overlap what's loaded,
 *   keep the older history (and the scroll position) and drop messages deleted in the gap;
 *   otherwise (a big gap) replace.
 * Messages that arrived live while the request was running (newer than the newest fetched) are kept.
 */
export function mergeMessages(
  channelId: string,
  incoming: Message[],
  opts: { hasMoreOlder?: boolean; hasNewer?: boolean; replace?: boolean; refresh?: boolean; keepStale?: boolean } = {},
) {
  setChannelMessages(channelId, (cm) => {
    const fetched = new Set(incoming.map((m) => m.id));
    const nonces = new Set(incoming.map((m) => m.nonce).filter(Boolean));
    let newest = '0';
    let oldest: string | null = null;
    for (const m of incoming) {
      if (snowGt(m.id, newest)) newest = m.id;
      if (oldest === null || snowGt(oldest, m.id)) oldest = m.id;
    }
    const local = (m: ChatMessage) => m.pending || m.failed;
    let replace = !!opts.replace;
    let hasMore = opts.hasMoreOlder ?? cm.hasMore;
    if (opts.refresh) {
      const loadedNewest = cm.items.filter((m) => !local(m) && !snowGt(m.id, newest)).reduce((a, m) => (snowGt(m.id, a) ? m.id : a), '0');
      const overlaps = oldest !== null && loadedNewest !== '0' && !snowGt(oldest, loadedNewest);
      if (!overlaps) replace = true;
      else if (opts.hasMoreOlder) hasMore = cm.hasMore; // older history is still loaded
    }
    const hasNewer = opts.hasNewer ?? (replace || opts.refresh ? false : cm.hasNewer);
    const base = cm.items.filter((m) => {
      if (local(m)) return !(m.nonce && nonces.has(m.nonce)); // the server already has it
      // Still looking at old messages: anything past this page sits after a gap. Drop it; it comes
      // back in order when the newer pages load, so nothing in between is skipped.
      if (hasNewer && incoming.length > 0 && snowGt(m.id, newest)) return false;
      if (replace) return incoming.length > 0 && snowGt(m.id, newest);
      if (opts.refresh && oldest !== null && !snowGt(oldest, m.id) && !snowGt(m.id, newest)) return fetched.has(m.id); // deleted in the gap
      return true;
    });
    const map = new Map<string, ChatMessage>();
    for (const m of base) map.set(m.id, m);
    for (const m of incoming) map.set(m.id, m);
    return {
      ...cm,
      items: sortMessages([...map.values()]),
      hasMore,
      hasNewer,
      loaded: true,
      loading: false,
      // Only a fresh newest page (or a full replace) brings a stale room up to date; older pages don't.
      stale: (replace || opts.refresh) && !opts.keepStale ? false : cm.stale,
    };
  });
}

export function addMessage(m: Message) {
  set((s) => {
    const ch = s.channels[m.channelId];
    const channels = ch && snowGt(m.id, ch.lastMessageId) ? { ...s.channels, [m.channelId]: { ...ch, lastMessageId: m.id } } : s.channels;
    const typing = s.typing[m.channelId]?.[m.authorId ?? '']
      ? { ...s.typing, [m.channelId]: Object.fromEntries(Object.entries(s.typing[m.channelId]).filter(([u]) => u !== m.authorId)) }
      : s.typing;
    const cm = s.messages[m.channelId];
    // Not opened yet: the first load will fetch it. Still loading: merge it in now (the loader dedupes by id).
    if (!cm || (!cm.loaded && !cm.loading)) return { channels, typing };
    let items = cm.items;
    const mine = !!m.nonce && items.some((x) => (x.pending || x.failed) && x.nonce === m.nonce);
    if (m.nonce) items = items.filter((x) => !(x.pending || x.failed) || x.nonce !== m.nonce);
    // Looking at old messages (after a jump): don't add others' new messages after a gap; they load
    // when you scroll down or jump to the present. Your own stay, so a sent message never vanishes.
    if (cm.hasNewer && !mine) return { channels, typing, messages: items === cm.items ? s.messages : { ...s.messages, [m.channelId]: { ...cm, items } } };
    if (!items.some((x) => x.id === m.id)) items = sortMessages([...items, m]);
    return { channels, typing, messages: { ...s.messages, [m.channelId]: { ...cm, items } } };
  });
}

export function addPendingMessage(m: ChatMessage) {
  setChannelMessages(m.channelId, (cm) => ({ ...cm, items: [...cm.items, m] }));
}

export function patchPending(channelId: string, nonce: string, patch: Partial<ChatMessage>) {
  setChannelMessages(channelId, (cm) => ({
    ...cm,
    items: cm.items.map((m) => (m.nonce === nonce && (m.pending || m.failed) ? { ...m, ...patch } : m)),
  }));
}

export function dropPending(channelId: string, nonce: string) {
  setChannelMessages(channelId, (cm) => ({ ...cm, items: cm.items.filter((m) => !(m.nonce === nonce && (m.pending || m.failed))) }));
}

export function updateMessage(m: Message) {
  set((s) => {
    const cm = s.messages[m.channelId];
    if (!cm) return {};
    // Also refresh reply previews that point at this message
    const items = cm.items.map((x) => {
      if (x.id === m.id) return { ...x, ...m, nonce: x.nonce };
      if (x.replyToId === m.id && x.replyTo) {
        return { ...x, replyTo: { ...x.replyTo, content: m.content.slice(0, 300) } };
      }
      return x;
    });
    return { messages: { ...s.messages, [m.channelId]: { ...cm, items } } };
  });
}

export function deleteMessage(channelId: string, id: string, lastMessageId?: string | null) {
  set((s) => {
    const ch = s.channels[channelId];
    // The newest message went: the chat's "latest" moves back, so it no longer looks unread.
    const channels = ch && lastMessageId !== undefined && ch.lastMessageId === id ? { ...s.channels, [channelId]: { ...ch, lastMessageId } } : s.channels;
    const cm = s.messages[channelId];
    if (!cm) return channels === s.channels ? {} : { channels };
    const items = cm.items
      .filter((x) => x.id !== id)
      .map((x) => (x.replyToId === id ? { ...x, replyTo: null } : x));
    return { channels, messages: { ...s.messages, [channelId]: { ...cm, items } } };
  });
}

export function reactionChange(p: { messageId: string; channelId: string; emoji: string; userId: string }, add: boolean) {
  set((s) => {
    const cm = s.messages[p.channelId];
    if (!cm) return {};
    const items = cm.items.map((m) => {
      if (m.id !== p.messageId) return m;
      let reactions = m.reactions.map((r) => ({ ...r, userIds: [...r.userIds] }));
      const r = reactions.find((x) => x.emoji === p.emoji);
      if (add) {
        if (r) {
          if (!r.userIds.includes(p.userId)) r.userIds.push(p.userId);
        } else reactions.push({ emoji: p.emoji, userIds: [p.userId] });
      } else if (r) {
        r.userIds = r.userIds.filter((u) => u !== p.userId);
        reactions = reactions.filter((x) => x.userIds.length > 0);
      }
      return { ...m, reactions };
    });
    return { messages: { ...s.messages, [p.channelId]: { ...cm, items } } };
  });
}

// ------------------------------------------------------------------ read states

export function setReadState(r: ReadState) {
  set((s) => {
    const cur = s.readStates[r.channelId];
    const lastReadId = cur && snowGt(cur.lastReadId, r.lastReadId) ? cur.lastReadId : r.lastReadId;
    return { readStates: { ...s.readStates, [r.channelId]: { ...r, lastReadId } } };
  });
}

export function bumpMention(channelId: string) {
  set((s) => {
    const cur = s.readStates[channelId] ?? { channelId, lastReadId: '0', mentionCount: 0 };
    return { readStates: { ...s.readStates, [channelId]: { ...cur, mentionCount: cur.mentionCount + 1 } } };
  });
}

export function isUnread(s: State, channelId: string): boolean {
  const ch = s.channels[channelId];
  if (!ch?.lastMessageId) return false;
  return snowGt(ch.lastMessageId, s.readStates[channelId]?.lastReadId ?? '0');
}

// ------------------------------------------------------------------ typing / voice / calls / friends

export function setTyping(channelId: string, userId: string, until: number) {
  set((s) => ({ typing: { ...s.typing, [channelId]: { ...s.typing[channelId], [userId]: until } } }));
}

export function pruneTyping() {
  const now = Date.now();
  const t = getState().typing;
  let changed = false;
  const next: State['typing'] = {};
  for (const [cid, users] of Object.entries(t)) {
    const keep = Object.fromEntries(Object.entries(users).filter(([, until]) => until > now));
    if (Object.keys(keep).length !== Object.keys(users).length) changed = true;
    if (Object.keys(keep).length) next[cid] = keep;
  }
  if (changed) set({ typing: next });
}

export function setVoiceState(v: VoiceState) {
  set((s) => ({ voice: { ...s.voice, [v.userId]: v } }));
}

export function removeVoiceState(userId: string, channelId: string) {
  set((s) => {
    if (s.voice[userId]?.channelId !== channelId) return {};
    const voice = { ...s.voice };
    delete voice[userId];
    return { voice };
  });
}

export function setCall(c: CallState) {
  set((s) => ({ calls: { ...s.calls, [c.channelId]: c } }));
}

export function removeCall(channelId: string) {
  set((s) => {
    const calls = { ...s.calls };
    delete calls[channelId];
    return { calls };
  });
}

export function setRelationship(r: Relationship, user: PublicUser) {
  set((s) => ({ relationships: { ...s.relationships, [r.userId]: r }, users: { ...s.users, [user.id]: user } }));
}

export function setBlocked(userId: string, blocked: boolean, user?: PublicUser) {
  set((s) => {
    const next = { ...s.blocked };
    if (blocked) next[userId] = true;
    else delete next[userId];
    return { blocked: next, users: user ? { ...s.users, [user.id]: user } : s.users };
  });
}

export function isBlocked(userId: string | null | undefined): boolean {
  return !!userId && !!useStore.getState().blocked[userId];
}

export function removeRelationship(userId: string) {
  set((s) => {
    const relationships = { ...s.relationships };
    delete relationships[userId];
    return { relationships };
  });
}

export function setConnected(connected: boolean) {
  set({ connected });
}

// ------------------------------------------------------------------ selectors / helpers

export function displayName(s: State, userId: string | null | undefined, guildId?: string | null): string {
  if (!userId) return 'Deleted user';
  if (guildId) {
    const nick = s.members[guildId]?.[userId]?.nickname;
    if (nick) return nick;
  }
  const u = s.users[userId];
  return u?.displayName || u?.username || 'Unknown user';
}

/** The member's highest role that has a color */
export function roleColor(s: State, guildId: string | null | undefined, userId: string | null | undefined): string | undefined {
  if (!guildId || !userId) return undefined;
  const m = s.members[guildId]?.[userId];
  if (!m) return undefined;
  const roles = s.roles[guildId] ?? {};
  let best: Role | null = null;
  for (const id of m.roles) {
    const r = roles[id];
    if (r && r.color != null && (!best || r.position > best.position)) best = r;
  }
  return best?.color != null ? '#' + best.color.toString(16).padStart(6, '0') : undefined;
}

export function dmName(s: State, ch: Channel): string {
  if (ch.type === 'group_dm' && ch.name) return ch.name;
  const others = (ch.recipientIds ?? []).filter((id) => id !== s.me?.id);
  if (!others.length) return displayName(s, s.me?.id);
  return others.map((id) => displayName(s, id)).join(', ');
}

export function allEmojis(s: State): CustomEmoji[] {
  return Object.values(s.emojis).flatMap((m) => Object.values(m));
}
