import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { Headphones, Plus } from 'lucide-react';
import { cn } from '../../lib/format';
import { isUnread, jsonEq, useStore } from '../../lib/store';
import { useIsPhone } from '../../lib/phone';
import { openModal } from '../../lib/ui';
import { Avatar, GuildIcon } from '../Avatar';
import { useSpaceMenu } from '../space/spaceMenu';
import { CountBadge, spacePath, useFadeEdges } from '../layout/bits';
import { convoIds } from '../layout/convo';
import { openContextMenu } from '../ui';

interface SpaceInfo {
  id: string;
  live: string | null; // the busiest live room
  newTopics: number;
  mentions: number;
  online: number;
  faces: string[]; // a few of its people, whoever is on first
}

/**
 * Your spaces, in a row along the bottom of home under a hairline. Each one says what's going on
 * there in a few words: a live room, how many topics have something new, who's online, or that
 * it's quiet tonight. On wide windows its topics and rooms are right there too, one click each.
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
            faces: Object.keys(s.members[gid] ?? {})
              .filter((u) => u !== s.me?.id)
              .sort((a, b) => Number((s.presences[b] ?? 'offline') !== 'offline') - Number((s.presences[a] ?? 'offline') !== 'offline'))
              .slice(0, 5),
            online: Object.keys(s.members[gid] ?? {}).filter((u) => u !== s.me?.id && (s.presences[u] ?? 'offline') !== 'offline').length,
          };
        }),
    jsonEq,
  );
  const row = useRef<HTMLDivElement>(null);
  useFadeEdges(row);
  return (
    <section className="spaces-bar" aria-labelledby="your-spaces">
      <div className="spaces-label">
        <h2 id="your-spaces" className="home-h2 font-display whitespace-nowrap">
          Your spaces
        </h2>
        <span className="text-[12px] text-shade whitespace-nowrap">
          {spaces.length === 1 ? '1 space' : `${spaces.length} spaces`}
        </span>
      </div>
      <div
        ref={row}
        className="spaces-row scroll-none"
        data-n={spaces.length}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {spaces.map((sp) => (
          <SpaceItem key={sp.id} sp={sp} />
        ))}
        <button onClick={() => openModal({ type: 'createGuild' })} className="space-item is-new press group">
          <span className="space-icon is-add">
            <Plus size={22} strokeWidth={1.6} />
          </span>
          <span className="space-name text-dust group-hover:text-regolith font-medium">New space</span>
          <span className="space-line">&nbsp;</span>
        </button>
      </div>
    </section>
  );
}

function SpaceItem({ sp }: { sp: SpaceInfo }) {
  const navigate = useNavigate();
  const g = useStore((s) => s.guilds[sp.id]);
  const menu = useSpaceMenu(sp.id);
  const phone = useIsPhone();
  if (!g) return null;
  const line = sp.live ? `${sp.live} is live` : sp.newTopics ? `${sp.newTopics} new` : sp.online ? `${sp.online} online` : 'Quiet tonight';
  const badge = sp.mentions || sp.newTopics;
  return (
    <div className="space-item group">
      <button
        onClick={() => navigate(spacePath(sp.id))}
        onContextMenu={(e) => menu.length && openContextMenu(e, menu)}
        className="space-main press"
        aria-label={`${g.name}. ${line}${sp.mentions ? `, ${sp.mentions} for you` : ''}`}
      >
        <span className={cn('space-icon', sp.live && 'is-live')}>
          <GuildIcon guild={g} size={56} />
          {badge ? <CountBadge count={badge} className="absolute -top-1 -right-1.5 ring-2 ring-[var(--home-cutout)]" /> : null}
        </span>
        <span className="space-words">
          <span className="space-name">{g.name}</span>
          <span className={cn('space-line', sp.live ? 'text-mint' : 'text-shade')}>{line}</span>
        </span>
        {phone ? null : (
          <span className="space-faces" aria-hidden>
            {sp.faces.map((id) => (
              <Avatar key={id} userId={id} size={30} />
            ))}
          </span>
        )}
      </button>
      {phone ? null : <SpaceDoors guildId={sp.id} />}
    </div>
  );
}

/** Straight into a topic or room from home: the live rooms and what's new first, then the rest in order. */
function SpaceDoors({ guildId }: { guildId: string }) {
  const navigate = useNavigate();
  const doors = useStore((s) => {
    const all = convoIds(s, guildId, null).map((id) => {
      const c = s.channels[id];
      const here = c.type === 'voice' ? Object.values(s.voice).filter((v) => v.channelId === id).length : 0;
      return { id, name: c.name, room: c.type === 'voice', here, lit: c.type === 'text' && isUnread(s, id) };
    });
    return all.map((d, i) => ({ ...d, i })).sort((a, b) => b.here - a.here || Number(b.lit) - Number(a.lit) || a.i - b.i);
  }, jsonEq);
  const shown = doors.slice(0, 4);
  return (
    <div className="space-doors">
      {shown.map((d) => (
        <button key={d.id} type="button" onClick={() => navigate(`/channels/${guildId}/${d.id}`)} className={cn('space-door press', d.here > 0 && 'is-live', d.lit && 'is-lit')} aria-label={`${d.name}${d.room ? `, room, ${d.here} here` : d.lit ? ', new messages' : ''}`}>
          {d.room ? <Headphones size={13} /> : null}
          <span className="truncate">{d.name}</span>
          {d.here ? <b>{d.here}</b> : null}
        </button>
      ))}
      {doors.length > shown.length ? (
        <button type="button" onClick={() => navigate(spacePath(guildId))} className="space-door press text-shade" aria-label="See everything in this space">
          +{doors.length - shown.length}
        </button>
      ) : null}
    </div>
  );
}
