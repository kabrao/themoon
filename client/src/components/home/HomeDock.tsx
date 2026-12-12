import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { ChevronUp, MessageSquarePlus, Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal, setLens } from '../../lib/ui';
import { GuildIcon } from '../Avatar';
import { ConvoGlyph } from '../layout/ConvoGlyph';
import { CountBadge, spacePath } from '../layout/bits';
import { convoIds, convoInfo, convoPath, shortAgo, useNow } from '../layout/convo';

const OPEN_DELAY = 90; // ms of hovering before it opens, so passing the mouse over it doesn't
const CLOSE_DELAY = 250; // ms after the mouse leaves before it closes

/**
 * The chats waiting for you, tucked into a frosted bar along the bottom of the sky. It shows the
 * three headings and their counts, and rises to show everything when you hover it, scroll down,
 * or click the handle. Your call controls ride on top of it.
 */
export function HomeDock({ stage, voice }: { stage: RefObject<HTMLElement | null>; voice?: ReactNode }) {
  const [open, setOpen] = useState(false);
  // "stuck" open: by the handle, by scrolling down, or by a tap. Then only you close it.
  const [stuck, setStuck] = useState(false);
  const dock = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isOpen = open || stuck;
  const stuckRef = useRef(stuck);
  stuckRef.current = stuck;

  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
    setStuck(false);
    // don't leave keyboard focus on something that's sliding out of view
    if (dock.current?.contains(document.activeElement) && document.activeElement !== dock.current.querySelector('.dock-handle')) {
      (document.activeElement as HTMLElement).blur();
    }
  };

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const inDock = (t: EventTarget | null) => !!dock.current && t instanceof Node && dock.current.contains(t);
    // scrolling down over the sky brings the chats up, scrolling up puts them away
    const onWheel = (e: WheelEvent) => {
      if (inDock(e.target)) return;
      if (e.deltaY > 12) setStuck(true);
      else if (e.deltaY < -12) close();
    };
    // clicking the open sky puts them away too
    const onDown = (e: PointerEvent) => {
      if (stuckRef.current && !inDock(e.target) && !(e.target instanceof Element && e.target.closest('.planet-system, button, a, input'))) close();
    };
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('pointerdown', onDown);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // a swipe on the bar, for phones
  const swipe = useRef<number | null>(null);

  return (
    <div
      ref={dock}
      className={cn('home-dock', isOpen && 'is-open')}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') later(() => setOpen(true), OPEN_DELAY);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') later(() => setOpen(false), CLOSE_DELAY);
      }}
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !e.currentTarget.matches(':hover')) setOpen(false);
      }}
    >
      {voice ? <div className="dock-voice">{voice}</div> : null}
      <section
        className="dock-sheet"
        aria-label="Your chats"
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse') swipe.current = e.clientY;
        }}
        onPointerMove={(e) => {
          if (swipe.current === null) return;
          const dy = e.clientY - swipe.current;
          if (dy < -28) {
            setStuck(true);
            swipe.current = null;
          } else if (dy > 28) {
            close();
            swipe.current = null;
          }
        }}
        onPointerUp={() => (swipe.current = null)}
        onPointerCancel={() => (swipe.current = null)}
      >
        <button
          type="button"
          className="dock-handle"
          aria-expanded={isOpen}
          aria-label={stuck ? 'Put your chats away' : 'Keep your chats open'}
          title={stuck ? 'Put away (Esc)' : 'Keep open'}
          onClick={() => (stuck ? close() : setStuck(true))}
        >
          <ChevronUp size={14} className="dock-chevron" />
        </button>
        <Columns open={isOpen} onHeading={() => (isOpen ? (stuck ? close() : setStuck(true)) : setStuck(true))} />
      </section>
    </div>
  );
}

function Columns({ open, onHeading }: { open: boolean; onHeading: () => void }) {
  const ids = useStore((s) => convoIds(s, 'all', null), jsonEq);
  const waiting = useStore(
    (s) =>
      ids.filter((id) => {
        const c = s.channels[id];
        return c && (isUnread(s, id) || (s.readStates[id]?.mentionCount ?? 0) > 0);
      }),
    jsonEq,
  );
  const mentions = useStore((s) => waiting.reduce((n, id) => n + (s.readStates[id]?.mentionCount ?? 0), 0));
  const earlier = ids.filter((id) => !waiting.includes(id)).slice(0, 12);
  const now = useNow();
  return (
    <div className="dock-columns">
      <div className="dock-col">
        <Heading onClick={onHeading} title="New for you" peek={<Peek ids={waiting} />}>
          {mentions ? <CountBadge count={mentions} /> : waiting.length ? <span className="dock-count">{waiting.length}</span> : null}
        </Heading>
        <div className="dock-list scroll-thin" inert={!open}>
          {waiting.length ? waiting.map((id) => <HomeRow key={id} id={id} now={now} />) : <p className="text-dust py-3 px-3">You’re all caught up. Nothing new since you last looked.</p>}
        </div>
      </div>
      <div className="dock-col">
        <Heading
          onClick={onHeading}
          title="Earlier"
          action={
            <button onClick={() => openModal({ type: 'newDm' })} className="press h-8 px-3 rounded-full text-[13px] text-dust hover:text-ink hover:bg-moon flex items-center gap-1.5">
              <MessageSquarePlus size={15} /> New chat
            </button>
          }
        />
        <div className="dock-list scroll-thin" inert={!open}>
          {earlier.length ? earlier.map((id) => <HomeRow key={id} id={id} now={now} quiet />) : <p className="text-dust py-3 px-3">No chats yet. Start one with a friend.</p>}
        </div>
      </div>
      <Spaces open={open} onHeading={onHeading} />
    </div>
  );
}

function Heading({ title, children, action, peek, onClick }: { title: string; children?: ReactNode; action?: ReactNode; peek?: ReactNode; onClick: () => void }) {
  return (
    <div className="dock-heading">
      <button type="button" onClick={onClick} className="dock-title">
        <span className="font-display text-[23px] leading-none text-regolith">{title}</span>
        {children}
        {peek}
      </button>
      {action}
    </div>
  );
}

/** A few faces from the chats waiting for you, so the closed bar shows who's there. */
function Peek({ ids }: { ids: string[] }) {
  const infos = useStore((s) => ids.slice(0, 3).map((id) => convoInfo(s, id)).filter((x) => !!x), jsonEq);
  if (!infos.length) return null;
  return (
    <span className="dock-peek flex -space-x-2 ml-1" aria-hidden>
      {infos.map((info) => (
        <span key={info.id} className="rounded-full ring-2 ring-[var(--dock-bg-solid)]">
          <ConvoGlyph info={{ ...info, unread: false, mentions: 0 }} size={22} cutout="var(--dock-bg-solid)" />
        </span>
      ))}
    </span>
  );
}

function HomeRow({ id, now, quiet }: { id: string; now: number; quiet?: boolean }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  const sub = info.typing.length ? `${info.typing[0].name} is typing…` : info.call ? 'In a call now' : info.preview || (info.type === 'group_dm' ? `${info.members} people` : info.guild ? `In ${info.guild.name}` : 'Direct chat');
  return (
    <button onClick={() => navigate(convoPath(info))} className={cn('dock-row press group', quiet && 'is-quiet')}>
      <ConvoGlyph info={info} size={40} cutout="var(--dock-bg-solid)" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn('truncate', quiet ? 'font-medium' : 'font-semibold')}>{info.name}</span>
          {info.guild ? <span className="text-[12.5px] text-shade truncate">{info.guild.name}</span> : null}
        </span>
        <span className={cn('block text-[13.5px] truncate', info.call ? 'text-mint' : 'text-dust')}>{sub}</span>
      </span>
      <span className="shrink-0 flex flex-col items-end gap-1">
        {info.lastAt ? <span className="text-[11px] tabular-nums text-shade">{shortAgo(info.lastAt, now)}</span> : null}
        {info.mentions ? <CountBadge count={info.mentions} /> : info.unread ? <span className="w-2 h-2 rounded-full bg-gold shadow-[0_0_8px_rgb(var(--gold-rgb)/0.8)]" aria-label="New messages" /> : null}
      </span>
    </button>
  );
}

function Spaces({ open, onHeading }: { open: boolean; onHeading: () => void }) {
  const navigate = useNavigate();
  const spaces = useStore(
    (s) =>
      s.guildOrder
        .map((id) => s.guilds[id])
        .filter(Boolean)
        .map((g) => {
          const chans = Object.values(s.channels).filter((c) => c.guildId === g.id);
          return {
            id: g.id,
            topics: chans.filter((c) => c.type === 'text').length,
            online: Object.keys(s.members[g.id] ?? {}).filter((u) => (s.presences[u] ?? 'offline') !== 'offline').length,
            unread: chans.some((c) => c.type === 'text' && isUnread(s, c.id)),
            mentions: chans.reduce((n, c) => n + (s.readStates[c.id]?.mentionCount ?? 0), 0),
          };
        }),
    jsonEq,
  );
  const guilds = useStore((s) => s.guilds);
  // people online across your spaces, counted once
  const online = useStore((s) => {
    const seen = new Set<string>();
    for (const gid of s.guildOrder) for (const u of Object.keys(s.members[gid] ?? {})) if (u !== s.me?.id && (s.presences[u] ?? 'offline') !== 'offline') seen.add(u);
    return seen.size;
  });
  return (
    <div className="dock-col">
      <Heading
        onClick={onHeading}
        title="Spaces"
        action={
          <button onClick={() => openModal({ type: 'createGuild' })} aria-label="Start or join a space" className="press w-8 h-8 rounded-full border border-dashed border-white/15 text-shade hover:text-moon hover:border-moon/50 flex items-center justify-center">
            <Plus size={15} />
          </button>
        }
      >
        {online ? (
          <span className="text-[12.5px] text-mint flex items-center gap-1.5 font-sans">
            <span className="w-1.5 h-1.5 rounded-full bg-mint" />
            {online} online
          </span>
        ) : null}
      </Heading>
      <div className="dock-list scroll-thin" inert={!open}>
        {spaces.length === 0 ? (
          <p className="text-dust py-3 px-3">You’re not in any space yet. Start one, or open an invite link a friend sent you.</p>
        ) : (
          spaces.map((sp) => (
            <button
              key={sp.id}
              onClick={() => {
                setLens(sp.id);
                navigate(spacePath(sp.id));
              }}
              className="dock-row press"
            >
              <GuildIcon guild={guilds[sp.id]} size={40} className="!rounded-full" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold truncate">{guilds[sp.id].name}</span>
                <span className="block text-[13px] text-shade truncate">
                  {sp.topics} {sp.topics === 1 ? 'topic' : 'topics'}, {sp.online} online
                </span>
              </span>
              {sp.mentions ? <CountBadge count={sp.mentions} /> : sp.unread ? <span className="w-2 h-2 rounded-full bg-gold shadow-[0_0_8px_rgb(var(--gold-rgb)/0.8)]" /> : null}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
