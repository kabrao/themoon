import { useNavigate } from 'react-router';
import { ArrowRight, Headphones, MessageSquarePlus, Plus, UserPlus } from 'lucide-react';
import { cn } from '../../lib/format';
import { moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { dmName, displayName, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { ChatCard, SpaceCard } from '../layout/Sheets';
import { spacePath, timeGreeting } from '../layout/bits';

function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('view-in', className)}>
      <div className="flex items-center gap-3 mb-3 px-1">
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        <span className="flex-1 h-px bg-white/[0.06]" />
        {action}
      </div>
      {children}
    </section>
  );
}

/** The first thing you see: who's around, what's live, and where you hang out. */
export function HomeView() {
  const navigate = useNavigate();
  const me = useStore((s) => s.me);
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  const friends = useStore(
    (s) =>
      Object.values(s.relationships)
        .filter((r) => r.type === 'friend')
        .map((r) => {
          const status = s.presences[r.userId] ?? 'offline';
          const v = Object.values(s.voice).find((x) => x.userId === r.userId);
          const ch = v ? s.channels[v.channelId] : null;
          return {
            id: r.userId,
            name: displayName(s, r.userId, null),
            status,
            custom: s.users[r.userId]?.customStatus ?? '',
            room: ch ? (ch.guildId ? ch.name : 'a call') : null,
          };
        })
        .sort((a, b) => Number(a.status === 'offline') - Number(b.status === 'offline') || Number(!a.custom) - Number(!b.custom) || a.name.localeCompare(b.name)),
    jsonEq,
  );
  const live = useStore((s) => {
    const rooms = new Map<string, { id: string; guildId: string | null; name: string; where: string; people: string[] }>();
    for (const v of Object.values(s.voice)) {
      const ch = s.channels[v.channelId];
      if (!ch) continue;
      const r = rooms.get(ch.id) ?? {
        id: ch.id,
        guildId: ch.guildId,
        name: ch.guildId ? ch.name : dmName(s, ch),
        where: ch.guildId ? (s.guilds[ch.guildId]?.name ?? '') : 'Call',
        people: [],
      };
      r.people.push(v.userId);
      rooms.set(ch.id, r);
    }
    return [...rooms.values()].sort((a, b) => b.people.length - a.people.length);
  }, jsonEq);
  const recent = useStore(
    (s) =>
      Object.values(s.channels)
        .filter((c) => (c.type === 'dm' || c.type === 'group_dm') && !c.hidden)
        .sort((a, b) => {
          const ka = a.lastMessageId ?? a.id;
          const kb = b.lastMessageId ?? b.id;
          return ka.length !== kb.length ? kb.length - ka.length : kb < ka ? -1 : kb > ka ? 1 : 0;
        })
        .slice(0, 6)
        .map((c) => c.id),
    jsonEq,
  );
  const spaces = useStore((s) => s.guildOrder);
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const phase = moonPhase();
  const around = friends.filter((f) => f.status !== 'offline');

  return (
    <div className="flex-1 min-h-0 overflow-y-auto scroll-thin">
      <div className="max-w-[1100px] mx-auto px-4 sm:px-8 pt-8 pb-10 space-y-9">
        {/* Hello */}
        <div className="view-in relative flex items-center gap-6">
          <span className="drift shrink-0 max-sm:hidden">
            <MoonMark size={88} glow craters />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-shade">
              Tonight: {moonPhaseName(phase).toLowerCase()}, {Math.round(moonIllumination(phase) * 100)}% lit
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.03em] mt-1 truncate">
              {timeGreeting()}, {me?.displayName || me?.username}
            </h1>
            <p className="text-dust mt-1">
              {around.length === 0 ? 'Nobody’s around yet. Quiet night.' : around.length === 1 ? '1 friend is around.' : `${around.length} friends are around.`}
            </p>
          </div>
          <div className="hidden md:flex gap-2 shrink-0">
            <button onClick={() => openModal({ type: 'newDm' })} className="press h-10 px-4 rounded-2xl bg-moon text-ink font-medium flex items-center gap-2 shadow-[0_8px_24px_-10px_rgb(241_220_167/0.7)]">
              <MessageSquarePlus size={17} /> New chat
            </button>
            <button onClick={() => openSheet({ type: 'friends' })} className="press h-10 px-4 rounded-2xl card text-regolith font-medium flex items-center gap-2 hover:border-white/15">
              <UserPlus size={17} /> Add friend
            </button>
          </div>
        </div>

        {pending ? (
          <button
            onClick={() => openSheet({ type: 'friends' })}
            className="slide-up press w-full flex items-center gap-3 p-4 rounded-3xl border border-lilac/25 bg-gradient-to-r from-lilac/15 to-transparent text-left"
          >
            <span className="w-10 h-10 rounded-2xl bg-lilac/20 text-lilac flex items-center justify-center">
              <UserPlus size={19} />
            </span>
            <span className="flex-1">
              <span className="block font-medium">{pending === 1 ? 'Someone wants to be your friend' : `${pending} people want to be your friend`}</span>
              <span className="block text-sm text-dust">Have a look and say yes or no.</span>
            </span>
            <ArrowRight size={18} className="text-lilac" />
          </button>
        ) : null}

        {/* Friends and what they're up to */}
        <Section
          title="Friends right now"
          action={
            <button onClick={() => openSheet({ type: 'friends' })} className="text-sm text-dust hover:text-regolith">
              All friends
            </button>
          }
        >
          {friends.length === 0 ? (
            <div className="card rounded-3xl p-6 text-center">
              <p className="text-dust">No friends yet. Add someone by their username.</p>
              <button onClick={() => openSheet({ type: 'friends' })} className="press mt-4 h-10 px-4 rounded-xl bg-moon text-ink font-medium">
                Add a friend
              </button>
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto scroll-none pb-2 -mx-1 px-1 snap-x stagger">
              {friends.slice(0, 20).map((f) => (
                <button
                  key={f.id}
                  onClick={() => void openDm(f.id, navigate)}
                  className={cn(
                    'lift press snap-start shrink-0 w-[168px] rounded-3xl card p-4 flex flex-col items-center text-center hover:border-white/15',
                    f.status === 'offline' && 'opacity-55 hover:opacity-100',
                  )}
                >
                  <Avatar userId={f.id} size={64} status={f.status} cutout="var(--color-night-1)" />
                  <span className="mt-3 font-medium truncate max-w-full">{f.name}</span>
                  {f.room ? (
                    <span className="mt-1.5 max-w-full truncate text-[11.5px] text-mint bg-mint/10 rounded-full px-2 py-0.5 flex items-center gap-1">
                      <Headphones size={11} className="shrink-0" /> <span className="truncate">In {f.room}</span>
                    </span>
                  ) : f.custom ? (
                    <span className="mt-1.5 max-w-full truncate text-[11.5px] text-lilac bg-lilac/10 rounded-full px-2 py-0.5">{f.custom}</span>
                  ) : (
                    <span className="mt-1.5 text-[11.5px] text-shade">{f.status === 'offline' ? 'Offline' : f.status === 'idle' ? 'Away' : f.status === 'dnd' ? 'Busy' : 'Online'}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </Section>

        {/* Rooms people are talking in */}
        {live.length ? (
          <Section title="Live now">
            <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(250px,1fr))] stagger">
              {live.map((r) => (
                <div key={r.id} className="rounded-3xl p-4 border border-mint/20 bg-gradient-to-br from-mint/[0.09] to-transparent flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="wave flex items-end gap-[2px] h-4" aria-hidden>
                      <span className="w-[3px] h-full bg-mint rounded-full" />
                      <span className="w-[3px] h-full bg-mint rounded-full" />
                      <span className="w-[3px] h-full bg-mint rounded-full" />
                    </span>
                    <span className="font-medium truncate">{r.name}</span>
                    <span className="text-xs text-shade truncate ml-auto">{r.where}</span>
                  </div>
                  <div className="flex -space-x-2 mt-3">
                    {r.people.slice(0, 6).map((id) => (
                      <Avatar key={id} userId={id} size={34} className="ring-[3px] ring-night-1" />
                    ))}
                    {r.people.length > 6 ? <span className="w-[34px] h-[34px] rounded-full bg-night-4 ring-[3px] ring-night-1 text-xs flex items-center justify-center">+{r.people.length - 6}</span> : null}
                  </div>
                  <button
                    onClick={() => {
                      navigate(r.guildId ? `/channels/${r.guildId}/${r.id}` : `/channels/@me/${r.id}`);
                      if (inRoom !== r.id) void joinVoice(r.id);
                    }}
                    className={cn('press mt-4 h-9 rounded-xl text-sm font-medium', inRoom === r.id ? 'bg-white/[0.07] text-dust' : 'bg-mint text-ink')}
                  >
                    {inRoom === r.id ? 'You’re here' : 'Hop in'}
                  </button>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        {/* Spaces */}
        <Section title="Your spaces">
          <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(200px,1fr))] stagger">
            {spaces.map((id) => (
              <SpaceCard key={id} guildId={id} onOpen={() => navigate(spacePath(id))} />
            ))}
            <button
              onClick={() => openModal({ type: 'createGuild' })}
              className="lift press rounded-3xl border border-dashed border-white/15 p-4 flex flex-col items-center justify-center gap-2 text-dust hover:text-moon hover:border-moon/40 min-h-[150px]"
            >
              <Plus size={24} />
              <span className="text-sm font-medium">Start or join a space</span>
            </button>
          </div>
        </Section>

        {/* Chats */}
        {recent.length ? (
          <Section
            title="Recent chats"
            action={
              <button onClick={() => openSheet({ type: 'chats' })} className="text-sm text-dust hover:text-regolith">
                All chats
              </button>
            }
          >
            <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(260px,1fr))] stagger">
              {recent.map((id) => (
                <ChatCard key={id} id={id} />
              ))}
            </div>
          </Section>
        ) : null}

        {spaces.length === 0 && friends.length === 0 ? (
          <div className="text-center text-sm text-shade pt-4 flex items-center justify-center gap-2">
            Tip: press Ctrl+K anytime to jump anywhere.
          </div>
        ) : null}
      </div>
    </div>
  );
}
