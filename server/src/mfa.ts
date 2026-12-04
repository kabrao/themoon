import type { PoolClient } from 'pg';
import { hashToken, newToken } from './auth';
import { config } from './config';
import { q, tx } from './db';
import { hit } from './lib/rateLimit';
import { newBackupCodes, normalizeBackupCode, verifyTotp } from './totp';

// Two-step login. After the right password, accounts with an authenticator app get a short-lived
// "ticket" instead of a session; trading the ticket plus a 6-digit code (or a backup code) for a
// session finishes the login.

const TICKET_MS = 5 * 60_000;
const tickets = new Map<string, { userId: string; expiresAt: number; tries: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [k, t] of tickets) if (t.expiresAt <= now) tickets.delete(k);
}, 60_000).unref();

export function issueMfaTicket(userId: string): string {
  const ticket = newToken(24);
  tickets.set(hashToken(ticket), { userId, expiresAt: Date.now() + TICKET_MS, tries: 0 });
  return ticket;
}

/** The user a ticket belongs to, or null if it's unknown, expired or used up. Counts a try. */
export function useMfaTicket(ticket: string): string | null {
  const key = hashToken(ticket);
  const t = tickets.get(key);
  if (!t || t.expiresAt <= Date.now()) {
    tickets.delete(key);
    return null;
  }
  t.tries++;
  if (t.tries > 5) {
    tickets.delete(key);
    return null;
  }
  return t.userId;
}

export function finishMfaTicket(ticket: string) {
  tickets.delete(hashToken(ticket));
}

/**
 * Check a code for a user with two-step login on: a 6-digit app code (each one works once)
 * or an unused backup code (then spent). Rate limited per account.
 */
export async function checkMfaCode(userId: string, code: string): Promise<'totp' | 'backup' | null> {
  if (!hit('mfa-user', userId, 10, 15 * 60_000)) return null;
  return tx(async (c: PoolClient) => {
    const { rows } = await c.query('select totp_secret, totp_last_step from users where id = $1 for update', [userId]);
    const u = rows[0];
    if (!u?.totp_secret) return null;
    const step = verifyTotp(u.totp_secret, code, Number(u.totp_last_step));
    if (step !== null) {
      await c.query('update users set totp_last_step = $2 where id = $1', [userId, step]);
      return 'totp';
    }
    const norm = normalizeBackupCode(code);
    if (norm.length !== 8) return null;
    const used = await c.query(
      'update mfa_backup_codes set used_at = now() where user_id = $1 and code_hash = $2 and used_at is null returning 1',
      [userId, hashToken(`${userId}:${norm}`)],
    );
    return used.rowCount ? 'backup' : null;
  });
}

/** Replace a user's backup codes. Returns the new codes (shown once, only their hashes are kept). */
export async function makeBackupCodes(userId: string, c?: PoolClient): Promise<string[]> {
  const codes = newBackupCodes();
  const run = c ? (sql: string, p: unknown[]) => c.query(sql, p as any[]) : (sql: string, p: unknown[]) => q(sql, p);
  await run('delete from mfa_backup_codes where user_id = $1', [userId]);
  for (const code of codes) {
    await run('insert into mfa_backup_codes (user_id, code_hash) values ($1, $2)', [userId, hashToken(`${userId}:${normalizeBackupCode(code)}`)]);
  }
  return codes;
}

export async function backupCodesLeft(userId: string): Promise<number> {
  const rows = await q<{ n: number }>('select count(*)::int as n from mfa_backup_codes where user_id = $1 and used_at is null', [userId]);
  return rows[0]?.n ?? 0;
}

export const mfaIssuer = () => config.appName;
