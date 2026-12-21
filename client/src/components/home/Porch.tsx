import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Mic, MoonStar, Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, jsonEq, useStore, type State } from '../../lib/store';
import { openModal, openProfile } from '../../lib/ui';
import { doing, hourThere, theirTime, timeZoneOf, type Doing } from '../../lib/porch';
import { Avatar } from '../Avatar';
import type { LiveRoom } from '../layout/convo';
import { useNow } from '../layout/convo';
import { personProps } from '../profile/personMenu';
import { FaceFlag, nameList, peopleCount, useJoin, useJoinStatus, usePeopleOrder, useRoomLine, useSpeaking, useYourRooms } from './rooms';

/**
 * The porch (home's right side, lib/feel.ts): your people are the heart of home. Friends sit together
 * under the name of the room they're in, big faces at slightly different sizes and heights, like
 * people on a porch. Each one says what they're up to (what they play, their own words, the last
 * thing they said) and what time it is where they are. The ones who are around sit in a warm light;
 * the ones who are asleep or away sit a little back, dimmer. A face opens their profile.
 */

const MAX_IN_ROOM = 6;

/** The time zone most of your people share (when it isn't yours): said once, at the top of the porch. */
const CommonZone = createContext<string | null>(null);

/** "Casablanca" from "Africa/Casablanca" */
// a few zones that cover a whole country read better as the country
const COUNTRY: Record<string, string> = { 'Africa/Casablanca': 'Morocco', 'Africa/El_Aaiun': 'Morocco', 'Africa/Algiers': 'Algeria', 'Africa/Tunis': 'Tunisia', 'Africa/Cairo': 'Egypt', 'Europe/Paris': 'France', 'Europe/Madrid': 'Spain', 'Europe/London': 'the UK', 'Europe/Brussels': 'Belgium', 'Europe/Amsterdam': 'the Netherlands', 'Europe/Berlin': 'Germany', 'Asia/Dubai': 'Dubai' };
const placeOf = (tz: string) => COUNTRY[tz] ?? (tz.split('/').pop() ?? tz).replace(/_/g, ' ');

function commonZone(s: State, ids: string[], now: number): string | null {
  const n = new Map<string, number>();
  for (const id of ids) {
    const tz = timeZoneOf(s, id);
    if (tz && theirTime(tz, now)) n.set(tz, (n.get(tz) ?? 0) + 1);
  }
  const best = [...n].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= Math.max(2, ids.length / 2) ? best[0] : null;
}

/** A small, stable "random" from an id, so everyone keeps their seat between renders. */
function seed(id: string, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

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

interface Folks {
  around: string[];
  away: string[];
}

/** Friends who aren't in a room: the ones who are around, then the ones asleep or away. */
function folks(s: State, inRooms: Set<string>): Folks {
  const around: string[] = [];
  const away: string[] = [];
  for (const r of Object.values(s.relationships)) {
    if (r.type !== 'friend' || inRooms.has(r.userId)) continue;
    ((s.presences[r.userId] ?? 'offline') === 'offline' ? away : around).push(r.userId);
  }
  const name = (id: string) => displayName(s, id, null);
  around.sort((a, b) => name(a).localeCompare(name(b)));
  away.sort((a, b) => name(a).localeCompare(name(b)));
  return { around, away };
}

export function Porch({ rooms, inRoom, className }: { rooms: LiveRoom[]; inRoom: string | null; className?: string }) {
  const [field, size] = useSize<HTMLDivElement>();
  const inner = useRef<HTMLDivElement>(null);
  const ordered = [...rooms].sort((a, b) => (a.id === inRoom ? -1 : b.id === inRoom ? 1 : 0));
  const inRooms = new Set(rooms.flatMap((r) => r.people));
  const { around, away } = useStore((s) => folks(s, inRooms), jsonEq);
  // one scale for the whole porch: faces grow with the space they sit in, then shrink a little
  // if the people on it need more height than the room has (a laptop at 1280x800), never below 0.6
  const [fit, setFit] = useState(1);
  const base = size.w ? Math.max(0.66, Math.min(1.3, size.w / 720, (window.innerHeight - 200) / 790)) : 1;
  const k = Math.max(0.6, base * fit);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || !size.h) return;
    const ratio = size.h / Math.max(1, el.offsetHeight);
    // sizes scale almost linearly with k; leave a band of slack so it settles instead of flickering
    if (ratio < 0.99 || (ratio > 1.04 && fit < 1)) setFit((f) => Math.max(0.5, Math.min(1, f * ratio * 0.985)));
  }, [size.h, size.w, k, fit]);

  // past the smallest scale, home grows (and scrolls) rather than crowd them
  useLayoutEffect(() => {
    const stage = field.current?.closest<HTMLElement>('.home-stage');
    const el = inner.current;
    if (!stage || !el) return;
    if (k > 0.601) {
      stage.style.removeProperty('--porch-h');
      return;
    }
    const update = () => stage.style.setProperty('--porch-h', `${Math.ceil(el.offsetHeight)}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      stage.style.removeProperty('--porch-h');
    };
  }, [field, k]);

  const now = useNow();
  const zone = useStore((s) => commonZone(s, [...inRooms, ...around, ...away], now));
  const [key, ...rest] = ordered;
  return (
    <CommonZone.Provider value={zone}>
    <div ref={field} className={cn('porch', className)} style={{ '--pk': k.toFixed(3) } as React.CSSProperties}>
      <div ref={inner} className="porch-inner">
        <div className="porch-top">
          <p className="porch-clock">
            {zone ? (
              <>
                <b>{theirTime(zone, now)}</b> in {placeOf(zone)}
                <span className="porch-dot">·</span>
              </>
            ) : null}
            {inRooms.size + around.length ? `${inRooms.size + around.length} of your people around` : 'Nobody around yet'}
          </p>
          {away.length ? <AwayRow ids={away} k={k} /> : null}
        </div>
        {key ? <RoomGroup room={key} k={k} big mine={key.id === inRoom} /> : <QuietGroup ids={around} k={k} />}
        {rest.length || (key && around.length) ? (
          <div className="porch-row">
            {rest.map((r) => (
              <RoomGroup key={r.id} room={r} k={k} mine={r.id === inRoom} />
            ))}
            {key && around.length ? <AroundGroup ids={around} k={k} /> : null}
          </div>
        ) : null}
      </div>
    </div>
    </CommonZone.Provider>
  );
}

function RoomGroup({ room, k, big, mine }: { room: LiveRoom; k: number; big?: boolean; mine: boolean }) {
  const join = useJoin();
  const status = useJoinStatus(room.id);
  const people = usePeopleOrder(room);
  const line = useRoomLine(room);
  const now = useNow();
  const shown = people.slice(0, people.length > MAX_IN_ROOM ? MAX_IN_ROOM - 1 : MAX_IN_ROOM);
  const more = people.length - shown.length;
  const face = Math.round((big ? 100 : 80) * k);
  return (
    <section className={cn('porch-group', big && 'is-key')} aria-label={`${room.name}${room.guildId ? ` in ${room.where}` : ''}, ${peopleCount(room.people.length)}`}>
      <header className="porch-head">
        <div className="porch-title-row">
          <button type="button" className="porch-title font-display" onClick={() => join(room, true)} aria-label={`Open ${room.name}`}>
            {room.name}
          </button>
          {big || mine ? null : (
            <button type="button" className="porch-join press" onClick={() => join(room, false)} aria-label={`Join ${room.name}`}>
              {status === 'connecting' ? 'Joining…' : 'Join'}
            </button>
          )}
        </div>
        <p className="porch-meta">
          <span className="porch-live" aria-hidden />
          {mine ? 'You’re here' : room.guildId ? room.where : 'Private call'}
          <span className="porch-dot">·</span>
          {room.people.length} here
        </p>
      </header>
      <div className="porch-seats">
        <span className="porch-fire" aria-hidden />
        {shown.map((id, i) => (
          <Seat key={id} id={id} guildId={room.guildId} size={face} index={i} count={shown.length} lit />
        ))}
        {more > 0 ? (
          <span className="porch-seat is-more" style={{ '--f': `${Math.round(face * 0.7)}px` } as React.CSSProperties}>
            <span className="porch-more">+{more}</span>
          </span>
        ) : null}
      </div>
      {big || mine ? <div className="porch-act">
        {mine ? (
          <button type="button" className="halo-btn press" onClick={() => join(room, true)}>
            Open the room
          </button>
        ) : big ? (
          <button type="button" className="btn-moon halo-btn press" onClick={() => join(room, false)}>
            <Mic size={15} strokeWidth={2.2} />
            {status === 'connecting' ? 'Joining…' : `Join ${room.name}`}
          </button>
        ) : null}
        {big && line ? <small>{line}</small> : null}
      </div> : null}
    </section>
  );
}

/** Friends who are online but not in a room. */
function AroundGroup({ ids, k }: { ids: string[]; k: number }) {
  const now = useNow();
  const face = Math.round(80 * k);
  const shown = ids.slice(0, 4);
  return (
    <section className="porch-group is-around" aria-label="Around, not in a room">
      <header className="porch-head">
        <h3 className="porch-title is-static font-display">Around</h3>
        <p className="porch-meta">
          Not in a room
        </p>
      </header>
      <div className="porch-seats">
        <span className="porch-fire" aria-hidden />
        {shown.map((id, i) => (
          <Seat key={id} id={id} guildId={null} size={face} index={i} count={shown.length} lit />
        ))}
      </div>
    </section>
  );
}

/** Nobody's in a room: the friends who are around sit together, with the one way to start. */
function QuietGroup({ ids, k }: { ids: string[]; k: number }) {
  const join = useJoin();
  const [target] = useYourRooms(1);
  const names = useStore((s) => ids.map((id) => displayName(s, id, null)), jsonEq);
  const now = useNow();
  const face = Math.round(96 * k);
  const shown = ids.slice(0, 6);
  return (
    <section className="porch-group is-key is-quiet" aria-label="Friends around">
      <header className="porch-head">
        <h3 className="porch-title is-static font-display">{ids.length ? 'Around tonight' : 'Quiet out here'}</h3>
        <p className="porch-meta">
          {ids.length ? `${nameList(names, 3)} ${ids.length === 1 ? 'is' : 'are'} online, nobody’s in a room yet` : 'Nobody’s around yet'}
        </p>
      </header>
      {shown.length ? (
        <div className="porch-seats">
          <span className="porch-fire" aria-hidden />
          {shown.map((id, i) => (
            <Seat key={id} id={id} guildId={null} size={face} index={i} count={shown.length} lit />
          ))}
        </div>
      ) : null}
      <div className="porch-act">
        {target ? (
          <button type="button" className="btn-moon halo-btn press" onClick={() => join(target, false)}>
            <Mic size={15} strokeWidth={2.2} />
            Start a room
          </button>
        ) : (
          <button type="button" className="btn-moon halo-btn press" onClick={() => openModal({ type: 'createGuild' })}>
            <Plus size={15} strokeWidth={2.4} />
            Start a space
          </button>
        )}
        <small>{target ? `Opens ${target.name}. Friends online will see you there.` : 'A space is where your topics and rooms live'}</small>
      </div>
    </section>
  );
}

/** Friends who are offline sit at the back, smaller and dimmer: "Sara’s asleep". */
function AwayRow({ ids, k }: { ids: string[]; k: number }) {
  const now = useNow();
  const asleep = useStore((s) => ids.filter((id) => {
    const h = hourThere(timeZoneOf(s, id), now);
    return h < 8 || h >= 23;
  }), jsonEq);
  const names = useStore((s) => ids.map((id) => displayName(s, id, null)), jsonEq);
  const shown = ids.slice(0, 5);
  const face = Math.round(58 * k);
  const all = asleep.length === ids.length;
  const title = ids.length === 1 ? `${names[0]}’s ${all ? 'asleep' : 'away'}` : all ? `${nameList(names, 3)} are asleep` : `${nameList(names, 3)} are away`;
  return (
    <section className="porch-away" aria-label={title}>
      <div className="porch-away-faces">
        {shown.map((id, i) => (
          <Seat key={id} id={id} guildId={null} size={face} index={i} count={shown.length} compact />
        ))}
      </div>
      <p className="porch-away-line">
        <MoonStar size={13} aria-hidden />
        <span>{title}</span>
        <AwayTime ids={shown} now={now} />
      </p>
    </section>
  );
}

function AwayTime({ ids, now }: { ids: string[]; now: number }) {
  const zone = useContext(CommonZone);
  const t = useStore((s) => {
    const zones = [...new Set(ids.map((id) => timeZoneOf(s, id)))];
    return zones.length === 1 && zones[0] !== zone ? theirTime(zones[0], now) : null;
  });
  return t ? (
    <>
      <span className="porch-dot">·</span>
      <span>{t} there</span>
    </>
  ) : null;
}

function doingText(d: Doing | null) {
  if (!d) return null;
  return d.kind === 'said' ? `“${d.text}”` : d.text;
}

/** One person on the porch: a big face, their name, what they're up to, and their time if it differs. */
function Seat({ id, guildId, size, index, count, lit, compact }: { id: string; guildId: string | null; size: number; index: number; count: number; lit?: boolean; compact?: boolean }) {
  const zone = useContext(CommonZone);
  const now = useNow();
  const speaking = useSpeaking(id);
  const name = useStore((s) => displayName(s, id, guildId));
  const presence = useStore((s) => s.presences[id] ?? 'offline');
  const what = useStore((s) => doingText(doing(s, id, now)));
  const said = useStore((s) => doing(s, id, now)?.kind === 'said');
  const voiceWord = useStore((s) => {
    const v = s.voice[id];
    return !v ? null : v.selfStream ? 'Sharing their screen' : v.selfVideo ? 'Camera on' : v.selfMute ? 'Muted' : null;
  });
  const time = useStore((s) => {
    const tz = timeZoneOf(s, id);
    return tz && tz !== zone ? theirTime(tz, now) : null;
  });
  // loose seating: slightly different sizes and heights, never the same twice in a row
  const r = seed(id);
  const mid = (count - 1) / 2;
  const fromMid = count > 1 ? Math.abs(index - mid) / Math.max(1, mid) : 0;
  const scale = compact ? 0.92 + r * 0.16 : 1.04 - fromMid * 0.1 + (r - 0.5) * 0.08;
  const s = Math.round(size * scale);
  const lift = compact ? Math.round((r - 0.5) * 10) : Math.round(fromMid * size * 0.2 + (index % 2 ? -1 : 1) * size * 0.07 * (0.5 + r));
  const line = what ?? (presence === 'dnd' ? 'Do not disturb' : presence === 'idle' ? 'Away for a bit' : voiceWord);
  const open = (e: React.MouseEvent<HTMLButtonElement>) => openProfile({ userId: id, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'left' });
  return (
    <span
      className={cn('porch-seat', lit && 'is-lit', compact && 'is-compact', speaking && 'is-talking', presence === 'dnd' && 'is-dnd')}
      style={{ '--f': `${s}px`, '--lift': `${lift}px`, zIndex: 10 - Math.round(fromMid * 4) } as React.CSSProperties}
      {...personProps(id, guildId)}
    >
      <button type="button" className="porch-face press" onClick={open} aria-label={`${name}: profile`}>
        <Avatar userId={id} size={s} />
        {lit ? <FaceFlag id={id} /> : null}
      </button>
      {compact ? null : (
        <span className="porch-cap">
          <span className="porch-name">{name}</span>
          {line ? <span className={cn('porch-doing', said && 'is-said')}>{line}</span> : null}
          {time ? <span className="porch-time">{time} there</span> : null}
        </span>
      )}
    </span>
  );
}

/**
 * Inside a topic (with the home feel on): the people who've been talking here lately, as a few faces in the
 * header, so a topic feels like a room with people in it. A face opens their profile.
 */
export function TopicFaces({ channelId }: { channelId: string }) {
  const now = useNow();
  const ids = useStore((s) => {
    const items = s.messages[channelId]?.items ?? [];
    const seen: string[] = [];
    for (let i = items.length - 1; i >= 0 && seen.length < 8; i--) {
      const m = items[i];
      if (!m.authorId || m.authorId === s.me?.id || seen.includes(m.authorId)) continue;
      if (now - Date.parse(m.createdAt) > 18 * 3600_000) break;
      seen.push(m.authorId);
    }
    return seen;
  }, jsonEq);
  const names = useStore((s) => ids.map((id) => displayName(s, id, null)), jsonEq);
  const online = useStore((s) => ids.map((id) => (s.presences[id] ?? 'offline') !== 'offline'), jsonEq);
  if (!ids.length) return null;
  const shown = ids.slice(0, 5);
  const label = ids.length <= 2 ? `${nameList(names)} ${ids.length === 1 ? 'has' : 'have'} been here` : `${names[0]}, ${names[1]} and ${ids.length - 2} more have been here`;
  return (
    <div className="topic-faces max-md:hidden" aria-label={label}>
      <span className="topic-faces-row">
        {shown.map((id, i) => (
          <button
            key={id}
            type="button"
            className={cn('topic-face press', online[i] && 'is-lit')}
            style={{ zIndex: 10 - i }}
            onClick={(e) => openProfile({ userId: id, guildId: null, rect: e.currentTarget.getBoundingClientRect(), side: 'left' })}
            aria-label={`${names[i]}: profile`}
            {...personProps(id, null)}
          >
            <Avatar userId={id} size={30} />
          </button>
        ))}
      </span>
      <span className="topic-faces-label">{label}</span>
    </div>
  );
}
