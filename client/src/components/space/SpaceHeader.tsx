import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronDown, FolderPlus, Headphones, LogOut, MessagesSquare, Plus, Settings, UserPlus } from 'lucide-react';
import { del, errorMessage, post } from '../../lib/api';
import { cn } from '../../lib/format';
import { useGlide } from '../../lib/glide';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { getPrefs, setPrefs } from '../../lib/prefs';
import { isUnread, jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { confirmDialog, openModal, openSheet, toastError } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { VoiceAvatar } from '../voice/VoiceAvatar';
import { Avatar, GuildIcon } from '../Avatar';
import { MenuList, Popover, Tooltip, openContextMenu, type MenuItem } from '../ui';
import { CountBadge, sortChannels } from '../layout/bits';

/**
 * Top of a space: who it is, who's here, and its topics and rooms as tabs you swipe through.
 * (Spaces are what the server calls guilds; topics are text channels, rooms are voice channels.)
 */
export function SpaceHeader({ guildId, channelId }: { guildId: string; channelId: string | null }) {
  const guild = useStore((s) => s.guilds[guildId]);
  const channels = useStore((s) => Object.values(s.channels).filter((c) => c.guildId === guildId), jsonEq);
  const people = useStore(
    (s) =>
      Object.keys(s.members[guildId] ?? {})
        .filter((u) => (s.presences[u] ?? 'offline') !== 'offline')
        .slice(0, 50),
    jsonEq,
  );
  const total = useStore((s) => Object.keys(s.members[guildId] ?? {}).length);
  const perms = useGuildPerms(guildId);
  const me = useStore((s) => s.me);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const navigate = useNavigate();
  const strip = useRef<HTMLDivElement>(null);
  const glide = useGlide(strip, channelId);

  if (!guild) return null;
  const canManageChannels = can(perms, Permissions.MANAGE_CHANNELS);
  const canSettings =
    can(perms, Permissions.MANAGE_GUILD) ||
    can(perms, Permissions.MANAGE_ROLES) ||
    can(perms, Permissions.MANAGE_EMOJIS) ||
    can(perms, Permissions.KICK_MEMBERS) ||
    can(perms, Permissions.BAN_MEMBERS);
  const notify = getPrefs().guildNotify[guildId] ?? 'mentions';

  const items: MenuItem[] = [
    ...(can(perms, Permissions.CREATE_INVITE) ? [{ label: 'Invite friends', icon: <UserPlus size={16} />, onClick: () => openModal({ type: 'invite', guildId }) }] : []),
    ...(canSettings ? [{ label: 'Space settings', icon: <Settings size={16} />, onClick: () => openModal({ type: 'guildSettings', guildId }) }] : []),
    ...(canManageChannels
      ? [
          { label: 'New topic or room', icon: <Plus size={16} />, onClick: () => openModal({ type: 'createChannel', guildId }) },
          { label: 'New group of tabs', icon: <FolderPlus size={16} />, onClick: () => openModal({ type: 'createChannel', guildId, kind: 'category' }) },
        ]
      : []),
    { separator: true },
    { label: 'Notify me: every message', checked: notify === 'all', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'all' } })) },
    { label: 'Notify me: only @mentions', checked: notify === 'mentions', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'mentions' } })) },
    { label: 'Notify me: nothing', checked: notify === 'none', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'none' } })) },
    { label: 'My profile in this space', onClick: () => openModal({ type: 'guildSettings', guildId, section: 'myprofile' }) },
    ...(guild.ownerId !== me?.id
      ? [
          { separator: true },
          {
            label: 'Leave space',
            danger: true,
            icon: <LogOut size={16} />,
            onClick: () =>
              confirmDialog({
                title: `Leave ${guild.name}?`,
                body: 'You won’t be able to come back unless someone invites you again.',
                confirmLabel: 'Leave space',
                danger: true,
                onConfirm: async () => {
                  await del(`/guilds/${guildId}/members/@me`);
                  navigate('/channels/@me');
                },
              }),
          },
        ]
      : []),
  ];

  const categories = channels.filter((c) => c.type === 'category').sort((a, b) => a.position - b.position);
  const loose = sortChannels(channels.filter((c) => c.type !== 'category' && (!c.parentId || !categories.some((k) => k.id === c.parentId))));
  type Group = { id: string; name: string | null; list: Channel[]; cat?: Channel };
  const all: Group[] = [
    { id: 'loose', name: null, list: loose },
    ...categories.map((cat): Group => ({ id: cat.id, name: cat.name, cat, list: sortChannels(channels.filter((c) => c.parentId === cat.id && c.type !== 'category')) })),
  ];
  const groups = all.filter((g) => g.list.length || (g.cat && canManageChannels));

  return (
    <div className="shrink-0 relative">
      {/* banner glow behind the header */}
      <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-moon/[0.07] via-lilac/[0.03] to-transparent pointer-events-none" aria-hidden />
      <div className="relative flex items-center gap-3 px-4 sm:px-6 pt-4">
        <button
          onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())}
          className={cn('press flex items-center gap-3 min-w-0 rounded-2xl pr-3 pl-1 py-1 hover:bg-white/[0.04]', menu && 'bg-white/[0.06]')}
          aria-haspopup="menu"
        >
          <GuildIcon guild={guild} size={44} className="!rounded-2xl shadow-lg" />
          <span className="min-w-0 text-left">
            <span className="flex items-center gap-1.5">
              <span className="text-lg font-semibold tracking-tight truncate">{guild.name}</span>
              <ChevronDown size={17} className={cn('text-dust transition-transform duration-300 shrink-0', menu && 'rotate-180')} />
            </span>
            <span className="block text-xs text-shade leading-tight">
              <span className="inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-mint" /> {people.length} online
              </span>{' '}
              · {total} {total === 1 ? 'member' : 'members'}
            </span>
          </span>
        </button>
        {menu ? (
          <Popover anchor={menu} onClose={() => setMenu(null)} align="start">
            <div className="w-[240px]">
              <MenuList items={items} onClose={() => setMenu(null)} />
            </div>
          </Popover>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {can(perms, Permissions.CREATE_INVITE) ? (
            <Tooltip label="Invite friends">
              <button
                onClick={() => openModal({ type: 'invite', guildId })}
                aria-label="Invite friends"
                className="press max-sm:hidden h-10 px-3 rounded-2xl card text-sm text-dust hover:text-regolith hover:border-white/15 flex items-center gap-1.5"
              >
                <UserPlus size={16} /> Invite
              </button>
            </Tooltip>
          ) : null}
          <Tooltip label="Everyone in this space">
            <button
              onClick={() => openSheet({ type: 'people', guildId })}
              className="press h-10 pl-1.5 pr-3 rounded-2xl card hover:border-white/15 flex items-center gap-2"
              aria-label="Everyone in this space"
            >
              <span className="flex -space-x-2">
                {people.slice(0, 4).map((id) => (
                  <Avatar key={id} userId={id} size={26} className="ring-2 ring-night-2" />
                ))}
                {people.length === 0 ? <span className="w-[26px] h-[26px] rounded-full bg-night-4" /> : null}
              </span>
              <span className="text-sm text-dust tabular-nums">{total}</span>
            </button>
          </Tooltip>
        </div>
      </div>

      {/* topics and rooms */}
      <div
        ref={strip}
        className="relative flex items-center gap-1.5 px-4 sm:px-6 pt-3 pb-3 overflow-x-auto scroll-none"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
        role="tablist"
        aria-label="Topics and rooms"
      >
        {glide ? <span style={glide} className="rounded-full bg-moon shadow-[0_6px_20px_-6px_rgb(241_220_167/0.6)]" aria-hidden /> : null}
        {groups.map((g, gi) => (
          <div key={g.id} className="flex items-center gap-1.5 shrink-0">
            {gi > 0 || g.name ? (
              <span
                className="text-[11px] text-shade px-1.5 shrink-0 flex items-center gap-1 select-none"
                onContextMenu={(e) =>
                  g.cat &&
                  canManageChannels &&
                  openContextMenu(e, [
                    { label: 'Edit group', onClick: () => openModal({ type: 'channelSettings', channelId: g.cat!.id }) },
                    { label: 'New topic or room here', onClick: () => openModal({ type: 'createChannel', guildId, parentId: g.cat!.id }) },
                  ])
                }
              >
                {gi > 0 ? <span className="w-px h-5 bg-white/10 mr-1.5" aria-hidden /> : null}
                {g.name}
              </span>
            ) : null}
            {g.list.map((c) => (
              <Tab key={c.id} channel={c} active={c.id === channelId} />
            ))}
          </div>
        ))}
        {canManageChannels ? (
          <Tooltip label="New topic or room">
            <button
              onClick={() => openModal({ type: 'createChannel', guildId })}
              aria-label="New topic or room"
              className="press shrink-0 w-9 h-9 rounded-full border border-dashed border-white/15 text-shade hover:text-moon hover:border-moon/40 flex items-center justify-center"
            >
              <Plus size={16} />
            </button>
          </Tooltip>
        ) : null}
        {!channels.some((c) => c.type !== 'category') ? <span className="text-sm text-shade px-2">No topics yet.</span> : null}
      </div>
      <div className="h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" aria-hidden />
    </div>
  );
}

function Tab({ channel, active }: { channel: Channel; active: boolean }) {
  const navigate = useNavigate();
  const unread = useStore((s) => isUnread(s, channel.id));
  const mentions = useStore((s) => s.readStates[channel.id]?.mentionCount ?? 0);
  const perms = useGuildPerms(channel.guildId);
  const voiceUsers = useStore(
    (s) =>
      channel.type === 'voice'
        ? Object.values(s.voice)
            .filter((v) => v.channelId === channel.id)
            .sort((a, b) => (a.joinedAt < b.joinedAt ? -1 : 1))
            .map((v) => v.userId)
        : [],
    jsonEq,
  );
  const inThis = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  const isRoom = channel.type === 'voice';
  const canManage = can(perms, Permissions.MANAGE_CHANNELS);

  const open = async () => {
    navigate(`/channels/${channel.guildId}/${channel.id}`);
    if (isRoom && !inThis) await joinVoice(channel.id);
  };

  const ctx: MenuItem[] = [
    ...(!isRoom && unread
      ? [{ label: 'Mark as read', onClick: () => channel.lastMessageId && post(`/channels/${channel.id}/ack`, { messageId: channel.lastMessageId }).catch(toastError) }]
      : []),
    ...(can(perms, Permissions.CREATE_INVITE) ? [{ label: 'Invite friends', onClick: () => openModal({ type: 'invite', guildId: channel.guildId! }) }] : []),
    ...(canManage
      ? [
          { label: isRoom ? 'Edit room' : 'Edit topic', onClick: () => openModal({ type: 'channelSettings', channelId: channel.id }) },
          {
            label: isRoom ? 'Delete room' : 'Delete topic',
            danger: true,
            onClick: () =>
              confirmDialog({
                title: `Delete ${channel.name}?`,
                body: isRoom ? 'The room and its chat will be gone for good.' : 'All messages in it will be gone for good.',
                confirmLabel: 'Delete',
                danger: true,
                onConfirm: async () => {
                  try {
                    await del(`/channels/${channel.id}`);
                  } catch (e) {
                    throw new Error(errorMessage(e));
                  }
                },
              }),
          },
        ]
      : []),
  ];

  return (
    <button
      data-glide={channel.id}
      role="tab"
      aria-selected={active}
      onClick={() => void open()}
      onContextMenu={(e) => ctx.length && openContextMenu(e, ctx)}
      className={cn(
        'press relative shrink-0 h-9 rounded-full flex items-center gap-1.5 text-sm select-none',
        isRoom ? 'pl-2.5 pr-2' : 'px-3.5',
        active
          ? 'text-ink font-medium'
          : isRoom && voiceUsers.length
            ? 'bg-mint/10 text-mint hover:bg-mint/15'
            : unread && !isRoom
              ? 'bg-white/[0.06] text-regolith font-medium hover:bg-white/[0.1]'
              : 'text-dust hover:text-regolith hover:bg-white/[0.05]',
      )}
    >
      {isRoom ? <Headphones size={15} className={cn('shrink-0', inThis && !active && 'text-mint')} /> : <MessagesSquare size={14} className={cn('shrink-0', active ? 'opacity-70' : 'opacity-50')} />}
      <span className="truncate max-w-[180px]">{channel.name}</span>
      {voiceUsers.length ? (
        <span className="flex -space-x-1.5 ml-0.5">
          {voiceUsers.slice(0, 3).map((id) => (
            <VoiceAvatar key={id} userId={id} size={20} className="ring-2 ring-night-2" />
          ))}
          {voiceUsers.length > 3 ? <span className="text-[11px] pl-2.5">+{voiceUsers.length - 3}</span> : null}
        </span>
      ) : null}
      {unread && !active && !isRoom && !mentions ? <span className="w-1.5 h-1.5 rounded-full bg-moon" /> : null}
      <CountBadge count={mentions} />
    </button>
  );
}
