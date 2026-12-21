import { DEFAULT_EVERYONE_PERMISSIONS } from '../../../shared/types';
import { scheduleTimeoutEnd } from './timeouts';
import { one, q, tx, type Db, pool } from '../db';
import { badRequest, forbidden } from '../lib/errors';
import { log } from '../lib/log';
import { snowflake } from '../lib/snowflake';
import { deleteVoiceRoom, removeFromVoiceRooms } from '../livekit';
import {
  closeGuildRoom,
  dropVoice,
  dropVoiceForChannel,
  emitToGuild,
  emitToUsers,
  joinGuildRoom,
  leaveGuildRoom,
  presenceOf,
  presencesFor,
  activitiesFor,
  voiceStatesFor,
} from '../realtime';
import { forgetChannelAccess } from '../access';
import { buildGuildBundle } from '../ready';
import { loadMessage, toMember, toNearUser } from '../serialize';
import { removeChannelFiles, removeDir, removeKeyFiles } from '../storage';

/** An invite row that can still be used, or null. */
export async function findUsableInvite(code: string, db: Db = pool) {
  if (!/^[A-Za-z0-9]{4,32}$/.test(code)) return null;
  return one(
    `select * from invites where code = $1
        and (max_uses is null or uses < max_uses)
        and (expires_at is null or expires_at > now())`,
    [code],
    db,
  );
}

/** Send someone the full guild state (after they join or create it). */
async function sendGuildToUser(guildId: string, userId: string) {
  joinGuildRoom(userId, guildId);
  const { bundle, users } = await buildGuildBundle(guildId);
  emitToUsers([userId], 'guild:create', {
    ...bundle,
    users,
    presences: presencesFor(users.map((u) => u.id)),
    activities: await activitiesFor(userId, users.map((u) => u.id)),
    voiceStates: voiceStatesFor(new Set([guildId]), new Set()),
  });
  return bundle;
}

export async function createGuild(ownerId: string, name: string) {
  const guildId = snowflake();
  await tx(async (c) => {
    await c.query('insert into guilds (id, name, owner_id) values ($1, $2, $3)', [guildId, name, ownerId]);
    // The @everyone role shares the guild's id (like Discord).
    await c.query(
      `insert into roles (id, guild_id, name, permissions, position, is_default) values ($1, $1, '@everyone', $2, 0, true)`,
      [guildId, DEFAULT_EVERYONE_PERMISSIONS],
    );
    await c.query('insert into guild_members (guild_id, user_id) values ($1, $2)', [guildId, ownerId]);
    const textCat = snowflake();
    const voiceCat = snowflake();
    const ins = `insert into channels (id, guild_id, type, name, parent_id, position) values ($1, $2, $3, $4, $5, $6)`;
    await c.query(ins, [textCat, guildId, 'category', 'Talk', null, 0]);
    await c.query(ins, [voiceCat, guildId, 'category', 'Hang out', null, 1]);
    await c.query(ins, [snowflake(), guildId, 'text', 'general', textCat, 0]);
    await c.query(ins, [snowflake(), guildId, 'voice', 'General', voiceCat, 0]);
  });
  return sendGuildToUser(guildId, ownerId);
}

/** Add a user to a guild (via invite). Returns early if they're already in. */
export async function joinGuild(guildId: string, userId: string, inviteCode?: string) {
  const result = await tx(async (c) => {
    const ban = await c.query('select 1 from guild_bans where guild_id = $1 and user_id = $2', [guildId, userId]);
    if (ban.rowCount) throw forbidden("You're banned from this server.");
    const existing = await c.query('select 1 from guild_members where guild_id = $1 and user_id = $2', [guildId, userId]);
    if (existing.rowCount) return { already: true as const };
    if (inviteCode) {
      const r = await c.query(
        `update invites set uses = uses + 1
          where code = $1 and guild_id = $2
            and (max_uses is null or uses < max_uses)
            and (expires_at is null or expires_at > now())
        returning code`,
        [inviteCode, guildId],
      );
      if (!r.rowCount) throw badRequest('That invite is invalid or has expired.');
    }
    const { rows: mrows } = await c.query(
      // A timeout survives leaving and coming back: pick up the latest one from the history.
      `insert into guild_members (guild_id, user_id, timeout_until) values ($1, $2, (
         select (details->>'until')::timestamptz from guild_audit_log
          where guild_id = $1 and target_user_id = $2 and action in ('member.timeout', 'member.timeout_end')
          order by id desc limit 1
       )) returning *`,
      [guildId, userId],
    );
    // "X joined the server" message in the first text channel
    const { rows: ch } = await c.query(
      `select id from channels where guild_id = $1 and type = 'text' order by position, id limit 1`,
      [guildId],
    );
    let messageId: string | null = null;
    if (ch[0]) {
      messageId = snowflake();
      await c.query(`insert into messages (id, channel_id, author_id, type) values ($1, $2, $3, 'member_join')`, [
        messageId,
        ch[0].id,
        userId,
      ]);
      await c.query('update channels set last_message_id = $2 where id = $1', [ch[0].id, messageId]);
      await c.query(
        `insert into read_states (user_id, channel_id, last_read_id) values ($1, $2, $3)
         on conflict (user_id, channel_id) do update set last_read_id = $3`,
        [userId, ch[0].id, messageId],
      );
    }
    return { already: false as const, member: mrows[0], messageId };
  });

  if (result.already) return { guildId, alreadyMember: true };
  if (result.member.timeout_until && new Date(result.member.timeout_until).getTime() > Date.now()) {
    scheduleTimeoutEnd(guildId, userId, new Date(result.member.timeout_until));
  }

  const userRow = await one('select * from users where id = $1', [userId]);
  emitToGuild(guildId, 'member:add', {
    member: toMember(result.member, []),
    user: toNearUser(userRow), // they share this space with everyone it goes to
    presence: presenceOf(userId),
  });
  await sendGuildToUser(guildId, userId);
  if (result.messageId) {
    const msg = await loadMessage(result.messageId, guildId);
    if (msg) emitToGuild(guildId, 'message:create', msg);
  }
  return { guildId, alreadyMember: false };
}

/** Remove a member (leave / kick / ban). keepInvites: they left on their own, so their invites stay. */
export async function removeMember(guildId: string, userId: string, reason: string, opts: { keepInvites?: boolean } = {}) {
  await q('delete from guild_members where guild_id = $1 and user_id = $2', [guildId, userId]);
  forgetChannelAccess(userId);
  await q(
    'delete from read_states where user_id = $1 and channel_id in (select id from channels where guild_id = $2)',
    [userId, guildId],
  );
  // A kicked or banned person's invite links would still let their friends in.
  if (!opts.keepInvites) await q('delete from invites where guild_id = $1 and inviter_id = $2', [guildId, userId]);
  emitToGuild(guildId, 'member:remove', { guildId, userId });
  leaveGuildRoom(userId, guildId);
  emitToUsers([userId], 'guild:delete', { id: guildId });
  await dropVoice(userId, { forceLeave: reason, onlyGuildId: guildId });
  // Cut the media connection in every voice channel here, even if the app doesn't think they're in
  // one: they may hold a voice token, or their socket dropped while LiveKit kept them connected.
  const voiceChannels = await q<{ id: string }>(`select id from channels where guild_id = $1 and type = 'voice'`, [guildId]);
  await removeFromVoiceRooms(voiceChannels.map((c) => c.id), userId);
}

export async function deleteGuild(guildId: string) {
  const guild = await one('select * from guilds where id = $1', [guildId]);
  if (!guild) return;
  const channels = await q('select id, type from channels where guild_id = $1', [guildId]);
  const emojis = await q('select id from emojis where guild_id = $1', [guildId]);
  for (const c of channels) {
    if (c.type === 'voice') {
      await dropVoiceForChannel(c.id, 'This server was deleted.');
      await deleteVoiceRoom(c.id);
    }
  }
  await q('delete from guilds where id = $1', [guildId]);
  emitToGuild(guildId, 'guild:delete', { id: guildId });
  closeGuildRoom(guildId);
  // Files: best effort, after the DB is clean.
  (async () => {
    for (const c of channels) await removeChannelFiles(c.id);
    for (const e of emojis) await removeKeyFiles(`emojis/${e.id}`);
    await removeDir(`icons/${guildId}`);
  })().catch((err) => log.warn('guild file cleanup failed', err));
}
