import { useNavigate } from 'react-router';
import { Mic, Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, useStore } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { Avatar, GuildIcon } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import type { LiveRoom } from '../layout/convo';
import { FaceFlag, nameList, peopleCount, roomPath, useFriends, useFriendsAround, useJoin, useJoinStatus, useNames, usePeopleOrder, useRoomLine, useSpeaking, useYourRooms, type RoomRef } from './rooms';
import { personProps } from '../profile/personMenu';

/**
 * Quiet luxury (and Simple): live rooms as glass cards. The busiest room (or yours) is the big
 * card with faces, who's talking and the one gold button; the others sit in pairs under it. With
 * nobody in a room, one card says so, shows who's online and the rooms you could open.
 */
export function RoomCards({ rooms, inRoom, className }: { rooms: LiveRoom[]; inRoom: string | null; className?: string }) {
  const ordered = [...rooms].sort((a, b) => (a.id === inRoom ? -1 : b.id === inRoom ? 1 : 0));
  const [key, ...rest] = ordered;
  const shown = rest.slice(0, 4);
  const hidden = rest.length - shown.length;
  const people = rooms.reduce((n, r) => n + r.people.length, 0);
  return (
    <section className={cn('room-cards', className)} aria-labelledby="live-rooms">
      <div className="room-cards-head">
        <h2 id="live-rooms" className="font-display">
          {rooms.length ? 'Live rooms' : 'Rooms'}
        </h2>
        <small>{rooms.length ? `${peopleCount(people)} in ${rooms.length === 1 ? '1 room' : `${rooms.length} rooms`}` : 'None open right now'}</small>
      </div>
      <div className="room-cards-list scroll-thin">
        {key ? <RoomCard room={key} big mine={key.id === inRoom} /> : <QuietCard />}
        {shown.length ? (
          <div className="room-cards-pair">
            {shown.map((r) => (
              <RoomCard key={r.id} room={r} mine={r.id === inRoom} />
            ))}
          </div>
        ) : null}
        {hidden > 0 ? <p className="text-[14.5px] text-shade">{hidden === 1 ? 'One more room is live too.' : `${hidden} more rooms are live too.`}</p> : null}
      </div>
    </section>
  );
}

function RoomCard({ room, big, mine }: { room: LiveRoom; big?: boolean; mine: boolean }) {
  const navigate = useNavigate();
  const join = useJoin();
  const status = useJoinStatus(room.id);
  const people = usePeopleOrder(room);
  const line = useRoomLine(room);
  const max = big ? 9 : 5;
  const fit = people.length <= max ? people.length : max - 1;
  return (
    <article className={cn('glass-card', big ? 'is-big' : 'is-small')} aria-label={`${room.name}, ${peopleCount(room.people.length)}`}>
      <div className="glass-card-top">
        <button type="button" className="min-w-0 text-left" onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}`}>
          <h3 className="font-display truncate">{room.name}</h3>
          <p className="glass-card-where">
            <span className="live-dot" aria-hidden />
            <span className="truncate">
              {mine ? 'You’re here' : room.guildId ? room.where : 'Private call'}, {peopleCount(room.people.length)}
            </span>
          </p>
        </button>
        {mine ? (
          <button type="button" className="ghost-pill press" onClick={() => join(room, true)}>
            Open the room
          </button>
        ) : big ? (
          <button type="button" className="btn-moon gold-pill press" onClick={() => join(room, false)}>
            <Mic size={15} strokeWidth={2.2} />
            {status === 'connecting' ? 'Joining…' : 'Join room'}
          </button>
        ) : (
          <button type="button" className="ghost-pill press" onClick={() => join(room, false)} aria-label={`Join ${room.name}`}>
            {status === 'connecting' ? 'Joining…' : 'Join'}
          </button>
        )}
      </div>
      <ul className="glass-card-people">
        {people.slice(0, fit).map((id) => (
          <CardFace key={id} id={id} guildId={room.guildId} size={big ? 60 : 46} />
        ))}
        {people.length > fit ? (
          <li className="card-face">
            <span className="card-more">+{people.length - fit}</span>
            <b>more</b>
          </li>
        ) : null}
      </ul>
      {big && line ? (
        <p className="glass-card-foot">
          <Wave />
          <span className="truncate">{line}</span>
        </p>
      ) : null}
    </article>
  );
}

function CardFace({ id, guildId, size }: { id: string; guildId: string | null; size: number }) {
  const speaking = useSpeaking(id);
  const name = useStore((s) => displayName(s, id, guildId));
  return (
    <li className={cn('card-face', speaking && 'is-talking')} {...personProps(id, guildId)}>
      <span className="card-ring">
        <Avatar userId={id} size={size} />
        <FaceFlag id={id} />
      </span>
      <b>{name}</b>
    </li>
  );
}

/** A little sound wave next to "who's talking". */
function Wave() {
  const bars = [0.45, 0.8, 0.55, 1, 0.65, 0.9, 0.4, 0.75, 0.5, 0.95, 0.6, 0.35];
  return (
    <span className="card-wave" aria-hidden>
      {bars.map((h, i) => (
        <i key={i} style={{ height: `${Math.round(h * 100)}%` }} />
      ))}
    </span>
  );
}

function QuietCard() {
  const navigate = useNavigate();
  const join = useJoin();
  const online = useFriendsAround(6);
  const everyone = useFriends(6);
  const around = online.length ? online : everyone; // nobody's on: your friends still have their place, dimmed
  const names = useNames(around);
  const rooms = useYourRooms(3);
  const target: RoomRef | undefined = rooms[0];
  return (
    <article className="glass-card is-big is-quiet">
      <div className="glass-card-top">
        <div className="min-w-0">
          <h3 className="font-display">Nobody’s in a room yet</h3>
          <p className="glass-card-lead">
            {online.length
              ? `${nameList(names)} ${around.length === 1 ? 'is' : 'are'} online. Start a room and they’ll see you there.`
              : 'Nobody’s online right now. Start a room and your friends will see you there when they come by.'}
          </p>
        </div>
        {target ? (
          <button type="button" className="btn-moon gold-pill press" onClick={() => join(target, false)}>
            <Mic size={15} strokeWidth={2.2} />
            Start a room
          </button>
        ) : (
          <button type="button" className="btn-moon gold-pill press" onClick={() => openModal({ type: 'createGuild' })}>
            <Plus size={15} strokeWidth={2.4} />
            Start a space
          </button>
        )}
      </div>
      {around.length ? (
        <ul className="glass-card-people">
          {around.map((id, i) => (
            <li key={id} className="card-face" {...personProps(id, null)}>
              <button type="button" className={cn('card-ring press', online.length ? 'is-online' : 'is-asleep')} onClick={() => void openDm(id, navigate)} aria-label={`Message ${names[i]}`}>
                <Avatar userId={id} size={64} />
              </button>
              <b>{names[i]}</b>
            </li>
          ))}
        </ul>
      ) : null}
      {rooms.length ? (
        <>
          <p className="glass-card-sect">Or open one of your rooms</p>
          <div className="room-chips">
            {rooms.map((r) => (
              <RoomChip key={r.id} r={r} />
            ))}
          </div>
        </>
      ) : null}
    </article>
  );
}

function RoomChip({ r }: { r: RoomRef }) {
  const navigate = useNavigate();
  const g = useStore((s) => s.guilds[r.guildId]);
  return (
    <button type="button" className="room-chip press" onClick={() => navigate(roomPath(r))}>
      {g ? <GuildIcon guild={g} size={24} /> : null}
      <span className="truncate">{r.name}</span>
      <small className="truncate">{r.where}</small>
    </button>
  );
}
