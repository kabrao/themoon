import fs from 'node:fs';
import http from 'node:http';
import { createApp } from './app';
import { config } from './config';
import { migrate, pool, q } from './db';
import { log } from './lib/log';
import { endForgottenCalls, initRealtime } from './realtime';
import { resumeTimeouts } from './services/timeouts';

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
  void resumeTimeouts().catch((e) => log.warn('resuming timeouts failed', e));
  setInterval(cleanup, 6 * 3_600_000).unref();

  // Clean shutdown on "docker compose up -d" / restart: stop taking new connections, let requests
  // that are already running finish, disconnect realtime clients (they reconnect to the new server
  // by themselves), then close the database pool. Docker kills us after stop_grace_period (15s).
  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    log.info(`${signal} received, shutting down`);
    setTimeout(() => {
      log.warn('shutdown took too long, exiting anyway');
      process.exit(1);
    }, 10_000).unref();
    // The callback runs once every open connection has ended (not right away).
    const httpClosed = new Promise<void>((resolve) => {
      server.close((err) => {
        if (err && (err as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING') log.warn('closing the HTTP server failed', err);
        resolve();
      });
    });
    // io.close() calls server.close() a second time; that call only reports ERR_SERVER_NOT_RUNNING,
    // which Socket.IO ignores. It also resolves only once the HTTP server has fully closed.
    await io.close().catch((e) => log.warn('closing realtime failed', e));
    server.closeIdleConnections();
    await httpClosed;
    await pool.end().catch((e) => log.warn('closing the database pool failed', e));
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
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
