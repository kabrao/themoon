-- Where people are: each browser sends its own time zone (like "Africa/Casablanca") after login,
-- so home can say "3:10 AM there" for a friend. Unknown (null) until their device sends it.
-- Only friends and people who share a space see it, and only while show_local_time is on.
alter table users add column if not exists timezone text;
alter table users add column if not exists show_local_time boolean not null default true;
