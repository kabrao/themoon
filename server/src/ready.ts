import type { GuildBundle, PublicUser, ReadyPayload } from '../../shared/types';
import { q, type Db, pool } from './db';
import { blockedEitherWay, blockedIds } from './blocks';
import { activitiesFor, callsFor, presencesFor, voiceStatesFor } from './realtime';
import { toChannel, toEmoji, toGuild, toMember, toNearUser, toPublicUser, toRole, toSelfUser } from './serialize';

/** Everything about one guild that a member needs. */
export async function buildGuildBundle(guildId: string, db: Db = pool): Promise<{ bundle: GuildBundle; users: PublicUser[] }> {
  const [g, roles, members, memberRoles, channels, emojis, users] = await Promise.all([
    q('select * from guilds where id = $1', [guildId], db),
    q('select * from roles where guild_id = $1 order by position, id', [guildId], db),
    q('select * from guild_members where guild_id = $1 order by joined_at', [guildId], db),
    q('select user_id, role_id from member_roles where guild_id = $1', [guildId], db),
    q('select * from channels where guild_id = $1 order by position, id', [guildId], db),
    q('select * from emojis where guild_id = $1 order by id', [guildId], db),
    q('select u.* from users u join guild_members m on m.user_id = u.id where m.guild_id = $1', [guildId], db),
  ]);
  const rolesByMember = new Map<string, string[]>();
  for (const mr of memberRoles) {
    const list = rolesByMember.get(mr.user_id) ?? [];
    list.push(mr.role_id);
    rolesByMember.set(mr.user_id, list);
  }
  return {
    bundle: {
      guild: toGuild(g[0]),
      roles: roles.map(toRole),
      members: members.map((m) => toMember(m, rolesByMember.get(m.user_id) ?? [])),
      channels: channels.map((c) => toChannel(c)),
      emojis: emojis.map(toEmoji),
    },
    // you just joined: everyone here shares a space with you now
    users: users.map(toNearUser),
  };
}

/** The full state a client needs after connecting (like Discord's READY event). */
export async function buildReady(userId: string): Promise<ReadyPayload> {
  const [userRow] = await q('select * from users where id = $1', [userId]);
  const guildRows = await q(
    `select g.* from guilds g join guild_members m on m.guild_id = g.id where m.user_id = $1 order by m.joined_at`,
    [userId],
  );
  const guildIds: string[] = guildRows.map((g) => g.id);

  const [roles, members, memberRoles, channels, emojis, dmRows, rels, readStates] = await Promise.all([
    q('select * from roles where guild_id = any($1::bigint[]) order by position, id', [guildIds]),
    q('select * from guild_members where guild_id = any($1::bigint[]) order by joined_at', [guildIds]),
    q('select guild_id, user_id, role_id from member_roles where guild_id = any($1::bigint[])', [guildIds]),
    q('select * from channels where guild_id = any($1::bigint[]) order by position, id', [guildIds]),
    q('select * from emojis where guild_id = any($1::bigint[]) order by id', [guildIds]),
    q(
      `select c.*, cr.hidden from channels c join channel_recipients cr on cr.channel_id = c.id
        where cr.user_id = $1 order by coalesce(c.last_message_id, c.id) desc`,
      [userId],
    ),
    q('select * from relationships where user_id = $1', [userId]),
    q('select * from read_states where user_id = $1', [userId]),
  ]);
  const blocked = await blockedIds(userId);

  const dmIds: string[] = dmRows.map((c) => c.id);
  const recipients = dmIds.length
    ? await q('select channel_id, user_id from channel_recipients where channel_id = any($1::bigint[])', [dmIds])
    : [];
  const recipientsBy = new Map<string, string[]>();
  for (const r of recipients) {
    const list = recipientsBy.get(r.channel_id) ?? [];
    list.push(r.user_id);
    recipientsBy.set(r.channel_id, list);
  }

  const userIds = new Set<string>([userId]);
  for (const m of members) userIds.add(m.user_id);
  for (const r of recipients) userIds.add(r.user_id);
  for (const r of rels) userIds.add(r.other_id);
  for (const id of blocked) userIds.add(id);
  const users = await q('select * from users where id = any($1::bigint[])', [[...userIds]]);
  // friends and people who share a space with you also get their local time (if they share it)
  const near = new Set<string>(members.map((m) => String(m.user_id)));
  for (const r of rels) if (r.type === 'friend') near.add(String(r.other_id));
  for (const id of await blockedEitherWay(userId)) near.delete(id);

  const memberRolesBy = new Map<string, string[]>();
  for (const mr of memberRoles) {
    const k = `${mr.guild_id}:${mr.user_id}`;
    const list = memberRolesBy.get(k) ?? [];
    list.push(mr.role_id);
    memberRolesBy.set(k, list);
  }

  const guilds: GuildBundle[] = guildRows.map((g) => ({
    guild: toGuild(g),
    roles: roles.filter((r) => r.guild_id === g.id).map(toRole),
    members: members
      .filter((m) => m.guild_id === g.id)
      .map((m) => toMember(m, memberRolesBy.get(`${g.id}:${m.user_id}`) ?? [])),
    channels: channels.filter((c) => c.guild_id === g.id).map((c) => toChannel(c)),
    emojis: emojis.filter((e) => e.guild_id === g.id).map(toEmoji),
  }));

  return {
    user: toSelfUser(userRow),
    guilds,
    privateChannels: dmRows.map((c) => toChannel(c, recipientsBy.get(c.id) ?? [], c.hidden)),
    users: users.map((u) => (near.has(String(u.id)) ? toNearUser(u) : toPublicUser(u))),
    presences: presencesFor(userIds),
    activities: await activitiesFor(userId, userIds),
    voiceStates: voiceStatesFor(new Set(guildIds), new Set(dmIds)),
    calls: callsFor(new Set(dmIds)),
    readStates: readStates.map((r) => ({
      channelId: r.channel_id,
      lastReadId: r.last_read_id,
      mentionCount: r.mention_count,
    })),
    relationships: rels.map((r) => ({ userId: r.other_id, type: r.type, since: new Date(r.created_at).toISOString() })),
    blockedIds: blocked,
  };
}
