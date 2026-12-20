import { createHash } from 'node:crypto';
import type { GifEmbed, GifPage, GifResult } from '../../shared/types';
import { config } from './config';
import { HttpError } from './lib/errors';
import { log } from './lib/log';

// GIF search goes through our server so the API key stays secret and results get cached
// (GIPHY's free key only allows 100 calls an hour).

const KLIPY_HOSTS = [/^static\d*\.klipy\.com$/, /^([a-z0-9-]+\.)*klipy\.com$/];
const GIPHY_HOSTS = [/^media\d*\.giphy\.com$/, /^i\.giphy\.com$/];

export function isAllowedGifUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return [...KLIPY_HOSTS, ...GIPHY_HOSTS].some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

/** Hosts the browser is allowed to load GIF media from (used for the CSP). */
export const GIF_MEDIA_SOURCES = ['https://*.klipy.com', 'https://media.giphy.com', 'https://*.giphy.com'];

const cache = new Map<string, { at: number; page: GifPage }>();
const CACHE_MS = 30 * 60_000;

function cacheGet(key: string): GifPage | null {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.page;
  if (hit) cache.delete(key);
  return null;
}

function cacheSet(key: string, page: GifPage) {
  cache.set(key, { at: Date.now(), page });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
  if (res.status === 429) throw new HttpError(503, 'The GIF service is busy right now. Try again in a bit.');
  if (!res.ok) {
    log.warn(`GIF provider HTTP ${res.status} for ${url.replace(/\/api\/v1\/[^/]+\//, '/api/v1/***/').replace(/api_key=[^&]+/, 'api_key=***')}`);
    throw new HttpError(502, "Couldn't load GIFs right now.");
  }
  return res.json();
}

// ---------------- KLIPY ----------------

function klipyCustomer(userId: string) {
  // KLIPY wants a per-user id for "recent" features; send an anonymous hash instead of the real id.
  return createHash('sha256').update(`themoon:${config.gif.klipyKey}:${userId}`).digest('hex').slice(0, 32);
}

function pickKlipy(item: any): GifResult | null {
  const f = item?.file;
  if (!f || item?.type === 'ad') return null;
  const size = f.md ?? f.hd ?? f.sm;
  const small = f.sm ?? f.xs ?? size;
  const gif = size?.gif ?? f.hd?.gif;
  if (!gif?.url) return null;
  const result: GifResult = {
    id: String(item.id ?? item.slug),
    title: String(item.title ?? ''),
    gif: gif.url,
    mp4: size?.mp4?.url ?? f.hd?.mp4?.url ?? null,
    webm: size?.webm?.url ?? f.hd?.webm?.url ?? null,
    preview: small?.webp?.url ?? small?.gif?.url ?? gif.url,
    width: Number(gif.width) || 200,
    height: Number(gif.height) || 200,
    hd: f.hd?.gif?.url ?? null,
  };
  if (result.hd && !isAllowedGifUrl(result.hd)) result.hd = null;
  return [result.gif, result.mp4, result.webm, result.preview].every((u) => !u || isAllowedGifUrl(u)) ? result : null;
}

async function klipy(query: string | null, pos: string | null, userId: string): Promise<GifPage> {
  const page = Math.max(1, Math.min(50, Number(pos) || 1));
  const params = new URLSearchParams({
    page: String(page),
    per_page: '30',
    customer_id: klipyCustomer(userId),
    locale: config.gif.locale.split(/[-_]/)[1]?.toLowerCase() || 'us',
  });
  if (query) params.set('q', query);
  const endpoint = query ? 'search' : 'trending';
  const url = `https://api.klipy.com/api/v1/${encodeURIComponent(config.gif.klipyKey)}/gifs/${endpoint}?${params}`;
  const json = await getJson(url);
  const data = json?.data ?? {};
  const items: any[] = Array.isArray(data.data) ? data.data : [];
  return {
    results: items.map(pickKlipy).filter((x): x is GifResult => !!x),
    next: data.has_next ? String(page + 1) : null,
  };
}

// ---------------- GIPHY ----------------

function pickGiphy(item: any): GifResult | null {
  const img = item?.images;
  const main = img?.fixed_width ?? img?.downsized_medium ?? img?.original;
  if (!main?.url) return null;
  const result: GifResult = {
    id: String(item.id),
    title: String(item.title ?? ''),
    gif: main.url,
    mp4: main.mp4 ?? img?.original_mp4?.mp4 ?? null,
    webm: null,
    preview: img?.fixed_width_small?.url ?? img?.preview_gif?.url ?? main.url,
    width: Number(main.width) || 200,
    height: Number(main.height) || 200,
    // GIPHY's "downsized" copy is the original shrunk to stay under 2 MB: sharp enough for a picture
    hd: img?.downsized?.url ?? img?.downsized_medium?.url ?? null,
  };
  if (result.hd && !isAllowedGifUrl(result.hd)) result.hd = null;
  return [result.gif, result.mp4, result.preview].every((u) => !u || isAllowedGifUrl(u)) ? result : null;
}

async function giphy(query: string | null, pos: string | null): Promise<GifPage> {
  const offset = Math.max(0, Math.min(4900, Number(pos) || 0));
  const params = new URLSearchParams({
    api_key: config.gif.giphyKey,
    limit: '30',
    offset: String(offset),
    rating: config.gif.rating,
    bundle: 'messaging_non_clips',
  });
  if (query) {
    params.set('q', query);
    params.set('lang', config.gif.locale.split(/[-_]/)[0] || 'en');
  }
  const json = await getJson(`https://api.giphy.com/v1/gifs/${query ? 'search' : 'trending'}?${params}`);
  const items: any[] = Array.isArray(json?.data) ? json.data : [];
  const total = Number(json?.pagination?.total_count ?? 0);
  const next = offset + items.length < Math.min(total, 4999) && items.length > 0 ? String(offset + items.length) : null;
  return { results: items.map(pickGiphy).filter((x): x is GifResult => !!x), next };
}

export async function searchGifs(query: string | null, pos: string | null, userId: string): Promise<GifPage> {
  const provider = config.gif.provider;
  if (!provider) throw new HttpError(404, 'GIF search is not set up on this server.');
  const q = query?.trim().toLowerCase().slice(0, 80) || null;
  const key = `${provider}:${q ?? '#trending'}:${pos ?? ''}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  const page = provider === 'klipy' ? await klipy(q, pos, userId) : await giphy(q, pos);
  cacheSet(key, page);
  return page;
}

/** Validate a GIF the client wants to send (must come from a known GIF CDN). */
export function toGifEmbed(provider: 'klipy' | 'giphy', g: GifResult): GifEmbed | null {
  const urls = [g.gif, g.mp4, g.webm, g.preview].filter(Boolean) as string[];
  if (!urls.every(isAllowedGifUrl)) return null;
  return {
    type: 'gif',
    provider,
    id: g.id,
    title: g.title.slice(0, 200),
    gif: g.gif,
    mp4: g.mp4,
    webm: g.webm,
    preview: g.preview,
    width: Math.max(1, Math.min(4096, Math.round(g.width))),
    height: Math.max(1, Math.min(4096, Math.round(g.height))),
  };
}

/**
 * Download a GIF from a GIF search result into a temp file, so it can be used as a picture.
 * Only the known GIF CDNs are allowed, at every redirect, and the download stops at maxBytes.
 */
export async function downloadGif(url: string, dest: string, maxBytes: number): Promise<void> {
  const { createWriteStream } = await import('node:fs');
  const { Readable, Transform } = await import('node:stream');
  const { pipeline } = await import('node:stream/promises');
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!isAllowedGifUrl(current)) throw new HttpError(400, "That GIF can't be used. Pick one from GIF search.");
    const res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { accept: 'image/*' } });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      const loc = res.headers.get('location');
      if (!loc) break;
      current = new URL(loc, current).toString();
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => {});
      throw new HttpError(502, "Couldn't get that GIF. Try another one.");
    }
    if (Number(res.headers.get('content-length') || 0) > maxBytes) {
      await res.body.cancel().catch(() => {});
      throw new HttpError(413, 'That GIF is too big. Try another one.');
    }
    let total = 0;
    const cap = new Transform({
      transform(chunk: Buffer, _enc, done) {
        total += chunk.length;
        if (total > maxBytes) done(new HttpError(413, 'That GIF is too big. Try another one.'));
        else done(null, chunk);
      },
    });
    // pipeline passes on errors from any step (network, size cap, disk) and closes everything
    await pipeline(Readable.fromWeb(res.body as any), cap, createWriteStream(dest));
    return;
  }
  throw new HttpError(502, "Couldn't get that GIF. Try another one.");
}
