import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const here = path.dirname(fileURLToPath(import.meta.url));

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? n : d;
}

function bool(v: string | undefined, d: boolean): boolean {
  if (v === undefined || v === '') return d;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

const port = num(env.PORT, 3000);
const publicUrl = (env.PUBLIC_URL || (env.DOMAIN ? `https://${env.DOMAIN}` : `http://localhost:${port}`)).replace(/\/+$/, '');
const isProd = env.NODE_ENV === 'production';

const registration = (['open', 'invite', 'closed'].includes(env.REGISTRATION || '') ? env.REGISTRATION : 'invite') as
  | 'open'
  | 'invite'
  | 'closed';

const klipyKey = env.KLIPY_API_KEY || '';
const giphyKey = env.GIPHY_API_KEY || '';
let gifProvider: 'klipy' | 'giphy' | null = null;
if (env.GIF_PROVIDER === 'klipy' && klipyKey) gifProvider = 'klipy';
else if (env.GIF_PROVIDER === 'giphy' && giphyKey) gifProvider = 'giphy';
else if (!env.GIF_PROVIDER || env.GIF_PROVIDER === 'auto') gifProvider = klipyKey ? 'klipy' : giphyKey ? 'giphy' : null;

/** The release version: the desktop app's version, bumped by scripts/release.sh. */
function readVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(here, '../../desktop/package.json'), 'utf8'));
    if (typeof pkg.version === 'string') return pkg.version;
  } catch {
    /* fall through */
  }
  return 'dev';
}

const livekitApiKey = env.LIVEKIT_API_KEY || '';
const livekitApiSecret = env.LIVEKIT_API_SECRET || '';

export const config = {
  isProd,
  appName: (env.APP_NAME || 'TheMoon').slice(0, 40),
  version: readVersion(),
  host: env.HOST || '0.0.0.0',
  port,
  publicUrl,
  publicOrigin: new URL(publicUrl).origin,
  /** Extra origins allowed to talk to the API (dev server, desktop app dev). */
  extraOrigins: [
    ...(isProd ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173']),
    ...(env.EXTRA_ORIGINS ? env.EXTRA_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : []),
  ],
  databaseUrl: env.DATABASE_URL || 'postgres://themoon:themoon@localhost:5432/themoon',
  uploadDir: path.resolve(env.UPLOAD_DIR || path.join(here, '../../data/uploads')),
  /** Desktop app installers and update files (latest.yml), served at /downloads/desktop. */
  downloadsDir: path.resolve(env.DOWNLOADS_DIR || path.join(here, '../../data/downloads')),
  clientDist: path.resolve(env.CLIENT_DIST || path.join(here, '../../client/dist')),
  migrationsDir: path.resolve(env.MIGRATIONS_DIR || path.join(here, '../migrations')),
  maxUploadMb: num(env.MAX_UPLOAD_MB, 50),
  maxImageUploadMb: num(env.MAX_IMAGE_UPLOAD_MB, 10),
  /** Total attachment storage per person, in MB (0 = no limit). Admins have no limit. */
  uploadQuotaMb: num(env.UPLOAD_QUOTA_MB, 2048),
  registration,
  secureCookies: publicUrl.startsWith('https://'),
  sessionDays: num(env.SESSION_DAYS, 30),
  /** Which proxies to trust for the client IP: a list of addresses/ranges, or true/false. */
  trustProxy: ((v) => (v === 'true' ? true : v === 'false' ? false : v))(env.TRUST_PROXY || 'loopback, linklocal, uniquelocal') as string | boolean,
  processVideos: bool(env.PROCESS_VIDEOS, true),
  livekit: {
    enabled: Boolean(livekitApiKey && livekitApiSecret),
    apiKey: livekitApiKey,
    apiSecret: livekitApiSecret,
    /** How the backend reaches LiveKit's HTTP API (inside Docker: http://livekit:7880) */
    internalUrl: env.LIVEKIT_URL || 'http://localhost:7880',
    /** What browsers connect to. Default: same domain as the app (Caddy forwards /rtc to LiveKit). */
    publicUrl: env.LIVEKIT_PUBLIC_URL || publicUrl.replace(/^http/, 'ws'),
  },
  gif: {
    provider: gifProvider,
    klipyKey,
    giphyKey,
    /** g, pg, pg-13, r */
    rating: env.GIF_RATING || 'pg-13',
    locale: env.GIF_LOCALE || 'en_US',
  },
};

export type Config = typeof config;
