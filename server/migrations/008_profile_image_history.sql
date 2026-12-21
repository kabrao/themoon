-- Recent pictures: the last few avatars and banners someone used, so they can undo a change
-- or switch back. The files stay on disk while they're listed here (at most 5 per kind).
create table if not exists profile_image_history (
  user_id bigint not null references users(id) on delete cascade,
  kind text not null check (kind in ('avatar', 'banner')),
  key text not null,
  animated boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);
create index if not exists profile_image_history_recent_idx on profile_image_history(user_id, kind, created_at desc);
