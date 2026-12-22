import { useLocation, useNavigate } from 'react-router';
import { useIsWide } from '../../lib/phone';
import { usePrefs } from '../../lib/prefs';
import { ContactRound, Search } from 'lucide-react';
import { jsonEq, useStore } from '../../lib/store';
import { openSheet, openSwitcher } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { roomPath } from '../home/rooms';
import { Tooltip } from '../ui';
import { CallPill, MeButton, SettingsButton } from './Controls';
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
      <div className="horizon-row flex items-stretch gap-2 pl-1 md:pl-3 h-[52px] max-sm:h-[46px]">
        <div className="min-w-0 flex-1 flex">
          <TabStrip />
        </div>
        <div className="shrink-0 self-center flex items-center gap-1">
          <BandRoom />
          <Tooltip label="Find anything (Ctrl K)" side="bottom">
            {/* with room for it, the same field as on home, so it can't be mistaken for the search in this chat */}
            <button
              onClick={() => openSwitcher()}
              aria-label="Find anything"
              className="band-find press w-9 h-9 rounded-full text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center justify-center gap-2.5 min-[1400px]:w-[232px] min-[1400px]:justify-start min-[1400px]:pl-3.5 min-[1400px]:pr-1.5 min-[1400px]:mr-1"
            >
              <Search size={18} className="shrink-0" />
              <span className="max-[1399px]:hidden text-[16px]">Find anything</span>
              <kbd className="max-[1399px]:hidden ml-auto keycap">Ctrl K</kbd>
            </button>
          </Tooltip>
          <FriendsButton />
          <SettingsButton />
          <MeButton size={34} />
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
        <ContactRound size={20} />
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
  // beside a topic, the sky already offers this space's room, big, with Join: the band only mentions the other one
  const wide = useIsWide();
  const side = usePrefs((p) => p.showMembers);
  const space = path.match(/^\/channels\/(\d+)\//)?.[1] ?? null;
  const isTopic = useStore((s) => !!openId && s.channels[openId]?.type === 'text');
  const beside = wide && side && isTopic ? live.find((r) => r.guildId === space) : undefined;
  const rest = others.filter((r) => r.id !== beside?.id);
  return { inRoom, here, room: rest[0] ?? null, more: Math.max(0, rest.length - 1), small: !!beside };
}

// One rule everywhere: the room's name and faces open its page; only "Join" joins.
function join(navigate: ReturnType<typeof useNavigate>, room: LiveRoom) {
  navigate(roomPath(room));
  void joinVoice(room.id);
}

/** The busiest live room with a Join button, or your call while you're in one. */
function BandRoom() {
  const navigate = useNavigate();
  const { inRoom, here, room, more, small } = useBandRoom();
  if (inRoom) {
    return (
      <div className="max-md:hidden mr-1">
        <CallPill here={here} />
      </div>
    );
  }
  if (!room) return null;
  const hereText = `${room.people.length} here`;
  if (small) {
    return (
      <button onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}, ${hereText}`} className="band-room is-small press max-md:hidden mr-1.5 flex items-center gap-2.5 h-10 px-2.5 rounded-full hover:bg-white/[0.06]">
        <span className="flex -space-x-1.5">
          {room.people.slice(0, 3).map((id) => (
            <Avatar key={id} userId={id} size={26} className="ring-2 ring-night-1" />
          ))}
        </span>
        <span className="font-display text-[19px] leading-[1.3] truncate max-w-[160px]">{room.name}</span>
        <span className="text-mint font-semibold tabular-nums">{room.people.length}</span>
      </button>
    );
  }
  return (
    <div className="band-room max-md:hidden slide-up mr-1.5 flex items-center h-11 pr-1.5 rounded-card ring-1 ring-inset ring-[var(--line)]">
      <button
        onClick={() => navigate(roomPath(room))}
        className="press h-full flex items-center gap-2.5 pl-2 pr-2 rounded-card hover:bg-white/[0.04] text-left transition-colors"
        aria-label={`Open ${room.name}, ${hereText}`}
      >
        <RoomDot size={26} />
        <span className="min-w-0 max-xl:hidden">
          <span className="block font-display text-[19px] leading-[1.2] truncate max-w-[160px]">{room.name}</span>
          <span className="block text-[14px] leading-[1.2] text-dust whitespace-nowrap">
            {hereText}
            {more ? `, ${more} more ${more === 1 ? 'room' : 'rooms'} live` : room.guildId ? `, ${room.where}` : ''}
          </span>
        </span>
        <span className="flex -space-x-1.5">
          {room.people.slice(0, 4).map((id) => (
            <Avatar key={id} userId={id} size={27} className="ring-2 ring-night-1" />
          ))}
        </span>
      </button>
      {/* a quiet Join: the page's own main action (gold) always outranks the band */}
      <button onClick={() => join(navigate, room)} aria-label={`Join ${room.name}`} className="band-join press h-8 px-4 rounded-full text-[15.5px] font-medium flex items-center">
        Join
      </button>
    </div>
  );
}

/**
 * Phones, while you're in a call and looking somewhere else: your call on its own line under the
 * tabs (who you're with, mic, deafen, leave), so those stay one tap away. Live rooms you're not in
 * are in the title bar's "2 live" chip instead (PhoneHead.tsx).
 */
function PhoneVoice() {
  const { inRoom, here } = useBandRoom();
  // On a phone the room's own page says where you are and who's there: no second line.
  if (!inRoom || here) return null;
  return (
    <div className="phone-band is-call md:hidden px-2 pb-1">
      <CallPill />
    </div>
  );
}
