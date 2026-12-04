import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Hash, Volume2 } from 'lucide-react';
import { ack, loadLatest, loadOlder, loadUntil } from '../../lib/chat';
import { cn, formatDate, isSameDay, snowGt, snowflakeTime } from '../../lib/format';
import { windowFocused } from '../../lib/notify';
import { dmName, getState, useStore, type ChatMessage } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { toast } from '../../lib/ui';
import { Avatar } from '../Avatar';
import { GroupIcon } from '../layout/DmSidebar';
import { Spinner } from '../ui';
import { MessageItem } from './MessageItem';

const GROUP_MS = 7 * 60_000;

function isNormal(m: ChatMessage) {
  return m.type === 'default' || m.type === 'reply';
}

function Intro({ channel }: { channel: Channel }) {
  const name = useStore((s) => dmName(s, channel));
  const other = useStore((s) => (channel.type === 'dm' ? ((channel.recipientIds ?? []).find((id) => id !== s.me?.id) ?? null) : null));
  const username = useStore((s) => (other ? s.users[other]?.username : null));
  if (channel.type === 'dm') {
    return (
      <div className="view-in px-5 pt-16 pb-6">
        <Avatar userId={other} size={88} className="ring-4 ring-moon/20" />
        <h2 className="text-3xl font-semibold mt-4 tracking-tight">{name}</h2>
        {username ? <p className="text-lg text-dust">@{username}</p> : null}
        <p className="text-dust mt-3">This is the start of your conversation with {name}.</p>
      </div>
    );
  }
  if (channel.type === 'group_dm') {
    return (
      <div className="view-in px-5 pt-16 pb-6">
        <GroupIcon size={88} />
        <h2 className="text-3xl font-semibold mt-4 tracking-tight">{name}</h2>
        <p className="text-dust mt-3">This is the start of the group.</p>
      </div>
    );
  }
  return (
    <div className="view-in px-5 pt-16 pb-6">
      <span className="w-[72px] h-[72px] rounded-2xl bg-moon/10 ring-1 ring-moon/25 text-moon flex items-center justify-center">
        {channel.type === 'voice' ? <Volume2 size={38} /> : <Hash size={40} />}
      </span>
      <h2 className="text-3xl font-semibold mt-4 tracking-tight">Welcome to {channel.type === 'voice' ? '' : '#'}{channel.name}</h2>
      <p className="text-dust mt-2">{channel.topic || `This is the start of the ${channel.type === 'voice' ? '' : '#'}${channel.name} channel.`}</p>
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
  const [highlight, setHighlight] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now() + 1500);
  const [farFromBottom, setFarFromBottom] = useState(false);
  const items = cm?.items ?? [];

  useEffect(() => {
    void loadLatest(channel.id);
  }, [channel.id]);

  const maybeAck = useCallback(() => {
    if (!stick.current || !windowFocused()) return;
    const list = getState().messages[channel.id]?.items ?? [];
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
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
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
    stick.current = dist < 60;
    setFarFromBottom(dist > el.clientHeight * 1.5);
    const c = getState().messages[channel.id];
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
        const found = await loadUntil(channel.id, id);
        if (!found) {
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

  const toBottom = () => {
    const el = scroller.current;
    if (!el) return;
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
        <div key={`d-${m.id}`} className="sticky top-2 z-[5] flex justify-center mt-6 mb-1 pointer-events-none" role="separator">
          <span className="bg-night-1 border border-white/[0.08] px-3 py-1 rounded-full text-xs font-medium text-dust shadow-md">{formatDate(m.createdAt)}</span>
        </div>,
      );
    }
    const showUnread =
      unreadFrom && !m.pending && snowGt(m.id, unreadFrom) && (!prev || prev.pending || !snowGt(prev.id, unreadFrom)) && m.authorId !== meId;
    if (showUnread) {
      rows.push(
        <div key={`u-${m.id}`} className="flex items-center gap-2 mx-5 mt-4 -mb-1" role="separator" aria-label="New messages">
          <span className="flex-1 h-px bg-gradient-to-r from-transparent to-rose/70" />
          <span className="text-[11px] font-semibold text-white bg-rose rounded-full px-2 leading-[18px]">New messages</span>
          <span className="flex-1 h-px bg-gradient-to-l from-transparent to-rose/70" />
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
    const fresh = m.pending ? !m.failed : m.authorId !== meId && new Date(m.createdAt).getTime() > openedAt;
    rows.push(
      <MessageItem
        key={m.nonce && (m.pending || m.failed) ? `n-${m.nonce}` : m.id}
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
      <div ref={scroller} onScroll={onScroll} className="absolute inset-0 overflow-y-auto overflow-x-hidden scroll-thin" role="log" aria-label="Messages">
        <div ref={content} className="min-h-full flex flex-col justify-end pb-6">
          {cm?.loaded && !cm.hasMore ? <Intro channel={channel} /> : null}
          {!cm?.loaded || (cm.loading && cm.hasMore) ? (
            <div className="flex justify-center py-6 text-shade">
              <Spinner />
            </div>
          ) : null}
          {rows}
        </div>
      </div>
      {farFromBottom ? (
        <button
          onClick={toBottom}
          className={cn('slide-up press absolute bottom-3 left-1/2 -translate-x-1/2 z-10 h-9 px-4 rounded-full glass text-sm text-regolith flex items-center gap-2 shadow-lg hover:bg-night-3')}
        >
          <ArrowDown size={15} /> Jump to present
        </button>
      ) : null}
    </div>
  );
}
