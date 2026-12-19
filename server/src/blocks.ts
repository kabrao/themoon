import { one, q, type Db, pool } from './db';

// Blocking is one-sided: the person who blocks stops getting friend requests, DMs and calls from
// the other, and their app hides the other's messages. The blocked person is never told.

/** Has either of the two blocked the other? */
export async function blockedEither(a: string, b: string, db: Db = pool): Promise<boolean> {
  if (a === b) return false;
  const row = await one(
    'select 1 from blocks where (user_id = $1 and blocked_id = $2) or (user_id = $2 and blocked_id = $1) limit 1',
    [a, b],
    db,
  );
  return !!row;
}

/** Did `userId` block `otherId`? */
export async function hasBlocked(userId: string, otherId: string, db: Db = pool): Promise<boolean> {
  return !!(await one('select 1 from blocks where user_id = $1 and blocked_id = $2', [userId, otherId], db));
}

/** Of `userIds`, the people who blocked `authorId` (they shouldn't be pinged or notified by them). */
export async function blockersAmong(authorId: string, userIds: string[], db: Db = pool): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await q<{ user_id: string }>(
    'select user_id from blocks where blocked_id = $1 and user_id = any($2::bigint[])',
    [authorId, userIds],
    db,
  );
  return new Set(rows.map((r) => String(r.user_id)));
}

/** Everyone `userId` has blocked. */
export async function blockedIds(userId: string, db: Db = pool): Promise<string[]> {
  return (await q<{ blocked_id: string }>('select blocked_id from blocks where user_id = $1 order by created_at', [userId], db)).map(
    (r) => String(r.blocked_id),
  );
}

/** Everyone who blocked `userId` or whom `userId` blocked: they don't see each other's live details. */
export async function blockedEitherWay(userId: string, db: Db = pool): Promise<string[]> {
  const rows = await q<{ id: string }>(
    'select blocked_id as id from blocks where user_id = $1 union select user_id from blocks where blocked_id = $1',
    [userId],
    db,
  );
  return rows.map((r) => String(r.id));
}
