import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { ChevronDown, ChevronUp, Search, SquarePen, UserPlus } from 'lucide-react';
import { daysUntilFull, daysUntilNew, moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { can, guildPerms } from '../../lib/perms';
import { Permissions } from '../../lib/types';
import { openModal, openSheet, openSwitcher, useUI } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { MeButton, SettingsButton, VoiceCapsule } from '../layout/Controls';
import { FriendsButton } from '../layout/Horizon';
import { nightGreeting, timeGreeting, useFadeEdges } from '../layout/bits';
import { hasSalt } from '../../lib/salt';
import { liveRooms, type LiveRoom } from '../layout/convo';
import { ChatList, useChatCounts } from '../layout/ChatList';
import { TabStrip } from '../layout/TabStrip';
import { usePrefs } from '../../lib/prefs';
import { SpacesBar } from './SpacesBar';
import { HaloRooms } from './HaloRooms';
import { RoomCards } from './RoomCards';
import { roomPath } from './rooms';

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

  return (
    <div className="home-stage">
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
            className="home-find press h-9 lg:w-[272px] w-9 lg:pl-3.5 lg:pr-1.5 rounded-full text-shade hover:text-regolith flex items-center justify-center lg:justify-start gap-2.5 text-[16px]" aria-label="Find anything">
            <Search size={18} className="shrink-0" />
            <span className="max-lg:hidden">Find anything</span>
            <kbd className="max-lg:hidden ml-auto keycap">Ctrl K</kbd>
          </button>
          <FriendsButton />
          <SettingsButton />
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
            </div>
          </section>
          <div className="home-under">
            {pending ? (
              <button onClick={() => openSheet({ type: 'friends' })} className="press self-start h-9 px-3.5 rounded-full bg-lilac/15 ring-1 ring-inset ring-lilac/30 text-[14.5px] text-regolith inline-flex items-center gap-2 hover:bg-lilac/20">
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
            <AllChats quiet={!rooms.length} />
          </div>
        </div>

        {halos ? <HaloRooms rooms={rooms} inRoom={call?.id ?? null} className="home-rooms" /> : <RoomCards rooms={rooms} inRoom={call?.id ?? null} className="home-rooms" />}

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
    <section className="phone-live md:hidden" aria-labelledby="live-now">
      <h2 id="live-now" className="home-h2 font-display">
        Live now
      </h2>
      <ul>
        {list.map((room) => (
          <li key={room.id} className="phone-live-row">
            <button onClick={() => navigate(roomPath(room))} aria-label={`Open ${room.name}, ${room.people.length} here`} className="press min-w-0 flex-1 flex items-center gap-[13px] text-left">
              <span className="phone-live-faces" data-one={room.people.length === 1 ? '' : undefined}>
                {room.people.slice(0, 2).map((id) => (
                  <Avatar key={id} userId={id} size={room.people.length === 1 ? 48 : 32} />
                ))}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold leading-[1.35] text-regolith truncate">{room.name}</span>
                <span className="block text-[15.5px] leading-[1.45] text-dust truncate">
                  <span className="text-mint">{room.people.length} here</span>
                  {room.guildId ? ` · ${room.where}` : ''}
                </span>
              </span>
            </button>
            <button
              onClick={() => {
                navigate(roomPath(room));
                void joinVoice(room.id);
              }}
              aria-label={`Join ${room.name}`}
              className="band-join band-join-touch press relative shrink-0 h-9 px-[18px] rounded-full text-[15.5px] font-medium flex items-center"
            >
              Join
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every chat, the ones waiting for you first. It scrolls on its own. */
function AllChats({ quiet }: { quiet: boolean }) {
  const counts = useChatCounts();
  const box = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useFadeEdges(list, 'y');
  const below = useWholeRows(box, list);
  const [end, setEnd] = useState(false);
  return (
    <section ref={box} className="home-chats" aria-labelledby="all-chats">
      <div className="flex items-baseline gap-2.5">
        <h2 id="all-chats" className="home-h2 font-display">
          All chats
        </h2>
        <span className="text-[13.5px] text-shade">
          {counts.unread ? `${counts.unread} unread, ` : ''}
          {counts.all} in all
        </span>
        <button onClick={() => openModal({ type: 'newDm' })} className="ghost-pill press ml-auto self-center">
          <SquarePen size={14} /> New chat
        </button>
      </div>
      <div
        ref={list}
        className="home-chats-scroll scroll-thin"
        onScroll={(e) => {
          const el = e.currentTarget;
          setEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
        }}
      >
        <ChatList roomy cutout="var(--home-cutout)" />
        {counts.all < 8 ? <ChatNudge quiet={quiet} /> : null}
      </div>
      {below.all ? (
        <button
          type="button"
          className="home-more press"
          onClick={() => {
            const el = list.current;
            el?.scrollTo({ top: end ? 0 : el.scrollTop + el.clientHeight, behavior: 'smooth' });
          }}
        >
          {end ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          {end ? 'Back to the newest' : below.all === 1 ? '1 more chat' : `${below.all} more chats`}
          {below.unread && !end ? <span className="home-more-new">{below.unread} unread</span> : null}
        </button>
      ) : null}
    </section>
  );
}

const NONE = { all: 0, unread: 0 };
const MORE_H = 46; // the "more chats" line under the list

/**
 * The list ends on a whole row, never through the middle of one: it's made exactly as tall as the
 * rows that fit, and a line under it says how many more there are. Returns that number (0: all fit).
 */
function useWholeRows(box: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>) {
  const [below, setBelow] = useState(NONE);
  useLayoutEffect(() => {
    const outer = box.current;
    const el = list.current;
    if (!outer || !el) return;
    const wide = window.matchMedia('(min-width: 768px)');
    const fit = () => {
      // on phones the whole page scrolls
      if (!wide.matches) {
        el.style.maxHeight = '';
        setBelow(NONE);
        return;
      }
      const o = outer.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const k = outer.offsetHeight ? o.height / outer.offsetHeight : 1; // home is zoomed on big windows
      const room = outer.clientHeight - (r.top - o.top) / k;
      const bottom = (n: Element) => (n.getBoundingClientRect().bottom - r.top) / k + el.scrollTop;
      const rows = [...el.querySelectorAll('ul > li')];
      const last = el.lastElementChild;
      if (!rows.length || (last && bottom(last) <= room)) {
        el.style.maxHeight = '';
        setBelow(NONE);
        return;
      }
      const chats = rows.filter((n) => n.getAttribute('role') !== 'separator');
      const fits = chats.filter((n) => bottom(n) <= room - MORE_H);
      const cut = fits.length ? bottom(fits[fits.length - 1]) : room;
      // everything but the line under the chats fits: leave that out rather than count zero more
      el.style.maxHeight = `${Math.floor(cut)}px`;
      const rest = chats.slice(fits.length);
      const unread = rest.filter((n) => n.hasAttribute('data-new')).length;
      setBelow((b) => (b.all === rest.length && b.unread === unread ? b : { all: rest.length, unread }));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(outer);
    const mo = new MutationObserver(fit);
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-new'] });
    void document.fonts?.ready.then(fit);
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [box, list]);
  return below;
}

const SMALL_CIRCLE = 5; // with fewer friends than this, home offers to bring more over

/**
 * Under a short list of chats. A small circle gets a way to grow it. Otherwise: friends who are on
 * right now, one click from a chat (when no room is live they're already in the sky, so not twice).
 */
function ChatNudge({ quiet }: { quiet: boolean }) {
  const navigate = useNavigate();
  const { friends, around, space } = useStore((s) => {
    const ids = Object.values(s.relationships).filter((r) => r.type === 'friend').map((r) => r.userId);
    return {
      friends: ids.length,
      around: ids.filter((id) => (s.presences[id] ?? 'offline') !== 'offline').slice(0, 6),
      space: s.guildOrder.find((g) => can(guildPerms(s, g), Permissions.CREATE_INVITE)) ?? null,
    };
  }, jsonEq);
  if (friends < SMALL_CIRCLE)
    return (
      <div className="home-nudge">
        <button onClick={() => (space ? openModal({ type: 'invite', guildId: space }) : openSheet({ type: 'friends' }))} className="chat-row press group">
          <span className="home-nudge-face">
            <UserPlus size={22} />
          </span>
          <span className="min-w-0">
            <span className="block text-[17px] font-medium text-regolith">Bring more friends over</span>
            <span className="block text-[15.5px] text-dust">{space ? 'Send them an invite link' : 'Add them by username'}</span>
          </span>
        </button>
      </div>
    );
  if (quiet || !around.length) return null;
  return (
    <div className="home-nudge">
      <p className="text-[15px] text-dust mb-3">Friends around now</p>
      <div className="flex flex-wrap gap-2">
        {around.map((id) => (
          <FriendChip key={id} id={id} onClick={() => void openDm(id, navigate)} />
        ))}
      </div>
    </div>
  );
}

function FriendChip({ id, onClick }: { id: string; onClick: () => void }) {
  const name = useStore((s) => displayName(s, id, null));
  return (
    <button onClick={onClick} className="press h-11 pl-1 pr-4 rounded-full bg-white/[0.05] ring-1 ring-inset ring-[var(--line)] hover:bg-white/[0.09] flex items-center gap-2.5 text-[15px] text-regolith" aria-label={`Message ${name}`}>
      <Avatar userId={id} size={36} />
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
        <p className="text-[14.5px] text-dust mt-1.5">{lit}% lit tonight</p>
        <p className="text-[13.5px] text-shade mt-2">{phase < 0.5 ? `${full}. ${fresh}.` : `${fresh}. ${full}.`}</p>
      </div>
    </div>
  );
}
