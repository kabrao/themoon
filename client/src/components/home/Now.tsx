import { useNavigate } from 'react-router';
import { Mic, Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, useStore } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { Avatar } from '../Avatar';
import type { LiveRoom } from '../layout/convo';
import { personProps } from '../profile/personMenu';
import { openDm } from '../profile/ProfilePopout';
import { FaceFlag, nameList, peopleCount, roomPath, useAllRooms, useFriends, useFriendsAround, useJoin, useJoinStatus, useNames, usePeopleOrder, useRoomLine, useSpeaking } from './rooms';

const FACES = 6;

/**
 * Who's here right now, beside the greeting: the busiest room with its people as big faces and the
 * page's one gold button, other live rooms as short lines under it. With nobody in a room it's
 * your friends, and the room you'd start.
 */
export function Now({ rooms, inRoom }: { rooms: LiveRoom[]; inRoom: string | null }) {
  const ordered = [...rooms].sort((a, b) => Number(b.id === inRoom) - Number(a.id === inRoom));
  const [first, ...rest] = ordered;
  if (!first) return <Quiet />;
  return (
    <section className="hp-now view-in" aria-label="Live rooms">
      <BigRoom room={first} mine={first.id === inRoom} />
      {rest.length ? (
        <ul className="hp-more-rooms">
          {rest.slice(0, 3).map((r) => (
            <SmallRoom key={r.id} room={r} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function BigRoom({ room, mine }: { room: LiveRoom; mine: boolean }) {
  const navigate = useNavigate();
  const join = useJoin();
  const status = useJoinStatus(room.id);
  const people = usePeopleOrder(room);
  const line = useRoomLine(room);
  return (
    <div className="hp-room">
      <div className="hp-faces">
        {people.slice(0, FACES).map((id) => (
          <Face key={id} id={id} guildId={room.guildId} />
        ))}
        {people.length > FACES ? <span className="text-[14px] text-dust">+{people.length - FACES}</span> : null}
      </div>
      <div className="hp-room-words">
        <button type="button" className="press text-left min-w-0" onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}, ${peopleCount(people.length)}`}>
          <b className="hp-room-name">{room.name}</b>
          <span className="block text-[14px] text-dust truncate">
            {mine ? 'You’re here' : line || (room.guildId ? `In ${room.where}` : 'Private call')}
          </span>
        </button>
        <button type="button" className={cn('press', mine ? 'cover-button' : 'btn-moon hp-join')} onClick={() => join(room, mine)}>
          {mine ? null : <Mic size={16} strokeWidth={2.2} />}
          {mine ? 'Open the room' : status === 'connecting' ? 'Joining…' : 'Join'}
        </button>
      </div>
    </div>
  );
}

function SmallRoom({ room }: { room: LiveRoom }) {
  const navigate = useNavigate();
  const join = useJoin();
  return (
    <li className="hp-small-room">
      <button type="button" onClick={() => navigate(roomPath(room))} className="press min-w-0 flex-1 flex items-center gap-2.5 text-left" aria-label={`Open ${room.name}, ${peopleCount(room.people.length)}`}>
        <span className="flex -space-x-2 shrink-0">
          {room.people.slice(0, 3).map((id) => (
            <Avatar key={id} userId={id} size={28} className="ring-2 ring-[var(--hp-solid)]" />
          ))}
        </span>
        <span className="min-w-0 truncate text-[14px]">
          <span className="font-semibold">{room.name}</span> <span className="text-shade">{room.people.length} here</span>
        </span>
      </button>
      <button type="button" onClick={() => join(room, false)} aria-label={`Join ${room.name}`} className="band-join press h-8 px-3.5 rounded-full text-[13px] font-medium shrink-0">
        Join
      </button>
    </li>
  );
}

function Face({ id, guildId }: { id: string; guildId: string | null }) {
  const speaking = useSpeaking(id);
  const name = useStore((s) => displayName(s, id, guildId));
  return (
    <span className={cn('hp-face', speaking && 'is-talking')} {...personProps(id, guildId)}>
      <span className="relative block">
        <Avatar userId={id} size={64} />
        <FaceFlag id={id} />
      </span>
      <span className="hp-face-name">{name}</span>
    </span>
  );
}

/** Nobody's talking: your friends (whoever is on first) and the room you'd start. */
function Quiet() {
  const navigate = useNavigate();
  const join = useJoin();
  const online = useFriendsAround(FACES);
  const all = useFriends(FACES);
  const around = online.length ? online : all;
  const names = useNames(around);
  const [room] = useAllRooms(1);
  const sub = online.length ? `${nameList(names, 3)} ${online.length === 1 ? 'is' : 'are'} online` : all.length ? 'Your friends are offline right now' : 'Add a friend and they show up here.';
  return (
    <section className="hp-now view-in" aria-label="Rooms">
      <div className="hp-room">
        {around.length ? (
          <div className="hp-faces">
            {around.map((id, i) => (
              <button key={id} type="button" className={cn('hp-face press', !online.length && 'is-asleep')} onClick={() => void openDm(id, navigate)} aria-label={`Message ${names[i]}`} {...personProps(id, null)}>
                <Avatar userId={id} size={64} />
                <span className="hp-face-name">{names[i]}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="hp-room-words">
          <div className="min-w-0">
            <b className="hp-room-name">{room ? 'Nobody’s talking yet' : 'Make a place for your friends'}</b>
            <span className="block text-[14px] text-dust">{room ? sub : 'A space is where your topics and rooms live.'}</span>
          </div>
          {room ? (
            <button type="button" className="btn-moon hp-join press" onClick={() => join(room, false)} title={`Opens ${room.name} in ${room.where}`}>
              <Mic size={16} strokeWidth={2.2} />
              Start {room.name}
            </button>
          ) : (
            <button type="button" className="btn-moon hp-join press" onClick={() => openModal({ type: 'createGuild' })}>
              <Plus size={16} strokeWidth={2.4} />
              Start a space
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
