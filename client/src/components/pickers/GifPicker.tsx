import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import { del, errorMessage, get, put } from '../../lib/api';
import { cn } from '../../lib/format';
import { useStore } from '../../lib/store';
import type { GifPage, GifResult } from '../../lib/types';
import { toastError } from '../../lib/ui';
import { MoonMark } from '../Avatar';
import { Spinner } from '../ui';

export function GifPicker({ onPick }: { onPick: (g: GifResult) => void }) {
  const provider = useStore((s) => s.config?.gifProvider);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'browse' | 'favorites'>('browse');
  const [results, setResults] = useState<GifResult[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [favs, setFavs] = useState<GifResult[] | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const fetchPage = useCallback(async (text: string, pos: string | null) => {
    const my = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (pos) params.set('pos', pos);
      let page: GifPage;
      if (text) {
        params.set('q', text);
        page = await get<GifPage>(`/gifs/search?${params}`);
      } else page = await get<GifPage>(`/gifs/trending?${params}`);
      if (my !== seq.current) return;
      setResults((r) => (pos ? [...r, ...page.results.filter((x) => !r.some((y) => y.id === x.id))] : page.results));
      setNext(page.next);
    } catch (err) {
      if (my === seq.current) setError(errorMessage(err));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'browse') void fetchPage(query, null);
  }, [query, tab, fetchPage]);

  const toggleFav = async (g: GifResult, e: React.MouseEvent) => {
    e.stopPropagation();
    const isFav = favs?.some((f) => f.id === g.id);
    try {
      if (isFav) {
        await del(`/users/@me/gif-favorites/${encodeURIComponent(g.id)}`);
        setFavs((f) => (f ?? []).filter((x) => x.id !== g.id));
      } else {
        await put('/users/@me/gif-favorites', g);
        setFavs((f) => [g, ...(f ?? [])]);
      }
    } catch (err) {
      toastError(err);
    }
  };

  // load favorites once so the stars are right
  useEffect(() => {
    get<GifResult[]>('/users/@me/gif-favorites').then(setFavs).catch(() => setFavs([]));
  }, []);

  if (!provider) {
    return (
      <div className="w-[400px] max-w-[calc(100vw-16px)] p-6 rounded-xl bg-night-1 border border-white/8 text-center">
        <p className="font-medium">GIF search isn’t set up yet</p>
        <p className="text-sm text-dust mt-1.5">The admin needs to add a free KLIPY or GIPHY key. You can still upload GIF files.</p>
      </div>
    );
  }

  const list = tab === 'favorites' ? (favs ?? []) : results;
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (tab === 'browse' && next && !loading && el.scrollTop + el.clientHeight > el.scrollHeight - 300) void fetchPage(query, next);
  };

  return (
    <div className="w-[400px] max-w-[calc(100vw-16px)] h-[450px] max-h-[70vh] flex flex-col rounded-xl bg-night-1 border border-white/8 shadow-[0_16px_50px_rgba(0,0,0,0.55)] overflow-hidden">
      <div className="p-2.5 border-b border-white/5 space-y-2">
        <div className="relative">
          <Search size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-shade" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setTab('browse');
            }}
            placeholder={`Search ${provider === 'klipy' ? 'KLIPY' : 'GIPHY'}`}
            className="w-full h-9 pl-8 pr-8 rounded-md bg-night-0 text-sm outline-none ring-1 ring-transparent focus:ring-moon/60 placeholder:text-shade"
          />
          {q ? (
            <button aria-label="Clear search" onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-shade hover:text-regolith">
              <X size={16} />
            </button>
          ) : null}
        </div>
        <div className="flex gap-1">
          {(['browse', 'favorites'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn('px-3 h-7 rounded-md text-sm', tab === t ? 'bg-night-4 text-regolith' : 'text-dust hover:bg-night-3')}
            >
              {t === 'browse' ? (query ? 'Results' : 'Trending') : 'Favorites'}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto scroll-thin p-2" onScroll={onScroll}>
        {error ? <p className="text-sm text-rose text-center py-8">{error}</p> : null}
        {!error && list.length === 0 && !loading ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-8 pb-6">
            <MoonMark size={44} />
            <p className="font-display text-[20px] leading-tight mt-4">{tab === 'favorites' ? 'No favorites yet' : 'No GIFs found'}</p>
            <p className="text-[14.5px] text-dust mt-1.5 [text-wrap:balance]">
              {tab === 'favorites' ? 'Star a GIF and it will wait for you here.' : query ? `Nothing for “${query}”. Try another word.` : 'Try searching for something.'}
            </p>
          </div>
        ) : null}
        <div className="columns-2 gap-2">
          {list.map((g) => {
            const isFav = favs?.some((f) => f.id === g.id);
            return (
              <div
                key={g.id}
                role="button"
                tabIndex={0}
                onClick={() => onPick(g)}
                onKeyDown={(e) => e.key === 'Enter' && onPick(g)}
                className="group relative mb-2 break-inside-avoid rounded-lg overflow-hidden bg-night-3 cursor-pointer focus:outline-2 focus:outline-moon"
                style={{ aspectRatio: `${g.width} / ${g.height}` }}
                title={g.title}
              >
                <img draggable={false} src={g.preview} alt={g.title || 'GIF'} loading="lazy" className="w-full h-full object-cover" />
                <button
                  aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                  onClick={(e) => void toggleFav(g, e)}
                  className={cn(
                    'absolute top-1.5 right-1.5 w-7 h-7 rounded-md bg-night-0/70 flex items-center justify-center transition-opacity',
                    isFav ? 'text-moon opacity-100' : 'text-regolith opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
                  )}
                >
                  <Star size={15} fill={isFav ? 'currentColor' : 'none'} />
                </button>
              </div>
            );
          })}
        </div>
        {loading ? (
          <div className="flex justify-center py-4 text-shade">
            <Spinner />
          </div>
        ) : null}
      </div>
      <div className="h-8 shrink-0 border-t border-white/5 px-3 flex items-center text-[12.5px] text-shade">
        Powered by {provider === 'klipy' ? 'KLIPY' : 'GIPHY'}
      </div>
    </div>
  );
}
