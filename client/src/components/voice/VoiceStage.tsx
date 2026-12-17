import { useEffect, useMemo, useRef, useState } from 'react';
import { Track, type Participant, type VideoTrack } from 'livekit-client';
import { Headphones, HeadphoneOff, LayoutGrid, Maximize2, Mic, Minimize2, MicOff, MonitorOff, MonitorUp, PhoneOff, Video, VideoOff } from 'lucide-react';
import { cn } from '../../lib/format';
import { displayName, useStore } from '../../lib/store';
import { openProfile } from '../../lib/ui';
import { bannerUrl, idColor } from '../../lib/urls';
import { getRoom, leaveVoice, stopScreenShare, toggleCamera, toggleDeafen, toggleMute, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { Tooltip } from '../ui';
import { ScreenShareMenu } from './ScreenShareMenu';

export interface Tile {
  key: string;
  kind: 'user' | 'screen';
  identity: string;
  isLocal: boolean;
  track: VideoTrack | null;
  micMuted: boolean;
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
    if (ss) tiles.push({ key: `${p.identity}:screen`, kind: 'screen', identity: p.identity, isLocal: p.isLocal, track: (ss.track as VideoTrack) ?? null, micMuted: false });
  }
  return tiles;
}

export function useTiles(): Tile[] {
  const version = useVoice((s) => s.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => buildTiles(), [version]);
}

/** Is anyone in your call sharing their screen right now? */
export function useAnyScreen(): boolean {
  return useTiles().some((t) => t.kind === 'screen');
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

/** Live numbers for a stream (size, frames per second, bitrate), so "it looks bad" can be pinned down. */
function StreamStats({ track, isLocal }: { track: VideoTrack; isLocal: boolean }) {
  const [text, setText] = useState('');
  useEffect(() => {
    let prev: { frames: number; bytes: number; at: number } | null = null;
    let alive = true;
    const tick = async () => {
      try {
        let w = 0;
        let h = 0;
        let frames = 0;
        let bytes = 0;
        let limit = '';
        let codec = '';
        // Raw WebRTC stats: they also say which codec is used and, for your own stream, whether the
        // graphics card (hardware) or the CPU (software) encodes it.
        const pc: RTCRtpSender | RTCRtpReceiver | undefined = isLocal ? (track as any).sender : (track as any).receiver;
        const report = await pc?.getStats();
        if (!report) return;
        let top: any = null;
        report.forEach((s: any) => {
          if (s.type === (isLocal ? 'outbound-rtp' : 'inbound-rtp') && s.kind === 'video' && (!top || (s.frameWidth ?? 0) > (top.frameWidth ?? 0))) top = s;
        });
        if (!top) return;
        w = top.frameWidth ?? 0;
        h = top.frameHeight ?? 0;
        frames = (isLocal ? top.framesSent : top.framesDecoded) ?? 0;
        bytes = (isLocal ? top.bytesSent : top.bytesReceived) ?? 0;
        const mime = top.codecId ? (report.get(top.codecId) as any)?.mimeType : '';
        codec = typeof mime === 'string' ? mime.replace('video/', '') : '';
        if (isLocal) {
          limit = LIMIT_WORDS[top.qualityLimitationReason ?? ''] ?? '';
          if (top.powerEfficientEncoder === true) codec += ' (graphics card)';
          else if (top.powerEfficientEncoder === false) codec += ' (CPU)';
        }
        const now = performance.now();
        if (prev && alive && now > prev.at) {
          const secs = (now - prev.at) / 1000;
          const fps = Math.round((frames - prev.frames) / secs);
          const mbps = ((bytes - prev.bytes) * 8) / secs / 1e6;
          setText([`${w}×${h}`, `${fps} fps`, `${mbps.toFixed(1)} Mbps`, codec, limit].filter(Boolean).join(' · '));
        }
        prev = { frames, bytes, at: now };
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
    <div className="absolute left-2 top-2 max-w-[calc(100%-3.5rem)] truncate px-2 h-6 leading-6 rounded-full bg-night-0/70 text-regolith text-[11px] tabular-nums opacity-0 group-hover:opacity-100 transition-opacity">
      {text}
    </div>
  );
}

function TileView({ tile, guildId, focused, small, onClick }: { tile: Tile; guildId: string | null; focused: boolean; small?: boolean; onClick: () => void }) {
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
  const fullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = box.current;
    if (!el || !tile.track) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };

  return (
    <div
      ref={box}
      onClick={onClick}
      onDoubleClick={fullscreen}
      onContextMenu={(e) => {
        if (tile.isLocal) return;
        e.preventDefault();
        openProfile({ userId: tile.identity, guildId, rect: new DOMRect(e.clientX, e.clientY, 0, 0), side: 'right' });
      }}
      className={cn(
        'pop-in group relative rounded-card overflow-hidden cursor-pointer bg-night-3 select-none w-full h-full transition-shadow duration-200',
        speaking && 'shadow-[inset_0_0_0_3px_var(--color-mint),0_0_30px_-6px_rgb(94_211_162/0.5)]',
      )}
      style={!tile.track ? { background: `linear-gradient(160deg, ${accent}33, var(--color-night-3) 70%)` } : undefined}
    >
      {tile.track ? (
        <VideoView track={tile.track} mirror={tile.isLocal && tile.kind === 'user'} contain={tile.kind === 'screen'} />
      ) : tile.kind === 'screen' ? (
        <div className="absolute inset-0 flex items-center justify-center text-dust text-sm">Loading stream…</div>
      ) : (
        <>
          {banner && !small ? <img src={banner} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm" /> : null}
          <div className="absolute inset-0 flex items-center justify-center">
            <Avatar user={user} userId={tile.identity} size={small ? 44 : focused ? 112 : 76} speaking={speaking} animate={speaking} />
          </div>
        </>
      )}
      <div className="absolute left-2 bottom-2 max-w-[calc(100%-1rem)] flex items-center gap-1.5 px-2 h-7 rounded-full glass text-sm">
        {tile.kind === 'screen' ? <span className="px-1.5 rounded bg-rose text-snow text-[10px] font-semibold leading-4">Live</span> : null}
        <span className="truncate">{tile.kind === 'screen' ? `${name}’s screen` : name}</span>
        {tile.kind === 'user' && deaf ? (
          <HeadphoneOff size={14} className="text-rose shrink-0" />
        ) : tile.kind === 'user' && muted ? (
          <MicOff size={14} className="text-rose shrink-0" />
        ) : null}
      </div>
      {tile.track && tile.kind === 'screen' && !small ? <StreamStats track={tile.track} isLocal={tile.isLocal} /> : null}
      {tile.track && tile.kind === 'screen' && !small ? (
        // Streams always show a clear button (double-click works too). Esc leaves full screen.
        <button
          onClick={fullscreen}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label={isFull ? 'Exit full screen' : 'Full screen'}
          className="absolute top-2 right-2 h-8 px-2.5 rounded-full bg-night-0/75 text-regolith hover:text-snow hover:bg-night-0/90 flex items-center gap-1.5 text-xs font-medium"
        >
          {isFull ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          {isFull ? 'Exit full screen' : 'Full screen'}
        </button>
      ) : tile.track && !small ? (
        <button
          onClick={fullscreen}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label="Full screen"
          className="absolute top-2 right-2 w-8 h-8 rounded-md bg-night-0/70 text-regolith flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100"
        >
          <Maximize2 size={16} />
        </button>
      ) : null}
    </div>
  );
}

function gridCols(n: number, wide: boolean): number {
  if (n <= 1) return 1;
  if (n <= 2) return wide ? 2 : 1;
  if (n <= 4) return 2;
  if (n <= 9) return 3;
  return 4;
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
     </div>
    </div>
  );
}

/** The video grid for whatever room you're connected to. */
export function VoiceStage({ guildId, compact }: { guildId: string | null; compact?: boolean }) {
  const tiles = useTiles();
  const [focus, setFocus] = useState<string | null>(null);
  const [auto, setAuto] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWide(el.clientWidth > el.clientHeight * 1.2));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // While anyone streams, the stream is big and people sit in a small row under it (Discord style).
  // Someone else's stream wins over your own; a new stream takes the stage when it starts.
  const [grid, setGrid] = useState(false);
  const remoteScreens = tiles.filter((t) => t.kind === 'screen' && !t.isLocal).map((t) => t.key);
  const localScreen = tiles.find((t) => t.kind === 'screen' && t.isLocal)?.key ?? null;
  const newest = remoteScreens[remoteScreens.length - 1] ?? localScreen;
  useEffect(() => {
    if (newest && newest !== auto) {
      setAuto(newest);
      setFocus(newest);
      setGrid(false);
    }
  }, [newest, auto]);

  const chosen = focus ? tiles.find((t) => t.key === focus) : null;
  const focused = grid ? null : (chosen ?? (newest ? tiles.find((t) => t.key === newest) : null) ?? null);
  const others = focused ? tiles.filter((t) => t.key !== focused.key) : tiles;
  const anyScreen = !!newest;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-night-0 sky">
      <div ref={wrap} className={cn('flex-1 min-h-0 p-3', compact && 'p-2')}>
        {focused ? (
          <div className="h-full flex flex-col gap-2">
            <div className="relative flex-1 min-h-0">
              <TileView
                tile={focused}
                guildId={guildId}
                focused
                // Clicking a stream shouldn't shrink it by accident; use "Show everyone" for that.
                onClick={() => {
                  if (focused.kind === 'user') {
                    setFocus(null);
                    if (anyScreen) setGrid(true);
                  }
                }}
              />
              {others.length ? (
                <button
                  onClick={() => setGrid(true)}
                  className="absolute top-2 left-1/2 -translate-x-1/2 h-8 px-3 rounded-full bg-night-0/75 text-regolith hover:text-snow hover:bg-night-0/90 flex items-center gap-1.5 text-xs font-medium"
                >
                  <LayoutGrid size={14} /> Show everyone
                </button>
              ) : null}
            </div>
            {others.length ? (
              <div className={cn('shrink-0 flex justify-center gap-2 overflow-x-auto scroll-thin', compact ? 'h-16' : 'h-24')}>
                {others.map((t) => (
                  <div key={t.key} className="h-full aspect-video shrink-0">
                    <TileView
                      tile={t}
                      guildId={guildId}
                      focused={false}
                      small
                      onClick={() => {
                        setFocus(t.key);
                        setGrid(false);
                      }}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div
            className="h-full grid gap-2 content-center"
            style={{ gridTemplateColumns: `repeat(${gridCols(tiles.length, wide)}, minmax(0, 1fr))`, gridAutoRows: tiles.length <= 2 && !wide ? '1fr' : undefined }}
          >
            {tiles.map((t) => (
              <div key={t.key} className={cn('min-h-0', tiles.length > 2 || wide ? 'aspect-video' : '')} style={{ maxHeight: '100%' }}>
                <TileView
                  tile={t}
                  guildId={guildId}
                  focused={false}
                  small={compact && tiles.length > 4}
                  onClick={() => {
                    setFocus(t.key);
                    setGrid(false);
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
      <VoiceControls />
    </div>
  );
}
