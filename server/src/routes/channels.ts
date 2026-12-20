import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { Limits, Permissions, type GifResult } from '../../../shared/types';
import { areConnected, channelAccess, forgetChannelAccess, requirePerm, type ChannelAccess } from '../access';
import { me } from '../auth';
import { blockedEither, blockersAmong } from '../blocks';
import { config } from '../config';
import { one, q } from '../db';
import { toGifEmbed } from '../gifs';
import { badRequest, forbidden, notFound, parse, tooMany } from '../lib/errors';
import { log } from '../lib/log';
import { hit } from '../lib/rateLimit';
import { isSnowflake, snowflake } from '../lib/snowflake';
import { removeFromVoiceRoom } from '../livekit';
import { dropVoice, emitToChannel, emitToUsers, setCallRecipients } from '../realtime';
import { hydrateMessages, loadMessage, toChannel, toPublicUser } from '../serialize';
import { createMessage, resolveMentions, type NewAttachment } from '../services/messages';
import { cleanupTmp, removeAttachmentFiles, storeAttachment } from '../storage';
import { deleteGuildChannel, normalizeChannelName } from './guilds';
import { logAudit } from '../services/audit';
import { idParam, messageUpload } from './util';

export const channelsRouter = Router();

const TEXT_TYPES = new Set(['text', 'voice', 'dm', 'group_dm']);

function guildId(a: ChannelAccess): string | null {
  return a.channel.guild_id ?? null;
}

// ------------------------------------------------------------------ channel edit / delete

channelsRouter.patch('/channels/:channelId', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  const b = parse(
    z.object({
      name: z.string().trim().min(1).max(Limits.CHANNEL_NAME_MAX).optional(),
      topic: z.string().max(Limits.TOPIC_MAX).optional(),
      parentId: z.string().refine(isSnowflake).nullable().optional(),
    }),
    req.body,
  );
  if (a.channel.type === 'dm') throw badRequest("Direct messages can't be renamed.");
  if (a.channel.type === 'group_dm') {
    if (b.name === undefined) return res.json(toChannel(a.channel, a.recipientIds));
    const row = await one('update channels set name = $2 where id = $1 returning *', [a.channel.id, b.name.slice(0, 100)]);
    const ch = toChannel(row, a.recipientIds);
    emitToUsers(a.recipientIds, 'channel:update', ch);
    await createMessage({ access: a, authorId: userId, content: '', type: 'group_rename', meta: { name: b.name } });
    return res.json(ch);
  }
  requirePerm(a.guild!, Permissions.MANAGE_CHANNELS);
  const name = b.name !== undefined ? normalizeChannelName(a.channel.type, b.name) || a.channel.name : a.channel.name;
  let parentId = a.channel.parent_id;
  if (b.parentId !== undefined && a.channel.type !== 'category') {
    if (b.parentId === null) parentId = null;
    else {
      const p = await one(`select id from channels where id = $1 and guild_id = $2 and type = 'category'`, [b.parentId, a.channel.guild_id]);
      if (!p) throw badRequest('Category not found.');
      parentId = p.id;
    }
  }
  const row = await one('update channels set name = $2, topic = $3, parent_id = $4 where id = $1 returning *', [
    a.channel.id,
    name,
    b.topic ?? a.channel.topic,
    parentId,
  ]);
  const ch = toChannel(row);
  emitToChannel(row, [], 'channel:update', ch);
  const changes: string[] = [];
  if (row.name !== a.channel.name) changes.push('name');
  if (row.topic !== a.channel.topic) changes.push('description');
  if ((row.parent_id ?? null) !== (a.channel.parent_id ?? null)) changes.push('group');
  if (changes.length) {
    void logAudit(a.channel.guild_id, userId, 'channel.update', null, {
      name: row.name,
      type: row.type,
      changes,
      ...(row.name !== a.channel.name ? { from: a.channel.name } : {}),
    });
  }
  res.json(ch);
});

export async function leaveGroupDm(a: ChannelAccess, userId: string, removedBy?: string) {
  const ch = a.channel;
  await q('delete from channel_recipients where channel_id = $1 and user_id = $2', [ch.id, userId]);
  forgetChannelAccess(userId);
  const remaining = a.recipientIds.filter((id) => id !== userId);
  emitToUsers([userId], 'channel:delete', { id: ch.id, guildId: null });
  await dropVoice(userId, {
    forceLeave: removedBy && removedBy !== userId ? 'You were removed from the group.' : 'You left the group.',
    onlyChannelId: ch.id,
  });
  // Also cut the media connection, even if the app doesn't think they're in the call (a voice token
  // they never joined with, or a dropped socket while LiveKit kept them connected).
  await removeFromVoiceRoom(ch.id, userId);
  setCallRecipients(ch.id, remaining);
  if (!remaining.length) {
    await q('delete from channels where id = $1', [ch.id]);
    return;
  }
  let ownerId = ch.owner_id;
  if (ownerId === userId) {
    ownerId = remaining[0];
    await q('update channels set owner_id = $2 where id = $1', [ch.id, ownerId]);
  }
  const row = await one('select * from channels where id = $1', [ch.id]);
  emitToUsers(remaining, 'channel:update', toChannel(row, remaining));
  const access: ChannelAccess = { ...a, channel: row, recipientIds: remaining };
  await createMessage({
    access,
    authorId: removedBy ?? userId,
    content: '',
    type: 'group_remove',
    meta: { userId },
  });
}

channelsRouter.delete('/channels/:channelId', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  if (a.channel.type === 'dm') {
    await q('update channel_recipients set hidden = true where channel_id = $1 and user_id = $2', [a.channel.id, userId]);
    emitToUsers([userId], 'channel:update', toChannel(a.channel, a.recipientIds, true));
    return res.json({ ok: true });
  }
  if (a.channel.type === 'group_dm') {
    await leaveGroupDm(a, userId);
    return res.json({ ok: true });
  }
  requirePerm(a.guild!, Permissions.MANAGE_CHANNELS);
  await deleteGuildChannel(a.guild!, a.channel);
  void logAudit(a.channel.guild_id, userId, 'channel.delete', null, { name: a.channel.name, type: a.channel.type });
  res.json({ ok: true });
});

// group DM members
channelsRouter.put('/channels/:channelId/recipients/:userId', async (req, res) => {
  const actor = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), actor);
  const target = idParam(req, 'userId');
  if (a.channel.type !== 'group_dm') throw badRequest('You can only add people to group DMs.');
  if (a.recipientIds.includes(target)) return res.json(toChannel(a.channel, a.recipientIds));
  if (a.recipientIds.length >= Limits.GROUP_DM_MAX) throw badRequest(`Group DMs can have at most ${Limits.GROUP_DM_MAX} people.`);
  if (!(await areConnected(actor, target))) throw forbidden('You can only add friends or people you share a server with.');
  if (await blockedEither(actor, target)) throw forbidden("You can't add this person.");
  await q('insert into channel_recipients (channel_id, user_id) values ($1, $2) on conflict do nothing', [a.channel.id, target]);
  const all = [...a.recipientIds, target];
  const ch = toChannel(a.channel, all);
  // Send everyone's profile along, so nobody shows up as "Unknown user" until a reload.
  for (const u of await q('select * from users where id = any($1::bigint[])', [all])) emitToUsers(all, 'user:update', toPublicUser(u));
  emitToUsers(a.recipientIds, 'channel:update', ch);
  emitToUsers([target], 'channel:create', ch);
  setCallRecipients(a.channel.id, all);
  await createMessage({ access: { ...a, recipientIds: all }, authorId: actor, content: '', type: 'group_add', meta: { userId: target } });
  res.json(ch);
});

channelsRouter.delete('/channels/:channelId/recipients/:userId', async (req, res) => {
  const actor = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), actor);
  const target = idParam(req, 'userId');
  if (a.channel.type !== 'group_dm') throw badRequest('Not a group DM.');
  if (target !== actor && a.channel.owner_id !== actor) throw forbidden('Only the group owner can remove people.');
  if (!a.recipientIds.includes(target)) throw notFound();
  await leaveGroupDm(a, target, actor);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ messages: read

channelsRouter.get('/channels/:channelId/messages', async (req, res) => {
  const a = await channelAccess(idParam(req, 'channelId'), me(req));
  const limitN = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
  const before = isSnowflake(req.query.before) ? req.query.before : null;
  const after = isSnowflake(req.query.after) ? req.query.after : null;
  const around = isSnowflake(req.query.around) ? req.query.around : null;
  let rows: any[];
  if (around) {
    const half = Math.floor(limitN / 2);
    const older = await q('select * from messages where channel_id = $1 and id <= $2 order by id desc limit $3', [a.channel.id, around, half + 1]);
    const newer = await q('select * from messages where channel_id = $1 and id > $2 order by id asc limit $3', [a.channel.id, around, half]);
    rows = [...older.reverse(), ...newer];
  } else if (after) {
    rows = await q('select * from messages where channel_id = $1 and id > $2 order by id asc limit $3', [a.channel.id, after, limitN]);
  } else if (before) {
    rows = (await q('select * from messages where channel_id = $1 and id < $2 order by id desc limit $3', [a.channel.id, before, limitN])).reverse();
  } else {
    rows = (await q('select * from messages where channel_id = $1 order by id desc limit $2', [a.channel.id, limitN])).reverse();
  }
  res.json(await hydrateMessages(rows, guildId(a)));
});

channelsRouter.get('/channels/:channelId/pins', async (req, res) => {
  const a = await channelAccess(idParam(req, 'channelId'), me(req));
  const rows = await q('select * from messages where channel_id = $1 and pinned order by id desc limit 50', [a.channel.id]);
  res.json(await hydrateMessages(rows, guildId(a)));
});

channelsRouter.get('/channels/:channelId/search', async (req, res) => {
  const a = await channelAccess(idParam(req, 'channelId'), me(req));
  const text = String(req.query.q ?? '').trim().slice(0, 100);
  if (!text) return res.json([]);
  const pattern = '%' + text.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  const rows = await q(
    `select * from messages where channel_id = $1 and content ilike $2 order by id desc limit 25`,
    [a.channel.id, pattern],
  );
  res.json(await hydrateMessages(rows, guildId(a)));
});

// ------------------------------------------------------------------ messages: send

// Uploads that are still coming in, per person: how many and how many bytes (by Content-Length).
// Counting them stops someone from beating their allowance by sending many files at the same time,
// and lets a too-big upload be refused before it's written to the server's disk.
const inflight = new Map<string, { count: number; bytes: number }>();
const MAX_PARALLEL_UPLOADS = 3;

function release(userId: string, bytes: number) {
  const f = inflight.get(userId);
  if (!f) return;
  f.count--;
  f.bytes -= bytes;
  if (f.count <= 0) inflight.delete(userId);
}

/** Runs before the files are read: limits parallel uploads and checks the allowance up front. */
const uploadGate: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();
  const userId = me(req);
  const size = Number(req.headers['content-length']);
  if (!Number.isFinite(size) || size <= 0) return next(badRequest('Upload size missing. Try again.'));
  const f = inflight.get(userId) ?? { count: 0, bytes: 0 };
  if (f.count >= MAX_PARALLEL_UPLOADS) return next(tooMany('Wait for your other uploads to finish.'));
  // Reserve first (no await in between), so uploads sent at the same moment all see each other.
  f.count++;
  f.bytes += size;
  inflight.set(userId, f);
  let done = false;
  const free = () => {
    if (done) return;
    done = true;
    release(userId, size);
  };
  res.on('close', free);
  res.on('finish', free);
  checkUploadQuota(userId, 0, f.bytes).then(
    () => next(),
    (err) => {
      free();
      next(err);
    },
  );
};

/** Sign-ups are open, so each person gets a storage allowance for attachments (admins don't). */
async function checkUploadQuota(userId: string, incoming: number, pending = 0) {
  if (!config.uploadQuotaMb) return;
  const row = await one<{ used: string; is_admin: boolean }>(
    `select coalesce((select sum(a.size) from attachments a join messages m on m.id = a.message_id where m.author_id = $1), 0)::text as used,
            (select is_admin from users where id = $1) as is_admin`,
    [userId],
  );
  if (row?.is_admin) return;
  const limit = config.uploadQuotaMb * 1024 * 1024;
  if (Number(row?.used ?? 0) + incoming + pending > limit) {
    throw badRequest(
      `You've used your ${config.uploadQuotaMb >= 1024 ? `${+(config.uploadQuotaMb / 1024).toFixed(1)} GB` : `${config.uploadQuotaMb} MB`} of uploads. Delete some old files or ask the admin for more space.`,
      'upload_quota',
    );
  }
}

const gifSchema = z.object({
  provider: z.enum(['klipy', 'giphy']),
  id: z.string().min(1).max(100),
  title: z.string().max(300).default(''),
  gif: z.string().url().max(1000),
  mp4: z.string().url().max(1000).nullable().default(null),
  webm: z.string().url().max(1000).nullable().default(null),
  preview: z.string().url().max(1000),
  width: z.number().min(1).max(10000),
  height: z.number().min(1).max(10000),
});

const sendSchema = z.object({
  content: z.string().max(Limits.MESSAGE_MAX, `Messages can be at most ${Limits.MESSAGE_MAX} characters.`).default(''),
  nonce: z.string().max(64).optional(),
  replyToId: z.string().refine(isSnowflake).nullable().optional(),
  replyPing: z.boolean().default(true),
  gif: gifSchema.nullable().optional(),
});

/**
 * Sends seen in the last 10 minutes, by author + channel + nonce. When the reply to a send gets lost
 * (a phone dropping off Wi-Fi), the app shows Retry: sending again with the same nonce gives back the
 * message that was already saved instead of a copy.
 */
const recentSends = new Map<string, { id: Promise<string | null>; at: number }>();
const SEND_MEMORY_MS = 10 * 60_000;
function forgetOldSends() {
  const cutoff = Date.now() - SEND_MEMORY_MS;
  for (const [k, v] of recentSends) {
    if (v.at >= cutoff) break; // oldest first
    recentSends.delete(k);
  }
}

channelsRouter.post('/channels/:channelId/messages', uploadGate, messageUpload, async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const stored: NewAttachment[] = [];
  let cid: string | null = null;
  try {
    const userId = me(req);
    const a = await channelAccess(idParam(req, 'channelId'), userId);
    cid = a.channel.id;
    if (!TEXT_TYPES.has(a.channel.type)) throw badRequest("You can't send messages here.");
    requirePerm(a, Permissions.SEND_MESSAGES, "You can't send messages in this channel.");
    if (files.length) requirePerm(a, Permissions.ATTACH_FILES, "You can't upload files in this channel.");
    if (a.channel.type === 'dm') {
      const other = a.recipientIds.find((id) => id !== userId);
      if (other && (await blockedEither(userId, other))) throw forbidden("You can't message this person.");
      if (other && (await one('select 1 from users where id = $1 and disabled', [other]))) throw forbidden("This account can't get messages anymore.");
    }
    if (!hit('send', userId, 12, 8000)) throw tooMany('You are sending messages too fast.');

    let raw: unknown = req.body;
    if (typeof req.body?.payload_json === 'string') {
      try {
        raw = JSON.parse(req.body.payload_json);
      } catch {
        throw badRequest('Invalid payload.');
      }
    }
    const b = parse(sendSchema, raw ?? {});
    const content = b.content.replace(/\r\n/g, '\n').trim();

    forgetOldSends();
    const sendKey = b.nonce ? `${userId}:${a.channel.id}:${b.nonce}` : null;
    const earlier = sendKey ? recentSends.get(sendKey) : undefined;
    if (earlier) {
      const id = await earlier.id;
      const msg = id ? await loadMessage(id, a.channel.guild_id ?? null) : null;
      if (msg) {
        res.status(200).json({ ...msg, nonce: b.nonce });
        return;
      }
    }
    let settle: (id: string | null) => void = () => {};
    if (sendKey) {
      recentSends.delete(sendKey);
      recentSends.set(sendKey, { id: new Promise((r) => (settle = r)), at: Date.now() });
    }
    try {

      const embeds = [];
      if (b.gif) {
        const e = toGifEmbed(b.gif.provider, b.gif as GifResult);
        if (!e) throw badRequest('That GIF is from an unsupported source.');
        embeds.push(e);
      }
      if (!content && !files.length && !embeds.length) throw badRequest("You can't send an empty message.");

      let replyPing: string | null = null;
      if (b.replyToId) {
        const target = await one('select id, author_id from messages where id = $1 and channel_id = $2', [b.replyToId, a.channel.id]);
        if (!target) throw badRequest('The message you are replying to was deleted.');
        if (b.replyPing) replyPing = target.author_id;
      }

      if (files.length) await checkUploadQuota(userId, files.reduce((n, f) => n + f.size, 0));
      for (const f of files) {
        const id = snowflake();
        const info = await storeAttachment(f.path, Buffer.from(f.originalname, 'latin1').toString('utf8'), a.channel.id, id);
        stored.push({ ...info, id, spoiler: /^SPOILER_/i.test(f.originalname) });
      }

      const msg = await createMessage({
        access: a,
        authorId: userId,
        content,
        replyToId: b.replyToId ?? null,
        replyPing,
        embeds,
        attachments: stored,
        nonce: b.nonce,
      });
      settle(msg.id);
      res.status(201).json(msg);
    } catch (err) {
      settle(null);
      if (sendKey) recentSends.delete(sendKey);
      throw err;
    }
  } catch (err) {
    // roll back stored files if the message didn't make it
    if (cid) for (const s of stored) await removeAttachmentFiles(cid, s.id);
    throw err;
  } finally {
    await cleanupTmp(files);
  }
});

// ------------------------------------------------------------------ messages: edit / delete

async function messageIn(a: ChannelAccess, messageId: string) {
  const row = await one('select * from messages where id = $1 and channel_id = $2', [messageId, a.channel.id]);
  if (!row) throw notFound('Message not found.');
  return row;
}

channelsRouter.patch('/channels/:channelId/messages/:messageId', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  const row = await messageIn(a, idParam(req, 'messageId'));
  if (row.author_id !== userId) throw forbidden('You can only edit your own messages.');
  if (row.type !== 'default' && row.type !== 'reply') throw badRequest("System messages can't be edited.");
  const b = parse(z.object({ content: z.string().max(Limits.MESSAGE_MAX) }), req.body);
  const content = b.content.replace(/\r\n/g, '\n').trim();
  const hasExtras = (await one('select 1 from attachments where message_id = $1 limit 1', [row.id])) || (row.embeds ?? []).length > 0;
  if (!content && !hasExtras) throw badRequest("A message can't be empty. Delete it instead.");
  const m = await resolveMentions(a, userId, content);
  await q(
    `update messages set content = $2, edited_at = now(), mentions = $3::bigint[], mention_roles = $4::bigint[], mention_everyone = $5 where id = $1`,
    [row.id, content, m.mentions, m.mentionRoles, m.mentionEveryone],
  );
  const msg = await loadMessage(row.id, guildId(a));
  emitToChannel(a.channel, a.recipientIds, 'message:update', msg!);
  res.json(msg);
});

channelsRouter.delete('/channels/:channelId/messages/:messageId', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  const row = await messageIn(a, idParam(req, 'messageId'));
  const isAuthor = row.author_id === userId;
  if (!isAuthor) {
    if (a.isDm) throw forbidden('You can only delete your own messages.');
    requirePerm(a, Permissions.MANAGE_MESSAGES, 'You can only delete your own messages.');
  }
  if (row.type === 'call' && !a.isDm) throw badRequest("That message can't be deleted.");
  const atts = await q('select id from attachments where message_id = $1', [row.id]);
  await q('delete from messages where id = $1', [row.id]);
  let lastMessageId: string | null | undefined;
  if (a.channel.last_message_id === row.id) {
    const prev = await one('select id from messages where channel_id = $1 order by id desc limit 1', [a.channel.id]);
    lastMessageId = prev?.id ?? null;
    await q('update channels set last_message_id = $2 where id = $1', [a.channel.id, lastMessageId]);
  }
  // People who hadn't read it yet got a badge for it (every DM message, or a mention): take it back,
  // so an "oops, wrong chat" message deleted right away doesn't leave a dot that never goes away.
  let badged = a.isDm ? a.recipientIds.filter((id) => id !== row.author_id) : ((row.mentions as string[] | null) ?? []).map(String);
  // People who blocked the author never got a badge from them.
  if (badged.length) {
    const blockers = await blockersAmong(String(row.author_id), badged);
    badged = badged.filter((id) => !blockers.has(id));
  }
  if (badged.length) {
    const lowered = await q<{ user_id: string; last_read_id: string; mention_count: number }>(
      `update read_states set mention_count = mention_count - 1
        where channel_id = $1 and user_id = any($2::bigint[]) and last_read_id < $3 and mention_count > 0
        returning user_id, last_read_id, mention_count`,
      [a.channel.id, badged, row.id],
    );
    for (const r of lowered) {
      emitToUsers([String(r.user_id)], 'read:update', { channelId: a.channel.id, lastReadId: String(r.last_read_id), mentionCount: r.mention_count });
    }
  }
  emitToChannel(a.channel, a.recipientIds, 'message:delete', { id: row.id, channelId: a.channel.id, lastMessageId });
  for (const att of atts) void removeAttachmentFiles(a.channel.id, att.id).catch((e) => log.warn('file cleanup failed', e));
  res.json({ ok: true });
});

// ------------------------------------------------------------------ pins

channelsRouter.put('/channels/:channelId/pins/:messageId', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  if (!a.isDm) requirePerm(a, Permissions.MANAGE_MESSAGES, 'You need Manage Messages to pin.');
  const row = await messageIn(a, idParam(req, 'messageId'));
  if (row.pinned) return res.json({ ok: true });
  const count = await one<{ n: number }>('select count(*)::int as n from messages where channel_id = $1 and pinned', [a.channel.id]);
  if ((count?.n ?? 0) >= 50) throw badRequest('This channel already has 50 pinned messages.');
  await q('update messages set pinned = true where id = $1', [row.id]);
  const msg = await loadMessage(row.id, guildId(a));
  emitToChannel(a.channel, a.recipientIds, 'message:update', msg!);
  await createMessage({ access: a, authorId: userId, content: '', type: 'pin', replyToId: row.id, replyPing: null });
  res.json({ ok: true });
});

channelsRouter.delete('/channels/:channelId/pins/:messageId', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  if (!a.isDm) requirePerm(a, Permissions.MANAGE_MESSAGES, 'You need Manage Messages to unpin.');
  const row = await messageIn(a, idParam(req, 'messageId'));
  await q('update messages set pinned = false where id = $1', [row.id]);
  const msg = await loadMessage(row.id, guildId(a));
  emitToChannel(a.channel, a.recipientIds, 'message:update', msg!);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ reactions

const CUSTOM_EMOJI = /^<(a?):([A-Za-z0-9_]{2,32}):(\d{1,20})>$/;
const UNICODE_EMOJI = /^(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}‍️⃣#*0-9\u{E0020}-\u{E007F}])+$/u;

async function validateEmoji(raw: string): Promise<string> {
  const emoji = raw.trim();
  const m = CUSTOM_EMOJI.exec(emoji);
  if (m) {
    const row = await one('select id, name, animated from emojis where id = $1', [m[3]]);
    if (!row) throw badRequest('That custom emoji no longer exists.');
    return `<${row.animated ? 'a' : ''}:${row.name}:${row.id}>`;
  }
  if (emoji.length > 0 && emoji.length <= 48 && UNICODE_EMOJI.test(emoji) && /[\p{Extended_Pictographic}\p{Regional_Indicator}⃣]/u.test(emoji)) {
    return emoji;
  }
  throw badRequest("That isn't an emoji.");
}

channelsRouter.put('/channels/:channelId/messages/:messageId/reactions/:emoji', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  requirePerm(a, Permissions.ADD_REACTIONS, "You can't react in this channel.");
  const row = await messageIn(a, idParam(req, 'messageId'));
  const emoji = await validateEmoji(String(req.params.emoji));
  if (!hit('react', userId, 30, 10_000)) throw tooMany();
  const distinct = await one<{ n: number }>('select count(distinct emoji)::int as n from reactions where message_id = $1', [row.id]);
  const exists = await one('select 1 from reactions where message_id = $1 and emoji = $2 limit 1', [row.id, emoji]);
  if (!exists && (distinct?.n ?? 0) >= 20) throw badRequest('This message already has 20 different reactions.');
  const ins = await q(
    'insert into reactions (message_id, emoji, user_id) values ($1, $2, $3) on conflict do nothing returning 1',
    [row.id, emoji, userId],
  );
  if (ins.length) emitToChannel(a.channel, a.recipientIds, 'reaction:add', { messageId: row.id, channelId: a.channel.id, emoji, userId });
  res.json({ ok: true });
});

channelsRouter.delete('/channels/:channelId/messages/:messageId/reactions/:emoji', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  const row = await messageIn(a, idParam(req, 'messageId'));
  const emoji = String(req.params.emoji).trim();
  const del = await q('delete from reactions where message_id = $1 and emoji = $2 and user_id = $3 returning 1', [row.id, emoji, userId]);
  if (del.length) emitToChannel(a.channel, a.recipientIds, 'reaction:remove', { messageId: row.id, channelId: a.channel.id, emoji, userId });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ read states

channelsRouter.post('/channels/:channelId/ack', async (req, res) => {
  const userId = me(req);
  const a = await channelAccess(idParam(req, 'channelId'), userId);
  const b = parse(z.object({ messageId: z.string().refine(isSnowflake) }), req.body);
  const row = await one(
    `insert into read_states (user_id, channel_id, last_read_id, mention_count) values ($1, $2, $3, 0)
     on conflict (user_id, channel_id) do update set last_read_id = greatest(read_states.last_read_id, $3), mention_count = 0
     returning *`,
    [userId, a.channel.id, b.messageId],
  );
  emitToUsers([userId], 'read:update', { channelId: a.channel.id, lastReadId: row.last_read_id, mentionCount: 0 });
  res.json({ ok: true });
});
