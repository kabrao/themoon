import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config';
import { one, q } from './db';
import { unauthorized } from './lib/errors';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
      sessionHash?: string;
    }
  }
}

export const SESSION_COOKIE = config.secureCookies ? '__Host-tm_session' : 'tm_session';

// Argon2id with OWASP's recommended minimum settings (19 MiB, 2 passes).
export async function hashPassword(password: string): Promise<string> {
  return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// A real hash to compare against when the username doesn't exist (keeps timing similar).
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string) {
  dummyHash ??= hashPassword('not-a-real-password-' + randomBytes(8).toString('hex'));
  await verifyPassword(await dummyHash, password);
}

export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k || k in out) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

// --- session cache (avoids a DB hit for every image request) ---
type CachedSession = { userId: string; expiresAt: number; checkedAt: number };
const cache = new Map<string, CachedSession>();
const CACHE_MS = 30_000;

export function forgetSession(tokenHash: string) {
  cache.delete(tokenHash);
}

export function forgetUserSessions(userId: string) {
  for (const [k, v] of cache) if (v.userId === userId) cache.delete(k);
}

/** Look up a session token. Returns the user id, or null if invalid/expired/disabled. */
export async function resolveSession(token: string | undefined): Promise<{ userId: string; tokenHash: string } | null> {
  if (!token || token.length > 200) return null;
  const tokenHash = hashToken(token);
  const now = Date.now();
  const c = cache.get(tokenHash);
  if (c && now - c.checkedAt < CACHE_MS && c.expiresAt > now) return { userId: c.userId, tokenHash };

  const row = await one<{ user_id: string; expires_at: Date; last_used_at: Date; disabled: boolean }>(
    `select s.user_id, s.expires_at, s.last_used_at, u.disabled
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1`,
    [tokenHash],
  );
  if (!row || row.disabled || row.expires_at.getTime() <= now) {
    cache.delete(tokenHash);
    return null;
  }
  // Sliding expiry: bump at most once an hour.
  if (now - row.last_used_at.getTime() > 3_600_000) {
    const expires = new Date(now + config.sessionDays * 86_400_000);
    await q('update sessions set last_used_at = now(), expires_at = $2 where token_hash = $1', [tokenHash, expires]);
    row.expires_at = expires;
  }
  cache.set(tokenHash, { userId: row.user_id, expiresAt: row.expires_at.getTime(), checkedAt: now });
  return { userId: row.user_id, tokenHash };
}

export async function createSession(userId: string, req: Request, res: Response): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.now() + config.sessionDays * 86_400_000);
  await q('insert into sessions (token_hash, user_id, user_agent, ip, expires_at) values ($1, $2, $3, $4, $5)', [
    hashToken(token),
    userId,
    String(req.headers['user-agent'] || '').slice(0, 300),
    String(req.ip || '').slice(0, 64),
    expires,
  ]);
  setSessionCookie(res, token);
  return token;
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionDays * 86_400_000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/' });
}

export function tokenFromRequest(req: Request): string | undefined {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE];
}

/** Attaches req.userId when a valid session cookie is present. Never rejects. */
export async function sessionMiddleware(req: Request, _res: Response, next: NextFunction) {
  try {
    const s = await resolveSession(tokenFromRequest(req));
    if (s) {
      req.userId = s.userId;
      req.sessionHash = s.tokenHash;
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.userId) return next(unauthorized());
  next();
}

/** Helper for handlers: the logged-in user's id (requireAuth must run first). */
export function me(req: Request): string {
  if (!req.userId) throw unauthorized();
  return req.userId;
}
