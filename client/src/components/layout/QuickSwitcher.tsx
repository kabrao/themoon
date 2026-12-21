import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { CornerDownLeft, Headphones, MessagesSquare, Search, Users, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { dmName, displayName, getState, isUnread, useStore } from '../../lib/store';
import { openSwitcher, useUI } from '../../lib/ui';
import { Avatar, GuildIcon, MoonMark } from '../Avatar';
import { openDm } from '../profile/ProfilePopout';
import { GroupIcon } from './bits';
import { useDialogFocus } from '../ui';
import { lastChannelKey } from './bits';

interface Item {
  key: string;
  label: string;
  sub?: string;
  icon: React.ReactNode;
  unread?: boolean;
  /** higher shows first when nothing is typed */
  recent: string;
  go: () => void;
}

function score(label: string, q: string): number {
  const l = label.toLowerCase();
  if (!q) return 1;
  if (l === q) return 100;
  if (l.startsWith(q)) return 80;
  if (l.split(/[\s\-_]+/).some((w) => w.startsWith(q))) return 60;
  if (l.includes(q)) return 40;
  // letters in order, like "gnrl" for "general"
  let i = 0;
  for (const ch of l) if (ch === q[i]) i++;
  return i === q.length ? 10 : 0;
}

export function QuickSwitcherHost() {
  const open = useUI((s) => s.switcher);
  // Ctrl+K / Cmd+K from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSwitcher(!useUI.getState().switcher);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return open ? <QuickSwitcher /> : null;
}

function QuickSwitcher() {
  const navigate = useNavigate();
  // typing in Find anything before the box opened: start with what was typed
  const [q, setQ] = useState(() => useUI.getState().switcherSeed);
  const [index, setIndex] = useState(0);
  // a phone-width placeholder that fits next to the close button
  const narrow = useMemo(() => window.matchMedia('(max-width: 639px)').matches, []);
  const list = useRef<HTMLDivElement>(null);
  // the search box takes focus (autoFocus); Tab stays inside, and focus goes back on close
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog);
  const close = () => openSwitcher(false);

  const items = useMemo<Item[]>(() => {
    const s = getState();
    const out: Item[] = [];
    for (const c of Object.values(s.channels)) {
      if (c.type === 'dm' || c.type === 'group_dm') {
        const other = (c.recipientIds ?? []).find((u) => u !== s.me?.id) ?? null;
        out.push({
          key: c.id,
          label: dmName(s, c),
          sub: c.type === 'group_dm' ? 'Group chat' : 'Chat',
          icon: c.type === 'group_dm' ? <GroupIcon size={26} /> : <Avatar userId={other} size={26} />,
          unread: isUnread(s, c.id),
          recent: c.lastMessageId ?? '',
          go: () => navigate(`/channels/@me/${c.id}`),
        });
      } else if ((c.type === 'text' || c.type === 'voice') && c.guildId) {
        const guildId = c.guildId;
        out.push({
          key: c.id,
          label: c.name,
          sub: s.guilds[guildId]?.name,
          icon: c.type === 'voice' ? <Headphones size={18} className="text-dust" /> : <MessagesSquare size={18} className="text-dust" />,
          unread: c.type === 'text' && isUnread(s, c.id),
          recent: c.lastMessageId ?? '',
          // a room opens its page; only the page's own Join joins
          go: () => navigate(`/channels/${guildId}/${c.id}`),
        });
      }
    }
    for (const id of s.guildOrder) {
      const g = s.guilds[id];
      if (!g) continue;
      out.push({
        key: `g-${id}`,
        label: g.name,
        sub: 'Space',
        icon: <GuildIcon guild={g} size={26} className="!rounded-lg" />,
        recent: '',
        go: () => {
          const last = localStorage.getItem(lastChannelKey(id));
          navigate(last ? `/channels/${id}/${last}` : `/channels/${id}`);
        },
      });
    }
    const dmWith = new Set(
      Object.values(s.channels)
        .filter((c) => c.type === 'dm')
        .flatMap((c) => c.recipientIds ?? []),
    );
    for (const r of Object.values(s.relationships)) {
      if (r.type !== 'friend' || dmWith.has(r.userId)) continue;
      out.push({
        key: `u-${r.userId}`,
        label: displayName(s, r.userId, null),
        sub: 'Friend',
        icon: <Avatar userId={r.userId} size={26} />,
        recent: '',
        go: () => void openDm(r.userId, navigate),
      });
    }
    out.push({ key: 'friends', label: 'Friends', sub: 'Home', icon: <Users size={18} className="text-dust" />, recent: '', go: () => navigate('/channels/@me') });
    return out;
  }, [navigate]);

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^[#@]/, '');
    const ranked = items
      .map((it) => ({ it, s: score(it.label, needle) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => {
        if (!needle) {
          if (!!a.it.unread !== !!b.it.unread) return a.it.unread ? -1 : 1;
          const ra = a.it.recent;
          const rb = b.it.recent;
          if (ra.length !== rb.length) return rb.length - ra.length;
          return rb < ra ? -1 : rb > ra ? 1 : 0;
        }
        return b.s - a.s || a.it.label.localeCompare(b.it.label);
      });
    return ranked.slice(0, 40).map((x) => x.it);
  }, [items, q]);

  useEffect(() => setIndex(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const pick = (it: Item | undefined) => {
    if (!it) return;
    close();
    it.go();
  };

  const me = useStore((s) => s.me);

  return createPortal(
    <div
      className="fade-in fixed inset-0 z-[70] bg-black/60 backdrop-blur-[3px] flex items-start justify-center p-4 pt-[12vh]"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div ref={dialog} role="dialog" aria-modal="true" aria-label="Jump to" tabIndex={-1}
        onKeyDown={(e) => {
          // Escape closes from anywhere inside (Tab can reach the results now that it stays in here)
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation(); // don't also close Settings or a side panel underneath
            close();
          }
        }}
        className="outline-none pop-in w-full max-w-xl glass rounded-card shadow-[0_30px_100px_rgba(0,0,0,0.6)] overflow-hidden">
        <div className="flex items-center gap-3 px-4 h-14 border-b border-white/[0.06]">
          <Search size={19} className="text-moon shrink-0" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                pick(results[index]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
              }
            }}
            placeholder={narrow ? 'Find a topic, room or friend' : 'Where to? Type a topic, room, friend or space'}
            className="flex-1 min-w-0 text-ellipsis bg-transparent outline-none text-[17px] placeholder:text-shade"
            aria-label="Search places"
          />
          {/* keyboard hints only where there's a keyboard; on touch a plain close button instead */}
          <kbd className="keycap max-sm:hidden pointer-coarse:hidden">Esc</kbd>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="press hidden max-sm:flex pointer-coarse:flex -mr-2 w-11 h-11 shrink-0 items-center justify-center rounded-control text-dust hover:text-regolith hover:bg-white/[0.07]"
          >
            <X size={18} />
          </button>
        </div>
        <div ref={list} className="max-h-[50vh] overflow-y-auto scroll-thin p-2" role="listbox">
          {!q ? <div className="px-3 pt-1 pb-2 text-xs font-medium text-shade">Recent and unread</div> : null}
          {results.map((it, i) => (
            <button
              key={it.key}
              data-i={i}
              role="option"
              aria-selected={i === index}
              onMouseMove={() => setIndex(i)}
              onClick={() => pick(it)}
              className={cn('w-full h-11 px-3 rounded-xl flex items-center gap-3 text-left transition-colors duration-100', i === index ? 'bg-white/[0.07]' : '')}
            >
              <span className="w-7 flex justify-center shrink-0">{it.icon}</span>
              <span className={cn('truncate text-[15px]', it.unread ? 'text-regolith font-medium' : 'text-dust', i === index && 'text-regolith')}>{it.label}</span>
              {it.unread ? <span className="w-1.5 h-1.5 rounded-full bg-moon shrink-0" /> : null}
              {it.sub ? <span className="ml-auto pl-3 text-xs text-shade truncate shrink-0 max-w-[40%]">{it.sub}</span> : null}
              {i === index ? <CornerDownLeft size={14} className="text-shade shrink-0" /> : null}
            </button>
          ))}
          {results.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-center">
              <MoonMark size={44} />
              <p className="text-dust text-sm mt-3">Nothing called “{q}”. Try fewer letters.</p>
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-4 px-4 h-9 border-t border-white/[0.06] text-[11px] text-shade">
          <span className="flex items-center gap-1 max-sm:hidden pointer-coarse:hidden">
            <kbd className="keycap">↑</kbd>
            <kbd className="keycap">↓</kbd> to move
          </span>
          <span className="flex items-center gap-1 max-sm:hidden pointer-coarse:hidden">
            <kbd className="keycap">Enter</kbd> to open
          </span>
          <span className="ml-auto truncate">{me ? `Signed in as @${me.username}` : ''}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
