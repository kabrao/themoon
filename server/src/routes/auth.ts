import { Router } from 'express';
import { z } from 'zod';
import { Limits, USERNAME_REGEX, type AppConfig } from '../../../shared/types';
import {
  burnPasswordCheck,
  clearSessionCookie,
  createSession,
  forgetSession,
  forgetUserSessions,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../auth';
import { config } from '../config';
import { one, q, tx } from '../db';
import { badRequest, conflict, forbidden, notFound, parse, tooMany } from '../lib/errors';
import { hit, limit, resetBucket } from '../lib/rateLimit';
import { snowflake } from '../lib/snowflake';
import { disconnectSession, disconnectUserExcept } from '../realtime';
import { toSelfUser } from '../serialize';
import { findUsableInvite, joinGuild } from '../services/guilds';
import { checkMfaCode, finishMfaTicket, issueMfaTicket, useMfaTicket } from '../mfa';

export const authRouter = Router();

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(Limits.USERNAME_MIN, `Usernames need at least ${Limits.USERNAME_MIN} characters.`)
  .max(Limits.USERNAME_MAX, `Usernames can be at most ${Limits.USERNAME_MAX} characters.`)
  .regex(USERNAME_REGEX, 'Usernames can only use lowercase letters, numbers, _ and .')
  .refine((u) => !u.includes('..'), 'Usernames can’t have two dots in a row.');

export const passwordSchema = z
  .string()
  .min(Limits.PASSWORD_MIN, `Passwords need at least ${Limits.PASSWORD_MIN} characters.`)
  .max(Limits.PASSWORD_MAX, 'That password is too long.');

async function userCount(): Promise<number> {
  const r = await one<{ n: string }>('select count(*)::text as n from users');
  return Number(r?.n ?? 0);
}

authRouter.get('/config', async (_req, res) => {
  const body: AppConfig = {
    appName: config.appName,
    needsSetup: (await userCount()) === 0,
    registration: config.registration,
    gifProvider: config.gif.provider,
    voiceEnabled: config.livekit.enabled,
    maxUploadMb: config.maxUploadMb,
    version: config.version,
  };
  res.json(body);
});

const registerSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  displayName: z.string().trim().max(Limits.DISPLAY_NAME_MAX).optional(),
  invite: z.string().trim().max(100).optional(),
});

authRouter.post(
  '/auth/register',
  limit({ bucket: 'register', max: 10, windowMs: 3_600_000, key: (r) => r.ip || '?', message: 'Too many sign-ups from here. Try again later.' }),
  async (req, res) => {
    const body = parse(registerSchema, req.body);
    // Sign-ups are open: cap them server-wide too, so a bot hopping between IPs can't make hundreds.
    if (!hit('register-all', 'all', 30, 3_600_000)) throw tooMany('Lots of people are signing up right now. Try again in a little while.');
    const inviteCode = body.invite ? body.invite.replace(/^.*\/invite\//, '').trim() : undefined;
    const passwordHash = await hashPassword(body.password);
    const id = snowflake();

    const { user, invite } = await tx(async (c) => {
      // Serialize sign-ups so "first user becomes admin" can't race.
      await c.query('select pg_advisory_xact_lock(727275)');
      const count = Number((await c.query('select count(*)::int as n from users')).rows[0].n);
      const first = count === 0;
      let invite: any = null;
      if (!first) {
        if (config.registration === 'closed') throw forbidden('Sign-ups are closed on this server. Ask the admin for an account.');
        if (inviteCode) invite = await findUsableInvite(inviteCode, c);
        if (config.registration === 'invite' && !invite) {
          throw forbidden(
            inviteCode ? 'That invite link is invalid or has expired.' : 'You need an invite link from a friend to create an account here.',
          );
        }
      }
      const taken = await c.query('select 1 from users where username = $1', [body.username]);
      if (taken.rowCount) throw conflict('That username is taken.', 'username_taken');
      const { rows } = await c.query(
        `insert into users (id, username, display_name, password_hash, is_admin) values ($1, $2, $3, $4, $5) returning *`,
        [id, body.username, body.displayName || null, passwordHash, first],
      );
      return { user: rows[0], invite };
    });

    let guildId: string | null = null;
    if (invite) {
      try {
        guildId = (await joinGuild(invite.guild_id, user.id, invite.code)).guildId;
      } catch {
        guildId = null; // account still created; they can retry the invite
      }
    }
    await createSession(user.id, req, res);
    res.status(201).json({ user: toSelfUser(user), guildId });
  },
);

const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(Limits.PASSWORD_MAX),
});

authRouter.post(
  '/auth/login',
  limit({ bucket: 'login-ip', max: 30, windowMs: 15 * 60_000, key: (r) => r.ip || '?', message: 'Too many login attempts. Wait a few minutes.' }),
  async (req, res) => {
    const body = parse(loginSchema, req.body);
    if (!hit('login-user', body.username, 10, 15 * 60_000)) {
      throw tooMany('Too many login attempts for this account. Wait a few minutes.');
    }
    const row = await one('select * from users where username = $1', [body.username]);
    if (!row) {
      await burnPasswordCheck(body.password);
      throw badRequest('Wrong username or password.', 'invalid_credentials');
    }
    if (!(await verifyPassword(row.password_hash, body.password))) {
      throw badRequest('Wrong username or password.', 'invalid_credentials');
    }
    if (row.disabled) throw forbidden('This account has been disabled by the server admin.');
    resetBucket('login-user', body.username);
    // Two-step login: no session yet, just a ticket for /auth/login/mfa.
    if (row.totp_secret) return res.json({ mfaRequired: true, ticket: issueMfaTicket(row.id) });
    await createSession(row.id, req, res);
    res.json({ user: toSelfUser(row) });
  },
);

/** Second step of logging in: the ticket from /auth/login plus a 6-digit code or a backup code. */
authRouter.post(
  '/auth/login/mfa',
  limit({ bucket: 'login-ip', max: 30, windowMs: 15 * 60_000, key: (r) => r.ip || '?', message: 'Too many login attempts. Wait a few minutes.' }),
  async (req, res) => {
    const body = parse(z.object({ ticket: z.string().min(10).max(100), code: z.string().min(1).max(20) }), req.body);
    const userId = useMfaTicket(body.ticket);
    if (!userId) throw badRequest('That took too long. Log in again.', 'mfa_ticket_expired');
    const kind = await checkMfaCode(userId, body.code);
    if (!kind) throw badRequest("That code didn't work. Try the newest one from your app, or a backup code.", 'invalid_code');
    finishMfaTicket(body.ticket);
    const row = await one('select * from users where id = $1', [userId]);
    if (!row || row.disabled) throw forbidden('This account has been disabled by the server admin.');
    await createSession(row.id, req, res);
    res.json({ user: toSelfUser(row), usedBackupCode: kind === 'backup' });
  },
);

authRouter.post('/auth/logout', async (req, res) => {
  if (req.sessionHash) {
    await q('delete from sessions where token_hash = $1', [req.sessionHash]);
    forgetSession(req.sessionHash);
    disconnectSession(req.sessionHash);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ---- password reset links (created by the server admin in Settings > Admin) ----

authRouter.get('/auth/reset/:token', async (req, res) => {
  const row = await one(
    `select u.username from password_resets p join users u on u.id = p.user_id
      where p.token_hash = $1 and p.used_at is null and p.expires_at > now()`,
    [hashToken(String(req.params.token))],
  );
  if (!row) throw notFound('This reset link is invalid or has expired.');
  res.json({ username: row.username });
});

authRouter.post(
  '/auth/reset',
  limit({ bucket: 'reset', max: 10, windowMs: 15 * 60_000, key: (r) => r.ip || '?' }),
  async (req, res) => {
    const body = parse(z.object({ token: z.string().min(10).max(200), password: passwordSchema }), req.body);
    const tokenHash = hashToken(body.token);
    const passwordHash = await hashPassword(body.password);
    const user = await tx(async (c) => {
      const { rows } = await c.query(
        `update password_resets set used_at = now()
          where token_hash = $1 and used_at is null and expires_at > now() returning user_id`,
        [tokenHash],
      );
      if (!rows[0]) throw notFound('This reset link is invalid or has expired.');
      const userId = rows[0].user_id;
      await c.query('update users set password_hash = $2 where id = $1', [userId, passwordHash]);
      await c.query('delete from sessions where user_id = $1', [userId]);
      return (await c.query('select * from users where id = $1', [userId])).rows[0];
    });
    forgetUserSessions(user.id);
    await disconnectUserExcept(user.id);
    if (user.disabled) throw forbidden('This account has been disabled by the server admin.');
    // A new password doesn't skip two-step login.
    if (user.totp_secret) return res.json({ mfaRequired: true, ticket: issueMfaTicket(user.id) });
    await createSession(user.id, req, res);
    res.json({ user: toSelfUser(user) });
  },
);
