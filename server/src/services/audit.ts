import type { AuditAction, AuditEntry } from '../../../shared/types';
import { q } from '../db';
import { log } from '../lib/log';
import { snowflake } from '../lib/snowflake';

/** How long a space keeps its history. Old lines are trimmed now and then when new ones are written. */
const KEEP_DAYS = 180;
let writes = 0;

type Details = AuditEntry['details'];

/**
 * Write one line of a space's history. Best effort: a failure here never stops the action itself,
 * it only leaves a gap in the history (and a warning in the log).
 */
export async function logAudit(guildId: string, actorId: string | null, action: AuditAction, targetUserId: string | null = null, details: Details = {}) {
  try {
    await q(
      `insert into guild_audit_log (id, guild_id, actor_id, action, target_user_id, details) values ($1, $2, $3, $4, $5, $6)`,
      [snowflake(), guildId, actorId, action, targetUserId, JSON.stringify(details)],
    );
    if (++writes % 200 === 0) {
      await q(`delete from guild_audit_log where created_at < now() - make_interval(days => $1)`, [KEEP_DAYS]);
    }
  } catch (err) {
    log.warn('audit log write failed', action, err);
  }
}

export function toAuditEntry(r: any): AuditEntry {
  return {
    id: r.id,
    action: r.action,
    actorId: r.actor_id ?? null,
    targetUserId: r.target_user_id ?? null,
    details: r.details ?? {},
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function readAudit(guildId: string, opts: { before?: string; limit: number; action?: string; userId?: string }) {
  const rows = await q(
    `select * from guild_audit_log
      where guild_id = $1
        and ($2::bigint is null or id < $2)
        and ($3::text is null or action like $3 || '%')
        and ($4::bigint is null or actor_id = $4 or target_user_id = $4)
      order by id desc limit $5`,
    [guildId, opts.before ?? null, opts.action ?? null, opts.userId ?? null, opts.limit],
  );
  return rows.map(toAuditEntry);
}
