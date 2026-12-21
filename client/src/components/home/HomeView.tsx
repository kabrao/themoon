import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { MessageCircleHeart, Search, SquarePen, UserPlus } from 'lucide-react';
import { daysUntilFull, daysUntilNew, moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet, openSwitcher, useUI } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { MeButton, VoiceCapsule } from '../layout/Controls';
import { FriendsButton } from '../layout/Horizon';
import { RoomDot, nightGreeting, timeGreeting, useFadeEdges } from '../layout/bits';
import { hasSalt } from '../../lib/salt';
import { isFeel } from '../../lib/feel';
import { liveRooms, type LiveRoom } from '../layout/convo';
import { ChatList, useChatCounts } from '../layout/ChatList';
import { TabStrip } from '../layout/TabStrip';
import { usePrefs } from '../../lib/prefs';
import { SpacesBar } from './SpacesBar';
import { HaloRooms } from './HaloRooms';
import { RoomCards } from './RoomCards';
import { roomPath } from './rooms';
import { hasFeel } from '../../lib/feel';
import { Wall } from './Wall';
import { Porch } from './Porch';

/**
 * Home. Your open chats are tabs along the top, tonight's real moon sits by the greeting, all your
 * chats wait in a list on the left, live rooms fill the right, and your spaces run along the
 * bottom. The theme decides how it feels: Cinematic night paints a real night sky and shows rooms
 * as halos of light; Quiet luxury is warm charcoal with one gold light and rooms on glass cards;
 * Simple is light and plain, with cards.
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
  const halos = usePrefs((p) => p.theme === 'night');
  const find = useFindFocus();
  const porch = hasFeel('porch');

  return (
    <div className="home-stage" data-porch={porch || undefined}>
      {/* Cinematic night's sky is the live one behind the whole app (sky/LiveSky.tsx) */}
      {halos ? null : <span className="home-light" aria-hidden />}
      <span className="home-scrim" aria-hidden />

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
              <p className="home-sub">{sub}</p>
              {isFeel('lamp') ? <LightsOn rooms={rooms} /> : null}
            </div>
          </section>
          <div className="home-under">
            {pending ? (
              <button onClick={() => openSheet({ type: 'friends' })} className="press self-start h-9 px-3.5 rounded-full bg-lilac/15 ring-1 ring-inset ring-lilac/30 text-[13px] text-regolith inline-flex items-center gap-2 hover:bg-lilac/20">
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
            <PhoneLive rooms={rooms} inRoom={call?.id ?? null} />
            <AllChats />
          </div>
        </div>

        {/* phones: the wall sits between your chats and the rooms (wider, it's beside your spaces) */}
        {hasFeel('fridge') ? <Wall phone className="md:hidden" /> : null}

        {porch ? (
          <Porch rooms={rooms} inRoom={call?.id ?? null} className="home-rooms" />
        ) : halos ? <HaloRooms rooms={rooms} inRoom={call?.id ?? null} className="home-rooms" /> : <RoomCards rooms={rooms} inRoom={call?.id ?? null} className="home-rooms" />}

        {/* on phones it scrolls with the page, after the rooms; wider, it sits along the bottom */}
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

/**
 * Phones: the live rooms on the first screen, right under the greeting, so the line that says who's
 * in Late night has a Join beside it. One slim row per room (its light, name, where and how many, a
 * few faces, a quiet Join). The row opens the room; only Join joins. Join stays quiet (mint on a
 * hairline): the big halo or card further down keeps the screen's one gold button.
 */
function PhoneLive({ rooms, inRoom }: { rooms: LiveRoom[]; inRoom: string | null }) {
  const navigate = useNavigate();
  const list = rooms.filter((r) => r.id !== inRoom).slice(0, 3);
  if (!list.length) return null;
  return (
    <ul className="phone-live md:hidden" aria-label="Live now">
      {list.map((room) => (
        <li key={room.id} className="phone-live-row">
          <button onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}, ${room.people.length} here`} className="press min-w-0 flex-1 self-stretch flex items-center gap-3 pl-3 pr-2 text-left">
            <RoomDot size={30} />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium leading-tight text-regolith truncate">{room.name}</span>
              <span className="block text-[12px] leading-tight text-dust truncate mt-0.5">
                {room.guildId ? `${room.where} · ` : ''}
                {room.people.length} here
              </span>
            </span>
            <span className="flex -space-x-1.5 shrink-0">
              {room.people.slice(0, 3).map((id) => (
                <Avatar key={id} userId={id} size={22} className="ring-2 ring-[var(--live-plate)]" />
              ))}
            </span>
          </button>
          <button
            onClick={() => {
              navigate(roomPath(room));
              void joinVoice(room.id);
            }}
            aria-label={`Join ${room.name}`}
            className="band-join band-join-touch press relative shrink-0 h-8 px-4 mr-2.5 rounded-full text-[13px] font-medium flex items-center"
          >
            Join
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Every chat, the ones waiting for you first. It scrolls on its own. */
function AllChats() {
  const counts = useChatCounts();
  const list = useRef<HTMLDivElement>(null);
  useFadeEdges(list, 'y');
  return (
    <section className="home-chats" aria-labelledby="all-chats">
      <div className="flex items-baseline gap-2.5">
        <h2 id="all-chats" className="home-h2 font-display">
          All chats
        </h2>
        <span className="text-[12px] text-shade">
          {counts.unread ? `${counts.unread} unread, ` : ''}
          {counts.all} in all
        </span>
        <button onClick={() => openModal({ type: 'newDm' })} className="ghost-pill press ml-auto self-center">
          <SquarePen size={14} /> New chat
        </button>
      </div>
      <div ref={list} className="home-chats-scroll scroll-thin">
        <ChatList cutout="var(--home-cutout)" />
        {counts.all < 8 ? <ChatNudge /> : null}
      </div>
    </section>
  );
}

/** Under a short list: friends who are around right now (one click to talk), or a way to start. */
function ChatNudge() {
  const navigate = useNavigate();
  const around = useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline')
        .map((r) => r.userId)
        .slice(0, 6),
    jsonEq,
  );
  return (
    <div className="mt-4 pt-4 border-t border-[var(--line)]">
      {around.length ? (
        <>
          <p className="text-[13px] text-dust mb-2">Friends around now</p>
          <div className="flex flex-wrap gap-2">
            {around.map((id) => (
              <FriendChip key={id} id={id} onClick={() => void openDm(id, navigate)} />
            ))}
          </div>
        </>
      ) : (
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 shrink-0 rounded-full bg-night-3 text-dust flex items-center justify-center">
            <MessageCircleHeart size={19} />
          </span>
          <p className="min-w-0 flex-1 text-[13px] text-dust leading-snug">Your friends are one message away. Say hi, or invite someone new.</p>
          <button onClick={() => openModal({ type: 'newDm' })} className="ghost-pill press shrink-0">
            New chat
          </button>
        </div>
      )}
    </div>
  );
}

function FriendChip({ id, onClick }: { id: string; onClick: () => void }) {
  const name = useStore((s) => displayName(s, id, null));
  return (
    <button onClick={onClick} className="press h-9 pl-1 pr-3.5 rounded-full bg-white/[0.05] ring-1 ring-inset ring-[var(--line)] hover:bg-white/[0.09] flex items-center gap-2 text-[13px] text-regolith" aria-label={`Message ${name}`}>
      <Avatar userId={id} size={28} />
      <span className="truncate max-w-[120px]">{name}</span>
    </button>
  );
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
  if (friendsAround === 0) return `${moon} Nobody’s in a room yet, and nobody’s around.`;
  return `${moon} Nobody’s in a room yet, and ${friendsAround === 1 ? 'one friend is' : `${friendsAround} friends are`} online.`;
}

/**
 * Lamp on: who's home but not in a room, said the way you'd say it about a house down the street.
 * "Rania's light is on." / "Rania's and Sara's lights are on." / "Lights are on at Rania's, Sara's and 3 more."
 */
function LightsOn({ rooms }: { rooms: LiveRoom[] }) {
  const inRooms = new Set(rooms.flatMap((r) => r.people));
  const ids = useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline' && !inRooms.has(r.userId))
        .map((r) => r.userId),
    jsonEq,
  );
  const list = useStore((s) => ids.map((id) => displayName(s, id, null)), jsonEq);
  if (!list.length) return null;
  const pos = (n: string) => <b key={n} className="home-lights-name">{n}’s</b>;
  let line: React.ReactNode;
  if (list.length === 1) line = <>{pos(list[0])} light is on.</>;
  else if (list.length === 2) line = <>{pos(list[0])} and {pos(list[1])} lights are on.</>;
  else line = <>Lights are on at {pos(list[0])}, {pos(list[1])} and {list.length - 2} more.</>;
  return (
    <p className="home-lights">
      <span className="home-lights-glow" aria-hidden />
      <span>{line}</span>
    </p>
  );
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
