import { Router } from 'express';
import { z } from 'zod';
import { Permissions, hasPermission } from '../../../shared/types';
import { channelAccess } from '../access';
import { forgetUserSessions, hashToken, me, newToken } from '../auth';
import { config } from '../config';
import { one, q } from '../db';
import { searchGifs } from '../gifs';
import { badRequest, forbidden, notFound, parse } from '../lib/errors';
import { limit } from '../lib/rateLimit';
import { isSnowflake } from '../lib/snowflake';
import { createVoiceToken } from '../livekit';
import { disconnectUserExcept, dropVoice } from '../realtime';
import { toPublicUser } from '../serialize';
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
  const user = await one('select username, display_name from users where id = $1', [userId]);
  const token = await createVoiceToken({
    userId,
    name: user?.display_name || user?.username || 'user',
    channelId: a.channel.id,
    perms: a.perms,
  });
  res.json({ url: config.livekit.publicUrl, token });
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
    `select u.*, (select max(last_used_at) from sessions s where s.user_id = u.id) as last_seen
       from users u order by u.created_at`,
  );
  res.json(
    rows.map((r) => ({
      ...toPublicUser(r),
      isAdmin: r.is_admin,
      disabled: r.disabled,
      lastSeen: r.last_seen ? r.last_seen.toISOString() : null,
    })),
  );
});

miscRouter.patch('/admin/users/:id', async (req, res) => {
  const actor = me(req);
  await requireAdmin(actor);
  const id = idParam(req, 'id');
  const b = parse(z.object({ disabled: z.boolean().optional(), isAdmin: z.boolean().optional() }), req.body);
  if (id === actor && (b.disabled === true || b.isAdmin === false)) throw badRequest("You can't lock yourself out.");
  const row = await one('select * from users where id = $1', [id]);
  if (!row) throw notFound('User not found.');
  await q('update users set disabled = coalesce($2, disabled), is_admin = coalesce($3, is_admin) where id = $1', [
    id,
    b.disabled ?? null,
    b.isAdmin ?? null,
  ]);
  if (b.disabled) {
    await q('delete from sessions where user_id = $1', [id]);
    forgetUserSessions(id);
    await dropVoice(id, { forceLeave: 'Your account was disabled.' });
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
