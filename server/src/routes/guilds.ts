import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { EMOJI_NAME_REGEX, Limits, PERMISSION_INFO, Permissions, TIMEOUT_MAX_MINUTES, hasPermission, type Ban, type InvitePreview } from '../../../shared/types';
import { assertCanModerate, computePermissions, guildAccess, requirePerm } from '../access';
import { me } from '../auth';
import { one, q, tx } from '../db';
import { badRequest, conflict, forbidden, notFound, parse } from '../lib/errors';
import { limit } from '../lib/rateLimit';
import { isSnowflake, snowflake } from '../lib/snowflake';
import { log } from '../lib/log';
import { deleteVoiceRoom, removeFromVoiceRooms } from '../livekit';
import { dropVoice, dropVoiceForChannel, emitToGuild, presenceOf, refreshVoicePermissions } from '../realtime';
import { toChannel, toEmoji, toGuild, toInvite, toMember, toPublicUser, toRole } from '../serialize';
import { createGuild, deleteGuild, findUsableInvite, joinGuild, removeMember } from '../services/guilds';
import { logAudit, readAudit } from '../services/audit';
import { cleanupTmp, processEmoji, processProfileImage, removeAttachmentFiles, removeChannelFiles, removeKeyFiles } from '../storage';
import { idParam, imageUpload } from './util';

export const guildsRouter = Router();

const nameSchema = z.string().trim().min(1, 'Give it a name.').max(Limits.GUILD_NAME_MAX);

// ------------------------------------------------------------------ guilds

guildsRouter.post('/guilds', limit({ bucket: 'create-guild', max: 10, windowMs: 3_600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(z.object({ name: nameSchema }), req.body);
  const count = await one<{ n: number }>('select count(*)::int as n from guild_members where user_id = $1', [userId]);
  if ((count?.n ?? 0) >= 100) throw badRequest("You're in too many servers (100 max).");
  const bundle = await createGuild(userId, b.name);
  res.status(201).json(bundle);
});

guildsRouter.patch('/guilds/:guildId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_GUILD);
  const b = parse(z.object({ name: nameSchema }), req.body);
  const row = await one('update guilds set name = $2 where id = $1 returning *', [a.guild.id, b.name]);
  emitToGuild(a.guild.id, 'guild:update', toGuild(row));
  if (b.name !== a.guild.name) void logAudit(a.guild.id, a.userId, 'space.update', null, { what: 'name', from: a.guild.name, to: b.name });
  res.json(toGuild(row));
});

guildsRouter.post('/guilds/:guildId/icon', imageUpload, async (req, res) => {
  try {
    const a = await guildAccess(idParam(req, 'guildId'), me(req));
    requirePerm(a, Permissions.MANAGE_GUILD);
    if (!req.file) throw badRequest('No file uploaded.');
    const { key, animated } = await processProfileImage(req.file.path, 'icon', a.guild.id);
    const row = await one('update guilds set icon = $2, icon_animated = $3 where id = $1 returning *', [a.guild.id, key, animated]);
    await removeKeyFiles(a.guild.icon);
    emitToGuild(a.guild.id, 'guild:update', toGuild(row));
    void logAudit(a.guild.id, a.userId, 'space.update', null, { what: 'icon' });
    res.json(toGuild(row));
  } finally {
    await cleanupTmp(req.file ? [req.file] : undefined);
  }
});

guildsRouter.delete('/guilds/:guildId/icon', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_GUILD);
  const row = await one('update guilds set icon = null, icon_animated = false where id = $1 returning *', [a.guild.id]);
  await removeKeyFiles(a.guild.icon);
  emitToGuild(a.guild.id, 'guild:update', toGuild(row));
  res.json(toGuild(row));
});

guildsRouter.delete('/guilds/:guildId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  if (!a.isOwner) throw forbidden('Only the server owner can delete the server.');
  await deleteGuild(a.guild.id);
  res.json({ ok: true });
});

guildsRouter.post('/guilds/:guildId/transfer', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  if (!a.isOwner) throw forbidden('Only the server owner can transfer ownership.');
  const b = parse(z.object({ userId: z.string().refine(isSnowflake) }), req.body);
  const target = await one('select 1 from guild_members where guild_id = $1 and user_id = $2', [a.guild.id, b.userId]);
  if (!target) throw notFound('That member is not in this server.');
  const row = await one('update guilds set owner_id = $2 where id = $1 returning *', [a.guild.id, b.userId]);
  emitToGuild(a.guild.id, 'guild:update', toGuild(row));
  void refreshVoicePermissions(a.guild.id);
  void logAudit(a.guild.id, a.userId, 'space.transfer', b.userId);
  res.json(toGuild(row));
});

// ------------------------------------------------------------------ members

guildsRouter.delete('/guilds/:guildId/members/:userId', async (req, res) => {
  const actorId = me(req);
  const guildId = idParam(req, 'guildId');
  const raw = req.params.userId;
  const targetId = raw === '@me' ? actorId : idParam(req, 'userId');
  const a = await guildAccess(guildId, actorId);
  if (targetId === actorId) {
    if (a.isOwner) throw badRequest('Transfer ownership or delete the server before leaving.');
    await removeMember(guildId, actorId, 'You left the server.', { keepInvites: true });
    return res.json({ ok: true });
  }
  requirePerm(a, Permissions.KICK_MEMBERS);
  const target = await one('select 1 from guild_members where guild_id = $1 and user_id = $2', [guildId, targetId]);
  if (!target) throw notFound('That member is not in this server.');
  await assertCanModerate(a, targetId);
  const kb = parse(z.object({ reason: z.string().trim().max(500).optional() }), req.query ?? {});
  await removeMember(guildId, targetId, 'You were removed from the space.');
  void logAudit(guildId, actorId, 'member.kick', targetId, { reason: kb.reason || null });
  res.json({ ok: true });
});

const memberPatchSchema = z.object({
  nickname: z.string().trim().max(Limits.NICKNAME_MAX).nullable().optional(),
  roles: z.array(z.string().refine(isSnowflake)).max(50).optional(),
});

guildsRouter.patch('/guilds/:guildId/members/:userId', async (req, res) => {
  const actorId = me(req);
  const guildId = idParam(req, 'guildId');
  const targetId = req.params.userId === '@me' ? actorId : idParam(req, 'userId');
  const a = await guildAccess(guildId, actorId);
  const b = parse(memberPatchSchema, req.body);
  const member = await one('select * from guild_members where guild_id = $1 and user_id = $2', [guildId, targetId]);
  if (!member) throw notFound('That member is not in this server.');

  // Check everything first, so a refused role change doesn't leave a half-saved nickname.
  if (b.nickname !== undefined) {
    if (targetId === actorId) requirePerm(a, Permissions.CHANGE_NICKNAME);
    else {
      requirePerm(a, Permissions.MANAGE_NICKNAMES);
      await assertCanModerate(a, targetId);
    }
  }
  if (b.roles !== undefined) requirePerm(a, Permissions.MANAGE_ROLES);

  let wantedRoles: Set<string> | null = null;
  let currentRoles: string[] = [];
  if (b.roles !== undefined) {
    if (targetId !== actorId) await assertCanModerate(a, targetId);
    const current = (await q('select role_id from member_roles where guild_id = $1 and user_id = $2', [guildId, targetId])).map(
      (r) => r.role_id as string,
    );
    currentRoles = current;
    const wanted = new Set(b.roles);
    const byId = new Map(a.roles.map((r) => [r.id, r]));
    for (const id of wanted) {
      const r = byId.get(id);
      if (!r || r.is_default) throw badRequest('Unknown role.');
    }
    // You can only add/remove roles that are below your own highest role.
    const changed = [...wanted].filter((id) => !current.includes(id)).concat(current.filter((id) => !wanted.has(id)));
    for (const id of changed) {
      const r = byId.get(id);
      if (r && !a.isOwner && r.position >= a.highest) throw forbidden(`You can't give or take the "${r.name}" role.`);
      // Roles can sit below yours and still hold powers you don't have (new roles start at the
      // bottom). Giving one of those away would let a mod hand out, or take, more than they have.
      if (r && !a.isOwner && !hasPermission(a.perms, Permissions.ADMINISTRATOR) && (Number(r.permissions) & ~a.perms) !== 0) {
        throw forbidden(`The "${r.name}" role has powers you don't have, so you can't give or take it.`);
      }
    }
    wantedRoles = wanted;
  }

  if (b.nickname !== undefined) {
    await q('update guild_members set nickname = $3 where guild_id = $1 and user_id = $2', [guildId, targetId, b.nickname || null]);
    if (targetId !== actorId && (b.nickname || null) !== (member.nickname ?? null)) {
      void logAudit(guildId, actorId, 'member.nickname', targetId, { from: member.nickname ?? null, to: b.nickname || null });
    }
  }
  if (wantedRoles) {
    const wanted = wantedRoles;
    const before = new Set(currentRoles);
    const names = (ids: string[]) => ids.map((id) => a.roles.find((r) => r.id === id)?.name ?? '?');
    const added = names([...wanted].filter((id) => !before.has(id)));
    const removed = names([...before].filter((id) => !wanted.has(id)));
    if (added.length || removed.length) void logAudit(guildId, actorId, 'member.roles', targetId, { added, removed });
    await tx(async (c) => {
      await c.query('delete from member_roles where guild_id = $1 and user_id = $2', [guildId, targetId]);
      for (const id of wanted) {
        await c.query('insert into member_roles (guild_id, user_id, role_id) values ($1, $2, $3)', [guildId, targetId, id]);
      }
    });
  }

  const updated = await one('select * from guild_members where guild_id = $1 and user_id = $2', [guildId, targetId]);
  const roleIds = (await q('select role_id from member_roles where guild_id = $1 and user_id = $2', [guildId, targetId])).map(
    (r) => r.role_id,
  );
  const m = toMember(updated, roleIds);
  emitToGuild(guildId, 'member:update', m);
  if (wantedRoles) void refreshVoicePermissions(guildId, targetId);
  res.json(m);
});

guildsRouter.post('/guilds/:guildId/members/:userId/voice-disconnect', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  const targetId = idParam(req, 'userId');
  requirePerm(a, Permissions.MOVE_MEMBERS);
  if (targetId !== a.userId) await assertCanModerate(a, targetId);
  await dropVoice(targetId, { forceLeave: 'You were disconnected from voice by a moderator.', onlyGuildId: a.guild.id });
  // Cut the media connection in every voice channel here, even if the app doesn't show them in one
  // (a dropped socket or a token they never used to join through the app).
  const voiceChannels = await q<{ id: string }>(`select id from channels where guild_id = $1 and type = 'voice'`, [a.guild.id]);
  await removeFromVoiceRooms(voiceChannels.map((c) => c.id), targetId);
  if (targetId !== a.userId) void logAudit(a.guild.id, a.userId, 'member.disconnect', targetId);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ timeouts

/** When a timeout runs out, tell everyone and give the person their voice back (best effort; also on restart). */
const timeoutTimers = new Map<string, NodeJS.Timeout>();
export function scheduleTimeoutEnd(guildId: string, userId: string, until: Date | null) {
  const key = `${guildId}:${userId}`;
  clearTimeout(timeoutTimers.get(key));
  timeoutTimers.delete(key);
  if (!until) return;
  // setTimeout can't wait more than ~24.8 days; check again then if it's longer.
  const wait = Math.min(until.getTime() - Date.now() + 500, 2 ** 31 - 1);
  if (wait <= 0) return;
  timeoutTimers.set(
    key,
    setTimeout(() => {
      timeoutTimers.delete(key);
      void (async () => {
        const m = await one('select * from guild_members where guild_id = $1 and user_id = $2', [guildId, userId]);
        if (!m?.timeout_until) return;
        if (new Date(m.timeout_until).getTime() > Date.now()) return scheduleTimeoutEnd(guildId, userId, new Date(m.timeout_until));
        await q('update guild_members set timeout_until = null where guild_id = $1 and user_id = $2', [guildId, userId]);
        const roleIds = (await q('select role_id from member_roles where guild_id = $1 and user_id = $2', [guildId, userId])).map((r) => r.role_id);
        emitToGuild(guildId, 'member:update', toMember({ ...m, timeout_until: null }, roleIds));
        await refreshVoicePermissions(guildId, userId);
      })().catch((e) => log.warn('timeout end failed', e));
    }, wait).unref(),
  );
}

/** At startup: pick up timeouts that are still running. */
export async function resumeTimeouts() {
  const rows = await q('select guild_id, user_id, timeout_until from guild_members where timeout_until is not null');
  for (const r of rows) {
    const until = new Date(r.timeout_until);
    if (until.getTime() <= Date.now()) {
      await q('update guild_members set timeout_until = null where guild_id = $1 and user_id = $2', [r.guild_id, r.user_id]);
    } else scheduleTimeoutEnd(r.guild_id, r.user_id, until);
  }
}

async function emitMember(guildId: string, userId: string) {
  const m = await one('select * from guild_members where guild_id = $1 and user_id = $2', [guildId, userId]);
  if (!m) return null;
  const roleIds = (await q('select role_id from member_roles where guild_id = $1 and user_id = $2', [guildId, userId])).map((r) => r.role_id);
  const out = toMember(m, roleIds);
  emitToGuild(guildId, 'member:update', out);
  return out;
}

guildsRouter.put('/guilds/:guildId/members/:userId/timeout', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  const targetId = idParam(req, 'userId');
  requirePerm(a, Permissions.KICK_MEMBERS);
  if (targetId === a.userId) throw badRequest("You can't time yourself out.");
  const b = parse(
    z.object({ minutes: z.number().int().min(1).max(TIMEOUT_MAX_MINUTES), reason: z.string().trim().max(500).default('') }),
    req.body ?? {},
  );
  const target = await one('select * from guild_members where guild_id = $1 and user_id = $2', [a.guild.id, targetId]);
  if (!target) throw notFound('That person is not in this space.');
  await assertCanModerate(a, targetId);
  const theirRoles = (await q('select role_id from member_roles where guild_id = $1 and user_id = $2', [a.guild.id, targetId])).map((r) => r.role_id);
  if (hasPermission(computePermissions(false, a.roles, theirRoles), Permissions.ADMINISTRATOR)) {
    throw forbidden("Admins can't be timed out. Take away their admin role first.");
  }
  const until = new Date(Date.now() + b.minutes * 60_000);
  await q('update guild_members set timeout_until = $3 where guild_id = $1 and user_id = $2', [a.guild.id, targetId, until]);
  const m = await emitMember(a.guild.id, targetId);
  scheduleTimeoutEnd(a.guild.id, targetId, until);
  void refreshVoicePermissions(a.guild.id, targetId);
  void logAudit(a.guild.id, a.userId, 'member.timeout', targetId, { minutes: b.minutes, until: until.toISOString(), reason: b.reason || null });
  res.json(m);
});

guildsRouter.delete('/guilds/:guildId/members/:userId/timeout', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  const targetId = idParam(req, 'userId');
  requirePerm(a, Permissions.KICK_MEMBERS);
  const target = await one('select * from guild_members where guild_id = $1 and user_id = $2', [a.guild.id, targetId]);
  if (!target) throw notFound('That person is not in this space.');
  if (targetId !== a.userId) await assertCanModerate(a, targetId);
  else throw forbidden('Ask someone else to end your timeout.');
  await q('update guild_members set timeout_until = null where guild_id = $1 and user_id = $2', [a.guild.id, targetId]);
  const m = await emitMember(a.guild.id, targetId);
  scheduleTimeoutEnd(a.guild.id, targetId, null);
  void refreshVoicePermissions(a.guild.id, targetId);
  if (target.timeout_until && new Date(target.timeout_until).getTime() > Date.now()) {
    void logAudit(a.guild.id, a.userId, 'member.timeout_end', targetId);
  }
  res.json(m);
});

// ------------------------------------------------------------------ history

/** Who can read a space's history: anyone who can change something in it. */
const HISTORY_PERMS =
  Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES | Permissions.MANAGE_CHANNELS | Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS;

guildsRouter.get('/guilds/:guildId/history', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  if (!hasPermission(a.perms, Permissions.ADMINISTRATOR) && (a.perms & HISTORY_PERMS) === 0) {
    throw forbidden('Only people who manage this space can see its history.');
  }
  const b = parse(
    z.object({
      before: z.string().refine(isSnowflake).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      kind: z.enum(['member', 'role', 'space', 'channel', 'invite', 'emoji']).optional(),
      userId: z.string().refine(isSnowflake).optional(),
    }),
    req.query ?? {},
  );
  const entries = await readAudit(a.guild.id, { before: b.before, limit: b.limit, action: b.kind ? `${b.kind}.` : undefined, userId: b.userId });
  const ids = [...new Set(entries.flatMap((e) => [e.actorId, e.targetUserId]).filter((x): x is string => !!x))];
  const users = ids.length ? await q('select * from users where id = any($1::bigint[])', [ids]) : [];
  res.json({ entries, users: users.map(toPublicUser) });
});

// ------------------------------------------------------------------ bans

guildsRouter.get('/guilds/:guildId/bans', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.BAN_MEMBERS);
  const rows = await q(
    `select b.reason, b.created_at, u.* from guild_bans b join users u on u.id = b.user_id
      where b.guild_id = $1 order by b.created_at desc`,
    [a.guild.id],
  );
  const out: Ban[] = rows.map((r) => ({ user: toPublicUser(r), reason: r.reason, createdAt: r.created_at.toISOString() }));
  res.json(out);
});

guildsRouter.put('/guilds/:guildId/bans/:userId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  const targetId = idParam(req, 'userId');
  requirePerm(a, Permissions.BAN_MEMBERS);
  if (targetId === a.userId) throw badRequest("You can't ban yourself.");
  const b = parse(
    z.object({ reason: z.string().max(500).default(''), deleteMessageHours: z.number().int().min(0).max(168).default(0) }),
    req.body ?? {},
  );
  const isMember = await one('select 1 from guild_members where guild_id = $1 and user_id = $2', [a.guild.id, targetId]);
  if (isMember) await assertCanModerate(a, targetId);
  else if (targetId === a.guild.owner_id) throw forbidden("You can't ban the server owner.");
  const user = await one('select id from users where id = $1', [targetId]);
  if (!user) throw notFound('User not found.');
  await q(
    `insert into guild_bans (guild_id, user_id, reason, banned_by) values ($1, $2, $3, $4)
     on conflict (guild_id, user_id) do update set reason = $3, banned_by = $4`,
    [a.guild.id, targetId, b.reason, a.userId],
  );
  if (isMember) await removeMember(a.guild.id, targetId, 'You were banned from the space.');
  void logAudit(a.guild.id, a.userId, 'member.ban', targetId, { reason: b.reason || null, deletedHours: b.deleteMessageHours });
  if (b.deleteMessageHours > 0) {
    const files = await q(
      `select a.id, a.channel_id from attachments a join messages m on m.id = a.message_id
        where m.author_id = $1 and m.created_at > now() - make_interval(hours => $3)
          and m.channel_id in (select id from channels where guild_id = $2)`,
      [targetId, a.guild.id, b.deleteMessageHours],
    );
    const deleted = await q(
      `delete from messages where author_id = $1 and created_at > now() - make_interval(hours => $3)
         and channel_id in (select id from channels where guild_id = $2) returning id, channel_id`,
      [targetId, a.guild.id, b.deleteMessageHours],
    );
    for (const d of deleted) emitToGuild(a.guild.id, 'message:delete', { id: d.id, channelId: d.channel_id });
    for (const f of files) void removeAttachmentFiles(f.channel_id, f.id).catch((e) => log.warn('file cleanup failed', e));
  }
  res.json({ ok: true });
});

guildsRouter.delete('/guilds/:guildId/bans/:userId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.BAN_MEMBERS);
  const gone = await one('delete from guild_bans where guild_id = $1 and user_id = $2 returning user_id', [a.guild.id, idParam(req, 'userId')]);
  if (gone) void logAudit(a.guild.id, a.userId, 'member.unban', gone.user_id);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ roles

const roleSchema = z.object({
  name: z.string().trim().min(1).max(Limits.ROLE_NAME_MAX).optional(),
  color: z.number().int().min(0).max(0xffffff).nullable().optional(),
  permissions: z.number().int().min(0).max(0x7fffffff).optional(),
  hoist: z.boolean().optional(),
  mentionable: z.boolean().optional(),
});

/** Non-owners can't hand out permissions they don't have themselves. */
function clampPerms(a: { isOwner: boolean; perms: number }, requested: number, current = 0): number {
  if (a.isOwner || hasPermission(a.perms, Permissions.ADMINISTRATOR)) return requested;
  const added = requested & ~current;
  if ((added & ~a.perms) !== 0) throw forbidden("You can't give a role permissions you don't have.");
  return requested;
}

guildsRouter.post('/guilds/:guildId/roles', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_ROLES);
  const b = parse(roleSchema, req.body ?? {});
  if (a.roles.length >= 100) throw badRequest('Too many roles (100 max).');
  const perms = clampPerms(a, b.permissions ?? 0);
  const id = snowflake();
  // New roles go at the bottom (just above @everyone); everything else shifts up.
  const row = await tx(async (c) => {
    await c.query('update roles set position = position + 1 where guild_id = $1 and not is_default', [a.guild.id]);
    const { rows } = await c.query(
      `insert into roles (id, guild_id, name, color, permissions, position, hoist, mentionable)
       values ($1, $2, $3, $4, $5, 1, $6, $7) returning *`,
      [id, a.guild.id, b.name ?? 'new role', b.color ?? null, perms, b.hoist ?? false, b.mentionable ?? false],
    );
    return rows[0];
  });
  const all = await q('select * from roles where guild_id = $1', [a.guild.id]);
  for (const r of all) emitToGuild(a.guild.id, 'role:upsert', toRole(r));
  void logAudit(a.guild.id, a.userId, 'role.create', null, { role: row.name });
  res.status(201).json(toRole(row));
});

guildsRouter.patch('/guilds/:guildId/roles/:roleId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_ROLES);
  const role = a.roles.find((r) => r.id === req.params.roleId);
  if (!role) throw notFound('Role not found.');
  if (!a.isOwner && !role.is_default && role.position >= a.highest) throw forbidden("You can't edit a role at or above your highest role.");
  const b = parse(roleSchema, req.body ?? {});
  const name = role.is_default ? '@everyone' : (b.name ?? role.name);
  const perms = b.permissions !== undefined ? clampPerms(a, b.permissions, Number(role.permissions)) : Number(role.permissions);
  const row = await one(
    `update roles set name = $2, color = $3, permissions = $4, hoist = $5, mentionable = $6 where id = $1 returning *`,
    [
      role.id,
      name,
      role.is_default ? null : b.color !== undefined ? b.color : role.color,
      perms,
      role.is_default ? false : (b.hoist ?? role.hoist),
      role.is_default ? false : (b.mentionable ?? role.mentionable),
    ],
  );
  emitToGuild(a.guild.id, 'role:upsert', toRole(row));
  if (perms !== Number(role.permissions)) void refreshVoicePermissions(a.guild.id);
  {
    const changes: string[] = [];
    if (row.name !== role.name) changes.push('name');
    if ((row.color ?? null) !== (role.color ?? null)) changes.push('color');
    if (row.hoist !== role.hoist) changes.push('shown separately');
    if (row.mentionable !== role.mentionable) changes.push('mentionable');
    const was = Number(role.permissions);
    const added = PERMISSION_INFO.filter((p) => perms & Permissions[p.key] && !(was & Permissions[p.key])).map((p) => p.label);
    const removed = PERMISSION_INFO.filter((p) => !(perms & Permissions[p.key]) && was & Permissions[p.key]).map((p) => p.label);
    if (changes.length || added.length || removed.length) {
      void logAudit(a.guild.id, a.userId, 'role.update', null, {
        role: row.name,
        ...(row.name !== role.name ? { from: role.name } : {}),
        changes,
        added,
        removed,
      });
    }
  }
  res.json(toRole(row));
});

guildsRouter.patch('/guilds/:guildId/roles', async (req, res) => {
  // Reorder: body = role ids from highest to lowest (excluding @everyone)
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_ROLES);
  const b = parse(z.object({ order: z.array(z.string().refine(isSnowflake)).max(100) }), req.body);
  const roles = a.roles.filter((r) => !r.is_default);
  const ids = new Set(roles.map((r) => r.id));
  if (b.order.length !== roles.length || !b.order.every((id) => ids.has(id))) throw badRequest('Role list is out of date. Refresh and try again.');
  const newPos = new Map(b.order.map((id, i) => [id, b.order.length - i]));
  if (!a.isOwner) {
    // Roles at/above your highest can't move, and nothing can be moved above it.
    for (const r of roles) {
      const moved = newPos.get(r.id) !== r.position;
      if (moved && (r.position >= a.highest || newPos.get(r.id)! >= a.highest)) {
        throw forbidden("You can only reorder roles below your highest role.");
      }
    }
  }
  await tx(async (c) => {
    for (const [id, pos] of newPos) await c.query('update roles set position = $2 where id = $1', [id, pos]);
  });
  const all = await q('select * from roles where guild_id = $1', [a.guild.id]);
  for (const r of all) emitToGuild(a.guild.id, 'role:upsert', toRole(r));
  res.json(all.map(toRole));
});

guildsRouter.delete('/guilds/:guildId/roles/:roleId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_ROLES);
  const role = a.roles.find((r) => r.id === req.params.roleId);
  if (!role) throw notFound('Role not found.');
  if (role.is_default) throw badRequest("The @everyone role can't be deleted.");
  if (!a.isOwner && role.position >= a.highest) throw forbidden("You can't delete a role at or above your highest role.");
  const holders = await q('select user_id from member_roles where role_id = $1', [role.id]);
  await tx(async (c) => {
    await c.query('delete from roles where id = $1', [role.id]);
    await c.query('update roles set position = position - 1 where guild_id = $1 and position > $2 and not is_default', [
      a.guild.id,
      role.position,
    ]);
  });
  emitToGuild(a.guild.id, 'role:delete', { id: role.id, guildId: a.guild.id });
  const all = await q('select * from roles where guild_id = $1', [a.guild.id]);
  for (const r of all) emitToGuild(a.guild.id, 'role:upsert', toRole(r));
  for (const h of holders) {
    const m = await one('select * from guild_members where guild_id = $1 and user_id = $2', [a.guild.id, h.user_id]);
    if (!m) continue;
    const roleIds = (await q('select role_id from member_roles where guild_id = $1 and user_id = $2', [a.guild.id, h.user_id])).map(
      (r) => r.role_id,
    );
    emitToGuild(a.guild.id, 'member:update', toMember(m, roleIds));
  }
  if (holders.length) void refreshVoicePermissions(a.guild.id);
  void logAudit(a.guild.id, a.userId, 'role.delete', null, { role: role.name, holders: holders.length });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ invites

const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function inviteCode(len = 8) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}

guildsRouter.post('/guilds/:guildId/invites', limit({ bucket: 'invite', max: 30, windowMs: 600_000 }), async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.CREATE_INVITE);
  const b = parse(
    z.object({
      maxAgeSeconds: z.number().int().min(0).max(30 * 86400).default(7 * 86400),
      maxUses: z.number().int().min(0).max(1000).default(0),
    }),
    req.body ?? {},
  );
  const expires = b.maxAgeSeconds > 0 ? new Date(Date.now() + b.maxAgeSeconds * 1000) : null;
  let row: any = null;
  for (let i = 0; i < 5 && !row; i++) {
    row = await one(
      `insert into invites (code, guild_id, inviter_id, max_uses, expires_at) values ($1, $2, $3, $4, $5)
       on conflict (code) do nothing returning *`,
      [inviteCode(), a.guild.id, a.userId, b.maxUses || null, expires],
    );
  }
  if (!row) throw conflict('Could not create an invite, try again.');
  void logAudit(a.guild.id, a.userId, 'invite.create', null, { code: row.code });
  res.status(201).json(toInvite(row));
});

guildsRouter.get('/guilds/:guildId/invites', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  // People who manage the space see every invite; everyone else sees the ones they made.
  const all = hasPermission(a.perms, Permissions.MANAGE_GUILD);
  if (!all) requirePerm(a, Permissions.CREATE_INVITE);
  const rows = await q(
    `select * from invites where guild_id = $1 and (expires_at is null or expires_at > now())
       and (max_uses is null or uses < max_uses) and ($2::bigint is null or inviter_id = $2) order by created_at desc`,
    [a.guild.id, all ? null : a.userId],
  );
  res.json(rows.map(toInvite));
});

guildsRouter.delete('/invites/:code', async (req, res) => {
  const userId = me(req);
  const inv = await one('select * from invites where code = $1', [String(req.params.code).slice(0, 40)]);
  if (!inv) throw notFound('Invite not found.');
  const a = await guildAccess(inv.guild_id, userId);
  if (inv.inviter_id !== userId) requirePerm(a, Permissions.MANAGE_GUILD);
  await q('delete from invites where code = $1', [inv.code]);
  void logAudit(inv.guild_id, userId, 'invite.delete', null, { code: inv.code });
  res.json({ ok: true });
});

/** Public: invite preview (used on the sign-up / join page). */
guildsRouter.get('/invites/:code', limit({ bucket: 'invite-preview', max: 60, windowMs: 60_000, key: (r) => r.ip || '?' }), async (req, res) => {
  const inv = await findUsableInvite(String(req.params.code));
  if (!inv) throw notFound('This invite is invalid or has expired.');
  const guild = await one('select * from guilds where id = $1', [inv.guild_id]);
  const inviter = inv.inviter_id ? await one('select * from users where id = $1', [inv.inviter_id]) : null;
  const members = await q('select user_id from guild_members where guild_id = $1', [inv.guild_id]);
  const body: InvitePreview = {
    code: inv.code,
    guild: { id: guild.id, name: guild.name, icon: guild.icon, iconAnimated: guild.icon_animated },
    inviter: inviter
      ? {
          id: inviter.id,
          username: inviter.username,
          displayName: inviter.display_name,
          avatar: inviter.avatar,
          avatarAnimated: inviter.avatar_animated,
        }
      : null,
    memberCount: members.length,
    onlineCount: members.filter((m) => presenceOf(m.user_id) !== 'offline').length,
    expiresAt: inv.expires_at ? inv.expires_at.toISOString() : null,
  };
  res.json(body);
});

guildsRouter.post('/invites/:code', limit({ bucket: 'invite-join', max: 20, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const inv = await findUsableInvite(String(req.params.code));
  if (!inv) throw notFound('This invite is invalid or has expired.');
  const count = await one<{ n: number }>('select count(*)::int as n from guild_members where user_id = $1', [userId]);
  if ((count?.n ?? 0) >= 100) throw badRequest("You're in too many servers (100 max).");
  const r = await joinGuild(inv.guild_id, userId, inv.code);
  res.json(r);
});

// ------------------------------------------------------------------ emojis

const emojiName = z
  .string()
  .trim()
  .min(Limits.EMOJI_NAME_MIN, 'Emoji names need at least 2 characters.')
  .max(Limits.EMOJI_NAME_MAX)
  .regex(EMOJI_NAME_REGEX, 'Emoji names can only use letters, numbers and _');

guildsRouter.post('/guilds/:guildId/emojis', imageUpload, async (req, res) => {
  try {
    const a = await guildAccess(idParam(req, 'guildId'), me(req));
    requirePerm(a, Permissions.MANAGE_EMOJIS);
    const b = parse(z.object({ name: emojiName }), req.body ?? {});
    if (!req.file) throw badRequest('No file uploaded.');
    if (req.file.size > 2 * 1024 * 1024) throw badRequest('Emoji files can be at most 2 MB.');
    const count = await one<{ n: number }>('select count(*)::int as n from emojis where guild_id = $1', [a.guild.id]);
    if ((count?.n ?? 0) >= Limits.MAX_GUILD_EMOJIS) throw badRequest(`This server already has ${Limits.MAX_GUILD_EMOJIS} emojis.`);
    const taken = await one('select 1 from emojis where guild_id = $1 and name = $2', [a.guild.id, b.name]);
    if (taken) throw conflict('There is already an emoji with that name.');
    const id = snowflake();
    const { animated } = await processEmoji(req.file.path, id);
    const row = await one(
      'insert into emojis (id, guild_id, name, animated, creator_id) values ($1, $2, $3, $4, $5) returning *',
      [id, a.guild.id, b.name, animated, a.userId],
    );
    emitToGuild(a.guild.id, 'emoji:upsert', toEmoji(row));
    void logAudit(a.guild.id, a.userId, 'emoji.create', null, { emoji: row.name });
    res.status(201).json(toEmoji(row));
  } finally {
    await cleanupTmp(req.file ? [req.file] : undefined);
  }
});

guildsRouter.patch('/guilds/:guildId/emojis/:emojiId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_EMOJIS);
  const b = parse(z.object({ name: emojiName }), req.body);
  const taken = await one('select 1 from emojis where guild_id = $1 and name = $2 and id <> $3', [a.guild.id, b.name, idParam(req, 'emojiId')]);
  if (taken) throw conflict('There is already an emoji with that name.');
  const row = await one('update emojis set name = $3 where id = $2 and guild_id = $1 returning *', [a.guild.id, idParam(req, 'emojiId'), b.name]);
  if (!row) throw notFound('Emoji not found.');
  emitToGuild(a.guild.id, 'emoji:upsert', toEmoji(row));
  res.json(toEmoji(row));
});

guildsRouter.delete('/guilds/:guildId/emojis/:emojiId', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_EMOJIS);
  const row = await one('delete from emojis where id = $2 and guild_id = $1 returning *', [a.guild.id, idParam(req, 'emojiId')]);
  if (!row) throw notFound('Emoji not found.');
  // keep the file around for a while? No: messages show the :name: text if the image is gone.
  await removeKeyFiles(`emojis/${row.id}`);
  emitToGuild(a.guild.id, 'emoji:delete', { id: row.id, guildId: a.guild.id });
  void logAudit(a.guild.id, a.userId, 'emoji.delete', null, { emoji: row.name });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ channels

export function normalizeChannelName(type: string, name: string): string {
  const n = name.trim();
  if (type !== 'text') return n.slice(0, Limits.CHANNEL_NAME_MAX);
  return n
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}_-]/gu, '')
    .replace(/-{2,}/g, '-')
    .slice(0, Limits.CHANNEL_NAME_MAX);
}

guildsRouter.post('/guilds/:guildId/channels', async (req, res) => {
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_CHANNELS);
  const b = parse(
    z.object({
      name: z.string().trim().min(1).max(Limits.CHANNEL_NAME_MAX),
      type: z.enum(['text', 'voice', 'category']),
      parentId: z.string().refine(isSnowflake).nullable().optional(),
      topic: z.string().max(Limits.TOPIC_MAX).optional(),
    }),
    req.body,
  );
  const name = normalizeChannelName(b.type, b.name);
  if (!name) throw badRequest('That channel name has no usable characters.');
  let parentId: string | null = null;
  if (b.parentId && b.type !== 'category') {
    const parent = await one(`select id from channels where id = $1 and guild_id = $2 and type = 'category'`, [b.parentId, a.guild.id]);
    if (!parent) throw badRequest('Category not found.');
    parentId = parent.id;
  }
  const count = await one<{ n: number }>('select count(*)::int as n from channels where guild_id = $1', [a.guild.id]);
  if ((count?.n ?? 0) >= 300) throw badRequest('Too many channels (300 max).');
  const pos = await one<{ p: number }>(
    `select coalesce(max(position), -1)::int + 1 as p from channels where guild_id = $1 and
       (case when $2::text = 'category' then type = 'category' else parent_id is not distinct from $3::bigint and type <> 'category' end)`,
    [a.guild.id, b.type, parentId],
  );
  const row = await one(
    `insert into channels (id, guild_id, type, name, topic, parent_id, position) values ($1, $2, $3, $4, $5, $6, $7) returning *`,
    [snowflake(), a.guild.id, b.type, name, b.topic ?? '', parentId, pos?.p ?? 0],
  );
  emitToGuild(a.guild.id, 'channel:create', toChannel(row));
  void logAudit(a.guild.id, a.userId, 'channel.create', null, { name: row.name, type: row.type });
  res.status(201).json(toChannel(row));
});

guildsRouter.patch('/guilds/:guildId/channels', async (req, res) => {
  // Bulk reorder / move between categories.
  const a = await guildAccess(idParam(req, 'guildId'), me(req));
  requirePerm(a, Permissions.MANAGE_CHANNELS);
  const b = parse(
    z.object({
      channels: z
        .array(z.object({ id: z.string().refine(isSnowflake), position: z.number().int().min(0).max(1000), parentId: z.string().refine(isSnowflake).nullable().optional() }))
        .max(300),
    }),
    req.body,
  );
  const rows = await q('select * from channels where guild_id = $1', [a.guild.id]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const c of b.channels) {
    const ch = byId.get(c.id);
    if (!ch) throw badRequest('Unknown channel.');
    if (c.parentId !== undefined && c.parentId !== null) {
      const p = byId.get(c.parentId);
      if (!p || p.type !== 'category' || ch.type === 'category') throw badRequest('Bad category.');
    }
  }
  await tx(async (c) => {
    for (const ch of b.channels) {
      if (ch.parentId !== undefined) {
        await c.query('update channels set position = $2, parent_id = $3 where id = $1', [ch.id, ch.position, ch.parentId]);
      } else {
        await c.query('update channels set position = $2 where id = $1', [ch.id, ch.position]);
      }
    }
  });
  const updated = await q('select * from channels where guild_id = $1 and id = any($2::bigint[])', [a.guild.id, b.channels.map((c) => c.id)]);
  for (const r of updated) emitToGuild(a.guild.id, 'channel:update', toChannel(r));
  res.json(updated.map((r) => toChannel(r)));
});

export async function deleteGuildChannel(a: { guild: any }, channel: any) {
  if (channel.type === 'voice') {
    await dropVoiceForChannel(channel.id, 'The voice channel was deleted.');
    await deleteVoiceRoom(channel.id);
  }
  const children = channel.type === 'category' ? await q('select id from channels where parent_id = $1', [channel.id]) : [];
  await q('delete from channels where id = $1', [channel.id]);
  emitToGuild(a.guild.id, 'channel:delete', { id: channel.id, guildId: a.guild.id });
  if (children.length) {
    const rows = await q('select * from channels where id = any($1::bigint[])', [children.map((c) => c.id)]);
    for (const r of rows) emitToGuild(a.guild.id, 'channel:update', toChannel(r));
  }
  void removeChannelFiles(channel.id).catch((e) => log.warn('file cleanup failed', e));
}

