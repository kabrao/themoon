import { useIsWide } from '../../lib/phone';
import { usePrefs } from '../../lib/prefs';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Headphones, MessagesSquare } from 'lucide-react';
import { ack, loadLatest, loadNewer, loadOlder, loadUntil } from '../../lib/chat';
import { cn, formatDate, isSameDay, nightDay, snowGt, snowflakeTime } from '../../lib/format';
import { hasSalt } from '../../lib/salt';
import { windowFocused } from '../../lib/notify';
import { dmName, getState, useStore, type ChatMessage } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { toast } from '../../lib/ui';
import { recallScroll, rememberScroll } from '../../lib/tabs';
import { Avatar } from '../Avatar';
import { GroupIcon } from '../layout/bits';
import { Spinner } from '../ui';
import { MessageItem } from './MessageItem';

const GROUP_MS = 7 * 60_000;

function isNormal(m: ChatMessage) {
  return m.type === 'default' || m.type === 'reply';
}

function Intro({ channel }: { channel: Channel }) {
  const wide = useIsWide();
  const profileOpen = usePrefs((p) => p.showMembers) && wide;
  const name = useStore((s) => dmName(s, channel));
  const other = useStore((s) => (channel.type === 'dm' ? ((channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null) : null));
  const username = useStore((s) => (other ? s.users[other]?.username : null));
  // A compact intro: picture beside the name (34px serif), one 15px line, then the plain sentence.
  if (channel.type === 'dm') {
    // their profile is open right beside this: one line here is enough
    if (profileOpen) return <p className="view-in px-4 sm:px-6 md:px-8 pt-10 pb-6 text-[14px] text-dust">This is the start of your conversation with {name}.</p>;
    return (
      <div className="view-in px-4 sm:px-6 md:px-8 pt-10 pb-6">
        <div className="flex items-center gap-4">
          <Avatar userId={other} size={64} className="ring-4 ring-moon/20 shrink-0" />
          <div className="min-w-0">
            <h2 className="font-display text-[34px] leading-[1.05] truncate">{name}</h2>
            {username ? <p className="text-[15px] text-dust mt-0.5 truncate">@{username}</p> : null}
          </div>
        </div>
        <p className="text-[13px] text-shade mt-4">This is the start of your conversation with {name}.</p>
      </div>
    );
  }
  if (channel.type === 'group_dm') {
    return (
      <div className="view-in px-4 sm:px-6 md:px-8 pt-10 pb-6">
        <div className="flex items-center gap-4">
          <span className="shrink-0">
            <GroupIcon size={64} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[34px] leading-[1.05] truncate">{name}</h2>
            <p className="text-[15px] text-dust mt-0.5">This is the start of the group.</p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="view-in px-4 sm:px-6 md:px-8 pt-10 pb-6">
      <div className="flex items-center gap-4">
        <span className="w-16 h-16 shrink-0 rounded-full ring-1 ring-moon/30 text-moon shadow-[0_0_60px_-10px_var(--accent-glow)] flex items-center justify-center">
          {channel.type === 'voice' ? <Headphones size={30} /> : <MessagesSquare size={30} />}
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-[34px] leading-[1.05] [text-wrap:balance]">Welcome to {channel.name}</h2>
          <p className="text-[15px] text-dust mt-0.5 [text-wrap:pretty]">{channel.topic || `This is the very beginning of ${channel.name}. Say something nice.`}</p>
        </div>
      </div>
    </div>
  );
}

export function MessageList({ channel, perms }: { channel: Channel; perms: number }) {
  const cm = useStore((s) => s.messages[channel.id]);
  const meId = useStore((s) => s.me?.id);
  const [unreadFrom] = useState<string | null>(() => {
    const s = getState();
    const rs = s.readStates[channel.id];
    const ch = s.channels[channel.id];
    return rs && ch?.lastMessageId && snowGt(ch.lastMessageId, rs.lastReadId) ? rs.lastReadId : null;
  });
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const restored = useRef(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now() + 1500);
  const [farFromBottom, setFarFromBottom] = useState(false);
  const items = cm?.items ?? [];

  // Load on open, and again after a reconnect marks the open room stale (to fill in the gap).
  const stale = !!cm?.stale;
  useEffect(() => {
    void loadLatest(channel.id);
  }, [channel.id, stale]);

  const maybeAck = useCallback(() => {
    if (!stick.current || !windowFocused()) return;
    const c = getState().messages[channel.id];
    // Not up to date (reconnecting, or looking at old messages): wait until the newest are loaded.
    if (!c || c.stale || c.hasNewer) return;
    const list = c.items;
    for (let i = list.length - 1; i >= 0; i--) {
      if (!list[i].pending && !list[i].failed) {
        ack(channel.id, list[i].id);
        break;
      }
    }
  }, [channel.id]);

  // Stay glued to the bottom while images/videos finish loading.
  useEffect(() => {
    const el = content.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
    });
    ro.observe(el);
    // and when the list itself gets shorter (a reply bar or a banner pushes in from below)
    if (scroller.current) ro.observe(scroller.current);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // coming back to this tab: put you where you were
    if (!restored.current && items.length) {
      restored.current = true;
      const back = recallScroll(channel.id);
      if (back != null && el.scrollHeight - el.clientHeight > back) {
        stick.current = false;
        el.scrollTop = back;
        return;
      }
    }
    if (anchor.current) {
      el.scrollTop = el.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
      return;
    }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [items]);

  useEffect(() => {
    maybeAck();
  }, [items, maybeAck]);

  useEffect(() => {
    const on = () => maybeAck();
    window.addEventListener('focus', on);
    document.addEventListener('visibilitychange', on);
    return () => {
      window.removeEventListener('focus', on);
      document.removeEventListener('visibilitychange', on);
    };
  }, [maybeAck]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    rememberScroll(channel.id, el.scrollTop, dist < 60);
    const c = getState().messages[channel.id];
    // After a jump to an old message the bottom isn't the present, so don't stick to it.
    stick.current = dist < 60 && !c?.hasNewer;
    setFarFromBottom(dist > el.clientHeight * 1.5);
    if (dist < 600 && c?.hasNewer && !c.loading) void loadNewer(channel.id);
    if (el.scrollTop < 600 && c?.hasMore && !c.loading && c.loaded && !anchor.current) {
      anchor.current = { height: el.scrollHeight, top: el.scrollTop };
      void loadOlder(channel.id).then((ok) => {
        if (!ok) anchor.current = null;
      });
    }
    if (stick.current) maybeAck();
  };

  const jumpTo = useCallback(
    async (id: string) => {
      let el = document.getElementById(`msg-${id}`);
      if (!el) {
        const wasStuck = stick.current;
        stick.current = false; // don't snap to the bottom while older messages load
        const found = await loadUntil(channel.id, id);
        if (!found) {
          stick.current = wasStuck;
          toast('That message is gone.');
          return;
        }
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        el = document.getElementById(`msg-${id}`);
      }
      if (!el) return;
      stick.current = false;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setHighlight(id);
      setTimeout(() => setHighlight((h) => (h === id ? null : h)), 1700);
    },
    [channel.id],
  );

  // jump requests from elsewhere (search results, pins)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ channelId: string; messageId: string }>).detail;
      if (d.channelId === channel.id) void jumpTo(d.messageId);
    };
    window.addEventListener('themoon:jump', on);
    return () => window.removeEventListener('themoon:jump', on);
  }, [channel.id, jumpTo]);

  // The list is one Tab stop. Tab lands on one message (the newest, or the one you were last on), arrow
  // keys move between messages, and Tab from there goes through that message's own buttons before
  // leaving the list. The other messages' buttons and links are skipped by Tab, not hidden.
  const active = useRef<string | null>(null);
  const rowsOf = () => Array.from(content.current?.querySelectorAll<HTMLElement>(':scope > .msg-row') ?? []);
  const rowKey = (row: HTMLElement) => row.id || null;
  const syncRoving = useCallback(() => {
    const list = rowsOf();
    if (!list.length) return;
    let on = list.find((r) => active.current && rowKey(r) === active.current);
    if (!on) {
      on = list[list.length - 1];
      active.current = null; // follow the newest until you pick one
    }
    for (const row of list) {
      const mine = row === on;
      if (mine) row.tabIndex = 0;
      else row.removeAttribute('tabindex');
      for (const el of row.querySelectorAll<HTMLElement>('a[href], button, input, textarea, select, iframe, video[controls], audio[controls], [tabindex]')) {
        const saved = el.dataset.roveTi;
        if (mine && saved !== undefined) {
          if (saved === '') el.removeAttribute('tabindex');
          else el.setAttribute('tabindex', saved);
          delete el.dataset.roveTi;
        } else if (!mine && saved === undefined) {
          el.dataset.roveTi = el.getAttribute('tabindex') ?? '';
          el.setAttribute('tabindex', '-1');
        }
      }
    }
  }, []);
  useEffect(() => {
    const el = content.current;
    if (!el) return;
    let raf = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(syncRoving);
    });
    mo.observe(el, { childList: true, subtree: true });
    syncRoving();
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [syncRoving]);
  const onFocusIn = (e: React.FocusEvent) => {
    // focus inside a message (a click, the edit box, arrow keys) makes it the list's stop
    const row = (e.target as HTMLElement).closest<HTMLElement>('.msg-row');
    if (!row || row.parentElement !== content.current) return;
    const key = rowKey(row);
    if (key && key !== active.current) {
      active.current = key;
      syncRoving();
    }
  };
  const onListKey = (e: React.KeyboardEvent) => {
    const row = e.target as HTMLElement;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !row.classList?.contains('msg-row') || row.parentElement !== content.current) return;
    const list = rowsOf();
    const at = list.indexOf(row);
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 400) / 60));
    const to =
      e.key === 'ArrowUp' ? at - 1 : e.key === 'ArrowDown' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : e.key === 'PageUp' ? at - page : e.key === 'PageDown' ? at + page : null;
    if (to === null) return;
    e.preventDefault();
    const next = list[Math.max(0, Math.min(list.length - 1, to))];
    if (!next || next === row) return;
    active.current = rowKey(next);
    syncRoving();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  };

  const toBottom = () => {
    const el = scroller.current;
    if (!el) return;
    if (getState().messages[channel.id]?.hasNewer) void loadLatest(channel.id, true);
    stick.current = true;
    el.scrollTop = el.scrollHeight;
    setFarFromBottom(false);
    maybeAck();
  };

  const rows: React.ReactNode[] = [];
  let prev: ChatMessage | null = null;
  for (const m of items) {
    const newDay = !prev || !isSameDay(prev.createdAt, m.createdAt);
    if (newDay) {
      rows.push(
        <div key={`d-${m.id}`} className="flex items-center gap-4 mx-4 sm:mx-6 md:mx-8 mt-8 mb-1 select-none" role="separator">
          <span className="font-display text-[18px] text-dust" title={formatDate(m.createdAt)}>
            {hasSalt('words') ? nightDay(m.createdAt) : formatDate(m.createdAt)}
          </span>
          <span className="flex-1 h-px bg-white/[0.08]" />
        </div>,
      );
    }
    const showUnread =
      unreadFrom && !m.pending && snowGt(m.id, unreadFrom) && (!prev || prev.pending || !snowGt(prev.id, unreadFrom)) && m.authorId !== meId;
    if (showUnread) {
      rows.push(
        <div key={`u-${m.id}`} className="flex items-center gap-3 mx-4 sm:mx-6 md:mx-8 mt-4 -mb-1" role="separator" aria-label="New messages">
          <span className="text-[12px] font-semibold text-gold leading-[18px] shrink-0">{hasSalt('words') ? 'New since you left' : 'New'}</span>
          <span className="flex-1 h-px bg-gold/35" />
        </div>,
      );
    }
    const grouped =
      !!prev &&
      !newDay &&
      !showUnread &&
      prev.authorId === m.authorId &&
      isNormal(prev) &&
      isNormal(m) &&
      !m.replyToId &&
      (m.pending || prev.pending ? true : snowflakeTime(m.id) - snowflakeTime(prev.id) < GROUP_MS);
    // your own message stays fresh after the server confirms it (same row, see the key), so its landing isn't cut short
    const fresh = m.pending ? !m.failed : new Date(m.createdAt).getTime() > openedAt && (m.authorId !== meId || !!m.nonce);
    rows.push(
      <MessageItem
        key={m.nonce ? `n-${m.nonce}` : m.id}
        m={m}
        channel={channel}
        grouped={grouped}
        perms={perms}
        highlight={highlight === m.id}
        fresh={fresh}
        onJump={jumpTo}
      />,
    );
    prev = m;
  }

  return (
    <div className="relative flex-1 min-h-0">
      <div ref={scroller} onScroll={onScroll} className="msg-scroll absolute inset-0 overflow-y-auto overflow-x-hidden scroll-thin" role="log" aria-label="Messages">
        <div ref={content} className="min-h-full flex flex-col justify-end pt-6 pb-6" onFocus={onFocusIn} onKeyDown={onListKey}>
          {cm?.loaded && !cm.hasMore ? <Intro channel={channel} /> : null}
          {!cm?.loaded && !rows.length ? (
            <MessageShapes />
          ) : !cm?.loaded || (cm.loading && cm.hasMore) ? (
            <div className="flex justify-center py-6 text-shade">
              <Spinner />
            </div>
          ) : null}
          {rows}
        </div>
      </div>
      {farFromBottom || cm?.hasNewer ? (
        <button
          onClick={toBottom}
          className={cn('slide-up press absolute bottom-3 left-1/2 -translate-x-1/2 z-10 h-9 px-4 rounded-full glass text-sm font-medium text-regolith flex items-center gap-2 hover:bg-night-4')}
        >
          <ArrowDown size={15} /> Back to now
        </button>
      ) : null}
    </div>
  );
}

// name and line widths for the placeholder messages, so they look like a real conversation
const SHAPES: [number, number[]][] = [
  [92, [62]],
  [70, [84, 40]],
  [110, [52]],
  [84, [72]],
  [64, [90, 66]],
  [98, [46]],
];

/**
 * While a chat's first messages are on their way: calm grey message shapes, shown only after a
 * short wait (300ms), so a fast load never flashes them.
 */
function MessageShapes() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 300);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div className="msg-shapes" role="status" aria-label="Loading messages">
      {SHAPES.map(([name, lines], i) => (
        <div key={i} className="msg-shape flex gap-3.5 px-4 sm:px-6 md:px-8 pt-4">
          <span className="msg-shape-bar w-[38px] h-[38px] rounded-full shrink-0" />
          <span className="min-w-0 flex-1 flex flex-col gap-2 pt-1">
            <span className="msg-shape-bar h-3 rounded-full" style={{ width: name }} />
            {lines.map((w, j) => (
              <span key={j} className="msg-shape-bar h-3 rounded-full" style={{ width: `${w}%`, maxWidth: Math.round(5.6 * w) }} />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}
