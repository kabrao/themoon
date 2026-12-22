import { useEffect, useState, useSyncExternalStore } from 'react';
import { cn, initials } from '../lib/format';
import { moonIllumination, moonPhase, moonPhaseName } from '../lib/moon';
import { moonImage } from '../lib/sky';
import { moonPhoto, moonPhotoNow } from '../lib/moonPhoto';
import { usePrefs } from '../lib/prefs';
import { useStore } from '../lib/store';
import type { Guild, PresenceStatus, PublicUser } from '../lib/types';
import { sigStyle, signatureHue } from '../lib/signature';
import { avatarUrl, guildIconUrl } from '../lib/urls';

const STATUS_LABEL: Record<PresenceStatus, string> = { online: 'Online', idle: 'Away', dnd: 'Do not disturb', offline: 'Offline' };
export const statusLabel = (s: PresenceStatus) => STATUS_LABEL[s];

export function StatusDot({ status, size = 10, cutout = 'var(--color-night-1)', className, inset = 0 }: { status: PresenceStatus; size?: number; cutout?: string; className?: string; inset?: number }) {
  const b = Math.min(4, Math.max(2, Math.round(size * 0.28)));
  const total = size + b * 2;
  return (
    <span
      aria-label={STATUS_LABEL[status]}
      className={cn('absolute rounded-full flex items-center justify-center', className)}
      style={{ width: total, height: total, background: cutout, right: -b + Math.round(size * 0.05 + inset), bottom: -b + Math.round(size * 0.05 + inset) }}
    >
      <svg width={size} height={size} viewBox="0 0 10 10" aria-hidden>
        {status === 'online' && <circle cx="5" cy="5" r="5" fill="var(--color-mint)" />}
        {status === 'idle' && (
          <path d="M6.6 0.3A5 5 0 1 0 9.7 6.6 4 4 0 0 1 6.6 0.3Z" fill="var(--color-amber)" />
        )}
        {status === 'dnd' && (
          <>
            <circle cx="5" cy="5" r="5" fill="var(--color-rose)" />
            <rect x="2.2" y="4.1" width="5.6" height="1.8" rx="0.9" fill={cutout} />
          </>
        )}
        {status === 'offline' && <circle cx="5" cy="5" r="3.6" fill="none" stroke="var(--color-shade)" strokeWidth="2.6" />}
      </svg>
    </span>
  );
}

// When the device asks for less motion, moving pictures stay still until you point at that one picture.
const reduceQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
function subscribeReduce(cb: () => void) {
  reduceQuery?.addEventListener('change', cb);
  return () => reduceQuery?.removeEventListener('change', cb);
}
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduce, () => !!reduceQuery?.matches, () => false);
}

export function Avatar({
  user,
  userId,
  size = 40,
  status,
  animate,
  speaking,
  cutout,
  className,
}: {
  user?: Pick<PublicUser, 'id' | 'avatar' | 'avatarAnimated' | 'username' | 'displayName'> | null;
  userId?: string | null;
  size?: number;
  /** show a presence dot (true = look it up) */
  status?: PresenceStatus | boolean;
  /** animate GIF avatars (default: on hover) */
  animate?: boolean;
  speaking?: boolean;
  cutout?: string;
  className?: string;
}) {
  const fromStore = useStore((s) => (userId ? s.users[userId] : undefined));
  const presence = useStore((s) => (status === true && (user?.id ?? userId) ? (s.presences[(user?.id ?? userId)!] ?? 'offline') : undefined));
  const always = usePrefs((p) => p.animateAlways);
  const [hover, setHover] = useState(false);
  const u = user ?? fromStore ?? null;
  const id = u?.id ?? userId ?? '0';
  const name = u?.displayName || u?.username || '?';
  // a picture that fails to load (e.g. on the logged-out invite page) falls back to the initial
  const [bad, setBad] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const url = avatarUrl(u, reduce ? hover : (animate ?? (always || hover)));
  const src = url && url !== bad ? url : null;
  const dot = typeof status === 'string' ? status : presence;
  // on a big picture the dot stays a small dot, sitting on the circle's edge
  const dotSize = Math.max(8, Math.round(size <= 60 ? size * 0.27 : 16 + (size - 60) * 0.06));
  return (
    <span
      className={cn('relative inline-block shrink-0 rounded-full', speaking && 'speaking', className)}
      style={{ width: size, height: size }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {src ? (
        <img src={src} alt="" draggable={false} className="w-full h-full rounded-full object-cover bg-night-3" loading="lazy" onError={() => setBad(src)} />
      ) : (
        <span
          className="w-full h-full rounded-full flex items-center justify-center font-semibold text-snow select-none [text-shadow:0_1px_2px_rgb(0_0_0/0.25)]"
          style={{ background: avatarGradient(id), fontSize: Math.max(10, size * 0.42) }}
          aria-hidden
        >
          {(Array.from(initials(name))[0] ?? '?').toUpperCase()}
        </span>
      )}
      {dot ? <StatusDot status={dot} size={dotSize} inset={size <= 60 ? 0 : size * 0.146 - dotSize / 2} cutout={cutout} /> : null}
    </span>
  );
}

export function GuildIcon({ guild, size = 48, className, animate }: { guild: Pick<Guild, 'id' | 'name' | 'icon' | 'iconAnimated'>; size?: number; className?: string; animate?: boolean }) {
  const [hover, setHover] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const url = guildIconUrl(guild, reduce ? hover : (animate ?? hover));
  const src = url && url !== bad ? url : null;
  // tiny badges get one letter on the space's own color; two letters there read like a word
  const small = size < 28;
  const label = small ? (Array.from(guild.name.trim())[0] ?? '?').toUpperCase() : initials(guild.name);
  return (
    <span
      className={cn('relative inline-flex items-center justify-center shrink-0 rounded-full overflow-hidden text-snow', className)}
      style={sigStyle(guild.id, src ? { width: size, height: size } : { width: size, height: size, background: avatarGradient(guild.id) })}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {src ? (
        <img src={src} alt="" draggable={false} className="w-full h-full object-cover" onError={() => setBad(src)} />
      ) : (
        <span className="font-semibold select-none" style={{ fontSize: small ? Math.max(10, size * 0.55) : Math.max(11, size * (label.length > 2 ? 0.28 : 0.34)) }}>
          {label}
        </span>
      )}
    </span>
  );
}

/** A picture-less avatar: two tones of the person's (or space's) own hue, lit from the top left. */
export function avatarGradient(id: string): string {
  let h = signatureHue(id);
  // yellow-green hues turn muddy olive when darkened, so nudge them toward a cleaner teal
  if (h > 70 && h < 130) h += 55;
  return `linear-gradient(145deg, oklch(0.76 0.13 ${h}), oklch(0.58 0.16 ${(h + 35) % 360}))`;
}

/** Tonight's moon. The app's mark. */
/**
 * Tonight's real moon: shaded, with its seas and craters, lit from the side the sun is on. It's
 * drawn once per size and phase (lib/sky.ts) and kept. `glow` adds a soft moonlight around it.
 */
export function MoonMark({ size = 40, glow = false, phase }: { size?: number | string; glow?: boolean; craters?: boolean; phase?: number }) {
  const p = phase ?? moonPhase();
  const illum = moonIllumination(p);
  const px = typeof size === 'number' ? size : 280;
  const S = Math.round(Math.min(640, px * Math.min(2, window.devicePixelRatio || 1)));
  // the real moon from NASA's maps once they've loaded; the drawn one stands in for the first moment
  const [src, setSrc] = useState(() => moonPhotoNow(S, p) ?? moonImage(S, p));
  useEffect(() => {
    let live = true;
    void moonPhoto(S, p).then((url) => live && url && setSrc(url));
    return () => {
      live = false;
    };
  }, [S, p]);
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt={`${moonPhaseName(p)}, ${Math.round(illum * 100)}% lit`}
      draggable={false}
      className={cn('moon-mark select-none', glow && 'is-glowing')}
      style={{ width: size, height: size }}
    />
  );
}
