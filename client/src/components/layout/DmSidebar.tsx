import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { MessageSquarePlus, Users, X } from 'lucide-react';
import { del } from '../../lib/api';
import { cn, plural } from '../../lib/format';
import { useGlide } from '../../lib/glide';
import { moonIllumination, moonPhase, moonPhaseName } from '../../lib/moon';
import { dmName, isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal, setMobileNav, toastError } from '../../lib/ui';
import { Avatar } from '../Avatar';
import { CountBadge } from './GuildRail';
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

  const listRef = useRef<HTMLDivElement>(null);
  const glide = useGlide(listRef, channelId ?? '@friends');
  const phase = moonPhase();

  return (
    <>
      <div className="px-5 pt-3 pb-1 shrink-0 flex items-end gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-semibold tracking-tight leading-tight">Home</h2>
          <p className="text-xs text-shade truncate">
            Tonight: {moonPhaseName(phase).toLowerCase()}, {Math.round(moonIllumination(phase) * 100)}% lit
          </p>
        </div>
        <Tooltip label="New message">
          <button
            aria-label="New message"
            className="press w-8 h-8 rounded-lg flex items-center justify-center text-dust hover:text-regolith hover:bg-white/[0.05]"
            onClick={() => openModal({ type: 'newDm' })}
          >
            <MessageSquarePlus size={18} />
          </button>
        </Tooltip>
      </div>
      <div ref={listRef} className="relative flex-1 overflow-y-auto scroll-thin px-2 py-2">
        {glide ? <span style={glide} className="rounded-xl bg-white/[0.075] ring-1 ring-white/[0.06]" aria-hidden /> : null}
        <button
          data-glide="@friends"
          onClick={() => {
            setMobileNav(false);
            navigate('/channels/@me');
          }}
          className={cn(
            'press relative w-full h-11 flex items-center gap-3 px-2.5 rounded-xl text-[15px]',
            !channelId ? 'text-regolith' : 'text-dust hover:bg-white/[0.035] hover:text-regolith',
          )}
        >
          <span className={cn('w-8 h-8 rounded-full flex items-center justify-center', !channelId ? 'bg-moon text-ink' : 'bg-night-4')}>
            <Users size={17} />
          </span>
          <span className="flex-1 text-left font-medium">Friends</span>
          <CountBadge count={pending} />
        </button>

        <div className="px-2.5 mt-4 mb-1.5 text-[12.5px] font-medium text-shade">Conversations</div>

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
      data-glide={id}
      className={cn(
        'press group relative h-12 flex items-center gap-3 px-2 rounded-xl cursor-pointer',
        active ? 'text-regolith' : unread ? 'text-regolith hover:bg-white/[0.035]' : 'text-dust hover:bg-white/[0.035] hover:text-regolith',
      )}
      onClick={() => {
        setMobileNav(false);
        navigate(`/channels/@me/${id}`);
      }}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && navigate(`/channels/@me/${id}`)}
    >
      {unread && !active ? <span className="absolute -left-1 top-1/2 -translate-y-1/2 w-1 h-3 rounded-full bg-moon" /> : null}
      {group ? <GroupIcon size={34} /> : <Avatar userId={otherId} size={34} status cutout="var(--color-night-1)" />}
      <div className="flex-1 min-w-0">
        <div className={cn('truncate text-[15px] leading-tight', unread && 'font-medium')}>{name}</div>
        {group ? (
          <div className="text-xs text-shade truncate">{plural(members, 'member')}</div>
        ) : inCall ? (
          <div className="text-xs text-mint truncate flex items-center gap-1.5">
            <span className="wave flex items-end gap-px h-2.5" aria-hidden>
              <span className="w-0.5 h-full bg-mint rounded-full" />
              <span className="w-0.5 h-full bg-mint rounded-full" />
              <span className="w-0.5 h-full bg-mint rounded-full" />
            </span>
            In a call
          </div>
        ) : customStatus ? (
          <div className="text-xs text-shade truncate">{customStatus}</div>
        ) : null}
      </div>
      <CountBadge count={mentions} />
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
