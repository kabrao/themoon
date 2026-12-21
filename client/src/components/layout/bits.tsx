import { useEffect, type RefObject } from 'react';
import { Headphones, Users } from 'lucide-react';
import { cn } from '../../lib/format';
import { isUnread, type State } from '../../lib/store';
import type { Channel } from '../../lib/types';

/** Marks a sideways scroller with data-fade="l", "r" or "lr" while there's more to scroll that way. */
export function useFadeEdges(ref: RefObject<HTMLElement | null>, axis: 'x' | 'y' = 'x', again?: unknown) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      if (axis === 'y') {
        // up and down: data-vfade "t", "b" or "tb", so the fade at an end goes away once you reach it
        const t = el.scrollTop > 2;
        const b = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
        const v = (t ? 't' : '') + (b ? 'b' : '');
        if (v) el.dataset.vfade = v;
        else delete el.dataset.vfade;
        return;
      }
      const l = el.scrollLeft > 2;
      const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      const v = (l ? 'l' : '') + (r ? 'r' : '');
      if (v) el.dataset.fade = v;
      else delete el.dataset.fade;
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
      mo.disconnect();
    };
  }, [ref, axis, again]);
}

export function lastChannelKey(guildId: string) {
  return `themoon:last:${guildId}`;
}

/** Where to go when opening a space: the topic you were last in, else the space itself. */
export function spacePath(guildId: string) {
  const last = localStorage.getItem(lastChannelKey(guildId));
  return last ? `/channels/${guildId}/${last}` : `/channels/${guildId}`;
}

export function sortChannels(list: Channel[]): Channel[] {
  const typeRank = (c: Channel) => (c.type === 'voice' ? 1 : 0);
  return [...list].sort((a, b) => typeRank(a) - typeRank(b) || a.position - b.position || a.id.length - b.id.length || (a.id < b.id ? -1 : 1));
}

export function spaceBadge(s: State, guildId: string): { unread: boolean; mentions: number } {
  let unread = false;
  let mentions = 0;
  for (const c of Object.values(s.channels)) {
    if (c.guildId !== guildId || c.type === 'category') continue;
    if (c.type === 'text' && isUnread(s, c.id)) unread = true;
    mentions += s.readStates[c.id]?.mentionCount ?? 0;
  }
  return { unread, mentions };
}

export function dmMentions(s: State): number {
  let n = 0;
  for (const c of Object.values(s.channels)) if (c.type === 'dm' || c.type === 'group_dm') n += s.readStates[c.id]?.mentionCount ?? 0;
  return n;
}

export function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'pop-in min-w-[18px] h-[18px] px-1 rounded-full bg-badge text-badge-ink text-[11px] font-bold flex items-center justify-center tabular-nums',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

export function GroupIcon({ size = 32 }: { size?: number }) {
  return (
    <span className="rounded-full bg-gradient-to-br from-lilac/40 to-night-5 text-regolith flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <Users size={size * 0.5} />
    </span>
  );
}

/**
 * The whole greeting, said like a friend would at that hour (the "words" flavor):
 * "Still up, Kabra?" after midnight, "Late one tonight, Kabra" before it.
 */
export function nightGreeting(name: string, d = new Date()) {
  const h = d.getHours();
  if (h < 5) return `Still up, ${name}?`;
  if (h < 12) return `Good morning, ${name}`;
  if (h < 18) return `Good afternoon, ${name}`;
  if (h < 22) return `Good evening, ${name}`;
  return `Late one tonight, ${name}`;
}

export function timeGreeting(d = new Date()) {
  const h = d.getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** A live room as a small circle of soft light, like its halo on home. */
export function RoomDot({ size = 28 }: { size?: number }) {
  return (
    <span className="room-dot" style={{ width: size, height: size }} aria-hidden>
      <Headphones size={Math.round(size * 0.5)} strokeWidth={2.2} />
    </span>
  );
}
