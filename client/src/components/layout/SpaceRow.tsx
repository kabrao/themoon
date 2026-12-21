import { chatDragProps } from '../../lib/tabs';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronDown, Headphones } from 'lucide-react';
import { cn } from '../../lib/format';
import { useGuildPerms } from '../../lib/perms';
import { jsonEq, useStore } from '../../lib/store';
import { useVoice } from '../../voice/voice';
import { Avatar, GuildIcon } from '../Avatar';
import { HeaderActions, ShowChats, VoiceChatToggle } from '../chat/ChannelView';
import { channelMenu, useSpaceMenu } from '../space/spaceMenu';
import { MenuList, Popover, openContextMenu } from '../ui';
import { CountBadge, spaceBadge, spacePath, useFadeEdges } from './bits';
import { convoIds, convoInfo, convoPath } from './convo';

/**
 * Inside a space: a slim row under the tabs with the space (click it for its menu) and all of
 * its topics and rooms, so moving around the space is one click. The open one is the page's title,
 * and its search, pins and side panel sit at the right end, so there's no second bar under it.
 */
export function SpaceRow({ guildId, activeId }: { guildId: string; activeId: string | null }) {
  const ids = useStore((s) => convoIds(s, guildId, activeId), jsonEq);
  const channel = useStore((s) => (activeId ? s.channels[activeId] : null));
  const row = useRef<HTMLDivElement>(null);
  useFadeEdges(row);
  useEffect(() => {
    const box = row.current;
    const el = activeId ? box?.querySelector<HTMLElement>(`[data-topic="${activeId}"]`) : null;
    if (!box || !el) return;
    // Bring the open topic fully into view, clear of the faded edges (--row-fade, see
    // polish-settings.css). Measure against the scroller itself: offsetLeft is measured from
    // .space-row, which also holds the space chip, so it was ~180px off.
    const fade = parseFloat(getComputedStyle(box).getPropertyValue('--row-fade')) || 0;
    const max = box.scrollWidth - box.clientWidth;
    const r = el.getBoundingClientRect();
    const start = r.left - box.getBoundingClientRect().left + box.scrollLeft;
    const end = start + r.width;
    const sl = box.scrollLeft;
    const clearL = sl + (sl > 2 ? fade : 0);
    const clearR = sl + box.clientWidth - (sl < max - 2 ? fade : 0);
    if (start >= clearL && end <= clearR) return;
    // too far left, or too wide to fit between both fades: line its start up just past the left fade
    let to = start < clearL || end - start > box.clientWidth - 2 * fade ? start - fade : end + fade - box.clientWidth;
    if (to <= 2) to = 0;
    if (to >= max - 2) to = max;
    box.scrollLeft = Math.max(0, Math.min(max, to));
  }, [activeId]);
  return (
    <div className="space-row shrink-0 relative z-10">
      <div className={cn('w-full mx-auto flex items-center pl-4 pr-3 md:pl-8 md:pr-6 h-[54px]', channel?.type !== 'voice' && 'chat-col')}>
        <ShowChats />
        <SpaceChip guildId={guildId} />
        <span className="w-px h-5 bg-[var(--line)] mx-2 shrink-0" aria-hidden />
        <div
          ref={row}
          className="topic-scroller min-w-0 flex-1 h-full flex items-center overflow-x-auto scroll-none"
          aria-label="Topics and rooms"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
          }}
        >
          {ids.map((id) => (
            <TopicTab key={id} id={id} active={id === activeId} />
          ))}
        </div>
        {channel ? (
          <div className="shrink-0 pl-3">
            <HeaderActions channel={channel} extra={channel.type === 'voice' ? <VoiceChatToggle /> : null} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function SpaceChip({ guildId }: { guildId: string }) {
  const navigate = useNavigate();
  const g = useStore((s) => s.guilds[guildId]);
  const others = useStore((s) => s.guildOrder.filter((id) => id !== guildId && s.guilds[id]), jsonEq);
  const guilds = useStore((s) => s.guilds);
  const badges = useStore((s) => Object.fromEntries(others.map((id) => [id, spaceBadge(s, id)])), jsonEq);
  const items = useSpaceMenu(guildId);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  if (!g) return null;
  return (
    <>
      <button
        onClick={(e) => setMenu(menu ? null : e.currentTarget.getBoundingClientRect())}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={`${g.name}: space menu`}
        className={cn('press shrink-0 h-[30px] max-sm:h-[28px] flex items-center gap-2 pl-1 pr-2.5 rounded-full bg-white/[0.04] ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.07] text-[13.5px] font-semibold', menu && 'bg-white/[0.08]')}
      >
        <GuildIcon guild={g} size={22} />
        <span className="max-w-[160px] max-sm:max-w-[110px] truncate">{g.name}</span>
        <ChevronDown size={14} className={cn('text-shade transition-transform', menu && 'rotate-180')} />
      </button>
      {menu ? (
        <Popover anchor={menu} onClose={() => setMenu(null)} align="start">
          {/* one menu: the space's own items, then a short list of your other spaces under a line */}
          <div className="space-menu w-[260px] rounded-[16px] glass p-1.5">
            <MenuList items={items} onClose={() => setMenu(null)} />
            {others.length ? (
              <div role="group" aria-label="Your other spaces">
                <div className="h-px bg-white/6 my-1 mx-1" />
                <p className="px-2.5 pt-1.5 pb-1 text-[12px] font-medium text-shade select-none">Your other spaces</p>
                {others.map((id) => (
                  <button
                    key={id}
                    onClick={() => {
                      setMenu(null);
                      navigate(spacePath(id));
                    }}
                    className="w-full flex items-center gap-2.5 h-9 px-2 rounded-lg text-left text-sm text-dust hover:bg-white/[0.07] hover:text-regolith"
                  >
                    <GuildIcon guild={guilds[id]} size={22} />
                    <span className="truncate flex-1">{guilds[id].name}</span>
                    {badges[id]?.mentions ? <CountBadge count={badges[id].mentions} /> : badges[id]?.unread ? <span className="w-1.5 h-1.5 rounded-full bg-gold" aria-label="New messages" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </Popover>
      ) : null}
    </>
  );
}

function TopicTab({ id, active }: { id: string; active: boolean }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  const channel = useStore((s) => s.channels[id]);
  const perms = useGuildPerms(info?.guild?.id);
  const inThis = useVoice((s) => s.channelId === id && s.status !== 'idle');
  if (!info || !channel) return null;
  const isRoom = info.type === 'voice';
  const lit = !active && (info.unread || info.mentions > 0);
  return (
    <button
      data-topic={id}
      // a room opens its page; only the page's own Join joins
      onClick={() => navigate(convoPath(info))}
      onContextMenu={(e) => {
        const items = channelMenu(channel, perms, info.unread);
        // open it just under the tab, so it doesn't cover the tab you clicked
        const r = e.currentTarget.getBoundingClientRect();
        if (items.length) openContextMenu({ clientX: r.left, clientY: r.bottom + 4, preventDefault: () => e.preventDefault() }, items);
      }}
      aria-current={active ? 'page' : undefined}
      aria-label={`${info.name}${isRoom ? `, room, ${info.voice.length} here` : ''}${info.mentions ? `, ${info.mentions} for you` : lit ? ', new messages' : ''}`}
      className={cn('topic-tab press', active && 'is-active', lit && 'is-lit')}
      {...chatDragProps(convoPath(info))}
    >
      {isRoom && info.voice.length ? (
        <span className={cn('flex items-center gap-1.5 h-[26px] pl-1 pr-2.5 rounded-full bg-mint/[0.08] ring-1 ring-inset', inThis ? 'ring-mint/60' : 'ring-mint/25')}>
          <span className="flex -space-x-1.5">
            {info.voice.slice(0, 3).map((u) => (
              <Avatar key={u} userId={u} size={18} className="ring-2 ring-night-2" />
            ))}
          </span>
          <span className="text-regolith">{info.name}</span>
          <span className="text-mint font-semibold tabular-nums">{info.voice.length}</span>
        </span>
      ) : (
        <>
          {isRoom ? <Headphones size={14} className="text-shade" /> : null}
          <span>{info.name}</span>
          {info.mentions && !active ? <CountBadge count={info.mentions} /> : lit ? <span className="w-1.5 h-1.5 rounded-full bg-gold shadow-[0_0_6px_rgb(var(--gold-rgb)/0.8)]" aria-hidden /> : null}
        </>
      )}
    </button>
  );
}
