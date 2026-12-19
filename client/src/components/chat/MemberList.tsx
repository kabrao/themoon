import { Crown } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, jsonEq, roleColor, useStore, type State } from '../../lib/store';
import type { Channel, PresenceStatus } from '../../lib/types';
import { openProfile } from '../../lib/ui';
import { Avatar, statusLabel } from '../Avatar';
import { Tooltip } from '../ui';
import { personProps } from '../profile/personMenu';
import { isTimedOut } from '../../lib/types';
import { timeoutEnds } from '../../lib/format';

interface Row {
  id: string;
  name: string;
  color?: string;
  status: PresenceStatus;
  custom: string;
  owner: boolean;
}
interface Section {
  key: string;
  title: string;
  rows: Row[];
}

function buildSections(s: State, guildId: string): Section[] {
  const members = Object.values(s.members[guildId] ?? {});
  const roles = Object.values(s.roles[guildId] ?? {})
    .filter((r) => r.hoist && !r.isDefault)
    .sort((a, b) => b.position - a.position);
  const owner = s.guilds[guildId]?.ownerId;
  const sections = new Map<string, Section>();
  for (const r of roles) sections.set(r.id, { key: r.id, title: r.name, rows: [] });
  const online: Section = { key: 'online', title: 'Online', rows: [] };
  const offline: Section = { key: 'offline', title: 'Offline', rows: [] };
  for (const m of members) {
    const status = s.presences[m.userId] ?? 'offline';
    const row: Row = {
      id: m.userId,
      name: displayName(s, m.userId, guildId),
      color: roleColor(s, guildId, m.userId),
      status,
      custom: s.users[m.userId]?.customStatus ?? '',
      owner: owner === m.userId,
    };
    if (status === 'offline') {
      offline.rows.push(row);
      continue;
    }
    const hoisted = roles.find((r) => m.roles.includes(r.id));
    (hoisted ? sections.get(hoisted.id)! : online).rows.push(row);
  }
  const sort = (a: Row, b: Row) => a.name.localeCompare(b.name);
  const out = [...sections.values(), online, offline].filter((x) => x.rows.length);
  for (const sec of out) sec.rows.sort(sort);
  return out;
}

function MemberCard({ row, guildId }: { row: Row; guildId: string | null }) {
  const timeout = useStore((s) => {
    const t = guildId ? s.members[guildId]?.[row.id]?.timeoutUntil : null;
    return isTimedOut(t) ? t! : null;
  });
  return (
    <button
      className={cn(
        'lift press w-full flex items-center gap-3 p-2.5 rounded-card card text-left hover:border-white/15',
        row.status === 'offline' && 'opacity-50 hover:opacity-100',
      )}
      onClick={(e) => openProfile({ userId: row.id, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'left' })}
      {...personProps(row.id, guildId)}
    >
      <Avatar userId={row.id} size={40} status={row.status} cutout="var(--color-night-1)" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <span className="truncate text-[15px] font-medium" style={{ color: row.color }}>
            {row.name}
          </span>
          {row.owner ? (
            <Tooltip label="Started this space">
              <Crown size={14} className="text-amber shrink-0" />
            </Tooltip>
          ) : null}
        </span>
        {timeout ? (
          <span className="block text-xs text-amber truncate">Timed out until {timeoutEnds(timeout)}</span>
        ) : row.custom ? (
          <span className="mt-0.5 inline-block max-w-full truncate text-xs text-lilac bg-lilac/10 rounded-full px-2 py-px">{row.custom}</span>
        ) : (
          <span className="block text-xs text-shade">{statusLabel(row.status)}</span>
        )}
      </span>
    </button>
  );
}

function Grid({ sections, guildId }: { sections: Section[]; guildId: string | null }) {
  return (
    <div className="space-y-5">
      {sections.map((sec) => (
        <section key={sec.key}>
          <h3 className="px-1 pb-2 text-[12.5px] font-medium text-shade truncate">
            {sec.title} <span className="tabular-nums">{sec.rows.length}</span>
          </h3>
          <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(180px,1fr))] stagger">
            {sec.rows.map((r) => (
              <MemberCard key={r.id} row={r} guildId={guildId} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Everyone in a space, as cards. */
export function MemberList({ guildId }: { guildId: string }) {
  const sections = useStore((s) => buildSections(s, guildId), jsonEq);
  return <Grid sections={sections} guildId={guildId} />;
}

export function RecipientList({ channel }: { channel: Channel }) {
  const rows = useStore(
    (s) =>
      (channel.recipientIds ?? [])
        .map((id) => ({
          id,
          name: displayName(s, id, null),
          status: s.presences[id] ?? 'offline',
          custom: s.users[id]?.customStatus ?? '',
          owner: channel.ownerId === id,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    jsonEq,
  );
  return <Grid sections={[{ key: 'all', title: 'In this group', rows: rows as Row[] }]} guildId={null} />;
}
