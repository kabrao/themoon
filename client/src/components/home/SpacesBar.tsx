import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { isUnread, jsonEq, useStore } from '../../lib/store';
import { openModal } from '../../lib/ui';
import { GuildIcon } from '../Avatar';
import { useSpaceMenu } from '../space/spaceMenu';
import { CountBadge, spacePath, useFadeEdges } from '../layout/bits';
import { openContextMenu } from '../ui';

interface SpaceInfo {
  id: string;
  live: string | null; // the busiest live room
  newTopics: number;
  mentions: number;
  online: number;
}

/**
 * Your spaces, standing on the horizon along the bottom of the sky. Each one says what's going on
 * there in a few words: a live room, how many topics have something new, who's online, or that
 * it's quiet tonight.
 */
export function SpacesBar() {
  const spaces = useStore(
    (s) =>
      s.guildOrder
        .filter((id) => s.guilds[id])
        .map((gid): SpaceInfo => {
          const chans = Object.values(s.channels).filter((c) => c.guildId === gid);
          let live: { name: string; n: number } | null = null;
          for (const c of chans) {
            if (c.type !== 'voice') continue;
            const n = Object.values(s.voice).filter((v) => v.channelId === c.id).length;
            if (n && (!live || n > live.n)) live = { name: c.name, n };
          }
          return {
            id: gid,
            live: live?.name ?? null,
            newTopics: chans.filter((c) => c.type === 'text' && isUnread(s, c.id)).length,
            mentions: chans.reduce((n, c) => n + (s.readStates[c.id]?.mentionCount ?? 0), 0),
            online: Object.keys(s.members[gid] ?? {}).filter((u) => u !== s.me?.id && (s.presences[u] ?? 'offline') !== 'offline').length,
          };
        }),
    jsonEq,
  );
  // friends online, counted once
  const friendsOnline = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'friend' && (s.presences[r.userId] ?? 'offline') !== 'offline').length);
  const row = useRef<HTMLDivElement>(null);
  useFadeEdges(row);
  const count = spaces.length + 1;
  return (
    <section className="spaces-bar" aria-labelledby="your-spaces">
      <span className="spaces-glow" aria-hidden />
      <span className="spaces-ground" aria-hidden />
      <div
        ref={row}
        className="spaces-row scroll-none"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        <div className="spaces-label">
          <h2 id="your-spaces" className="font-display text-[26px] leading-none whitespace-nowrap">
            Your spaces
          </h2>
          <span className="text-[13px] text-dust whitespace-nowrap">
            {spaces.length === 1 ? '1 space' : `${spaces.length} spaces`}
            {friendsOnline ? `, ${friendsOnline} ${friendsOnline === 1 ? 'friend' : 'friends'} online` : ''}
          </span>
        </div>
        {spaces.map((sp, i) => (
          <SpaceItem key={sp.id} sp={sp} lift={arc(i, count)} />
        ))}
        <button onClick={() => openModal({ type: 'createGuild' })} className="space-item press group" style={{ '--lift': `${arc(spaces.length, count)}px` } as React.CSSProperties}>
          <span className="space-icon is-add">
            <Plus size={24} />
          </span>
          <span className="space-name text-dust group-hover:text-regolith font-medium">New space</span>
          <span className="space-line">&nbsp;</span>
        </button>
      </div>
    </section>
  );
}

/** Items rise a little toward the middle, as if standing on a curved horizon. */
function arc(i: number, n: number) {
  return n <= 1 ? 0 : -Math.round(Math.sin((i / (n - 1)) * Math.PI) * 8);
}

function SpaceItem({ sp, lift }: { sp: SpaceInfo; lift: number }) {
  const navigate = useNavigate();
  const g = useStore((s) => s.guilds[sp.id]);
  const menu = useSpaceMenu(sp.id);
  if (!g) return null;
  const line = sp.live ? `${sp.live} is live` : sp.newTopics ? `${sp.newTopics} new` : sp.online ? `${sp.online} online` : 'Quiet tonight';
  const badge = sp.mentions || sp.newTopics;
  return (
    <button
      onClick={() => navigate(spacePath(sp.id))}
      onContextMenu={(e) => menu.length && openContextMenu(e, menu)}
      className="space-item press group"
      style={{ '--lift': `${lift}px` } as React.CSSProperties}
      aria-label={`${g.name}. ${line}${sp.mentions ? `, ${sp.mentions} for you` : ''}`}
    >
      <span className={cn('space-icon', sp.live && 'is-live')}>
        <GuildIcon guild={g} size={60} />
        {badge ? <CountBadge count={badge} className={cn('absolute -top-1 -right-1.5 ring-2 ring-[var(--ground)]', !sp.mentions && '!bg-night-5 !text-regolith')} /> : null}
        {sp.live ? <span className="space-live-dot" aria-hidden /> : null}
      </span>
      <span className="space-name">{g.name}</span>
      <span className={cn('space-line', sp.live ? 'text-mint' : sp.newTopics ? 'text-dust' : 'text-shade')}>{line}</span>
    </button>
  );
}
