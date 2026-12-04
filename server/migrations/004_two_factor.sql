-- Two-step login with an authenticator app (TOTP, RFC 6238).
alter table users add column if not exists totp_secret text;          -- base32, set once enabled
alter table users add column if not exists totp_pending_secret text;  -- during setup, before the first code is confirmed
alter table users add column if not exists totp_last_step bigint not null default 0; -- blocks reusing a code

create table if not exists mfa_backup_codes (
  user_id bigint not null references users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  primary key (user_id, code_hash)
);
