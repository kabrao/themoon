import { one, q } from '../db';
import { log } from '../lib/log';
import { emitToGuild, refreshVoicePermissions } from '../realtime';
import { toMember } from '../serialize';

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

