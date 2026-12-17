import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { config } from './config';
import { log } from './lib/log';

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 15,
  idleTimeoutMillis: 30_000,
});

pool.on('error', (err) => log.error('postgres pool error', err));

export type Db = pg.Pool | pg.PoolClient;

/** Run a query and return all rows. */
export async function q<T = any>(text: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  const res = await db.query(text, params as any[]);
  return res.rows as T[];
}

/** Run a query and return the first row (or null). */
export async function one<T = any>(text: string, params: unknown[] = [], db: Db = pool): Promise<T | null> {
  const res = await db.query(text, params as any[]);
  return (res.rows[0] as T) ?? null;
}

/** Run fn inside a transaction. */
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    try {
      await client.query('rollback');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

/** Apply any .sql files in migrations/ that haven't run yet. Safe to call on every boot. */
export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    // Only one app instance migrates at a time.
    await client.query('select pg_advisory_lock(727274)');
    await client.query(
      'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())',
    );
    const done = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));
    const files = (await fs.readdir(config.migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await fs.readFile(path.join(config.migrationsDir, file), 'utf8');
      log.info(`applying migration ${file}`);
      await client.query('begin');
      try {
        // Don't hang forever (with the site down) if something else holds a lock on a table.
        await client.query("set local lock_timeout = '10s'");
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
      } catch (err) {
        await client.query('rollback');
        throw err;
      }
    }
  } finally {
    await client.query('select pg_advisory_unlock(727274)').catch(() => {});
    client.release();
  }
}
