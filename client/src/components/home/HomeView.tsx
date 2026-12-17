import { Search, SquarePen, UserPlus } from 'lucide-react';
import { daysUntilFull, daysUntilNew, moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet, openSwitcher } from '../../lib/ui';
import { useVoice } from '../../voice/voice';
import { MoonMark } from '../Avatar';
import { MeButton, VoiceCapsule } from '../layout/Controls';
import { FriendsButton } from '../layout/Horizon';
import { timeGreeting } from '../layout/bits';
import { liveRooms, type LiveRoom } from '../layout/convo';
import { ChatList, useChatCounts } from '../layout/ChatList';
import { TabStrip } from '../layout/TabStrip';
import { SpacesBar } from './SpacesBar';
import { Planets } from './Planets';
import { StarCanvas } from './StarCanvas';

/**
 * Home: the whole window is the night sky. Your open chats are tabs along the top, tonight's moon
 * sits by the greeting, all your chats wait in a list on the left, every live room is a planet with
 * its people as moons, and your spaces stand on the horizon along the bottom.
 */
export function HomeView() {
  const me = useStore((s) => s.me);
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  const rooms = useStore((s) => liveRooms(s), jsonEq);
  const call = useVoice((s) => (s.status !== 'idle' && s.channelId ? { id: s.channelId, status: s.status } : null), jsonEq);
  const callName = useStore((s) => {
    const ch = call ? s.channels[call.id] : null;
    return ch ? (ch.guildId ? ch.name : 'the call') : '';
  });
  const friendsAround = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline').length);
  const greeting = `${timeGreeting()}, ${me?.displayName || me?.username || ''}`;
  const sub = subtitle({ meId: me?.id, rooms, call, callName, friendsAround });

  return (
    <div className="home-stage">
      <StarCanvas className="home-stars" />
      <span className="home-glow" aria-hidden />

      <header className="home-top" aria-label="Your chats">
        <div className="min-w-0 flex-1 flex">
          <TabStrip activeId={null} />
        </div>
        <div className="shrink-0 self-center flex items-center gap-1">
          <button onClick={() => openSwitcher()} className="press h-10 lg:w-[280px] w-10 lg:px-4 rounded-full ring-1 ring-white/[0.12] bg-night-0/30 backdrop-blur-sm text-shade hover:text-regolith hover:ring-moon/40 flex items-center justify-center lg:justify-start gap-2.5 text-[14px]" aria-label="Find anything">
            <Search size={16} className="shrink-0" />
            <span className="max-lg:hidden">Find anything</span>
            <kbd className="max-lg:hidden ml-auto keycap">Ctrl K</kbd>
          </button>
          <FriendsButton />
          <MeButton size={34} />
        </div>
      </header>

      <div className="home-scroll scroll-thin">
        <div className="home-col">
          {/* tonight's moon and the greeting, as one emblem */}
          <section className="home-hero view-in" aria-label="Tonight">
            <MoonEmblem />
            <div className="min-w-0">
              <h1 className="home-greeting font-display">{greeting}</h1>
              <p className="text-dust mt-2 md:mt-2.5 text-[14.5px] md:text-[15.5px] max-w-[62ch] text-pretty">{sub}</p>
            </div>
          </section>
          <div className="home-under">
            {pending ? (
              <button onClick={() => openSheet({ type: 'friends' })} className="press self-start h-9 px-3.5 rounded-full bg-lilac/15 ring-1 ring-inset ring-lilac/30 text-[13.5px] text-regolith inline-flex items-center gap-2 hover:bg-lilac/20">
                <UserPlus size={15} className="text-lilac" />
                {pending === 1 ? 'Someone wants to be your friend' : `${pending} people want to be your friend`}
              </button>
            ) : null}
            {/* your call controls float here while you're in one */}
            {call ? (
              <div className="home-call rounded-card bg-night-1/85 backdrop-blur-md shadow-pop">
                <VoiceCapsule />
              </div>
            ) : null}
            <AllChats />
          </div>
        </div>

        <Planets rooms={rooms} inRoom={call?.id ?? null} className="home-planets" />
      </div>

      <SpacesBar />
    </div>
  );
}

/** Every chat, the ones waiting for you first. It scrolls on its own. */
function AllChats() {
  const counts = useChatCounts();
  return (
    <section className="home-chats" aria-labelledby="all-chats">
      <div className="flex items-baseline gap-2.5 pr-3.5">
        <h2 id="all-chats" className="font-display text-[26px] leading-none">
          All chats
        </h2>
        <span className="text-[12.5px] text-shade">
          {counts.unread ? `${counts.unread} unread, ` : ''}
          {counts.all} in all
        </span>
        <button onClick={() => openModal({ type: 'newDm' })} className="press ml-auto self-center h-8 px-3 rounded-full ring-1 ring-inset ring-white/[0.12] text-[12.5px] font-medium text-dust hover:text-ink hover:bg-moon hover:ring-moon flex items-center gap-1.5">
          <SquarePen size={14} /> New chat
        </button>
      </div>
      <div className="home-chats-scroll scroll-thin">
        <ChatList cutout="var(--color-night-0)" />
      </div>
    </section>
  );
}

/** The line under the greeting. It reads your call first, so it never says nobody's around while you're talking. */
function subtitle({ meId, rooms, call, callName, friendsAround }: { meId?: string; rooms: LiveRoom[]; call: { id: string; status: string } | null; callName: string; friendsAround: number }) {
  if (call) {
    const mine = rooms.find((r) => r.id === call.id);
    const others = (mine?.people ?? []).filter((id) => id !== meId);
    const rest = rooms.length - (mine ? 1 : 0);
    const more = rest > 0 ? ` ${rest === 1 ? 'One more room is' : `${rest} more rooms are`} live too.` : '';
    if (call.status === 'connecting' || !mine) return `Joining ${callName}…`;
    if (!others.length) return `You’re in ${callName}. Friends will see you there.${more}`;
    return `You’re in ${callName} with ${names(others)}.${more}`;
  }
  if (rooms.length === 1) {
    const r = rooms[0];
    return `${names(r.people)} ${r.people.length === 1 ? 'is' : 'are'} talking in ${r.guildId ? r.name : 'a call'}.`;
  }
  if (rooms.length > 1) {
    const r = rooms[0];
    const rest = rooms.length - 1;
    const more = rest === 1 ? 'One more room is live.' : `${rest} more rooms are live.`;
    return `${names(r.people)} ${r.people.length === 1 ? 'is' : 'are'} in ${r.guildId ? r.name : 'a call'}. ${more}`;
  }
  const moon = moonLine(moonPhaseName(moonPhase()));
  if (friendsAround === 0) return `${moon} Nobody’s around yet.`;
  return `${moon} ${friendsAround === 1 ? 'One friend is' : `${friendsAround} friends are`} around.`;
}

/** "The moon is a waxing crescent tonight.", said properly for every phase. */
function moonLine(phase: string) {
  if (phase === 'New moon') return 'It’s a new moon tonight.';
  if (phase === 'Full moon') return 'The moon is full tonight.';
  if (phase.endsWith('quarter')) return `The moon is at its ${phase.toLowerCase()} tonight.`;
  return `The moon is a ${phase.toLowerCase()} tonight.`;
}

function names(ids: string[]) {
  const s = useStore.getState();
  const list = ids.map((id) => displayName(s, id, null));
  if (list.length <= 1) return list[0] ?? '';
  if (list.length > 3) return `${list.slice(0, 2).join(', ')} and ${list.length - 2} others`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** Tonight's real moon, breathing softly. Hover it for the phase. */
function MoonEmblem() {
  const phase = moonPhase();
  const lit = Math.round(moonIllumination(phase) * 100);
  const toFull = daysUntilFull(phase);
  const toNew = daysUntilNew(phase);
  const days = (d: number) => (Math.round(d) <= 1 ? 'tomorrow' : `in ${Math.round(d)} days`);
  const full = toFull < 0.6 || toFull > 29 ? 'Full moon tonight' : `Full moon ${days(toFull)}`;
  const fresh = toNew < 0.6 || toNew > 29 ? 'New moon tonight' : `New moon ${days(toNew)}`;
  return (
    <div className="moon-emblem" tabIndex={0} aria-describedby="moon-tip">
      <span className="moon-breath" aria-hidden />
      <MoonMark size={96} glow craters />
      <div id="moon-tip" role="tooltip" className="moon-tip">
        <p className="font-display text-[22px] leading-none text-regolith">{moonPhaseName(phase)}</p>
        <p className="text-[13px] text-dust mt-1.5">{lit}% lit tonight</p>
        <p className="text-[12.5px] text-shade mt-2">{phase < 0.5 ? `${full}. ${fresh}.` : `${fresh}. ${full}.`}</p>
      </div>
    </div>
  );
}
