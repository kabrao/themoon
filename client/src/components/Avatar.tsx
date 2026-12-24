import { useEffect, useState, useSyncExternalStore } from 'react';
import { cn, initials } from '../lib/format';
import { moonIllumination, moonPhase, moonPhaseName } from '../lib/moon';
import { moonImage } from '../lib/sky';
import { moonPhoto, moonPhotoNow, type MoonLook } from '../lib/moonPhoto';
import { usePrefs } from '../lib/prefs';
import { useTheme } from '../lib/theme';
import { useStore } from '../lib/store';
import type { Guild, PresenceStatus, PublicUser } from '../lib/types';
import { sigStyle, signatureHue } from '../lib/signature';
import { avatarUrl, guildIconUrl } from '../lib/urls';

const STATUS_LABEL: Record<PresenceStatus, string> = { online: 'Online', idle: 'Away', dnd: 'Do not disturb', offline: 'Offline' };
export const statusLabel = (s: PresenceStatus) => STATUS_LABEL[s];

export function StatusDot({ status, size = 10, cutout = 'var(--color-night-1)', className }: { status: PresenceStatus; size?: number; cutout?: string; className?: string }) {
  const b = Math.max(2, Math.round(size * 0.28));
  const total = size + b * 2;
  return (
    <span
      aria-label={STATUS_LABEL[status]}
      className={cn('absolute rounded-full flex items-center justify-center', className)}
      style={{ width: total, height: total, background: cutout, right: -b + Math.round(size * 0.05), bottom: -b + Math.round(size * 0.05) }}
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
      {dot ? <StatusDot status={dot} size={Math.max(8, Math.round(size * 0.27))} cutout={cutout} /> : null}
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

/** The drawn moon's colour in each theme, for the moment before the real one is ready. */
const STAND_IN: Record<MoonLook, [number, number, number]> = { night: [228, 231, 238], luxe: [236, 214, 170], simple: [170, 186, 218], 'simple-dark': [178, 196, 232], blackhole: [236, 204, 160], orbit: [214, 232, 226], moonhouse: [226, 200, 220], almanac: [150, 166, 154] };

/**
 * The app's mark. Tonight's real moon: shaded, with its seas and craters, lit from the side the sun is on. It's
 * drawn once per size and phase and kept. Each theme has its own (LOOKS in
 * lib/moonPhoto.ts); `look` shows another theme's. `glow` adds a soft moonlight around it.
 * In Moon landing you're on the moon, so there the mark is the Earth.
 */
export function MoonMark({ look, ...rest }: MarkProps & { look?: MoonLook | 'earth' }) {
  const mine = useTheme().moon;
  const kind = look ?? mine;
  if (kind === 'earth')
    return (
      <img
        src="/themes/earth.webp"
        width={rest.size ?? 40}
        height={rest.size ?? 40}
        alt="The Earth"
        draggable={false}
        className={cn('moon-mark select-none', rest.glow && 'is-glowing')}
        style={{ width: rest.size ?? 40, height: 'auto', aspectRatio: 1 }}
      />
    );
  return <Moon kind={kind} {...rest} />;
}

type MarkProps = { size?: number | string; glow?: boolean; craters?: boolean; phase?: number };

function Moon({ size = 40, glow = false, phase, kind }: MarkProps & { kind: MoonLook }) {
  const p = phase ?? moonPhase();
  const illum = moonIllumination(p);
  const px = typeof size === 'number' ? size : 160;
  const S = Math.round(Math.min(640, px * Math.min(2, window.devicePixelRatio || 1)));
  // the real moon from NASA's maps once they've loaded; the drawn one stands in for the first moment
  const [src, setSrc] = useState(() => moonPhotoNow(S, p, kind) ?? moonImage(S, p, STAND_IN[kind]));
  useEffect(() => {
    let live = true;
    void moonPhoto(S, p, kind).then((url) => live && url && setSrc(url));
    return () => {
      live = false;
    };
  }, [S, p, kind]);
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt={`${moonPhaseName(p)}, ${Math.round(illum * 100)}% lit`}
      draggable={false}
      className={cn('moon-mark select-none', glow && 'is-glowing')}
      // the height follows the width, so a narrower parent shrinks the moon instead of squashing it
      style={{ width: size, height: 'auto', aspectRatio: 1 }}
    />
  );
}
