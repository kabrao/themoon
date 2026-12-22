import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Cropper, { type Area } from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import { Camera, ImagePlus, Maximize2, Minus, Plus, RotateCw, Search } from 'lucide-react';
import { errorMessage, post, upload } from '../../lib/api';
import { cn } from '../../lib/format';
import { sigStyle } from '../../lib/signature';
import { paintScene, sceneFile, SKY_SCENES, type SkyScene } from '../../lib/skyScenes';
import { useStore } from '../../lib/store';
import type { GifResult } from '../../lib/types';
import { toast } from '../../lib/ui';
import { GifPicker } from '../pickers/GifPicker';
import { Button, Modal } from '../ui';

export type PictureKind = 'avatar' | 'banner' | 'icon';

/** What the person picked: a file from their device (or camera, or a sky scene), or a GIF from GIF search. */
type Source = { type: 'file'; file: File; url: string } | { type: 'gif'; gif: GifResult; url: string };
type Step = 'choose' | 'gif' | 'camera' | 'frame';

const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
const ACCEPTED = new Set(ACCEPT.split(','));
const MAX_MB = 10;

const TEXT: Record<PictureKind, { title: string; done: string; change: string }> = {
  avatar: { title: 'Frame your picture', done: 'Picture updated', change: 'Change your picture' },
  banner: { title: 'Frame your banner', done: 'Banner updated', change: 'Change your banner' },
  icon: { title: 'Frame the space picture', done: 'Space picture updated', change: 'Change the space picture' },
};

const canCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/**
 * Pick a picture (a file, a pasted or dropped image, a photo from the camera, a GIF from GIF
 * search, or for banners a night-sky scene), then move, zoom and turn it inside the frame, with
 * live previews at the sizes friends will see it. The browser only sends the numbers of the framed
 * area; the server cuts every frame, so GIFs keep moving.
 */
export function PictureFramer({
  kind,
  endpoint,
  gifEndpoint,
  name,
  ownerId,
  start,
  initialFile,
  onSaved,
  quiet,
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
  /** open straight on GIF search or the camera */
  start?: 'gif' | 'camera' | 'sky';
  /** open straight on framing this file (e.g. one dropped on the page) */
  initialFile?: File | null;
  /** after a successful save, with the server's answer */
  onSaved?: (result: unknown) => void;
  /** skip the "saved" toast, when the caller shows its own message (an undo offer) */
  quiet?: boolean;
  onClose: () => void;
}) {
  const gifProvider = useStore((s) => s.config?.gifProvider);
  const canGif = !!gifEndpoint && !!gifProvider;
  const [source, setSource] = useState<Source | null>(null);
  const [step, setStep] = useState<Step>(start === 'gif' && canGif ? 'gif' : start === 'camera' && canCamera ? 'camera' : 'choose');
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [minZoom, setMinZoom] = useState(1);
  const [area, setArea] = useState<{ pct: Area; px: Area } | null>(null);
  const [saving, setSaving] = useState<number | 'gif' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const natural = useRef({ w: 0, h: 0 });
  // The picture is laid out to fit inside the box ("contain"), so at the start of framing the
  // whole picture is there to see. "cover" is the zoom at which it just fills the frame; every
  // zoom below is counted from it (1 = fills the frame), so a 5:2 sky fills the banner frame
  // exactly instead of starting zoomed in on its middle.
  const shown = useRef({ w: 0, h: 0 });
  const [cover, setCover] = useState(1);
  // The frame is sized from the box, never from the picture (a contained picture would shrink it).
  const box = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const pad = 12; // a little of the picture shows around the frame
      const width = Math.max(40, Math.min(el.clientWidth - pad * 2, (el.clientHeight - pad * 2) * aspect));
      setFrame({ width, height: width / aspect });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [kind, step, source]);
  const coverFor = (rot: number, f = frame) => {
    // the picture's size as laid out ("contain" in the box), from its own size and the box's
    const el = box.current;
    const n = natural.current;
    if (!f || !el || !n.w || !n.h) return 1;
    const fit = Math.min(el.clientWidth / n.w, el.clientHeight / n.h);
    const w = n.w * fit;
    const h = n.h * fit;
    const [mw, mh] = rot % 180 ? [h, w] : [w, h];
    return Math.max(f.width / mw, f.height / mh);
  };
  // the box can change size (window, phone turning): keep "fills the frame" true
  useEffect(() => {
    if (frame && shown.current.w) setCover(coverFor(canRotateRef.current ? rotation : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);
  // while saving, a paste or drop must not swap the picture under the upload
  const savingRef = useRef(false);
  savingRef.current = saving !== null;
  const aspect = kind === 'banner' ? 5 / 2 : 1;
  const round = kind !== 'banner';
  // turning is for still pictures: the server can only turn moving ones upside down
  const [moving, setMoving] = useState(false);
  const canRotate = source?.type === 'file' && source.file.type !== 'image/gif' && !moving;
  const canRotateRef = useRef(canRotate);
  canRotateRef.current = canRotate;
  // WebP and AVIF files can move too; look inside them before offering to turn them
  useEffect(() => {
    setMoving(false);
    if (source?.type !== 'file') return;
    let alive = true;
    isMoving(source.file).then((m) => {
      if (!alive) return;
      setMoving(m);
      if (m) setRotation(0);
    }, () => {});
    return () => {
      alive = false;
    };
  }, [source]);

  // free the preview of a picked file when it changes or the sheet closes
  useEffect(
    () => () => {
      if (source?.type === 'file') URL.revokeObjectURL(source.url);
    },
    [source],
  );
  useEffect(() => () => abort.current?.abort(), []);

  const reset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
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
    setStep('frame');
    setSource({ type: 'file', file: f, url: URL.createObjectURL(f) });
  }, []);

  useEffect(() => {
    if (initialFile) takeFile(initialFile);
  }, [initialFile, takeFile]);

  const takeGif = (g: GifResult) => {
    reset();
    setStep('frame');
    // use the bigger copy when there is one: a picture is cut from it and shown up to 384 px
    setSource({ type: 'gif', gif: g, url: g.hd || g.gif });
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

  const onMediaLoaded = (m: { width: number; height: number; naturalWidth: number; naturalHeight: number }) => {
    natural.current = { w: m.naturalWidth, h: m.naturalHeight };
    shown.current = { w: m.width, h: m.height };
    const c = coverFor(0);
    setCover(c);
    // focus the frame, so arrow keys move the picture and Enter saves right away
    document.querySelector<HTMLElement>('.framer-area, .framer')?.focus({ preventScroll: true });
    // the smallest zoom that still shows the whole picture inside the frame
    const r = m.naturalWidth / m.naturalHeight;
    const fit = r > aspect ? aspect / r : r / aspect;
    setMinZoom(Math.min(1, Math.max(0.1, fit)));
    // tall photos are usually people: start near the top so the face is in the circle, not the chest
    if (round && r < 0.85) {
      const h = m.height * c; // at the starting zoom the picture's width fills the round frame
      const room = (h - m.width * c) / 2;
      setCrop({ x: 0, y: Math.max(0, room - h * 0.06) });
    }
  };

  const turn = () => {
    setRotation((r) => (r + 90) % 360);
    setCover(coverFor(rotation + 90));
    setZoom(1);
    setCrop({ x: 0, y: 0 });
    // the whole picture fits differently once it's on its side
    const { w, h } = natural.current;
    if (w && h) {
      const r = (rotation + 90) % 180 ? h / w : w / h;
      const fit = r > aspect ? aspect / r : r / aspect;
      setMinZoom(Math.min(1, Math.max(0.1, fit)));
    }
  };

  const save = async () => {
    if (!source || !area || savingRef.current) return;
    savingRef.current = true;
    setError(null);
    const box = { x: area.px.x, y: area.px.y, w: area.px.width, h: area.px.height, r: canRotate ? rotation : 0 };
    try {
      let result: unknown;
      if (source.type === 'file') {
        setSaving(0);
        const fd = new FormData();
        fd.append('crop', JSON.stringify(box));
        fd.append('file', source.file);
        abort.current = new AbortController();
        result = await upload('POST', endpoint, fd, (p) => setSaving(p), abort.current.signal);
      } else {
        setSaving('gif');
        const g = source.gif;
        try {
          result = await post(gifEndpoint!, { url: source.url, crop: box });
        } catch (err) {
          // the big copy can be over the size limit: fall back to the regular one, with the box scaled to it
          const st = (err as { status?: number })?.status;
          const tooBig = st === 413 || (st === 400 && /too big/i.test(errorMessage(err)));
          if (source.url === g.gif || !tooBig || !natural.current.w) throw err;
          const k = g.width / natural.current.w;
          result = await post(gifEndpoint!, { url: g.gif, crop: { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k } });
        }
      }
      if (!quiet) toast(TEXT[kind].done, 'success');
      onSaved?.(result);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(null);
    }
  };

  // Enter saves while framing (not while typing somewhere)
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (step !== 'frame') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Enter' || e.shiftKey || (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range')) ) || t?.tagName === 'BUTTON') return;
      e.preventDefault();
      void saveRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  const fitWhole = () => {
    setZoom(minZoom);
    setCrop({ x: 0, y: 0 });
  };
  const zoomBy = (d: number) => setZoom((z) => Math.min(4, Math.max(minZoom, +(z + d).toFixed(2))));

  const busy = saving !== null;
  const title = !source && start === 'sky' && kind === 'banner' && step === 'choose' ? 'Pick a night sky' : step === 'gif' ? 'Find a GIF' : step === 'camera' ? 'Take a photo' : step === 'frame' ? TEXT[kind].title : TEXT[kind].change;

  return (
    <Modal
      onClose={busy ? () => {} : onClose}
      title={title}
      wide
      className="max-sm:!max-w-none max-sm:!max-h-[100dvh] max-sm:min-h-[100dvh] max-sm:!rounded-none max-sm:-m-4"
    >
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

        {step === 'gif' ? (
          <div className="flex flex-col items-center gap-3">
            <GifPicker onPick={takeGif} />
            <button className="text-sm text-dust hover:text-regolith" onClick={() => setStep(source ? 'frame' : 'choose')}>
              {source ? 'Back to framing' : 'Back'}
            </button>
          </div>
        ) : step === 'camera' ? (
          <CameraShot
            round={round}
            aspect={aspect}
            onShot={(f) => takeFile(f)}
            onBack={() => setStep(source ? 'frame' : 'choose')}
            onError={(m) => {
              setError(m);
              setStep(source ? 'frame' : 'choose');
            }}
          />
        ) : (step === 'choose' || !source) && start === 'sky' && kind === 'banner' && !source ? (
          <SceneGrid disabled={busy} onPick={(f) => takeFile(f)} only />
        ) : step === 'choose' || !source ? (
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
          >
            <div
              className={cn(
                'rounded-xl border border-dashed px-6 py-9 flex flex-col items-center text-center gap-4 transition-colors',
                dragOver ? 'border-moon/70 bg-white/[0.04]' : 'border-night-6/70',
              )}
            >
              <p className="text-[15px] text-regolith">Drop a picture here, or paste one.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="secondary" onClick={() => fileRef.current?.click()}>
                  <ImagePlus size={16} /> Choose a file
                </Button>
                {canCamera ? (
                  <Button variant="secondary" onClick={() => setStep('camera')}>
                    <Camera size={16} /> Take a photo
                  </Button>
                ) : null}
                {canGif ? (
                  <Button variant="secondary" onClick={() => setStep('gif')}>
                    <Search size={16} /> Find a GIF
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-shade">
                PNG, JPG, GIF, WebP or AVIF, up to {MAX_MB} MB. {kind === 'banner' ? 'Wide pictures work best.' : 'Moving pictures stay moving.'}
              </p>
            </div>
            {kind === 'banner' ? <SceneGrid disabled={busy} onPick={(f) => takeFile(f)} /> : null}
          </div>
        ) : (
          <div className="flex flex-col md:flex-row gap-6">
            <div className="flex-1 min-w-0">
              <div ref={box} className={cn('relative w-full rounded-xl overflow-hidden bg-night-0', kind === 'banner' ? 'h-[240px]' : 'h-[300px] max-sm:h-[46dvh]')}>
                <Cropper
                  image={source.url}
                  crop={crop}
                  zoom={zoom * cover}
                  rotation={canRotate ? rotation : 0}
                  minZoom={minZoom * cover}
                  maxZoom={4 * cover}
                  zoomSpeed={0.15}
                  aspect={aspect}
                  cropSize={frame ?? undefined}
                  cropShape={round ? 'round' : 'rect'}
                  showGrid={false}
                  objectFit="contain"
                  restrictPosition={zoom >= 0.999}
                  keyboardStep={8}
                  onCropChange={setCrop}
                  onZoomChange={(z) => setZoom(z / cover)}
                  onCropComplete={(pct, px) => setArea({ pct, px })}
                  onMediaLoaded={onMediaLoaded}
                  disableAutomaticStylesInjection
                  classes={{ containerClassName: 'framer', cropAreaClassName: 'framer-area' }}
                  mediaProps={{ alt: '' }}
                />
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button aria-label="Zoom out" className="press p-1.5 rounded-md text-dust hover:text-regolith hover:bg-white/[0.06]" onClick={() => zoomBy(-0.1)}>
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
                <button aria-label="Zoom in" className="press p-1.5 rounded-md text-dust hover:text-regolith hover:bg-white/[0.06]" onClick={() => zoomBy(0.1)}>
                  <Plus size={16} />
                </button>
                {canRotate ? (
                  <button aria-label="Turn a quarter" title="Turn a quarter" className="press ml-1 p-1.5 rounded-md text-dust hover:text-regolith hover:bg-white/[0.06]" onClick={turn}>
                    <RotateCw size={16} />
                  </button>
                ) : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14.5px]">
                <span className="text-shade">Drag to move. Scroll or pinch to zoom.</span>
                {minZoom < 0.99 ? (
                  <button className="inline-flex items-center gap-1 text-dust hover:text-regolith" onClick={fitWhole}>
                    <Maximize2 size={13} /> Fit the whole picture
                  </button>
                ) : null}
              </div>
            </div>

            <div className="md:w-[200px] shrink-0">
              <div className="text-[14.5px] font-medium text-dust mb-2">How friends will see it</div>
              <Previews kind={kind} url={source.url} pct={area?.pct ?? null} rotation={canRotate ? rotation : 0} name={name} ownerId={ownerId} />
            </div>
          </div>
        )}

        {error ? <p className="mt-4 text-sm text-rose">{error}</p> : null}

        {source && step === 'frame' ? (
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex items-center gap-4 mr-auto">
              <button className="text-sm text-dust hover:text-regolith disabled:opacity-50" disabled={busy} onClick={() => setStep('choose')}>
                Pick another
              </button>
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

/** Whether a WebP or AVIF file has more than one frame (an ANIM chunk, or the "avis" brand). */
async function isMoving(file: File): Promise<boolean> {
  if (file.type !== 'image/webp' && file.type !== 'image/avif') return false;
  const head = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
  const text = String.fromCharCode(...head.subarray(0, Math.min(head.length, 4096)));
  return file.type === 'image/webp' ? text.includes('ANIM') : text.slice(0, 64).includes('avis');
}

/** The webcam or phone camera, mirrored like a mirror, with one button to take the photo. */
function CameraShot({ round, aspect, onShot, onBack, onError }: { round: boolean; aspect: number; onShot: (f: File) => void; onBack: () => void; onError: (msg: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    let alive = true;
    setReady(false);
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((s) => {
        if (!alive) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => {});
        }
      })
      .catch((err: Error) => {
        if (!alive) return;
        onError(err?.name === 'NotAllowedError' ? 'TheMoon isn’t allowed to use your camera. Allow it for this site, then try again.' : 'No camera was found.');
      });
    return () => {
      alive = false;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing]);

  const shoot = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const cv = document.createElement('canvas');
    cv.width = v.videoWidth;
    cv.height = v.videoHeight;
    const ctx = cv.getContext('2d')!;
    // keep it the way you saw it on screen
    if (facing === 'user') {
      ctx.translate(cv.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0);
    cv.toBlob((b) => b && onShot(new File([b], 'photo.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92);
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative w-full max-w-[420px] rounded-xl overflow-hidden bg-night-0" style={{ aspectRatio: aspect === 1 ? '1 / 1' : '5 / 2' }}>
        <video
          ref={video}
          playsInline
          muted
          onLoadedData={() => setReady(true)}
          className={cn('absolute inset-0 w-full h-full object-cover', facing === 'user' && '-scale-x-100')}
        />
        {round ? <div className="absolute inset-[6%] rounded-full ring-1 ring-[rgb(var(--accent-rgb)/0.55)] shadow-[0_0_0_999px_rgb(4_6_12/0.55)] pointer-events-none" /> : null}
        {!ready ? <div className="absolute inset-0 flex items-center justify-center text-sm text-shade">Starting the camera…</div> : null}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button variant="secondary" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} className="sm:hidden">
          Switch camera
        </Button>
        <Button onClick={shoot} disabled={!ready}>
          <Camera size={16} /> Take photo
        </Button>
      </div>
    </div>
  );
}

/** Night-sky banners cut from the real sky photos. Picking one opens it in the framer like any picture. */
function SceneGrid({ onPick, disabled, only }: { onPick: (f: File) => void; disabled: boolean; /** the whole sheet, opened from "Pick a night sky" */ only?: boolean }) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const s of SKY_SCENES) {
        const cv = await paintScene(s, 400, 160).catch(() => null);
        if (!alive) return;
        if (!cv) continue;
        const url = cv.toDataURL('image/jpeg', 0.85);
        setThumbs((t) => ({ ...t, [s.id]: url }));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  const pick = async (s: SkyScene) => {
    setBusy(s.id);
    try {
      onPick(await sceneFile(s));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={only ? '' : 'mt-5'}>
      {only ? <p className="text-sm text-dust mb-3">Real photos of the night sky. You can move and zoom it next.</p> : <div className="text-[14.5px] font-medium text-dust mb-2">Or pick a night sky</div>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {SKY_SCENES.map((s) => (
          <button
            key={s.id}
            disabled={disabled || !!busy}
            onClick={() => void pick(s)}
            className="group relative rounded-lg overflow-hidden ring-1 ring-[var(--line)] hover:ring-[rgb(var(--accent-rgb)/0.5)] focus-visible:ring-2 focus-visible:ring-[rgb(var(--accent-rgb)/0.8)] aspect-[5/2] bg-night-0 text-left disabled:opacity-60"
          >
            {thumbs[s.id] ? <img src={thumbs[s.id]} alt="" className="absolute inset-0 w-full h-full object-cover" /> : null}
            <span className="absolute left-2 bottom-1.5 text-[13.5px] text-regolith/90 [text-shadow:0_1px_3px_rgb(0_0_0/0.7)]">{busy === s.id ? 'Getting it ready…' : s.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The framed part of the picture, drawn with CSS so GIFs move in the previews too. */
function Framed({ url, pct, rotation = 0, aspect = 1, className, style }: { url: string; pct: Area | null; rotation?: number; aspect?: number; className?: string; style?: React.CSSProperties }) {
  const img = useMemo<React.CSSProperties>(() => {
    if (!pct || pct.width <= 0 || pct.height <= 0) return { width: '100%', height: '100%', objectFit: 'cover' };
    // On its side, the picture's box swaps width and height. Percentages of a box that isn't square
    // mean different lengths across and down, so the swap goes through the box's aspect.
    const side = rotation % 180 !== 0;
    const w = 10000 / pct.width;
    const h = 10000 / pct.height;
    const ew = side ? h / aspect : w;
    const eh = side ? w * aspect : h;
    return {
      position: 'absolute',
      width: `${ew}%`,
      height: `${eh}%`,
      left: `${(-pct.x * 100) / pct.width + (w - ew) / 2}%`,
      top: `${(-pct.y * 100) / pct.height + (h - eh) / 2}%`,
      transform: rotation ? `rotate(${rotation}deg)` : undefined,
      maxWidth: 'none',
    };
  }, [pct, rotation, aspect]);
  return (
    <span className={cn('relative block overflow-hidden', className)} style={style}>
      <img src={url} alt="" draggable={false} style={img} />
    </span>
  );
}

function Previews({ kind, url, pct, rotation, name, ownerId }: { kind: PictureKind; url: string; pct: Area | null; rotation: number; name: string; ownerId: string }) {
  if (kind === 'banner') {
    return (
      <div className="rounded-xl overflow-hidden bg-night-1 ring-1 ring-[var(--line)] w-[200px]">
        <Framed url={url} pct={pct} rotation={rotation} aspect={5 / 2} className="w-[200px] h-[80px] bg-night-3" />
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
        <Framed url={url} pct={pct} rotation={rotation} className="w-[96px] h-[96px] rounded-full bg-night-3" />
      </div>
      <div className="flex-1 min-w-0 space-y-3">
        {kind === 'avatar' ? (
          <div className="flex items-start gap-2.5 rounded-xl bg-night-2 ring-1 ring-[var(--line)] p-2.5">
            <Framed url={url} pct={pct} rotation={rotation} className="w-[36px] h-[36px] rounded-full shrink-0 bg-night-3" />
            <div className="min-w-0">
              <div className="text-[14.5px] font-medium sig-text truncate" style={sigStyle(ownerId)}>
                {name}
              </div>
              <div className="text-[14.5px] text-regolith/90 leading-snug">New picture, what do you think?</div>
            </div>
          </div>
        ) : null}
        <div className="flex items-center gap-2 text-[14.5px] text-dust">
          <Framed url={url} pct={pct} rotation={rotation} className="w-[20px] h-[20px] rounded-full shrink-0 bg-night-3" />
          <span className="truncate">{kind === 'icon' ? 'In your spaces' : 'In lists and tabs'}</span>
        </div>
      </div>
    </div>
  );
}
