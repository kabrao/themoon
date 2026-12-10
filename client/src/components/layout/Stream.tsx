import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronDown, Headphones, MessagesSquare, Plus, Search, SquarePen, UserPlus, Users } from 'lucide-react';
import { cn, snowCmp, snowflakeTime } from '../../lib/format';
import { useFlip } from '../../lib/flip';
import { useGlide } from '../../lib/glide';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { sigStyle } from '../../lib/signature';
import { dmName, displayName, isUnread, jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { openModal, openSheet, openSwitcher, setLens, useUI } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, GuildIcon } from '../Avatar';
import { plainPreview } from '../chat/MessageContent';
import { openDm } from '../profile/ProfilePopout';
import { channelMenu, useSpaceMenu } from '../space/spaceMenu';
import { MenuList, Popover, Tooltip, openContextMenu } from '../ui';
import { VoiceAvatar } from '../voice/VoiceAvatar';
import { UserCard, VoiceCapsule } from './Controls';
import { Rail } from './Rail';
import { avatarGradient } from '../Avatar';
import { CountBadge, GroupIcon, dmMentions, sortChannels, spaceBadge } from './bits';

/** Re-renders every `ms` so relative times and warmth stay true. */
function useNow(ms = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function shortAgo(at: number, now: number): string {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const d = new Date(at);
  if (s < 6 * 86400) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** 1 right after a message, fading to 0 over a day. */
function warmth(at: number, now: number): number {
  if (!at) return 0;
  const minutes = Math.max(0, (now - at) / 60000);
  return Math.max(0, Math.min(1, 1 - Math.log10(1 + minutes) / Math.log10(1 + 1440)));
}

const isDmType = (c: Channel) => c.type === 'dm' || c.type === 'group_dm';

/**
 * The stream: every chat and topic you're part of in one list, the busiest on top.
 * Spaces are lenses on it (chips at the top), not separate places you have to visit.
 */
export function Stream({ activeId, routeGuildId, className }: { activeId: string | null; routeGuildId: string | null; className?: string }) {
  const rawLens = useUI((s) => s.lens);
  const guildIds = useStore((s) => s.guildOrder);
  const lens = rawLens === 'all' || rawLens === 'chats' || guildIds.includes(rawLens) ? rawLens : 'all';
  const guildLens = lens !== 'all' && lens !== 'chats' ? lens : null;

  // follow where you went: opening a topic in another space shows that space
  const activeIsDm = useStore((s) => (activeId ? !s.channels[activeId]?.guildId : false));
  useEffect(() => {
    const cur = useUI.getState().lens;
    if (routeGuildId && cur !== 'all' && cur !== routeGuildId) useUI.setState({ lens: routeGuildId });
    if (activeId && activeIsDm && cur !== 'all' && cur !== 'chats') useUI.setState({ lens: 'chats' });
  }, [routeGuildId, activeId, activeIsDm]);

  return (
    <aside className={cn('flex min-h-0', className)} aria-label="Your chats and spaces">
      <Rail lens={lens} />
      <div className="aurora flex-1 min-w-0 flex flex-col min-h-0">
        {guildLens ? <SpaceBar key={guildLens} guildId={guildLens} /> : <ListHeader lens={lens} />}
        {lens === 'all' ? <NowRow /> : null}
        <div key={lens} className="view-in flex-1 min-h-0 overflow-y-auto scroll-thin pb-3">
          {guildLens ? <SpaceList guildId={guildLens} activeId={activeId} /> : <FlatList lens={lens} activeId={activeId} />}
        </div>
        <div className="shrink-0 p-2 pt-1 space-y-2">
          <StreamVoice />
          <UserCard />
        </div>
      </div>
    </aside>
  );
}

function ListHeader({ lens }: { lens: string }) {
  return (
    <div className="shrink-0 px-3 pt-4 pb-2">
      <div className="flex items-center gap-2 px-1">
        <h2 className="font-display text-[22px] font-semibold leading-none flex-1">{lens === 'chats' ? 'Chats' : 'Home'}</h2>
        <Tooltip label="New chat">
          <button onClick={() => openModal({ type: 'newDm' })} aria-label="New chat" className="press w-9 h-9 rounded-[10px] text-dust hover:text-ink hover:bg-moon flex items-center justify-center">
            <SquarePen size={17} />
          </button>
        </Tooltip>
      </div>
      <button
        onClick={() => openSwitcher()}
        className="press mt-3 w-full h-9 px-3 rounded-[10px] bg-night-0/60 ring-1 ring-inset ring-white/[0.06] text-shade hover:text-dust hover:ring-white/[0.12] flex items-center gap-2 text-[13px]"
      >
        <Search size={15} className="shrink-0" />
        <span className="truncate">Find a chat, topic or friend</span>
        <kbd className="ml-auto text-[10.5px] font-sans text-shade px-1.5 h-5 leading-5 rounded-md bg-white/[0.06] max-md:hidden">Ctrl K</kbd>
      </button>
    </div>
  );
}

function SectionLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1 px-3 pt-4 pb-1.5 text-[12px] font-semibold text-shade select-none">
      <span className="flex-1 truncate">{children}</span>
      {action}
    </div>
  );
}

// ------------------------------------------------------------------ friends who are around

function NowRow() {
  const navigate = useNavigate();
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  const friends = useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline')
        .map((r) => {
          const v = Object.values(s.voice).find((x) => x.userId === r.userId);
          const ch = v ? s.channels[v.channelId] : null;
          const custom = s.users[r.userId]?.customStatus ?? '';
          return {
            id: r.userId,
            name: displayName(s, r.userId, null),
            busy: !!ch || !!custom,
            what: ch ? `In ${ch.guildId ? ch.name : 'a call'}` : custom,
          };
        })
        .sort((a, b) => Number(b.busy) - Number(a.busy) || a.name.localeCompare(b.name)),
    jsonEq,
  );
  return (
    <div
      className="shrink-0 flex gap-0.5 px-2 pt-1 pb-1 overflow-x-auto scroll-none"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
      aria-label="Friends around now"
    >
      <button onClick={() => openSheet({ type: 'friends' })} className="press shrink-0 w-[60px] flex flex-col items-center gap-1 pt-1 text-dust hover:text-regolith">
        <span className="relative w-11 h-11 rounded-full bg-white/[0.06] ring-1 ring-inset ring-white/[0.06] flex items-center justify-center">
          <Users size={19} />
          <CountBadge count={pending} className="absolute -top-1 -right-1 border-2 border-night-1" />
        </span>
        <span className="text-[11px]">Friends</span>
      </button>
      {friends.map((f) => (
        <Tooltip key={f.id} label={f.what ? `${f.name}: ${f.what}` : f.name}>
          <button onClick={() => void openDm(f.id, navigate)} className="press shrink-0 w-[60px] flex flex-col items-center gap-1 pt-1 group">
            <span className={cn('rounded-full', f.busy && 'orbit')} style={sigStyle(f.id)}>
              <Avatar userId={f.id} size={44} status cutout="var(--color-night-1)" />
            </span>
            <span className="text-[11px] text-dust group-hover:text-regolith truncate max-w-full">{f.name}</span>
          </button>
        </Tooltip>
      ))}
      {friends.length === 0 ? <p className="self-center text-xs text-shade pl-1">No friends online right now.</p> : null}
    </div>
  );
}

// ------------------------------------------------------------------ lenses

function LensBar({ lens }: { lens: string }) {
  const ids = useStore((s) => s.guildOrder);
  const chats = useStore(dmMentions);
  const row = useRef<HTMLDivElement>(null);
  const glide = useGlide(row, lens);
  return (
    <div
      ref={row}
      role="tablist"
      aria-label="Show"
      className="relative shrink-0 flex items-center gap-1 px-3 pb-2 overflow-x-auto scroll-none"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
    >
      {glide ? <span style={glide} className="rounded-full bg-moon shadow-[0_1px_0_0_rgb(255_255_255/0.35)_inset,0_4px_18px_-6px_var(--accent-glow)]" aria-hidden /> : null}
      <Chip id="all" active={lens === 'all'}>
        Everything
      </Chip>
      <Chip id="chats" active={lens === 'chats'} badge={chats}>
        Chats
      </Chip>
      {ids.map((id) => (
        <SpaceChip key={id} id={id} active={lens === id} />
      ))}
      <Tooltip label="Start or join a space">
        <button
          onClick={() => openModal({ type: 'createGuild' })}
          aria-label="Start or join a space"
          className="press shrink-0 w-8 h-8 rounded-full border border-dashed border-white/15 text-shade hover:text-moon hover:border-moon/50 flex items-center justify-center"
        >
          <Plus size={15} />
        </button>
      </Tooltip>
    </div>
  );
}

function Chip({ id, active, badge = 0, dot, children }: { id: string; active: boolean; badge?: number; dot?: boolean; children: React.ReactNode }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      data-glide={id}
      onClick={() => setLens(id)}
      className={cn(
        'press relative shrink-0 h-8 rounded-full flex items-center gap-1.5 px-3 text-[13px] font-medium whitespace-nowrap',
        active ? 'text-ink' : 'text-dust hover:text-regolith bg-white/[0.05] hover:bg-white/[0.09]',
      )}
    >
      {children}
      {badge ? <CountBadge count={badge} /> : dot && !active ? <span className="w-1.5 h-1.5 rounded-full bg-moon" /> : null}
    </button>
  );
}

function SpaceChip({ id, active }: { id: string; active: boolean }) {
  const g = useStore((s) => s.guilds[id]);
  const badge = useStore((s) => spaceBadge(s, id), jsonEq);
  if (!g) return null;
  return (
    <Chip id={id} active={active} badge={badge.mentions} dot={badge.unread}>
      <GuildIcon guild={g} size={20} className="!rounded-md -ml-1.5" />
      <span className="max-w-[120px] truncate">{g.name}</span>
    </Chip>
  );
}

// ------------------------------------------------------------------ a space's own bar

function spaceTint(id: string) {
  // the first color stop of the space's own gradient
  const m = /oklch\([^)]*\)/.exec(avatarGradient(id));
  return m ? m[0] : 'transparent';
}

function SpaceBar({ guildId }: { guildId: string }) {
  const guild = useStore((s) => s.guilds[guildId]);
  const online = useStore((s) => Object.keys(s.members[guildId] ?? {}).filter((u) => (s.presences[u] ?? 'offline') !== 'offline'), jsonEq);
  const total = useStore((s) => Object.keys(s.members[guildId] ?? {}).length);
  const perms = useGuildPerms(guildId);
  const items = useSpaceMenu(guildId);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  if (!guild) return null;
  return (
    <div className="fade-in relative shrink-0 px-2 pt-2 pb-2 flex items-center gap-1 border-b border-white/[0.06]" style={{ background: `linear-gradient(180deg, color-mix(in oklab, ${spaceTint(guildId)} 26%, transparent), transparent)` }}>
      <button
        onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())}
        aria-haspopup="menu"
        className={cn('press flex-1 min-w-0 flex items-center gap-2.5 rounded-xl p-1 pr-2 text-left hover:bg-white/[0.05]', menu && 'bg-white/[0.07]')}
      >
        <GuildIcon guild={guild} size={40} className="!rounded-[13px] shadow-rise" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="font-display text-[17px] font-semibold truncate">{guild.name}</span>
            <ChevronDown size={15} className={cn('text-shade shrink-0 transition-transform duration-300', menu && 'rotate-180')} />
          </span>
          <span className="flex items-center gap-1.5 text-[11.5px] text-dust leading-tight mt-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-mint" />
            {online.length} online, {total} {total === 1 ? 'person' : 'people'}
          </span>
        </span>
      </button>
      {can(perms, Permissions.CREATE_INVITE) ? (
        <Tooltip label="Invite friends">
          <button onClick={() => openModal({ type: 'invite', guildId })} aria-label="Invite friends" className="press w-9 h-9 rounded-xl text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center justify-center">
            <UserPlus size={17} />
          </button>
        </Tooltip>
      ) : null}
      <Tooltip label="Everyone in this space">
        <button onClick={() => openSheet({ type: 'people', guildId })} aria-label="Everyone in this space" className="press h-9 px-2 rounded-xl hover:bg-white/[0.06] flex -space-x-2 items-center">
          {online.slice(0, 3).map((id) => (
            <Avatar key={id} userId={id} size={24} className="ring-2 ring-night-3" />
          ))}
          {online.length === 0 ? <Users size={17} className="text-dust" /> : null}
        </button>
      </Tooltip>
      {menu ? (
        <Popover anchor={menu} onClose={() => setMenu(null)} align="start">
          <div className="w-[250px]">
            <MenuList items={items} onClose={() => setMenu(null)} />
          </div>
        </Popover>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ the lists

function FlatList({ lens, activeId }: { lens: string; activeId: string | null }) {
  const now = useNow();
  const ids = useStore(
    (s) =>
      Object.values(s.channels)
        .filter((c) => {
          if (isDmType(c)) return !c.hidden || c.id === activeId || (s.readStates[c.id]?.mentionCount ?? 0) > 0;
          return lens === 'all' && c.type === 'text' && !!c.guildId && !!s.guilds[c.guildId];
        })
        .sort((a, b) => snowCmp(b.lastMessageId ?? '0', a.lastMessageId ?? '0'))
        .map((c) => c.id),
    jsonEq,
  );
  const list = useRef<HTMLDivElement>(null);
  useFlip(list, ids);
  return (
    <>
      <LiveRooms />
      {ids.length ? <SectionLabel>{lens === 'chats' ? 'Direct and group chats' : 'Recent'}</SectionLabel> : null}
      <div ref={list} className="relative px-2 space-y-0.5">
        {ids.map((id) => (
          <StreamRow key={id} id={id} active={id === activeId} now={now} showWhere />
        ))}
      </div>
      {ids.length === 0 ? (
        <div className="text-center px-6 py-10">
          <p className="text-dust">{lens === 'chats' ? 'No chats yet.' : 'Nothing here yet.'} Start one with a friend.</p>
          <button onClick={() => openModal({ type: 'newDm' })} className="press mt-4 h-10 px-4 rounded-xl bg-moon text-ink font-medium">
            New chat
          </button>
        </div>
      ) : null}
    </>
  );
}

function SpaceList({ guildId, activeId }: { guildId: string; activeId: string | null }) {
  const now = useNow();
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const channels = useStore((s) => Object.values(s.channels).filter((c) => c.guildId === guildId), jsonEq);
  const perms = useGuildPerms(guildId);
  const canManage = can(perms, Permissions.MANAGE_CHANNELS);
  const categories = channels.filter((c) => c.type === 'category').sort((a, b) => a.position - b.position);
  const loose = sortChannels(channels.filter((c) => c.type !== 'category' && (!c.parentId || !categories.some((k) => k.id === c.parentId))));
  const groups = [
    { id: 'loose', cat: null as Channel | null, list: loose },
    ...categories.map((cat) => ({ id: cat.id, cat: cat as Channel | null, list: sortChannels(channels.filter((c) => c.parentId === cat.id && c.type !== 'category')) })),
  ].filter((g) => g.list.length || (g.cat && canManage));
  return (
    <div className="px-2">
      {groups.map((g) => (
        <div key={g.id} className="mb-1">
          {g.cat ? (
            <div
              className="group flex items-center gap-1 px-2 pt-4 pb-1.5 text-[12px] font-semibold text-shade hover:text-dust select-none cursor-pointer"
              onClick={() => setClosed((c) => ({ ...c, [g.id]: !c[g.id] }))}
              onContextMenu={(e) =>
                canManage &&
                openContextMenu(e, [
                  { label: 'Edit group', onClick: () => openModal({ type: 'channelSettings', channelId: g.cat!.id }) },
                  { label: 'New topic or room here', onClick: () => openModal({ type: 'createChannel', guildId, parentId: g.cat!.id }) },
                ])
              }
            >
              <ChevronDown size={13} className={cn('shrink-0 transition-transform duration-200', closed[g.id] && '-rotate-90')} />
              <span className="flex-1 truncate">{g.cat.name}</span>
              {canManage ? (
                <Tooltip label="New topic or room here">
                  <button onClick={(e) => { e.stopPropagation(); openModal({ type: 'createChannel', guildId, parentId: g.cat!.id }); }} aria-label="New topic or room here" className="press w-6 h-6 rounded-lg hover:bg-white/[0.06] hover:text-regolith flex items-center justify-center">
                    <Plus size={14} />
                  </button>
                </Tooltip>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-0.5">
            {g.list
              .filter((c) => !closed[g.id] || c.id === activeId)
              .map((c) => (
                <StreamRow key={c.id} id={c.id} active={c.id === activeId} now={now} compact />
              ))}
          </div>
        </div>
      ))}
      {!channels.some((c) => c.type !== 'category') ? (
        <div className="text-center px-6 py-10">
          <p className="text-dust">No topics yet.</p>
          {canManage ? (
            <button onClick={() => openModal({ type: 'createChannel', guildId })} className="press mt-4 h-10 px-4 rounded-xl bg-moon text-ink font-medium">
              New topic or room
            </button>
          ) : null}
        </div>
      ) : canManage ? (
        <button
          onClick={() => openModal({ type: 'createChannel', guildId })}
          className="press w-full mt-1 h-10 px-3 rounded-card text-sm text-shade hover:text-regolith hover:bg-white/[0.04] flex items-center gap-2"
        >
          <Plus size={16} /> New topic or room
        </button>
      ) : null}
    </div>
  );
}

function StreamRow({ id, active, now, showWhere, compact }: { id: string; active: boolean; now: number; showWhere?: boolean; compact?: boolean }) {
  const navigate = useNavigate();
  const info = useStore((s) => {
    const c = s.channels[id];
    if (!c) return null;
    const meId = s.me?.id;
    const other = c.type === 'dm' ? ((c.recipientIds ?? []).find((u) => u !== meId) ?? null) : null;
    const items = s.messages[id]?.items ?? [];
    const last = [...items].reverse().find((m) => !m.failed);
    const typing = Object.entries(s.typing[id] ?? {})
      .filter(([u, until]) => u !== meId && until > Date.now())
      .map(([u]) => ({ id: u, name: displayName(s, u, c.guildId) }));
    let preview = '';
    if (last) {
      const text = last.content ? plainPreview(last.content, c.guildId) : last.attachments.length || last.localFiles?.length ? 'Sent a file' : last.embeds.length ? 'Sent a GIF' : '';
      const who = last.authorId === meId ? 'You' : c.type === 'dm' ? '' : displayName(s, last.authorId ?? '', c.guildId);
      preview = who ? `${who}: ${text}` : text;
    }
    return {
      type: c.type,
      name: c.guildId ? c.name : dmName(s, c),
      guild: c.guildId ? s.guilds[c.guildId] : null,
      other,
      members: c.recipientIds?.length ?? 0,
      custom: other ? (s.users[other]?.customStatus ?? '') : '',
      unread: c.type !== 'voice' && isUnread(s, id),
      mentions: s.readStates[id]?.mentionCount ?? 0,
      call: !!s.calls[id],
      lastAt: c.lastMessageId ? snowflakeTime(c.lastMessageId) : 0,
      lastAuthor: last?.authorId ?? other,
      preview,
      typing,
      voice:
        c.type === 'voice'
          ? Object.values(s.voice)
              .filter((v) => v.channelId === id)
              .sort((a, b) => (a.joinedAt < b.joinedAt ? -1 : 1))
              .map((v) => v.userId)
          : [],
    };
  }, jsonEq);
  const perms = useGuildPerms(info?.guild?.id);
  const inThis = useVoice((s) => s.channelId === id && s.status !== 'idle');
  const channel = useStore((s) => s.channels[id]);
  if (!info || !channel) return null;
  const isRoom = info.type === 'voice';

  const open = async () => {
    navigate(info.guild ? `/channels/${info.guild.id}/${id}` : `/channels/@me/${id}`);
    if (isRoom && !inThis) await joinVoice(id);
  };
  const sub = info.typing.length ? null : isRoom ? (info.voice.length ? `${info.voice.length} in here` : 'Room, tap to join') : info.call ? 'In a call now' : info.preview || (info.guild ? (showWhere ? `In ${info.guild.name}` : channel.topic || 'Topic') : info.type === 'group_dm' ? `${info.members} people` : info.custom || 'Direct chat');
  const warm = isRoom ? (info.voice.length ? 1 : 0) : warmth(info.lastAt, now);

  return (
    <button
      data-flip={id}
      onClick={() => void open()}
      onContextMenu={(e) => {
        if (!info.guild) return;
        const items = channelMenu(channel, perms, info.unread);
        if (items.length) openContextMenu(e, items);
      }}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'warm press relative w-full flex items-center text-left',
        compact ? 'gap-2.5 px-2 py-1.5 rounded-control' : 'gap-3 px-2.5 py-2 rounded-card',
        active ? 'bg-gradient-to-r from-white/[0.10] to-white/[0.05] shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_6px_18px_-10px_rgb(0_0_0/0.7)]' : 'hover:bg-white/[0.045]',
      )}
      style={Object.assign(sigStyle(info.lastAuthor ?? id), { '--warm': warm.toFixed(2) })}
    >
      {active ? <span className="absolute -left-2 top-1/2 -translate-y-1/2 w-1 h-5 rounded-r-full bg-moon shadow-[0_0_12px_var(--accent-glow)]" aria-hidden /> : null}
      <span className="relative shrink-0">
        {info.type === 'dm' ? (
          <Avatar userId={info.other} size={42} status cutout={active ? 'var(--color-night-3)' : 'var(--color-night-1)'} />
        ) : info.type === 'group_dm' ? (
          <GroupIcon size={42} />
        ) : (
          <span className={cn(compact ? 'w-8 h-8 rounded-[10px]' : 'w-[42px] h-[42px] rounded-[14px]', 'flex items-center justify-center ring-1 ring-inset', isRoom && (info.voice.length || inThis) ? 'bg-mint/15 text-mint ring-mint/20' : active ? 'bg-moon/15 text-moon ring-moon/25' : 'bg-white/[0.05] text-dust ring-white/[0.05]')}>
            {isRoom ? <Headphones size={compact ? 16 : 19} /> : <MessagesSquare size={compact ? 15 : 18} />}
          </span>
        )}
        {showWhere && info.guild ? (
          <GuildIcon guild={info.guild} size={18} className="!absolute -bottom-1 -right-1 !rounded-md ring-2 ring-night-1" />
        ) : null}
        {info.call ? <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-mint ring-2 ring-night-1 ring-pulse" aria-label="In a call" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn('truncate', info.unread || info.mentions ? 'font-semibold text-regolith' : 'font-medium text-dust', active && 'text-regolith')}>{info.name}</span>
          {compact ? <span className="ml-auto flex items-center gap-1 shrink-0"><CountBadge count={info.mentions} />{info.unread && !info.mentions ? <span className="w-2 h-2 rounded-full bg-moon" /> : null}</span> : null}
          {info.lastAt && !isRoom && !compact ? <span className={cn('ml-auto shrink-0 text-[11px] tabular-nums', info.unread ? 'text-moon' : 'text-shade')}>{shortAgo(info.lastAt, now)}</span> : null}
        </span>
        <span className={cn('flex items-center gap-2 mt-0.5', compact && !info.typing.length && !(isRoom && info.voice.length) && 'hidden')}>
          {info.typing.length ? (
            <span className="sig-text flex items-center gap-1.5 text-[12.5px] truncate min-w-0" style={sigStyle(info.typing[0].id)}>
              <span className="typing-dots shrink-0">
                <span />
                <span />
                <span />
              </span>
              <span className="truncate">{info.typing.length === 1 ? `${info.typing[0].name} is typing` : `${info.typing.length} people are typing`}</span>
            </span>
          ) : isRoom && info.voice.length ? (
            <span className="flex -space-x-1.5">
              {info.voice.slice(0, 5).map((u) => (
                <VoiceAvatar key={u} userId={u} size={20} className="ring-2 ring-night-1" />
              ))}
            </span>
          ) : (
            <span className={cn('text-[12.5px] truncate min-w-0', info.call ? 'text-mint' : info.unread ? 'text-dust' : 'text-shade')}>{sub}</span>
          )}
          <span className="ml-auto flex items-center gap-1 shrink-0">
            <CountBadge count={info.mentions} />
            {info.unread && !info.mentions ? <span className="w-2 h-2 rounded-full bg-moon" aria-label="New messages" /> : null}
          </span>
        </span>
      </span>
    </button>
  );
}

/** Rooms and calls with people in them right now, across everything. */
function LiveRooms() {
  const navigate = useNavigate();
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const live = useStore((s) => {
    const rooms = new Map<string, { id: string; guildId: string | null; name: string; where: string; people: string[] }>();
    for (const v of Object.values(s.voice)) {
      const ch = s.channels[v.channelId];
      if (!ch) continue;
      const r = rooms.get(ch.id) ?? { id: ch.id, guildId: ch.guildId, name: ch.guildId ? ch.name : dmName(s, ch), where: ch.guildId ? (s.guilds[ch.guildId]?.name ?? '') : 'Call', people: [] };
      r.people.push(v.userId);
      rooms.set(ch.id, r);
    }
    return [...rooms.values()].sort((a, b) => b.people.length - a.people.length);
  }, jsonEq);
  if (!live.length) return null;
  return (
    <div className="px-3 pb-2 space-y-1.5">
      {live.map((r) => (
        <div key={r.id} className="slide-up flex items-center gap-2.5 p-2 pl-3 rounded-card border border-mint/25 bg-gradient-to-r from-mint/[0.12] to-mint/[0.04]">
          <span className="wave flex items-end gap-[2px] h-4 shrink-0" aria-hidden>
            <span className="w-[3px] h-full bg-mint rounded-full" />
            <span className="w-[3px] h-full bg-mint rounded-full" />
            <span className="w-[3px] h-full bg-mint rounded-full" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium truncate">{r.name}</span>
            <span className="flex items-center gap-2">
              <span className="flex -space-x-1.5">
                {r.people.slice(0, 4).map((id) => (
                  <Avatar key={id} userId={id} size={18} className="ring-2 ring-night-1" />
                ))}
              </span>
              <span className="text-[11.5px] text-shade truncate">{r.where}</span>
            </span>
          </span>
          <button
            onClick={() => {
              navigate(r.guildId ? `/channels/${r.guildId}/${r.id}` : `/channels/@me/${r.id}`);
              if (inRoom !== r.id) void joinVoice(r.id);
            }}
            className={cn('press shrink-0 h-8 px-3 rounded-[10px] text-[13px] font-semibold', inRoom === r.id ? 'bg-white/[0.07] text-dust' : 'bg-mint text-ink')}
          >
            {inRoom === r.id ? 'You’re in' : 'Hop in'}
          </button>
        </div>
      ))}
    </div>
  );
}

function StreamVoice() {
  const on = useVoice((s) => s.status !== 'idle' && !!s.channelId);
  if (!on) return null;
  return (
    <VoiceCapsule />
  );
}
