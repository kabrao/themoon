import { useNavigate } from 'react-router';
import { MessageCircle, Plus, Users } from 'lucide-react';
import { cn } from '../../lib/format';
import { isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal, openSheet, setLens } from '../../lib/ui';
import { GuildIcon, MoonMark } from '../Avatar';
import { Tooltip } from '../ui';
import { CountBadge, dmMentions, spaceBadge, spacePath } from './bits';

/**
 * The rail: the far-left column of places. The moon is home, then your chats, then each space.
 * The place you're in sits in a lit "socket" with the moon's glow behind it.
 */
export function Rail({ lens, className }: { lens: string; className?: string }) {
  const navigate = useNavigate();
  const ids = useStore((s) => s.guildOrder);
  const chats = useStore(dmMentions);
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
    const dmUnread = useStore((s) => Object.values(s.channels).some((c) => (c.type === 'dm' || c.type === 'group_dm') && !c.hidden && isUnread(s, c.id)));
  return (
    <nav aria-label="Places" className={cn('w-[72px] shrink-0 flex flex-col items-center gap-2 py-3 bg-night-0', className)}>
      <RailItem
        label="Home"
        active={lens === 'all'}
        onClick={() => {
          setLens('all');
          navigate('/channels/@me');
        }}
      >
        <MoonMark size={30} glow phase={0.3} />
      </RailItem>
      <RailItem
        label="Chats"
        active={lens === 'chats'}
        badge={chats}
        dot={dmUnread}
        onClick={() => {
          setLens('chats');
        }}
      >
        <MessageCircle size={21} />
      </RailItem>
      <span className="w-8 h-px bg-white/[0.08] my-1" aria-hidden />
      <div className="flex-1 min-h-0 w-full flex flex-col items-center gap-2 overflow-y-auto scroll-none pb-2">
        {ids.map((id) => (
          <SpaceItem
            key={id}
            id={id}
            active={lens === id}
            onClick={() => {
              setLens(id);
              navigate(spacePath(id));
            }}
          />
        ))}
        <RailItem label="Start or join a space" onClick={() => openModal({ type: 'createGuild' })} dashed>
          <Plus size={20} />
        </RailItem>
      </div>
      <RailItem label="Friends" badge={pending} onClick={() => openSheet({ type: 'friends' })}>
        <Users size={20} />
      </RailItem>
    </nav>
  );
}

function RailItem({
  label,
  active,
  badge = 0,
  dot,
  dashed,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  badge?: number;
  dot?: boolean;
  dashed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={label} side="right">
      <button
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        onClick={onClick}
        className={cn(
          'rail-item press group relative w-12 h-12 flex items-center justify-center shrink-0',
          active ? 'rail-active text-regolith' : dashed ? 'text-shade hover:text-moon' : 'text-dust hover:text-regolith',
        )}
      >
        <span
          className={cn(
            'absolute inset-0 rounded-[16px] transition-all duration-200 ease-[var(--ease-glide)]',
            active
              ? 'bg-night-3 ring-1 ring-moon/40 shadow-[0_0_24px_-4px_rgb(var(--accent-rgb)/0.45),inset_0_1px_0_rgb(255_255_255/0.06)]'
              : dashed
                ? 'border border-dashed border-white/15 group-hover:border-moon/50'
                : 'bg-white/[0.04] group-hover:bg-white/[0.08] group-hover:rounded-[14px]',
          )}
          aria-hidden
        />
        <span className="relative">{children}</span>
        {badge ? <CountBadge count={badge} className="absolute -top-1 -right-1 ring-[3px] ring-night-0" /> : dot && !active ? <span className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-moon ring-[3px] ring-night-0" /> : null}
      </button>
    </Tooltip>
  );
}

function SpaceItem({ id, active, onClick }: { id: string; active: boolean; onClick: () => void }) {
  const g = useStore((s) => s.guilds[id]);
  const badge = useStore((s) => spaceBadge(s, id), jsonEq);
  if (!g) return null;
  return (
    <Tooltip label={g.name} side="right">
      <button aria-label={g.name} aria-current={active ? 'page' : undefined} onClick={onClick} className="press group relative w-12 h-12 shrink-0">
        <span
          className={cn(
            'absolute -inset-[3px] rounded-[19px] transition-all duration-200',
            active ? 'ring-2 ring-moon shadow-[0_0_22px_-2px_rgb(var(--accent-rgb)/0.5)]' : 'ring-0 group-hover:ring-2 group-hover:ring-white/15',
          )}
          aria-hidden
        />
        <GuildIcon guild={g} size={48} className={cn('!rounded-[16px] transition-[border-radius] duration-200', !active && 'group-hover:!rounded-[13px]')} />
        {badge.mentions ? (
          <CountBadge count={badge.mentions} className="absolute -top-1 -right-1 ring-[3px] ring-night-0" />
        ) : badge.unread && !active ? (
          <span className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-moon ring-[3px] ring-night-0" />
        ) : null}
      </button>
    </Tooltip>
  );
}
