import { afterEach, describe, expect, it, vi } from 'vitest';

// GIF provider parsing, ad filtering, URL allowlist and caching, with fetch mocked out.

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const klipyFile = (id: string, host = 'static.klipy.com') => ({
  hd: { gif: { url: `https://${host}/${id}/hd.gif`, width: 498, height: 280 }, mp4: { url: `https://${host}/${id}/hd.mp4` } },
  md: {
    gif: { url: `https://${host}/${id}/md.gif`, width: 320, height: 180 },
    mp4: { url: `https://${host}/${id}/md.mp4` },
    webm: { url: `https://${host}/${id}/md.webm` },
  },
  sm: { gif: { url: `https://${host}/${id}/sm.gif` }, webp: { url: `https://${host}/${id}/sm.webp` } },
});

async function loadGifs(env: Record<string, string>) {
  vi.resetModules();
  for (const k of ['KLIPY_API_KEY', 'GIPHY_API_KEY', 'GIF_PROVIDER']) delete process.env[k];
  Object.assign(process.env, env);
  return import('../src/gifs');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GIF URL allowlist', () => {
  it('accepts only https URLs on KLIPY/GIPHY CDNs', async () => {
    const { isAllowedGifUrl } = await loadGifs({ KLIPY_API_KEY: 'k' });
    expect(isAllowedGifUrl('https://static.klipy.com/a.gif')).toBe(true);
    expect(isAllowedGifUrl('https://media2.giphy.com/media/x/giphy.gif')).toBe(true);
    expect(isAllowedGifUrl('https://i.giphy.com/x.webp')).toBe(true);
    expect(isAllowedGifUrl('http://static.klipy.com/a.gif')).toBe(false);
    expect(isAllowedGifUrl('https://klipy.com.evil.example/a.gif')).toBe(false);
    expect(isAllowedGifUrl('https://evilgiphy.com/a.gif')).toBe(false);
    expect(isAllowedGifUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedGifUrl('not a url')).toBe(false);
  });
});

describe('KLIPY', () => {
  it('parses results, drops ads and foreign hosts, pages and caches', async () => {
    const { searchGifs } = await loadGifs({ KLIPY_API_KEY: 'test-key' });
    const fetchMock = vi.fn(async (_url: string) =>
      jsonResponse({
        result: true,
        data: {
          data: [
            { id: 1, slug: 'cat-1', title: 'Cat', type: 'gif', file: klipyFile('cat') },
            { id: 2, type: 'ad', file: klipyFile('ad') },
            { id: 3, title: 'Evil', type: 'gif', file: klipyFile('evil', 'evil.example') },
            { id: 4, title: 'Broken', type: 'gif', file: {} },
          ],
          has_next: true,
          current_page: 1,
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const page = await searchGifs('  Cats ', null, 'user-1');
    expect(page.next).toBe('2');
    expect(page.results).toHaveLength(1);
    expect(page.results[0]).toMatchObject({
      id: '1',
      title: 'Cat',
      gif: 'https://static.klipy.com/cat/md.gif',
      mp4: 'https://static.klipy.com/cat/md.mp4',
      webm: 'https://static.klipy.com/cat/md.webm',
      preview: 'https://static.klipy.com/cat/sm.webp',
      width: 320,
      height: 180,
    });

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/api/v1/test-key/gifs/search');
    expect(url.searchParams.get('q')).toBe('cats');
    expect(url.searchParams.get('page')).toBe('1');
    // the real user id never leaves the server
    expect(url.searchParams.get('customer_id')).not.toContain('user-1');

    await searchGifs('cats', null, 'user-2');
    expect(fetchMock).toHaveBeenCalledTimes(1); // served from cache

    await searchGifs(null, null, 'user-1');
    expect(new URL(fetchMock.mock.calls[1][0]).pathname).toBe('/api/v1/test-key/gifs/trending');
  });

  it('turns rate limits into a friendly error', async () => {
    const { searchGifs } = await loadGifs({ KLIPY_API_KEY: 'test-key' });
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ result: false }, 429)));
    await expect(searchGifs('dogs', null, 'u')).rejects.toMatchObject({ status: 503 });
  });
});

describe('GIPHY', () => {
  it('parses results and computes the next offset', async () => {
    const { searchGifs } = await loadGifs({ GIPHY_API_KEY: 'gk' });
    const item = (id: string) => ({
      id,
      title: `GIF ${id}`,
      images: {
        fixed_width: { url: `https://media1.giphy.com/media/${id}/200w.gif`, width: '200', height: '150', mp4: `https://media1.giphy.com/media/${id}/200w.mp4` },
        fixed_width_small: { url: `https://media1.giphy.com/media/${id}/100w.gif` },
      },
    });
    const fetchMock = vi.fn(async (_url: string) =>
      jsonResponse({ data: [item('a'), item('b')], pagination: { total_count: 10, count: 2, offset: 0 } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const page = await searchGifs('wave', null, 'u');
    expect(page.results.map((r) => r.id)).toEqual(['a', 'b']);
    expect(page.results[0]).toMatchObject({ width: 200, height: 150, preview: 'https://media1.giphy.com/media/a/100w.gif' });
    expect(page.next).toBe('2');
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.hostname).toBe('api.giphy.com');
    expect(url.searchParams.get('rating')).toBe('pg-13');
  });
});

describe('toGifEmbed', () => {
  it('clamps sizes and rejects foreign URLs', async () => {
    const { toGifEmbed } = await loadGifs({ KLIPY_API_KEY: 'k' });
    const good = {
      id: 'x',
      title: 't'.repeat(500),
      gif: 'https://static.klipy.com/x.gif',
      mp4: null,
      webm: null,
      preview: 'https://static.klipy.com/x.webp',
      width: 99999,
      height: 0.2,
    };
    const embed = toGifEmbed('klipy', good)!;
    expect(embed.title).toHaveLength(200);
    expect(embed.width).toBe(4096);
    expect(embed.height).toBe(1);
    expect(toGifEmbed('klipy', { ...good, mp4: 'https://evil.example/x.mp4' })).toBeNull();
  });
});

describe('downloading a GIF to use as a picture', () => {
  it('follows redirects only to GIF services, and stops at the size limit', async () => {
    const { downloadGif } = await loadGifs({ KLIPY_API_KEY: 'k' });
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs/promises');
    const dest = path.join(os.tmpdir(), `gif-test-${Date.now()}`);

    // a redirect to somewhere else is refused
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } })));
    await expect(downloadGif('https://static.klipy.com/a.gif', dest, 1000)).rejects.toMatchObject({ status: 400 });

    // too big is refused
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(5000), { status: 200 })));
    await expect(downloadGif('https://static.klipy.com/a.gif', dest, 1000)).rejects.toMatchObject({ status: 413 });

    // a redirect inside the GIF service is fine
    const f = vi.fn(async (u: string) =>
      u.endsWith('a.gif') ? new Response(null, { status: 301, headers: { location: '/b.gif' } }) : new Response(new Uint8Array([71, 73, 70]), { status: 200 }),
    );
    vi.stubGlobal('fetch', f);
    await downloadGif('https://static.klipy.com/a.gif', dest, 1000);
    expect(f).toHaveBeenLastCalledWith('https://static.klipy.com/b.gif', expect.anything());
    expect((await fs.readFile(dest)).length).toBe(3);
    await fs.rm(dest, { force: true });
  });
});
