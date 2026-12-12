import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { Search, UserPlus } from 'lucide-react';
import { cn } from '../../lib/format';
import { daysUntilFull, daysUntilNew, moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { signatureHue, sigStyle } from '../../lib/signature';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { openSheet, openSwitcher } from '../../lib/ui';
import { useVoice } from '../../voice/voice';
import { Avatar, MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { MeButton, VoiceCapsule } from '../layout/Controls';
import { FriendsButton } from '../layout/Horizon';
import { timeGreeting } from '../layout/bits';
import { liveRooms, type LiveRoom } from '../layout/convo';
import { HomeDock } from './HomeDock';
import { Planets } from './Planets';
import { StarCanvas } from './StarCanvas';

// Where friends who are around (but not in a room) show up as stars, as percent of the low-left
// part of the sky. They stay clear of the greeting above and the planets to the right.
const SLOTS: [number, number][] = [
  [14, 30],
  [46, 18],
  [78, 36],
  [26, 70],
  [60, 62],
  [88, 78],
  [8, 94],
];

/**
 * Home: the whole window is the night sky. Tonight's moon sits by the greeting, every live room
 * is a planet with its people as moons, friends who are around are stars, and your chats wait in
 * a frosted bar along the bottom.
 */
export function HomeView() {
  const stage = useRef<HTMLDivElement>(null);
  const me = useStore((s) => s.me);
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  const rooms = useStore((s) => liveRooms(s), jsonEq);
  const call = useVoice((s) => (s.status !== 'idle' && s.channelId ? { id: s.channelId, status: s.status } : null), jsonEq);
  const callName = useStore((s) => {
    const ch = call ? s.channels[call.id] : null;
    return ch ? (ch.guildId ? ch.name : 'the call') : '';
  });
  const around = useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline')
        .map((r) => ({
          id: r.userId,
          name: displayName(s, r.userId, null),
          what: s.users[r.userId]?.customStatus ?? '',
          inRoom: Object.values(s.voice).some((x) => x.userId === r.userId),
        }))
        // a steady order, so a friend keeps their place in the sky
        .sort((a, b) => signatureHue(a.id) - signatureHue(b.id) || (a.id < b.id ? -1 : 1)),
    jsonEq,
  );
  const stars = around.filter((f) => !f.inRoom);
  const greeting = `${timeGreeting()}, ${me?.displayName || me?.username || ''}`;
  const sub = subtitle({ meId: me?.id, rooms, call, callName, friendsAround: around.length });

  return (
    <div ref={stage} className="home-stage">
      <StarCanvas className="home-stars" />
      <span className="home-glow" aria-hidden />

      <div className="relative z-20 flex items-center gap-1 justify-end px-3 md:px-6 pt-3 md:pt-5 shrink-0">
        <button onClick={() => openSwitcher()} className="press h-10 md:w-[280px] w-10 md:px-4 rounded-full ring-1 ring-white/[0.12] bg-night-0/30 backdrop-blur-sm text-shade hover:text-regolith hover:ring-moon/40 flex items-center justify-center md:justify-start gap-2.5 text-[14px]" aria-label="Find anything">
          <Search size={16} className="shrink-0" />
          <span className="max-md:hidden">Find anything</span>
          <kbd className="max-md:hidden ml-auto keycap">Ctrl K</kbd>
        </button>
        <FriendsButton />
        <MeButton size={34} />
      </div>

      {/* tonight's moon and the greeting, as one emblem */}
      <section className="home-hero view-in" aria-label="Tonight">
        <MoonEmblem />
        <div className="min-w-0">
          <h1 className="font-display text-[40px] md:text-[64px] leading-[0.95] tracking-[-0.01em] text-balance">{greeting}</h1>
          <p className="text-dust mt-2.5 md:mt-3 text-[14.5px] md:text-[15.5px] max-w-[50ch]">{sub}</p>
          {pending ? (
            <button onClick={() => openSheet({ type: 'friends' })} className="press mt-4 h-9 px-3.5 rounded-full bg-lilac/15 ring-1 ring-inset ring-lilac/30 text-[13.5px] text-regolith inline-flex items-center gap-2 hover:bg-lilac/20">
              <UserPlus size={15} className="text-lilac" />
              {pending === 1 ? 'Someone wants to be your friend' : `${pending} people want to be your friend`}
            </button>
          ) : null}
        </div>
      </section>

      <FriendStars stars={stars} />
      <Planets rooms={rooms} inRoom={call?.id ?? null} className="home-planets" />

      <HomeDock
        stage={stage}
        voice={
          call ? (
            <div className="rounded-card bg-night-1/85 backdrop-blur-md shadow-pop">
              <VoiceCapsule />
            </div>
          ) : null
        }
      />
    </div>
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
    const people = rooms.reduce((n, r) => n + r.people.length, 0);
    return `${rooms.length} rooms are live, with ${people} people talking.`;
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

type Star = { id: string; name: string; what: string };

/** Friends who are around but not in a room: stars low in the sky. A row on phones. */
function FriendStars({ stars }: { stars: Star[] }) {
  const navigate = useNavigate();
  if (!stars.length) return null;
  const shown = stars.slice(0, SLOTS.length);
  return (
    <div className="friend-sky">
      {shown.map((f, i) => (
        <button
          key={f.id}
          onClick={() => void openDm(f.id, navigate)}
          className="friend-star press group"
          style={{ '--x': `${SLOTS[i][0]}%`, '--y': `${SLOTS[i][1]}%`, '--d': `${(i * 0.7) % 3}s` } as React.CSSProperties}
          title={f.what ? `${f.name}: ${f.what}` : `Message ${f.name}`}
        >
          <span className={cn('rounded-full star-halo', f.what && 'orbit')} style={sigStyle(f.id)}>
            <Avatar userId={f.id} size={30} status cutout="var(--color-night-1)" />
          </span>
          <span className="friend-star-name">{f.name}</span>
        </button>
      ))}
      {stars.length > shown.length ? (
        <button onClick={() => openSheet({ type: 'friends' })} className="friend-more press text-[12.5px] text-dust hover:text-regolith">
          and {stars.length - shown.length} more
        </button>
      ) : null}
    </div>
  );
}
