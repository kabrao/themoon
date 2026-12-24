import { useLayoutEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Mic, Plus, Rotate3d } from 'lucide-react';
import { cn } from '../../lib/format';
import { openModal } from '../../lib/ui';
import { Avatar } from '../Avatar';
import type { LiveRoom } from '../layout/convo';
import { openDm } from '../profile/ProfilePopout';
import { personProps } from '../profile/personMenu';
import { HaloFace, angles, textScale, useMedia, useSize } from './HaloRooms';
import { peopleCount, roomPath, useEveryRoom, useFriendsAround, useJoin, useJoinStatus, useNames, usePeopleOrder, useRoomLine, useYourRooms } from './rooms';

/**
 * Black hole: every live room is a spacecraft floating in front of it, with the people inside as faces on the
 * craft's orbit. The craft themselves, and the thin orbits, are drawn by the scene behind the page
 * (sky/scene): this file only says where they go (.station-spot) and puts the faces and words around them.
 * You can grab a craft and spin it; a plain click opens the room.
 *
 * It's laid out around the hole: its disc crosses the middle of the rooms' space as a band of light, so the big
 * room floats in the dark above it and the words (or the smaller rooms) sit in the dark below. On a phone there's
 * one craft, the busiest room's, right under the greeting with its words beside it; the other rooms are the slim
 * rows under it (PhoneLive).
 */

const MAX_SHOWN = 4;
// where the smaller rooms go along the bottom, as fractions of the width
const ROW: number[][] = [[], [0.5], [0.255, 0.745], [0.165, 0.5, 0.835]];
const STACK_BELOW = 500;
/** the orbit, measured in the craft's own radius: how wide and how flat (`low` is how far below its middle) */
const RING = { rx: 1.5, flat: 0.34 };

interface Spot {
  /** the craft's middle, in the rooms' space */
  x: number;
  y: number;
  r: number;
  face: number;
  /** how far below the craft's middle the orbit is, in its radius: lower on a small one, so faces don't hide it */
  low?: number;
  /** how wide its words may be */
  room: number;
}

/** Which craft a room gets (by number, scene/stations.ts): the garden under glass, the wheel, the satellite, the
 *  truss station, and round again. It goes by the room's place in your spaces, so a room is the same craft on your
 *  phone, on your computer and tomorrow. A private call isn't in a space: it gets one that isn't in the picture. */
const CRAFT = [3, 0, 1, 2];
const calls = new Map<string, number>();
function useCraft(ids: string[]) {
  const every = useEveryRoom();
  const out = new Map<string, number>();
  for (const id of ids) if (every.includes(id)) out.set(id, CRAFT[every.indexOf(id) % CRAFT.length]);
  for (const id of ids) {
    if (out.has(id)) continue;
    if (!calls.has(id)) calls.set(id, CRAFT.find((k) => ![...out.values()].includes(k)) ?? CRAFT[0]);
    out.set(id, calls.get(id)!);
  }
  return out;
}

/** Your room first, then the busiest. */
export const inOrder = (rooms: LiveRoom[], inRoom: string | null) => [...rooms].sort((a, b) => (a.id === inRoom ? -1 : b.id === inRoom ? 1 : 0));

export function StationRooms({ rooms, inRoom, className }: { rooms: LiveRoom[]; inRoom: string | null; className?: string }) {
  const [field, { w, h }] = useSize<HTMLDivElement>();
  const phone = useMedia('(max-width: 767px)');
  const shown = inOrder(rooms, inRoom).slice(0, phone ? 1 : MAX_SHOWN);
  const craft = useCraft(shown.map((r) => r.id));
  const hidden = phone ? 0 : rooms.length - shown.length;
  const stacked = !phone && w > 0 && w < STACK_BELOW;
  const K = phone ? 0.78 : stacked ? Math.max(0.66, Math.min(1, w / 520)) : Math.max(0.74, Math.min(1.7, w / 700, h / 640));

  let spots: Spot[] = [];
  let tall = 0;
  if (w > 0) {
    if (phone) spots = [{ x: 88, y: 84, r: 56, face: 36, room: w }];
    else if (stacked) {
      spots = (shown.length ? shown : [null]).map((_, i) => {
        const r = (i ? 72 : 104) * K;
        const s = { x: w / 2, y: tall + r + 14, r, face: (i ? 42 : 48) * K, room: w };
        tall += r * 2.05 + 14 + (i ? 150 : 190);
        return s;
      });
    } else if (shown.length <= 1) spots = [{ x: w / 2, y: h * 0.288, r: Math.min(h * 0.2, w * 0.2), face: 50 * K, room: Math.min(w, h) * 0.72 }];
    else {
      const small = Math.min(68 * K, w * 0.1);
      const wide = Math.min(w, h * 1.3); // on a very wide window they stay inside the dark
      spots = shown.map((_, i) => (i ? { x: w / 2 + (ROW[shown.length - 1][i - 1] - 0.5) * wide, y: h * 0.735, r: small, face: 38 * K, low: 0.5, room: wide * [0, 0.6, 0.47, 0.32][shown.length - 1] } : { x: w / 2, y: h * 0.31, r: Math.min(h * 0.19, w * 0.18), face: 48 * K, room: Math.min(w, h) * 0.62 }));
    }
  }

  // a stack taller than the window makes home taller, so the page scrolls to every Join
  const page = stacked ? tall : 0;
  useLayoutEffect(() => {
    const stage = field.current?.closest<HTMLElement>('.home-stage');
    if (!stage || !page) return;
    stage.style.setProperty('--rooms-h', `${Math.ceil(page)}px`);
    return () => {
      stage.style.removeProperty('--rooms-h');
    };
  }, [field, page]);

  const solo = phone || stacked || shown.length <= 1;
  const tk = Number(textScale(w, h, phone || stacked));
  // the last line stays above the ring of light at the bottom of the dark
  const words: Words = phone ? 'side' : stacked || !solo ? 'under' : Math.min(h * 0.715, h * 0.95 - 148 * tk);
  return (
    <div
      ref={field}
      className={cn('halo-field station-field', stacked && 'is-stacked', phone && 'is-phone', className)}
      style={{ ...(stacked && tall ? { height: tall } : null), '--tk': tk, '--sk': K } as React.CSSProperties}
    >
      {!spots.length ? null : !shown.length ? (
        <Quiet spot={spots[0]} words={words} />
      ) : (
        shown.map((room, i) => <Station key={room.id} room={room} kind={craft.get(room.id) ?? 0} spot={spots[i]} main={i === 0} mine={room.id === inRoom} solo={solo} words={words} />)
      )}
      {hidden > 0 ? <p className="halo-more">{hidden === 1 ? 'One more room is live too.' : `${hidden} more rooms are live too.`}</p> : null}
    </div>
  );
}

/** Where a craft's words go: beside it, right under it, or at this height in the rooms' space. */
type Words = 'side' | 'under' | number;

function wordsAt(words: Words, s: Spot): React.CSSProperties {
  if (words === 'side') return { left: ring(s).rx + 30, width: `calc(100vw - 32px - ${s.x + ring(s).rx + 30}px)` };
  if (words === 'under') return { top: `calc(${under(s)}px + 30px * var(--tk))`, maxWidth: s.room };
  return { top: words - s.y, maxWidth: s.room };
}

/** the bottom of the faces, under the craft's middle */
const under = (s: Spot) => ring(s).y + ring(s).ry + s.face / 2;

const ring = (s: Spot) => ({ y: s.r * (s.low ?? 0.3), rx: s.r * RING.rx, ry: s.r * RING.rx * RING.flat });

/** What the scene reads to know where a craft floats (sky/scene/Scene.tsx). */
function spotProps(id: string, kind: number, s: Spot, main: boolean, people: number) {
  const o = ring(s);
  return {
    'data-berth': id,
    'data-kind': kind,
    'data-r': s.r.toFixed(1),
    'data-ring': [o.y, o.rx, o.ry].map((v) => v.toFixed(1)).join(' '),
    'data-main': main ? '' : undefined,
    'data-people': people,
    style: { width: s.r * 2, height: s.r * 2 },
  };
}

/** The faces, on the near half of the orbit. */
function seats(n: number, s: Spot) {
  const o = ring(s);
  return angles(n).map((deg) => {
    const a = (deg * Math.PI) / 180;
    return { x: Math.cos(a) * o.rx, y: o.y + Math.sin(a) * o.ry };
  });
}

function Station({ room, kind, spot, main, mine, solo, words }: { room: LiveRoom; kind: number; spot: Spot; main: boolean; mine: boolean; solo: boolean; words: Words }) {
  const navigate = useNavigate();
  const join = useJoin();
  const status = useJoinStatus(room.id);
  const people = usePeopleOrder(room);
  const line = useRoomLine(room);
  const max = main && words !== 'side' ? 6 : 4; // the rest show as "+N", so faces and names never crowd
  const fit = people.length <= max ? people.length : max - 1;
  const faces: (string | number)[] = [...people.slice(0, fit), ...(people.length > fit ? [people.length - fit] : [])];
  const at = seats(faces.length, spot);
  const size = Math.round(spot.face);
  const open = () => navigate(roomPath(room));
  const here = peopleCount(room.people.length);

  const name = (
    <button type="button" className="station-name" onClick={open} aria-label={`Open ${room.name}`}>
      <b className="font-display">{room.name}</b>
      <span>{mine ? `You’re here · ${here}` : spot.room < (main ? 320 : 230) ? here : `${room.guildId ? room.where : 'Private call'} · ${here}`}</span>
    </button>
  );
  const go = mine ? (
    <button type="button" className="halo-btn press" onClick={() => join(room, true)}>
      Open the room
    </button>
  ) : main ? (
    <button type="button" className="btn-moon halo-btn press" onClick={() => join(room, false)}>
      <Mic size={15} strokeWidth={2.2} />
      {status === 'connecting' ? 'Joining…' : !solo || words === 'side' || room.name.length > 20 ? 'Join' : `Join ${room.name}`}
    </button>
  ) : (
    <button type="button" className="halo-btn press" onClick={() => join(room, false)} aria-label={`Join ${room.name}`}>
      {status === 'connecting' ? 'Joining…' : 'Join'}
    </button>
  );

  return (
    <section className={cn('station', main && 'is-main')} style={{ left: spot.x, top: spot.y }} aria-label={`${room.name}${room.guildId ? ` in ${room.where}` : ''}, ${here}`}>
      <button type="button" tabIndex={-1} aria-hidden className="station-spot" onClick={open} {...spotProps(room.id, kind, spot, main, room.people.length)} />
      {main ? <SpinHint spot={spot} above={solo && words !== 'under'} /> : null}
      {faces.map((f, i) =>
        typeof f === 'number' ? (
          <span key="more" className="halo-face" style={{ left: at[i].x, top: at[i].y }}>
            <span className="halo-more-face" style={{ width: size, height: size }} title={`${f} more here`}>
              +{f}
            </span>
          </span>
        ) : (
          <HaloFace key={f} id={f} guildId={room.guildId} x={at[i].x} y={at[i].y} size={size} back={false} />
        ),
      )}
      {solo ? (
        // on its own: the words are in the dark under the disc's light
        <div className={cn('station-words', words === 'side' && 'is-side')} style={wordsAt(words, spot)}>
          {name}
          {go}
          {main && line && words !== 'side' ? <small>{line}</small> : null}
        </div>
      ) : main ? (
        // in the dark over the disc's light, like the smaller ones: its name with Join next to it
        <div className="station-words is-row" style={{ bottom: spot.r * 0.85, maxWidth: spot.room }}>
          {name}
          {go}
        </div>
      ) : (
        <div className="station-words is-row" style={{ top: `calc(${under(spot)}px + 27px * var(--tk))`, maxWidth: spot.room }}>
          {name}
          {go}
        </div>
      )}
    </section>
  );
}

/** Until you've spun one, a small word by the big craft says you can (the scene marks the first spin). */
function SpinHint({ spot, above }: { spot: Spot; above: boolean }) {
  const [done] = useState(() => {
    try {
      return localStorage.getItem('themoon:spun') === '1';
    } catch {
      return false;
    }
  });
  if (done) return null;
  return (
    <span className="station-hint" aria-hidden style={above ? { left: 0, bottom: spot.r + 2, translate: '-50%' } : { left: spot.r * 0.86, top: -spot.r * 0.8 }}>
      <Rotate3d size={14} strokeWidth={1.8} />
      <b className="font-normal">Drag to spin</b>
    </span>
  );
}

/** Nobody in a room: one craft with its lights low, and the friends who are around on its orbit. */
function Quiet({ spot, words }: { spot: Spot; words: Words }) {
  const navigate = useNavigate();
  const join = useJoin();
  const around = useFriendsAround(5);
  const names = useNames(around);
  const [target] = useYourRooms(1);
  const id = target?.id ?? 'home';
  const kind = useCraft([id]).get(id) ?? 0;
  const at = seats(around.length, spot);
  return (
    <section className="station is-main" style={{ left: spot.x, top: spot.y }} aria-label="Rooms">
      <span className="station-spot" aria-hidden {...spotProps(id, kind, spot, true, 0)} />
      <SpinHint spot={spot} above={words !== 'under'} />
      {around.map((id, i) => (
        <span key={id} className="halo-face" style={{ left: at[i].x, top: at[i].y }} {...personProps(id, null)}>
          <button type="button" className="halo-ring is-online press" onClick={() => void openDm(id, navigate)} aria-label={`Message ${names[i]}`}>
            <Avatar userId={id} size={Math.round(spot.face)} />
          </button>
          <span className="halo-tag">{names[i]}</span>
        </span>
      ))}
      <div className={cn('station-words', words === 'side' && 'is-side')} style={wordsAt(words, spot)}>
        <div className="station-name is-static">
          <b className="font-display">The door’s open</b>
          <span>Start a room and your friends will see you’re in it</span>
        </div>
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
        {words === 'side' ? null : <small>{target ? `Opens ${target.name} in ${target.where}` : 'A space is where your topics and rooms live'}</small>}
      </div>
    </section>
  );
}
