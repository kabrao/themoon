import { useLocation, useNavigate } from 'react-router';
import { Search, Users } from 'lucide-react';
import { jsonEq, useStore } from '../../lib/store';
import { openSheet, openSwitcher } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { Tooltip } from '../ui';
import { CallPill, MeButton } from './Controls';
import { CountBadge, RoomDot } from './bits';
import { liveRooms, type LiveRoom } from './convo';
import { TabStrip } from './TabStrip';

/**
 * The horizon: when a chat is open, the night sky folds into this one-line band across the top.
 * Your open chats are tabs on the left; a live room (or your call) sits on the right.
 */
export function Horizon() {
  return (
    <header className="horizon-band shrink-0 relative z-20 flex flex-col" aria-label="Your chats">
      <div className="horizon-row flex items-stretch gap-2 pl-1 pr-2 md:pl-3 md:pr-4 h-[52px]">
        <div className="min-w-0 flex-1 flex">
          <TabStrip />
        </div>
        <div className="shrink-0 self-center flex items-center gap-1">
          <BandRoom />
          <Tooltip label="Find anything (Ctrl K)" side="bottom">
            <button onClick={() => openSwitcher()} aria-label="Find anything" className="press w-9 h-9 rounded-full text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center justify-center">
              <Search size={18} />
            </button>
          </Tooltip>
          <FriendsButton />
          <MeButton size={32} />
        </div>
      </div>
      <PhoneVoice />
    </header>
  );
}

export function FriendsButton() {
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  return (
    <Tooltip label={pending ? `Friends: ${pending} ${pending === 1 ? 'request' : 'requests'}` : 'Friends'} side="bottom">
      <button onClick={() => openSheet({ type: 'friends' })} aria-label={pending ? `Friends, ${pending} waiting` : 'Friends'} className="press relative w-9 h-9 rounded-full text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center justify-center">
        <Users size={18} />
        <CountBadge count={pending} className="absolute -top-1 -right-1 ring-2 ring-night-1" />
      </button>
    </Tooltip>
  );
}

// ------------------------------------------------------------------ the room on the right

function useBandRoom() {
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const live = useStore((s) => liveRooms(s), jsonEq);
  // Looking at the room (or DM call) you're in? Its page has the call buttons already.
  const path = useLocation().pathname;
  const here = !!inRoom && path.split('/').pop() === inRoom;
  return { inRoom, here, room: live[0] ?? null, more: Math.max(0, live.length - 1) };
}

function join(navigate: ReturnType<typeof useNavigate>, room: LiveRoom) {
  navigate(room.guildId ? `/channels/${room.guildId}/${room.id}` : `/channels/@me/${room.id}`);
  void joinVoice(room.id);
}

/** The busiest live room with a Join button, or your call while you're in one. */
function BandRoom() {
  const navigate = useNavigate();
  const { inRoom, here, room, more } = useBandRoom();
  if (inRoom) {
    return (
      <div className="max-md:hidden mr-1">
        <CallPill here={here} />
      </div>
    );
  }
  if (!room) return null;
  const hereText = `${room.people.length} here`;
  return (
    <button
      onClick={() => join(navigate, room)}
      className="max-md:hidden slide-up press mr-1 flex items-center gap-2.5 h-10 pl-2 pr-1 rounded-card bg-mint/[0.07] ring-1 ring-inset ring-mint/[0.22] hover:bg-mint/[0.11] text-left"
      aria-label={`Join ${room.name}, ${hereText}`}
    >
      <RoomDot size={24} />
      <span className="min-w-0 max-xl:hidden">
        <span className="block font-display text-[17px] leading-none truncate max-w-[140px]">{room.name}</span>
        <span className="block text-[11px] text-dust mt-0.5 whitespace-nowrap">
          {hereText}
          {more ? `, ${more} more ${more === 1 ? 'room' : 'rooms'} live` : room.guildId ? `, ${room.where}` : ''}
        </span>
      </span>
      <span className="flex -space-x-1.5">
        {room.people.slice(0, 4).map((id) => (
          <Avatar key={id} userId={id} size={24} className="ring-2 ring-night-1" />
        ))}
      </span>
      <span className="h-[30px] px-3.5 rounded-full bg-mint text-ink text-[13px] font-semibold flex items-center">Join</span>
    </button>
  );
}

/** On phones the room or call sits on its own line under the tabs. */
function PhoneVoice() {
  const navigate = useNavigate();
  const { inRoom, here, room } = useBandRoom();
  if (inRoom) {
    // On a phone the room's own page says where you are and who's there: no second line.
    if (here) return null;
    return (
      <div className="md:hidden px-2 pb-2">
        <CallPill />
      </div>
    );
  }
  if (!room) return null;
  return (
    <div className="md:hidden px-2 pb-2">
      <button onClick={() => join(navigate, room)} aria-label={`Join ${room.name}, ${room.people.length} here`} className="press w-full flex items-center gap-2.5 h-11 pl-2 pr-1.5 rounded-full bg-mint/10 ring-1 ring-inset ring-mint/25">
        <RoomDot size={26} />
        <span className="font-medium text-[13.5px] truncate">{room.name}</span>
        <span className="text-[12px] text-dust shrink-0">{room.people.length} here</span>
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
