import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Headphones, Plus, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { jsonEq, useStore } from '../../lib/store';
import { CHAT_DRAG, HOME, TAB_DRAG, activateTab, closeTab, dropChatTab, goTonight, moveTab, openNewTab, tabChannel, useChatDrag, useTabs, type Tab as TabT } from '../../lib/tabs';
import { Avatar, GuildIcon, MoonMark } from '../Avatar';
import { Tooltip } from '../ui';
import { CountBadge, GroupIcon, RoomDot, useFadeEdges } from './bits';
import { convoInfo, convoPath, type ConvoInfo } from './convo';
import { TabListPanel } from './PhoneHead';
import { openChatBoard } from '../chat/ChatBoard';

const rectOf = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};

/** Where a tab's path really goes: a chat's own address (with its space), or home. */
export function tabTarget(path: string | null): string | null {
  if (!path) return null;
  const id = tabChannel(path);
  if (!id) return path;
  const info = convoInfo(useStore.getState(), id);
  return info ? convoPath(info) : HOME;
}

/**
 * The top left: a locked "Tonight" button that always takes you home (it can't be closed or
 * moved), then your tabs, like a browser's. Each tab remembers where it is; going somewhere moves
 * the open tab there. "+" opens a new tab on home, the × (or a middle click) closes one. Drag a
 * chat from anywhere onto the row (or the +) to give it a tab; drag tabs to put them in order.
 */
export function TabStrip() {
  const navigate = useNavigate();
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);
  const bar = useRef<HTMLDivElement>(null);
  useFadeEdges(bar);
  // phones: the tab count opens the list of tabs, each with its own close button
  const [list, setList] = useState<{ anchor: { left: number; top: number; right: number; bottom: number }; keyboard: boolean } | null>(null);
  const closeList = useCallback(() => setList(null), []);
  // the big moon is on screen on home, so no tab shows a small one then
  const { pathname } = useLocation();
  const onHome = !tabChannel(pathname);
  const onTonight = active === null;
  // dragging a chat (or a tab) over the row: where it would land
  const chatDrag = useChatDrag((s) => s.on);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const indexAt = (x: number) => {
    const items = Array.from(bar.current?.querySelectorAll<HTMLElement>('[data-tab]') ?? []);
    const i = items.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return x < r.left + r.width / 2;
    });
    return i < 0 ? items.length : i;
  };
  const dragKind = (e: React.DragEvent) => (e.dataTransfer.types.includes(CHAT_DRAG) ? 'chat' : e.dataTransfer.types.includes(TAB_DRAG) ? 'tab' : null);
  const onDragOver = (e: React.DragEvent) => {
    const kind = dragKind(e);
    if (!kind) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = kind === 'chat' ? 'copy' : 'move';
    const i = indexAt(e.clientX);
    if (i !== dropAt) setDropAt(i);
  };
  const onDrop = (e: React.DragEvent, at?: number) => {
    const kind = dragKind(e);
    if (!kind) return;
    e.preventDefault();
    const i = at ?? indexAt(e.clientX);
    setDropAt(null);
    useChatDrag.setState({ on: false });
    if (kind === 'chat') {
      const path = e.dataTransfer.getData(CHAT_DRAG);
      if (path.startsWith('/channels/')) go(dropChatTab(path, i));
    } else {
      const id = e.dataTransfer.getData(TAB_DRAG);
      const from = tabs.findIndex((t) => t.id === id);
      if (from >= 0) moveTab(id, i > from ? i - 1 : i);
    }
  };
  useEffect(() => {
    if (!chatDrag) setDropAt(null);
  }, [chatDrag]);

  // tabs shrink before they scroll: a tab narrower than ~92px shows only its picture (name in the tooltip)
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) (e.target as HTMLElement).toggleAttribute('data-narrow', e.contentRect.width < 92);
    });
    for (const t of el.children) ro.observe(t);
    return () => ro.disconnect();
  }, [tabs]);

  // keep the open tab in view
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-tab="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, tabs.length]);

  const go = (path: string | null) => {
    const to = tabTarget(path);
    if (to) navigate(to);
  };

  return (
    <nav
      className={cn('tab-strip min-w-0 flex', chatDrag && 'is-drop-ready')}
      aria-label="Tabs"
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null);
      }}
      onDrop={(e) => onDrop(e)}
    >
      <div className={cn('tab-item tab-tonight is-home shrink-0', onTonight && 'is-active', !onHome && 'has-moon')}>
        {onTonight ? <TabFeet /> : null}
        <button onClick={() => go(goTonight())} aria-label="Tonight, your home" aria-current={onTonight ? 'page' : undefined} title="Tonight" className="tab-main press">
          {/* one moon on screen: on home the big one by the greeting is enough */}
          {onHome ? null : <MoonMark size={20} glow />}
          <span className="font-display text-[18px] md:text-[20px] leading-[1.3] truncate">Tonight</span>
        </button>
      </div>
      <div
        ref={bar}
        role="tablist"
        className="tab-scroller min-w-0 flex overflow-x-auto overflow-y-hidden scroll-none"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {tabs.map((t, i) => (
          <Fragment key={t.id}>
            {dropAt === i ? <span className="tab-drop-mark" aria-hidden /> : null}
            <Tab tab={t} active={t.id === active} onOpen={() => go(activateTab(t.id))} onClose={() => go(closeTab(t.id))} />
          </Fragment>
        ))}
        {dropAt !== null && dropAt >= tabs.length ? <span className="tab-drop-mark" aria-hidden /> : null}
        {chatDrag && !tabs.length && dropAt === null ? <span className="tab-drop-hint">Drop here for a new tab</span> : null}
      </div>
      {/* phones: only the open tab shows, and this count opens the rest, like a phone browser */}
      {tabs.length ? (
        <button
          className="tab-count press shrink-0 self-center"
          aria-label={`All tabs, ${tabs.length} open`}
          aria-haspopup="dialog"
          aria-expanded={!!list}
          onClick={(e) => setList(list ? null : { anchor: rectOf(e.currentTarget), keyboard: e.detail === 0 })}
        >
          <span className="tab-count-box tabular-nums">{tabs.length}</span>
        </button>
      ) : null}
      {list ? <TabListPanel anchor={list.anchor} keyboard={list.keyboard} onClose={closeList} /> : null}
      <Tooltip label="New tab (Ctrl T)" side="bottom">
        <button
          onClick={() => go(openNewTab())}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(CHAT_DRAG)) return;
            e.preventDefault();
            e.stopPropagation();
            setDropAt(tabs.length);
          }}
          onDrop={(e) => {
            e.stopPropagation();
            onDrop(e, tabs.length);
          }}
          aria-label="New tab"
          className="tab-new press shrink-0 self-center ml-1 w-8 h-8 rounded-full text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center justify-center"
        >
          <Plus size={17} />
        </button>
      </Tooltip>
    </nav>
  );
}

function Tab({ tab, active, onOpen, onClose }: { tab: TabT; active: boolean; onOpen: () => void; onClose: () => void }) {
  const id = tabChannel(tab.path);
  const info = useStore((s) => (id ? convoInfo(s, id) : null), jsonEq);
  const lit = !!info && !active && (info.unread || info.mentions > 0);
  const label = info
    ? `${info.name}${info.guild ? `, ${info.guild.name}` : ''}${info.type === 'voice' && info.voice.length ? `, ${info.voice.length} here` : ''}${info.mentions ? `, ${info.mentions} for you` : info.unread ? ', new messages' : ''}`
    : 'New tab';
  return (
    <div
      data-tab={tab.id}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TAB_DRAG, tab.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className={cn('tab-item group', active && 'is-active', lit && 'is-lit')}
      onContextMenu={(e) => {
        if (id) openChatBoard(e, id);
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          onClose();
        }
      }}
      onMouseDown={(e) => {
        // stops the browser's middle-click autoscroll
        if (e.button === 1) e.preventDefault();
      }}
    >
      {active ? <TabFeet /> : null}
      <button
        role="tab"
        aria-selected={active}
        onClick={onOpen}
        aria-label={label}
        title={info ? (info.guild ? `${info.name} in ${info.guild.name}` : info.name) : 'New tab'}
        className="tab-main press"
      >
        {info ? (
          <>
            <TabIcon info={info} />
            {/* the space name shortens first, then the topic name */}
            <span className="tab-text min-w-0 flex items-baseline gap-1">
              <span className="truncate shrink-0 max-w-full">{info.name}</span>
              {info.guild && info.type !== 'voice' ? <span className="tab-sub truncate min-w-0">{info.guild.name}</span> : null}
            </span>
            {info.type === 'voice' && info.voice.length ? (
              <span className="tab-text shrink-0 text-mint text-[13.5px] font-semibold tabular-nums" aria-hidden>
                {info.voice.length}
              </span>
            ) : null}
            {info.mentions && !active ? <CountBadge count={info.mentions} className="shrink-0" /> : lit ? <span className="tab-dot" aria-hidden /> : null}
          </>
        ) : (
          <>
            <Plus size={16} className="tab-only-icon shrink-0" aria-hidden />
            <span className="tab-text truncate min-w-0">New tab</span>
          </>
        )}
      </button>
      <button onClick={onClose} aria-label={`Close ${info ? info.name : 'new tab'}`} className="tab-close">
        <X size={13} strokeWidth={2.4} />
      </button>
    </div>
  );
}

/** A small circle: a friend's face, a group, the space a topic is in, or a room. */
export function TabIcon({ info }: { info: ConvoInfo }) {
  if (info.type === 'dm') return <Avatar userId={info.other} size={20} />;
  if (info.type === 'group_dm') return <GroupIcon size={20} />;
  if (info.type === 'voice')
    return info.voice.length ? (
      <RoomDot size={20} />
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
