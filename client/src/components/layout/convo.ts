import { useEffect, useState } from 'react';
import { snowCmp, snowflakeTime } from '../../lib/format';
import { dmName, displayName, isUnread, type State } from '../../lib/store';
import type { Channel, Guild } from '../../lib/types';
import { plainPreview } from '../chat/MessageContent';
import { sortChannels } from './bits';

export const isDmType = (c: Channel) => c.type === 'dm' || c.type === 'group_dm';

/** Re-renders every `ms` so relative times and warmth stay true. */
export function useNow(ms = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function shortAgo(at: number, now: number): string {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const d = new Date(at);
  if (s < 6 * 86400) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** 1 right after a message, fading to 0 over a day. */
export function warmth(at: number, now: number): number {
  if (!at) return 0;
  const minutes = Math.max(0, (now - at) / 60000);
  return Math.max(0, Math.min(1, 1 - Math.log10(1 + minutes) / Math.log10(1 + 1440)));
}

export interface ConvoInfo {
  id: string;
  type: Channel['type'];
  name: string;
  guild: Pick<Guild, 'id' | 'name' | 'icon' | 'iconAnimated'> | null;
  other: string | null;
  members: number;
  unread: boolean;
  mentions: number;
  call: boolean;
  lastAt: number;
  lastAuthor: string | null;
  preview: string;
  /** the last line split in two, so a list can bold who said it */
  who: string;
  text: string;
  typing: { id: string; name: string }[];
  voice: string[];
}

/** Everything a chat moon or a list row needs to know about one conversation. */
export function convoInfo(s: State, id: string): ConvoInfo | null {
  const c = s.channels[id];
  if (!c) return null;
  const meId = s.me?.id;
  const other = c.type === 'dm' ? ((c.recipientIds ?? []).find((u) => u !== meId) ?? null) : null;
  const items = s.messages[id]?.items ?? [];
  let last = null;
  for (let i = items.length - 1; i >= 0; i--) if (!items[i].failed) { last = items[i]; break; }
  const typing = Object.entries(s.typing[id] ?? {})
    .filter(([u, until]) => u !== meId && until > Date.now())
    .map(([u]) => ({ id: u, name: displayName(s, u, c.guildId) }));
  let preview = '';
  let who = '';
  let text = '';
  if (last) {
    const happened: Record<string, string> = { member_join: 'joined', call: 'started a call', pin: 'pinned a message', group_add: 'added someone', group_remove: 'left the group', group_rename: 'renamed the group' };
    text =
      last.type !== 'default' && last.type !== 'reply'
        ? (happened[last.type] ?? '')
        : last.content
          ? plainPreview(last.content, c.guildId)
          : last.attachments.length || last.localFiles?.length
            ? 'Sent a file'
            : last.embeds.length
              ? 'Sent a GIF'
              : '';
    who = last.authorId === meId ? 'You' : c.type === 'dm' ? '' : displayName(s, last.authorId ?? '', c.guildId);
    preview = who ? `${who}: ${text}` : text;
  }
  const g = c.guildId ? s.guilds[c.guildId] : null;
  return {
    id,
    type: c.type,
    name: c.guildId ? c.name : dmName(s, c),
    guild: g ? { id: g.id, name: g.name, icon: g.icon, iconAnimated: g.iconAnimated } : null,
    other,
    members: c.recipientIds?.length ?? 0,
    unread: c.type !== 'voice' && isUnread(s, id),
    mentions: s.readStates[id]?.mentionCount ?? 0,
    call: !!s.calls[id],
    lastAt: c.lastMessageId ? snowflakeTime(c.lastMessageId) : 0,
    lastAuthor: last?.authorId ?? other,
    preview,
    who,
    text,
    typing,
    voice:
      c.type === 'voice'
        ? Object.values(s.voice)
            .filter((v) => v.channelId === id)
            .sort((a, b) => (a.joinedAt < b.joinedAt ? -1 : 1))
            .map((v) => v.userId)
        : [],
  };
}

/** Chats and topics you're part of, the most recent first. lens: 'all', 'chats' or a space id. */
export function convoIds(s: State, lens: string, activeId: string | null): string[] {
  const dmVisible = (c: Channel) => !c.hidden || c.id === activeId || (s.readStates[c.id]?.mentionCount ?? 0) > 0;
  if (lens !== 'all' && lens !== 'chats') {
    // a space: its topics and rooms in their own order, groups flattened
    const own = Object.values(s.channels).filter((c) => c.guildId === lens);
    const cats = own.filter((c) => c.type === 'category').sort((a, b) => a.position - b.position);
    const loose = sortChannels(own.filter((c) => c.type !== 'category' && (!c.parentId || !cats.some((k) => k.id === c.parentId))));
    return [...loose, ...cats.flatMap((cat) => sortChannels(own.filter((c) => c.parentId === cat.id && c.type !== 'category')))].map((c) => c.id);
  }
  return Object.values(s.channels)
    .filter((c) => (isDmType(c) ? dmVisible(c) : lens === 'all' && c.type === 'text' && !!c.guildId && !!s.guilds[c.guildId]))
    .sort((a, b) => snowCmp(b.lastMessageId ?? '0', a.lastMessageId ?? '0'))
    .map((c) => c.id);
}

export interface LiveRoom {
  id: string;
  guildId: string | null;
  name: string;
  where: string;
  people: string[];
}

/** Rooms and calls with people in them right now, the busiest first. */
export function liveRooms(s: State): LiveRoom[] {
  const rooms = new Map<string, LiveRoom>();
  for (const v of Object.values(s.voice)) {
    const ch = s.channels[v.channelId];
    if (!ch) continue;
    const r = rooms.get(ch.id) ?? { id: ch.id, guildId: ch.guildId, name: ch.guildId ? ch.name : dmName(s, ch), where: ch.guildId ? (s.guilds[ch.guildId]?.name ?? '') : 'Call', people: [] };
    r.people.push(v.userId);
    rooms.set(ch.id, r);
  }
  return [...rooms.values()].sort((a, b) => b.people.length - a.people.length);
}

export const convoPath = (c: { id: string; guild: { id: string } | null }) => (c.guild ? `/channels/${c.guild.id}/${c.id}` : `/channels/@me/${c.id}`);

/**
 * Every chat you're in: direct chats, groups, and topics that have had any talk. The ones with
 * something new come first (newest first), then everything else (newest first).
 */
export function allChats(s: State): { waiting: string[]; earlier: string[] } {
  const ids = convoIds(s, 'all', null).filter((id) => {
    const c = s.channels[id];
    return !!c && (isDmType(c) || !!c.lastMessageId);
  });
  const waiting: string[] = [];
  const earlier: string[] = [];
  for (const id of ids) ((s.readStates[id]?.mentionCount ?? 0) > 0 || isUnread(s, id) ? waiting : earlier).push(id);
  return { waiting, earlier };
}

/** What kind of chat a row is, in a few words: "Chat", "Group chat" (the same words as the quick switcher) or the space's name. */
export function chatKind(info: ConvoInfo): string {
  if (info.type === 'dm') return 'Chat';
  if (info.type === 'group_dm') return 'Group chat';
  return info.guild?.name ?? '';
}
