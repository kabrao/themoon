import { useLocation, useNavigate } from 'react-router';
import { ContactRound, Search } from 'lucide-react';
import { jsonEq, useStore } from '../../lib/store';
import { openSheet, openSwitcher } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { roomPath } from '../home/rooms';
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
      <div className="horizon-row flex items-stretch gap-2 pl-1 pr-2 md:pl-3 md:pr-4 h-[52px] max-sm:h-[46px]">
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
        <ContactRound size={18} />
        <CountBadge count={pending} className="absolute -top-1 -right-1 ring-2 ring-night-1" />
      </button>
    </Tooltip>
  );
}

// ------------------------------------------------------------------ the room on the right

function useBandRoom() {
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const live = useStore((s) => liveRooms(s), jsonEq);
  const path = useLocation().pathname;
  // Looking at the room (or DM call) you're in? Its page has the call buttons already.
  const here = !!inRoom && path.split('/').pop() === inRoom;
  // the room you're looking at already has its own big Join on the page, so the band offers another one
  const openId = path.match(/^\/channels\/[^/]+\/([^/?#]+)/)?.[1] ?? null;
  const others = live.filter((r) => r.id !== openId);
  return { inRoom, here, room: others[0] ?? null, more: Math.max(0, others.length - 1) };
}

// One rule everywhere: the room's name and faces open its page; only "Join" joins.
function join(navigate: ReturnType<typeof useNavigate>, room: LiveRoom) {
  navigate(roomPath(room));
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
    <div className="max-md:hidden slide-up mr-1 flex items-center h-10 pr-1 rounded-card ring-1 ring-inset ring-[var(--line)]">
      <button
        onClick={() => navigate(roomPath(room))}
        className="press h-full flex items-center gap-2.5 pl-2 pr-2 rounded-card hover:bg-white/[0.04] text-left transition-colors"
        aria-label={`Open ${room.name}, ${hereText}`}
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
      </button>
      {/* a quiet Join: the page's own main action (gold) always outranks the band */}
      <button onClick={() => join(navigate, room)} aria-label={`Join ${room.name}`} className="band-join press h-[30px] px-3.5 rounded-full text-[13px] font-medium flex items-center">
        Join
      </button>
    </div>
  );
}

/**
 * On phones the room or call sits on its own slim line under the tabs: one compact row (room
 * light, name, count, a few small faces, a quiet Join), so seeing who's live costs ~32px, not 52.
 */
function PhoneVoice() {
  const navigate = useNavigate();
  const { inRoom, here, room } = useBandRoom();
  if (inRoom) {
    // On a phone the room's own page says where you are and who's there: no second line.
    if (here) return null;
    return (
      <div className="phone-band is-call md:hidden px-2 pb-1">
        <CallPill />
      </div>
    );
  }
  if (!room) return null;
  return (
    <div className="phone-band md:hidden px-2 pb-1">
      <div className="w-full flex items-center h-7 pr-1 rounded-full ring-1 ring-inset ring-[var(--line)]">
        <button onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}, ${room.people.length} here`} className="press min-w-0 flex-1 h-full flex items-center gap-2 pl-1 pr-2 rounded-full hover:bg-white/[0.04]">
          <RoomDot size={20} />
          <span className="font-medium text-[13px] leading-none truncate min-w-0">{room.name}</span>
          <span className="text-[12px] leading-none text-dust shrink-0">{room.people.length} here</span>
          <span className="flex -space-x-1 shrink-0">
            {room.people.slice(0, 4).map((id) => (
              <Avatar key={id} userId={id} size={16} className="ring-[1.5px] ring-night-2" />
            ))}
          </span>
        </button>
        <button onClick={() => join(navigate, room)} aria-label={`Join ${room.name}`} className="band-join band-join-touch press relative shrink-0 h-[22px] px-3 rounded-full text-[12px] font-medium flex items-center">
          Join
        </button>
      </div>
    </div>
  );
}
