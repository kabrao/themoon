import { useEffect, useMemo, useRef, useState } from 'react';
import { Track, type Participant, type VideoTrack } from 'livekit-client';
import { Clapperboard, Eye, EyeOff, Headphones, HeadphoneOff, Maximize2, Mic, Minimize2, MicOff, MonitorOff, MonitorUp, PhoneOff, PinOff, Users, Video, VideoOff, Volume2, VolumeX, X } from 'lucide-react';
import { cn, rangeFill } from '../../lib/format';
import { displayName, jsonEq, useStore } from '../../lib/store';
import { bannerUrl, idColor } from '../../lib/urls';
import { usePrefs } from '../../lib/prefs';
import { getRoom, leaveVoice, setStreamVolume, stopScreenShare, toggleCamera, toggleDeafen, toggleMute, useVoice, watchStream } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { Tooltip } from '../ui';
import { ScreenShareMenu } from './ScreenShareMenu';
import { personProps } from '../profile/personMenu';
import { WatchMenu, WatchView } from './WatchView';
import { desktopWatch, useWatch } from '../../voice/watch';

export interface Tile {
  key: string;
  kind: 'user' | 'screen';
  identity: string;
  isLocal: boolean;
  track: VideoTrack | null;
  micMuted: boolean;
  /** a screen share that also sends sound */
  hasSound?: boolean;
}

function buildTiles(): Tile[] {
  const room = getRoom();
  if (!room) return [];
  const people: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()];
  const tiles: Tile[] = [];
  for (const p of people) {
    const cam = p.getTrackPublication(Track.Source.Camera);
    const mic = p.getTrackPublication(Track.Source.Microphone);
    const camTrack = cam && !cam.isMuted && cam.track ? (cam.track as VideoTrack) : null;
    tiles.push({ key: p.identity, kind: 'user', identity: p.identity, isLocal: p.isLocal, track: camTrack, micMuted: !mic || mic.isMuted });
    const ss = p.getTrackPublication(Track.Source.ScreenShare);
    const sound = p.getTrackPublication(Track.Source.ScreenShareAudio);
    if (ss) tiles.push({ key: `${p.identity}:screen`, kind: 'screen', identity: p.identity, isLocal: p.isLocal, track: (ss.track as VideoTrack) ?? null, micMuted: false, hasSound: !!sound });
  }
  return tiles;
}

export function useTiles(): Tile[] {
  const version = useVoice((s) => s.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => buildTiles(), [version]);
}

/** Is anyone in your call sharing their screen (or watching something together) right now? */
export function useAnyScreen(): boolean {
  const watching = useWatch((s) => !!s.session);
  return useTiles().some((t) => t.kind === 'screen') || watching;
}

function VideoView({ track, mirror, contain }: { track: VideoTrack; mirror?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={cn('absolute inset-0 w-full h-full', contain ? 'object-contain' : 'object-cover', mirror && '-scale-x-100')}
    />
  );
}

const LIMIT_WORDS: Record<string, string> = { cpu: 'held back by your computer', bandwidth: 'held back by your upload' };

/**
 * Says so when this stream doesn't take the direct UDP path to the voice server: a TCP connection or
 * the relay on port 443 (for networks that block voice). Both work, but over TCP one lost packet holds
 * up everything behind it, so big streams stutter and get cut down. Direct UDP shows nothing.
 */
function slowPath(report: RTCStatsReport): string {
  let pairId: string | undefined;
  report.forEach((s: any) => {
    if (s.type === 'transport' && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId;
  });
  let pair: any;
  report.forEach((s: any) => {
    if (s.type === 'candidate-pair' && (pairId ? s.id === pairId : s.nominated && s.state === 'succeeded')) pair = s;
  });
  const local: any = pair && report.get(pair.localCandidateId);
  if (!local) return '';
  if (local.candidateType === 'relay') return 'through the relay (slower)';
  if (local.protocol === 'tcp') return 'over TCP (slower)';
  return '';
}
const RID_RANK: Record<string, number> = { q: 1, h: 2, f: 3 };

/** Live numbers for a stream (size, frames per second, bitrate), so "it looks bad" can be pinned down. */
function StreamStats({ track, isLocal, always }: { track: VideoTrack; isLocal: boolean; always?: boolean }) {
  const [text, setText] = useState('');
  useEffect(() => {
    // Per copy (your own stream is sent as a full-size copy plus smaller 720p and 360p ones).
    let prev = new Map<string, { frames: number; bytes: number }>();
    let prevAt = 0;
    let alive = true;
    const tick = async () => {
      try {
        // Raw WebRTC stats: they also say which codec is used and, for your own stream, whether the
        // graphics card (hardware) or the CPU (software) encodes it.
        const pc: RTCRtpSender | RTCRtpReceiver | undefined = isLocal ? (track as any).sender : (track as any).receiver;
        const report = await pc?.getStats();
        if (!report || !alive) return;
        const now = performance.now();
        const secs = prevAt ? (now - prevAt) / 1000 : 0;
        const next = new Map<string, { frames: number; bytes: number }>();
        const layers: { s: any; frames: number; bytes: number; sending: boolean }[] = [];
        report.forEach((s: any) => {
          if (s.type !== (isLocal ? 'outbound-rtp' : 'inbound-rtp') || s.kind !== 'video') return;
          const frames = (isLocal ? s.framesSent : s.framesDecoded) ?? 0;
          const bytes = (isLocal ? s.bytesSent : s.bytesReceived) ?? 0;
          const before = prev.get(s.id);
          next.set(s.id, { frames, bytes });
          // A copy that sent nothing since the last check is paused or starved, even if it still
          // reports its old size. Showing that one made the numbers look better than they were.
          const sending = !!before && bytes > before.bytes;
          layers.push({ s, frames: before ? frames - before.frames : 0, bytes: before ? bytes - before.bytes : 0, sending });
        });
        prev = next;
        prevAt = now;
        if (!secs || !layers.length) return;
        const live = layers.filter((l) => l.sending);
        // Rank copies by LiveKit's rid (q < h < f). A copy that never sent a frame has no frameWidth,
        // so ranking by size alone would miss a full-size copy that was starved from the start.
        const rank = (l: (typeof layers)[number]) => {
          const r = RID_RANK[l.s.rid ?? ''];
          return r !== undefined ? r * 100_000 + (l.s.frameWidth ?? 0) : (l.s.frameWidth ?? 0);
        };
        const pick = (list: typeof layers) => list.reduce((a, b) => (rank(b) > rank(a) ? b : a));
        const top = pick(live.length ? live : layers);
        const widest = pick(layers);
        const w = top.s.frameWidth ?? 0;
        const h = top.s.frameHeight ?? 0;
        const fps = Math.round(top.frames / secs);
        const mbps = (live.reduce((n, l) => n + l.bytes, 0) * 8) / secs / 1e6;
        const mime = top.s.codecId ? (report.get(top.s.codecId) as any)?.mimeType : '';
        let codec = typeof mime === 'string' ? mime.replace('video/', '') : '';
        let limit = '';
        if (isLocal) {
          if (top.s.powerEfficientEncoder === true) codec += ' (graphics card)';
          else if (top.s.powerEfficientEncoder === false) codec += ' (CPU)';
          const fullPaused = widest !== top;
          const why = [widest, top, ...layers].map((l) => l.s.qualityLimitationReason).find((r) => r && r in LIMIT_WORDS);
          const reason = why ? LIMIT_WORDS[why] : '';
          // The full-size copy stops when nobody is watching it big (it comes back on its own), or
          // when your upload or computer can't keep up.
          const copy = h ? `only the ${h}p copy` : 'only a smaller copy';
          if (fullPaused && widest.s.active === false) limit = `${copy}, nobody is watching it big`;
          else if (fullPaused) limit = copy + (reason ? `, ${reason}` : '');
          else limit = reason;
        }
        setText([isLocal ? 'You send' : '', `${w}×${h}`, `${fps} fps`, `${mbps.toFixed(1)} Mbps`, codec, limit, slowPath(report)].filter(Boolean).join(' · '));
      } catch {
        /* stats are best effort */
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [track, isLocal]);
  if (!text) return null;
  return (
    <div
      className={cn(
        'absolute left-2 top-2 max-w-[calc(100%-3.5rem)] truncate px-2 h-6 leading-6 rounded-full bg-night-0/70 text-regolith text-[11px] tabular-nums transition-opacity',
        !always && 'opacity-0 group-hover:opacity-100',
      )}
    >
      {text}
    </div>
  );
}

/**
 * Your own share. It used to show the live picture, but when you share the whole screen that
 * picture is on the screen you're sharing, so the share filmed itself over and over (a hall of
 * mirrors). Every frame then changed, which ate the upload and the CPU until only the 360p copy got
 * through, and in full screen the loop slowly turned green. Now it's a calm card, with an optional
 * small preview.
 */
function SelfShare({ track, small }: { track: VideoTrack; small?: boolean }) {
  const [preview, setPreview] = useState(false);
  if (small) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-mint">
        <MonitorUp size={22} />
      </div>
    );
  }
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
      {preview ? (
        <div className="relative w-[min(320px,60%)] aspect-video rounded-control overflow-hidden bg-night-0 shadow-pop">
          <VideoView track={track} contain />
        </div>
      ) : (
        <div className="w-14 h-14 rounded-full bg-mint/15 text-mint flex items-center justify-center">
          <MonitorUp size={26} />
        </div>
      )}
      <div>
        <div className="text-regolith font-medium">You’re sharing your screen</div>
        <div className="text-dust text-[13px] mt-0.5">Everyone else sees it here. Your own copy stays small so it doesn’t film itself.</div>
      </div>
      <button
        onClick={(e) => {
          e.stopPropagation();
          setPreview((v) => !v);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        className="press h-8 px-3 rounded-full bg-night-4 text-regolith hover:bg-night-5 flex items-center gap-1.5 text-xs font-medium"
      >
        {preview ? <EyeOff size={14} /> : <Eye size={14} />}
        {preview ? 'Hide preview' : 'Show a small preview'}
      </button>
    </div>
  );
}

/**
 * While you share: what each friend really gets (measured on their side), not what you picked.
 * A friend who isn't watching (the stream is off their screen) drops off the list after a few seconds.
 */
function ViewerStats({ guildId }: { guildId: string | null }) {
  const seen = useVoice((s) => s.seen);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, []);
  const names = useStore((s) => Object.fromEntries(Object.keys(seen).map((id) => [id, displayName(s, id, guildId)])), jsonEq);
  const rows = Object.entries(seen).filter(([, v]) => now - v.at < 8000);
  return (
    <div onClick={(e) => e.stopPropagation()} className="absolute left-2 top-10 max-w-[calc(100%-1rem)] px-2.5 py-1.5 rounded-xl bg-night-0/75 text-[11px] tabular-nums text-regolith space-y-0.5">
      <div className="text-dust font-medium">What friends see</div>
      {rows.length ? (
        rows.map(([id, v]) => (
          <div key={id} className="truncate">
            <span className="text-snow">{names[id] ?? 'Someone'}</span> · {v.width}×{v.height} · {v.fps} fps · {(v.kbps / 1000).toFixed(1)} Mbps
          </div>
        ))
      ) : (
        <div className="text-dust">Nobody is watching it right now.</div>
      )}
    </div>
  );
}

/** Volume for the sound of someone's stream, apart from their voice. Click the speaker to mute it. */
function StreamVolume({ userId }: { userId: string }) {
  const volume = usePrefs((p) => p.streamVolumes[userId] ?? 1);
  const [before, setBefore] = useState(1);
  const muted = volume === 0;
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="absolute right-2 bottom-2 h-8 pl-1 pr-2.5 rounded-full bg-night-0/75 text-regolith flex items-center gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
    >
      <Tooltip label={muted ? 'Turn stream sound on' : 'Turn stream sound off'}>
        <button
          aria-label={muted ? 'Turn stream sound on' : 'Turn stream sound off'}
          className="w-7 h-7 rounded-full flex items-center justify-center hover:text-snow"
          onClick={() => {
            if (muted) setStreamVolume(userId, before || 1);
            else {
              setBefore(volume);
              setStreamVolume(userId, 0);
            }
          }}
        >
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
      </Tooltip>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(volume * 100)}
        style={rangeFill(volume * 100, 0, 100)}
        onChange={(e) => setStreamVolume(userId, Number(e.target.value) / 100)}
        className="w-20 accent-[var(--color-moon)]"
        aria-label="Stream volume"
      />
    </div>
  );
}

function TileView({ tile, guildId, focused, small, size, onClick }: { tile: Tile; guildId: string | null; focused: boolean; small?: boolean; size?: Size; onClick: () => void }) {
  const speaking = useVoice((s) => tile.kind === 'user' && !!s.speaking[tile.identity]);
  const user = useStore((s) => s.users[tile.identity]);
  const name = useStore((s) => displayName(s, tile.identity, guildId));
  const deaf = useStore((s) => !!s.voice[tile.identity]?.selfDeaf);
  // Their own mute button, not the mic track: push-to-talk users aren't "muted" between key presses.
  const muted = useStore((s) => !!s.voice[tile.identity]?.selfMute);
  const box = useRef<HTMLDivElement>(null);
  const accent = user?.accentColor != null ? '#' + user.accentColor.toString(16).padStart(6, '0') : idColor(tile.identity);
  const banner = bannerUrl(user, false);

  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const on = () => setIsFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const selfShare = tile.isLocal && tile.kind === 'screen';
  // Your own share shows live when it can't film itself (see shareLoopFree); otherwise a calm card.
  const loopFree = useVoice((s) => s.shareLoopFree);
  const selfCard = selfShare && !loopFree;
  const fullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = box.current;
    // No full screen for your own share when it would film itself: the hall of mirrors at full size.
    if (!el || !tile.track || selfCard) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };

  return (
    <div
      ref={box}
      onClick={onClick}
      onDoubleClick={fullscreen}
      {...personProps(tile.identity, guildId)}
      className={cn(
        'pop-in group relative rounded-card overflow-hidden cursor-pointer bg-night-3 select-none w-full h-full transition-shadow duration-200',
        speaking && 'shadow-[inset_0_0_0_3px_var(--color-mint),0_0_30px_-6px_color-mix(in_srgb,var(--color-mint)_55%,transparent)]',
      )}
      style={!tile.track ? { background: `linear-gradient(160deg, ${accent}33, var(--color-night-3) 70%)` } : undefined}
    >
      {tile.track && selfCard ? (
        <SelfShare track={tile.track} small={small} />
      ) : tile.track ? (
        <VideoView track={tile.track} mirror={tile.isLocal && tile.kind === 'user'} contain={tile.kind === 'screen'} />
      ) : tile.kind === 'screen' ? (
        <div className="absolute inset-0 flex items-center justify-center text-dust text-sm">Loading stream…</div>
      ) : (
        <>
          {banner && !small ? <img src={banner} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm" /> : null}
          {small ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Avatar user={user} userId={tile.identity} size={44} speaking={speaking} animate={speaking} />
            </div>
          ) : (
            // Camera off: their circle in the middle with the name under it, sized to the tile.
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-3">
              <PersonCircle tile={tile} user={user} speaking={speaking} muted={muted} deaf={deaf} size={size ? avatarFor(size) : focused ? 112 : 76} />
              <span className={cn('max-w-full truncate font-medium text-regolith', size && Math.min(size.w, size.h) < 150 ? 'text-[13px]' : 'text-[15px]')}>{name}</span>
            </div>
          )}
        </>
      )}
      <div
        className={cn(
          'absolute left-2 bottom-2 max-w-[calc(100%-1rem)] flex items-center gap-1.5 px-2 h-7 rounded-full glass text-sm',
          // the camera-off view already shows the name and badge
          !tile.track && tile.kind === 'user' && !small && 'hidden',
        )}
      >
        {tile.kind === 'screen' ? <span className="px-1.5 rounded bg-rose text-snow text-[10px] font-semibold leading-4">Live</span> : null}
        <span className="truncate">{tile.kind === 'screen' ? `${name}’s screen` : name}</span>
        {tile.kind === 'user' && deaf ? (
          <HeadphoneOff size={14} className="text-rose shrink-0" />
        ) : tile.kind === 'user' && muted ? (
          <MicOff size={14} className="text-rose shrink-0" />
        ) : null}
      </div>
      {tile.track && tile.kind === 'screen' && !tile.isLocal && tile.hasSound && !small ? <StreamVolume userId={tile.identity} /> : null}
      {tile.track && tile.kind === 'screen' && !small ? <StreamStats track={tile.track} isLocal={tile.isLocal} always={selfShare} /> : null}
      {selfShare && tile.track && !small ? <ViewerStats guildId={guildId} /> : null}
      {selfCard ? null : tile.track && tile.kind === 'screen' && !small ? (
        // Streams always show a clear button (double-click works too). Esc leaves full screen.
        <button
          onClick={fullscreen}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label={isFull ? 'Exit full screen' : 'Full screen'}
          className="absolute top-2 right-2 h-8 px-2.5 rounded-full bg-night-0/75 text-regolith hover:text-snow hover:bg-night-0/90 flex items-center gap-1.5 text-xs font-medium"
        >
          {isFull ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          <span className="max-sm:hidden">{isFull ? 'Exit full screen' : 'Full screen'}</span>
        </button>
      ) : tile.track && !small ? (
        <button
          onClick={fullscreen}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label="Full screen"
          className="absolute top-2 right-2 w-8 h-8 rounded-md bg-night-0/70 text-regolith flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Maximize2 size={16} />
        </button>
      ) : null}
    </div>
  );
}

type Size = { w: number; h: number };

/** How big someone's circle is on a camera-off tile. */
function avatarFor(size: Size): number {
  return Math.round(Math.max(40, Math.min(128, Math.min(size.w, size.h - 34) * 0.42)));
}

/** A person's circle with a red badge when they muted or deafened. */
function PersonCircle({ tile, user, speaking, muted, deaf, size }: { tile: Tile; user: any; speaking: boolean; muted: boolean; deaf: boolean; size: number }) {
  const badge = Math.round(Math.min(32, Math.max(18, size * 0.34)));
  return (
    <span className="relative inline-flex shrink-0 rounded-full">
      <Avatar user={user} userId={tile.identity} size={size} speaking={speaking} animate={speaking} />
      {deaf || muted ? (
        <span
          className="absolute -right-1 -bottom-1 rounded-full bg-night-0 text-rose flex items-center justify-center ring-2 ring-night-3"
          style={{ width: badge, height: badge }}
          aria-label={deaf ? 'Deafened' : 'Muted'}
        >
          {deaf ? <HeadphoneOff size={Math.round(badge * 0.55)} /> : <MicOff size={Math.round(badge * 0.55)} />}
        </span>
      ) : null}
    </span>
  );
}

/** The size of an element, kept up to date. */
function useSize(ref: React.RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/**
 * Columns and tile size that fill a box best for n tiles. Tiles keep a shape between minA and maxA
 * (width / height), so they're never a thin strip and never one giant slab.
 */
export function fitGrid(n: number, box: Size, gap: number, minA: number, maxA: number, maxW = Infinity): { cols: number; w: number; h: number } {
  let best = { cols: 1, w: 0, h: 0 };
  if (!n || box.w <= 0 || box.h <= 0) return best;
  let bestArea = -1;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (box.w - gap * (cols - 1)) / cols;
    let h = (box.h - gap * (rows - 1)) / rows;
    if (w <= 0 || h <= 0) continue;
    if (w / h > maxA) w = h * maxA;
    if (w / h < minA) h = w / minA;
    w = Math.min(w, maxW);
    if (w / h < minA) h = w / minA;
    // fewer empty spots wins a close call, so 4 people make 2 x 2 rather than 3 + 1
    const area = w * h * n * (1 - ((cols * rows - n) / (cols * rows)) * 0.2);
    if (area > bestArea) {
      bestArea = area;
      best = { cols, w: Math.floor(w), h: Math.floor(h) };
    }
  }
  return best;
}

/** Tiles laid out to fill the box, centered, with the last row centered too. */
function FitGrid<T extends { key: string }>({
  items,
  gap,
  minA,
  maxA,
  maxW,
  className,
  render,
}: {
  items: T[];
  gap: number;
  minA: number;
  maxA: number;
  maxW?: number;
  className?: string;
  render: (item: T, size: Size) => React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(box);
  const g = fitGrid(items.length, size, gap, minA, maxA, maxW);
  return (
    // Measured from an absolutely placed box, so the tiles never stretch the page they're measured in.
    <div className={cn('relative min-h-0 min-w-0', className)}>
      <div ref={box} className="absolute inset-0 flex items-center justify-center">
        {g.w > 0 ? (
          <div className="flex flex-wrap justify-center content-center" style={{ gap, width: g.cols * g.w + (g.cols - 1) * gap }}>
            {items.map((it) => (
              <div key={it.key} className="relative shrink-0" style={{ width: g.w, height: g.h }}>
                {render(it, { w: g.w, h: g.h })}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Someone as a circle (their camera inside it when it's on), like the halos on home. */
function CircleView({ tile, guildId, d, onClick }: { tile: Tile; guildId: string | null; d: number; onClick: () => void }) {
  const speaking = useVoice((s) => !!s.speaking[tile.identity]);
  const user = useStore((s) => s.users[tile.identity]);
  const name = useStore((s) => displayName(s, tile.identity, guildId));
  const deaf = useStore((s) => !!s.voice[tile.identity]?.selfDeaf);
  const muted = useStore((s) => !!s.voice[tile.identity]?.selfMute);
  const accent = user?.accentColor != null ? '#' + user.accentColor.toString(16).padStart(6, '0') : idColor(tile.identity);
  const badge = Math.max(16, Math.round(d * 0.28));
  const disc = (
      <span className="relative shrink-0" style={{ width: d, height: d }}>
        {/* soft light behind each person, in their own color; mint while they talk */}
        <span
          aria-hidden
          className="absolute -inset-[18%] rounded-full transition-opacity duration-300 pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${speaking ? 'color-mix(in srgb, var(--color-mint) 35%, transparent)' : accent + '2e'}, transparent)` }}
        />
        <span
          className={cn(
            'absolute inset-0 rounded-full overflow-hidden bg-night-3 ring-1 ring-white/10 transition-shadow duration-200',
            speaking && 'shadow-[0_0_0_3px_var(--color-mint),0_0_34px_-4px_color-mix(in_srgb,var(--color-mint)_60%,transparent)]',
          )}
          style={!tile.track ? { background: `linear-gradient(160deg, ${accent}40, var(--color-night-3) 75%)` } : undefined}
        >
          {tile.track ? (
            <VideoView track={tile.track} mirror={tile.isLocal} />
          ) : (
            <Avatar user={user} userId={tile.identity} size={d} animate={speaking} />
          )}
        </span>
        {deaf || muted ? (
          <span
            className="absolute rounded-full bg-night-0 text-rose flex items-center justify-center ring-2 ring-night-2"
            style={{ width: badge, height: badge, right: d * 0.06, bottom: d * 0.06 }}
            aria-label={deaf ? 'Deafened' : 'Muted'}
          >
            {deaf ? <HeadphoneOff size={Math.round(badge * 0.55)} /> : <MicOff size={Math.round(badge * 0.55)} />}
          </span>
        ) : null}
      </span>
  );
  return (
    <button
      onClick={onClick}
      {...personProps(tile.identity, guildId)}
      className="pop-in group absolute inset-0 flex flex-col items-center justify-center gap-2.5 select-none"
      aria-label={name}
    >
      {disc}
      <span className={cn('max-w-full truncate px-1 font-medium', speaking ? 'text-snow' : 'text-regolith', d < 110 ? 'text-[13px]' : 'text-[15px]')}>{name}</span>
    </button>
  );
}

function CircleButton({ label, onClick, active, danger, children }: { label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; active?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip label={label}>
      <button
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          'press w-12 h-12 rounded-full flex items-center justify-center',
          danger ? 'bg-rose text-snow hover:bg-rose-lo' : active ? 'bg-regolith text-ink' : 'bg-night-4 text-regolith hover:bg-night-5',
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

export function VoiceControls() {
  const v = useVoice((s) => ({ mute: s.selfMute, deaf: s.selfDeaf, camera: s.camera, screen: s.screen }), (a, b) => a.mute === b.mute && a.deaf === b.deaf && a.camera === b.camera && a.screen === b.screen);
  const [share, setShare] = useState<DOMRect | null>(null);
  const [watchMenu, setWatchMenu] = useState<DOMRect | null>(null);
  const watchOn = useWatch((s) => !!s.session);
  return (
    <div className="flex justify-center py-3">
     <div className="slide-up flex items-center justify-center gap-2.5 p-2 rounded-full glass shadow-xl">
      <CircleButton label={v.camera ? 'Turn off camera' : 'Turn on camera'} active={v.camera} onClick={() => void toggleCamera()}>
        {v.camera ? <Video size={21} /> : <VideoOff size={21} />}
      </CircleButton>
      <CircleButton
        label={v.screen ? 'Stop sharing' : 'Share your screen'}
        active={v.screen}
        onClick={(e) => (v.screen ? void stopScreenShare() : setShare(e.currentTarget.getBoundingClientRect()))}
      >
        {v.screen ? <MonitorOff size={21} /> : <MonitorUp size={21} />}
      </CircleButton>
      {desktopWatch() && !watchOn ? (
        <CircleButton label="Watch together" onClick={(e) => setWatchMenu(e.currentTarget.getBoundingClientRect())}>
          <Clapperboard size={21} />
        </CircleButton>
      ) : null}
      <CircleButton label={v.mute ? 'Unmute' : 'Mute'} active={v.mute} onClick={() => void toggleMute()}>
        {v.mute ? <MicOff size={21} className="text-rose" /> : <Mic size={21} />}
      </CircleButton>
      <CircleButton label={v.deaf ? 'Undeafen' : 'Deafen'} active={v.deaf} onClick={() => void toggleDeafen()}>
        {v.deaf ? <HeadphoneOff size={21} className="text-rose" /> : <Headphones size={21} />}
      </CircleButton>
      <CircleButton label="Disconnect" danger onClick={leaveVoice}>
        <PhoneOff size={21} />
      </CircleButton>
      {share ? <ScreenShareMenu anchor={share} onClose={() => setShare(null)} /> : null}
      {watchMenu ? <WatchMenu anchor={watchMenu} onClose={() => setWatchMenu(null)} /> : null}
     </div>
    </div>
  );
}

/**
 * Who talks, for the spotlight: someone has to keep talking for 1.5 s before they take the big
 * spot, so a cough or a laugh doesn't make it jump. You never take it from a friend.
 */
function useSpeaker(tiles: Tile[]): string | null {
  const speaking = useVoice((s) => s.speaking);
  const [speaker, setSpeaker] = useState<string | null>(null);
  const latest = useRef(speaking);
  latest.current = speaking;
  const keys = tiles.filter((t) => t.kind === 'user' && !t.isLocal).map((t) => t.key);
  const talker = keys.find((k) => speaking[k] && k !== speaker) ?? null;
  useEffect(() => {
    if (!talker) return;
    const id = window.setTimeout(() => {
      if (latest.current[talker]) setSpeaker(talker);
    }, 1500);
    return () => window.clearTimeout(id);
  }, [talker]);
  return speaker && keys.includes(speaker) ? speaker : null;
}

function Chip({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className="press h-8 px-3 rounded-full bg-night-0/75 text-regolith hover:text-snow hover:bg-night-0/90 flex items-center gap-1.5 text-xs font-medium whitespace-nowrap backdrop-blur-sm"
    >
      {children}
    </button>
  );
}

/** The video stage for whatever room you're connected to: one picture big, everyone else as circles over it. */
export function VoiceStage({ guildId, compact }: { guildId: string | null; compact?: boolean }) {
  const tiles = useTiles();
  const speaker = useSpeaker(tiles);
  const [pin, setPin] = useState<string | null>(null);
  const watching = useVoice((s) => s.watching);
  const names = useStore((s) => Object.fromEntries(tiles.map((t) => [t.key, displayName(s, t.identity, guildId)])), jsonEq);

  // A stream always takes the big spot: someone else's wins over your own, and a new one takes over
  // when it starts (that also lets go of a pin).
  const remoteScreens = tiles.filter((t) => t.kind === 'screen' && !t.isLocal).map((t) => t.key);
  const localScreen = tiles.find((t) => t.kind === 'screen' && t.isLocal)?.key ?? null;
  const screen = remoteScreens[remoteScreens.length - 1] ?? localScreen;
  const [lastScreen, setLastScreen] = useState<string | null>(null);
  useEffect(() => {
    if (screen !== lastScreen) {
      setLastScreen(screen);
      if (screen) setPin(null);
    }
  }, [screen, lastScreen]);
  // A stream that ended can't be watched any more.
  useEffect(() => {
    if (watching && !tiles.some((t) => t.kind === 'screen' && !t.isLocal && t.identity === watching)) watchStream(null);
  }, [tiles, watching]);
  // Leaving the room page stops watching (its sound with it).
  useEffect(() => () => watchStream(null), []);

  const people = tiles.filter((t) => t.kind === 'user');
  const remote = people.filter((t) => !t.isLocal);
  const autoKey = screen ?? speaker ?? remote.find((t) => t.track)?.key ?? remote[0]?.key ?? people[0]?.key ?? null;
  const pinned = pin && tiles.some((t) => t.key === pin) ? pin : null;
  const main = tiles.find((t) => t.key === (pinned ?? autoKey)) ?? tiles[0];
  const rest = main ? tiles.filter((t) => t.key !== main.key) : [];
  // the person to show when you swap away from a stream
  const personKey = speaker ?? remote[0]?.key ?? people[0]?.key ?? null;
  const watched = !!main && main.kind === 'screen' && !main.isLocal && main.identity === watching;

  const pick = (key: string) => setPin((p) => (p === key || (!p && key === autoKey) ? null : key));

  // Watching something together takes the big spot (like a stream); "Show the call" swaps back.
  const watchOn = useWatch((s) => !!s.session);
  const watchId = useWatch((s) => s.session?.startedAt ?? null);
  const [showCall, setShowCall] = useState(false);
  useEffect(() => setShowCall(false), [watchId]);
  const watchBig = watchOn && (!showCall || !rest.length);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-night-0 sky">
      <div className={cn('flex-1 min-h-0 p-3 md:p-4', compact && 'p-2 md:p-2')}>
        {watchBig ? (
          <div className="h-full flex flex-col gap-2">
            <div className="flex-1 min-h-0">
              <WatchView guildId={guildId} />
            </div>
            <div className="shrink-0 flex items-center justify-center gap-2 min-w-0">
              <Scroller axis="x" className="min-w-0">
                <div className="w-max flex items-start" style={{ gap: 2 }}>
                  {tiles.map((t) =>
                    t.kind === 'screen' ? (
                      <ScreenThumb key={t.key} tile={t} guildId={guildId} w={66} h={42} onClick={() => (setShowCall(true), setPin(t.key))} />
                    ) : (
                      <div key={t.key} className="relative shrink-0" style={{ width: 40 + 22, height: 40 + 32 }}>
                        <CircleView tile={t} guildId={guildId} d={40} onClick={() => (setShowCall(true), setPin(t.key))} />
                      </div>
                    ),
                  )}
                </div>
              </Scroller>
              {rest.length ? (
                <Chip onClick={() => setShowCall(true)}>
                  <Users size={14} /> Show the call
                </Chip>
              ) : null}
            </div>
          </div>
        ) : !main ? null : !rest.length ? (
          // Alone: one calm tile in the middle.
          <FitGrid
            className="h-full"
            items={[main]}
            gap={0}
            minA={0.8}
            maxA={16 / 9}
            maxW={1040}
            render={(t, sz) => <TileView tile={t} guildId={guildId} focused size={sz} onClick={() => {}} />}
          />
        ) : (
          <Spotlight
            main={main}
            rest={rest}
            watched={watched}
            guildId={guildId}
            compact={compact}
            onPick={pick}
            chips={
              <>
                {watchOn ? (
                  <Chip onClick={() => (setShowCall(false), setPin(null))}>
                    <Clapperboard size={14} /> Back to watching
                  </Chip>
                ) : null}
                {pinned ? (
                  <Chip onClick={() => setPin(null)}>
                    <PinOff size={14} /> Unpin
                  </Chip>
                ) : null}
                {screen && main.key !== screen ? (
                  <Chip onClick={() => setPin(null)}>
                    <MonitorUp size={14} /> Back to the screen
                  </Chip>
                ) : screen && main.key === screen && personKey ? (
                  <Chip onClick={() => setPin(personKey)}>
                    <Users size={14} /> Show {names[personKey] ?? 'people'}
                  </Chip>
                ) : null}
                {watched ? (
                  <Chip onClick={() => watchStream(null)}>
                    <X size={14} /> Stop watching
                  </Chip>
                ) : null}
              </>
            }
          />
        )}
      </div>
      <VoiceControls />
    </div>
  );
}

/**
 * Someone's stream before you click it: a blurred, dimmed glimpse (drawn small, so only the small
 * copy of the stream is fetched) and a clear button to watch it.
 */
function ScreenPreview({ tile, guildId, size }: { tile: Tile; guildId: string | null; size: Size }) {
  const name = useStore((s) => displayName(s, tile.identity, guildId));
  // the picture is laid out at 320 x 180 and scaled up, so the stream sends its small copy
  const scale = Math.max(size.w / 320, size.h / 180);
  return (
    <div
      onClick={() => watchStream(tile.identity)}
      className="pop-in group absolute inset-0 rounded-card overflow-hidden bg-night-3 cursor-pointer select-none"
      role="button"
      aria-label={`Watch ${name}’s screen`}
    >
      {tile.track ? (
        <div
          aria-hidden
          className="absolute left-1/2 top-1/2 pointer-events-none"
          style={{ width: 320, height: 180, transform: `translate(-50%, -50%) scale(${scale})`, filter: 'blur(3px) brightness(0.42) saturate(0.85)' }}
        >
          <VideoView track={tile.track} />
        </div>
      ) : null}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
        <span className="w-14 h-14 rounded-full bg-night-0/60 ring-1 ring-white/15 text-snow flex items-center justify-center">
          <MonitorUp size={26} />
        </span>
        <div className="text-snow text-[15px] font-medium [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]">{name} is sharing their screen</div>
        <span className="btn-moon press h-10 px-5 rounded-full text-[14px] font-semibold flex items-center gap-2 transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none">
          <Eye size={17} /> Watch {name}’s screen
        </span>
      </div>
      <div className="absolute left-2 bottom-2 flex items-center gap-1.5 px-2 h-7 rounded-full glass text-sm">
        <span className="px-1.5 rounded bg-rose text-snow text-[10px] font-semibold leading-4">Live</span>
        <span className="truncate">{name}’s screen</span>
      </div>
    </div>
  );
}

/** A scroller that fades out at an end when there's more to see that way. */
function Scroller({ axis, className, style, children }: { axis: 'x' | 'y'; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const a = axis === 'x' ? el.scrollLeft > 2 : el.scrollTop > 2;
      const b = axis === 'x' ? el.scrollLeft + el.clientWidth < el.scrollWidth - 2 : el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      const v = axis === 'x' ? (a ? 'l' : '') + (b ? 'r' : '') : (a ? 't' : '') + (b ? 'b' : '');
      const key = axis === 'x' ? 'fade' : 'vfade';
      if (v) el.dataset[key] = v;
      else delete el.dataset[key];
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
      mo.disconnect();
    };
  }, [axis]);
  return (
    <div ref={ref} className={cn('scroll-thin', axis === 'x' ? 'overflow-x-auto overflow-y-hidden' : 'overflow-y-auto overflow-x-hidden', className)} style={style}>
      {children}
    </div>
  );
}

/** A small picture of a stream, for the column or row next to the big one. */
function ScreenThumb({ tile, guildId, w, h, onClick }: { tile: Tile; guildId: string | null; w: number; h: number; onClick: () => void }) {
  return (
    <div className="relative shrink-0" style={{ width: w, height: h }}>
      <TileView tile={tile} guildId={guildId} focused={false} small onClick={onClick} />
    </div>
  );
}

/** A small round picture (the phone's "6 people" pill): their camera or their picture, mint ring while talking. */
function MiniCircle({ tile, d, guildId }: { tile: Tile; d: number; guildId: string | null }) {
  const speaking = useVoice((s) => tile.kind === 'user' && !!s.speaking[tile.identity]);
  const user = useStore((s) => s.users[tile.identity]);
  const name = useStore((s) => displayName(s, tile.identity, guildId));
  return (
    <span
      title={tile.kind === 'screen' ? `${name}’s screen` : name}
      className={cn(
        'relative shrink-0 rounded-full overflow-hidden bg-night-3 ring-2 transition-[width,height,box-shadow] duration-300',
        speaking ? 'ring-mint shadow-[0_0_18px_-2px_color-mix(in_srgb,var(--color-mint)_60%,transparent)] z-10' : 'ring-night-1',
      )}
      style={{ width: d, height: d }}
    >
      {tile.kind === 'screen' ? (
        <span className="absolute inset-0 flex items-center justify-center bg-rose text-snow">
          <MonitorUp size={Math.round(d * 0.45)} />
        </span>
      ) : tile.track ? (
        <VideoView track={tile.track} mirror={tile.isLocal} />
      ) : (
        <Avatar user={user} userId={tile.identity} size={d} />
      )}
    </span>
  );
}

/** Folded while you watch a stream: one tiny dot per person (mint, softly pulsing, while they talk). */
function Dot({ tile }: { tile: Tile }) {
  const speaking = useVoice((s) => tile.kind === 'user' && !!s.speaking[tile.identity]);
  const accent = useStore((s) => s.users[tile.identity]?.accentColor);
  const color = tile.kind === 'screen' ? 'var(--color-rose)' : speaking ? 'var(--color-mint)' : accent != null ? '#' + accent.toString(16).padStart(6, '0') : idColor(tile.identity);
  return <span className={cn('block rounded-full transition-transform duration-200', speaking && 'scale-125 motion-safe:animate-pulse')} style={{ width: 8, height: 8, background: color }} />;
}

function Spotlight({
  main,
  rest,
  watched,
  guildId,
  compact,
  onPick,
  chips,
}: {
  main: Tile;
  rest: Tile[];
  watched: boolean;
  guildId: string | null;
  compact?: boolean;
  onPick: (key: string) => void;
  chips: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(box);
  const wide = size.w > size.h * 1.15;
  const screenBig = main.kind === 'screen';
  const preview = screenBig && !main.isLocal && !watched;
  const people = [main, ...rest].filter((t) => t.kind === 'user').length;

  // Not watching a stream: the circles float over the picture and slide aside when the mouse rests.
  const [awake, setAwake] = useState(true);
  const idle = useRef<number | undefined>(undefined);
  const wake = () => {
    setAwake(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setAwake(false), 3500);
  };
  useEffect(() => {
    wake();
    return () => window.clearTimeout(idle.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Watching a stream: the circles fold to a slim edge of dots (a small pill on phones) and open
  // only on hover or a tap, never because someone talks.
  const [open, setOpen] = useState(false);
  const fold = useRef<number | undefined>(undefined);
  const openNow = () => {
    window.clearTimeout(fold.current);
    setOpen(true);
  };
  const foldSoon = (ms: number) => {
    window.clearTimeout(fold.current);
    fold.current = window.setTimeout(() => setOpen(false), ms);
  };
  useEffect(() => {
    setOpen(false);
    return () => window.clearTimeout(fold.current);
  }, [watched]);
  // phones: a tap outside folds them
  const tray = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || wide) return;
    const away = (e: PointerEvent) => {
      if (!tray.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, wide]);

  const big = (
    <div className="relative flex-1 min-h-0 min-w-0">
      <FitGrid
        className="h-full w-full"
        items={[main]}
        gap={0}
        minA={0.1}
        maxA={100}
        render={(t, sz) => (
          // keyed, so a new speaker fades in instead of the picture jumping
          <div key={t.key + (preview ? ':preview' : '')} className="absolute inset-0 fade-in" style={{ animationDuration: '350ms' }}>
            {preview ? <ScreenPreview tile={t} guildId={guildId} size={sz} /> : <TileView tile={t} guildId={guildId} focused size={sz} onClick={() => onPick(t.key)} />}
          </div>
        )}
      />
      <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10 empty:hidden">{chips}</div>
    </div>
  );

  const circle = (t: Tile, dd: number) =>
    t.kind === 'screen' ? (
      <ScreenThumb key={t.key} tile={t} guildId={guildId} w={Math.round(dd * 1.5)} h={Math.round(dd * 0.95)} onClick={() => onPick(t.key)} />
    ) : (
      <div key={t.key} className="relative shrink-0" style={{ width: dd + 22, height: dd + 32 }}>
        <CircleView tile={t} guildId={guildId} d={dd} onClick={() => onPick(t.key)} />
      </div>
    );
  const frost = 'bg-night-1/60 backdrop-blur-md ring-1 ring-white/10 shadow-pop';
  // over a stream, stay clear of its sound slider in the bottom right
  const tall = screenBig ? 'max-h-[calc(100%-112px)]' : 'max-h-[calc(100%-24px)]';
  const column = (
    <div className={cn('flex rounded-[28px]', frost, tall)}>
      <Scroller axis="y" className="max-h-full py-3 px-1.5">
        <div className="flex flex-col items-center gap-1">{rest.map((t) => circle(t, compact ? 48 : 68))}</div>
      </Scroller>
    </div>
  );
  const row = (
    <div className={cn('max-w-full rounded-[26px] pb-1', frost)}>
      <Scroller axis="x" className="max-w-full">
        <div className="w-max flex items-start px-2 pt-2" style={{ gap: 4 }}>
          {rest.map((t) => circle(t, compact ? 44 : 52))}
        </div>
      </Scroller>
    </div>
  );
  const ease = 'transition-[opacity,transform] duration-200 ease-[var(--ease-glide)] motion-reduce:transition-none';

  let others: React.ReactNode;
  if (watched && wide) {
    others = (
      <div className={cn('absolute right-2 top-1/2 -translate-y-1/2 z-10 flex justify-end pointer-events-none', tall)}>
        {/* folded: a slim edge of dots, one per person (a dot pulses while they talk) */}
        <button
          onMouseEnter={openNow}
          onFocus={openNow}
          onMouseLeave={() => foldSoon(600)}
          aria-label={`Show everyone (${people} people)`}
          aria-expanded={open}
          className={cn(
            'absolute right-0 top-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 px-1.5 py-2.5 rounded-full max-h-full overflow-hidden origin-right',
            frost,
            ease,
            open ? 'opacity-0 scale-75 pointer-events-none' : 'opacity-100 scale-100 pointer-events-auto',
          )}
        >
          {rest.map((t) => (
            <Dot key={t.key} tile={t} />
          ))}
        </button>
        {/* open: the usual frosted column, grown out of the dots */}
        <div
          onMouseEnter={openNow}
          onMouseLeave={() => foldSoon(600)}
          className={cn('relative flex max-h-full origin-right', ease, open ? 'opacity-100 scale-100 translate-x-0 pointer-events-auto' : 'opacity-0 scale-[0.6] translate-x-3 pointer-events-none')}
          aria-hidden={!open}
        >
          {column}
        </div>
      </div>
    );
  } else if (watched) {
    // phones: a small "6 people" pill in the corner; a tap opens the row for 3 seconds
    others = (
      <div ref={tray} className="absolute left-0 right-0 bottom-14 z-10 flex justify-end px-2 pointer-events-none">
        <button
          onClick={() => {
            openNow();
            foldSoon(3000);
          }}
          className={cn(
            'absolute right-2 bottom-0 h-9 pl-1 pr-3 rounded-full flex items-center gap-2 text-[13px] text-regolith origin-bottom-right',
            frost,
            ease,
            open ? 'opacity-0 scale-75 pointer-events-none' : 'opacity-100 scale-100 pointer-events-auto',
          )}
        >
          <span className="flex -space-x-2">
            {rest
              .filter((t) => t.kind === 'user')
              .slice(0, 3)
              .map((t) => (
                <MiniCircle key={t.key} tile={t} d={26} guildId={guildId} />
              ))}
          </span>
          {people} people
        </button>
        <div
          onPointerDown={() => foldSoon(3000)}
          className={cn('max-w-full origin-bottom-right', ease, open ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-75 pointer-events-none')}
          aria-hidden={!open}
        >
          {row}
        </div>
      </div>
    );
  } else if (wide) {
    others = (
      <div
        className={cn(
          'absolute right-3 top-1/2 -translate-y-1/2 z-10 flex transition-[transform,opacity] duration-500 ease-[var(--ease-glide)] motion-reduce:transition-none',
          tall,
          !awake && 'translate-x-[calc(100%-14px)] opacity-60',
        )}
        onMouseEnter={wake}
        onMouseMove={wake}
      >
        {column}
      </div>
    );
  } else {
    others = <div className={cn('absolute left-0 right-0 z-10 flex justify-center px-2', screenBig ? 'bottom-14' : 'bottom-2')}>{row}</div>;
  }

  return (
    // Placed absolutely so a long row of people scrolls instead of stretching the page.
    <div className="relative h-full min-w-0 overflow-hidden rounded-card" onMouseMove={watched ? undefined : wake}>
      <div ref={box} className="absolute inset-0 flex flex-col">
        {big}
        {others}
      </div>
    </div>
  );
}
