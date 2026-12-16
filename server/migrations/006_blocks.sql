-- Blocking: one person hides another. One-sided, and the blocked person isn't told.
create table if not exists blocks (
  user_id bigint not null references users(id) on delete cascade,
  blocked_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id)
);
create index if not exists blocks_blocked_idx on blocks(blocked_id);
