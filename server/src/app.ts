import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { requireAuth, sessionMiddleware } from './auth';
import { config } from './config';
import { pool } from './db';
import { GIF_MEDIA_SOURCES } from './gifs';
import { errorHandler, forbidden, notFound } from './lib/errors';
import { isAllowedOrigin } from './realtime';
import { authRouter } from './routes/auth';
import { channelsRouter } from './routes/channels';
import { filesRouter } from './routes/files';
import { guildsRouter } from './routes/guilds';
import { miscRouter } from './routes/misc';
import { usersRouter } from './routes/users';

function livekitSources(): string[] {
  try {
    const u = new URL(config.livekit.publicUrl);
    const host = u.host;
    const secure = u.protocol === 'wss:' || u.protocol === 'https:';
    return [`${secure ? 'wss' : 'ws'}://${host}`, `${secure ? 'https' : 'http'}://${host}`];
  } catch {
    return [];
  }
}

/** Routes that work without being logged in. */
function isPublic(req: Request): boolean {
  const p = req.path;
  if (p === '/config' || p === '/health' || p.startsWith('/auth/')) return true;
  if (req.method === 'GET' && /^\/invites\/[^/]+$/.test(p)) return true;
  return false;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  const self = new URL(config.publicUrl);
  const wsSelf = `${self.protocol === 'https:' ? 'wss' : 'ws'}://${self.host}`;

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          // wasm-unsafe-eval only lets WebAssembly compile (for mic noise suppression); JS eval stays blocked.
          scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', ...GIF_MEDIA_SOURCES, 'https://i.ytimg.com'],
          mediaSrc: ["'self'", 'blob:', ...GIF_MEDIA_SOURCES],
          connectSrc: [...new Set(["'self'", wsSelf, ...livekitSources()])],
          fontSrc: ["'self'", 'data:'],
          frameSrc: ['https://www.youtube-nocookie.com'],
          workerSrc: ["'self'", 'blob:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
      strictTransportSecurity: config.secureCookies ? { maxAge: 15552000 } : false,
    }),
  );

  app.use(express.json({ limit: '256kb' }));
  app.use(sessionMiddleware);

  // CSRF protection: state-changing API calls must come from our own site.
  app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const origin = req.headers.origin;
    if (origin) {
      if (!isAllowedOrigin(origin)) return next(forbidden('Request blocked (wrong origin).'));
    } else {
      const site = req.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && site !== 'none') return next(forbidden('Request blocked (cross-site).'));
    }
    next();
  });

  // Also checks the database, so Docker and the release script notice if it's gone.
  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('select 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false, error: 'database unavailable' });
    }
  });
  app.use('/api', (req, res, next) => (isPublic(req) ? next() : requireAuth(req, res, next)));
  app.use('/api', authRouter, usersRouter, guildsRouter, channelsRouter, miscRouter);
  app.use('/api', (_req, _res, next) => next(notFound('Unknown API route.')));

  app.use(filesRouter);

  // A link that always points at the newest Windows installer, handy for sending to friends.
  // /latest is the Windows installer, /latest/linux the Linux AppImage.
  app.get(['/downloads/desktop/latest', '/downloads/desktop/latest/linux'], (req, res, next) => {
    const feed = req.path.endsWith('/linux') ? 'latest-linux.yml' : 'latest.yml';
    fs.readFile(path.join(config.downloadsDir, 'desktop', feed), 'utf8', (err, yml) => {
      const file = !err && /^path:\s*['"]?([^'"\n]+?)['"]?\s*$/m.exec(yml)?.[1];
      if (!file) return next(notFound('No desktop app has been published yet.'));
      res.setHeader('Cache-Control', 'no-cache');
      res.redirect(302, `/downloads/desktop/${encodeURIComponent(file)}`);
    });
  });

  // Desktop app installers and update info. The app checks latest.yml to know if there's a new version,
  // so that one file is never cached; the installers have the version in their name.
  app.use(
    '/downloads',
    express.static(config.downloadsDir, {
      index: false,
      fallthrough: false,
      dotfiles: 'deny',
      setHeaders: (res, file) => {
        res.setHeader('Cache-Control', file.endsWith('.yml') ? 'no-cache' : 'public, max-age=3600');
      },
    }),
  );

  // The built React app (in production). In development Vite serves it instead.
  const indexFile = path.join(config.clientDist, 'index.html');
  if (fs.existsSync(indexFile)) {
    app.use(
      '/assets',
      express.static(path.join(config.clientDist, 'assets'), { immutable: true, maxAge: '365d', index: false, fallthrough: false }),
    );
    // The service worker must update quickly when the app changes.
    app.get('/sw.js', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Service-Worker-Allowed', '/');
      res.sendFile(path.join(config.clientDist, 'sw.js'));
    });
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/|files\/|downloads\/|socket\.io\/|rtc).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexFile);
    });
  } else {
    app.get('/', (_req, res) => {
      res.type('text').send(`${config.appName} API is running. Build the client (npm run build) or use the Vite dev server.`);
    });
  }

  app.use(errorHandler);
  return app;
}
