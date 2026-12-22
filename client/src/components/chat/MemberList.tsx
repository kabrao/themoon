import { Crown, UserPlus } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, jsonEq, roleColor, useStore, type State } from '../../lib/store';
import type { Activity, Channel, PresenceStatus } from '../../lib/types';
import { ActivityLine } from '../profile/ActivityBits';
import { openModal, openProfile } from '../../lib/ui';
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
  activity: Activity | null;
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
      activity: s.activities[m.userId] ?? null,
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

function MemberRow({ row, guildId, implied }: { row: Row; guildId: string | null; implied: PresenceStatus | null }) {
  const timeout = useStore((s) => {
    const t = guildId ? s.members[guildId]?.[row.id]?.timeoutUntil : null;
    return isTimedOut(t) ? t! : null;
  });
  // The section title already says "Online" or "Offline", so the row only says its status when it adds something
  const label = row.status === implied || (implied === 'online' && row.status === 'offline') ? '' : statusLabel(row.status);
  const line = row.custom || label;
  return (
    <button
      className={cn(
        'press w-full flex items-center gap-3 h-[58px] px-2.5 rounded-[12px] text-left hover:bg-white/[0.05] transition-colors',
        row.status === 'offline' && 'opacity-55 hover:opacity-100',
      )}
      onClick={(e) => openProfile({ userId: row.id, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'left' })}
      {...personProps(row.id, guildId)}
    >
      <Avatar userId={row.id} size={40} status={row.status} cutout="var(--color-night-2)" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <span className="truncate text-[15px] font-medium" style={{ color: row.color }}>
            {row.name}
          </span>
          {row.owner ? (
            <Tooltip label="Started this space">
              <Crown size={14} className="text-dust shrink-0" />
            </Tooltip>
          ) : null}
        </span>
        {timeout ? (
          <span className="block truncate text-[14.5px] leading-5 text-amber">Timed out until {timeoutEnds(timeout)}</span>
        ) : row.activity ? (
          <ActivityLine a={row.activity} className="text-[14.5px] leading-5" />
        ) : line ? (
          <span className="block truncate text-[14.5px] leading-5 text-shade">{line}</span>
        ) : null}
      </span>
    </button>
  );
}

/** What a section's title already tells you about everyone in it. */
function impliedStatus(key: string): PresenceStatus | null {
  if (key === 'all') return null;
  if (key === 'offline') return 'offline';
  return 'online';
}

function Grid({ sections, guildId }: { sections: Section[]; guildId: string | null }) {
  return (
    <div className="space-y-5">
      {sections.map((sec) => (
        <section key={sec.key}>
          <h3 className="px-1 pb-2 text-[13.5px] font-medium text-shade truncate">
            {sec.title} <span className="tabular-nums">{sec.rows.length}</span>
          </h3>
          {/* one surface per group, rows inside it (not a card per person) */}
          <div className="rounded-card bg-night-2 ring-1 ring-inset ring-[var(--line)] p-1 stagger">
            {sec.rows.map((r) => (
              <MemberRow key={r.id} row={r} guildId={guildId} implied={impliedStatus(sec.key)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Everyone in a space, as a list grouped by role and status. */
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
          activity: s.activities[id] ?? null,
          owner: channel.ownerId === id,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    jsonEq,
  );
  return (
    <>
      <button
        onClick={() => openModal({ type: 'newDm', addToChannelId: channel.id })}
        className="press w-full mb-4 flex items-center gap-3 h-[52px] px-3.5 rounded-card bg-night-2 ring-1 ring-inset ring-[var(--line)] hover:bg-night-3 text-left text-[15px] font-medium"
      >
        <span className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-dust">
          <UserPlus size={16} />
        </span>
        Add friends to the group
      </button>
      <Grid sections={[{ key: 'all', title: 'In this group', rows: rows as Row[] }]} guildId={null} />
    </>
  );
}
