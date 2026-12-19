import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Cropper, { type Area } from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import { ImagePlus, Maximize2, Minus, Plus, Search } from 'lucide-react';
import { errorMessage, post, upload } from '../../lib/api';
import { cn } from '../../lib/format';
import { sigStyle } from '../../lib/signature';
import { useStore } from '../../lib/store';
import type { GifResult } from '../../lib/types';
import { toast } from '../../lib/ui';
import { GifPicker } from '../pickers/GifPicker';
import { Button, Modal } from '../ui';

export type PictureKind = 'avatar' | 'banner' | 'icon';

/** What the person picked: a file from their device, or a GIF from GIF search. */
type Source = { type: 'file'; file: File; url: string } | { type: 'gif'; gif: GifResult; url: string };

const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
const ACCEPTED = new Set(ACCEPT.split(','));
const MAX_MB = 10;

const TEXT: Record<PictureKind, { title: string; done: string }> = {
  avatar: { title: 'Frame your picture', done: 'Picture updated' },
  banner: { title: 'Frame your banner', done: 'Banner updated' },
  icon: { title: 'Frame the space picture', done: 'Space picture updated' },
};

/**
 * Pick a picture (a file, a pasted or dropped image, or a GIF from GIF search), then move and zoom
 * it inside the frame, with live previews at the sizes friends will see it. The browser only sends
 * the numbers of the framed area; the server cuts every frame, so GIFs keep moving.
 */
export function PictureFramer({
  kind,
  endpoint,
  gifEndpoint,
  name,
  ownerId,
  start,
  onClose,
}: {
  kind: PictureKind;
  /** POST a file here (field "file", plus "crop") */
  endpoint: string;
  /** POST { url, crop } here to use a GIF from GIF search. Leave out to hide GIF search. */
  gifEndpoint?: string;
  /** shown in the previews */
  name: string;
  ownerId: string;
  /** open straight on GIF search */
  start?: 'gif';
  onClose: () => void;
}) {
  const gifProvider = useStore((s) => s.config?.gifProvider);
  const canGif = !!gifEndpoint && !!gifProvider;
  const [source, setSource] = useState<Source | null>(null);
  const [searching, setSearching] = useState(start === 'gif' && canGif);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [minZoom, setMinZoom] = useState(1);
  const [area, setArea] = useState<{ pct: Area; px: Area } | null>(null);
  const [saving, setSaving] = useState<number | 'gif' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  // while saving, a paste or drop must not swap the picture under the upload
  const savingRef = useRef(false);
  savingRef.current = saving !== null;
  const aspect = kind === 'banner' ? 5 / 2 : 1;
  const round = kind !== 'banner';

  // free the preview of a picked file when it changes or the sheet closes
  useEffect(() => () => {
    if (source?.type === 'file') URL.revokeObjectURL(source.url);
  }, [source]);
  useEffect(() => () => abort.current?.abort(), []);

  const reset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setMinZoom(1);
    setArea(null);
    setError(null);
  };

  const takeFile = useCallback((f: File | null | undefined) => {
    if (!f || savingRef.current) return;
    if (!ACCEPTED.has(f.type)) {
      setError('That file isn’t a picture we can use. Try a PNG, JPG, GIF, WebP or AVIF.');
      return;
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      setError(`That picture is over ${MAX_MB} MB. Try a smaller one.`);
      return;
    }
    reset();
    setSearching(false);
    setSource({ type: 'file', file: f, url: URL.createObjectURL(f) });
  }, []);

  const takeGif = (g: GifResult) => {
    reset();
    setSearching(false);
    setSource({ type: 'gif', gif: g, url: g.gif });
  };

  // paste a picture from the clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      if (!item || savingRef.current) return;
      e.preventDefault();
      takeFile(item.getAsFile());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [takeFile]);

  const onMediaLoaded = (m: { naturalWidth: number; naturalHeight: number }) => {
    // the smallest zoom that still shows the whole picture inside the frame
    const r = m.naturalWidth / m.naturalHeight;
    const fit = r > aspect ? aspect / r : r / aspect;
    setMinZoom(Math.min(1, Math.max(0.1, fit)));
  };

  const save = async () => {
    if (!source || !area) return;
    setError(null);
    const box = { x: area.px.x, y: area.px.y, w: area.px.width, h: area.px.height };
    try {
      if (source.type === 'file') {
        setSaving(0);
        const fd = new FormData();
        fd.append('crop', JSON.stringify(box));
        fd.append('file', source.file);
        abort.current = new AbortController();
        await upload('POST', endpoint, fd, (p) => setSaving(p), abort.current.signal);
      } else {
        setSaving('gif');
        await post(gifEndpoint!, { url: source.gif.gif, crop: box });
      }
      toast(TEXT[kind].done, 'success');
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(null);
    }
  };

  const fitWhole = () => {
    setZoom(minZoom);
    setCrop({ x: 0, y: 0 });
  };
  const step = (d: number) => setZoom((z) => Math.min(4, Math.max(minZoom, +(z + d).toFixed(2))));

  const busy = saving !== null;
  const title = searching ? 'Find a GIF' : source ? TEXT[kind].title : kind === 'banner' ? 'Change your banner' : kind === 'icon' ? 'Change the space picture' : 'Change your picture';

  return (
    <Modal onClose={busy ? () => {} : onClose} title={title} wide>
      <div className="px-6 pb-6 pt-3">
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            takeFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {searching ? (
          <div className="flex flex-col items-center gap-3">
            <GifPicker onPick={takeGif} />
            <button className="text-sm text-dust hover:text-regolith" onClick={() => setSearching(false)}>
              {source ? 'Back to framing' : 'Back'}
            </button>
          </div>
        ) : !source ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              takeFile(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              'rounded-xl border border-dashed px-6 py-10 flex flex-col items-center text-center gap-4 transition-colors',
              dragOver ? 'border-moon/70 bg-white/[0.04]' : 'border-night-6/70',
            )}
          >
            <p className="text-[15px] text-regolith">Drop a picture here, or paste one.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="secondary" onClick={() => fileRef.current?.click()}>
                <ImagePlus size={16} /> Choose a file
              </Button>
              {canGif ? (
                <Button variant="secondary" onClick={() => setSearching(true)}>
                  <Search size={16} /> Find a GIF
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-shade">
              PNG, JPG, GIF, WebP or AVIF, up to {MAX_MB} MB. {kind === 'banner' ? 'Wide pictures work best.' : 'Moving pictures stay moving.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col md:flex-row gap-6">
            <div className="flex-1 min-w-0">
              <div className={cn('relative w-full rounded-xl overflow-hidden bg-night-0', kind === 'banner' ? 'h-[240px]' : 'h-[300px]')}>
                <Cropper
                  image={source.url}
                  crop={crop}
                  zoom={zoom}
                  minZoom={minZoom}
                  maxZoom={4}
                  zoomSpeed={0.15}
                  aspect={aspect}
                  cropShape={round ? 'round' : 'rect'}
                  showGrid={false}
                  objectFit="cover"
                  restrictPosition={zoom >= 1}
                  keyboardStep={8}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={(pct, px) => setArea({ pct, px })}
                  onMediaLoaded={onMediaLoaded}
                  disableAutomaticStylesInjection
                  classes={{ containerClassName: 'framer', cropAreaClassName: 'framer-area' }}
                  mediaProps={{ alt: '' }}
                />
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button aria-label="Zoom out" className="press p-1.5 rounded-md text-dust hover:text-regolith hover:bg-white/[0.06]" onClick={() => step(-0.1)}>
                  <Minus size={16} />
                </button>
                <input
                  type="range"
                  aria-label="Zoom"
                  min={minZoom}
                  max={4}
                  step={0.01}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="flex-1 accent-[var(--color-moon)]"
                />
                <button aria-label="Zoom in" className="press p-1.5 rounded-md text-dust hover:text-regolith hover:bg-white/[0.06]" onClick={() => step(0.1)}>
                  <Plus size={16} />
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                <span className="text-shade">Drag to move. Scroll or pinch to zoom.</span>
                {minZoom < 0.99 ? (
                  <button className="inline-flex items-center gap-1 text-dust hover:text-regolith" onClick={fitWhole}>
                    <Maximize2 size={13} /> Fit the whole picture
                  </button>
                ) : null}
              </div>
            </div>

            <div className="md:w-[200px] shrink-0">
              <div className="text-[13px] font-medium text-dust mb-2">How friends will see it</div>
              <Previews kind={kind} url={source.url} pct={area?.pct ?? null} name={name} ownerId={ownerId} />
            </div>
          </div>
        )}

        {error ? <p className="mt-4 text-sm text-rose">{error}</p> : null}

        {source && !searching ? (
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex items-center gap-4 mr-auto">
              <button className="text-sm text-dust hover:text-regolith disabled:opacity-50" disabled={busy} onClick={() => fileRef.current?.click()}>
                Choose another file
              </button>
              {canGif ? (
                <button className="text-sm text-dust hover:text-regolith disabled:opacity-50" disabled={busy} onClick={() => setSearching(true)}>
                  Find a GIF
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={() => void save()} disabled={!area} loading={busy}>
                {typeof saving === 'number' ? (saving < 1 ? `Uploading ${Math.round(saving * 100)}%` : 'Saving…') : saving === 'gif' ? 'Getting your GIF…' : 'Save'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/** The framed part of the picture, drawn with CSS so GIFs move in the previews too. */
function Framed({ url, pct, className, style }: { url: string; pct: Area | null; className?: string; style?: React.CSSProperties }) {
  const img = useMemo<React.CSSProperties>(() => {
    if (!pct || pct.width <= 0 || pct.height <= 0) return { width: '100%', height: '100%', objectFit: 'cover' };
    return {
      position: 'absolute',
      width: `${10000 / pct.width}%`,
      height: `${10000 / pct.height}%`,
      left: `${(-pct.x * 100) / pct.width}%`,
      top: `${(-pct.y * 100) / pct.height}%`,
      maxWidth: 'none',
    };
  }, [pct]);
  return (
    <span className={cn('relative block overflow-hidden', className)} style={style}>
      <img src={url} alt="" draggable={false} style={img} />
    </span>
  );
}

function Previews({ kind, url, pct, name, ownerId }: { kind: PictureKind; url: string; pct: Area | null; name: string; ownerId: string }) {
  if (kind === 'banner') {
    return (
      <div className="rounded-xl overflow-hidden bg-night-1 ring-1 ring-[var(--line)] w-[200px]">
        <Framed url={url} pct={pct} className="w-[200px] h-[80px] bg-night-3" />
        <div className="px-3 py-2.5">
          <div className="text-sm font-medium sig-text" style={sigStyle(ownerId)}>
            {name}
          </div>
          <div className="text-xs text-shade mt-0.5">On your profile card</div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex md:flex-col gap-4 items-start">
      <div className="rounded-xl bg-night-1 ring-1 ring-[var(--line)] p-3 flex items-center justify-center">
        <Framed url={url} pct={pct} className="w-[96px] h-[96px] rounded-full bg-night-3" />
      </div>
      <div className="flex-1 min-w-0 space-y-3">
        {kind === 'avatar' ? (
          <div className="flex items-start gap-2.5 rounded-xl bg-night-2 ring-1 ring-[var(--line)] p-2.5">
            <Framed url={url} pct={pct} className="w-[36px] h-[36px] rounded-full shrink-0 bg-night-3" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium sig-text truncate" style={sigStyle(ownerId)}>
                {name}
              </div>
              <div className="text-[13px] text-regolith/90 leading-snug">New picture, what do you think?</div>
            </div>
          </div>
        ) : null}
        <div className="flex items-center gap-2 text-[13px] text-dust">
          <Framed url={url} pct={pct} className="w-[20px] h-[20px] rounded-full shrink-0 bg-night-3" />
          <span className="truncate">{kind === 'icon' ? 'In your spaces' : 'In lists and tabs'}</span>
        </div>
      </div>
    </div>
  );
}
