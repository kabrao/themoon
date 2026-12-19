-- Timeouts: a member can read but can't post, react or talk until this time.
alter table guild_members add column if not exists timeout_until timestamptz;

-- Space history: who did what (kicks, bans, timeouts, role and settings changes).
create table if not exists guild_audit_log (
  id bigint primary key,
  guild_id bigint not null references guilds(id) on delete cascade,
  actor_id bigint references users(id) on delete set null,
  action text not null,
  target_user_id bigint references users(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists guild_audit_log_guild_idx on guild_audit_log(guild_id, id desc);
