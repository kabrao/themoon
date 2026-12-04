-- Web push (phone/browser notifications while TheMoon is closed).

-- Small key/value store for server-generated settings (the VAPID key pair).
create table if not exists app_settings (
  key text primary key,
  value text not null
);

-- One row per browser that asked for notifications. Tied to the login session,
-- so logging out (or "log out all devices") stops notifications to that browser.
create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id bigint not null references users(id) on delete cascade,
  session_hash text not null references sessions(token_hash) on delete cascade,
  p256dh text not null,
  auth text not null,
  -- per-server notification levels from the browser's settings: {"<guildId>": "all" | "mentions" | "none"}
  guild_notify jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on push_subscriptions(user_id);
