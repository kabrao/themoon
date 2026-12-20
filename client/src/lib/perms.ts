import { useStore, type State } from './store';
import { ALL_PERMISSIONS, Permissions, applyTimeout, hasPermission } from './types';

export function guildPerms(s: State, guildId: string | null | undefined): number {
  if (!guildId) return 0;
  const me = s.me;
  const g = s.guilds[guildId];
  if (!me || !g) return 0;
  if (g.ownerId === me.id) return ALL_PERMISSIONS;
  const roles = s.roles[guildId] ?? {};
  const mine = s.members[guildId]?.[me.id]?.roles ?? [];
  let p = 0;
  for (const r of Object.values(roles)) if (r.isDefault || mine.includes(r.id)) p |= r.permissions;
  // The server ends timeouts on time and sends the update, so no clock is needed here.
  return applyTimeout(p & Permissions.ADMINISTRATOR ? ALL_PERMISSIONS : p, s.members[guildId]?.[me.id]?.timeoutUntil);
}

export function highestPosition(s: State, guildId: string, userId: string): number {
  const g = s.guilds[guildId];
  if (g?.ownerId === userId) return Number.POSITIVE_INFINITY;
  const roles = s.roles[guildId] ?? {};
  let h = 0;
  for (const id of s.members[guildId]?.[userId]?.roles ?? []) {
    const r = roles[id];
    if (r && r.position > h) h = r.position;
  }
  return h;
}

/** Can I moderate this member (kick/ban/manage roles)? */
export function canModerate(s: State, guildId: string, targetId: string): boolean {
  const me = s.me?.id;
  if (!me || targetId === s.guilds[guildId]?.ownerId) return false;
  if (s.guilds[guildId]?.ownerId === me) return true;
  return highestPosition(s, guildId, me) > highestPosition(s, guildId, targetId);
}

export function useGuildPerms(guildId: string | null | undefined): number {
  return useStore((s) => guildPerms(s, guildId));
}

export function can(perms: number, perm: number) {
  return hasPermission(perms, perm);
}

export { Permissions };
