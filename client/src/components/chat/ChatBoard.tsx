import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import { AppWindow, AtSign, Ban, Check, ChevronDown, LogOut, MessageCircle, Phone, SquarePen, UserMinus, UserPlus, Users, UserRound, Video } from 'lucide-react';
import { del, get, post, put } from '../../lib/api';
import { cn, formatDate } from '../../lib/format';
import { guildPerms } from '../../lib/perms';
import { displayName, getState, jsonEq, upsertUser, useStore } from '../../lib/store';
import { dropChatTab } from '../../lib/tabs';
import type { Attachment, Channel, PublicUser } from '../../lib/types';
import { confirmDialog, copyText, openModal, openProfile, openSheet, toastError } from '../../lib/ui';
import { bannerUrl } from '../../lib/urls';
import { joinVoice } from '../../voice/voice';
import { Avatar, GuildIcon, statusLabel } from '../Avatar';
import { GroupIcon } from '../layout/bits';
import { convoInfo, convoPath, type ConvoInfo } from '../layout/convo';
import { ActivityLine } from '../profile/ActivityBits';
import { bannerFill } from '../profile/ProfilePopout';
import { personProps } from '../profile/personMenu';
import { channelMenu } from '../space/spaceMenu';
import { IconButton, MenuList, Popover, type MenuItem } from '../ui';
import { MessageContent } from './MessageContent';
import { OtherChats } from '../layout/ChatList';
import { useCover } from './Cover';

/**
 * Right-click a chat (in All chats, the chats menu or a tab): a small board about it. For a
 * friend, their card (picture, name, what they're up to, about them, spaces you share) with
 * Open, Call, Video and Profile, then the chat's and the person's actions. For a group, its
 * people; for a topic or room, the space and who's around. The same card sits beside an open chat
 * (ChatSide), so what you see on right-click is what lives next to the conversation.
 */
const useBoard = create<{ id: string; x: number; y: number; seq: number } | null>(() => null);
let seq = 0;

export function openChatBoard(e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation?: () => void }, channelId: string) {
  e.preventDefault();
  e.stopPropagation?.();
  useBoard.setState({ id: channelId, x: e.clientX, y: e.clientY, seq: ++seq }, true);
}

export function ChatBoardHost() {
  const board = useBoard();
  if (!board) return null;
  const mine = board.seq;
  const close = () => {
    if (useBoard.getState()?.seq === mine) useBoard.setState(null, true);
  };
  return (
    <Popover key={mine} anchor={{ left: board.x, top: board.y, right: board.x, bottom: board.y }} onClose={close} offset={2}>
      <div className="chat-board glass w-[320px] max-w-[calc(100vw-16px)] rounded-sheet overflow-hidden">
        <ChatAbout id={board.id} variant="board" onDone={close} />
      </div>
    </Popover>
  );
}

// ------------------------------------------------------------------ the card itself

type Variant = 'board' | 'side';

/** Everything about one chat: who or what it is, quick buttons, then the actions. */
export function ChatAbout({ id, variant, onDone }: { id: string; variant: Variant; onDone?: () => void }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  const channel = useStore((s) => s.channels[id]);
  if (!info || !channel) return null;
  const go = (path: string | null) => {
    onDone?.();
    if (path) navigate(path);
  };
  const items = chatItems(channel, info, go, variant);
  return (
    <>
      {info.type === 'dm' && info.other ? (
        <PersonHead userId={info.other} variant={variant} />
      ) : info.type === 'group_dm' ? (
        <GroupHead channel={channel} info={info} variant={variant} />
      ) : (
        <TopicHead channel={channel} info={info} variant={variant} />
      )}
      <QuickButtons channel={channel} info={info} variant={variant} go={go} />
      {variant === 'board' ? (
        <div className="border-t border-[var(--line)]">
          <MenuList bare items={items} onClose={() => onDone?.()} />
        </div>
      ) : (
        <SideActions items={items} />
      )}
    </>
  );
}

/**
 * Everyday actions stay in view. Leaving, removing and blocking wait behind "More": they were always
 * on screen in red, louder than Call.
 */
function SideActions({ items }: { items: MenuItem[] }) {
  const [more, setMore] = useState(false);
  const risky = items.some((it) => it.danger);
  const shown = risky && !more ? items.filter((it) => !it.danger) : items;
  return (
    <>
      {shown.some((it) => !it.separator) ? <ActionRows items={shown} /> : null}
      {risky ? (
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="press mx-4 mt-2 h-8 flex items-center gap-1 text-[12px] text-shade hover:text-regolith">
          {more ? 'Less' : 'More'}
          <ChevronDown size={13} className={cn('transition-transform', more && 'rotate-180')} />
        </button>
      ) : null}
    </>
  );
}

/** The side panel's version of a menu: plain rows (it's not a popup, so no menu keys or roles). */
function ActionRows({ items }: { items: MenuItem[] }) {
  const visible = items.filter((it, i) => !(it.separator && (i === 0 || items[i - 1]?.separator || i === items.length - 1)));
  return (
    <div className="side-actions mt-3 p-1 rounded-card bg-night-2/70 ring-1 ring-inset ring-[var(--line)]">
      {visible.map((it, i) =>
        it.separator ? (
          <div key={i} className="h-px bg-[var(--line)] my-1 mx-2" />
        ) : (
          <button
            key={i}
            type="button"
            disabled={it.disabled}
            onClick={it.onClick}
            className={cn(
              'press w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-left text-[13px] transition-colors disabled:opacity-40',
              it.danger ? 'text-rose/90 hover:bg-rose/15 hover:text-rose' : 'text-dust hover:bg-white/[0.06] hover:text-regolith',
            )}
          >
            {it.icon ? <span className="w-4 flex justify-center opacity-80">{it.icon}</span> : null}
            <span className="flex-1 truncate">{it.label}</span>
          </button>
        ),
      )}
    </div>
  );
}

// ------------------------------------------------------------------ heads

function PersonHead({ userId, variant }: { userId: string; variant: Variant }) {
  const user = useStore((s) => s.users[userId]);
  const presence = useStore((s) => s.presences[userId] ?? 'offline');
  const activity = useStore((s) => s.activities[userId] ?? null);
  const shared = useStore(
    (s) =>
      Object.values(s.guilds)
        .filter((g) => s.members[g.id]?.[userId] && s.me && s.members[g.id]?.[s.me.id])
        .map((g) => ({ id: g.id, name: g.name, icon: g.icon, iconAnimated: g.iconAnimated })),
    jsonEq,
  );
  useEffect(() => {
    if (!user) get<{ user: PublicUser }>(`/users/${userId}/profile`).then((r) => upsertUser(r.user)).catch(() => {});
  }, [userId, user]);
  if (!user) return <div className={variant === 'side' ? 'h-[260px]' : 'h-[170px]'} />;
  const banner = bannerUrl(user, true);
  const big = variant === 'side';
  const status = user.customStatus || statusLabel(presence);
  return (
    <div {...personProps(userId, null)}>
      <div className={cn('relative', big ? 'h-[104px] rounded-t-card overflow-hidden' : 'h-[68px]')} style={{ background: banner ? undefined : bannerFill(user) }}>
        {banner ? <img src={banner} alt="" draggable={false} className="w-full h-full object-cover" /> : null}
        <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-b from-transparent to-[rgb(1_4_18/0.35)]" />
      </div>
      <div className={cn(big ? 'px-4' : 'px-3.5')}>
        <div className={cn('flex items-end gap-3', big ? '-mt-11' : '-mt-8')}>
          <span className="board-face relative rounded-full inline-block">
            <Avatar user={user} size={big ? 84 : 60} status={presence} cutout="var(--board-bg)" animate />
          </span>
        </div>
        <div className={cn('font-display leading-tight break-words mt-1.5', big ? 'text-[26px]' : 'text-[21px]')}>{user.displayName || user.username}</div>
        <div className="text-[13px] text-shade [overflow-wrap:anywhere]">@{user.username}</div>
        <div className={cn('mt-1.5 text-[13px] leading-snug [overflow-wrap:anywhere]', user.customStatus ? 'text-regolith/90' : presence === 'offline' ? 'text-shade' : 'text-mint')}>{status}</div>
        {activity ? <ActivityLine a={activity} className="text-[12px] mt-1" /> : null}
        {user.bio ? (
          <div className={cn('selectable mt-2.5 text-[13px] text-dust leading-relaxed', !big && 'line-clamp-3')}>
            <MessageContent content={user.bio} guildId={null} className="text-[13px] !text-dust" />
          </div>
        ) : null}
        {shared.length || big ? (
          <div className="mt-3 flex items-center gap-2 text-[12px] text-shade min-w-0">
            {shared.length ? (
              <>
                <span className="flex -space-x-1.5 shrink-0">
                  {shared.slice(0, 4).map((g) => (
                    <GuildIcon key={g.id} guild={g} size={20} className="ring-2 ring-[var(--board-bg)] rounded-full" />
                  ))}
                </span>
                <span className="truncate">{shared.length === 1 ? `Both in ${shared[0].name}` : `${shared.length} spaces together`}</span>
              </>
            ) : (
              <span>On TheMoon since {formatDate(user.createdAt)}</span>
            )}
          </div>
        ) : null}
        {big && shared.length ? <div className="mt-1 text-[12px] text-shade">On TheMoon since {formatDate(user.createdAt)}</div> : null}
      </div>
    </div>
  );
}

function GroupHead({ channel, info, variant }: { channel: Channel; info: ConvoInfo; variant: Variant }) {
  const people = useStore(
    (s) =>
      (channel.recipientIds ?? [])
        .filter((u) => u !== s.me?.id)
        .map((u) => ({ id: u, on: (s.presences[u] ?? 'offline') !== 'offline' }))
        .sort((a, b) => Number(b.on) - Number(a.on)),
    jsonEq,
  );
  const online = people.filter((p) => p.on).length;
  return (
    <div className={cn(variant === 'side' ? 'px-4 pt-5' : 'px-3.5 pt-4')}>
      <div className="flex items-center gap-3">
        <GroupIcon size={variant === 'side' ? 56 : 44} />
        <div className="min-w-0">
          <div className="font-display text-[22px] leading-tight truncate">{info.name}</div>
          <div className="text-[12px] text-shade">
            {people.length + 1} people{online ? `, ${online} around now` : ''}
          </div>
        </div>
      </div>
      {variant === 'board' ? (
        <div className="mt-3 flex flex-wrap gap-1">
          {people.slice(0, 8).map((p) => (
            <span key={p.id} {...personProps(p.id, null)}>
              <Avatar userId={p.id} size={28} status={p.on ? 'online' : undefined} cutout="var(--board-bg)" className={cn(!p.on && 'opacity-60')} />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function TopicHead({ channel, info, variant }: { channel: Channel; info: ConvoInfo; variant: Variant }) {
  const guild = info.guild;
  const counts = useStore((s) => {
    if (!channel.guildId) return { all: 0, on: 0 };
    const ids = Object.keys(s.members[channel.guildId] ?? {});
    return { all: ids.length, on: ids.filter((u) => (s.presences[u] ?? 'offline') !== 'offline').length };
  }, jsonEq);
  const isRoom = info.type === 'voice';
  return (
    <div className={cn(variant === 'side' ? 'px-4 pt-5' : 'px-3.5 pt-4')}>
      <div className="flex items-center gap-3">
        {guild ? <GuildIcon guild={guild} size={variant === 'side' ? 56 : 44} /> : null}
        <div className="min-w-0">
          <div className="font-display text-[22px] leading-tight truncate">{info.name}</div>
          <div className="text-[12px] text-shade truncate">
            {isRoom ? 'Room' : 'Topic'}
            {guild ? ` in ${guild.name}` : ''}
          </div>
        </div>
      </div>
      {channel.topic ? <p className="selectable mt-3 text-[13px] text-dust leading-relaxed line-clamp-4">{channel.topic}</p> : null}
      <div className="mt-2.5 text-[12px] text-shade flex items-center gap-1.5">
        {isRoom && info.voice.length ? (
          <>
            <span className="flex -space-x-1.5">
              {info.voice.slice(0, 5).map((u) => (
                <Avatar key={u} userId={u} size={20} className="ring-2 ring-[var(--board-bg)]" />
              ))}
            </span>
            <span className="text-mint">{info.voice.length} here now</span>
          </>
        ) : (
          <>
            <span className="w-1.5 h-1.5 rounded-full bg-mint" aria-hidden />
            {counts.on} of {counts.all} around now
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ quick buttons

function QuickButtons({ channel, info, variant, go }: { channel: Channel; info: ConvoInfo; variant: Variant; go: (p: string | null) => void }) {
  const isDm = info.type === 'dm' || info.type === 'group_dm';
  const buttons: { label: string; icon: ReactNode; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void }[] = [];
  if (variant === 'board') buttons.push({ label: 'Open', icon: <MessageCircle size={17} />, onClick: () => go(convoPath(info)) });
  if (isDm) {
    buttons.push(
      {
        label: 'Call',
        icon: <Phone size={17} />,
        onClick: () => {
          go(convoPath(info));
          void joinVoice(channel.id);
        },
      },
      {
        label: 'Video',
        icon: <Video size={17} />,
        onClick: () => {
          go(convoPath(info));
          void joinVoice(channel.id, { video: true });
        },
      },
    );
  }
  if (info.type === 'dm' && info.other && variant === 'board') {
    const other = info.other;
    buttons.push({
      label: 'Profile',
      icon: <UserRound size={17} />,
      onClick: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        go(null);
        openProfile({ userId: other, guildId: null, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, side: 'right' });
      },
    });
  }
  if (!isDm && variant === 'board' && channel.guildId) {
    buttons.push({ label: 'People', icon: <Users size={17} />, onClick: () => (go(null), openSheet({ type: 'people', guildId: channel.guildId })) });
  }
  if (!buttons.length) return null;
  return (
    <div className={cn('grid gap-1.5 mt-3.5 mb-3', variant === 'side' ? 'px-4' : 'px-3.5')} style={{ gridTemplateColumns: `repeat(${Math.min(buttons.length, 4)}, minmax(0, 1fr))` }}>
      {buttons.slice(0, 4).map((b) => (
        <button key={b.label} type="button" onClick={b.onClick} className="board-quick press">
          {b.icon}
          <span>{b.label}</span>
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ the actions

function chatItems(channel: Channel, info: ConvoInfo, go: (p: string | null) => void, variant: Variant): MenuItem[] {
  const s = getState();
  const items: MenuItem[] = [];
  if (variant === 'board') items.push({ label: 'Open in a new tab', icon: <AppWindow size={16} />, onClick: () => go(dropChatTab(convoPath(info))) });
  if (info.type === 'voice' || channel.guildId) {
    const perms = guildPerms(s, channel.guildId);
    const extra = channelMenu(channel, perms, info.unread);
    if (variant === 'side') {
      // the side panel lists everyone already; keep the quieter things
      items.push(...extra.filter((it) => !it.danger));
    } else {
      items.push(...extra);
    }
    return items;
  }
  if (info.unread && channel.lastMessageId) {
    items.push({ label: 'Mark as read', icon: <Check size={16} />, onClick: () => void post(`/channels/${channel.id}/ack`, { messageId: channel.lastMessageId }).catch(toastError) });
  }
  if (info.type === 'group_dm') {
    items.push(
      // the side panel has its own big "Add friends" button over the people
      ...(variant === 'board' ? [{ label: 'Add friends to the group', icon: <UserPlus size={16} />, onClick: () => openModal({ type: 'newDm', addToChannelId: channel.id }) }] : []),
      ...(variant === 'board' ? [{ label: 'People in this group', icon: <Users size={16} />, onClick: () => openSheet({ type: 'people', guildId: null, channelId: channel.id }) }] : []),
      { separator: true },
      {
        label: 'Leave group',
        icon: <LogOut size={16} />,
        danger: true,
        onClick: () =>
          confirmDialog({
            title: `Leave ${info.name}?`,
            body: 'You won’t get its messages anymore. Someone in the group can add you back.',
            confirmLabel: 'Leave group',
            danger: true,
            onConfirm: async () => {
              const me = getState().me?.id;
              if (me) await del(`/channels/${channel.id}/recipients/${me}`);
            },
          }),
      },
    );
    return items;
  }
  const other = info.other;
  if (!other) return items;
  const user = s.users[other];
  const name = displayName(s, other, null);
  const rel = s.relationships[other]?.type ?? null;
  const blocked = !!s.blocked[other];
  if (user) items.push({ label: 'Copy username', icon: <AtSign size={16} />, onClick: () => void copyText(`@${user.username}`, 'Username copied') });
  items.push({ separator: true });
  if (rel === 'incoming') items.push({ label: 'Accept friend request', icon: <Check size={16} />, onClick: () => void put(`/users/@me/relationships/${other}`).catch(toastError) });
  else if (rel === 'outgoing') items.push({ label: 'Friend request sent', icon: <UserPlus size={16} />, disabled: true });
  else if (rel !== 'friend' && !blocked) items.push({ label: 'Add friend', icon: <UserPlus size={16} />, onClick: () => void put(`/users/@me/relationships/${other}`).catch(toastError) });
  if (rel === 'friend')
    items.push({
      label: 'Remove friend',
      icon: <UserMinus size={16} />,
      danger: true,
      onClick: () =>
        confirmDialog({
          title: `Remove ${name}?`,
          body: 'You can still message each other if you share a space.',
          confirmLabel: 'Remove friend',
          danger: true,
          onConfirm: () => del(`/users/@me/relationships/${other}`),
        }),
    });
  items.push(
    blocked
      ? { label: `Unblock ${name}`, icon: <Ban size={16} />, onClick: () => void del(`/users/@me/blocks/${other}`).catch(toastError) }
      : {
          label: `Block ${name}`,
          icon: <Ban size={16} />,
          danger: true,
          onClick: () =>
            confirmDialog({
              title: `Block ${name}?`,
              body: 'They won’t be able to message you, call you or send you friend requests, and their messages are hidden for you. They aren’t told.',
              confirmLabel: 'Block',
              danger: true,
              onConfirm: async () => {
                await put(`/users/@me/blocks/${other}`);
              },
            }),
        },
  );
  return items;
}

/** The newest pictures from this chat (out of the messages already loaded), one click from full size. */
function SharedPictures({ channelId }: { channelId: string }) {
  const pics = useStore((s) => {
    const out: Attachment[] = [];
    const items = s.messages[channelId]?.items ?? [];
    for (let i = items.length - 1; i >= 0 && out.length < 6; i--) for (const a of items[i].attachments) if (a.contentType.startsWith('image/') && !a.spoiler && out.length < 6) out.push(a);
    return out;
  }, jsonEq);
  if (!pics.length) return null;
  return (
    <section className="side-part px-4 py-4">
      <h3 className="pb-2 text-[12px] font-medium text-shade">Pictures shared here</h3>
      <div className="grid grid-cols-3 gap-1.5">
        {pics.map((a) => (
          <button key={a.id} type="button" onClick={() => openModal({ type: 'image', src: a.previewUrl ?? a.url, original: a.url, name: a.filename })} className="press aspect-square rounded-control overflow-hidden bg-night-3" aria-label={`Open ${a.filename}`}>
            <img src={a.previewUrl ?? a.url} alt="" loading="lazy" className="w-full h-full object-cover" />
          </button>
        ))}
      </div>
    </section>
  );
}

/** Whether a chat gets a side panel (and the people icon in its header toggles it). */
export function hasSide(channel: Channel) {
  return channel.type === 'dm' || channel.type === 'group_dm' || !!channel.guildId;
}

/**
 * Beside an open chat on wide windows: one floating panel, as tall as what's in it (never a full
 * height column). First what the open chat is about, then the few chats you'd go to next. While
 * the chat shows its cover, the cover already says the first part, so only the rest is here.
 */
export function ChatSide({ channel }: { channel: Channel }) {
  const navigate = useNavigate();
  const cover = useCover(channel);
  return (
    <aside className="chat-side slide-in-right" aria-label="About this chat">
      <div className="chat-side-card scroll-thin">
        {cover ? null : (
          <div className="side-part">
            <ChatAbout id={channel.id} variant="side" />
            {channel.type === 'dm' ? null : <Around channel={channel} />}
          </div>
        )}
        <SharedPictures channelId={channel.id} />
        <section className="side-part px-4 pt-3.5 pb-2" aria-labelledby="side-chats">
          <div className="flex items-center h-8">
            <h2 id="side-chats" className="font-display text-[20px] leading-none">
              Other chats
            </h2>
            <span className="ml-auto -mr-1.5">
              <IconButton label="New chat" onClick={() => openModal({ type: 'newDm' })} tooltipSide="bottom">
                <SquarePen size={17} />
              </IconButton>
            </span>
          </div>
          <OtherChats open={channel} />
          <button type="button" onClick={() => navigate('/channels/@me')} className="press h-9 text-[13px] text-shade hover:text-regolith">
            See all chats
          </button>
        </section>
      </div>
    </aside>
  );
}

/** Who's around in a group or a space, as faces: the whole list is one click away. */
function Around({ channel }: { channel: Channel }) {
  const people = useStore((s) => {
    const ids = channel.guildId ? Object.keys(s.members[channel.guildId] ?? {}) : (channel.recipientIds ?? []);
    return ids
      .filter((u) => u !== s.me?.id)
      .map((u) => ({ id: u, name: displayName(s, u, channel.guildId), on: (s.presences[u] ?? 'offline') !== 'offline' }))
      .sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
  }, jsonEq);
  if (!people.length) return null;
  const shown = people.slice(0, 10);
  return (
    <div className="px-4 mt-4 pb-1">
      <ul className="grid grid-cols-5 gap-x-1 gap-y-3">
        {shown.map((p) => (
          <li key={p.id} className="min-w-0">
            <button
              type="button"
              className={cn('press w-full flex flex-col items-center gap-1.5', !p.on && 'opacity-55 hover:opacity-100')}
              onClick={(e) => openProfile({ userId: p.id, guildId: channel.guildId ?? null, rect: e.currentTarget.getBoundingClientRect(), side: 'left' })}
              {...personProps(p.id, channel.guildId ?? null)}
            >
              <Avatar userId={p.id} size={40} />
              <span className="w-full text-center text-[12px] text-dust truncate">{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => openSheet({ type: 'people', guildId: channel.guildId ?? null, channelId: channel.id })} className="press mt-2 h-8 text-[13px] text-shade hover:text-regolith">
        See everyone{people.length > shown.length ? ` (${people.length + 1})` : ''}
      </button>
    </div>
  );
}
