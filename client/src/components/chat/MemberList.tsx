import { Crown } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, jsonEq, roleColor, useStore, type State } from '../../lib/store';
import type { Channel, PresenceStatus } from '../../lib/types';
import { openProfile } from '../../lib/ui';
import { Avatar } from '../Avatar';
import { Tooltip } from '../ui';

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

function MemberRow({ row, guildId }: { row: Row; guildId: string | null }) {
  return (
    <button
      className={cn('press w-full flex items-center gap-3 h-11 px-2 rounded-xl hover:bg-white/[0.04] text-left', row.status === 'offline' && 'opacity-45 hover:opacity-100')}
      onClick={(e) => openProfile({ userId: row.id, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'left' })}
    >
      <Avatar userId={row.id} size={32} status={row.status} cutout="var(--color-night-2)" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <span className="truncate text-[15px] font-medium" style={{ color: row.color }}>
            {row.name}
          </span>
          {row.owner ? (
            <Tooltip label="Server owner">
              <Crown size={14} className="text-amber shrink-0" />
            </Tooltip>
          ) : null}
        </span>
        {row.custom ? <span className="block text-xs text-shade truncate">{row.custom}</span> : null}
      </span>
    </button>
  );
}

export function MemberList({ guildId }: { guildId: string }) {
  const sections = useStore((s) => buildSections(s, guildId), jsonEq);
  return (
    <aside className="slide-in-right w-64 shrink-0 border-l border-white/[0.05] overflow-y-auto scroll-thin px-2 pb-4 max-lg:hidden" aria-label="Members">
      {sections.map((sec) => (
        <section key={sec.key}>
          <h3 className="px-2 pt-5 pb-1.5 text-[12.5px] font-medium text-shade truncate">
            {sec.title} <span className="text-shade/70 tabular-nums">{sec.rows.length}</span>
          </h3>
          <div className="stagger">
            {sec.rows.map((r) => (
              <MemberRow key={r.id} row={r} guildId={guildId} />
            ))}
          </div>
        </section>
      ))}
    </aside>
  );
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
  return (
    <aside className="slide-in-right w-64 shrink-0 border-l border-white/[0.05] overflow-y-auto scroll-thin px-2 pb-4 max-lg:hidden" aria-label="Group members">
      <h3 className="px-2 pt-5 pb-1.5 text-[13px] font-medium text-shade">
        Members <span className="tabular-nums">{rows.length}</span>
      </h3>
      {rows.map((r) => (
        <MemberRow key={r.id} row={r as Row} guildId={null} />
      ))}
    </aside>
  );
}
