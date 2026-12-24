import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { HOUSE_DOOR, houseView } from '../../lib/houseView';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { allChats, convoInfo, convoPath, type LiveRoom } from '../layout/convo';
import { FaceFlag, peopleCount, roomPath, useJoin, usePeopleOrder, useRoomLine, useSpeaking, useYourRooms, type RoomRef } from './rooms';

/**
 * Moonhouse: one room at a time, over the little house in the picture. Its name and people are up in
 * the sky, the lit house is the way in, arrows go to the next live room, and up to three paper
 * lanterns carry the chats that are waiting for you. The picture itself, with its petals, is behind
 * the page (sky/scene/house.ts).
 */
export function Moonhouse({ rooms, className }: { rooms: LiveRoom[]; className?: string }) {
  const [picked, pick] = useState('');
  const mine = useVoice((v) => v.channelId);
  const [empty] = useYourRooms(1);
  const box = useRef<HTMLElement>(null);
  const { style, sky } = useHousePlace(box);
  const room = rooms.find((r) => r.id === picked) ?? rooms.find((r) => r.id === mine) ?? rooms[0];
  const step = (d: number) => pick(rooms[(rooms.indexOf(room) + d + rooms.length) % rooms.length].id);

  return (
    <section ref={box} className={`house ${className ?? ''}`} style={style} aria-label="Live rooms">
      {room ? <Live key={room.id} room={room} at={rooms.indexOf(room)} of={rooms.length} step={step} /> : <Quiet room={empty} />}
      {sky ? <Lanterns /> : null}
    </section>
  );
}

function Live({ room, at, of, step }: { room: LiveRoom; at: number; of: number; step: (d: number) => void }) {
  const navigate = useNavigate();
  const people = usePeopleOrder(room);
  const line = useRoomLine(room);
  const shown = people.slice(0, people.length > 6 ? 5 : 6);
  return (
    <>
      <div className="house-room">
        <div className="house-where">
          {of > 1 ? (
            <button className="house-step press" onClick={() => step(-1)} aria-label="Previous room">
              <ChevronLeft size={18} />
            </button>
          ) : null}
          <span className="truncate">
            {room.guildId ? room.where : 'Call'}
            {of > 1 ? ` · ${at + 1} of ${of}` : ''}
          </span>
          {of > 1 ? (
            <button className="house-step press" onClick={() => step(1)} aria-label="Next room">
              <ChevronRight size={18} />
            </button>
          ) : null}
        </div>
        <button className="house-name font-display" onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}`}>
          {room.name}
        </button>
        <div className="house-faces">
          {shown.map((id) => (
            <Face key={id} id={id} guildId={room.guildId} />
          ))}
          {people.length > shown.length ? <span className="house-more">+{people.length - shown.length}</span> : null}
        </div>
        <p className="house-line">{line || `${peopleCount(people.length)} here`}</p>
      </div>
      <Door room={room} live />
    </>
  );
}

function Quiet({ room }: { room?: RoomRef }) {
  const navigate = useNavigate();
  return (
    <>
      <div className="house-room">
        <div className="house-where">
          <span className="truncate">{room?.where ?? 'Moonhouse'}</span>
        </div>
        {room ? (
          <button className="house-name font-display" onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}`}>
            {room.name}
          </button>
        ) : (
          <p className="house-name font-display">The lights are on</p>
        )}
        <p className="house-line">{room ? 'Nobody’s in yet. The lights are on.' : 'Make a space for your friends and meet here.'}</p>
      </div>
      <Door room={room} />
    </>
  );
}

/** The house in the picture. Pressing it takes you into the room. */
function Door({ room, live }: { room?: { id: string; guildId: string | null; name: string }; live?: boolean }) {
  const navigate = useNavigate();
  const join = useJoin();
  const voice = useVoice((v) => ({ id: v.channelId, status: v.status }), jsonEq);
  const talking = useVoice((v) => v.channelId === room?.id && Object.values(v.speaking).some(Boolean));
  const mine = !!room && voice.status !== 'idle' && voice.id === room.id;
  const elsewhere = !mine && voice.status !== 'idle';
  const label = !room ? 'New space' : mine ? (voice.status === 'connected' ? 'Back to the room' : 'Connecting…') : elsewhere ? `Look into ${room.name}` : live ? `Join ${room.name}` : 'Start a room';
  return (
    <button
      className="house-door"
      data-lit={mine ? '' : undefined}
      data-talking={talking ? '' : undefined}
      onClick={() => {
        if (!room) openModal({ type: 'createGuild' });
        // already in another call: show the room first, it asks before moving you
        else if (elsewhere) navigate(roomPath(room));
        else join(room, mine);
      }}
    >
      <span className="house-shine" aria-hidden />
      <span className="house-go btn-moon">
        <span className="truncate">{label}</span>
        <ArrowRight size={17} className="shrink-0" />
      </span>
    </button>
  );
}

function Face({ id, guildId }: { id: string; guildId: string | null }) {
  const name = useStore((s) => displayName(s, id, guildId));
  const talking = useSpeaking(id);
  return (
    <span className="house-face" data-talking={talking ? '' : undefined} title={name} role="img" aria-label={talking ? `${name}, talking` : name}>
      <Avatar userId={id} size={44} />
      <FaceFlag id={id} />
    </span>
  );
}

/** The chats that are waiting, newest first, as paper lanterns. The list on the left has them all. */
function Lanterns() {
  const navigate = useNavigate();
  const waiting = useStore(
    (s) =>
      allChats(s)
        .waiting.slice(0, 3)
        .flatMap((id) => {
          const c = convoInfo(s, id);
          return c ? [{ id, name: c.name, path: convoPath(c) }] : [];
        }),
    jsonEq,
  );
  return (
    <div className="house-lanterns">
      {waiting.map((c, i) => (
        <button key={c.id} className="house-lantern" style={{ '--i': i } as CSSProperties} onClick={() => navigate(c.path)} aria-label={`Open ${c.name}, new messages`}>
          <i data-hangs aria-hidden />
          <span>{c.name}</span>
        </button>
      ))}
    </div>
  );
}

/** Where the painted house is, inside this box (the picture covers the whole window). */
function useHousePlace(box: React.RefObject<HTMLElement | null>) {
  const [at, setAt] = useState<CSSProperties>({ visibility: 'hidden' });
  const [sky, setSky] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const { s, ox, oy } = houseView(innerWidth, innerHeight);
      const r = el.getBoundingClientRect();
      const x = HOUSE_DOOR.x * s - ox - r.left;
      const y = HOUSE_DOOR.y * s - oy - r.top;
      // the button sits on the moon's dark side, and never over Your spaces
      const go = Math.min(122 * s, r.height - y - 27 * (parseFloat(getComputedStyle(el).getPropertyValue('--z')) || 1));
      setAt({ '--door-x': `${Math.round(x)}px`, '--door-y': `${Math.round(y)}px`, '--go': `${Math.round(go)}px`, '--s': s.toFixed(4) } as CSSProperties);
      // the open sky left of the moon is wide enough for them
      setSky(x - 535 * s > 44);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    ro.observe(document.documentElement);
    return () => ro.disconnect();
  }, [box]);
  return { style: at, sky };
}
