import { ALL_PERMISSIONS, Permissions, applyTimeout, hasPermission } from '../../shared/types';
import { one, q, type Db, pool } from './db';
import { forbidden, notFound } from './lib/errors';

export interface GuildAccess {
  guild: any;
  member: any;
  userId: string;
  isOwner: boolean;
  /** all roles in the guild */
  roles: any[];
  /** this member's role ids (excluding @everyone) */
  roleIds: string[];
  perms: number;
  /** position of the member's highest role (0 = only @everyone); owner = Infinity */
  highest: number;
}

export function computePermissions(isOwner: boolean, roles: any[], memberRoleIds: string[]): number {
  if (isOwner) return ALL_PERMISSIONS;
  let perms = 0;
  const set = new Set(memberRoleIds);
  for (const r of roles) if (r.is_default || set.has(r.id)) perms |= Number(r.permissions);
  if (perms & Permissions.ADMINISTRATOR) return ALL_PERMISSIONS;
  return perms;
}

export function highestPosition(isOwner: boolean, roles: any[], memberRoleIds: string[]): number {
  if (isOwner) return Number.POSITIVE_INFINITY;
  const set = new Set(memberRoleIds);
  let h = 0;
  for (const r of roles) if (set.has(r.id) && r.position > h) h = r.position;
  return h;
}

/** Load the caller's membership + permissions in a guild. 404 if they're not a member. */
export async function guildAccess(guildId: string, userId: string, db: Db = pool): Promise<GuildAccess> {
  const guild = await one('select * from guilds where id = $1', [guildId], db);
  if (!guild) throw notFound('Server not found.');
  const member = await one('select * from guild_members where guild_id = $1 and user_id = $2', [guildId, userId], db);
  if (!member) throw notFound('Server not found.');
  const [roles, mr] = await Promise.all([
    q('select * from roles where guild_id = $1', [guildId], db),
    q('select role_id from member_roles where guild_id = $1 and user_id = $2', [guildId, userId], db),
  ]);
  const roleIds = mr.map((r) => r.role_id);
  const isOwner = guild.owner_id === userId;
  return {
    guild,
    member,
    userId,
    isOwner,
    roles,
    roleIds,
    perms: applyTimeout(computePermissions(isOwner, roles, roleIds), member.timeout_until ? new Date(member.timeout_until).toISOString() : null),
    highest: highestPosition(isOwner, roles, roleIds),
  };
}

export function requirePerm(access: { perms: number }, perm: number, message?: string) {
  if (!hasPermission(access.perms, perm)) throw forbidden(message);
}

/** Can `actor` moderate (kick/ban/edit roles of) the target member? */
export async function assertCanModerate(actor: GuildAccess, targetUserId: string, db: Db = pool) {
  if (targetUserId === actor.guild.owner_id) throw forbidden("You can't do that to the server owner.");
  if (actor.isOwner) return;
  const mr = await q('select role_id from member_roles where guild_id = $1 and user_id = $2', [actor.guild.id, targetUserId], db);
  const targetHighest = highestPosition(false, actor.roles, mr.map((r) => r.role_id));
  if (targetHighest >= actor.highest) throw forbidden('That member has a role equal to or higher than yours.');
}

const DM_PERMS =
  Permissions.SEND_MESSAGES |
  Permissions.ATTACH_FILES |
  Permissions.ADD_REACTIONS |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.VIDEO |
  Permissions.MENTION_EVERYONE;

export interface ChannelAccess {
  channel: any;
  isDm: boolean;
  guild: GuildAccess | null;
  recipientIds: string[];
  perms: number;
}

/** Can the user see this channel? Returns its info and their permissions in it. 404 otherwise. */
export async function channelAccess(channelId: string, userId: string, db: Db = pool): Promise<ChannelAccess> {
  const channel = await one('select * from channels where id = $1', [channelId], db);
  if (!channel) throw notFound('Channel not found.');
  if (channel.type === 'dm' || channel.type === 'group_dm') {
    const rec = await q('select user_id from channel_recipients where channel_id = $1', [channelId], db);
    const recipientIds = rec.map((r) => r.user_id);
    if (!recipientIds.includes(userId)) throw notFound('Channel not found.');
    return { channel, isDm: true, guild: null, recipientIds, perms: DM_PERMS };
  }
  const guild = await guildAccess(channel.guild_id, userId, db).catch(() => null);
  if (!guild) throw notFound('Channel not found.');
  return { channel, isDm: false, guild, recipientIds: [], perms: guild.perms };
}

/** IDs of everyone who can see a channel (guild members, or DM recipients). */
export async function channelAudience(channel: any, db: Db = pool): Promise<string[]> {
  if (channel.guild_id) {
    return (await q('select user_id from guild_members where guild_id = $1', [channel.guild_id], db)).map((r) => r.user_id);
  }
  return (await q('select user_id from channel_recipients where channel_id = $1', [channel.id], db)).map((r) => r.user_id);
}

/** Do two users share at least one server, or are they friends? (used for DMs + profile visibility) */
export async function areConnected(a: string, b: string, db: Db = pool): Promise<boolean> {
  if (a === b) return true;
  const row = await one(
    `select 1 where exists (
        select 1 from guild_members m1 join guild_members m2 on m1.guild_id = m2.guild_id
         where m1.user_id = $1 and m2.user_id = $2)
      or exists (select 1 from relationships where user_id = $1 and other_id = $2 and type = 'friend')
      or exists (select 1 from channel_recipients r1 join channel_recipients r2 on r1.channel_id = r2.channel_id
         where r1.user_id = $1 and r2.user_id = $2)`,
    [a, b],
    db,
  );
  return !!row;
}

// Small cache: "can user X see channel Y" so a chat full of images doesn't hammer the DB.
// Cleared for a person as soon as they lose access (kicked, banned, left, removed from a group, disabled).
const seeCache = new Map<string, number>();

export async function canSeeChannel(userId: string, channelId: string): Promise<boolean> {
  const key = `${userId}:${channelId}`;
  const until = seeCache.get(key);
  if (until && until > Date.now()) return true;
  try {
    await channelAccess(channelId, userId);
    if (seeCache.size > 20_000) seeCache.clear();
    seeCache.set(key, Date.now() + 60_000);
    return true;
  } catch {
    return false;
  }
}

export function forgetChannelAccess(userId: string) {
  const prefix = `${userId}:`;
  for (const k of seeCache.keys()) if (k.startsWith(prefix)) seeCache.delete(k);
}
