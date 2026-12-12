import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { ChevronDown, MessageCircle, Plus, Search, Sparkles, Users } from 'lucide-react';
import { cn } from '../../lib/format';
import { useGuildPerms } from '../../lib/perms';
import { sigStyle } from '../../lib/signature';
import { jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet, openSwitcher, setLens, useUI } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, GuildIcon, MoonMark } from '../Avatar';
import { plainPreview } from '../chat/MessageContent';
import { channelMenu, useSpaceMenu } from '../space/spaceMenu';
import { MenuList, Popover, Tooltip, openContextMenu } from '../ui';
import { MeButton, VoiceCapsule } from './Controls';
import { ConvoGlyph } from './ConvoGlyph';
import { CountBadge, dmMentions, spaceBadge, useFadeEdges } from './bits';
import { convoIds, convoInfo, convoPath, liveRooms, useNow, warmth } from './convo';

/**
 * The horizon: when a chat is open, the night sky folds into this band across the top.
 * Your chats sit along the horizon as little moons (the more recent, the higher they rise),
 * a gold crescent means something new, and a live room rises on the right.
 */
export function Horizon({ activeId, routeGuildId }: { activeId: string | null; routeGuildId: string | null }) {
  const rawLens = useUI((s) => s.lens);
  const guildIds = useStore((s) => s.guildOrder);
  const lens = rawLens === 'all' || rawLens === 'chats' || guildIds.includes(rawLens) ? rawLens : 'all';

  // follow where you went: opening a topic in another space shows that space's moons
  const activeIsDm = useStore((s) => (activeId ? !s.channels[activeId]?.guildId : false));
  useEffect(() => {
    const cur = useUI.getState().lens;
    if (routeGuildId && cur !== 'all' && cur !== routeGuildId) useUI.setState({ lens: routeGuildId });
    if (activeId && activeIsDm && cur !== 'all' && cur !== 'chats') useUI.setState({ lens: 'chats' });
  }, [routeGuildId, activeId, activeIsDm]);

  return (
    <header className="horizon-band shrink-0 relative z-20 flex flex-col" aria-label="Your chats">
      <div className="flex items-center gap-2 pl-2 pr-2 md:pl-5 md:pr-4 h-12 md:h-[54px]">
        <HomeLink />
        <LensChips lens={lens} />
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <Tooltip label="Find anything (Ctrl K)" side="bottom">
            <button onClick={() => openSwitcher()} aria-label="Find anything" className="press h-9 md:w-[220px] w-9 md:px-3.5 rounded-full ring-1 ring-white/[0.1] text-shade hover:text-regolith hover:ring-moon/40 flex items-center justify-center md:justify-start gap-2 text-[13px]">
              <Search size={15} className="shrink-0" />
              <span className="max-md:hidden truncate">Find anything</span>
              <kbd className="max-md:hidden ml-auto keycap">Ctrl K</kbd>
            </button>
          </Tooltip>
          <FriendsButton />
          <MeButton size={32} />
        </div>
      </div>
      <div className="flex items-end min-h-0 h-[86px] md:h-[92px]">
        <MoonRow lens={lens} activeId={activeId} />
        <BandRoom />
      </div>
      <PhoneVoice />
    </header>
  );
}

function HomeLink() {
  const navigate = useNavigate();
  return (
    <button onClick={() => navigate('/channels/@me')} aria-label="Tonight, your home" className="press shrink-0 flex items-center gap-2 h-10 pl-1 pr-3 rounded-full hover:bg-white/[0.05]">
      <MoonMark size={26} glow />
      <span className="font-display text-[24px] leading-none max-md:hidden">Tonight</span>
    </button>
  );
}

export function FriendsButton() {
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  return (
    <Tooltip label="Friends" side="bottom">
      <button onClick={() => openSheet({ type: 'friends' })} aria-label="Friends" className="press relative w-9 h-9 rounded-full text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center justify-center">
        <Users size={18} />
        <CountBadge count={pending} className="absolute -top-1 -right-1 ring-2 ring-night-1" />
      </button>
    </Tooltip>
  );
}

// ------------------------------------------------------------------ what the band shows

function LensChips({ lens }: { lens: string }) {
  const ids = useStore((s) => s.guildOrder);
  const chats = useStore(dmMentions);
  const dmUnread = useStore((s) => Object.values(s.channels).some((c) => (c.type === 'dm' || c.type === 'group_dm') && !c.hidden && (s.readStates[c.id]?.mentionCount ?? 0) === 0 && convoInfo(s, c.id)?.unread));
  const bar = useRef<HTMLDivElement>(null);
  useFadeEdges(bar);
  return (
    <div
      ref={bar}
      className="min-w-0 flex items-center gap-1 overflow-x-auto scroll-none md:ml-3"
      role="tablist"
      aria-label="Show"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
    >
      <Chip active={lens === 'all'} onClick={() => setLens('all')} label="Everything">
        <Sparkles size={14} />
        <span className="max-md:hidden">Everything</span>
      </Chip>
      <Chip active={lens === 'chats'} onClick={() => setLens('chats')} badge={chats} dot={dmUnread} label="Chats">
        <MessageCircle size={14} />
        <span className="max-md:hidden">Chats</span>
      </Chip>
      {ids.map((id) => (
        <SpaceChip key={id} id={id} active={lens === id} />
      ))}
      <Tooltip label="Start or join a space" side="bottom">
        <button onClick={() => openModal({ type: 'createGuild' })} aria-label="Start or join a space" className="press shrink-0 w-8 h-8 rounded-full border border-dashed border-white/15 text-shade hover:text-moon hover:border-moon/50 flex items-center justify-center">
          <Plus size={15} />
        </button>
      </Tooltip>
    </div>
  );
}

function Chip({ active, onClick, badge = 0, dot, label, children, onContextMenu }: { active: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; badge?: number; dot?: boolean; label: string; children: React.ReactNode; onContextMenu?: (e: React.MouseEvent) => void }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      aria-label={label}
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        'press relative shrink-0 h-8 rounded-full flex items-center gap-1.5 px-2.5 md:px-3 text-[13px] font-medium whitespace-nowrap transition-colors',
        active ? 'bg-moon/[0.13] text-regolith ring-1 ring-inset ring-moon/40' : 'text-dust hover:text-regolith hover:bg-white/[0.06]',
      )}
    >
      {children}
      {badge ? <CountBadge count={badge} /> : dot && !active ? <span className="w-1.5 h-1.5 rounded-full bg-gold" /> : null}
    </button>
  );
}

function SpaceChip({ id, active }: { id: string; active: boolean }) {
  const g = useStore((s) => s.guilds[id]);
  const badge = useStore((s) => spaceBadge(s, id), jsonEq);
  const items = useSpaceMenu(id);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  if (!g) return null;
  return (
    <>
      <Chip
        active={active}
        label={active ? `${g.name}: space menu` : g.name}
        badge={badge.mentions}
        dot={badge.unread}
        onClick={(e) => (active ? setMenu(e.currentTarget.getBoundingClientRect()) : setLens(id))}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu((e.currentTarget as HTMLElement).getBoundingClientRect());
        }}
      >
        <GuildIcon guild={g} size={20} className="!rounded-full -ml-1" />
        <span className="max-w-[130px] truncate">{g.name}</span>
        {active ? <ChevronDown size={13} className={cn('text-shade transition-transform', menu && 'rotate-180')} /> : null}
      </Chip>
      {menu ? (
        <Popover anchor={menu} onClose={() => setMenu(null)} align="start">
          <div className="w-[250px]">
            <MenuList items={items} onClose={() => setMenu(null)} />
          </div>
        </Popover>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ the moons

function MoonRow({ lens, activeId }: { lens: string; activeId: string | null }) {
  const ids = useStore((s) => convoIds(s, lens, activeId), jsonEq);
  const row = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState<{ id: string; rect: DOMRect } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const now = useNow();
  useFadeEdges(row);

  // keep the open chat in view
  useEffect(() => {
    const el = activeId ? row.current?.querySelector<HTMLElement>(`[data-moon="${activeId}"]`) : null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId, lens]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const hover = (id: string | null, el?: HTMLElement) => {
    window.clearTimeout(timer.current);
    if (!id || !el || id === activeId) return setPeek(null);
    const rect = el.getBoundingClientRect();
    timer.current = window.setTimeout(() => setPeek({ id, rect }), peek ? 80 : 450);
  };

  return (
    <div
      ref={row}
      className="moon-row flex-1 min-w-0 h-full flex items-end gap-0.5 px-2 md:px-5 overflow-x-auto overflow-y-hidden scroll-none"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
      onMouseLeave={() => hover(null)}
    >
      {ids.map((id, i) => (
        <MoonItem key={id} id={id} active={id === activeId} now={now} rank={lens === 'all' || lens === 'chats' ? i : -1} onHover={hover} />
      ))}
      {ids.length === 0 ? (
        <div className="self-center flex items-center gap-3 text-sm text-dust pl-2">
          {lens === 'chats' || lens === 'all' ? 'No chats yet.' : 'No topics here yet.'}
          {lens === 'chats' || lens === 'all' ? (
            <button onClick={() => openModal({ type: 'newDm' })} className="press h-8 px-3 rounded-full bg-moon text-ink font-semibold text-[13px]">
              New chat
            </button>
          ) : null}
        </div>
      ) : (
        <Tooltip label="New chat" side="bottom">
          <button onClick={() => openModal({ type: 'newDm' })} aria-label="New chat" className="press shrink-0 mb-[26px] ml-1 w-10 h-10 rounded-full border border-dashed border-white/15 text-shade hover:text-moon hover:border-moon/50 flex items-center justify-center">
            <Plus size={17} />
          </button>
        </Tooltip>
      )}
      {peek ? <Peek id={peek.id} rect={peek.rect} /> : null}
    </div>
  );
}

function MoonItem({ id, active, now, rank, onHover }: { id: string; active: boolean; now: number; rank: number; onHover: (id: string | null, el?: HTMLElement) => void }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  const channel = useStore((s) => s.channels[id]);
  const perms = useGuildPerms(info?.guild?.id);
  const inThis = useVoice((s) => s.channelId === id && s.status !== 'idle');
  if (!info || !channel) return null;
  const isRoom = info.type === 'voice';
  // recent chats rise a little above the horizon
  const rise = rank >= 0 ? Math.round(warmth(info.lastAt, now) * 12) : isRoom && info.voice.length ? 8 : 0;
  const open = async () => {
    onHover(null);
    navigate(convoPath(info));
    if (isRoom && !inThis) await joinVoice(id);
  };
  const lit = info.unread || info.mentions > 0;
  return (
    <button
      data-moon={id}
      onClick={() => void open()}
      onMouseEnter={(e) => onHover(id, e.currentTarget)}
      onFocus={(e) => onHover(id, e.currentTarget)}
      onBlur={() => onHover(null)}
      onContextMenu={(e) => {
        if (!info.guild) return;
        const items = channelMenu(channel, perms, info.unread);
        if (items.length) openContextMenu(e, items);
      }}
      aria-current={active ? 'page' : undefined}
      aria-label={`${info.name}${info.mentions ? `, ${info.mentions} mentions` : lit ? ', new messages' : ''}`}
      className={cn('moon-item press group relative shrink-0 w-[74px] md:w-[82px] flex flex-col items-center gap-1.5 pb-3 pt-2', rank > 9 && !lit && !active && 'opacity-60 hover:opacity-100')}
      style={{ ...sigStyle(info.lastAuthor ?? id), transform: `translateY(${-rise}px)` }}
    >
      <span className="relative transition-transform duration-300 ease-[var(--ease-spring)] group-hover:-translate-y-1">
        <ConvoGlyph info={info} size={40} active={active} inRoom={inThis} cutout="var(--color-night-2)" />
        {info.mentions ? <CountBadge count={info.mentions} className="absolute -top-1.5 -right-2 ring-2 ring-night-2" /> : null}
      </span>
      <span className={cn('max-w-full truncate text-[12px] leading-tight px-0.5', active ? 'text-regolith font-semibold' : lit ? 'text-regolith font-medium' : 'text-dust group-hover:text-regolith')}>
        {info.typing.length ? <span className="sig-text" style={sigStyle(info.typing[0].id)}>typing…</span> : info.name}
      </span>
      {isRoom && info.voice.length ? (
        <span className="absolute top-0 right-2 flex -space-x-1.5">
          {info.voice.slice(0, 3).map((u) => (
            <Avatar key={u} userId={u} size={16} className="ring-2 ring-night-2" />
          ))}
        </span>
      ) : null}
      {active ? <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-[2px] rounded-full bg-moon shadow-[0_0_12px_var(--accent-glow)]" aria-hidden /> : null}
    </button>
  );
}

/** Hover a moon to read the last few lines without leaving the chat you're in. */
function Peek({ id, rect }: { id: string; rect: DOMRect }) {
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  const last = useStore((s) => (s.messages[id]?.items ?? []).filter((m) => !m.failed).slice(-3), jsonEq);
  const names = useStore((s) => Object.fromEntries(last.map((m) => [m.authorId ?? '', m.authorId === s.me?.id ? 'You' : (s.members[s.channels[id]?.guildId ?? '']?.[m.authorId ?? '']?.nickname ?? s.users[m.authorId ?? '']?.displayName ?? s.users[m.authorId ?? '']?.username ?? '')])), jsonEq);
  if (!info) return null;
  const width = 320;
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - 40));
  return createPortal(
    <div className="pop-in fixed z-50 rounded-card glass shadow-pop p-3.5 pointer-events-none" style={{ left, top: rect.bottom + 6, width }} role="tooltip">
      <div className="flex items-baseline gap-2">
        <span className="font-display text-[22px] leading-none truncate">{info.name}</span>
        {info.guild ? <span className="text-[12px] text-shade truncate">{info.guild.name}</span> : null}
      </div>
      {last.length ? (
        <div className="mt-2.5 space-y-1.5">
          {last.map((m) => (
            <div key={m.id} className="text-[13px] leading-snug line-clamp-2">
              <span className="sig-text font-semibold" style={sigStyle(m.authorId)}>
                {names[m.authorId ?? '']}
              </span>{' '}
              <span className="text-dust">{m.content ? plainPreview(m.content, info.guild?.id ?? null) : m.attachments.length ? 'Sent a file' : 'Sent a GIF'}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[13px] text-shade">{info.type === 'voice' ? (info.voice.length ? `${info.voice.length} in here. Click to join.` : 'Nobody here. Click to join.') : info.lastAt ? 'Open it to read what’s new.' : 'Nothing here yet.'}</p>
      )}
      <p className="mt-2.5 text-[11.5px] text-shade">{info.mentions ? `${info.mentions} for you. ` : info.unread ? 'Something new. ' : ''}Click to open.</p>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ the room on the right

function useBandRoom() {
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const live = useStore((s) => liveRooms(s), jsonEq);
  return { inRoom, room: live[0] ?? null };
}

function BandRoom() {
  const navigate = useNavigate();
  const { inRoom, room } = useBandRoom();
  if (inRoom) {
    return (
      <div className="max-md:hidden shrink-0 w-[330px] pr-4 pb-4">
        <VoiceCapsule />
      </div>
    );
  }
  if (!room) return null;
  return (
    <div className="max-md:hidden shrink-0 flex items-center gap-3 pr-5 pb-5 pl-4 slide-up">
      <button
        onClick={() => {
          navigate(room.guildId ? `/channels/${room.guildId}/${room.id}` : `/channels/@me/${room.id}`);
          void joinVoice(room.id);
        }}
        className="press flex items-center gap-3 group text-left"
        aria-label={`Join ${room.name}`}
      >
        <span className="drift">
          <MoonMark size={46} glow craters phase={0.5} />
        </span>
        <span className="min-w-0">
          <span className="block font-display text-[24px] leading-none truncate max-w-[150px]">{room.name}</span>
          <span className="block text-[12px] text-dust mt-1 truncate max-w-[170px]">
            {room.people.length === 1 ? '1 friend talking' : `${room.people.length} talking`}
            {room.where && room.where !== 'Call' ? `, ${room.where}` : ''}
          </span>
        </span>
        <span className="flex -space-x-1.5">
          {room.people.slice(0, 4).map((id) => (
            <Avatar key={id} userId={id} size={26} className="ring-2 ring-night-2" />
          ))}
        </span>
        <span className="h-8 px-3.5 rounded-full bg-mint text-ink text-[13px] font-semibold flex items-center group-hover:brightness-110">Join</span>
      </button>
    </div>
  );
}

/** On phones the room or call sits on its own line under the moons. */
function PhoneVoice() {
  const navigate = useNavigate();
  const { inRoom, room } = useBandRoom();
  if (inRoom) {
    return (
      <div className="md:hidden px-2 pb-2">
        <VoiceCapsule />
      </div>
    );
  }
  if (!room) return null;
  return (
    <div className="md:hidden px-2 pb-2">
      <button
        onClick={() => {
          navigate(room.guildId ? `/channels/${room.guildId}/${room.id}` : `/channels/@me/${room.id}`);
          void joinVoice(room.id);
        }}
        className="press w-full flex items-center gap-2.5 h-11 pl-2 pr-1.5 rounded-full bg-mint/10 ring-1 ring-inset ring-mint/25"
      >
        <MoonMark size={26} glow phase={0.5} />
        <span className="font-medium text-[13.5px] truncate">{room.name}</span>
        <span className="flex -space-x-1.5">
          {room.people.slice(0, 4).map((id) => (
            <Avatar key={id} userId={id} size={20} className="ring-2 ring-night-2" />
          ))}
        </span>
        <span className="ml-auto h-8 px-3.5 rounded-full bg-mint text-ink text-[13px] font-semibold flex items-center">Join</span>
      </button>
    </div>
  );
}
