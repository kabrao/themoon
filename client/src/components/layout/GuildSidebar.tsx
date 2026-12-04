import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Hash,
  LogOut,
  MicOff,
  HeadphoneOff,
  Plus,
  Settings,
  UserPlus,
  Video,
  Volume2,
} from 'lucide-react';
import { del, errorMessage, post } from '../../lib/api';
import { cn } from '../../lib/format';
import { useGlide } from '../../lib/glide';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { getPrefs, setPrefs, usePrefs } from '../../lib/prefs';
import { displayName, isUnread, jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { confirmDialog, openModal, openProfile, setMobileNav, toastError } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, GuildIcon } from '../Avatar';
import { CountBadge } from './GuildRail';
import { MenuList, Popover, Tooltip, openContextMenu, type MenuItem } from '../ui';

export function sortChannels(list: Channel[]): Channel[] {
  const typeRank = (c: Channel) => (c.type === 'voice' ? 1 : 0);
  return [...list].sort((a, b) => typeRank(a) - typeRank(b) || a.position - b.position || (a.id.length - b.id.length || (a.id < b.id ? -1 : 1)));
}

export function GuildSidebar({ guildId, channelId }: { guildId: string; channelId: string | null }) {
  const guild = useStore((s) => s.guilds[guildId]);
  const channels = useStore((s) => Object.values(s.channels).filter((c) => c.guildId === guildId), jsonEq);
  const perms = useGuildPerms(guildId);
  const me = useStore((s) => s.me);
  const collapsed = usePrefs((p) => p.collapsedCategories);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const navigate = useNavigate();
  const listRef = useRef<HTMLDivElement>(null);
  const glide = useGlide(listRef, channelId);

  if (!guild) return null;
  const categories = channels.filter((c) => c.type === 'category').sort((a, b) => a.position - b.position);
  const loose = sortChannels(channels.filter((c) => c.type !== 'category' && (!c.parentId || !categories.some((k) => k.id === c.parentId))));
  const canManageChannels = can(perms, Permissions.MANAGE_CHANNELS);
  const canSettings =
    can(perms, Permissions.MANAGE_GUILD) ||
    can(perms, Permissions.MANAGE_ROLES) ||
    can(perms, Permissions.MANAGE_EMOJIS) ||
    can(perms, Permissions.KICK_MEMBERS) ||
    can(perms, Permissions.BAN_MEMBERS);
  const notify = getPrefs().guildNotify[guildId] ?? 'mentions';

  const items: MenuItem[] = [
    ...(can(perms, Permissions.CREATE_INVITE) ? [{ label: 'Invite people', icon: <UserPlus size={16} />, onClick: () => openModal({ type: 'invite', guildId }) }] : []),
    ...(canSettings ? [{ label: 'Server settings', icon: <Settings size={16} />, onClick: () => openModal({ type: 'guildSettings', guildId }) }] : []),
    ...(canManageChannels
      ? [
          { label: 'Create channel', icon: <Plus size={16} />, onClick: () => openModal({ type: 'createChannel', guildId }) },
          { label: 'Create category', icon: <FolderPlus size={16} />, onClick: () => openModal({ type: 'createChannel', guildId, kind: 'category' }) },
        ]
      : []),
    { separator: true },
    { label: 'Notify me: all messages', checked: notify === 'all', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'all' } })) },
    { label: 'Notify me: only @mentions', checked: notify === 'mentions', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'mentions' } })) },
    { label: 'Notify me: nothing', checked: notify === 'none', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'none' } })) },
    { label: 'Edit server profile', onClick: () => openModal({ type: 'guildSettings', guildId, section: 'myprofile' }) },
    ...(guild.ownerId !== me?.id
      ? [
          { separator: true },
          {
            label: 'Leave server',
            danger: true,
            icon: <LogOut size={16} />,
            onClick: () =>
              confirmDialog({
                title: `Leave ${guild.name}?`,
                body: 'You won’t be able to rejoin unless someone invites you again.',
                confirmLabel: 'Leave server',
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

  return (
    <>
      <div className="px-3 pt-2 shrink-0">
        <button
          onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())}
          className={cn('press w-full h-14 px-2.5 rounded-xl flex items-center gap-3 text-left hover:bg-white/[0.04]', menu && 'bg-white/[0.05]')}
          aria-haspopup="menu"
        >
          <GuildIcon guild={guild} size={36} className="!rounded-xl" />
          <span className="flex-1 min-w-0">
            <span className="block font-semibold truncate leading-tight">{guild.name}</span>
            <span className="block text-xs text-shade leading-tight mt-0.5">Server menu</span>
          </span>
          <ChevronDown size={18} className={cn('text-dust transition-transform duration-300', menu && 'rotate-180')} />
        </button>
      </div>
      {menu ? (
        <Popover anchor={menu} onClose={() => setMenu(null)} align="center">
          <div className="w-[220px]">
            <MenuList items={items} onClose={() => setMenu(null)} />
          </div>
        </Popover>
      ) : null}

      <div ref={listRef} className="relative flex-1 overflow-y-auto scroll-thin px-2 py-2 space-y-0.5">
        {glide ? <span style={glide} className="rounded-xl bg-white/[0.075] ring-1 ring-white/[0.06]" aria-hidden /> : null}
        {loose.map((c) => (
          <ChannelRow key={c.id} channel={c} active={c.id === channelId} />
        ))}
        {categories.map((cat) => {
          const kids = sortChannels(channels.filter((c) => c.parentId === cat.id && c.type !== 'category'));
          const isCollapsed = !!collapsed[cat.id];
          return (
            <div key={cat.id} className="pt-4 first:pt-1">
              <div
                className="group flex items-center gap-0.5 px-1 mb-1"
                onContextMenu={(e) =>
                  canManageChannels &&
                  openContextMenu(e, [
                    { label: 'Edit category', onClick: () => openModal({ type: 'channelSettings', channelId: cat.id }) },
                    { label: 'Create channel', onClick: () => openModal({ type: 'createChannel', guildId, parentId: cat.id }) },
                  ])
                }
              >
                <button
                  className="flex-1 flex items-center gap-1 text-[12.5px] font-medium text-shade hover:text-dust min-w-0"
                  onClick={() => setPrefs((p) => ({ collapsedCategories: { ...p.collapsedCategories, [cat.id]: !isCollapsed } }))}
                  aria-expanded={!isCollapsed}
                >
                  <ChevronRight size={13} className={cn('transition-transform duration-200', !isCollapsed && 'rotate-90')} />
                  <span className="truncate">{cat.name}</span>
                </button>
                {canManageChannels ? (
                  <Tooltip label="Create channel">
                    <button
                      aria-label={`Create channel in ${cat.name}`}
                      className="text-shade hover:text-regolith opacity-0 group-hover:opacity-100 focus:opacity-100"
                      onClick={() => openModal({ type: 'createChannel', guildId, parentId: cat.id })}
                    >
                      <Plus size={16} />
                    </button>
                  </Tooltip>
                ) : null}
              </div>
              {kids.map((c) => (
                <ChannelRow key={c.id} channel={c} active={c.id === channelId} hidden={isCollapsed} />
              ))}
            </div>
          );
        })}
        {!channels.some((c) => c.type !== 'category') ? (
          <p className="text-sm text-shade px-2 py-6 text-center">No channels yet.</p>
        ) : null}
      </div>
    </>
  );
}

function ChannelRow({ channel, active, hidden }: { channel: Channel; active: boolean; hidden?: boolean }) {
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
        : [],
    jsonEq,
  );
  const inThis = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  const isVoice = channel.type === 'voice';
  // collapsed categories still show the open channel, unread ones, and voice channels with people
  if (hidden && !active && !(unread && !isVoice) && voiceUsers.length === 0) return null;
  const canManage = can(perms, Permissions.MANAGE_CHANNELS);

  const open = async () => {
    setMobileNav(false);
    if (isVoice) {
      navigate(`/channels/${channel.guildId}/${channel.id}`);
      if (!inThis) await joinVoice(channel.id);
    } else navigate(`/channels/${channel.guildId}/${channel.id}`);
  };

  const ctx: MenuItem[] = [
    ...(!isVoice && unread
      ? [
          {
            label: 'Mark as read',
            onClick: () => channel.lastMessageId && post(`/channels/${channel.id}/ack`, { messageId: channel.lastMessageId }).catch(toastError),
          },
        ]
      : []),
    ...(can(perms, Permissions.CREATE_INVITE) ? [{ label: 'Invite people', onClick: () => openModal({ type: 'invite', guildId: channel.guildId! }) }] : []),
    ...(canManage
      ? [
          { label: 'Edit channel', onClick: () => openModal({ type: 'channelSettings', channelId: channel.id }) },
          {
            label: 'Delete channel',
            danger: true,
            onClick: () =>
              confirmDialog({
                title: `Delete ${isVoice ? '' : '#'}${channel.name}?`,
                body: 'All messages in it will be gone for good.',
                confirmLabel: 'Delete channel',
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
    <div className="relative">
      <div
        data-glide={channel.id}
        className={cn(
          'press group relative flex items-center gap-2 h-9 px-2.5 rounded-xl cursor-pointer select-none',
          active ? 'text-regolith' : unread && !isVoice ? 'text-regolith hover:bg-white/[0.035]' : 'text-shade hover:bg-white/[0.035] hover:text-dust',
        )}
        onClick={open}
        onContextMenu={(e) => ctx.length && openContextMenu(e, ctx)}
        role="link"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open())}
        aria-current={active ? 'page' : undefined}
      >
        {unread && !active && !isVoice ? <span className="absolute -left-1 top-1/2 -translate-y-1/2 w-1 h-3 rounded-full bg-moon" /> : null}
        {isVoice ? <Volume2 size={17} className={cn('shrink-0', inThis && 'text-mint')} /> : <Hash size={17} className={cn('shrink-0', active ? 'text-moon' : 'opacity-80')} />}
        <span className={cn('flex-1 truncate text-[15px]', unread && !isVoice && 'font-medium')}>{channel.name}</span>
        <CountBadge count={mentions} />
        {voiceUsers.length && isVoice ? <span className="text-[11px] text-shade tabular-nums">{voiceUsers.length}</span> : null}
        {canManage ? (
          <Tooltip label="Edit channel">
            <button
              aria-label="Edit channel"
              className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-dust hover:text-regolith"
              onClick={(e) => {
                e.stopPropagation();
                openModal({ type: 'channelSettings', channelId: channel.id });
              }}
            >
              <Settings size={15} />
            </button>
          </Tooltip>
        ) : null}
      </div>
      {voiceUsers.length ? (
        <div className="ml-[18px] pl-3 border-l border-white/[0.06] pb-1 mb-1 space-y-px stagger">
          {voiceUsers.map((v) => (
            <VoiceUserRow key={v.userId} userId={v.userId} guildId={channel.guildId} mute={v.selfMute} deaf={v.selfDeaf} video={v.selfVideo} stream={v.selfStream} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function VoiceUserRow({ userId, guildId, mute, deaf, video, stream }: { userId: string; guildId: string | null; mute: boolean; deaf: boolean; video: boolean; stream: boolean }) {
  const name = useStore((s) => displayName(s, userId, guildId));
  const speaking = useVoice((s) => !!s.speaking[userId]);
  return (
    <div
      className="press flex items-center gap-2 h-8 px-1.5 rounded-lg text-dust hover:bg-white/[0.04] cursor-pointer"
      onClick={(e) => openProfile({ userId, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'right' })}
    >
      <Avatar userId={userId} size={24} speaking={speaking} />
      <span className={cn('flex-1 truncate text-sm', speaking && 'text-regolith')}>{name}</span>
      {stream ? <span className="px-1.5 rounded bg-rose text-white text-[10px] font-semibold leading-4">Live</span> : null}
      {video ? <Video size={14} className="text-shade" /> : null}
      {deaf ? <HeadphoneOff size={14} className="text-rose" /> : mute ? <MicOff size={14} className="text-rose" /> : null}
    </div>
  );
}
