import { useNavigate } from 'react-router';
import { MessageSquarePlus, Plus, Search, UserPlus } from 'lucide-react';
import { cn } from '../../lib/format';
import { moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { signatureHue, sigStyle } from '../../lib/signature';
import { displayName, isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet, openSwitcher, setLens } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, GuildIcon, MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { MeButton, VoiceCapsule } from '../layout/Controls';
import { ConvoGlyph } from '../layout/ConvoGlyph';
import { FriendsButton } from '../layout/Horizon';
import { CountBadge, spacePath, timeGreeting } from '../layout/bits';
import { convoIds, convoInfo, convoPath, liveRooms, shortAgo, useNow } from '../layout/convo';

// Where friends show up as stars in the sky (percent of the sky's width and height).
// They stay left of the moon and below the greeting.
const SLOTS: [number, number][] = [
  [8, 70],
  [25, 64],
  [41, 74],
  [15, 89],
  [33, 88],
  [51, 90],
  [58, 76],
  [5, 50],
  [44, 56],
];

/**
 * Tonight: the home screen. A night sky where the busiest room is the moon and friends who
 * are around are stars, and below the horizon, the chats waiting for you.
 */
export function HomeView() {
  const navigate = useNavigate();
  const me = useStore((s) => s.me);
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  const rooms = useStore((s) => liveRooms(s), jsonEq);
  const room = rooms[0] ?? null;
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const around = useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline')
        .map((r) => {
          const v = Object.values(s.voice).find((x) => x.userId === r.userId);
          const ch = v ? s.channels[v.channelId] : null;
          return {
            id: r.userId,
            name: displayName(s, r.userId, null),
            status: s.presences[r.userId] ?? 'online',
            what: ch ? `In ${ch.guildId ? ch.name : 'a call'}` : (s.users[r.userId]?.customStatus ?? ''),
            roomId: ch?.id ?? null,
          };
        })
        // a steady order, so a friend keeps their place in the sky
        .sort((a, b) => signatureHue(a.id) - signatureHue(b.id) || (a.id < b.id ? -1 : 1)),
    jsonEq,
  );
  const stars = around.filter((f) => f.roomId !== room?.id);
  const phase = moonPhase();
  const greeting = `${timeGreeting()}, ${me?.displayName || me?.username || ''}`;
  const sub =
    (room ? `The moon is ${moonPhaseName(phase).toLowerCase()} tonight, and ${room.name} is talking.` : `The moon is ${moonPhaseName(phase).toLowerCase()} tonight, ${Math.round(moonIllumination(phase) * 100)}% lit.`) +
    (around.length === 0 ? ' Nobody’s around yet.' : around.length === 1 ? ' One friend is around.' : ` ${around.length} friends are around.`);

  const joinRoom = () => {
    if (!room) return;
    navigate(room.guildId ? `/channels/${room.guildId}/${room.id}` : `/channels/@me/${room.id}`);
    if (inRoom !== room.id) void joinVoice(room.id);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto scroll-thin home-page">
      {/* ------------------------------------------------ the sky */}
      <section className="home-sky relative md:h-[47vh] md:min-h-[390px] md:max-h-[520px] overflow-hidden" aria-label="Tonight">
        <div className="relative z-10 flex items-center gap-1 justify-end px-3 md:px-6 pt-3 md:pt-5">
          <button onClick={() => openSwitcher()} className="press h-10 md:w-[280px] w-10 md:px-4 rounded-full ring-1 ring-white/[0.12] bg-night-0/30 text-shade hover:text-regolith hover:ring-moon/40 flex items-center justify-center md:justify-start gap-2.5 text-[14px]" aria-label="Find anything">
            <Search size={16} className="shrink-0" />
            <span className="max-md:hidden">Find anything</span>
            <kbd className="max-md:hidden ml-auto keycap">Ctrl K</kbd>
          </button>
          <FriendsButton />
          <MeButton size={34} />
        </div>

        <div className="relative z-10 md:absolute md:left-14 md:top-10 px-5 md:px-0 pt-2 md:pt-0 max-w-[620px] view-in">
          <h1 className="font-display text-[44px] md:text-[64px] leading-[0.95] tracking-[-0.01em]">{greeting}</h1>
          <p className="text-dust mt-3 text-[15px] max-w-[52ch]">{sub}</p>
          <div className="flex flex-wrap gap-2 mt-4">
            {pending ? (
              <button onClick={() => openSheet({ type: 'friends' })} className="press h-9 px-3.5 rounded-full bg-lilac/15 ring-1 ring-inset ring-lilac/30 text-[13.5px] text-regolith flex items-center gap-2 hover:bg-lilac/20">
                <UserPlus size={15} className="text-lilac" />
                {pending === 1 ? 'Someone wants to be your friend' : `${pending} people want to be your friend`}
              </button>
            ) : null}
          </div>
        </div>

        {/* friends who are around, as stars */}
        <div className="relative z-10 md:absolute md:inset-0 flex md:block gap-1 overflow-x-auto scroll-none px-3 md:px-0 pt-5 pb-3 md:p-0 pointer-events-none">
          {stars.slice(0, SLOTS.length).map((f, i) => (
            <button
              key={f.id}
              onClick={() => void openDm(f.id, navigate)}
              className="friend-star press pointer-events-auto shrink-0 flex max-md:flex-col items-center gap-2.5 max-md:gap-1 max-md:w-[64px] group"
              style={{ '--x': `${SLOTS[i][0]}%`, '--y': `${SLOTS[i][1]}%` } as React.CSSProperties}
            >
              <span className={cn('rounded-full star-halo', f.what && 'orbit')} style={sigStyle(f.id)}>
                <Avatar userId={f.id} size={40} status cutout="var(--color-night-1)" />
              </span>
              <span className="text-left max-md:text-center min-w-0">
                <span className="block text-[14px] max-md:text-[11.5px] font-medium text-regolith truncate max-md:max-w-[64px]">{f.name}</span>
                {f.what ? <span className="max-md:hidden block text-[12px] text-shade truncate max-w-[170px]">{f.what}</span> : null}
              </span>
            </button>
          ))}
          {stars.length > SLOTS.length ? (
            <button onClick={() => openSheet({ type: 'friends' })} className="friend-star press pointer-events-auto text-[13px] text-dust hover:text-regolith" style={{ '--x': '40%', '--y': '92%' } as React.CSSProperties}>
              and {stars.length - SLOTS.length} more
            </button>
          ) : null}
        </div>

        {/* the moon: the busiest room, with the people in it circling it */}
        <div className="relative z-10 md:absolute md:right-[12%] md:top-[22%] flex max-md:flex-row-reverse items-center justify-end gap-5 md:gap-10 px-5 md:px-0 pb-6 md:pb-0">
          <div className="text-right max-md:text-left max-md:flex-1 min-w-0">
            {room ? (
              <>
                <h2 className="font-display text-[30px] md:text-[46px] leading-none truncate">{inRoom === room.id ? `You’re in ${room.name}` : `${room.name} is up`}</h2>
                <span className="md:hidden flex -space-x-1.5 mt-2">
                  {room.people.slice(0, 6).map((id) => (
                    <Avatar key={id} userId={id} size={26} className="ring-2 ring-night-1" />
                  ))}
                </span>
                <p className="text-dust mt-2 text-[13.5px] md:text-[14.5px]">
                  {names(room.people)} {room.people.length === 1 ? 'is' : 'are'} talking{room.where && room.where !== 'Call' ? ` in ${room.where}` : ''}.
                </p>
                <button onClick={joinRoom} className={cn('press mt-4 h-10 px-5 rounded-full font-semibold text-[14px] inline-flex items-center gap-2', inRoom === room.id ? 'bg-white/[0.08] text-dust' : 'bg-mint text-ink hover:brightness-110')}>
                  {inRoom === room.id ? 'Open the room' : `Join ${room.name}`}
                </button>
                {rooms.length > 1 ? <p className="text-[12.5px] text-shade mt-3">{rooms.length - 1} more {rooms.length === 2 ? 'room is' : 'rooms are'} live too.</p> : null}
              </>
            ) : (
              <p className="max-md:hidden font-display text-[26px] text-dust leading-tight max-w-[260px]">A quiet sky. Nobody’s in a room right now.</p>
            )}
          </div>
          <div className="relative shrink-0 home-moon">
            <span className="drift block">
              {/* a live room lights the moon up full; a quiet night shows tonight's real phase */}
              <MoonMark size={200} glow craters phase={room ? 0.5 : undefined} />
            </span>
            {room
              ? room.people.slice(0, 7).map((id, i, all) => {
                  const a = ((all.length === 1 ? 0 : -55 + (i * 120) / (all.length - 1)) * Math.PI) / 180;
                  return (
                    <span key={id} className="moon-orbiter absolute max-md:hidden" style={{ '--ox': Math.cos(a).toFixed(3), '--oy': Math.sin(a).toFixed(3) } as React.CSSProperties}>
                      <Avatar userId={id} size={38} className="ring-[3px] ring-night-2 shadow-[0_0_0_4.5px_var(--color-mint)]" />
                    </span>
                  );
                })
              : null}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ below the horizon */}
      <Ground />
      {/* in a call, your mic and hang-up stay in reach at the bottom of the home page too */}
      {inRoom ? (
        <div className="sticky bottom-0 z-20 flex justify-center px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none">
          <div className="pointer-events-auto w-full max-w-[400px] rounded-card bg-night-1/90 backdrop-blur shadow-pop">
            <VoiceCapsule />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function names(ids: string[]) {
  const s = useStore.getState();
  const list = ids.map((id) => displayName(s, id, null));
  if (list.length <= 1) return list[0] ?? '';
  if (list.length > 3) return `${list.slice(0, 2).join(', ')} and ${list.length - 2} others`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

function Ground() {
  const ids = useStore((s) => convoIds(s, 'all', null), jsonEq);
  const waiting = useStore((s) => ids.filter((id) => {
    const c = s.channels[id];
    return c && (isUnread(s, id) || (s.readStates[id]?.mentionCount ?? 0) > 0);
  }), jsonEq);
  const earlier = ids.filter((id) => !waiting.includes(id)).slice(0, 8);
  const now = useNow();
  return (
    <section className="home-ground relative px-4 md:px-14 pt-7 pb-12 grid gap-x-12 gap-y-8 lg:grid-cols-[1fr_1fr_300px] md:grid-cols-2">
      <div className="view-in min-w-0">
        <ColumnTitle>New for you</ColumnTitle>
        {waiting.length ? (
          waiting.map((id) => <HomeRow key={id} id={id} now={now} />)
        ) : (
          <p className="text-dust py-3">You’re all caught up. Nothing new since you last looked.</p>
        )}
      </div>
      <div className="view-in min-w-0">
        <ColumnTitle
          action={
            <button onClick={() => openModal({ type: 'newDm' })} className="press h-8 px-3 rounded-full text-[13px] text-dust hover:text-ink hover:bg-moon flex items-center gap-1.5">
              <MessageSquarePlus size={15} /> New chat
            </button>
          }
        >
          Earlier
        </ColumnTitle>
        {earlier.length ? (
          earlier.map((id) => <HomeRow key={id} id={id} now={now} quiet />)
        ) : (
          <p className="text-dust py-3">No chats yet. Start one with a friend.</p>
        )}
      </div>
      <Spaces />
    </section>
  );
}

function ColumnTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-1">
      <h2 className="font-display text-[24px] text-dust flex-1">{children}</h2>
      {action}
    </div>
  );
}

function HomeRow({ id, now, quiet }: { id: string; now: number; quiet?: boolean }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  const sub = info.typing.length ? `${info.typing[0].name} is typing…` : info.call ? 'In a call now' : info.preview || (info.type === 'group_dm' ? `${info.members} people` : info.guild ? `In ${info.guild.name}` : 'Direct chat');
  return (
    <button onClick={() => navigate(convoPath(info))} className={cn('press w-full flex items-center gap-3.5 py-2.5 border-b hairline text-left group', quiet && 'opacity-70 hover:opacity-100')}>
      <ConvoGlyph info={info} size={40} cutout="var(--color-night-0)" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn('truncate', quiet ? 'font-medium' : 'font-semibold')}>{info.name}</span>
          {info.guild ? <span className="text-[12.5px] text-shade truncate">{info.guild.name}</span> : null}
        </span>
        <span className={cn('block text-[13.5px] truncate', info.call ? 'text-mint' : 'text-dust')}>{sub}</span>
      </span>
      <span className="shrink-0 flex flex-col items-end gap-1">
        {info.lastAt ? <span className="text-[11px] tabular-nums text-shade">{shortAgo(info.lastAt, now)}</span> : null}
        {info.mentions ? <CountBadge count={info.mentions} /> : info.unread ? <span className="w-2 h-2 rounded-full bg-gold shadow-[0_0_8px_rgb(var(--gold-rgb)/0.8)]" aria-label="New messages" /> : null}
      </span>
    </button>
  );
}

function Spaces() {
  const navigate = useNavigate();
  const spaces = useStore(
    (s) =>
      s.guildOrder
        .map((id) => s.guilds[id])
        .filter(Boolean)
        .map((g) => {
          const chans = Object.values(s.channels).filter((c) => c.guildId === g.id);
          return {
            id: g.id,
            topics: chans.filter((c) => c.type === 'text').length,
            online: Object.keys(s.members[g.id] ?? {}).filter((u) => (s.presences[u] ?? 'offline') !== 'offline').length,
            unread: chans.some((c) => c.type === 'text' && isUnread(s, c.id)),
            mentions: chans.reduce((n, c) => n + (s.readStates[c.id]?.mentionCount ?? 0), 0),
          };
        }),
    jsonEq,
  );
  const guilds = useStore((s) => s.guilds);
  return (
    <div className="view-in min-w-0 md:col-span-2 lg:col-span-1">
      <ColumnTitle
        action={
          <button onClick={() => openModal({ type: 'createGuild' })} aria-label="Start or join a space" className="press w-8 h-8 rounded-full border border-dashed border-white/15 text-shade hover:text-moon hover:border-moon/50 flex items-center justify-center">
            <Plus size={15} />
          </button>
        }
      >
        Spaces
      </ColumnTitle>
      {spaces.length === 0 ? (
        <p className="text-dust py-3">You’re not in any space yet. Start one, or open an invite link a friend sent you.</p>
      ) : (
        spaces.map((sp) => (
          <button
            key={sp.id}
            onClick={() => {
              setLens(sp.id);
              navigate(spacePath(sp.id));
            }}
            className="press w-full flex items-center gap-3.5 py-2.5 border-b hairline text-left"
          >
            <GuildIcon guild={guilds[sp.id]} size={40} className="!rounded-full" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold truncate">{guilds[sp.id].name}</span>
              <span className="block text-[13px] text-shade truncate">
                {sp.topics} {sp.topics === 1 ? 'topic' : 'topics'}, {sp.online} online
              </span>
            </span>
            {sp.mentions ? <CountBadge count={sp.mentions} /> : sp.unread ? <span className="w-2 h-2 rounded-full bg-gold shadow-[0_0_8px_rgb(var(--gold-rgb)/0.8)]" /> : null}
          </button>
        ))
      )}
    </div>
  );
}
