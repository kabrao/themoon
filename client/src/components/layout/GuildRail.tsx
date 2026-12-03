import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '../../lib/format';
import { moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { dmName, isUnread, useStore, type State } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { Avatar, GuildIcon, MoonMark } from '../Avatar';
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

function MentionBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -bottom-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-rose text-white text-[11px] font-semibold flex items-center justify-center border-[3px] border-night-0">
      {count > 99 ? '99+' : count}
    </span>
  );
}

function RailItem({ active, unread, label, onClick, children, mentions = 0 }: { active: boolean; unread?: boolean; label: string; onClick: () => void; children: React.ReactNode; mentions?: number }) {
  return (
    <div className="relative flex justify-center w-full">
      {unread && !active ? <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-2 rounded-r-full bg-regolith" /> : null}
      <Tooltip label={label} side="right">
        <button
          onClick={onClick}
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'relative rounded-full transition-shadow duration-150',
            active ? 'shadow-[0_0_0_2px_var(--color-night-0),0_0_0_4px_var(--color-moon)]' : 'hover:shadow-[0_0_0_2px_var(--color-night-0),0_0_0_4px_var(--color-night-5)]',
          )}
        >
          {children}
          <MentionBadge count={mentions} />
        </button>
      </Tooltip>
    </div>
  );
}

export function GuildRail({ activeGuildId }: { activeGuildId: string | null }) {
  const navigate = useNavigate();
  const guildOrder = useStore((s) => s.guildOrder);
  const guilds = useStore((s) => s.guilds);
  const badges = useStore((s) => Object.fromEntries(s.guildOrder.map((id) => [id, guildBadge(s, id)])), shallowBadges);
  const unreadDms = useStore(
    (s) =>
      Object.values(s.channels)
        .filter((c) => (c.type === 'dm' || c.type === 'group_dm') && (s.readStates[c.id]?.mentionCount ?? 0) > 0)
        .sort((a, b) => ((a.lastMessageId ?? '') < (b.lastMessageId ?? '') ? 1 : -1))
        .slice(0, 5)
        .map((c) => ({ id: c.id, name: dmName(s, c), other: (c.recipientIds ?? []).find((u) => u !== s.me?.id) ?? null, count: s.readStates[c.id]?.mentionCount ?? 0 })),
    shallowDms,
  );
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  const phase = moonPhase();

  return (
    <nav aria-label="Servers" className="w-[72px] h-full shrink-0 bg-night-0 flex flex-col items-center gap-2 py-3 overflow-y-auto scroll-none">
      <RailItem
        active={!activeGuildId}
        label={`Home. Tonight: ${moonPhaseName(phase).toLowerCase()}, ${Math.round(moonIllumination(phase) * 100)}% lit`}
        onClick={() => navigate('/channels/@me')}
        mentions={pending}
      >
        <span className="w-12 h-12 rounded-full bg-night-2 flex items-center justify-center">
          <MoonMark size={34} />
        </span>
      </RailItem>

      {unreadDms.map((d) => (
        <RailItem key={d.id} active={false} label={d.name} onClick={() => navigate(`/channels/@me/${d.id}`)} mentions={d.count}>
          <Avatar userId={d.other} size={48} />
        </RailItem>
      ))}

      <div className="w-8 h-0.5 rounded-full bg-night-4 my-1 shrink-0" />

      {guildOrder.map((id) => {
        const g = guilds[id];
        if (!g) return null;
        const b = badges[id] ?? { unread: false, mentions: 0 };
        return (
          <RailItem
            key={id}
            active={activeGuildId === id}
            unread={b.unread}
            mentions={b.mentions}
            label={g.name}
            onClick={() => {
              const last = localStorage.getItem(lastChannelKey(id));
              navigate(last ? `/channels/${id}/${last}` : `/channels/${id}`);
            }}
          >
            <GuildIcon guild={g} size={48} />
          </RailItem>
        );
      })}

      <Tooltip label="Create or join a server" side="right">
        <button
          onClick={() => openModal({ type: 'createGuild' })}
          aria-label="Create or join a server"
          className="w-12 h-12 shrink-0 rounded-full bg-night-2 text-mint flex items-center justify-center hover:bg-mint hover:text-ink transition-colors"
        >
          <Plus size={24} />
        </button>
      </Tooltip>
    </nav>
  );
}

function shallowBadges(a: Record<string, { unread: boolean; mentions: number }>, b: Record<string, { unread: boolean; mentions: number }>) {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => b[k] && a[k].unread === b[k].unread && a[k].mentions === b[k].mentions);
}

function shallowDms(a: { id: string; count: number; name: string }[], b: { id: string; count: number; name: string }[]) {
  return a.length === b.length && a.every((x, i) => x.id === b[i].id && x.count === b[i].count && x.name === b[i].name);
}
