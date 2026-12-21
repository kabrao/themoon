import { Router } from 'express';
import { z } from 'zod';
import { Limits, type RecentPicture, type Relationship, type SessionInfo } from '../../../shared/types';
import { areConnected } from '../access';
import { blockedEither, hasBlocked } from '../blocks';
import { deleteAccount } from '../services/account';
import { forgetSession, forgetUserSessions, hashPassword, me, verifyPassword } from '../auth';
import { config } from '../config';
import { one, q, tx } from '../db';
import { badRequest, conflict, forbidden, notFound, parse } from '../lib/errors';
import { limit } from '../lib/rateLimit';
import { isSnowflake, snowflake } from '../lib/snowflake';
import {
  disconnectSession,
  disconnectUserExcept,
  emitToUsers,
  emitUserUpdate,
  setStatusSetting,
} from '../realtime';
import { toChannel, toNearUser, toPublicUser, toSelfUser } from '../serialize';
import { cleanupTmp, parseCrop, processProfileImage, randomKey, removeKeyFiles } from '../storage';
import { downloadGif } from '../gifs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { backupCodesLeft, checkMfaCode, makeBackupCodes, mfaIssuer } from '../mfa';
import { newTotpSecret, otpauthUrl, verifyTotp } from '../totp';
import QRCode from 'qrcode';
import { passwordSchema, usernameSchema } from './auth';
import { imageUpload, idParam, tmpDir } from './util';

export const usersRouter = Router();

async function selfRow(userId: string) {
  const row = await one('select * from users where id = $1', [userId]);
  if (!row) throw notFound();
  return row;
}

/** Tell my other tabs + everyone who can see me about a profile change. */
async function broadcastUser(row: any) {
  emitToUsers([row.id], 'self:update', toSelfUser(row));
  await emitUserUpdate(row);
}

/**
 * A time zone as a browser reports it (Intl), checked: IANA-shaped ("Africa/Casablanca", "UTC",
 * "America/Argentina/Buenos_Aires"), not too long, and one this server's Intl knows. Anything
 * else is ignored (null), never stored.
 */
export function cleanTimeZone(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const tz = v.trim();
  if (!tz || tz.length > Limits.TIMEZONE_MAX || !/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

usersRouter.get('/users/@me', async (req, res) => {
  res.json(toSelfUser(await selfRow(me(req))));
});

const profileSchema = z.object({
  displayName: z.string().trim().max(Limits.DISPLAY_NAME_MAX).nullable().optional(),
  bio: z.string().max(Limits.BIO_MAX).optional(),
  accentColor: z.number().int().min(0).max(0xffffff).nullable().optional(),
  customStatus: z.string().trim().max(Limits.CUSTOM_STATUS_MAX).optional(),
  status: z.enum(['online', 'idle', 'dnd', 'invisible']).optional(),
  /** sent by the browser after login; junk is ignored, not an error */
  timezone: z.unknown().optional(),
  showLocalTime: z.boolean().optional(),
});

usersRouter.patch('/users/@me', async (req, res) => {
  const userId = me(req);
  const b = parse(profileSchema, req.body);
  const sets: string[] = [];
  const vals: unknown[] = [userId];
  const add = (col: string, v: unknown) => {
    vals.push(v);
    sets.push(`${col} = $${vals.length}`);
  };
  if (b.displayName !== undefined) add('display_name', b.displayName ? b.displayName : null);
  if (b.bio !== undefined) add('bio', b.bio);
  if (b.accentColor !== undefined) add('accent_color', b.accentColor);
  if (b.customStatus !== undefined) add('custom_status', b.customStatus);
  if (b.status !== undefined) add('status', b.status);
  if (b.timezone !== undefined) {
    const tz = cleanTimeZone(b.timezone);
    if (tz) add('timezone', tz);
  }
  if (b.showLocalTime !== undefined) add('show_local_time', b.showLocalTime);
  if (!sets.length) return res.json(toSelfUser(await selfRow(userId)));
  const row = await one(`update users set ${sets.join(', ')} where id = $1 returning *`, vals);
  if (b.status !== undefined) setStatusSetting(userId, b.status);
  await broadcastUser(row);
  res.json(toSelfUser(row));
});

usersRouter.patch('/users/@me/account', limit({ bucket: 'account', max: 10, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(z.object({ username: usernameSchema, password: z.string().max(Limits.PASSWORD_MAX) }), req.body);
  const row = await selfRow(userId);
  if (!(await verifyPassword(row.password_hash, b.password))) throw badRequest('Your password is wrong.', 'invalid_password');
  if (b.username !== row.username) {
    const taken = await one('select 1 from users where username = $1', [b.username]);
    if (taken) throw conflict('That username is taken.', 'username_taken');
  }
  const updated = await one('update users set username = $2 where id = $1 returning *', [userId, b.username]);
  await broadcastUser(updated);
  res.json(toSelfUser(updated));
});

usersRouter.post('/users/@me/password', limit({ bucket: 'password', max: 10, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(z.object({ currentPassword: z.string().max(Limits.PASSWORD_MAX), newPassword: passwordSchema }), req.body);
  const row = await selfRow(userId);
  if (!(await verifyPassword(row.password_hash, b.currentPassword))) {
    throw badRequest('Your current password is wrong.', 'invalid_password');
  }
  const hash = await hashPassword(b.newPassword);
  await q('update users set password_hash = $2 where id = $1', [userId, hash]);
  // Log out everywhere else
  await q('delete from sessions where user_id = $1 and token_hash <> $2', [userId, req.sessionHash]);
  forgetUserSessions(userId);
  await disconnectUserExcept(userId, req.sessionHash);
  res.json({ ok: true });
});

// ---- two-step login (authenticator app) ----

usersRouter.get('/users/@me/mfa', async (req, res) => {
  const row = await selfRow(me(req));
  res.json({ enabled: Boolean(row.totp_secret), backupCodesLeft: row.totp_secret ? await backupCodesLeft(row.id) : 0 });
});

/** Step 1: check the password, make a new secret and show it as a QR code. Not on until /enable. */
usersRouter.post('/users/@me/mfa/setup', limit({ bucket: 'mfa-setup', max: 10, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(z.object({ password: z.string().max(Limits.PASSWORD_MAX) }), req.body);
  const row = await selfRow(userId);
  if (row.totp_secret) throw conflict('Two-step login is already on.', 'mfa_enabled');
  if (!(await verifyPassword(row.password_hash, b.password))) throw badRequest('Your password is wrong.', 'invalid_password');
  const secret = newTotpSecret();
  await q('update users set totp_pending_secret = $2 where id = $1', [userId, secret]);
  const url = otpauthUrl(secret, row.username, mfaIssuer());
  const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  res.json({ secret, otpauthUrl: url, qrSvg });
});

/** Step 2: the first code from the app turns it on. Returns 10 one-time backup codes (shown once). */
usersRouter.post('/users/@me/mfa/enable', limit({ bucket: 'mfa-setup', max: 10, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(z.object({ code: z.string().max(20) }), req.body);
  const row = await selfRow(userId);
  if (row.totp_secret) throw conflict('Two-step login is already on.', 'mfa_enabled');
  if (!row.totp_pending_secret) throw badRequest('Start the setup again.', 'mfa_no_setup');
  const step = verifyTotp(row.totp_pending_secret, b.code);
  if (step === null) throw badRequest("That code didn't work. Check your phone's clock and try the newest code.", 'invalid_code');
  const backupCodes = await tx(async (c) => {
    await c.query('update users set totp_secret = totp_pending_secret, totp_pending_secret = null, totp_last_step = $2 where id = $1', [userId, step]);
    return makeBackupCodes(userId, c);
  });
  res.json({ enabled: true, backupCodes });
});

const passwordAndCode = z.object({ password: z.string().max(Limits.PASSWORD_MAX), code: z.string().max(20) });

async function checkPasswordAndCode(userId: string, body: unknown) {
  const b = parse(passwordAndCode, body);
  const row = await selfRow(userId);
  if (!row.totp_secret) throw badRequest('Two-step login is off.', 'mfa_disabled');
  if (!(await verifyPassword(row.password_hash, b.password))) throw badRequest('Your password is wrong.', 'invalid_password');
  if (!(await checkMfaCode(userId, b.code))) throw badRequest("That code didn't work.", 'invalid_code');
}

usersRouter.post('/users/@me/mfa/disable', limit({ bucket: 'mfa-change', max: 10, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  await checkPasswordAndCode(userId, req.body);
  await q('update users set totp_secret = null, totp_pending_secret = null, totp_last_step = 0 where id = $1', [userId]);
  await q('delete from mfa_backup_codes where user_id = $1', [userId]);
  res.json({ enabled: false });
});

usersRouter.post('/users/@me/mfa/backup-codes', limit({ bucket: 'mfa-change', max: 10, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  await checkPasswordAndCode(userId, req.body);
  res.json({ backupCodes: await makeBackupCodes(userId) });
});

// ---- avatar / banner ----

/** How many old pictures (and banners) we keep per person, so they can switch back. */
const RECENT_MAX = 5;

/**
 * Swap someone's picture or banner (next = null removes it). The one it replaces goes into their
 * recent list instead of being deleted, and only the files that fall off the end of the list
 * (more than RECENT_MAX) are removed. With fromRecent, next must be in this person's recent list.
 */
async function swapProfileImage(userId: string, kind: 'avatar' | 'banner', next: { key: string; animated: boolean } | null, fromRecent = false) {
  const { row, dropped } = await tx(async (c) => {
    const old = await one(`select ${kind} as key, ${kind}_animated as animated from users where id = $1 for update`, [userId], c);
    if (fromRecent && next) {
      const h = await one<{ animated: boolean }>('select animated from profile_image_history where user_id = $1 and kind = $2 and key = $3', [userId, kind, next.key], c);
      if (!h) throw notFound("That picture isn't in your recent ones anymore.");
      next = { key: next.key, animated: h.animated };
    }
    const row = await one(`update users set ${kind} = $2, ${kind}_animated = $3 where id = $1 returning *`, [userId, next?.key ?? null, next?.animated ?? false], c);
    // what's current is never in the list
    if (next) await q('delete from profile_image_history where user_id = $1 and kind = $2 and key = $3', [userId, kind, next.key], c);
    if (old?.key && old.key !== next?.key) {
      await q(
        `insert into profile_image_history (user_id, kind, key, animated) values ($1, $2, $3, $4)
         on conflict (user_id, kind, key) do update set animated = excluded.animated, created_at = now()`,
        [userId, kind, old.key, !!old.animated],
        c,
      );
    }
    const dropped = await q<{ key: string }>(
      `delete from profile_image_history where user_id = $1 and kind = $2 and key not in (
         select key from profile_image_history where user_id = $1 and kind = $2 order by created_at desc, key desc limit ${RECENT_MAX})
       returning key`,
      [userId, kind],
      c,
    );
    return { row, dropped };
  });
  for (const d of dropped) await removeKeyFiles(d.key);
  await broadcastUser(row);
  return toSelfUser(row);
}

async function setProfileImage(userId: string, kind: 'avatar' | 'banner', key: string, animated: boolean) {
  return swapProfileImage(userId, kind, { key, animated });
}

for (const kind of ['avatar', 'banner'] as const) {
  usersRouter.post(`/users/@me/${kind}`, limit({ bucket: 'profile-img', max: 20, windowMs: 600_000 }), imageUpload, async (req, res) => {
    const userId = me(req);
    try {
      if (!req.file) throw badRequest('No file uploaded.');
      const crop = parseCrop(req.body?.crop);
      const { key, animated } = await processProfileImage(req.file.path, kind, userId, crop);
      res.json(await setProfileImage(userId, kind, key, animated));
    } finally {
      await cleanupTmp(req.file ? [req.file] : undefined);
    }
  });

  // Use a GIF from GIF search: the server fetches it from the GIF service (known hosts only).
  usersRouter.post(`/users/@me/${kind}/gif`, limit({ bucket: 'profile-img', max: 20, windowMs: 600_000 }), async (req, res) => {
    const userId = me(req);
    const b = parse(z.object({ url: z.string().url().max(2048), crop: z.unknown().optional() }), req.body);
    const crop = parseCrop(b.crop ?? null);
    const tmp = path.join(tmpDir, `gif-${randomKey()}`);
    try {
      await downloadGif(b.url, tmp, config.maxImageUploadMb * 1024 * 1024);
      const { key, animated } = await processProfileImage(tmp, kind, userId, crop);
      res.json(await setProfileImage(userId, kind, key, animated));
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {});
    }
  });

  usersRouter.delete(`/users/@me/${kind}`, async (req, res) => {
    res.json(await swapProfileImage(me(req), kind, null));
  });

  // Recent pictures: the last few this person used, newest first, so they can switch back.
  usersRouter.get(`/users/@me/${kind}/recent`, async (req, res) => {
    const rows = await q<{ key: string; animated: boolean; created_at: Date }>(
      `select key, animated, created_at from profile_image_history where user_id = $1 and kind = $2 order by created_at desc, key desc limit ${RECENT_MAX}`,
      [me(req), kind],
    );
    const out: RecentPicture[] = rows.map((r) => ({ key: r.key, animated: r.animated, createdAt: r.created_at.toISOString() }));
    res.json(out);
  });

  usersRouter.post(`/users/@me/${kind}/restore`, limit({ bucket: 'profile-img', max: 20, windowMs: 600_000 }), async (req, res) => {
    const b = parse(z.object({ key: z.string().min(1).max(200) }), req.body);
    res.json(await swapProfileImage(me(req), kind, { key: b.key, animated: false }, true));
  });

  // Forget one recent picture (the key has slashes in it, so the app sends it URL-encoded), or all of them.
  usersRouter.delete(`/users/@me/${kind}/recent/:key`, async (req, res) => {
    const userId = me(req);
    await forget(userId, kind, 'and key = $3', [String(req.params.key)]);
    res.status(204).end();
  });

  usersRouter.delete(`/users/@me/${kind}/recent`, async (req, res) => {
    const userId = me(req);
    await forget(userId, kind, '', []);
    res.status(204).end();
  });
}

/**
 * Forget recent pictures and remove their files, but never the one in use. The user row is locked
 * first, like swapProfileImage, so a restore in another tab can't bring back a picture whose files
 * are being deleted. Files go only after the change is committed.
 */
async function forget(userId: string, kind: 'avatar' | 'banner', where: string, params: string[]) {
  const gone = await tx(async (c) => {
    const cur = await one(`select ${kind} as key from users where id = $1 for update`, [userId], c);
    const rows = await q<{ key: string }>(`delete from profile_image_history where user_id = $1 and kind = $2 ${where} returning key`, [userId, kind, ...params], c);
    return rows.filter((r) => r.key !== cur?.key);
  });
  for (const r of gone) await removeKeyFiles(r.key);
}

// ---- sessions (devices) ----

/** How much attachment space this person has used, and their allowance (null = no limit). */
usersRouter.get('/users/@me/storage', async (req, res) => {
  const row = await one<{ used: string; is_admin: boolean }>(
    `select coalesce((select sum(a.size) from attachments a join messages m on m.id = a.message_id where m.author_id = $1), 0)::text as used,
            (select is_admin from users where id = $1) as is_admin`,
    [me(req)],
  );
  const limitBytes = !config.uploadQuotaMb || row?.is_admin ? null : config.uploadQuotaMb * 1024 * 1024;
  res.json({ used: Number(row?.used ?? 0), limit: limitBytes });
});

usersRouter.get('/users/@me/sessions', async (req, res) => {
  const rows = await q('select * from sessions where user_id = $1 and expires_at > now() order by last_used_at desc', [me(req)]);
  const out: SessionInfo[] = rows.map((r) => ({
    id: r.token_hash.slice(0, 16),
    userAgent: r.user_agent,
    ip: r.ip,
    createdAt: r.created_at.toISOString(),
    lastUsedAt: r.last_used_at.toISOString(),
    current: r.token_hash === req.sessionHash,
  }));
  res.json(out);
});

usersRouter.delete('/users/@me/sessions/:id', async (req, res) => {
  const id = String(req.params.id);
  if (!/^[0-9a-f]{16}$/.test(id)) throw notFound();
  const rows = await q('delete from sessions where user_id = $1 and token_hash like $2 returning token_hash', [me(req), id + '%']);
  for (const r of rows) {
    forgetSession(r.token_hash);
    disconnectSession(r.token_hash);
  }
  res.json({ ok: true });
});

// ---- profiles ----

usersRouter.get('/users/:id/profile', async (req, res) => {
  const viewer = me(req);
  const id = idParam(req, 'id');
  if (!(await areConnected(viewer, id))) throw notFound('User not found.');
  const row = await one('select * from users where id = $1', [id]);
  if (!row) throw notFound('User not found.');
  const mutual = await q(
    `select m1.guild_id from guild_members m1 join guild_members m2 on m1.guild_id = m2.guild_id
      where m1.user_id = $1 and m2.user_id = $2`,
    [viewer, id],
  );
  const mutualFriends = await q(
    `select r1.other_id from relationships r1 join relationships r2 on r1.other_id = r2.other_id
      where r1.user_id = $1 and r2.user_id = $2 and r1.type = 'friend' and r2.type = 'friend'`,
    [viewer, id],
  );
  // their local time only for friends and people who share a space (and never across a block)
  const near = (mutual.length > 0 || !!(await one(`select 1 from relationships where user_id = $1 and other_id = $2 and type = 'friend'`, [viewer, id]))) && !(await blockedEither(viewer, id));
  res.json({
    user: near ? toNearUser(row) : toPublicUser(row),
    mutualGuildIds: mutual.map((r) => r.guild_id),
    mutualFriendIds: mutualFriends.map((r) => r.other_id),
  });
});

// ---- friends ----

async function setRelationship(userId: string, otherId: string, type: Relationship['type']) {
  const row = await one(
    `insert into relationships (user_id, other_id, type) values ($1, $2, $3)
     on conflict (user_id, other_id) do update set type = $3, created_at = now() returning *`,
    [userId, otherId, type],
  );
  const other = await one('select * from users where id = $1', [otherId]);
  emitToUsers([userId], 'relationship:update', {
    relationship: { userId: otherId, type, since: row.created_at.toISOString() },
    user: type === 'friend' ? toNearUser(other) : toPublicUser(other),
  });
}

async function addFriend(userId: string, targetId: string) {
  if (targetId === userId) throw badRequest("You can't add yourself as a friend.");
  const target = await one('select id, disabled from users where id = $1', [targetId]);
  if (!target || target.disabled) throw notFound("Couldn't find that user. Double-check the username.");
  const existing = await one('select type from relationships where user_id = $1 and other_id = $2', [userId, targetId]);
  if (existing?.type === 'friend') throw conflict("You're already friends.");
  if (await hasBlocked(userId, targetId)) throw badRequest('You blocked them. Unblock them first.');
  if (await hasBlocked(targetId, userId)) throw badRequest("Couldn't send them a friend request.");
  if (existing?.type === 'outgoing') throw conflict('You already sent them a friend request.');
  const count = await one<{ n: number }>('select count(*)::int as n from relationships where user_id = $1', [userId]);
  if ((count?.n ?? 0) >= 1000) throw badRequest('You have too many friends and requests.');
  if (existing?.type === 'incoming') {
    await setRelationship(userId, targetId, 'friend');
    await setRelationship(targetId, userId, 'friend');
  } else {
    await setRelationship(userId, targetId, 'outgoing');
    await setRelationship(targetId, userId, 'incoming');
  }
}

usersRouter.post('/users/@me/relationships', limit({ bucket: 'friend-req', max: 30, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(z.object({ username: z.string().trim().toLowerCase().min(1).max(64) }), req.body);
  const target = await one('select id from users where username = $1', [b.username.replace(/^@/, '')]);
  if (!target) throw notFound("Couldn't find that user. Double-check the username.");
  await addFriend(userId, target.id);
  res.json({ ok: true });
});

usersRouter.put('/users/@me/relationships/:id', limit({ bucket: 'friend-req', max: 30, windowMs: 600_000 }), async (req, res) => {
  await addFriend(me(req), idParam(req, 'id'));
  res.json({ ok: true });
});

usersRouter.delete('/users/@me/relationships/:id', async (req, res) => {
  const userId = me(req);
  const otherId = idParam(req, 'id');
  await q('delete from relationships where (user_id = $1 and other_id = $2) or (user_id = $2 and other_id = $1)', [userId, otherId]);
  emitToUsers([userId], 'relationship:remove', { userId: otherId });
  emitToUsers([otherId], 'relationship:remove', { userId });
  res.json({ ok: true });
});

// ---- blocking ----

usersRouter.put('/users/@me/blocks/:id', limit({ bucket: 'block', max: 30, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const otherId = idParam(req, 'id');
  if (otherId === userId) throw badRequest("You can't block yourself.");
  const other = await one('select * from users where id = $1', [otherId]);
  if (!other) throw notFound('User not found.');
  await q('insert into blocks (user_id, blocked_id) values ($1, $2) on conflict do nothing', [userId, otherId]);
  // Blocking also ends a friendship or a pending request, both ways.
  const rel = await q('delete from relationships where (user_id = $1 and other_id = $2) or (user_id = $2 and other_id = $1) returning 1', [userId, otherId]);
  if (rel.length) {
    emitToUsers([userId], 'relationship:remove', { userId: otherId });
    emitToUsers([otherId], 'relationship:remove', { userId });
  }
  emitToUsers([userId], 'block:update', { userId: otherId, blocked: true, user: toPublicUser(other) });
  res.json({ ok: true });
});

usersRouter.delete('/users/@me/blocks/:id', async (req, res) => {
  const userId = me(req);
  const otherId = idParam(req, 'id');
  await q('delete from blocks where user_id = $1 and blocked_id = $2', [userId, otherId]);
  emitToUsers([userId], 'block:update', { userId: otherId, blocked: false });
  res.json({ ok: true });
});

// ---- deleting your account ----

usersRouter.post('/users/@me/delete', limit({ bucket: 'delete-account', max: 5, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(z.object({ password: z.string().max(Limits.PASSWORD_MAX), code: z.string().max(32).optional() }), req.body);
  const row = await selfRow(userId);
  if (!(await verifyPassword(row.password_hash, b.password))) throw badRequest('That password is wrong.', 'invalid_password');
  if (row.totp_secret) {
    if (!b.code) throw badRequest('Enter the code from your authenticator app.', 'mfa_required');
    if (!(await checkMfaCode(userId, b.code.replace(/\s+/g, '')))) throw badRequest("That code didn't work.", 'invalid_code');
  }
  await deleteAccount(userId);
  res.json({ ok: true });
});

// ---- DMs ----

usersRouter.post('/users/@me/channels', limit({ bucket: 'open-dm', max: 30, windowMs: 60_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(
    z.object({ recipientIds: z.array(z.string().refine(isSnowflake)).min(1).max(Limits.GROUP_DM_MAX - 1) }),
    req.body,
  );
  const others = [...new Set(b.recipientIds)].filter((id) => id !== userId);
  if (!others.length) throw badRequest('Pick someone to message.');
  for (const id of others) {
    if (!(await areConnected(userId, id))) throw forbidden('You can only message people you share a server with or are friends with.');
  }
  const blockedAny = (await Promise.all(others.map((id) => blockedEither(userId, id)))).some(Boolean);

  if (others.length === 1) {
    const otherId = others[0];
    const existing = await one(
      `select c.* from channels c
         join channel_recipients a on a.channel_id = c.id and a.user_id = $1
         join channel_recipients b on b.channel_id = c.id and b.user_id = $2
        where c.type = 'dm' limit 1`,
      [userId, otherId],
    );
    if (existing) {
      // An old conversation can still be opened and read, even with a block (sending is refused).
      await q('update channel_recipients set hidden = false where channel_id = $1 and user_id = $2', [existing.id, userId]);
      const ch = toChannel(existing, [userId, otherId], false);
      emitToUsers([userId], 'channel:update', ch);
      return res.json(ch);
    }
    if (blockedAny) throw forbidden("You can't message this person.");
    const id = snowflake();
    const row = await tx(async (c) => {
      const { rows } = await c.query(`insert into channels (id, type) values ($1, 'dm') returning *`, [id]);
      await c.query('insert into channel_recipients (channel_id, user_id, hidden) values ($1, $2, false), ($1, $3, true)', [
        id,
        userId,
        otherId,
      ]);
      return rows[0];
    });
    emitToUsers([userId], 'channel:create', toChannel(row, [userId, otherId], false));
    emitToUsers([otherId], 'channel:create', toChannel(row, [userId, otherId], true));
    return res.status(201).json(toChannel(row, [userId, otherId], false));
  }

  // group DM
  if (blockedAny) throw forbidden("You can't start a group with someone you blocked or who blocked you.");
  const id = snowflake();
  const all = [userId, ...others];
  const row = await tx(async (c) => {
    const { rows } = await c.query(`insert into channels (id, type, owner_id) values ($1, 'group_dm', $2) returning *`, [id, userId]);
    for (const uid of all) await c.query('insert into channel_recipients (channel_id, user_id) values ($1, $2)', [id, uid]);
    return rows[0];
  });
  const ch = toChannel(row, all, false);
  // Members who don't share a space with each other don't know each other yet: send their profiles
  // first, or the group showed "Unknown user" until a reload.
  for (const u of await q('select * from users where id = any($1::bigint[])', [all])) emitToUsers(all, 'user:update', toPublicUser(u));
  emitToUsers(all, 'channel:create', ch);
  res.status(201).json(ch);
});

// ---- GIF favorites ----

usersRouter.get('/users/@me/gif-favorites', async (req, res) => {
  const rows = await q('select data from gif_favorites where user_id = $1 order by created_at desc limit 200', [me(req)]);
  res.json(rows.map((r) => r.data));
});

const gifFavSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().max(200).default(''),
  gif: z.string().url().max(1000),
  mp4: z.string().url().max(1000).nullable(),
  webm: z.string().url().max(1000).nullable(),
  preview: z.string().url().max(1000),
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
});

usersRouter.put('/users/@me/gif-favorites', async (req, res) => {
  const userId = me(req);
  const gif = parse(gifFavSchema, req.body);
  const { isAllowedGifUrl } = await import('../gifs');
  for (const u of [gif.gif, gif.mp4, gif.webm, gif.preview]) if (u && !isAllowedGifUrl(u)) throw badRequest('Unsupported GIF source.');
  await q(
    `insert into gif_favorites (user_id, gif_id, data) values ($1, $2, $3)
     on conflict (user_id, gif_id) do update set data = $3, created_at = now()`,
    [userId, gif.id, JSON.stringify(gif)],
  );
  res.json({ ok: true });
});

usersRouter.delete('/users/@me/gif-favorites/:id', async (req, res) => {
  await q('delete from gif_favorites where user_id = $1 and gif_id = $2', [me(req), String(req.params.id).slice(0, 100)]);
  res.json({ ok: true });
});
