import { Router } from 'express';
import { z } from 'zod';
import { Permissions, hasPermission } from '../../../shared/types';
import { channelAccess, forgetChannelAccess } from '../access';
import { forgetUserSessions, hashToken, me, newToken } from '../auth';
import { blockedEither } from '../blocks';
import { config } from '../config';
import { one, q } from '../db';
import { searchGifs } from '../gifs';
import { badRequest, forbidden, notFound, parse } from '../lib/errors';
import { limit } from '../lib/rateLimit';
import { isSnowflake } from '../lib/snowflake';
import { createVoiceToken, removeFromAllVoiceRooms } from '../livekit';
import { pushPublicKey } from '../push';
import { disconnectUserExcept, dropVoice, voiceStateOf } from '../realtime';
import { toPublicUser } from '../serialize';
import { voiceRoomsOf } from '../services/account';
import { idParam } from './util';

export const miscRouter = Router();

// ------------------------------------------------------------------ voice tokens

miscRouter.post('/voice/token', limit({ bucket: 'voice-token', max: 30, windowMs: 60_000 }), async (req, res) => {
  const userId = me(req);
  if (!config.livekit.enabled) throw badRequest('Voice is not set up on this server yet.');
  const b = parse(z.object({ channelId: z.string().refine(isSnowflake) }), req.body);
  const a = await channelAccess(b.channelId, userId);
  if (!a.isDm && a.channel.type !== 'voice') throw badRequest("That isn't a voice channel.");
  if (!hasPermission(a.perms, Permissions.CONNECT)) throw forbidden("You can't join this voice channel.");
  if (a.channel.type === 'dm') {
    const other = a.recipientIds.find((id) => id !== userId);
    if (other && (await blockedEither(userId, other))) throw forbidden("You can't call this person.");
  }
  const user = await one('select username, display_name from users where id = $1', [userId]);
  const token = await createVoiceToken({
    userId,
    name: user?.display_name || user?.username || 'user',
    channelId: a.channel.id,
    perms: a.perms,
  });
  res.json({ url: config.livekit.publicUrl, token });
});

// ------------------------------------------------------------------ web push (notifications while closed)

miscRouter.get('/push/key', async (_req, res) => {
  res.json({ publicKey: await pushPublicKey() });
});

const pushSubSchema = z.object({
  endpoint: z.string().url().max(1000).startsWith('https://'),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }),
  guildNotify: z.record(z.string().regex(/^\d{1,20}$/), z.enum(['all', 'mentions', 'none'])).default({}),
});

miscRouter.post('/push/subscribe', limit({ bucket: 'push-sub', max: 30, windowMs: 600_000 }), async (req, res) => {
  const userId = me(req);
  const b = parse(pushSubSchema, req.body);
  const count = await one<{ n: number }>('select count(*)::int as n from push_subscriptions where user_id = $1', [userId]);
  if ((count?.n ?? 0) >= 20) await q('delete from push_subscriptions where endpoint = (select endpoint from push_subscriptions where user_id = $1 order by created_at limit 1)', [userId]);
  await q(
    `insert into push_subscriptions (endpoint, user_id, session_hash, p256dh, auth, guild_notify) values ($1, $2, $3, $4, $5, $6)
     on conflict (endpoint) do update set user_id = $2, session_hash = $3, p256dh = $4, auth = $5, guild_notify = $6`,
    [b.endpoint, userId, req.sessionHash, b.keys.p256dh, b.keys.auth, JSON.stringify(b.guildNotify)],
  );
  res.json({ ok: true });
});

miscRouter.post('/push/unsubscribe', async (req, res) => {
  const b = parse(z.object({ endpoint: z.string().max(1000) }), req.body);
  await q('delete from push_subscriptions where endpoint = $1 and user_id = $2', [b.endpoint, me(req)]);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ GIFs

miscRouter.get('/gifs/trending', limit({ bucket: 'gifs', max: 60, windowMs: 60_000 }), async (req, res) => {
  res.json(await searchGifs(null, typeof req.query.pos === 'string' ? req.query.pos : null, me(req)));
});

miscRouter.get('/gifs/search', limit({ bucket: 'gifs', max: 60, windowMs: 60_000 }), async (req, res) => {
  const text = typeof req.query.q === 'string' ? req.query.q : '';
  if (!text.trim()) return res.json(await searchGifs(null, null, me(req)));
  res.json(await searchGifs(text, typeof req.query.pos === 'string' ? req.query.pos : null, me(req)));
});

// ------------------------------------------------------------------ instance admin

async function requireAdmin(userId: string) {
  const row = await one('select is_admin from users where id = $1', [userId]);
  if (!row?.is_admin) throw forbidden('Only the server admin can do that.');
}

miscRouter.get('/admin/users', async (req, res) => {
  await requireAdmin(me(req));
  const rows = await q(
    `select u.*, (select max(last_used_at) from sessions s where s.user_id = u.id) as last_seen,
            coalesce((select sum(a.size) from attachments a join messages m on m.id = a.message_id where m.author_id = u.id), 0)::text as storage_used
       from users u order by u.created_at`,
  );
  res.json(
    rows.map((r) => ({
      ...toPublicUser(r),
      isAdmin: r.is_admin,
      disabled: r.disabled,
      lastSeen: r.last_seen ? r.last_seen.toISOString() : null,
      storageUsed: Number(r.storage_used ?? 0),
      mfaEnabled: !!r.totp_secret,
    })),
  );
});

miscRouter.patch('/admin/users/:id', async (req, res) => {
  const actor = me(req);
  await requireAdmin(actor);
  const id = idParam(req, 'id');
  const b = parse(z.object({ disabled: z.boolean().optional(), isAdmin: z.boolean().optional(), disableMfa: z.literal(true).optional() }), req.body);
  if (id === actor && (b.disabled === true || b.isAdmin === false)) throw badRequest("You can't lock yourself out.");
  const row = await one('select * from users where id = $1', [id]);
  if (!row) throw notFound('User not found.');
  await q('update users set disabled = coalesce($2, disabled), is_admin = coalesce($3, is_admin) where id = $1', [
    id,
    b.disabled ?? null,
    b.isAdmin ?? null,
  ]);
  // For someone who lost their phone and their backup codes.
  if (b.disableMfa) {
    await q('update users set totp_secret = null, totp_pending_secret = null, totp_last_step = 0 where id = $1', [id]);
    await q('delete from mfa_backup_codes where user_id = $1', [id]);
  }
  if (b.disabled) {
    await q('delete from sessions where user_id = $1', [id]);
    forgetUserSessions(id);
    forgetChannelAccess(id);
    const v = voiceStateOf(id);
    await dropVoice(id, { forceLeave: 'Your account was disabled.' });
    // Cut them out of every voice room, not only the one the app thinks they're in.
    await removeFromAllVoiceRooms(id, v ? [v.channelId] : [], () => voiceRoomsOf(id));
    await disconnectUserExcept(id);
  }
  res.json({ ok: true });
});

miscRouter.post('/admin/users/:id/reset-link', async (req, res) => {
  const actor = me(req);
  await requireAdmin(actor);
  const id = idParam(req, 'id');
  const row = await one('select id from users where id = $1', [id]);
  if (!row) throw notFound('User not found.');
  const token = newToken(24);
  await q('insert into password_resets (token_hash, user_id, created_by, expires_at) values ($1, $2, $3, $4)', [
    hashToken(token),
    id,
    actor,
    new Date(Date.now() + 24 * 3_600_000),
  ]);
  res.json({ url: `${config.publicUrl}/reset/${token}`, expiresInHours: 24 });
});
