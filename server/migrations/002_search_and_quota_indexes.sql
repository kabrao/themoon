-- Faster "find in channel" search (ILIKE '%text%') and per-person upload totals.
create extension if not exists pg_trgm;
create index if not exists messages_content_trgm_idx on messages using gin (content gin_trgm_ops);
create index if not exists messages_author_idx on messages(author_id);
