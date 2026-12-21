import type {
  Attachment,
  Channel,
  CustomEmoji,
  Guild,
  Invite,
  Member,
  Message,
  PublicUser,
  Reaction,
  ReplyPreview,
  Role,
  SelfUser,
} from '../../shared/types';
import { q, type Db, pool } from './db';

const iso = (d: Date | string | null | undefined): string | null =>
  d == null ? null : d instanceof Date ? d.toISOString() : new Date(d).toISOString();

export function toPublicUser(r: any): PublicUser {
  return {
    id: r.id,
    username: r.username,
    displayName: r.display_name ?? null,
    avatar: r.avatar ?? null,
    avatarAnimated: !!r.avatar_animated,
    banner: r.banner ?? null,
    bannerAnimated: !!r.banner_animated,
    accentColor: r.accent_color ?? null,
    bio: r.bio ?? '',
    customStatus: r.custom_status ?? '',
    createdAt: iso(r.created_at)!,
  };
}

/**
 * A user as seen by someone close to them (a friend, or someone who shares a space): the public
 * profile plus their time zone, if they share their local time. Only use it for those people.
 */
export function toNearUser(r: any): PublicUser {
  return { ...toPublicUser(r), timezone: r.show_local_time === false ? null : (r.timezone ?? null) };
}

export function toSelfUser(r: any): SelfUser {
  return {
    ...toPublicUser(r),
    status: r.status,
    isAdmin: !!r.is_admin,
    mfaEnabled: !!r.totp_secret,
    timezone: r.timezone ?? null,
    showLocalTime: r.show_local_time !== false,
  };
}

export function toGuild(r: any): Guild {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon ?? null,
    iconAnimated: !!r.icon_animated,
    ownerId: r.owner_id,
    createdAt: iso(r.created_at)!,
  };
}

export function toRole(r: any): Role {
  return {
    id: r.id,
    guildId: r.guild_id,
    name: r.name,
    color: r.color ?? null,
    permissions: Number(r.permissions),
    position: r.position,
    hoist: !!r.hoist,
    mentionable: !!r.mentionable,
    isDefault: !!r.is_default,
  };
}

export function toMember(r: any, roleIds: string[]): Member {
  return {
    guildId: r.guild_id,
    userId: r.user_id,
    nickname: r.nickname ?? null,
    roles: roleIds,
    joinedAt: iso(r.joined_at)!,
    timeoutUntil: r.timeout_until && new Date(r.timeout_until).getTime() > Date.now() ? iso(r.timeout_until)! : null,
  };
}

export function toChannel(r: any, recipients?: string[], hidden?: boolean): Channel {
  const c: Channel = {
    id: r.id,
    type: r.type,
    guildId: r.guild_id ?? null,
    name: r.name ?? '',
    topic: r.topic ?? '',
    parentId: r.parent_id ?? null,
    position: r.position ?? 0,
    lastMessageId: r.last_message_id ?? null,
  };
  if (r.type === 'dm' || r.type === 'group_dm') {
    c.recipientIds = recipients ?? [];
    c.ownerId = r.owner_id ?? null;
    c.hidden = !!hidden;
  }
  return c;
}

export function toEmoji(r: any): CustomEmoji {
  return { id: r.id, guildId: r.guild_id, name: r.name, animated: !!r.animated, creatorId: r.creator_id ?? null };
}

export function toInvite(r: any): Invite {
  return {
    code: r.code,
    guildId: r.guild_id,
    inviterId: r.inviter_id ?? null,
    maxUses: r.max_uses ?? null,
    uses: r.uses,
    expiresAt: iso(r.expires_at),
    createdAt: iso(r.created_at)!,
  };
}

export function attachmentUrl(channelId: string, id: string, filename: string) {
  return `/files/attachments/${channelId}/${id}/${encodeURIComponent(filename)}`;
}

export function toAttachment(r: any): Attachment {
  return {
    id: r.id,
    filename: r.filename,
    contentType: r.content_type,
    size: Number(r.size),
    width: r.width ?? null,
    height: r.height ?? null,
    url: attachmentUrl(r.channel_id, r.id, r.filename),
    previewUrl: r.has_preview ? `/files/previews/${r.channel_id}/${r.id}.webp` : null,
    spoiler: !!r.spoiler,
  };
}

/** Turn message rows into full Message objects (attachments, reactions, reply previews). */
export async function hydrateMessages(rows: any[], guildId: string | null, db: Db = pool): Promise<Message[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter(Boolean))];

  const [atts, reacts, replies] = await Promise.all([
    q('select * from attachments where message_id = any($1::bigint[]) order by id', [ids], db),
    q(
      `select message_id, emoji, array_agg(user_id order by created_at) as users, min(created_at) as first
         from reactions where message_id = any($1::bigint[])
        group by message_id, emoji order by first`,
      [ids],
      db,
    ),
    replyIds.length
      ? q(
          `select m.id, m.author_id, m.content, m.embeds,
                  exists(select 1 from attachments a where a.message_id = m.id) as has_attachments
             from messages m where m.id = any($1::bigint[])`,
          [replyIds],
          db,
        )
      : Promise.resolve([] as any[]),
  ]);

  const attBy = new Map<string, Attachment[]>();
  for (const a of atts) {
    const list = attBy.get(a.message_id) ?? [];
    list.push(toAttachment(a));
    attBy.set(a.message_id, list);
  }
  const reactBy = new Map<string, Reaction[]>();
  for (const r of reacts) {
    const list = reactBy.get(r.message_id) ?? [];
    list.push({ emoji: r.emoji, userIds: r.users });
    reactBy.set(r.message_id, list);
  }
  const replyBy = new Map<string, ReplyPreview>();
  for (const r of replies) {
    replyBy.set(r.id, {
      id: r.id,
      authorId: r.author_id ?? null,
      content: String(r.content ?? '').slice(0, 300),
      hasAttachments: !!r.has_attachments,
      hasEmbeds: Array.isArray(r.embeds) && r.embeds.length > 0,
    });
  }

  return rows.map((r) => {
    const m: Message = {
      id: r.id,
      channelId: r.channel_id,
      guildId,
      authorId: r.author_id ?? null,
      type: r.type,
      content: r.content,
      attachments: attBy.get(r.id) ?? [],
      embeds: Array.isArray(r.embeds) ? r.embeds : [],
      reactions: reactBy.get(r.id) ?? [],
      mentions: r.mentions ?? [],
      mentionRoles: r.mention_roles ?? [],
      mentionEveryone: !!r.mention_everyone,
      replyToId: r.reply_to_id ?? null,
      replyTo: r.reply_to_id ? (replyBy.get(r.reply_to_id) ?? null) : null,
      pinned: !!r.pinned,
      editedAt: iso(r.edited_at),
      createdAt: iso(r.created_at)!,
      meta: r.meta ?? null,
    };
    if (r.type === 'call') {
      const meta = (r.meta ?? {}) as { participants?: string[]; declined?: string[]; endedAt?: string | null };
      m.call = { participants: meta.participants ?? [], declined: meta.declined ?? [], endedAt: meta.endedAt ?? null };
    }
    return m;
  });
}

export async function loadMessage(id: string, guildId: string | null, db: Db = pool): Promise<Message | null> {
  const rows = await q('select * from messages where id = $1', [id], db);
  if (!rows.length) return null;
  return (await hydrateMessages(rows, guildId, db))[0];
}
