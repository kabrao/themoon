import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { dmName, isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { Avatar } from '../Avatar';
import { CountBadge, GroupIcon } from '../layout/bits';
import { Tooltip } from '../ui';

/** Across the top of a chat: the people you talk to, so switching is one tap. */
export function ChatsStrip({ activeId }: { activeId: string }) {
  const navigate = useNavigate();
  const list = useStore(
    (s) =>
      Object.values(s.channels)
        .filter((c) => (c.type === 'dm' || c.type === 'group_dm') && (!c.hidden || c.id === activeId || (s.readStates[c.id]?.mentionCount ?? 0) > 0))
        .sort((a, b) => {
          const ka = a.lastMessageId ?? a.id;
          const kb = b.lastMessageId ?? b.id;
          return ka.length !== kb.length ? kb.length - ka.length : kb < ka ? -1 : kb > ka ? 1 : 0;
        })
        .slice(0, 30)
        .map((c) => ({
          id: c.id,
          group: c.type === 'group_dm',
          name: dmName(s, c),
          other: (c.recipientIds ?? []).find((u) => u !== s.me?.id) ?? null,
          unread: isUnread(s, c.id),
          mentions: s.readStates[c.id]?.mentionCount ?? 0,
          call: !!s.calls[c.id],
        })),
    jsonEq,
  );
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current?.querySelector(`[data-chat="${activeId}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  }, [activeId]);

  return (
    <div
      ref={row}
      className="shrink-0 flex items-start gap-1 px-3 sm:px-5 pt-3 pb-2 overflow-x-auto scroll-none border-b border-white/[0.05]"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
      aria-label="Your chats"
    >
      <Tooltip label="New chat">
        <button
          onClick={() => openModal({ type: 'newDm' })}
          aria-label="New chat"
          className="press shrink-0 w-[64px] flex flex-col items-center gap-1 text-shade hover:text-moon"
        >
          <span className="w-12 h-12 rounded-full border border-dashed border-current flex items-center justify-center">
            <Plus size={20} />
          </span>
          <span className="text-[11px]">New</span>
        </button>
      </Tooltip>
      {list.map((c) => {
        const active = c.id === activeId;
        return (
          <button
            key={c.id}
            data-chat={c.id}
            onClick={() => navigate(`/channels/@me/${c.id}`)}
            aria-current={active ? 'page' : undefined}
            className="press shrink-0 w-[64px] flex flex-col items-center gap-1 group"
          >
            <span
              className={cn(
                'relative rounded-full p-[3px] transition-[background,box-shadow] duration-300',
                active ? 'bg-moon shadow-[0_0_18px_-2px_rgb(241_220_167/0.6)]' : c.unread ? 'bg-gradient-to-br from-moon to-lilac' : 'bg-white/[0.06] group-hover:bg-white/15',
              )}
            >
              <span className="block rounded-full bg-night-2 p-[2px]">
                {c.group ? <GroupIcon size={40} /> : <Avatar userId={c.other} size={40} />}
              </span>
              <CountBadge count={c.mentions} className="absolute -top-1 -right-1 border-2 border-night-2" />
              {c.call ? <span className="absolute -bottom-0.5 right-0 w-3.5 h-3.5 rounded-full bg-mint ring-2 ring-night-2" aria-label="In a call" /> : null}
            </span>
            <span className={cn('text-[11px] truncate max-w-full', active ? 'text-moon font-medium' : c.unread ? 'text-regolith' : 'text-shade')}>{c.name}</span>
          </button>
        );
      })}
    </div>
  );
}
