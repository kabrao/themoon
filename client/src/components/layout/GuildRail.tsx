import { useRef } from 'react';
import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '../../lib/format';
import { useGlide } from '../../lib/glide';
import { moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { isUnread, useStore, type State } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { GuildIcon, MoonMark } from '../Avatar';
import { Tooltip } from '../ui';
import { lastChannelKey } from './AppShell';

function guildBadge(s: State, guildId: string): { unread: boolean; mentions: number } {
  let unread = false;
  let mentions = 0;
  for (const c of Object.values(s.channels)) {
    if (c.guildId !== guildId || c.type === 'category') continue;
    if (isUnread(s, c.id) && c.type === 'text') unread = true;
    mentions += s.readStates[c.id]?.mentionCount ?? 0;
  }
  return { unread, mentions };
}

export function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'pop-in min-w-[18px] h-[18px] px-1 rounded-full bg-rose text-white text-[10.5px] font-semibold flex items-center justify-center tabular-nums',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function OrbitTile({
  glideKey,
  active,
  unread,
  label,
  onClick,
  children,
  mentions = 0,
}: {
  glideKey: string;
  active: boolean;
  unread?: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  mentions?: number;
}) {
  return (
    <Tooltip label={label} side="bottom">
      <button
        data-glide={glideKey}
        onClick={onClick}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        className={cn('press relative shrink-0 w-12 h-12 rounded-2xl flex items-center justify-center', !active && 'hover:bg-white/[0.05]')}
      >
        <span className={cn('transition-transform duration-300 ease-[var(--ease-spring)]', active ? 'scale-100' : 'scale-[0.9] hover:scale-100')}>{children}</span>
        <CountBadge count={mentions} className="absolute -top-0.5 -right-0.5 border-2 border-night-1" />
        {unread && !active && !mentions ? <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-moon" /> : null}
      </button>
    </Tooltip>
  );
}

/** The row of places at the top of the sidebar: Home (tonight's moon) and every server. */
export function GuildRail({ activeGuildId }: { activeGuildId: string | null }) {
  const navigate = useNavigate();
  const guildOrder = useStore((s) => s.guildOrder);
  const guilds = useStore((s) => s.guilds);
  const badges = useStore((s) => Object.fromEntries(s.guildOrder.map((id) => [id, guildBadge(s, id)])), shallowBadges);
  const homeCount = useStore(
    (s) =>
      Object.values(s.relationships).filter((r) => r.type === 'incoming').length +
      Object.values(s.channels)
        .filter((c) => c.type === 'dm' || c.type === 'group_dm')
        .reduce((n, c) => n + (s.readStates[c.id]?.mentionCount ?? 0), 0),
  );
  const phase = moonPhase();
  const row = useRef<HTMLDivElement>(null);
  const glide = useGlide(row, activeGuildId ?? '@home');

  return (
    <nav aria-label="Places" className="shrink-0 px-2 pt-2">
      <div
        ref={row}
        className="relative flex items-center gap-1 overflow-x-auto scroll-none py-1 px-0.5"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {glide ? <span style={glide} className="rounded-2xl bg-moon/[0.13] ring-1 ring-moon/35 shadow-[0_0_24px_-6px_rgb(241_220_167/0.5)]" aria-hidden /> : null}
        <OrbitTile
          glideKey="@home"
          active={!activeGuildId}
          label={`Home. Tonight: ${moonPhaseName(phase).toLowerCase()}, ${Math.round(moonIllumination(phase) * 100)}% lit`}
          onClick={() => navigate('/channels/@me')}
          mentions={homeCount}
        >
          <MoonMark size={30} glow={!activeGuildId} />
        </OrbitTile>

        <span className="w-px h-7 bg-white/10 mx-1 shrink-0" aria-hidden />

        {guildOrder.map((id) => {
          const g = guilds[id];
          if (!g) return null;
          const b = badges[id] ?? { unread: false, mentions: 0 };
          return (
            <OrbitTile
              key={id}
              glideKey={id}
              active={activeGuildId === id}
              unread={b.unread}
              mentions={b.mentions}
              label={g.name}
              onClick={() => {
                const last = localStorage.getItem(lastChannelKey(id));
                navigate(last ? `/channels/${id}/${last}` : `/channels/${id}`);
              }}
            >
              <GuildIcon guild={g} size={38} className="!rounded-xl" />
            </OrbitTile>
          );
        })}

        <Tooltip label="Create or join a server" side="bottom">
          <button
            onClick={() => openModal({ type: 'createGuild' })}
            aria-label="Create or join a server"
            className="press shrink-0 w-12 h-12 rounded-2xl flex items-center justify-center text-shade hover:text-mint hover:bg-mint/10"
          >
            <span className="w-[38px] h-[38px] rounded-xl border border-dashed border-current flex items-center justify-center">
              <Plus size={20} />
            </span>
          </button>
        </Tooltip>
      </div>
    </nav>
  );
}

function shallowBadges(a: Record<string, { unread: boolean; mentions: number }>, b: Record<string, { unread: boolean; mentions: number }>) {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => b[k] && a[k].unread === b[k].unread && a[k].mentions === b[k].mentions);
}
