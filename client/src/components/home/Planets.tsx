import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { HeadphoneOff, Headphones, MicOff, MonitorUp, Plus, Video } from 'lucide-react';
import { cn } from '../../lib/format';
import { signatureHue } from '../../lib/signature';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { sortChannels } from '../layout/bits';
import type { LiveRoom } from '../layout/convo';

// Where planets sit in the sky, as fractions of the planet field. The layouts are spread out, and
// the scale worked out below shrinks every system until none of them touch.
const WIDE: [number, number][][] = [
  [[0.55, 0.47]],
  [[0.3, 0.38], [0.74, 0.6]],
  [[0.22, 0.6], [0.52, 0.3], [0.82, 0.62]],
  [[0.18, 0.32], [0.45, 0.7], [0.66, 0.24], [0.87, 0.66]],
  [[0.14, 0.3], [0.36, 0.72], [0.55, 0.26], [0.74, 0.7], [0.9, 0.3]],
  [[0.15, 0.28], [0.5, 0.22], [0.85, 0.3], [0.22, 0.76], [0.55, 0.72], [0.87, 0.78]],
];
const TALL: [number, number][][] = [
  [[0.5, 0.5]],
  [[0.32, 0.3], [0.68, 0.72]],
  [[0.3, 0.2], [0.7, 0.5], [0.32, 0.82]],
  [[0.28, 0.17], [0.72, 0.39], [0.28, 0.62], [0.72, 0.85]],
  [[0.27, 0.12], [0.73, 0.3], [0.27, 0.5], [0.73, 0.69], [0.3, 0.88]],
  [[0.27, 0.11], [0.73, 0.27], [0.27, 0.43], [0.73, 0.59], [0.27, 0.75], [0.73, 0.9]],
];
const MAX_PLANETS = 6;
const MAX_FACES = 5; // faces with name tags on the orbit; everyone else is a "+N"
const TILT = 0.5; // how flat the orbits look (1 = seen from straight above)
const FACE = 46; // a friend's face; someone you don't know is a little smaller
const LABEL = 92; // the room's name, who's there and the Join button, under the planet

type Moon = { key: string; id: string | null; friend: boolean; more?: number };

interface System {
  room: LiveRoom;
  mine: boolean;
  pr: number; // planet radius
  r1: number; // the orbit
  inner: Moon[];
  known: string[]; // you and your friends in the room, you first
  others: string[];
  hw: number; // half the system's width, for spacing
  top: number; // how far it reaches above its center
  bottom: number; // and below (the label sits there)
}

function hashOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildSystem(room: LiveRoom, mine: boolean, meId: string | undefined, friends: Set<string>): System {
  const isKnown = (id: string) => id === meId || friends.has(id);
  const known = room.people.filter(isKnown).sort((a, b) => (a === meId ? -1 : b === meId ? 1 : 0));
  const others = room.people.filter((id) => !isKnown(id));
  // people first: faces you know, then the rest, and a "+N" for whoever doesn't fit
  const everyone = [...known, ...others];
  const fit = everyone.length <= MAX_FACES + 1 ? everyone.length : MAX_FACES;
  const inner: Moon[] = everyone.slice(0, fit).map((id) => ({ key: id, id, friend: isKnown(id) }));
  if (everyone.length > fit) inner.push({ key: 'more', id: null, friend: false, more: everyone.length - fit });
  const pr = 34 + 5 * Math.min(room.people.length, 6);
  // the orbit widens a little when it gets busy, so the faces and their names don't pile up
  const r1 = pr + 54 + Math.max(0, inner.length - 3) * 16;
  const reachY = r1 * TILT;
  return {
    room,
    mine,
    pr,
    r1,
    inner,
    known,
    others,
    hw: r1 + FACE / 2 + 30,
    top: Math.max(pr + 12, reachY + FACE / 2 + 6),
    bottom: Math.max(pr + 12, reachY + FACE / 2 + 20) + LABEL,
  };
}

/** Keeps track of an element's size. */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/**
 * Every live room as a planet. The people in it are moons circling it: you and your friends close
 * in and bright, everyone else further out and softer. Hover a planet to see who's there.
 */
export function Planets({ rooms, inRoom, className }: { rooms: LiveRoom[]; inRoom: string | null; className?: string }) {
  const [field, size] = useSize<HTMLDivElement>();
  const meId = useStore((s) => s.me?.id);
  const friendIds = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'friend').map((r) => r.userId), jsonEq);
  const friends = new Set(friendIds);
  // your room always gets a planet, even in a busy sky
  const shown = [...rooms].sort((a, b) => (a.id === inRoom ? -1 : b.id === inRoom ? 1 : 0)).slice(0, MAX_PLANETS);
  const hidden = rooms.length - shown.length;
  // a steady place for each room, so planets don't swap places when someone joins
  const systems = [...shown].sort((a, b) => (a.id < b.id ? -1 : 1)).map((r) => buildSystem(r, r.id === inRoom, meId, friends));
  const tall = size.w < size.h * 0.95;
  const slots = (tall ? TALL : WIDE)[Math.max(0, systems.length - 1)] ?? [];
  const pos = systems.map((_, i) => ({ x: (slots[i]?.[0] ?? 0.5) * size.w, y: (slots[i]?.[1] ?? 0.5) * size.h }));

  // one scale for the whole sky: the largest that keeps every system apart and inside the field
  // a lone planet can be bigger than one in a busy sky
  // a big window gets a bigger sky
  const roomy = Math.min(1.45, Math.max(1, Math.min(size.w / 1000, size.h / 640)));
  let scale = (systems.length === 1 ? 1.25 : systems.length === 2 ? 1.12 : 1.05) * roomy;
  systems.forEach((a, i) => {
    const p = pos[i];
    scale = Math.min(scale, p.x / a.hw, (size.w - p.x) / a.hw, p.y / a.top, (size.h - p.y) / a.bottom);
    for (let j = i + 1; j < systems.length; j++) {
      const b = systems[j];
      const q = pos[j];
      const dy = q.y - p.y;
      const reachY = dy >= 0 ? a.bottom + b.top : a.top + b.bottom;
      scale = Math.min(scale, Math.max(Math.abs(p.x - q.x) / (a.hw + b.hw), Math.abs(dy) / reachY));
    }
  });
  scale = Math.max(0.55, scale);

  return (
    <div ref={field} className={cn('planet-field', rooms.length === 0 && 'is-quiet', className)} style={{ '--n': Math.min(rooms.length, MAX_PLANETS) } as React.CSSProperties}>
      {rooms.length === 0 ? (
        <QuietSky />
      ) : size.w > 0 ? (
        systems.map((sys, i) => <PlanetSystem key={sys.room.id} sys={sys} x={pos[i].x} y={pos[i].y} scale={scale} side={pos[i].x > size.w * 0.5 ? 'left' : 'right'} />)
      ) : null}
      {hidden > 0 ? <p className="absolute right-2 bottom-0 text-[12.5px] text-shade">{hidden === 1 ? 'One more room is live too.' : `${hidden} more rooms are live too.`}</p> : null}
    </div>
  );
}

function PlanetSystem({ sys, x, y, scale, side }: { sys: System; x: number; y: number; scale: number; side: 'left' | 'right' }) {
  const navigate = useNavigate();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hover || focus || pinned;
  const openRef = useRef(open);
  openRef.current = open;
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moonEls = useRef(new Map<string, HTMLElement>());
  const { room } = sys;
  const h = hashOf(room.id);
  const hue = signatureHue(room.id);
  // rooms in the same space share a ring color
  const ringHue = signatureHue(room.guildId ?? room.id) + 40;
  const banded = h % 3 !== 0;
  const ringed = !!room.guildId && (h >> 3) % 4 !== 0;
  const tilt = -14 + ((h >> 5) % 22); // degrees
  const path = room.guildId ? `/channels/${room.guildId}/${room.id}` : `/channels/@me/${room.id}`;

  // the orbits: one loop moves every moon, and eases almost to a stop while you look at the planet
  const phase = useRef((h % 1000) / 7);
  const moonKey = sys.inner.map((m) => m.key).join(',');
  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const all: { el: HTMLElement; r: number; base: number; w: number }[] = [];
    const place = (list: Moon[], r: number, w: number, offset: number) =>
      list.forEach((m, i) => {
        const el = moonEls.current.get(m.key);
        if (el) all.push({ el, r, base: offset + (i / list.length) * Math.PI * 2, w });
      });
    place(sys.inner, sys.r1, (Math.PI * 2) / 64, Math.PI / 6);
    const t = (tilt * Math.PI) / 180;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    let speed = 1;
    let last = performance.now();
    let raf = 0;
    const draw = () => {
      for (const m of all) {
        const a = m.base + phase.current * m.w;
        const sin = Math.sin(a);
        const ox = Math.cos(a) * m.r;
        const oy = sin * m.r * TILT;
        // moons in front of the planet come a little closer, the ones behind it go under it
        m.el.style.transform = `translate(-50%, -50%) translate(${(ox * ct - oy * st).toFixed(1)}px, ${(ox * st + oy * ct).toFixed(1)}px) scale(${(0.86 + ((sin + 1) / 2) * 0.18).toFixed(3)})`;
        m.el.style.zIndex = sin > 0 ? '5' : '2';
        m.el.toggleAttribute('data-behind', sin <= 0);
      }
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      speed += ((openRef.current ? 0.05 : 1) - speed) * Math.min(1, dt * 3);
      phase.current += dt * speed;
      draw();
    };
    draw();
    if (!still) raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moonKey, sys.r1, tilt]);

  const enter = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    setHover(true);
  };
  const leave = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setHover(false), 220);
  };
  useEffect(
    () => () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    },
    [],
  );

  const reach = sys.r1;
  const status = useVoice((v) => (v.channelId === room.id ? v.status : 'idle'));
  const label = `${room.name}${room.guildId ? ` in ${room.where}` : ''}, ${room.people.length === 1 ? '1 person' : `${room.people.length} people`}`;
  const plane = (w: number, hgt: number, extra?: Record<string, string | number>) => ({ width: w, height: hgt, '--tilt': `${tilt}deg`, ...extra }) as React.CSSProperties;

  return (
    <div
      className={cn('planet-system', open && 'is-open')}
      data-mine={sys.mine || undefined}
      style={{ left: x, top: y, zIndex: open ? 30 : 10 }}
      onPointerEnter={(e) => e.pointerType === 'mouse' && enter()}
      onPointerLeave={(e) => e.pointerType === 'mouse' && leave()}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setPinned(false);
          setHover(false);
          (document.activeElement as HTMLElement | null)?.blur();
        }
      }}
    >
      {/* everything that scales with the sky */}
      {/* faces, names and the label keep a readable size however small the sky makes the planet */}
      <div className="planet-body" style={{ transform: `translate(-50%, -50%) scale(${scale})`, width: sys.hw * 2, height: sys.top * 2, '--inv': Math.min(1.4, Math.max(1, 1 / scale)) } as React.CSSProperties}>
        <span className="orbit-path back" style={plane(sys.r1 * 2, sys.r1 * 2 * TILT)} />
        <span className="orbit-path front" style={plane(sys.r1 * 2, sys.r1 * 2 * TILT)} />
        {ringed ? (
          <>
            <span className="planet-ring back" style={plane(sys.pr * 3.3, sys.pr * 3.3 * 0.34, { '--rh': ringHue })} />
            <span className="planet-ring front" style={plane(sys.pr * 3.3, sys.pr * 3.3 * 0.34, { '--rh': ringHue })} />
          </>
        ) : null}
        {sys.inner.map((m) => (
          <span
            key={m.key}
            ref={(el) => {
              if (el) moonEls.current.set(m.key, el);
              else moonEls.current.delete(m.key);
            }}
            className={cn('orbit-moon', m.friend ? 'is-friend' : 'is-other')}
          >
            {m.more ? <span className="more-moon" title={`${m.more} more here`}>+{m.more}</span> : m.id ? <MoonFace id={m.id} friend={m.friend} /> : null}
          </span>
        ))}
        <button
          type="button"
          className={cn('planet', banded ? 'is-banded' : 'is-smooth')}
          style={{ width: sys.pr * 2, height: sys.pr * 2, '--h': hue, '--band': `${(h % 50) - 25}deg` } as React.CSSProperties}
          aria-label={label}
          aria-expanded={open}
          onClick={(e) => {
            // a tap shows who's there; a click (or Enter) goes to the room
            if ((e.nativeEvent as PointerEvent).pointerType === 'touch') setPinned((p) => !p);
            else navigate(path);
          }}
        />
        <span className="planet-name" style={{ top: `calc(50% + ${Math.max(sys.pr + 12, reach * TILT + (FACE / 2 + 24) * Math.min(1.4, Math.max(1, 1 / scale)))}px)` }}>
          <span className="block font-display text-[26px] leading-none text-regolith truncate">{room.name}</span>
          <span className={cn('block text-[12.5px] mt-1 truncate', sys.mine ? 'text-mint' : 'text-dust')}>
            {sys.mine ? 'You’re here' : room.guildId ? room.where : 'Private call'}, {room.people.length} here
          </span>
          <button
            type="button"
            onClick={() => {
              navigate(path);
              if (!sys.mine) void joinVoice(room.id);
            }}
            className={cn('planet-join press', sys.mine && 'is-mine')}
          >
            {sys.mine ? 'Open the room' : status === 'connecting' ? 'Joining…' : 'Join room'}
          </button>
        </span>
      </div>

      <RoomCard sys={sys} open={open} side={side} offset={reach * scale + 18} onPointerEnter={enter} path={path} />
    </div>
  );
}

/** One person on an orbit, with their name under them. Friends glow, and pulse while they talk (known only for your own room). */
function MoonFace({ id, friend }: { id: string; friend: boolean }) {
  const speaking = useVoice((s) => !!s.speaking[id]);
  const name = useStore((s) => displayName(s, id, null));
  const flag = useStore((s) => {
    const v = s.voice[id];
    return !v ? null : v.selfDeaf ? 'deaf' : v.selfMute ? 'mute' : v.selfStream ? 'screen' : v.selfVideo ? 'camera' : null;
  });
  return (
    <span className="moon-person">
      <span className={cn('moon-face', speaking && 'is-speaking')}>
        <Avatar userId={id} size={friend ? FACE : FACE - 8} />
        {flag ? (
          <span className={cn('moon-flag', flag === 'deaf' || flag === 'mute' ? 'text-rose' : 'text-mint')} aria-label={flag === 'deaf' ? 'Deafened' : flag === 'mute' ? 'Muted' : flag === 'screen' ? 'Sharing their screen' : 'Camera on'}>
            {flag === 'deaf' ? <HeadphoneOff size={11} strokeWidth={2.6} /> : flag === 'mute' ? <MicOff size={11} strokeWidth={2.6} /> : flag === 'screen' ? <MonitorUp size={11} strokeWidth={2.4} /> : <Video size={11} strokeWidth={2.4} />}
          </span>
        ) : null}
      </span>
      <span className="moon-tag">{name}</span>
    </span>
  );
}

function RoomCard({ sys, open, side, offset, onPointerEnter, path }: { sys: System; open: boolean; side: 'left' | 'right'; offset: number; onPointerEnter: () => void; path: string }) {
  const navigate = useNavigate();
  const { room, mine, known, others } = sys;
  const meId = useStore((s) => s.me?.id);
  const status = useVoice((s) => (s.channelId === room.id ? s.status : 'idle'));
  return (
    <div className={cn('room-card', open && 'is-open')} data-side={side} style={{ '--off': `${offset}px` } as React.CSSProperties} onPointerEnter={onPointerEnter} aria-hidden={!open}>
      <p className="font-display text-[27px] leading-[1.05] text-regolith">{mine ? `You’re in ${room.name}` : room.name}</p>
      <p className="text-[12.5px] text-shade mt-1">{room.guildId ? `In ${room.where}` : 'Private call'}</p>
      {known.length ? (
        <ul className="mt-3 space-y-1.5">
          {known.slice(0, 6).map((id) => (
            <Person key={id} id={id} me={id === meId} />
          ))}
          {known.length > 6 ? <li className="text-[12.5px] text-shade pl-9">and {known.length - 6} more friends</li> : null}
        </ul>
      ) : null}
      {others.length ? (
        <div className="mt-3">
          <p className="text-[12px] text-shade mb-1.5">{known.length ? 'Also here' : 'Here now'}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {others.slice(0, 9).map((id) => (
              <span key={id} title={displayName(useStore.getState(), id, null)} className="opacity-70">
                <Avatar userId={id} size={24} />
              </span>
            ))}
            {others.length > 9 ? <span className="text-[12px] text-shade">+{others.length - 9}</span> : null}
          </div>
        </div>
      ) : null}
      <button
        tabIndex={open ? 0 : -1}
        onClick={() => {
          navigate(path);
          if (!mine) void joinVoice(room.id);
        }}
        className={cn('press mt-4 w-full h-10 rounded-full font-semibold text-[14px]', mine ? 'bg-white/[0.08] text-regolith hover:bg-white/[0.12]' : 'bg-mint text-ink hover:brightness-110')}
      >
        {mine ? 'Open the room' : status === 'connecting' ? 'Joining…' : 'Join room'}
      </button>
    </div>
  );
}

function Person({ id, me }: { id: string; me: boolean }) {
  const name = useStore((s) => displayName(s, id, null));
  const flags = useStore((s) => (s.voice[id]?.selfDeaf ? 'deaf' : s.voice[id]?.selfMute ? 'mute' : null));
  const speaking = useVoice((s) => !!s.speaking[id]);
  return (
    <li className="flex items-center gap-2.5 min-w-0">
      <Avatar userId={id} size={26} speaking={speaking} />
      <span className="truncate text-[13.5px] text-regolith flex-1">{me ? `${name} (you)` : name}</span>
      {flags === 'deaf' ? (
        <HeadphoneOff size={14} className="text-rose shrink-0" aria-label="Deafened" />
      ) : flags === 'mute' ? (
        <MicOff size={14} className="text-rose shrink-0" aria-label="Muted" />
      ) : speaking ? (
        <span className="text-[11.5px] text-mint shrink-0">talking</span>
      ) : null}
    </li>
  );
}

// where friends who are around sit on the quiet sky's orbit (degrees), clear of the planet
const QUIET_SPOTS = [195, 345, 150, 30, 118, 62];

/** No rooms live: a little world lit by the moon, the friends who are around circling it, and a way to open a room. */
function QuietSky() {
  const navigate = useNavigate();
  const target = useStore((s) => {
    for (const gid of s.guildOrder) {
      const rooms = sortChannels(Object.values(s.channels).filter((c) => c.guildId === gid && c.type === 'voice'));
      if (rooms[0]) return { guildId: gid, id: rooms[0].id };
    }
    return null;
  }, jsonEq);
  const around = useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline')
        .map((r) => r.userId)
        .slice(0, QUIET_SPOTS.length),
    jsonEq,
  );
  const firstName = useStore((s) => (around[0] ? displayName(s, around[0], null) : ''));
  const tilt = (-6 * Math.PI) / 180;
  return (
    <div className="quiet-sky">
      <div className="quiet-world" aria-hidden>
        <span className="quiet-halo" />
        <span className="quiet-orbit" />
        <span className="quiet-ring back" />
        <span className="quiet-planet" />
        <span className="quiet-ring front" />
        {around.map((id, i) => {
          const a = (QUIET_SPOTS[i] * Math.PI) / 180;
          const x = Math.cos(a) * 1.375;
          const y = Math.sin(a) * 0.525;
          const fx = x * Math.cos(tilt) - y * Math.sin(tilt);
          const fy = x * Math.sin(tilt) + y * Math.cos(tilt);
          return (
            <span key={id} className="quiet-friend" style={{ left: `calc(50% + var(--qs) * ${fx.toFixed(3)})`, top: `calc(50% + var(--qs) * ${fy.toFixed(3)})`, '--d': `${-i * 1.3}s` } as React.CSSProperties}>
              <Avatar userId={id} size={40} />
              <span className="online-dot" />
            </span>
          );
        })}
      </div>
      <div className="quiet-copy relative">
        <p className="font-display text-[44px] leading-none text-regolith">A quiet sky</p>
        <p className="text-regolith/80 text-[15.5px] mt-3 max-w-[40ch] mx-auto text-pretty">
          {around.length
            ? `Nobody’s in a room yet, but ${around.length === 1 ? `${firstName} is` : `${around.length} friends are`} around. Open one and they’ll see it here.`
            : 'Nobody’s in a room right now. Open one and your friends will see it here.'}
        </p>
        <button
          onClick={() => (target ? navigate(`/channels/${target.guildId}/${target.id}`) : openModal({ type: 'createGuild' }))}
          className="press btn-moon mt-5 h-11 px-6 rounded-full text-[15px] inline-flex items-center gap-2"
        >
          {target ? (
            <>
              <Headphones size={17} /> Open a room
            </>
          ) : (
            <>
              <Plus size={16} /> Start a space
            </>
          )}
        </button>
      </div>
    </div>
  );
}
