import { randomBytes } from 'node:crypto';
import { channelAccess, forgetChannelAccess } from '../access';
import { forgetUserSessions, hashPassword } from '../auth';
import { one, q } from '../db';
import { badRequest } from '../lib/errors';
import { log } from '../lib/log';
import { removeFromAllVoiceRooms } from '../livekit';
import { disconnectUserExcept, dropVoice, emitToAudience, emitToChannel, emitToUsers, voiceStateOf } from '../realtime';
import { leaveGroupDm } from '../routes/channels';
import { toPublicUser } from '../serialize';
import { removeAttachmentFiles, removeKeyFiles } from '../storage';
import { removeMember } from './guilds';

/** Every voice room someone could be in: their spaces' voice channels, DMs and group DMs. */
export async function voiceRoomsOf(userId: string): Promise<string[]> {
  const rows = await q<{ id: string }>(
    `select c.id from channels c join guild_members m on m.guild_id = c.guild_id where m.user_id = $1 and c.type = 'voice'
     union select channel_id from channel_recipients where user_id = $1`,
    [userId],
  );
  return rows.map((r) => String(r.id));
}

/**
 * Deletes someone's account for good: their messages and files, friends, blocks, servers they're in
 * and group chats. The user row stays as an empty "Deleted account" so old 1:1 chats still open for
 * the other person, but nothing personal is left in it and nobody can log in to it.
 */
export async function deleteAccount(userId: string) {
  const owned = await q<{ name: string }>('select name from guilds where owner_id = $1 order by name', [userId]);
  if (owned.length) {
    throw badRequest(
      `You still own ${owned.length === 1 ? `the space "${owned[0].name}"` : `${owned.length} spaces`}. Give ${owned.length === 1 ? 'it' : 'them'} to someone else or delete ${owned.length === 1 ? 'it' : 'them'} first.`,
      'owns_guilds',
    );
  }
  const self = await one('select * from users where id = $1', [userId]);
  if (!self) return;
  if (self.is_admin) {
    const admins = await one<{ n: number }>('select count(*)::int as n from users where is_admin and not disabled and id <> $1', [userId]);
    if (!admins?.n) throw badRequest("You're the only admin. Make someone else an admin first.", 'last_admin');
  }

  // Lock the account first, so nothing new can happen while it's being emptied.
  await q('update users set disabled = true where id = $1', [userId]);
  await q('delete from sessions where user_id = $1', [userId]);
  forgetUserSessions(userId);
  const v = voiceStateOf(userId);
  await dropVoice(userId, { forceLeave: 'Your account was deleted.' });
  await removeFromAllVoiceRooms(userId, v ? [v.channelId] : [], () => voiceRoomsOf(userId)).catch(() => {});

  // Spaces and group chats
  for (const g of await q<{ guild_id: string }>('select guild_id from guild_members where user_id = $1', [userId])) {
    await removeMember(g.guild_id, userId, 'Your account was deleted.');
  }
  const groups = await q<{ id: string }>(
    `select c.id from channels c join channel_recipients r on r.channel_id = c.id where r.user_id = $1 and c.type = 'group_dm'`,
    [userId],
  );
  for (const g of groups) {
    const a = await channelAccess(g.id, userId).catch(() => null);
    if (a) await leaveGroupDm(a, userId).catch((e) => log.warn('leaving group failed', e));
  }

  // Messages and their files, everywhere they're left (1:1 chats)
  const msgs = await q<{ id: string; channel_id: string }>('select id, channel_id from messages where author_id = $1', [userId]);
  const atts = await q<{ id: string; channel_id: string }>(
    'select a.id, a.channel_id from attachments a join messages m on m.id = a.message_id where m.author_id = $1',
    [userId],
  );
  await q('delete from messages where author_id = $1', [userId]);
  const byChannel = new Map<string, string[]>();
  for (const m of msgs) byChannel.set(m.channel_id, [...(byChannel.get(m.channel_id) ?? []), m.id]);
  for (const [channelId, ids] of byChannel) {
    const ch = await one('select * from channels where id = $1', [channelId]);
    if (!ch) continue;
    const last = await one<{ id: string }>('select id from messages where channel_id = $1 order by id desc limit 1', [channelId]);
    await q('update channels set last_message_id = $2 where id = $1', [channelId, last?.id ?? null]);
    const rec = ch.guild_id ? [] : (await q<{ user_id: string }>('select user_id from channel_recipients where channel_id = $1', [channelId])).map((r) => r.user_id);
    for (const id of ids) emitToChannel(ch, rec, 'message:delete', { id, channelId });
  }

  // Friends, requests and blocks
  const rels = await q<{ other_id: string }>('select other_id from relationships where user_id = $1', [userId]);
  await q('delete from relationships where user_id = $1 or other_id = $1', [userId]);
  for (const r of rels) emitToUsers([r.other_id], 'relationship:remove', { userId });
  await q('delete from blocks where user_id = $1 or blocked_id = $1', [userId]);
  await q('delete from push_subscriptions where user_id = $1', [userId]);
  await q('delete from mfa_backup_codes where user_id = $1', [userId]);
  await q('delete from password_resets where user_id = $1', [userId]);
  await q('delete from read_states where user_id = $1', [userId]);
  const oldPictures = await q<{ key: string }>('delete from profile_image_history where user_id = $1 returning key', [userId]);

  // Empty the profile. The random password hash means nobody can ever log in to it.
  const row = await one(
    `update users set username = $2, display_name = 'Deleted account', password_hash = $3,
            avatar = null, avatar_animated = false, banner = null, banner_animated = false, accent_color = null,
            bio = '', pronouns = '', custom_status = '', status = 'invisible', is_admin = false, disabled = true,
            totp_secret = null, totp_pending_secret = null
      where id = $1 returning *`,
    [userId, `deleted-${userId}`, await hashPassword(randomBytes(32).toString('hex'))],
  );
  forgetChannelAccess(userId);
  await disconnectUserExcept(userId);
  if (row) await emitToAudience(userId, 'user:update', toPublicUser(row)).catch(() => {});

  // Files last: best effort.
  (async () => {
    for (const a of atts) await removeAttachmentFiles(a.channel_id, a.id);
    await removeKeyFiles(self.avatar);
    await removeKeyFiles(self.banner);
    for (const p of oldPictures) await removeKeyFiles(p.key);
  })().catch((e) => log.warn('account file cleanup failed', e));
}
