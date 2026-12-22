import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router';
import { Check, ChevronDown, Ellipsis, Headphones, Phone, Pin, Plus, Search, Users, Video, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { dmName, jsonEq, useStore } from '../../lib/store';
import { activateTab, closeOtherTabs, closeTab, openNewTab, tabChannel, useTabs } from '../../lib/tabs';
import type { Channel } from '../../lib/types';
import { openModal, openSheet } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, GuildIcon } from '../Avatar';
import { roomPath } from '../home/rooms';
import { useSpaceMenu } from '../space/spaceMenu';
import { Popover, openContextMenu, type MenuItem } from '../ui';
import { CountBadge, GroupIcon, RoomDot, spaceBadge, spacePath } from './bits';
import { useCoverSeen } from '../chat/Cover';
import { ConvoGlyph } from './ConvoGlyph';
import { convoIds, convoInfo, convoPath, liveRooms, type LiveRoom } from './convo';
import { TabIcon, tabTarget } from './TabStrip';

/*
 * Phones (under 768px wide): the top of a chat is one 48px title bar. The title opens the list of
 * the space's topics and rooms (with search in this chat, pins and the space's menu), so there's
 * no sideways topics row. A mint "2 live" chip opens every live room, each with its own Join.
 * Every control is a 44px target.
 */

type Anchor = { left: number; top: number; right: number; bottom: number };
type Nav = ReturnType<typeof useNavigate>;

// a DOMRect's sides are getters, so spreading one gives nothing: copy them out
const rect = (r: DOMRect): Anchor => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });

// One rule everywhere: a room's name and faces open its page; only "Join" joins.
function joinRoom(navigate: Nav, room: { id: string; guildId: string | null }) {
  navigate(roomPath(room));
  void joinVoice(room.id);
}

/** Opened from the keyboard (Enter or Space give a click with no pointer): focus goes into the panel. */
function useFocusIn(ref: React.RefObject<HTMLElement | null>, keyboard: boolean) {
  useEffect(() => {
    if (!keyboard) return;
    const t = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(t);
  }, [ref, keyboard]);
}

/** A 44px round icon button for the bar. */
function BarButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="ph-btn press">
      {children}
    </button>
  );
}

/** A dimmed page under an open panel, from the bar down, so the bar stays readable. */
function Scrim({ top }: { top: number }) {
  return createPortal(<div className="ph-scrim fade-in" style={{ top }} aria-hidden />, document.body);
}

// ------------------------------------------------------------------ the title (opens the list)

function useTitle(channel: Channel) {
  const name = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const guild = useStore((s) => (channel.guildId ? s.guilds[channel.guildId] : null));
  const other = useStore((s) => (channel.type === 'dm' ? ((channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null) : null));
  const meta = useStore((s) => {
    if (guild) return guild.name;
    if (channel.type === 'dm') {
      const u = other ? s.users[other] : null;
      return u?.customStatus || (u ? `@${u.username}` : '');
    }
    return `${channel.recipientIds?.length ?? 0} people`;
  });
  // somewhere else in this space has something new: the list is where you'd find it now
  const elsewhere = useStore((s) => {
    let unread = false;
    let mentions = 0;
    if (channel.guildId)
      for (const id of convoIds(s, channel.guildId, channel.id)) {
        if (id === channel.id) continue;
        const i = convoInfo(s, id);
        if (!i) continue;
        mentions += i.mentions;
        unread ||= i.unread;
      }
    return { unread, mentions };
  }, jsonEq);
  return { name, guild, other, meta, elsewhere };
}

function TitleButton({ channel, open, onToggle }: { channel: Channel; open: boolean; onToggle: (keyboard: boolean) => void }) {
  const t = useTitle(channel);
  const what = channel.guildId ? 'topics, rooms, search and pins' : 'search and pins';
  // the big opening under the bar already says who or what this is: the bar only offers what else there is
  const said = useCoverSeen(channel.id);
  return (
    <button
      data-head-title
      onClick={(e) => onToggle(e.detail === 0)}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`${t.name}${t.guild ? `, in ${t.guild.name}` : ''}. Show ${what}`}
      className={cn('ph-title press', open && 'is-open')}
    >
      {t.guild ? (
        <GuildIcon guild={t.guild} size={28} />
      ) : said ? null : channel.type === 'dm' ? (
        <Avatar userId={t.other} size={28} status cutout="var(--color-night-1)" />
      ) : (
        <GroupIcon size={28} />
      )}
      <span className="min-w-0 flex flex-col justify-center">
        {said && !t.guild ? null : <span className="ph-title-name">{said && t.guild ? t.guild.name : t.name}</span>}
        <span className={cn('ph-title-meta', said && !t.guild && 'is-alone')}>
          <span className="truncate">{said ? (t.guild ? 'Topics and rooms' : 'Search and pins') : t.meta}</span>
          <ChevronDown size={13} className={cn('shrink-0 transition-transform duration-200', open && 'rotate-180')} />
          {/* one quiet gold dot, not a count: beside the tab count a second number reads as noise */}
          {t.elsewhere.mentions || t.elsewhere.unread ? <span className="tab-dot ml-1" aria-hidden /> : null}
        </span>
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ the list from the title

function TopicPanel({ channel, anchor, keyboard, onClose }: { channel: Channel; anchor: Anchor; keyboard: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const guildId = channel.guildId;
  const ids = useStore((s) => (guildId ? convoIds(s, guildId, channel.id) : []), jsonEq);
  const types = useStore((s) => Object.fromEntries(ids.map((id) => [id, s.channels[id]?.type])), jsonEq);
  const topics = ids.filter((id) => types[id] === 'text');
  const rooms = ids.filter((id) => types[id] === 'voice');
  const name = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const box = useRef<HTMLDivElement>(null);
  useFocusIn(box, keyboard);
  const done = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const actions: { label: string; icon: React.ReactNode; run: () => void }[] = [];
  if (channel.type === 'dm' || channel.type === 'group_dm') actions.push({ label: 'Video call', icon: <Video size={18} />, run: () => void joinVoice(channel.id, { video: true }) });
  if (channel.type !== 'voice') {
    actions.push({ label: 'Search', icon: <Search size={18} />, run: () => openModal({ type: 'search', channelId: channel.id }) });
    actions.push({ label: 'Pinned', icon: <Pin size={18} />, run: () => openModal({ type: 'pins', channelId: channel.id }) });
  }

  return (
    <>
      <Scrim top={anchor.bottom} />
      <Popover anchor={{ ...anchor, left: 8 }} onClose={onClose} align="start" offset={6}>
        <div ref={box} role="dialog" aria-label={guildId ? 'Topics and rooms' : name} className="ph-panel glass">
          {actions.length ? (
            <div className="ph-actions" style={{ gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))` }}>
              {actions.map((a) => (
                <button key={a.label} onClick={done(a.run)} className="ph-action press">
                  {a.icon}
                  <span>{a.label}</span>
                </button>
              ))}
            </div>
          ) : null}
          {guildId ? (
            <div className="ph-list scroll-thin">
              <p className="ph-cap">Topics</p>
              {topics.map((id) => (
                <TopicRow key={id} id={id} active={id === channel.id} onGo={onClose} />
              ))}
              {rooms.length ? <p className="ph-cap mt-2">Rooms</p> : null}
              {rooms.map((id) => (
                <RoomRow key={id} id={id} active={id === channel.id} onGo={onClose} />
              ))}
              <SpaceFooter guildId={guildId} onClose={onClose} navigate={navigate} />
            </div>
          ) : null}
        </div>
      </Popover>
    </>
  );
}

function TopicRow({ id, active, onGo }: { id: string; active: boolean; onGo: () => void }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  const lit = !active && (info.unread || info.mentions > 0);
  return (
    <button
      onClick={() => {
        onGo();
        if (!active) navigate(convoPath(info));
      }}
      aria-current={active ? 'page' : undefined}
      aria-label={`${info.name}${active ? ', you’re here' : info.mentions ? `, ${info.mentions} for you` : lit ? ', new messages' : ''}`}
      className={cn('ph-row press', active && 'is-active', lit && 'is-lit')}
    >
      <ConvoGlyph info={info} size={24} plain cutout="var(--color-night-3)" />
      <span className="truncate flex-1 text-left">{info.name}</span>
      {info.mentions && !active ? <CountBadge count={info.mentions} /> : lit ? <span className="tab-dot" aria-hidden /> : null}
      {active ? <Check size={16} className="text-moon shrink-0" aria-hidden /> : null}
    </button>
  );
}

function RoomRow({ id, active, onGo }: { id: string; active: boolean; onGo: () => void }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  const inThis = useVoice((s) => s.channelId === id && s.status !== 'idle');
  if (!info) return null;
  const live = info.voice.length > 0;
  const room = { id, guildId: info.guild?.id ?? null };
  return (
    <div className={cn('ph-row is-room', active && 'is-active')}>
      <button
        onClick={() => {
          onGo();
          if (!active) navigate(roomPath(room));
        }}
        aria-current={active ? 'page' : undefined}
        className="press min-w-0 flex-1 h-full flex items-center gap-3 text-left"
        aria-label={`Open ${info.name}, ${live ? `${info.voice.length} here` : 'nobody here'}`}
      >
        {live ? (
          <RoomDot size={24} />
        ) : (
          <span className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-white/[0.05] text-shade">
            <Headphones size={13} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate">{info.name}</span>
          <span className={cn('block text-[13.5px] leading-tight mt-0.5', live ? 'text-mint' : 'text-shade')}>{inThis ? 'You’re in' : live ? `${info.voice.length} here` : 'Nobody here'}</span>
        </span>
        {live ? (
          <span className="flex -space-x-1.5 shrink-0 pr-1">
            {info.voice.slice(0, 3).map((u) => (
              <Avatar key={u} userId={u} size={22} className="ring-2 ring-night-3" />
            ))}
          </span>
        ) : null}
      </button>
      {live && !inThis ? (
        <button
          onClick={() => {
            onGo();
            joinRoom(navigate, room);
          }}
          aria-label={`Join ${info.name}`}
          className="ph-join press"
        >
          <span className="band-join">Join</span>
        </button>
      ) : null}
    </div>
  );
}

/** The space itself: its menu (invite, settings) and your other spaces, one row at the bottom. */
function SpaceFooter({ guildId, onClose, navigate }: { guildId: string; onClose: () => void; navigate: Nav }) {
  const g = useStore((s) => s.guilds[guildId]);
  const others = useStore((s) => s.guildOrder.filter((id) => id !== guildId && s.guilds[id]), jsonEq);
  const items = useSpaceMenu(guildId);
  const ref = useRef<HTMLButtonElement>(null);
  if (!g) return null;
  return (
    <button
      ref={ref}
      className="ph-space press"
      aria-haspopup="menu"
      aria-label={`${g.name}: space menu and your other spaces`}
      onClick={() => {
        const r = ref.current!.getBoundingClientRect();
        const st = useStore.getState();
        const all: MenuItem[] = [...items];
        if (others.length) {
          all.push({ separator: true }, { heading: 'Your other spaces' });
          for (const id of others) {
            const b = spaceBadge(st, id);
            all.push({ label: st.guilds[id].name, icon: <GuildIcon guild={st.guilds[id]} size={20} />, hint: b.mentions ? String(b.mentions) : undefined, onClick: () => navigate(spacePath(id)) });
          }
        }
        onClose();
        openContextMenu({ clientX: r.left + 12, clientY: r.top - 8, preventDefault: () => {} }, all);
      }}
    >
      <GuildIcon guild={g} size={24} />
      <span className="truncate flex-1 text-left">{g.name}</span>
      <span className="text-shade text-[13.5px] font-normal shrink-0">Space and invites</span>
      <Ellipsis size={18} className="text-shade shrink-0" />
    </button>
  );
}

// ------------------------------------------------------------------ live: the chip

/** A mint "2 live" chip with a couple of faces. It opens every live room, this space's first, each with a Join. */
function LiveChip({ guildId }: { guildId: string | null }) {
  const navigate = useNavigate();
  const { channelId } = useParams();
  const all = useStore((s) => liveRooms(s), jsonEq);
  // the room you're looking at has its own big Join on its page
  const live = all.filter((r) => r.id !== channelId);
  const [open, setOpen] = useState<{ anchor: Anchor; keyboard: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useFocusIn(box, !!open?.keyboard);
  if (!live.length) return null;
  const here = guildId ? live.filter((r) => r.guildId === guildId) : [];
  const elsewhere = live.filter((r) => !here.includes(r));
  const hereName = guildId ? useStore.getState().guilds[guildId]?.name : '';
  const faces = live.flatMap((r) => r.people).slice(0, 2);
  const close = () => setOpen(null);
  return (
    <>
      <button
        data-live-chip
        onClick={(e) => setOpen(open ? null : { anchor: rect(e.currentTarget.closest('header')!.getBoundingClientRect()), keyboard: e.detail === 0 })}
        aria-haspopup="dialog"
        aria-expanded={!!open}
        aria-label={`${live.length} ${live.length === 1 ? 'room' : 'rooms'} live. Show them`}
        className={cn('ph-chip-hit press', open && 'is-open')}
      >
        <span className="ph-chip">
          <span className="flex -space-x-1.5">
            {faces.map((id) => (
              <Avatar key={id} userId={id} size={20} className="ring-[1.5px] ring-night-1" />
            ))}
          </span>
          <span className="tabular-nums">{live.length} live</span>
        </span>
      </button>
      {open ? (
        <>
          <Scrim top={open.anchor.bottom} />
          <Popover anchor={{ ...open.anchor, left: 8 }} onClose={close} align="start" offset={6}>
            <div ref={box} role="dialog" aria-label="Live now" className="ph-panel glass">
              <div className="ph-list scroll-thin">
                {here.length ? <p className="ph-cap">Live in {hereName}</p> : null}
                {here.map((r) => (
                  <LiveRow key={r.id} room={r} onGo={close} navigate={navigate} showWhere={false} />
                ))}
                {elsewhere.length ? <p className={cn('ph-cap', here.length > 0 && 'mt-2')}>{here.length ? 'In your other spaces' : 'Live now'}</p> : null}
                {elsewhere.map((r) => (
                  <LiveRow key={r.id} room={r} onGo={close} navigate={navigate} showWhere />
                ))}
              </div>
            </div>
          </Popover>
        </>
      ) : null}
    </>
  );
}

function LiveRow({ room, onGo, navigate, showWhere }: { room: LiveRoom; onGo: () => void; navigate: Nav; showWhere: boolean }) {
  const inThis = useVoice((s) => s.channelId === room.id && s.status !== 'idle');
  return (
    <div className="ph-row is-room is-tall">
      <button
        onClick={() => {
          onGo();
          navigate(roomPath(room));
        }}
        className="press min-w-0 flex-1 h-full flex items-center gap-3 text-left"
        aria-label={`Open ${room.name}, ${room.people.length} here${showWhere && room.where ? `, ${room.where}` : ''}`}
      >
        <RoomDot size={30} />
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[19px] leading-[1.25] truncate">{room.name}</span>
          <span className="block text-[13.5px] leading-none mt-1.5 truncate text-dust">
            <span className="text-mint">{inThis ? 'You’re in' : `${room.people.length} here`}</span>
            {showWhere && room.where ? ` · ${room.where}` : ''}
          </span>
        </span>
        <span className="flex -space-x-1.5 shrink-0 pr-1">
          {room.people.slice(0, 3).map((u) => (
            <Avatar key={u} userId={u} size={24} className="ring-2 ring-night-3" />
          ))}
        </span>
      </button>
      {inThis ? null : (
        <button
          onClick={() => {
            onGo();
            joinRoom(navigate, room);
          }}
          aria-label={`Join ${room.name}`}
          className="ph-join press"
        >
          <span className="band-join">Join</span>
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ the bar

/** The 48px title bar at the top of a chat or room on a phone, under the tab row. */
export function PhoneTitleBar({ channel, extra }: { channel: Channel; extra?: React.ReactNode }) {
  const [open, setOpen] = useState<{ anchor: Anchor; keyboard: boolean } | null>(null);
  const bar = useRef<HTMLElement>(null);
  const inCall = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  const isDm = channel.type === 'dm' || channel.type === 'group_dm';
  const said = useCoverSeen(channel.id); // its own Call button is right below
  return (
    <header ref={bar} className="ph-bar">
      <TitleButton channel={channel} open={!!open} onToggle={(keyboard) => setOpen(open ? null : { anchor: rect(bar.current!.getBoundingClientRect()), keyboard })} />
      <div className="ml-auto flex items-center shrink-0">
        <LiveChip guildId={channel.guildId} />
        {extra}
        {isDm && !inCall && !said ? (
          <BarButton label="Start voice call" onClick={() => void joinVoice(channel.id)}>
            <Phone size={20} />
          </BarButton>
        ) : null}
        {channel.guildId ? (
          <BarButton label="Everyone in this space" onClick={() => openSheet({ type: 'people', guildId: channel.guildId })}>
            <Users size={20} />
          </BarButton>
        ) : channel.type === 'group_dm' ? (
          <BarButton label="People in this group" onClick={() => openSheet({ type: 'people', guildId: null, channelId: channel.id })}>
            <Users size={20} />
          </BarButton>
        ) : null}
      </div>
      {open ? <TopicPanel channel={channel} anchor={open.anchor} keyboard={open.keyboard} onClose={() => setOpen(null)} /> : null}
    </header>
  );
}

// ------------------------------------------------------------------ the phone's tab list

/** Every open tab (the tab count opens it), each with a 44px ×, then New tab and Close other tabs. */
export function TabListPanel({ anchor, keyboard, onClose }: { anchor: Anchor; keyboard: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);
  const infos = useStore((s) => Object.fromEntries(tabs.map((t) => [t.id, tabChannel(t.path) ? convoInfo(s, tabChannel(t.path)!) : null])), jsonEq);
  const box = useRef<HTMLDivElement>(null);
  useFocusIn(box, keyboard);
  const go = (path: string | null) => {
    const to = tabTarget(path);
    if (to) navigate(to);
  };
  // the last one closed: nothing left to list
  useEffect(() => {
    if (!tabs.length) onClose();
  }, [tabs.length, onClose]);
  const others = tabs.length > 1 && active !== null;
  return (
    <>
      <Scrim top={anchor.bottom} />
      <Popover anchor={{ ...anchor, left: 8 }} onClose={onClose} align="start" offset={6}>
        <div ref={box} role="dialog" aria-label="Your tabs" className="ph-panel is-tabs glass">
          <p className="ph-cap">Your tabs</p>
          <div className="ph-list scroll-thin" role="list">
            {tabs.map((t) => {
              const info = infos[t.id];
              const label = info ? (info.guild && info.type !== 'voice' ? `${info.name} · ${info.guild.name}` : info.name) : 'New tab';
              const on = t.id === active;
              return (
                <div key={t.id} role="listitem" className={cn('ph-row is-tab', on && 'is-active')}>
                  <button
                    onClick={() => {
                      onClose();
                      go(activateTab(t.id));
                    }}
                    aria-current={on ? 'page' : undefined}
                    className="press min-w-0 flex-1 h-full flex items-center gap-3 text-left"
                  >
                    {info ? <TabIcon info={info} /> : <Plus size={18} className="text-shade shrink-0 mx-px" />}
                    <span className="truncate">
                      {info ? info.name : 'New tab'}
                      {info?.guild && info.type !== 'voice' ? <span className="text-shade font-normal"> · {info.guild.name}</span> : null}
                    </span>
                  </button>
                  <button onClick={() => go(closeTab(t.id))} aria-label={`Close ${label}`} className="ph-btn ph-close press">
                    <X size={17} />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="ph-tab-foot">
            <button
              onClick={() => {
                onClose();
                go(openNewTab());
              }}
              className="ph-row press"
            >
              <Plus size={18} className="text-dust shrink-0" />
              <span className="flex-1 text-left">New tab</span>
            </button>
            {others ? (
              <button onClick={() => closeOtherTabs()} className="ph-row press">
                <X size={18} className="text-dust shrink-0" />
                <span className="flex-1 text-left">Close other tabs</span>
              </button>
            ) : null}
          </div>
        </div>
      </Popover>
    </>
  );
}
