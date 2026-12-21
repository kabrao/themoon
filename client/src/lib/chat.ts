import { ApiError, api, del, errorMessage, get, patch, post, put, upload } from './api';
import { shortcodeToEmoji } from './emoji';
import { snowGt } from './format';
import {
  addMessage,
  addPendingMessage,
  allEmojis,
  getState,
  mergeMessages,
  patchPending,
  reactionChange,
  setChannelMessages,
  setReadState,
  type ChatMessage,
} from './store';
import type { Channel, GifResult, Message } from './types';
import { sounds } from './sounds';
import { toast } from './ui';

const PAGE = 50;
/** Rooms where "load the newest page" was asked for while another page was loading. */
const latestWanted = new Set<string>();

/**
 * Load the newest page of a room. Does nothing if it's already loaded and up to date, unless
 * force (used by "Back to now" after looking at old messages).
 * After a reconnect (stale) it refreshes: overlapping history is kept, deleted messages dropped.
 * Messages still sending or failed always stay at the bottom.
 */
export async function loadLatest(channelId: string, force = false) {
  const cm = getState().messages[channelId];
  if (cm?.loading) {
    // Run it once the current page is in (for example you sent a message while older ones loaded).
    if (force) latestWanted.add(channelId);
    return;
  }
  if (cm?.loaded && cm.hasNewer && !force) {
    // Looking at old messages after a jump: stay there. Newer ones load on scroll or "Back to now".
    if (cm.stale) setChannelMessages(channelId, (c) => ({ ...c, stale: false }));
    return;
  }
  if (cm?.loaded && !cm.stale && !force) return;
  const jumpBack = !!cm?.hasNewer;
  const wasStale = !!cm?.stale;
  // hasNewer off right away so live messages that arrive during the request are kept.
  setChannelMessages(channelId, (c) => ({ ...c, loading: true, hasNewer: false }));
  try {
    const list = await get<Message[]>(`/channels/${channelId}/messages?limit=${PAGE}`);
    // Disconnected again while this was running? Keep it marked stale and fetch once more.
    const againStale = !wasStale && !!getState().messages[channelId]?.stale;
    mergeMessages(channelId, list, {
      hasMoreOlder: list.length >= PAGE,
      replace: jumpBack,
      refresh: !jumpBack && (wasStale || force),
      keepStale: againStale,
    });
    if (againStale) void loadLatest(channelId);
  } catch (err) {
    setChannelMessages(channelId, (c) => ({ ...c, loading: false, hasNewer: jumpBack || c.hasNewer }));
    toast(errorMessage(err), 'error');
  }
}

/** A reconnect happened while another page was loading: fetch the newest page now. */
function catchUpIfStale(channelId: string) {
  if (latestWanted.delete(channelId)) void loadLatest(channelId, true);
  else if (getState().messages[channelId]?.stale) void loadLatest(channelId);
}

/** After a jump to an old message: load the next page of newer messages. */
export async function loadNewer(channelId: string): Promise<boolean> {
  const cm = getState().messages[channelId];
  if (!cm || cm.loading || !cm.hasNewer) return false;
  const real = cm.items.filter((m) => !m.pending && !m.failed);
  const newest = real[real.length - 1];
  if (!newest) return false;
  setChannelMessages(channelId, (c) => ({ ...c, loading: true }));
  try {
    const list = await get<Message[]>(`/channels/${channelId}/messages?limit=${PAGE}&after=${newest.id}`);
    mergeMessages(channelId, list, { hasNewer: list.length >= PAGE });
    catchUpIfStale(channelId);
    return list.length > 0;
  } catch (err) {
    setChannelMessages(channelId, (c) => ({ ...c, loading: false }));
    catchUpIfStale(channelId);
    toast(errorMessage(err), 'error');
    return false;
  }
}

/** Load the messages around one message, replacing what's loaded (for jumping far back). */
export async function loadAround(channelId: string, messageId: string): Promise<boolean> {
  if (getState().messages[channelId]?.loading) return false;
  setChannelMessages(channelId, (c) => ({ ...c, loading: true }));
  try {
    const list = await get<Message[]>(`/channels/${channelId}/messages?limit=${PAGE}&around=${messageId}`);
    if (!list.some((m) => m.id === messageId)) {
      setChannelMessages(channelId, (c) => ({ ...c, loading: false }));
      return false;
    }
    // The server sends up to half+1 at or before the message and up to half after it.
    const half = Math.floor(PAGE / 2);
    const olderCount = list.filter((m) => !snowGt(m.id, messageId)).length;
    const newerCount = list.length - olderCount;
    const newestKnown = getState().channels[channelId]?.lastMessageId;
    const newest = list[list.length - 1]?.id;
    const hasNewer = newerCount >= half && !!newestKnown && !!newest && snowGt(newestKnown, newest);
    mergeMessages(channelId, list, { replace: true, hasMoreOlder: olderCount >= half + 1, hasNewer });
    catchUpIfStale(channelId);
    return true;
  } catch (err) {
    setChannelMessages(channelId, (c) => ({ ...c, loading: false }));
    catchUpIfStale(channelId);
    toast(errorMessage(err), 'error');
    return false;
  }
}

export async function loadOlder(channelId: string): Promise<boolean> {
  const cm = getState().messages[channelId];
  if (!cm || cm.loading || !cm.hasMore) return false;
  const oldest = cm.items.find((m) => !m.pending && !m.failed);
  if (!oldest) return false;
  setChannelMessages(channelId, (c) => ({ ...c, loading: true }));
  try {
    const list = await get<Message[]>(`/channels/${channelId}/messages?limit=${PAGE}&before=${oldest.id}`);
    mergeMessages(channelId, list, { hasMoreOlder: list.length >= PAGE });
    catchUpIfStale(channelId);
    return list.length > 0;
  } catch (err) {
    setChannelMessages(channelId, (c) => ({ ...c, loading: false }));
    toast(errorMessage(err), 'error');
    return false;
  }
}

/**
 * Get a message into memory (for jumping to a reply, a search result or a pin).
 * Close by: load a few older pages, keeping the history. Further back: load the messages
 * around it instead.
 */
export async function loadUntil(channelId: string, messageId: string): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    const cm = getState().messages[channelId];
    if (cm?.items.some((m) => m.id === messageId)) return true;
    const real = cm?.items.filter((m) => !m.pending && !m.failed) ?? [];
    const oldest = real[0]?.id;
    const newest = real[real.length - 1]?.id;
    // Inside what's loaded but not here: deleted.
    if (oldest && newest && snowGt(messageId, oldest) && (!cm?.hasNewer || !snowGt(messageId, newest))) return false;
    if (!cm?.hasMore || (oldest && snowGt(messageId, oldest))) break; // newer than the loaded window
    if (!(await loadOlder(channelId))) break;
  }
  if (getState().messages[channelId]?.items.some((m) => m.id === messageId)) return true;
  return loadAround(channelId, messageId);
}

// ------------------------------------------------------------------ encoding

function splitCode(text: string): { code: boolean; text: string }[] {
  const out: { code: boolean; text: string }[] = [];
  const re = /```[\s\S]*?```|`[^`\n]+`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ code: false, text: text.slice(last, m.index) });
    out.push({ code: true, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ code: false, text: text.slice(last) });
  return out;
}

/** Turn what people type (@name, #channel, :emoji:) into the tokens the server understands. */
export function encodeContent(text: string, channel: Channel): string {
  const s = getState();
  const guildId = channel.guildId;
  const audience: string[] = guildId ? Object.keys(s.members[guildId] ?? {}) : (channel.recipientIds ?? []);
  const byUsername = new Map<string, string>();
  for (const id of audience) {
    const u = s.users[id];
    if (u) byUsername.set(u.username, id);
  }
  const roles = guildId ? Object.values(s.roles[guildId] ?? {}).filter((r) => !r.isDefault) : [];
  const channels = guildId ? Object.values(s.channels).filter((c) => c.guildId === guildId && c.type !== 'category') : [];
  const emojis = allEmojis(s).sort((a, b) => (a.guildId === guildId ? -1 : 0) - (b.guildId === guildId ? -1 : 0));

  return splitCode(text)
    .map((part) => {
      if (part.code) return part.text;
      let t = part.text;
      t = t.replace(/(<a?:\w+:\d+>)|:([A-Za-z0-9_+-]{2,32}):/g, (all, token, name) => {
        if (token) return token;
        const custom = emojis.find((e) => e.name === name);
        if (custom) return `<${custom.animated ? 'a' : ''}:${custom.name}:${custom.id}>`;
        return shortcodeToEmoji(name) ?? all;
      });
      t = t.replace(/(^|[\s(])@([a-z0-9_.]{2,32})(?![a-z0-9_])/g, (all, pre, name) => {
        if (name === 'everyone' || name === 'here') return all;
        const id = byUsername.get(name);
        if (id) return `${pre}<@${id}>`;
        const role = roles.find((r) => r.name.toLowerCase() === name.toLowerCase());
        return role ? `${pre}<@&${role.id}>` : all;
      });
      t = t.replace(/(^|[\s(])#([^\s#<>]{1,100})/g, (all, pre, name) => {
        const ch = channels.find((c) => c.name === name);
        return ch ? `${pre}<#${ch.id}>` : all;
      });
      return t;
    })
    .join('');
}

/** The reverse, for the edit box. */
export function decodeContent(text: string, guildId: string | null): string {
  const s = getState();
  return splitCode(text)
    .map((part) =>
      part.code
        ? part.text
        : part.text
            .replace(/<@!?(\d{1,20})>/g, (all, id) => (s.users[id] ? `@${s.users[id].username}` : all))
            .replace(/<#(\d{1,20})>/g, (all, id) => (s.channels[id] ? `#${s.channels[id].name}` : all))
            .replace(/<@&(\d{1,20})>/g, (all, id) => {
              const r = guildId ? s.roles[guildId]?.[id] : null;
              return r && !/\s/.test(r.name) ? `@${r.name}` : all;
            })
            .replace(/<a?:(\w+):\d+>/g, (all, name) => (allEmojis(s).some((e) => e.name === name) ? `:${name}:` : all)),
    )
    .join('');
}

// ------------------------------------------------------------------ sending

const retries = new Map<string, () => Promise<void>>();

function nonce() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export async function sendMessage(
  channel: Channel,
  opts: { content: string; files?: File[]; replyToId?: string | null; replyPing?: boolean; gif?: GifResult | null },
) {
  const s = getState();
  const me = s.me;
  if (!me) return;
  const n = nonce();
  const files = opts.files ?? [];
  // Looking at old messages after a jump: go back to the present so the new message shows in place.
  if (s.messages[channel.id]?.hasNewer) void loadLatest(channel.id, true);
  const content = opts.content.trim() ? encodeContent(opts.content, channel).trim() : '';
  const provider = s.config?.gifProvider ?? 'klipy';
  const replyTarget = opts.replyToId ? s.messages[channel.id]?.items.find((m) => m.id === opts.replyToId) : null;
  const pending: ChatMessage = {
    id: `pending-${n}`,
    channelId: channel.id,
    guildId: channel.guildId,
    authorId: me.id,
    type: opts.replyToId ? 'reply' : 'default',
    content,
    attachments: [],
    embeds: opts.gif ? [{ type: 'gif', provider, ...opts.gif }] : [],
    reactions: [],
    mentions: [],
    mentionRoles: [],
    mentionEveryone: false,
    replyToId: opts.replyToId ?? null,
    replyTo: replyTarget
      ? { id: replyTarget.id, authorId: replyTarget.authorId, content: replyTarget.content.slice(0, 300), hasAttachments: replyTarget.attachments.length > 0, hasEmbeds: replyTarget.embeds.length > 0 }
      : null,
    pinned: false,
    editedAt: null,
    createdAt: new Date().toISOString(),
    nonce: n,
    pending: true,
    progress: files.length ? 0 : undefined,
    localFiles: files.map((f) => ({ name: f.name, size: f.size })),
  };
  addPendingMessage(pending);
  sounds.send();

  const body = { content, nonce: n, replyToId: opts.replyToId ?? null, replyPing: opts.replyPing ?? true, gif: opts.gif ? { provider, ...opts.gif } : null };
  const attempt = async () => {
    patchPending(channel.id, n, { pending: true, failed: false, error: undefined, progress: files.length ? 0 : undefined });
    try {
      let msg: Message;
      if (files.length) {
        const form = new FormData();
        form.append('payload_json', JSON.stringify(body));
        for (const f of files) form.append('files', f, f.name);
        msg = await upload<Message>('POST', `/channels/${channel.id}/messages`, form, (p) => patchPending(channel.id, n, { progress: p }));
      } else {
        // Don't leave a message on "sending" for minutes on a dead connection: give up after 15 s and
        // show Retry. Sending again is safe, the server spots the same nonce and won't make a copy.
        msg = await api<Message>('POST', `/channels/${channel.id}/messages`, body, { timeoutMs: 15_000 });
      }
      retries.delete(n);
      offline.delete(n);
      addMessage({ ...msg, nonce: n });
    } catch (err) {
      // One error per failure: the message itself says why and offers Try again (no toast as well).
      patchPending(channel.id, n, { pending: false, failed: true, error: errorMessage(err) });
      // Lost connection: try again by itself once the app is back online (see retryOfflineSends).
      if (err instanceof ApiError && err.status === 0) offline.set(n, Date.now());
      else offline.delete(n);
      // If you've moved to another chat meanwhile, the inline line can't be seen: say so once.
      if (!location.pathname.endsWith(`/${channel.id}`)) {
        toast(`A message to ${channel.name ? channel.name : 'a chat'} didn't send.`, 'error');
      }
    }
  };
  retries.set(n, attempt);
  await attempt();
}

export function retrySend(n: string) {
  void retries.get(n)?.();
}

export function forgetRetry(n: string) {
  retries.delete(n);
  offline.delete(n);
}

/** Messages that failed only because the connection was down, and when. */
const offline = new Map<string, number>();

/**
 * Back online (the live connection reconnected): send what failed while offline, in order. Only
 * recent ones: the server spots a repeat for 10 minutes, so older ones wait for a tap on Retry.
 */
export async function retryOfflineSends() {
  const todo = [...offline].filter(([, at]) => Date.now() - at < 9 * 60_000).map(([n]) => n);
  offline.clear();
  for (const n of todo) await retries.get(n)?.();
}

/** Save an edit. Returns false (after showing why) if it didn't go through. */
export async function editMessage(m: Message, text: string, channel: Channel): Promise<boolean> {
  const content = encodeContent(text, channel).trim();
  try {
    await patch(`/channels/${m.channelId}/messages/${m.id}`, { content });
    return true;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return false;
  }
}

export async function deleteMessageApi(m: Message) {
  try {
    await del(`/channels/${m.channelId}/messages/${m.id}`);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export async function toggleReaction(m: Message, emoji: string) {
  const me = getState().me?.id;
  if (!me) return;
  const has = m.reactions.find((r) => r.emoji === emoji)?.userIds.includes(me);
  const p = { messageId: m.id, channelId: m.channelId, emoji, userId: me };
  reactionChange(p, !has);
  try {
    const path = `/channels/${m.channelId}/messages/${m.id}/reactions/${encodeURIComponent(emoji)}`;
    if (has) await del(path);
    else await put(path);
  } catch (err) {
    reactionChange(p, !!has);
    toast(errorMessage(err), 'error');
  }
}

const ackTimers = new Map<string, ReturnType<typeof setTimeout>>();
const lastAcked = new Map<string, string>();

/** Mark a channel read up to a message (debounced). */
export function ack(channelId: string, messageId: string) {
  const s = getState();
  const rs = s.readStates[channelId];
  if (rs && !snowGt(messageId, rs.lastReadId) && rs.mentionCount === 0) return;
  if (lastAcked.get(channelId) === messageId && (rs?.mentionCount ?? 0) === 0) return;
  setReadState({ channelId, lastReadId: messageId, mentionCount: 0 });
  clearTimeout(ackTimers.get(channelId));
  ackTimers.set(
    channelId,
    setTimeout(() => {
      lastAcked.set(channelId, messageId);
      post(`/channels/${channelId}/ack`, { messageId }).catch(() => {});
    }, 600),
  );
}

export async function togglePin(m: Message) {
  try {
    if (m.pinned) await del(`/channels/${m.channelId}/pins/${m.id}`);
    else await put(`/channels/${m.channelId}/pins/${m.id}`);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}
