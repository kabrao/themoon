import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Headphones, MessageSquarePlus, Plus, Search, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { jsonEq, useStore } from '../../lib/store';
import { closeTab, useTabs } from '../../lib/tabs';
import { openModal, openSwitcher } from '../../lib/ui';
import { Avatar, GuildIcon, MoonMark } from '../Avatar';
import { MenuList, Popover, Tooltip } from '../ui';
import { CountBadge, GroupIcon, PlanetDot, useFadeEdges } from './bits';
import { convoInfo, convoPath, type ConvoInfo } from './convo';

/**
 * The top left, like a browser's tabs: home ("Tonight") is pinned first, then every chat, topic
 * and room you have open. Opening a chat adds its tab; the × closes it.
 */
export function TabStrip({ activeId }: { activeId: string | null }) {
  const navigate = useNavigate();
  const raw = useTabs((s) => s.ids);
  const ids = useStore((s) => raw.filter((id) => !!s.channels[id]), jsonEq);
  const bar = useRef<HTMLDivElement>(null);
  const [plus, setPlus] = useState<DOMRect | null>(null);
  useFadeEdges(bar);

  // keep the open tab in view
  useEffect(() => {
    const el = activeId ? bar.current?.querySelector<HTMLElement>(`[data-tab="${activeId}"]`) : null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId, ids.length]);

  const close = (id: string) => {
    const next = closeTab(id);
    if (id !== activeId) return;
    const s = useStore.getState();
    const info = next ? convoInfo(s, next) : null;
    navigate(info ? convoPath(info) : '/channels/@me');
  };

  return (
    <nav className="tab-strip min-w-0 flex" aria-label="Open chats">
      <button
        onClick={() => navigate('/channels/@me')}
        aria-current={activeId === null ? 'page' : undefined}
        aria-label="Tonight, your home"
        className={cn('tab-item is-home press shrink-0', activeId === null && 'is-active')}
      >
        {activeId === null ? <TabFeet /> : null}
        {/* one moon on screen: home already has the big one by the greeting */}
        {activeId !== null ? <MoonMark size={22} glow /> : null}
        <span className={cn('font-display text-[19px] leading-none', activeId !== null && 'max-sm:hidden')}>Tonight</span>
      </button>
      <div
        ref={bar}
        className="tab-scroller min-w-0 flex overflow-x-auto overflow-y-hidden scroll-none"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {ids.map((id) => (
          <Tab key={id} id={id} active={id === activeId} onClose={() => close(id)} />
        ))}
      </div>
      <Tooltip label="Open a chat" side="bottom">
        <button
          onClick={(e) => setPlus(plus ? null : e.currentTarget.getBoundingClientRect())}
          aria-label="Open a chat"
          aria-haspopup="menu"
          className="press shrink-0 self-center ml-2 w-8 h-8 rounded-full text-dust hover:text-regolith hover:bg-white/[0.07] flex items-center justify-center"
        >
          <Plus size={17} />
        </button>
      </Tooltip>
      {plus ? (
        <Popover anchor={plus} onClose={() => setPlus(null)} align="start">
          <MenuList
            onClose={() => setPlus(null)}
            items={[
              { label: 'Find a chat, topic or friend', icon: <Search size={16} />, hint: 'Ctrl K', onClick: () => openSwitcher() },
              { label: 'New chat', icon: <MessageSquarePlus size={16} />, onClick: () => openModal({ type: 'newDm' }) },
              { separator: true },
              { label: 'Start or join a space', icon: <Plus size={16} />, onClick: () => openModal({ type: 'createGuild' }) },
            ]}
          />
        </Popover>
      ) : null}
    </nav>
  );
}

function Tab({ id, active, onClose }: { id: string; active: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  const lit = !active && (info.unread || info.mentions > 0);
  return (
    <div
      data-tab={id}
      className={cn('tab-item group', active && 'is-active', lit && 'is-lit')}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      {active ? <TabFeet /> : null}
      <button
        onClick={() => navigate(convoPath(info))}
        aria-current={active ? 'page' : undefined}
        aria-label={`${info.name}${info.guild ? `, ${info.guild.name}` : ''}${info.type === 'voice' && info.voice.length ? `, ${info.voice.length} here` : ''}${info.mentions ? `, ${info.mentions} for you` : info.unread ? ', new messages' : ''}`}
        title={info.guild ? `${info.name} in ${info.guild.name}` : info.name}
        className="tab-main press"
      >
        <TabIcon info={info} />
        <span className="truncate min-w-0">
          {info.name}
          {info.guild && info.type !== 'voice' ? <span className="tab-sub"> {info.guild.name}</span> : null}
        </span>
        {info.type === 'voice' && info.voice.length ? (
          <span className="shrink-0 text-mint text-[12.5px] font-semibold tabular-nums" aria-hidden>
            {info.voice.length}
          </span>
        ) : null}
        {info.mentions && !active ? <CountBadge count={info.mentions} className="shrink-0" /> : lit ? <span className="tab-dot" aria-hidden /> : null}
      </button>
      <button onClick={onClose} aria-label={`Close ${info.name}`} className="tab-close">
        <X size={13} strokeWidth={2.4} />
      </button>
    </div>
  );
}

/** A small circle: a friend's face, a group, the space a topic is in, or a room. */
function TabIcon({ info }: { info: ConvoInfo }) {
  if (info.type === 'dm') return <Avatar userId={info.other} size={20} />;
  if (info.type === 'group_dm') return <GroupIcon size={20} />;
  if (info.type === 'voice')
    return info.voice.length ? (
      <PlanetDot id={info.id} size={20} />
    ) : (
      <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 bg-night-4 text-dust">
        <Headphones size={11} />
      </span>
    );
  return info.guild ? <GuildIcon guild={info.guild} size={20} /> : null;
}

/** The little curves where the open tab melts into the page under it. */
function TabFeet() {
  return (
    <>
      <span className="tab-foot is-l" aria-hidden />
      <span className="tab-foot is-r" aria-hidden />
    </>
  );
}
