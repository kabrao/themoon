import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Mic, Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, useStore } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { Avatar } from '../Avatar';
import type { LiveRoom } from '../layout/convo';
import { openDm } from '../profile/ProfilePopout';
import { FaceFlag, peopleCount, roomPath, useFriendsAround, useJoin, useJoinStatus, useNames, usePeopleOrder, useRoomLine, useSpeaking, useAllRooms, useFriends } from './rooms';
import { personProps } from '../profile/personMenu';

/**
 * Cinematic night: every live room is a soft halo of light in the sky, with the people in it as
 * faces on a thin orbit and their names under them. The busiest room
 * (or yours) is the big one, with the night's one gold button. With nobody in a room, the friends
 * who are online drift on a dotted orbit around one clear action.
 */

const U = 16; // one "rem" of the sky, before it scales with the window
const MAX_SHOWN = 4;

// where the rooms sit, as fractions of the field: the key room first. The small rooms share one
// line, so their names and Join buttons sit level with each other.
const SLOTS: [number, number][][] = [
  [[0.5, 0.4]],
  [[0.4, 0.3], [0.78, 0.72]],
  [[0.55, 0.28], [0.21, 0.74], [0.8, 0.74]],
  [[0.5, 0.27], [0.16, 0.79], [0.5, 0.79], [0.84, 0.79]],
];
// how wide a small room may be (its orbit's half width), as a fraction of the field, so rooms never touch
const SMALL_MAX = [0, 0.3, 0.2, 0.13];
// below these widths (of the rooms' column) the composed sky gets too tight, so the rooms stack
const STACK_BELOW = 500;
const STACK_BELOW_4 = 600;

export function useSize<T extends HTMLElement>() {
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

/** True while the window matches the query. Home's layout switches on the window, not on a column. */
function useMedia(query: string) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useLayoutEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setOn(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return on;
}

/** Names, buttons and small lines grow a little with a big sky, so they stay readable at 1440p and up. */
function textScale(w: number, h: number, phone: boolean) {
  if (phone || !w) return 1;
  return Math.max(1.04, Math.min(1.4, Math.min(w / 736, h / 640) * 1.06)).toFixed(3);
}

export interface Placed {
  room: LiveRoom;
  key: boolean;
  x: number;
  y: number;
  rx: number;
  face: number;
  title: number;
}

export function HaloRooms({ rooms, inRoom, className }: { rooms: LiveRoom[]; inRoom: string | null; className?: string }) {
  const [field, size] = useSize<HTMLDivElement>();
  // phones are decided by the window (the same 768px line the page's layout uses), never by how
  // wide the rooms' column happens to be, or a desktop window would get the phone stack
  const phone = useMedia('(max-width: 767px)');
  const ordered = [...rooms].sort((a, b) => (a.id === inRoom ? -1 : b.id === inRoom ? 1 : 0));
  const shown = ordered.slice(0, MAX_SHOWN);
  const hidden = rooms.length - shown.length;
  // a narrow desktop window has no room for the composed sky: the rooms stack, and home scrolls
  const stacked = phone || (size.w > 0 && size.w < (shown.length >= 4 ? STACK_BELOW_4 : STACK_BELOW));

  let placed: Placed[] = [];
  let stackH = 0;
  if (size.w > 0 && shown.length) {
    if (stacked) {
      // phones and narrow windows: one room under another, each centered
      const K = Math.max(0.62, Math.min(1, size.w / 560));
      let y = 0;
      placed = shown.map((room, i) => {
        const key = i === 0;
        const n = room.people.length;
        const rx = Math.min(size.w * 0.4, (key ? (n >= 5 ? 12.5 : 10.5) : 7.4 + 0.3 * Math.min(n, 5)) * U * K);
        const ry = rx * 0.36;
        const face = (key ? 3 : 2.6) * U * K;
        const top = ry + face / 2 + 30;
        const p = { room, key, x: size.w / 2, y: y + top, rx, face, title: (key ? 2 : 1.6) * K };
        y += top + ry + face / 2 + (key ? 128 : 96);
        return p;
      });
      stackH = y;
    } else {
      const K = Math.max(0.72, Math.min(1.7, size.w / 736, size.h / 640));
      const slots = SLOTS[shown.length - 1];
      // small rooms are all the size of the busiest small one, so they line up
      const smallN = Math.max(0, ...shown.slice(1).map((r) => Math.min(r.people.length, 5)));
      placed = shown.map((room, i) => {
        const key = i === 0;
        const n = room.people.length;
        const want = (key ? (n >= 5 || shown.length === 1 ? 14.5 : 12.6) : 8.2 + 0.4 * smallN) * U * K;
        const rx = Math.min(want, size.w * (key ? 0.3 : SMALL_MAX[shown.length - 1]), size.h * (key ? 0.62 : 0.5));
        const scale = rx / want;
        return {
          room,
          key,
          x: slots[i][0] * size.w,
          y: slots[i][1] * size.h,
          rx,
          face: (key ? 4 : 3.2) * U * K * Math.max(0.82, scale),
          title: (key ? 2.7 : 1.9) * K * Math.max(0.85, scale),
        };
      });
    }
  }

  // a stack taller than the window makes home taller, so the page scrolls to every Join
  const tall = !phone && stacked && stackH ? stackH : 0;
  useLayoutEffect(() => {
    const stage = field.current?.closest<HTMLElement>('.home-stage');
    if (!stage) return;
    if (tall) stage.style.setProperty('--rooms-h', `${Math.ceil(tall)}px`);
    else stage.style.removeProperty('--rooms-h');
    return () => {
      stage.style.removeProperty('--rooms-h');
    };
  }, [field, tall]);

  return (
    <div
      ref={field}
      className={cn('halo-field', rooms.length === 0 && 'is-quiet', stacked && rooms.length > 0 && 'is-stacked', className)}
      style={{ ...(stacked && stackH ? { height: stackH } : null), '--tk': textScale(size.w, size.h, stacked) } as React.CSSProperties}
    >
      {rooms.length === 0 ? (
        size.w > 0 ? <QuietHalo w={size.w} h={size.h} phone={phone || size.w < 640} /> : null
      ) : (
        placed.map((p) => <HaloRoom key={p.room.id} p={p} mine={p.room.id === inRoom} />)
      )}
      {hidden > 0 ? <p className="halo-more">{hidden === 1 ? 'One more room is live too.' : `${hidden} more rooms are live too.`}</p> : null}
    </div>
  );
}

/** Where the room's name sits, measured from the room's center, so the orbit can fade out behind it. */
interface TitleBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The thin orbit: faint at the back, brighter at the front where the moonlight catches it. It fades
 *  out softly behind the room's name, so the hairline never runs through the letters. */
export function Orbit({ rx, dotted, gap }: { rx: number; dotted?: boolean; gap?: TitleBox | null }) {
  const id = useId().replace(/:/g, '');
  const ry = rx * 0.36;
  return (
    <svg className="halo-orbit" width={rx * 2 + 4} height={ry * 2 + 4} viewBox={`${-rx - 2} ${-ry - 2} ${rx * 2 + 4} ${ry * 2 + 4}`} aria-hidden>
      <defs>
        <linearGradient id={`o${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--orbit-back)' }} />
          <stop offset="0.55" style={{ stopColor: 'var(--orbit-mid)' }} />
          <stop offset="1" style={{ stopColor: 'var(--orbit-front)' }} />
        </linearGradient>
        {gap ? (
          <>
            {/* a soft-edged hole the shape of the name: solid in the middle, fading out along a curve */}
            <radialGradient id={`g${id}`}>
              <stop offset="0" stopColor="#000" stopOpacity="1" />
              <stop offset="0.55" stopColor="#000" stopOpacity="1" />
              <stop offset="0.75" stopColor="#000" stopOpacity="0.7" />
              <stop offset="0.9" stopColor="#000" stopOpacity="0.25" />
              <stop offset="1" stopColor="#000" stopOpacity="0" />
            </radialGradient>
            <mask id={`m${id}`} maskUnits="userSpaceOnUse" x={-rx - 2} y={-ry - 2} width={rx * 2 + 4} height={ry * 2 + 4}>
              <rect x={-rx - 2} y={-ry - 2} width={rx * 2 + 4} height={ry * 2 + 4} fill="#fff" />
              <ellipse cx={gap.x} cy={gap.y} rx={gap.w / 2 + 28} ry={gap.h / 2 + 14} fill={`url(#g${id})`} />
            </mask>
          </>
        ) : null}
      </defs>
      <ellipse
        rx={rx}
        ry={ry}
        fill="none"
        stroke={`url(#o${id})`}
        strokeWidth={dotted ? 1.6 : 1}
        strokeDasharray={dotted ? '1 7' : undefined}
        strokeLinecap="round"
        mask={gap ? `url(#m${id})` : undefined}
      />
    </svg>
  );
}

/** Measures the room's name relative to the room's center (the section sits at 0×0). */
function useTitleBox(deps: unknown[]) {
  const ref = useRef<HTMLElement>(null);
  const [box, setBox] = useState<TitleBox | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const origin = el?.closest('.halo-room');
    if (!el || !origin) return;
    const update = () => {
      const o = origin.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      // undo any scale from an entrance animation, so the numbers are in the orbit's own pixels
      const k = el.offsetWidth ? r.width / el.offsetWidth : 1;
      if (!k) return;
      const next = { x: (r.left + r.width / 2 - o.left) / k, y: (r.top + r.height / 2 - o.top) / k, w: el.offsetWidth, h: el.offsetHeight };
      setBox((b) => (b && Math.abs(b.x - next.x) < 0.5 && Math.abs(b.y - next.y) < 0.5 && Math.abs(b.w - next.w) < 0.5 && Math.abs(b.h - next.h) < 0.5 ? b : next));
    };
    update();
    // the display font can arrive after the first paint and change the name's width
    void document.fonts?.ready.then(update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return [ref, box] as const;
}

// Where faces sit on the orbit (degrees, 90 is front and center). Everyone sits on the front half,
// spread evenly from side to side so no two faces touch, with every name under its face. The first
// person (whoever is talking, or the room's first) gets the middle.
export function angles(n: number) {
  if (n <= 1) return [90];
  const spread = n === 2 ? 0.6 : n === 3 ? 0.85 : 0.95; // how far out the outermost faces go (×rx)
  const xs = Array.from({ length: n }, (_, i) => -spread + (2 * spread * i) / (n - 1));
  // nearest the middle first, then outwards, alternating sides
  xs.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  return xs.map((x) => (Math.acos(x) * 180) / Math.PI);
}

/** One room on its orbit. `under` replaces its Join and lines (a room's own page has its own). */
export function HaloRoom({ p, mine, under, most }: { p: Placed; mine: boolean; under?: React.ReactNode; most?: number }) {
  const navigate = useNavigate();
  const join = useJoin();
  const status = useJoinStatus(p.room.id);
  const people = usePeopleOrder(p.room);
  const line = useRoomLine(p.room);
  const { room, rx, face, key } = p;
  const ry = rx * 0.36;
  const maxFaces = most ?? (key ? 6 : 5); // the rest show as "+N", so faces and names never crowd
  const fit = people.length <= maxFaces ? people.length : maxFaces - 1;
  const faces: (string | number)[] = [...people.slice(0, fit), ...(people.length > fit ? [people.length - fit] : [])];
  const at = angles(faces.length);
  const [titleRef, titleBox] = useTitleBox([room.name, p.title, rx]);
  const label = `${room.name}${room.guildId ? ` in ${room.where}` : ''}, ${peopleCount(room.people.length)}`;
  return (
    <section className={cn('halo-room', key && 'is-key')} style={{ left: p.x, top: p.y }} aria-label={label}>
      <span className="halo-light" style={{ width: rx * 2.5, height: rx * 1.6 }} aria-hidden />
      <span className="halo-core" style={{ width: rx * 0.9, height: rx * 0.55 }} aria-hidden />
      <Orbit rx={rx} gap={titleBox} />
      {faces.map((f, i) => {
        const a = (at[i] * Math.PI) / 180;
        const x = Math.cos(a) * rx;
        const y = Math.sin(a) * ry;
        const back = y < -1;
        const s = Math.round(back ? face * 0.86 : face);
        return typeof f === 'number' ? (
          <span key="more" className={cn('halo-face', back && 'is-back')} style={{ left: x, top: y }}>
            <span className="halo-more-face" style={{ width: s, height: s }} title={`${f} more here`}>
              +{f}
            </span>
          </span>
        ) : (
          <HaloFace key={f} id={f} guildId={room.guildId} x={x} y={y} size={s} back={back} />
        );
      })}
      <button type="button" className="halo-center" onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}`}>
        <b ref={titleRef} className="font-display" style={{ fontSize: `${p.title}rem` }}>
          {room.name}
        </b>
        <span>
          {/* a room's own page and the sky beside its space's topics already say which space */}
          {under ? null : (
            <>
              {mine ? 'You’re here' : room.guildId ? room.where : 'Private call'}
              <br />
            </>
          )}
          {peopleCount(room.people.length)}
        </span>
      </button>
      <div className="halo-under" style={{ top: `calc(${ry + face * 0.5}px + 34px * var(--tk))` }}>
        {under ? (
          under
        ) : mine ? (
          <button type="button" className="halo-btn press" onClick={() => join(room, true)}>
            Open the room
          </button>
        ) : key ? (
          <button type="button" className="btn-moon halo-btn press" onClick={() => join(room, false)}>
            <Mic size={15} strokeWidth={2.2} />
            {status === 'connecting' ? 'Joining…' : `Join ${room.name}`}
          </button>
        ) : (
          <button type="button" className="halo-btn press" onClick={() => join(room, false)} aria-label={`Join ${room.name}`}>
            {status === 'connecting' ? 'Joining…' : 'Join'}
          </button>
        )}
        {key && line && !under ? <small>{line}</small> : null}
      </div>
    </section>
  );
}

function HaloFace({ id, guildId, x, y, size, back }: { id: string; guildId: string | null; x: number; y: number; size: number; back: boolean }) {
  const speaking = useSpeaking(id);
  const name = useStore((s) => displayName(s, id, guildId));
  return (
    <span className={cn('halo-face', back && 'is-back', speaking && 'is-talking')} style={{ left: x, top: y }} {...personProps(id, guildId)}>
      <span className="halo-ring">
        <Avatar userId={id} size={size} />
        <FaceFlag id={id} />
      </span>
      <span className="halo-tag">{name}</span>
    </span>
  );
}

const QUIET_MOST = 6; // friends on the quiet orbit

function QuietHalo({ w, h, phone }: { w: number; h: number; phone: boolean }) {
  const navigate = useNavigate();
  const join = useJoin();
  const online = useFriendsAround(QUIET_MOST);
  // everyone's asleep: your friends still have their place in the sky, dimmed
  const everyone = useFriends(QUIET_MOST);
  const around = online.length ? online : everyone;
  const names = useNames(around);
  const rooms = useAllRooms(6);
  const [target] = rooms;
  const K = phone ? Math.max(0.62, Math.min(1, w / 560)) : Math.max(0.72, Math.min(1.7, w / 736, h / 640));
  const rx = phone ? Math.min(14.5 * U * K, w * 0.42) : Math.max(130, Math.min(340, w * 0.34, h * 0.42));
  const ry = rx * 0.36;
  const at = angles(around.length);
  const face = rx * (around.length <= 3 ? 0.36 : 0.27);
  // to the right of the Milky Way's bright band, in the open sky (and where a chat's people are)
  const cx = phone ? w / 2 : Math.max(w / 2, w - rx * 1.16);
  const cy = phone ? ry + 26 : h * 0.48;
  const [titleRef, titleBox] = useTitleBox([rx, K]);
  const sub = online.length ? `${online.length === 1 ? `${names[0]} is` : `${online.length} friends are`} online` : everyone.length ? 'Your friends are offline right now' : 'Add a friend to see them here';
  return (
    <section className="halo-room is-quiet" style={{ left: cx, top: cy }} aria-label="Rooms">
      <span className="halo-light" style={{ width: rx * 2.5, height: rx * 1.6 }} aria-hidden />
      <Orbit rx={rx} dotted gap={titleBox} />
      {around.map((id, i) => {
        const a = (at[i] * Math.PI) / 180;
        const x = Math.cos(a) * rx;
        const y = Math.sin(a) * ry;
        const back = y < -1;
        return (
          <span key={id} className={cn('halo-face', back && 'is-back', !online.length && 'is-asleep')} style={{ left: x, top: y }} {...personProps(id, null)}>
            <button type="button" className="halo-ring press" onClick={() => void openDm(id, navigate)} aria-label={`Message ${names[i]}`}>
              <Avatar userId={id} size={Math.round(back ? face * 0.86 : face)} status={online.length > 0} cutout="var(--color-night-1)" />
            </button>
            <span className="halo-tag">{names[i]}</span>
          </span>
        );
      })}
      <div className="halo-center is-static">
        <b ref={titleRef} className="font-display" style={{ fontSize: rx * 0.17 }}>
          Nobody’s in a room yet
        </b>
        <span>{sub}</span>
      </div>
      <div className="halo-under" style={{ top: `calc(${ry + face * 0.5}px + 34px * var(--tk))` }}>
        {target ? (
          <>
            <button type="button" className="btn-moon halo-btn press" onClick={() => join(target, false)}>
              <Mic size={15} strokeWidth={2.2} />
              Start talking
            </button>
            <small>{online.length ? 'Friends online will see you there' : `Opens ${target.name} in ${target.where}`}</small>
            {rooms.length > 1 && !phone ? (
              <div className="halo-doors">
                {rooms.slice(1).map((r) => (
                  <button key={r.id} type="button" className="halo-btn press" onClick={() => navigate(roomPath(r))}>
                    {r.name}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <button type="button" className="btn-moon halo-btn press" onClick={() => openModal({ type: 'createGuild' })}>
              <Plus size={15} strokeWidth={2.4} />
              Start a space
            </button>
            <small>A space is where your topics and rooms live</small>
          </>
        )}
      </div>
    </section>
  );
}
