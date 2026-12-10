import { useNavigate } from 'react-router';
import { ArrowRight, Headphones, MessageSquarePlus, UserPlus } from 'lucide-react';
import { cn } from '../../lib/format';
import { moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { dmName, displayName, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar, MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { sigStyle } from '../../lib/signature';
import { timeGreeting } from '../layout/bits';

function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('view-in', className)}>
      <div className="flex items-center gap-3 mb-3 px-1">
        <h2 className="font-display text-[17px] font-semibold">{title}</h2>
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
  const spaces = useStore((s) => s.guildOrder.length);
  const inRoom = useVoice((s) => (s.status !== 'idle' ? s.channelId : null));
  const phase = moonPhase();
  const around = friends.filter((f) => f.status !== 'offline');

  return (
    <div className="flex-1 min-h-0 overflow-y-auto scroll-thin">
      <div className="max-w-[1100px] mx-auto px-4 sm:px-8 pt-8 pb-10 space-y-9">
        {/* Hello */}
        <div className="view-in relative flex items-center gap-6">
          <span className="drift shrink-0 max-sm:hidden">
            <MoonMark size={112} glow craters />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-shade">
              Tonight: {moonPhaseName(phase).toLowerCase()}, {Math.round(moonIllumination(phase) * 100)}% lit
            </p>
            <h1 className="font-display text-[34px] sm:text-[44px] leading-[1.05] font-semibold mt-1 truncate">
              {timeGreeting()}, {me?.displayName || me?.username}
            </h1>
            <p className="text-dust mt-1">
              {around.length === 0 ? 'Nobody’s around yet. Quiet night.' : around.length === 1 ? '1 friend is around.' : `${around.length} friends are around.`}
            </p>
          </div>
          <div className="hidden md:flex gap-2 shrink-0">
            <button onClick={() => openModal({ type: 'newDm' })} className="press h-10 px-4 rounded-control bg-moon text-ink font-semibold flex items-center gap-2 hover:bg-moon-hi shadow-[0_1px_0_0_rgb(255_255_255/0.35)_inset,0_8px_24px_-10px_var(--accent-glow)]">
              <MessageSquarePlus size={17} /> New chat
            </button>
            <button onClick={() => openSheet({ type: 'friends' })} className="press h-10 px-4 rounded-control bg-white/[0.07] ring-1 ring-inset ring-white/[0.07] text-regolith font-medium flex items-center gap-2 hover:bg-white/[0.11]">
              <UserPlus size={17} /> Add friend
            </button>
          </div>
        </div>

        {pending ? (
          <button
            onClick={() => openSheet({ type: 'friends' })}
            className="slide-up press w-full flex items-center gap-3 p-4 rounded-card border border-lilac/25 bg-gradient-to-r from-lilac/[0.16] to-lilac/[0.03] hover:border-lilac/40 text-left"
          >
            <span className="w-10 h-10 rounded-control bg-lilac/20 text-lilac flex items-center justify-center">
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
            <div className="card rounded-card p-6 text-center">
              <p className="text-dust">No friends yet. Add someone by their username.</p>
              <button onClick={() => openSheet({ type: 'friends' })} className="press mt-4 h-10 px-4 rounded-control bg-moon text-ink font-semibold">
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
                    'lift press snap-start shrink-0 w-[168px] rounded-card card p-4 flex flex-col items-center text-center hover:border-white/15 hover:shadow-rise',
                    f.status === 'offline' && 'opacity-55 hover:opacity-100',
                  )}
                >
                  <span className={cn('rounded-full', (f.room || f.custom) && f.status !== 'offline' && 'orbit')} style={sigStyle(f.id)}>
                    <Avatar userId={f.id} size={64} status={f.status} cutout="var(--color-night-1)" />
                  </span>
                  <span className="mt-3 font-medium truncate max-w-full sig-text" style={sigStyle(f.id)}>{f.name}</span>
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
                <div key={r.id} className="rounded-card p-4 border border-mint/25 bg-gradient-to-br from-mint/[0.12] to-mint/[0.02] flex flex-col">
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
                      <Avatar key={id} userId={id} size={34} className="ring-[3px] ring-night-2" />
                    ))}
                    {r.people.length > 6 ? <span className="w-[34px] h-[34px] rounded-full bg-night-4 ring-[3px] ring-night-2 text-xs flex items-center justify-center">+{r.people.length - 6}</span> : null}
                  </div>
                  <button
                    onClick={() => {
                      navigate(r.guildId ? `/channels/${r.guildId}/${r.id}` : `/channels/@me/${r.id}`);
                      if (inRoom !== r.id) void joinVoice(r.id);
                    }}
                    className={cn('press mt-4 h-9 rounded-[10px] text-sm font-semibold', inRoom === r.id ? 'bg-white/[0.07] text-dust' : 'bg-mint text-ink')}
                  >
                    {inRoom === r.id ? 'You’re here' : 'Hop in'}
                  </button>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        {spaces === 0 && friends.length === 0 ? (
          <div className="text-center text-sm text-shade pt-4 flex items-center justify-center gap-2">
            Tip: press Ctrl+K anytime to jump anywhere, or pick a chat on the left.
          </div>
        ) : null}
      </div>
    </div>
  );
}
