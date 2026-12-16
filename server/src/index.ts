import fs from 'node:fs';
import http from 'node:http';
import { createApp } from './app';
import { config } from './config';
import { migrate, pool, q } from './db';
import { log } from './lib/log';
import { endForgottenCalls, initRealtime } from './realtime';

async function main() {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  log.info(`starting ${config.appName} v${config.version}`);
  await waitForDatabase();
  await migrate();

  const app = createApp();
  const server = http.createServer(app);
  server.requestTimeout = 10 * 60_000; // big uploads on slow connections
  server.headersTimeout = 60_000;
  const io = initRealtime(server);

  server.listen(config.port, config.host, () => {
    log.info(`listening on http://${config.host}:${config.port} (public URL: ${config.publicUrl})`);
    if (!config.livekit.enabled) log.warn('LIVEKIT_API_KEY / LIVEKIT_API_SECRET not set: voice and video are disabled.');
    if (!config.gif.provider) log.warn('No KLIPY_API_KEY or GIPHY_API_KEY set: the GIF picker is disabled.');
  });

  // housekeeping
  const cleanup = async () => {
    await q('delete from sessions where expires_at < now()').catch(() => {});
    await q('delete from password_resets where expires_at < now() - interval \'7 days\'').catch(() => {});
    await q('delete from invites where expires_at < now() - interval \'1 day\'').catch(() => {});
  };
  void cleanup();
  // Calls are kept in memory: give people 2 minutes to reconnect to calls from before the restart.
  setTimeout(() => void endForgottenCalls().catch((e) => log.warn('ending old calls failed', e)), 120_000).unref();
  setInterval(cleanup, 6 * 3_600_000).unref();

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    log.info(`${signal} received, shutting down`);
    io.close();
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

async function waitForDatabase() {
  for (let i = 1; ; i++) {
    try {
      await pool.query('select 1');
      return;
    } catch (err) {
      if (i >= 30) throw err;
      log.warn(`database not ready yet (${(err as Error).message}), retrying...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

main().catch((err) => {
  log.error('fatal', err);
  process.exit(1);
});
