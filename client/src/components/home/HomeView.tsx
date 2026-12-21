import { useEffect, useRef } from 'react';
import { Search, SquarePen, UserPlus } from 'lucide-react';
import { daysUntilFull, daysUntilNew, moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet, openSwitcher, useUI } from '../../lib/ui';
import { useVoice } from '../../voice/voice';
import { MoonMark } from '../Avatar';
import { MeButton, SettingsButton, VoiceCapsule } from '../layout/Controls';
import { FriendsButton } from '../layout/Horizon';
import { nightGreeting, timeGreeting } from '../layout/bits';
import { hasSalt } from '../../lib/salt';
import { liveRooms, type LiveRoom } from '../layout/convo';
import { TabStrip } from '../layout/TabStrip';
import { SpacesBar } from './SpacesBar';
import { ChatCards } from './ChatCards';
import { Now } from './Now';

/**
 * Home is one page, read from the top: tonight and who's here, then your latest conversations open
 * and big enough to read, then the rest of your chats and your spaces. Few things get more room
 * and many get less, so it's full with two friends and calm with twenty.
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
  const myName = me?.displayName || me?.username || '';
  const greeting = hasSalt('words') ? nightGreeting(myName) : `${timeGreeting()}, ${myName}`;
  const sub = subtitle({ meId: me?.id, rooms, call, callName, friendsAround });
  const find = useFindFocus();

  return (
    <div className="home-stage">
      <span className="home-light" aria-hidden />
      <header className="home-top" aria-label="Your chats">
        <div className="min-w-0 flex-1 flex">
          <TabStrip />
        </div>
        <div className="shrink-0 self-center flex items-center gap-1">
          <button
            ref={find}
            onClick={() => openSwitcher()}
            onKeyDown={(e) => {
              // typing here opens the box with what you typed, so Ctrl+T and type just works
              if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                openSwitcher(true, e.key);
              }
            }}
            className="home-find press h-9 lg:w-[272px] w-9 lg:pl-3.5 lg:pr-1.5 rounded-full text-shade hover:text-regolith flex items-center justify-center lg:justify-start gap-2.5 text-[13px]" aria-label="Find anything">
            <Search size={16} className="shrink-0" />
            <span className="max-lg:hidden">Find anything</span>
            <kbd className="max-lg:hidden ml-auto keycap">Ctrl K</kbd>
          </button>
          <FriendsButton />
          <SettingsButton />
          <MeButton size={34} />
        </div>
      </header>

      <div className="hp">
        <div className="hp-head">
          {/* tonight's moon and the greeting, as one emblem */}
          <section className="hp-hero view-in" aria-label="Tonight">
            <MoonEmblem />
            <div className="min-w-0">
              <h1 className="home-greeting font-display">{greeting}</h1>
              <p className="home-sub">{sub}</p>
              <div className="flex flex-wrap gap-2 mt-4">
                <button onClick={() => openModal({ type: 'newDm' })} className="cover-button press !h-10">
                  <SquarePen size={16} /> New chat
                </button>
                {pending ? (
                  <button onClick={() => openSheet({ type: 'friends' })} className="cover-button press !h-10">
                    <UserPlus size={16} className="text-lilac" />
                    {pending === 1 ? 'Someone wants to be your friend' : `${pending} people want to be your friend`}
                  </button>
                ) : null}
              </div>
            </div>
          </section>
          <Now rooms={rooms} inRoom={call?.id ?? null} />
        </div>
        {/* your call controls, while you're in one */}
        {call ? (
          <div className="home-call rounded-card bg-night-1/85 backdrop-blur-md shadow-pop">
            <VoiceCapsule />
          </div>
        ) : null}
        <ChatCards />
        <SpacesBar />
      </div>
    </div>
  );
}

/** A new tab (Ctrl+T or "+") puts the cursor in Find anything, like a browser's address bar. */
function useFindFocus() {
  const ref = useRef<HTMLButtonElement>(null);
  const asked = useUI((s) => s.findFocus);
  useEffect(() => {
    if (!asked) return;
    useUI.setState({ findFocus: 0 });
    if (Date.now() - asked < 3000) ref.current?.focus();
  }, [asked]);
  return ref;
}

/** The line under the greeting. It reads your call first, so it never says nobody's around while you're talking. */
function subtitle({ meId, rooms, call, callName, friendsAround }: { meId?: string; rooms: LiveRoom[]; call: { id: string; status: string } | null; callName: string; friendsAround: number }) {
  if (call) {
    const mine = rooms.find((r) => r.id === call.id);
    const others = (mine?.people ?? []).filter((id) => id !== meId);
    const rest = rooms.length - (mine ? 1 : 0);
    const more = rest > 0 ? ` ${rest === 1 ? 'One more room is' : `${word(rest)} more rooms are`} live too.` : '';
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
    const more = rest === 1 ? 'One more room is live.' : `${word(rest)} more rooms are live.`;
    return `${names(r.people)} ${r.people.length === 1 ? 'is' : 'are'} in ${r.guildId ? r.name : 'a call'}. ${more}`;
  }
  const moon = moonLine(moonPhaseName(moonPhase()));
  // the rooms side of the page already says nobody's in one, so this line doesn't repeat it
  if (friendsAround === 0) {
    const full = Math.round(daysUntilFull(moonPhase()));
    return full > 1 && full < 28 ? `${moon} It’s full in ${full} days.` : moon;
  }
  return `${moon} ${friendsAround === 1 ? 'One friend is' : `${word(friendsAround)} friends are`} online.`;
}

/** "First quarter moon tonight.", said properly for every phase. */
function moonLine(phase: string) {
  return phase.toLowerCase().endsWith('moon') ? `${phase} tonight.` : `${phase} moon tonight.`;
}

/** "Two", "Three"… for small counts at the start of a sentence. */
function word(n: number) {
  return ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);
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
      <MoonMark size={96} glow />
      <div id="moon-tip" role="tooltip" className="moon-tip">
        <p className="font-display text-[22px] leading-none text-regolith">{moonPhaseName(phase)}</p>
        <p className="text-[13px] text-dust mt-1.5">{lit}% lit tonight</p>
        <p className="text-[12px] text-shade mt-2">{phase < 0.5 ? `${full}. ${fresh}.` : `${fresh}. ${full}.`}</p>
      </div>
    </div>
  );
}
