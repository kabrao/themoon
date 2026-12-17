import type { Embed, Message, MessageType } from '../../../shared/types';
import { Permissions, hasPermission } from '../../../shared/types';
import { channelAccess, type ChannelAccess } from '../access';
import { blockersAmong } from '../blocks';
import { one, q, tx } from '../db';
import { log } from '../lib/log';
import { allLevelSubscribers, pushToUsers } from '../push';
import { snowflake } from '../lib/snowflake';
import { emitToChannel, emitToUsers, presenceOf } from '../realtime';
import { hydrateMessages, toChannel } from '../serialize';
import type { StoredAttachment } from '../storage';

export interface ParsedMentions {
  users: Set<string>;
  roles: Set<string>;
  everyone: boolean;
  here: boolean;
}

/** Pull <@id>, <@&role>, @everyone and @here out of message text (ignoring code). */
export function extractMentions(content: string): ParsedMentions {
  const text = content.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const users = new Set<string>();
  const roles = new Set<string>();
  for (const m of text.matchAll(/<@!?(\d{1,20})>/g)) users.add(m[1]);
  for (const m of text.matchAll(/<@&(\d{1,20})>/g)) roles.add(m[1]);
  return {
    users,
    roles,
    everyone: /(^|[^\w@])@everyone\b/.test(text),
    here: /(^|[^\w@])@here\b/.test(text),
  };
}

/** Work out who a message actually pings (only real members, respecting permissions). */
export async function resolveMentions(access: ChannelAccess, authorId: string, content: string) {
  const parsed = extractMentions(content);
  let audience: string[];
  if (access.isDm) audience = access.recipientIds;
  else audience = (await q('select user_id from guild_members where guild_id = $1', [access.channel.guild_id])).map((r) => r.user_id);
  const audienceSet = new Set(audience);

  const mentions = [...parsed.users].filter((id) => audienceSet.has(id)).slice(0, 50);
  let mentionRoles: string[] = [];
  const canEveryone = hasPermission(access.perms, Permissions.MENTION_EVERYONE);
  if (!access.isDm && parsed.roles.size) {
    const roles = access.guild!.roles.filter((r) => parsed.roles.has(r.id) && !r.is_default && (r.mentionable || canEveryone));
    mentionRoles = roles.map((r) => r.id);
  }
  const mentionEveryone = (parsed.everyone || parsed.here) && canEveryone;

  // Who gets a mention badge
  const notify = new Set<string>(mentions);
  if (mentionRoles.length) {
    const rows = await q(
      'select distinct user_id from member_roles where guild_id = $1 and role_id = any($2::bigint[])',
      [access.channel.guild_id, mentionRoles],
    );
    for (const r of rows) notify.add(r.user_id);
  }
  if (mentionEveryone) {
    for (const id of audience) {
      if (parsed.everyone || presenceOf(id) !== 'offline') notify.add(id);
    }
  }
  if (access.isDm) for (const id of audience) notify.add(id); // every DM message counts
  notify.delete(authorId);
  // People who blocked the author get no badge, ping or notification from them.
  for (const id of await blockersAmong(authorId, [...notify])) notify.delete(id);
  return { mentions, mentionRoles, mentionEveryone, notify: [...notify], audience };
}

export interface NewAttachment extends StoredAttachment {
  id: string;
  spoiler: boolean;
}

export async function createMessage(opts: {
  access: ChannelAccess;
  authorId: string;
  content: string;
  type?: MessageType;
  replyToId?: string | null;
  /** extra user to ping (the author of the message being replied to) */
  replyPing?: string | null;
  embeds?: Embed[];
  attachments?: NewAttachment[];
  nonce?: string;
  meta?: Record<string, unknown> | null;
}): Promise<Message> {
  const { access } = opts;
  const channel = access.channel;
  const id = snowflake();
  const m = await resolveMentions(access, opts.authorId, opts.content);
  if (opts.replyPing && opts.replyPing !== opts.authorId && m.audience.includes(opts.replyPing) && !(await blockersAmong(opts.authorId, [opts.replyPing])).size) {
    if (!m.mentions.includes(opts.replyPing)) m.mentions.push(opts.replyPing);
    if (!m.notify.includes(opts.replyPing)) m.notify.push(opts.replyPing);
  }

  let authorLastRead = id;
  const unhidden = await tx(async (c) => {
    await c.query(
      `insert into messages (id, channel_id, author_id, type, content, reply_to_id, embeds, mentions, mention_roles, mention_everyone, meta)
       values ($1, $2, $3, $4, $5, $6, $7, $8::bigint[], $9::bigint[], $10, $11)`,
      [
        id,
        channel.id,
        opts.authorId,
        opts.type ?? (opts.replyToId ? 'reply' : 'default'),
        opts.content,
        opts.replyToId ?? null,
        JSON.stringify(opts.embeds ?? []),
        m.mentions,
        m.mentionRoles,
        m.mentionEveryone,
        opts.meta ? JSON.stringify(opts.meta) : null,
      ],
    );
    for (const a of opts.attachments ?? []) {
      await c.query(
        `insert into attachments (id, message_id, channel_id, filename, content_type, size, width, height, has_preview, spoiler)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [a.id, id, channel.id, a.filename, a.contentType, a.size, a.width, a.height, a.hasPreview, a.spoiler],
      );
    }
    await c.query('update channels set last_message_id = $2 where id = $1', [channel.id, id]);
    // the author has obviously read their own message
    const read = await c.query(
      `insert into read_states (user_id, channel_id, last_read_id, mention_count) values ($1, $2, $3, 0)
       on conflict (user_id, channel_id) do update set last_read_id = greatest(read_states.last_read_id, $3), mention_count = 0
       returning last_read_id`,
      [opts.authorId, channel.id, id],
    );
    authorLastRead = String(read.rows[0]?.last_read_id ?? id);
    if (m.notify.length) {
      await c.query(
        `insert into read_states (user_id, channel_id, last_read_id, mention_count)
           select unnest($1::bigint[]), $2, 0, 1
         on conflict (user_id, channel_id) do update set mention_count = read_states.mention_count + 1`,
        [m.notify, channel.id],
      );
    }
    if (access.isDm) {
      const { rows } = await c.query(
        'update channel_recipients set hidden = false where channel_id = $1 and hidden returning user_id',
        [channel.id],
      );
      return rows.map((r) => r.user_id as string);
    }
    return [];
  });

  const rows = await q('select * from messages where id = $1', [id]);
  const [message] = await hydrateMessages(rows, channel.guild_id ?? null);
  if (opts.nonce) message.nonce = opts.nonce;

  if (unhidden.length) {
    // Re-open the DM for people who had closed it
    const ch = await q('select * from channels where id = $1', [channel.id]);
    const c = toChannel(ch[0], access.recipientIds, false);
    emitToUsers(unhidden, 'channel:update', c);
  }
  emitToChannel(channel, access.recipientIds, 'message:create', message);
  // The author's other tabs and devices should mark the channel read too.
  emitToUsers([opts.authorId], 'read:update', { channelId: channel.id, lastReadId: authorLastRead, mentionCount: 0 });
  const system = message.type !== 'default' && message.type !== 'reply';
  if (!system) void pushNewMessage(access, opts.authorId, message, m.notify).catch((e) => log.warn('push failed', e));
  return message;
}

/** Phone/browser notification for people who aren't online: DMs, mentions, and "all messages" servers. */
async function pushNewMessage(access: ChannelAccess, authorId: string, message: Message, notify: string[]) {
  const channel = access.channel;
  const guildId: string | null = channel.guild_id ?? null;
  const mentioned = new Set(notify);
  const targets = new Set(notify);
  if (guildId) {
    for (const id of await allLevelSubscribers(guildId)) {
      if (targets.has(id) || id === authorId) continue;
      try {
        await channelAccess(channel.id, id); // still a member who can see this channel?
        targets.add(id);
      } catch {
        /* can't see it */
      }
    }
  }
  for (const id of await blockersAmong(authorId, [...targets])) targets.delete(id);
  if (!targets.size) return;

  const author = await one<{ username: string; display_name: string | null; nickname: string | null }>(
    `select u.username, u.display_name,
            (select nickname from guild_members where guild_id = $2 and user_id = u.id) as nickname
       from users u where u.id = $1`,
    [authorId, guildId],
  );
  const name = author?.nickname || author?.display_name || author?.username || 'Someone';

  // Turn <@id> into @name and <:emoji:id> into :emoji:
  let text = message.content;
  const ids = [...new Set([...text.matchAll(/<@!?(\d{1,20})>/g)].map((x) => x[1]))];
  if (ids.length) {
    const users = await q<{ id: string; username: string; display_name: string | null }>(
      'select id, username, display_name from users where id = any($1::bigint[])',
      [ids],
    );
    const names = new Map(users.map((u) => [String(u.id), u.display_name || u.username]));
    text = text.replace(/<@!?(\d{1,20})>/g, (_, id) => '@' + (names.get(id) ?? 'someone'));
  }
  text = text.replace(/<a?:(\w+):\d+>/g, ':$1:').replace(/<@&\d+>/g, '@role');
  if (!text.trim()) text = message.attachments.length ? 'Sent an attachment' : message.embeds.length ? 'Sent a GIF' : 'New message';

  let title = name;
  if (guildId) title = `${name} in #${channel.name}${access.guild?.guild?.name ? ` (${access.guild.guild.name})` : ''}`;
  else if (channel.type === 'group_dm' && channel.name) title = `${name} in ${channel.name}`;

  await pushToUsers(
    [...targets],
    {
      title,
      body: text,
      url: guildId ? `/channels/${guildId}/${channel.id}` : `/channels/@me/${channel.id}`,
      tag: `ch${channel.id}`,
      
    },
    { guildId, authorId, mentioned: guildId ? mentioned : undefined },
  );
}
