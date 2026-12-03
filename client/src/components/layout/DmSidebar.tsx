import { useNavigate } from 'react-router';
import { Plus, Users, X } from 'lucide-react';
import { del } from '../../lib/api';
import { cn, plural } from '../../lib/format';
import { dmName, isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal, setMobileNav, toastError } from '../../lib/ui';
import { Avatar } from '../Avatar';
import { Tooltip } from '../ui';

export function GroupIcon({ size = 32 }: { size?: number }) {
  return (
    <span className="rounded-full bg-night-5 text-dust flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <Users size={size * 0.5} />
    </span>
  );
}

export function DmSidebar({ channelId }: { channelId: string | null }) {
  const navigate = useNavigate();
  const me = useStore((s) => s.me);
  const dms = useStore(
    (s) =>
      Object.values(s.channels)
        .filter((c) => (c.type === 'dm' || c.type === 'group_dm') && (!c.hidden || c.id === channelId || (s.readStates[c.id]?.mentionCount ?? 0) > 0))
        .sort((a, b) => {
          const ka = a.lastMessageId ?? a.id;
          const kb = b.lastMessageId ?? b.id;
          return ka.length !== kb.length ? kb.length - ka.length : kb < ka ? -1 : kb > ka ? 1 : 0;
        })
        .map((c) => ({ id: c.id, type: c.type, name: dmName(s, c), count: c.recipientIds?.length ?? 0, other: (c.recipientIds ?? []).find((u) => u !== s.me?.id) ?? null })),
    jsonEq,
  );
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);

  return (
    <>
      <div className="h-12 shrink-0 px-2.5 flex items-center border-b border-black/30">
        <button
          onClick={() => openModal({ type: 'newDm' })}
          className="w-full h-8 px-2.5 rounded-md bg-night-0 text-shade text-sm text-left hover:text-dust"
        >
          Find or start a conversation
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scroll-thin px-2 py-2">
        <button
          onClick={() => {
            setMobileNav(false);
            navigate('/channels/@me');
          }}
          className={cn(
            'w-full h-10 flex items-center gap-3 px-2.5 rounded-md text-[15px]',
            !channelId ? 'bg-night-4 text-regolith' : 'text-dust hover:bg-night-3 hover:text-regolith',
          )}
        >
          <Users size={20} />
          <span className="flex-1 text-left font-medium">Friends</span>
          {pending ? <span className="min-w-5 h-5 px-1.5 rounded-full bg-rose text-white text-[11px] font-semibold flex items-center justify-center">{pending}</span> : null}
        </button>

        <div className="flex items-center justify-between px-2.5 mt-5 mb-1.5">
          <span className="text-[13px] font-medium text-shade">Direct messages</span>
          <Tooltip label="New message">
            <button aria-label="New message" className="text-shade hover:text-regolith" onClick={() => openModal({ type: 'newDm' })}>
              <Plus size={16} />
            </button>
          </Tooltip>
        </div>

        {dms.length === 0 ? (
          <p className="text-sm text-shade px-2.5 py-3">Your conversations show up here. Start one from a friend’s profile or the button above.</p>
        ) : null}

        {dms.map((d) => (
          <DmRow key={d.id} id={d.id} name={d.name} group={d.type === 'group_dm'} members={d.count} otherId={d.other} active={d.id === channelId} meId={me?.id ?? ''} />
        ))}
      </div>
    </>
  );
}

function DmRow({ id, name, group, members, otherId, active }: { id: string; name: string; group: boolean; members: number; otherId: string | null; active: boolean; meId: string }) {
  const navigate = useNavigate();
  const unread = useStore((s) => isUnread(s, id));
  const mentions = useStore((s) => s.readStates[id]?.mentionCount ?? 0);
  const customStatus = useStore((s) => (otherId && !group ? s.users[otherId]?.customStatus : '') || '');
  const inCall = useStore((s) => !!s.calls[id]);
  return (
    <div
      className={cn(
        'group relative h-11 flex items-center gap-3 px-2 rounded-md cursor-pointer',
        active ? 'bg-night-4 text-regolith' : unread ? 'text-regolith hover:bg-night-3' : 'text-dust hover:bg-night-3 hover:text-regolith',
      )}
      onClick={() => {
        setMobileNav(false);
        navigate(`/channels/@me/${id}`);
      }}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && navigate(`/channels/@me/${id}`)}
    >
      {group ? <GroupIcon size={32} /> : <Avatar userId={otherId} size={32} status cutout="var(--color-night-1)" />}
      <div className="flex-1 min-w-0">
        <div className={cn('truncate text-[15px] leading-tight', unread && 'font-medium')}>{name}</div>
        {group ? (
          <div className="text-xs text-shade truncate">{plural(members, 'member')}</div>
        ) : inCall ? (
          <div className="text-xs text-mint truncate">In a call</div>
        ) : customStatus ? (
          <div className="text-xs text-shade truncate">{customStatus}</div>
        ) : null}
      </div>
      {mentions > 0 ? (
        <span className="min-w-5 h-5 px-1.5 rounded-full bg-rose text-white text-[11px] font-semibold flex items-center justify-center">{mentions}</span>
      ) : null}
      <button
        aria-label="Close conversation"
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-shade hover:text-regolith"
        onClick={(e) => {
          e.stopPropagation();
          if (group) {
            openModal({
              type: 'confirm',
              title: `Leave ${name}?`,
              body: 'You won’t get messages from this group anymore unless someone adds you back.',
              confirmLabel: 'Leave group',
              danger: true,
              onConfirm: async () => {
                await del(`/channels/${id}`);
                if (active) navigate('/channels/@me');
              },
            });
          } else {
            del(`/channels/${id}`)
              .then(() => active && navigate('/channels/@me'))
              .catch(toastError);
          }
        }}
      >
        <X size={16} />
      </button>
    </div>
  );
}
