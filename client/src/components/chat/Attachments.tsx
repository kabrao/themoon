import { useState } from 'react';
import { Download, FileText, Play, Star } from 'lucide-react';
import { put } from '../../lib/api';
import { cn, formatBytes } from '../../lib/format';
import type { Attachment, GifEmbed } from '../../lib/types';
import { openModal, toast, toastError } from '../../lib/ui';

/** Fit (w,h) inside a box, keeping the aspect ratio. */
/** Inline style for media that shrinks with the window but keeps its shape. */
export function fluid(size: { width: number; height: number }): React.CSSProperties {
  return { width: size.width, maxWidth: '100%', aspectRatio: `${size.width} / ${size.height}` };
}

export function fit(w: number | null, h: number | null, maxW: number, maxH: number) {
  if (!w || !h) return { width: maxW, height: Math.round(maxW * 0.5625) };
  const scale = Math.min(1, maxW / w, maxH / h);
  return { width: Math.max(16, Math.round(w * scale)), height: Math.max(16, Math.round(h * scale)) };
}

/** A small, steady tilt from the picture's id (-1.5 to 1.5 degrees), used by the "fridge" home feel's prints. */
function printTilt(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (((h >>> 0) % 1000) / 1000 * 3 - 1.5).toFixed(2);
}

function SpoilerCover({ onReveal }: { onReveal: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onReveal();
      }}
      className="absolute inset-0 z-10 flex items-center justify-center bg-night-0/40 backdrop-blur-2xl text-sm font-semibold text-regolith rounded-lg"
    >
      <span className="px-3 py-1 rounded-full bg-night-0/80">Spoiler</span>
    </button>
  );
}

function ImageAttachment({ a, maxW }: { a: Attachment; maxW: number }) {
  const [hidden, setHidden] = useState(a.spoiler);
  const size = fit(a.width, a.height, maxW, 350);
  return (
    <div className="msg-pic relative rounded-lg overflow-hidden bg-night-3" style={{ ...fluid(size), '--tilt': `${printTilt(a.id)}deg` } as React.CSSProperties}>
      {hidden ? <SpoilerCover onReveal={() => setHidden(false)} /> : null}
      <img
        src={a.previewUrl ?? a.url}
        alt={a.filename}
        width={size.width}
        height={size.height}
        loading="lazy"
        className={cn('w-full h-full object-cover cursor-zoom-in', hidden && 'blur-2xl scale-110')}
        onClick={() => !hidden && openModal({ type: 'image', src: a.previewUrl ?? a.url, original: a.url, name: a.filename })}
      />
    </div>
  );
}

function VideoAttachment({ a, maxW }: { a: Attachment; maxW: number }) {
  const [hidden, setHidden] = useState(a.spoiler);
  const size = fit(a.width, a.height, maxW, 350);
  return (
    <div className="relative rounded-lg overflow-hidden bg-black" style={a.width ? fluid(size) : { width: maxW, maxWidth: '100%' }}>
      {hidden ? <SpoilerCover onReveal={() => setHidden(false)} /> : null}
      <video src={a.url} controls preload="metadata" playsInline className="w-full h-full" />
    </div>
  );
}

function FileAttachment({ a }: { a: Attachment }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-night-3 border border-white/5 max-w-[420px]">
      <FileText size={30} className="text-sky shrink-0" />
      <div className="flex-1 min-w-0">
        <a href={a.url} download={a.filename} className="block text-sky hover:underline truncate text-[15px]">
          {a.filename}
        </a>
        <div className="text-xs text-shade">{formatBytes(a.size)}</div>
      </div>
      <a href={a.url} download={a.filename} aria-label={`Download ${a.filename}`} className="text-dust hover:text-regolith p-1">
        <Download size={20} />
      </a>
    </div>
  );
}

export function Attachments({ items }: { items: Attachment[] }) {
  if (!items.length) return null;
  const maxW = 420; // media shrink with the window by CSS (see fluid)
  return (
    <div className="flex flex-col gap-1.5 mt-1 items-start">
      {items.map((a) =>
        a.contentType.startsWith('image/') ? (
          <ImageAttachment key={a.id} a={a} maxW={maxW} />
        ) : a.contentType.startsWith('video/') ? (
          <VideoAttachment key={a.id} a={a} maxW={maxW} />
        ) : a.contentType.startsWith('audio/') ? (
          <div key={a.id} className="p-3 rounded-lg bg-night-3 border border-white/5 w-full max-w-[420px]">
            <div className="text-sm text-dust truncate mb-2">{a.filename}</div>
            <audio src={a.url} controls preload="metadata" className="w-full" />
          </div>
        ) : (
          <FileAttachment key={a.id} a={a} />
        ),
      )}
    </div>
  );
}

export function GifEmbedView({ gif, compact }: { gif: GifEmbed; compact?: boolean }) {
  const size = fit(gif.width, gif.height, compact ? 220 : 320, compact ? 220 : 320);
  const fav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await put('/users/@me/gif-favorites', {
        id: gif.id,
        title: gif.title,
        gif: gif.gif,
        mp4: gif.mp4,
        webm: gif.webm,
        preview: gif.preview,
        width: gif.width,
        height: gif.height,
      });
      toast('Added to your favorite GIFs', 'success');
    } catch (err) {
      toastError(err);
    }
  };
  return (
    <div className="group/gif relative mt-1 rounded-lg overflow-hidden bg-night-3" style={fluid(size)}>
      {gif.mp4 ? (
        <video src={gif.mp4} autoPlay loop muted playsInline className="w-full h-full object-cover" aria-label={gif.title || 'GIF'} />
      ) : (
        <img src={gif.gif} alt={gif.title || 'GIF'} className="w-full h-full object-cover" loading="lazy" />
      )}
      <button
        onClick={fav}
        aria-label="Add to favorite GIFs"
        className="absolute top-1.5 right-1.5 w-8 h-8 rounded-md bg-night-0/70 text-moon flex items-center justify-center opacity-0 group-hover/gif:opacity-100 focus:opacity-100 transition-opacity"
      >
        <Star size={16} />
      </button>
    </div>
  );
}

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return /^[\w-]{11}$/.test(u.pathname.slice(1)) ? u.pathname.slice(1) : null;
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v');
        return v && /^[\w-]{11}$/.test(v) ? v : null;
      }
      const m = /^\/(shorts|embed|live)\/([\w-]{11})/.exec(u.pathname);
      return m ? m[2] : null;
    }
  } catch {
    /* not a url */
  }
  return null;
}

export function YouTubeEmbed({ id, compact }: { id: string; compact?: boolean }) {
  const [play, setPlay] = useState(false);
  const w = compact ? 280 : 400;
  return (
    <div className="mt-1.5 rounded-lg overflow-hidden bg-black border-l-4 border-rose" style={{ width: w + 4, maxWidth: '100%', aspectRatio: '16 / 9' }}>
      {play ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1`}
          title="YouTube video"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className="border-0 w-full h-full"
        />
      ) : (
        <button onClick={() => setPlay(true)} className="relative w-full h-full group" aria-label="Play YouTube video">
          <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" className="w-full h-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="w-14 h-14 rounded-full bg-night-0/80 group-hover:bg-rose flex items-center justify-center transition-colors">
              <Play size={26} className="text-snow translate-x-0.5" fill="currentColor" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
