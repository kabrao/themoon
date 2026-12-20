import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, Copy, ImagePlus, Monitor, Plus, Search, Shield, Smartphone, Smile } from 'lucide-react';
import { del, errorMessage, get, patch, post, upload } from '../../lib/api';
import { cn, colorHex, formatBytes, formatStamp, hexToInt, rangeFill } from '../../lib/format';
import { activitySupport, setSharing, useMyActivity } from '../../lib/activity';
import { requestNotificationPermission } from '../../lib/notify';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { loggedOut, logout } from '../../lib/session';
import { jsonEq, useStore } from '../../lib/store';
import type { PublicUser, RecentPicture, SelfUser, SessionInfo } from '../../lib/types';
import { Limits } from '../../lib/types';
import { closeModal, copyText, openProfile, toast, toastError } from '../../lib/ui';
import { avatarUrl } from '../../lib/urls';
import { canSendH264, normalizeScreen, restartMic, SCREEN_FPS, SCREEN_SIZES, switchDevice, type ScreenFps, type ScreenSize } from '../../voice/voice';
import { screenNeeds } from '../voice/ScreenShareMenu';
import { Avatar } from '../Avatar';
import { ActivityCard } from '../profile/ActivityBits';
import { PictureFramer } from './PictureFramer';
import { ProfileCard, type ProfilePart } from '../profile/ProfilePopout';
import { EmojiPicker } from '../pickers/EmojiPicker';
import { Button, Field, Input, Popover, Select, SwitchRow, Textarea } from '../ui';
import { Card, RangeField, SectionTitle, SettingsShell, SubTitle, SWATCHES } from './SettingsShell';
import { MotionSettings, SoundSettings, ThemePicker } from './LookAndSound';
import { AppUpdates } from './AppUpdates';
import { MicFinder, MicTest } from './MicTools';
import { TwoStepSettings } from './TwoStepSettings';

export function UserSettings({ section }: { section?: string }) {
  const me = useStore((s) => s.me);
  const [active, setActive] = useState(section ?? 'account');
  const [frameOnOpen, setFrameOnOpen] = useState(false);
  if (!me) return null;
  const groups = [
    {
      title: 'Your account',
      items: [
        { key: 'account', label: 'My account' },
        { key: 'profile', label: 'Profile' },
        { key: 'security', label: 'Two-step login' },
        { key: 'devices', label: 'Devices' },
        { key: 'blocked', label: 'Blocked people' },
      ],
    },
    {
      title: 'App',
      items: [
        { key: 'voice', label: 'Voice & video' },
        { key: 'notifications', label: 'Notifications' },
        { key: 'playing', label: 'What you play' },
        { key: 'appearance', label: 'Look, sound and updates' },
      ],
    },
    ...(me.isAdmin ? [{ title: 'Admin', items: [{ key: 'admin', label: 'Admin' }] }] : []),
    { items: [{ key: 'logout', label: 'Log out', onClick: () => void logout().then(closeModal) }] },
  ];
  return (
    <SettingsShell groups={groups} active={active} onSelect={setActive} onClose={closeModal}>
      {active === 'account' ? (
        <Account
          me={me}
          onPicture={() => {
            setFrameOnOpen(true);
            setActive('profile');
          }}
        />
      ) : null}
      {active === 'profile' ? <ProfileEditor me={me} frameOnOpen={frameOnOpen} onFramed={() => setFrameOnOpen(false)} /> : null}
      {active === 'security' ? <TwoStepSettings /> : null}
      {active === 'devices' ? <Devices /> : null}
      {active === 'blocked' ? <BlockedPeople /> : null}
      {active === 'voice' ? <VoiceSettings /> : null}
      {active === 'notifications' ? <NotificationSettings /> : null}
      {active === 'playing' ? <PlayingSettings /> : null}
      {active === 'appearance' ? <Appearance /> : null}
      {active === 'admin' && me.isAdmin ? <Admin /> : null}
    </SettingsShell>
  );
}

// ------------------------------------------------------------------ account

function Account({ me, onPicture }: { me: SelfUser; onPicture: () => void }) {
  const [username, setUsername] = useState(me.username);
  const [pw1, setPw1] = useState('');
  const [uMsg, setUMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pMsg, setPMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState<'u' | 'p' | null>(null);

  const saveUsername = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('u');
    setUMsg(null);
    try {
      await patch('/users/@me/account', { username, password: pw1 });
      setUMsg({ ok: true, t: 'Username changed.' });
      setPw1('');
    } catch (err) {
      setUMsg({ ok: false, t: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };
  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== confirm) {
      setPMsg({ ok: false, t: 'The new passwords don’t match.' });
      return;
    }
    setBusy('p');
    setPMsg(null);
    try {
      await post('/users/@me/password', { currentPassword: cur, newPassword: next });
      setPMsg({ ok: true, t: 'Password changed. Other devices were logged out.' });
      setCur('');
      setNext('');
      setConfirm('');
    } catch (err) {
      setPMsg({ ok: false, t: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <SectionTitle>My account</SectionTitle>
      <Card className="flex items-center gap-4">
        <button className="edit-spot relative rounded-full" onClick={onPicture} aria-label="Change your picture">
          <Avatar user={me} size={72} animate />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="edit-pill">Change</span>
          </span>
        </button>
        <div className="min-w-0">
          <div className="text-xl font-semibold truncate">{me.displayName || me.username}</div>
          <div className="text-dust">@{me.username}</div>
          {me.isAdmin ? <div className="text-xs text-moon mt-1 flex items-center gap-1"><Shield size={12} /> Admin</div> : null}
        </div>
      </Card>
      <StorageMeter />

      <h3 className="text-base font-semibold mt-10 mb-3">Username</h3>
      <form onSubmit={saveUsername} className="space-y-3 max-w-md">
        <Field label="New username" hint="Lowercase letters, numbers, _ and . only.">
          <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))} maxLength={Limits.USERNAME_MAX} autoCapitalize="none" />
        </Field>
        <Field label="Your password">
          <Input type="password" value={pw1} onChange={(e) => setPw1(e.target.value)} autoComplete="current-password" />
        </Field>
        {uMsg ? <p className={cn('text-sm', uMsg.ok ? 'text-mint' : 'text-rose')}>{uMsg.t}</p> : null}
        <Button type="submit" loading={busy === 'u'} disabled={username === me.username || !pw1}>
          Change username
        </Button>
      </form>

      <h3 className="text-base font-semibold mt-10 mb-3">Password</h3>
      <form onSubmit={savePassword} className="space-y-3 max-w-md">
        <Field label="Current password">
          <Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
        </Field>
        <Field label="New password" hint={`At least ${Limits.PASSWORD_MIN} characters.`}>
          <Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={Limits.PASSWORD_MIN} />
        </Field>
        <Field label="New password again">
          <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </Field>
        {pMsg ? <p className={cn('text-sm', pMsg.ok ? 'text-mint' : 'text-rose')}>{pMsg.t}</p> : null}
        <Button type="submit" loading={busy === 'p'} disabled={!cur || !next}>
          Change password
        </Button>
      </form>

      <DeleteAccount me={me} />
    </>
  );
}

/** Deleting your account for good. Asks for the password (and a code with two-step login on). */
function DeleteAccount({ me }: { me: SelfUser }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post('/users/@me/delete', { password: pw, ...(me.mfaEnabled ? { code } : {}) });
      closeModal();
      loggedOut();
      toast('Your account was deleted.');
    } catch (error) {
      setErr(errorMessage(error));
      setBusy(false);
    }
  };
  return (
    <div className="mt-12 pt-6 border-t border-white/5">
      <h3 className="text-base font-semibold mb-2">Delete my account</h3>
      <p className="text-sm text-dust max-w-[68ch]">
        This removes your account, your messages and your files for good, and takes you out of every space and group. It can’t be undone. If you own a space, give it to someone else or delete it first.
      </p>
      {!open ? (
        <Button variant="danger" className="mt-4" onClick={() => setOpen(true)}>
          Delete my account
        </Button>
      ) : (
        <form onSubmit={submit} className="space-y-3 mt-4 max-w-md">
          <Field label="Your password">
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus />
          </Field>
          {me.mfaEnabled ? (
            <Field label="Code from your authenticator app">
              <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" />
            </Field>
          ) : null}
          {err ? <p className="text-sm text-rose">{err}</p> : null}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Keep my account
            </Button>
            <Button type="submit" variant="danger" loading={busy} disabled={!pw || (me.mfaEnabled && !code)}>
              Delete forever
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ blocked people

function BlockedPeople() {
  const people = useStore((s) => Object.keys(s.blocked).map((id) => s.users[id]).filter(Boolean) as PublicUser[], jsonEq);
  return (
    <>
      <SectionTitle sub="People you block can’t message you, call you or send you friend requests, and their messages are hidden for you. They aren’t told. Block someone from their profile.">
        Blocked people
      </SectionTitle>
      {people.length ? (
        <Card flush className="divide-y divide-[var(--line)]">
          {people.map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar user={u} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate">{u.displayName || u.username}</div>
                <div className="text-xs text-shade truncate">@{u.username}</div>
              </div>
              <Button variant="secondary" size="sm" onClick={() => del(`/users/@me/blocks/${u.id}`).catch(toastError)}>
                Unblock
              </Button>
            </div>
          ))}
        </Card>
      ) : (
        <p className="text-sm text-shade">You haven’t blocked anyone.</p>
      )}
    </>
  );
}

/** How much of your upload space you've used. */
function StorageMeter() {
  const [usage, setUsage] = useState<{ used: number; limit: number | null } | null>(null);
  useEffect(() => {
    get<{ used: number; limit: number | null }>('/users/@me/storage').then(setUsage).catch(() => setUsage(null));
  }, []);
  if (!usage) return null;
  const pct = usage.limit ? Math.min(1, usage.used / usage.limit) : 0;
  return (
    <Card className="mt-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">Storage</span>
        <span className="text-sm text-dust tabular-nums">
          {usage.used === 0
            ? usage.limit
              ? `Nothing uploaded yet, ${formatBytes(usage.limit)} free`
              : 'Nothing uploaded yet'
            : `${formatBytes(usage.used)} ${usage.limit ? `of ${formatBytes(usage.limit)} used` : 'used, no limit'}`}
        </span>
      </div>
      {usage.limit ? (
        <>
          <div className="h-2 rounded-full bg-night-0 mt-3 overflow-hidden">
            <div
              className={cn('h-full rounded-full transition-[width] duration-700 ease-[var(--ease-glide)]', pct > 0.9 ? 'bg-rose' : pct > 0.7 ? 'bg-amber' : 'bg-moon')}
              style={{ width: `${Math.max(pct * 100, usage.used ? 1.5 : 0)}%` }}
            />
          </div>
          <p className="text-xs text-shade mt-2">
            Files you send count toward this. Deleting your old messages with attachments frees up space.
          </p>
        </>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------ profile

function ImagePicker({ label, hint, current, onOpen, onRemove, gif }: { label: string; hint?: string; current: string | null; onOpen: (start?: 'gif') => void; onRemove: () => void; gif?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div>
      <div className="text-[13px] font-medium text-dust mb-1.5">{label}</div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => onOpen()}>
            <ImagePlus size={15} /> {current ? 'Change' : 'Upload'}
          </Button>
          {gif ? (
            <Button variant="secondary" size="sm" onClick={() => onOpen('gif')}>
              <Search size={15} /> Find a GIF
            </Button>
          ) : null}
          {current && !confirming ? (
            <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
              Remove
            </Button>
          ) : null}
        </div>
        {confirming ? (
          <span className="flex items-center gap-3 text-xs text-dust">
            Remove it?
            <button
              className="text-rose hover:underline"
              onClick={() => {
                setConfirming(false);
                onRemove();
              }}
            >
              Remove
            </button>
            <button className="text-dust hover:text-regolith" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <span className="text-xs text-shade">{hint}</span>
        )}
      </div>
    </div>
  );
}

const PRONOUNS = ['he/him', 'she/her', 'they/them', 'any'];
type Saving = 'idle' | 'saving' | 'saved' | 'error';
type ThemeId = 'night' | 'luxe' | 'simple';

/** Up to 3 calm colors taken from a picture: the most common hues, skipping near-greys. */
async function colorsFrom(url: string): Promise<number[]> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = cv.height = 40;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, 40, 40);
  const d = ctx.getImageData(0, 0, 40, 40).data;
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 28 || max < 40) continue; // greys and near-black say nothing about the picture
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const o = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    o.n++; o.r += r; o.g += g; o.b += b;
    buckets.set(key, o);
  }
  const top = [...buckets.values()].sort((a, b) => b.n - a.n);
  const out: number[] = [];
  for (const o of top) {
    const c = [o.r / o.n, o.g / o.n, o.b / o.n].map(Math.round) as [number, number, number];
    if (out.some((x) => Math.abs(((x >> 16) & 255) - c[0]) + Math.abs(((x >> 8) & 255) - c[1]) + Math.abs((x & 255) - c[2]) < 90)) continue;
    out.push((c[0] << 16) | (c[1] << 8) | c[2]);
    if (out.length === 3) break;
  }
  return out;
}

function RecentRow({ kind, current, onUse }: { kind: 'avatar' | 'banner'; current: string | null; onUse: (key: string) => void }) {
  const [items, setItems] = useState<RecentPicture[]>([]);
  useEffect(() => {
    get<RecentPicture[]>(`/users/@me/${kind}/recent`).then(setItems).catch(() => setItems([]));
  }, [kind, current]);
  if (!items.length) return null;
  return (
    <div className="mt-2.5 flex items-center gap-2">
      <span className="text-xs text-shade mr-1">Recent</span>
      {items.map((p) => (
        <button
          key={p.key}
          onClick={() => onUse(p.key)}
          title="Use this again"
          aria-label={`Use the ${kind === 'avatar' ? 'picture' : 'banner'} from ${formatStamp(p.createdAt)} again`}
          className={cn('press overflow-hidden ring-1 ring-[var(--line)] hover:ring-[rgb(var(--accent-rgb)/0.6)] bg-night-3 shrink-0', kind === 'avatar' ? 'w-8 h-8 rounded-full' : 'w-[60px] h-6 rounded-md')}
        >
          <img src={`/files/${p.key}${p.animated ? '_s' : ''}.webp`} alt="" className="w-full h-full object-cover" />
        </button>
      ))}
    </div>
  );
}

function ProfileEditor({ me, frameOnOpen, onFramed }: { me: SelfUser; frameOnOpen?: boolean; onFramed?: () => void }) {
  const [displayName, setDisplayName] = useState(me.displayName ?? '');
  const [pronouns, setPronouns] = useState(me.pronouns);
  const [bio, setBio] = useState(me.bio);
  const [accent, setAccent] = useState<number | null>(me.accentColor);
  const [hoverAccent, setHoverAccent] = useState<number | null | undefined>(undefined);
  const [custom, setCustom] = useState(me.customStatus);
  const [saving, setSaving] = useState<Saving>('idle');
  const [framing, setFraming] = useState<{ kind: 'avatar' | 'banner'; start?: 'gif' | 'camera'; file?: File } | null>(frameOnOpen ? { kind: 'avatar' } : null);
  const [undo, setUndo] = useState<{ kind: 'avatar' | 'banner'; key: string; what: string } | null>(null);
  const [emoji, setEmoji] = useState<DOMRect | null>(null);
  const [theme, setTheme] = useState<ThemeId | null>(null);
  const [fromPicture, setFromPicture] = useState<number[]>([]);
  const [dropping, setDropping] = useState(false);
  const gifs = useStore((s) => !!s.config?.gifProvider);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    pronouns: useRef<HTMLInputElement>(null),
    status: useRef<HTMLInputElement>(null),
    bio: useRef<HTMLTextAreaElement>(null),
  };

  useEffect(() => {
    if (frameOnOpen) onFramed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // colors that go with your picture
  useEffect(() => {
    const url = avatarUrl(me, false);
    if (!url) return setFromPicture([]);
    colorsFrom(url).then(setFromPicture).catch(() => setFromPicture([]));
  }, [me.avatar]); // eslint-disable-line react-hooks/exhaustive-deps

  // the undo offer fades after a while
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 12_000);
    return () => clearTimeout(t);
  }, [undo]);

  // Everything saves by itself a moment after you stop typing: no "Save changes" to forget.
  const body = useMemo(() => ({ displayName: displayName.trim() || null, pronouns: pronouns.trim(), bio, accentColor: accent, customStatus: custom.trim() }), [displayName, pronouns, bio, accent, custom]);
  const changed = body.displayName !== (me.displayName || null) || body.pronouns !== me.pronouns || body.bio !== me.bio || body.accentColor !== me.accentColor || body.customStatus !== me.customStatus;
  // Saves go out one after another (never two at once), only the newest answer sets the label,
  // and anything still waiting is sent when the editor closes.
  const pending = useRef<typeof body | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const seq = useRef(0);
  const send = (b: typeof body) => {
    pending.current = null;
    const n = ++seq.current;
    chain.current = chain.current
      .catch(() => {})
      .then(() => patch('/users/@me', b))
      .then(
        () => n === seq.current && setSaving('saved'),
        (err) => {
          if (n !== seq.current) return;
          setSaving('error');
          toastError(err);
        },
      );
  };
  useEffect(() => {
    if (!changed) {
      pending.current = null;
      setSaving((s) => (s === 'saving' ? 'idle' : s));
      return;
    }
    setSaving('saving');
    pending.current = body;
    const t = setTimeout(() => send(body), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body]);
  useEffect(() => {
    const flush = () => pending.current && send(pending.current);
    // a page that's closing or reloading cancels normal requests, so this one is sent with keepalive
    const leaving = () => {
      if (!pending.current) return;
      const b = pending.current;
      pending.current = null;
      void fetch('/api/users/@me', { method: 'PATCH', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).catch(() => {});
    };
    window.addEventListener('pagehide', leaving);
    return () => {
      window.removeEventListener('pagehide', leaving);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const preview: PublicUser = useMemo(
    () => ({ ...me, displayName: displayName || null, pronouns, bio, accentColor: hoverAccent !== undefined ? hoverAccent : accent, customStatus: custom }),
    [me, displayName, pronouns, bio, accent, hoverAccent, custom],
  );

  const remove = async (kind: 'avatar' | 'banner') => {
    const key = kind === 'avatar' ? me.avatar : me.banner;
    try {
      await del(`/users/@me/${kind}`);
      if (key) setUndo({ kind, key, what: kind === 'avatar' ? 'Picture removed.' : 'Banner removed.' });
    } catch (err) {
      toastError(err);
    }
  };
  const restore = async (kind: 'avatar' | 'banner', key: string, isUndo = false) => {
    const before = kind === 'avatar' ? me.avatar : me.banner;
    try {
      await post(`/users/@me/${kind}/restore`, { key });
      setUndo(before && !isUndo ? { kind, key: before, what: kind === 'avatar' ? 'Picture changed.' : 'Banner changed.' } : null);
    } catch (err) {
      toastError(err);
    }
  };

  const edit = (part: ProfilePart) => {
    if (part === 'avatar' || part === 'banner') return setFraming({ kind: part });
    const el = refs[part === 'name' ? 'name' : part].current;
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  };

  // the undo offer sits under the picture it's about, and is the only "done" message for it
  const undoBar = (kind: 'avatar' | 'banner') =>
    undo?.kind === kind ? (
      <div className="mt-2 flex items-center gap-3 rounded-control bg-night-3 px-3 py-2 text-sm">
        <span className="flex-1 text-dust">{undo.what}</span>
        <button className="text-regolith font-medium hover:underline" onClick={() => void restore(undo.kind, undo.key, true)}>
          Undo
        </button>
      </div>
    ) : null;

  const counter = (n: number, max: number) => <span className={cn('tabular-nums', n > max * 0.9 && 'text-amber')}>{n}/{max}</span>;

  return (
    <div
      className="relative"
      onDragOver={(e) => {
        if (!framing && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDropping(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropping(false);
      }}
      onDrop={(e) => {
        const f = e.dataTransfer.files?.[0];
        setDropping(false);
        if (!f || framing) return;
        e.preventDefault();
        setFraming({ kind: 'avatar', file: f });
      }}
    >
      {dropping ? (
        <div className="pointer-events-none absolute -inset-3 z-10 rounded-card border border-dashed border-[rgb(var(--accent-rgb)/0.6)] bg-night-0/70 backdrop-blur-[2px] flex items-center justify-center">
          <span className="text-[15px] text-regolith">Drop it to make it your picture</span>
        </div>
      ) : null}
      <div className="flex items-end justify-between gap-4">
        <SectionTitle sub="Click anything on your card to change it. Changes save by themselves.">Profile</SectionTitle>
        <span className="text-xs text-shade mb-5 min-w-[60px] text-right" aria-live="polite">
          {saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved' : saving === 'error' ? <span className="text-rose">Not saved</span> : null}
        </span>
      </div>
      <div className="flex flex-col lg:flex-row gap-8">
        <div className="flex-1 space-y-5 min-w-0">
          <Field label="Display name" hint={counter(displayName.length, Limits.DISPLAY_NAME_MAX)}>
            <Input ref={refs.name} value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={Limits.DISPLAY_NAME_MAX} placeholder={me.username} />
          </Field>
          <Field label="Pronouns" hint={counter(pronouns.length, Limits.PRONOUNS_MAX)}>
            <Input ref={refs.pronouns} value={pronouns} onChange={(e) => setPronouns(e.target.value)} maxLength={Limits.PRONOUNS_MAX} placeholder="Add your pronouns" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRONOUNS.map((p) => (
                <button
                  key={p}
                  onClick={() => setPronouns(pronouns === p ? '' : p)}
                  className={cn('h-7 px-2.5 rounded-full text-[12px] ring-1', pronouns === p ? 'ring-[rgb(var(--accent-rgb)/0.7)] text-regolith bg-white/[0.05]' : 'ring-[var(--line-strong)] text-dust hover:text-regolith')}
                >
                  {p}
                </button>
              ))}
            </div>
          </Field>
          <div>
            <ImagePicker label="Picture" hint={me.avatar ? undefined : 'Move and zoom it before it’s saved.'} current={me.avatar} gif={gifs} onOpen={(start) => setFraming({ kind: 'avatar', start })} onRemove={() => void remove('avatar')} />
            <RecentRow kind="avatar" current={me.avatar} onUse={(k) => void restore('avatar', k)} />
            {undoBar('avatar')}
          </div>
          <div>
            <ImagePicker label="Banner" hint={me.banner ? undefined : 'Wide pictures, or one of the night skies.'} current={me.banner} gif={gifs} onOpen={(start) => setFraming({ kind: 'banner', start })} onRemove={() => void remove('banner')} />
            <RecentRow kind="banner" current={me.banner} onUse={(k) => void restore('banner', k)} />
            {undoBar('banner')}
          </div>
          {framing ? (
            <PictureFramer
              kind={framing.kind}
              start={framing.start}
              initialFile={framing.file}
              endpoint={`/users/@me/${framing.kind}`}
              gifEndpoint={`/users/@me/${framing.kind}/gif`}
              name={me.displayName || me.username}
              ownerId={me.id}
              quiet={!!(framing.kind === 'avatar' ? me.avatar : me.banner)}
              onSaved={() => {
                const before = framing.kind === 'avatar' ? me.avatar : me.banner;
                if (before) setUndo({ kind: framing.kind, key: before, what: framing.kind === 'avatar' ? 'Picture changed.' : 'Banner changed.' });
              }}
              onClose={() => setFraming(null)}
            />
          ) : null}
          <div>
            <div className="text-[13px] font-medium text-dust mb-1.5">Profile color</div>
            <div className="flex flex-wrap gap-2 items-center" onMouseLeave={() => setHoverAccent(undefined)}>
              <button
                onClick={() => setAccent(null)}
                onMouseEnter={() => setHoverAccent(null)}
                className={cn('w-8 h-8 rounded-md border-2 text-[11px] text-dust', accent === null ? 'border-regolith' : 'border-night-5')}
                aria-label="Default color"
              >
                Auto
              </button>
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  onClick={() => setAccent(c)}
                  onMouseEnter={() => setHoverAccent(c)}
                  className={cn('w-8 h-8 rounded-md border-2 flex items-center justify-center', accent === c ? 'border-regolith' : 'border-transparent')}
                  style={{ background: colorHex(c) }}
                  aria-label={`Color ${colorHex(c)}`}
                >
                  {accent === c ? <Check size={14} className="text-ink" /> : null}
                </button>
              ))}
              <label
                className="w-8 h-8 rounded-md border-2 border-dashed border-night-6 overflow-hidden cursor-pointer relative flex items-center justify-center"
                style={accent !== null && !SWATCHES.includes(accent) && !fromPicture.includes(accent) ? { background: colorHex(accent) ?? undefined, borderStyle: 'solid', borderColor: 'var(--color-regolith)' } : undefined}
                title="Custom color"
              >
                {accent !== null && !SWATCHES.includes(accent) && !fromPicture.includes(accent) ? <Check size={14} className="text-ink" /> : <Plus size={14} className="text-shade" />}
                <input type="color" value={colorHex(accent) ?? '#f3ecd2'} onChange={(e) => setAccent(hexToInt(e.target.value))} className="absolute inset-0 opacity-0 cursor-pointer" aria-label="Custom color" />
              </label>
            </div>
            {fromPicture.length ? (
              <div className="mt-2.5 flex items-center gap-2" onMouseLeave={() => setHoverAccent(undefined)}>
                <span className="text-xs text-shade mr-1">From your picture</span>
                {fromPicture.map((c) => (
                  <button
                    key={c}
                    onClick={() => setAccent(c)}
                    onMouseEnter={() => setHoverAccent(c)}
                    className={cn('w-7 h-7 rounded-full border-2 flex items-center justify-center', accent === c ? 'border-regolith' : 'border-transparent')}
                    style={{ background: colorHex(c) }}
                    aria-label={`Color from your picture, ${colorHex(c)}`}
                  >
                    {accent === c ? <Check size={12} className="text-ink" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="text-xs text-shade mt-1.5">Point at a color to try it on your card. It shows when you don’t have a banner.</p>
          </div>
          <Field label="Custom status" hint={counter(custom.length, Limits.CUSTOM_STATUS_MAX)}>
            <div className="relative">
              <Input ref={refs.status} value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={Limits.CUSTOM_STATUS_MAX} placeholder="What’s happening?" className="pr-11" />
              <button
                aria-label="Add an emoji"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-shade hover:text-regolith hover:bg-white/[0.06]"
                onClick={(e) => setEmoji(e.currentTarget.getBoundingClientRect())}
              >
                <Smile size={17} />
              </button>
            </div>
            {emoji ? (
              <Popover anchor={emoji} onClose={() => setEmoji(null)} side="bottom" align="end">
                <EmojiPicker
                  guildId={null}
                  onPick={(e) => {
                    setEmoji(null);
                    if (/^<a?:\w+:\d+>$/.test(e)) return; // space emojis don't show outside their space
                    setCustom((c) => (c.startsWith(e) ? c : `${e} ${c}`.slice(0, Limits.CUSTOM_STATUS_MAX)).trimEnd());
                    refs.status.current?.focus();
                  }}
                />
              </Popover>
            ) : null}
          </Field>
          <Field label="About me" hint={<>{counter(bio.length, Limits.BIO_MAX)}. Markdown and emoji work here.</>}>
            <Textarea ref={refs.bio} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={Limits.BIO_MAX} rows={4} />
          </Field>
        </div>
        <div className="shrink-0 lg:sticky lg:top-6 self-start max-lg:order-first max-lg:self-stretch">
          <div className="flex items-center justify-between mb-2 gap-3">
            <span className="text-[13px] font-medium text-dust">Your card</span>
            <div className="flex rounded-full ring-1 ring-[var(--line-strong)] p-0.5 text-[12px]" role="tablist" aria-label="See your card in a theme">
              {([null, 'night', 'luxe', 'simple'] as const).map((t) => (
                <button
                  key={t ?? 'this'}
                  role="tab"
                  aria-selected={theme === t}
                  onClick={() => setTheme(t)}
                  className={cn('h-6 px-2.5 rounded-full', theme === t ? 'bg-white/[0.08] text-regolith' : 'text-shade hover:text-regolith')}
                >
                  {t === null ? 'Yours' : t === 'night' ? 'Night' : t === 'luxe' ? 'Luxury' : 'Simple'}
                </button>
              ))}
            </div>
          </div>
          <div data-theme={theme ?? undefined} className={cn('rounded-[22px] transition-colors', theme && 'bg-night-0 text-regolith p-3 -m-3')}>
            <ProfileCard userId={me.id} guildId={null} preview={preview} onEdit={edit} />
          </div>
          <button
            className="mt-3 text-[13px] text-dust hover:text-regolith"
            onClick={(e) => openProfile({ userId: me.id, guildId: null, rect: e.currentTarget.getBoundingClientRect(), side: 'left' })}
          >
            See how friends see you
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ devices

function Devices() {
  const [list, setList] = useState<SessionInfo[] | null>(null);
  const load = () => get<SessionInfo[]>('/users/@me/sessions').then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []);
  const label = (ua: string) => {
    const mobile = /Mobile|Android|iPhone|iPad/i.test(ua);
    const browser = /Electron/i.test(ua) ? 'Desktop app' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
    return { mobile, text: os ? `${browser} on ${os}` : browser };
  };
  const [clearing, setClearing] = useState(false);
  const others = list?.filter((s) => !s.current) ?? [];
  const logOutOthers = async () => {
    setClearing(true);
    try {
      for (const s of others) await del(`/users/@me/sessions/${s.id}`);
      toast('Logged out of your other devices', 'success');
    } catch (err) {
      toastError(err);
    } finally {
      setClearing(false);
      void load();
    }
  };
  return (
    <>
      <SectionTitle sub="Everywhere you’re logged in. Log out anything you don’t recognize.">Devices</SectionTitle>
      {others.length > 1 ? (
        <Button variant="secondary" size="sm" className="mb-4" loading={clearing} onClick={() => void logOutOthers()}>
          Log out of all other devices
        </Button>
      ) : null}
      <Card flush className="divide-y divide-[var(--line)]">
        {list?.map((s) => {
          const l = label(s.userAgent);
          return (
            <div key={s.id} className="flex items-center gap-4 px-4 py-3">
              {l.mobile ? <Smartphone className="text-dust" /> : <Monitor className="text-dust" />}
              <div className="flex-1 min-w-0">
                <div className="font-medium">
                  {l.text} {s.current ? <span className="text-xs text-mint ml-1">This device</span> : null}
                </div>
                <div className="text-xs text-shade truncate">
                  Last active {formatStamp(s.lastUsedAt)}
                  {s.ip ? `, IP ${s.ip}` : ''}
                </div>
              </div>
              {!s.current ? (
                <Button variant="ghost" size="sm" onClick={() => del(`/users/@me/sessions/${s.id}`).then(load).catch(toastError)}>
                  Log out
                </Button>
              ) : null}
            </div>
          );
        })}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ voice & video

function useDevices() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const refresh = async () => {
    try {
      setDevices(await navigator.mediaDevices.enumerateDevices());
    } catch {
      setDevices([]);
    }
  };
  useEffect(() => {
    void refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
  }, []);
  return { devices, refresh };
}

function CameraPreview() {
  const [on, setOn] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const deviceId = usePrefs((p) => p.videoDeviceId);
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: 1280, height: 720 } })
      .then((s) => {
        stream = s;
        if (ref.current) ref.current.srcObject = s;
      })
      .catch(() => {
        toast('Couldn’t open the camera.', 'error');
        setOn(false);
      });
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [on, deviceId]);
  return (
    <div>
      <div className="aspect-video max-w-md rounded-xl bg-night-0 overflow-hidden flex items-center justify-center">
        {on ? <video ref={ref} autoPlay playsInline muted className="w-full h-full object-cover -scale-x-100" /> : <span className="text-sm text-shade">Camera preview is off</span>}
      </div>
      <Button className="mt-3" variant="secondary" size="sm" onClick={() => setOn(!on)}>
        {on ? 'Stop preview' : 'Test camera'}
      </Button>
    </div>
  );
}

function keyLabel(code: string) {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Mouse')) return `Mouse button ${Number(code.slice(5)) + 1}`;
  return { Backquote: '`', Space: 'Space', CapsLock: 'Caps Lock', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift' }[code] ?? code;
}

function VoiceSettings() {
  const prefs = usePrefs();
  const { devices, refresh } = useDevices();
  const [capturing, setCapturing] = useState(false);
  const inputs = devices.filter((d) => d.kind === 'audioinput');
  const outputs = devices.filter((d) => d.kind === 'audiooutput');
  const cams = devices.filter((d) => d.kind === 'videoinput');
  const noLabels = devices.length > 0 && devices.every((d) => !d.label);

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      setPrefs({ pttKey: e.code });
      setCapturing(false);
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button >= 3) {
        setPrefs({ pttKey: `Mouse${e.button}` });
        setCapturing(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
    };
  }, [capturing]);

  const unlockLabels = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: cams.length > 0 });
      s.getTracks().forEach((t) => t.stop());
      await refresh();
    } catch {
      toast('Your browser blocked access. Allow the microphone for this site first.', 'error');
    }
  };

  const toggleProcessing = (patchP: Partial<typeof prefs>) => {
    setPrefs(patchP);
    void restartMic();
  };
  const gainTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setGain = (g: number) => {
    setPrefs({ inputGain: g });
    if (gainTimer.current) clearTimeout(gainTimer.current);
    gainTimer.current = setTimeout(() => void restartMic(), 400);
  };

  return (
    <>
      <SectionTitle>Voice & video</SectionTitle>
      {noLabels ? (
        <Card className="mb-6 flex items-center gap-4">
          <p className="flex-1 text-sm text-dust">Allow your microphone once so device names show up here.</p>
          <Button size="sm" onClick={() => void unlockLabels()}>
            Allow
          </Button>
        </Card>
      ) : null}
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Microphone">
          <Select value={prefs.inputDeviceId} onChange={(e) => void switchDevice('audioinput', e.target.value)}>
            <option value="default">Default</option>
            {inputs
              .filter((d) => d.deviceId !== 'default')
              .map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Microphone'}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Speakers / headphones">
          <Select value={prefs.outputDeviceId} onChange={(e) => void switchDevice('audiooutput', e.target.value)} disabled={!outputs.length}>
            <option value="default">Default</option>
            {outputs
              .filter((d) => d.deviceId !== 'default')
              .map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Output'}
                </option>
              ))}
          </Select>
        </Field>
      </div>
      {/* 0 to 200%, so 100% (normal) sits in the middle on purpose; the hint says so */}
      <div className="mt-4">
        <RangeField label="Input volume" value={`${Math.round(prefs.inputGain * 100)}%`} hint="The middle (100%) is normal. Turn it up if friends say you’re quiet, down if you sound crackly.">
          <input
            type="range"
            min={0}
            max={2}
            step={0.05}
            value={prefs.inputGain}
            style={rangeFill(prefs.inputGain, 0, 2)}
            onChange={(e) => setGain(Number(e.target.value))}
            aria-label="Input volume"
            className="w-full accent-[var(--color-moon)]"
          />
        </RangeField>
      </div>
      <div className="mt-5">
        <MicTest />
        <MicFinder />
      </div>

      <h3 className="text-base font-semibold mt-10 mb-2">Input mode</h3>
      <div className="flex gap-2 items-stretch" role="radiogroup" aria-label="Input mode">
        {(['voice', 'ptt'] as const).map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={prefs.inputMode === m}
            onClick={() => setPrefs({ inputMode: m })}
            className={cn('flex-1 p-4 rounded-card border text-left flex flex-col justify-start', prefs.inputMode === m ? 'bg-night-4 border-moon/40' : 'bg-night-1 border-[var(--line)] hover:bg-night-3')}
          >
            <div className="font-medium">{m === 'voice' ? 'Voice activity' : 'Push to talk'}</div>
            <div className="text-[13px] text-dust mt-0.5">{m === 'voice' ? 'Your mic is on while you’re unmuted.' : (window as any).themoonDesktop?.globalPtt ? 'Hold a key to talk. Works even while you’re in another app or game.' : 'Hold a key to talk. Works while this tab is focused (the desktop app works everywhere).'}</div>
          </button>
        ))}
      </div>
      {prefs.inputMode === 'ptt' ? (
        <div className="mt-4 grid sm:grid-cols-2 gap-4">
          <Field label="Push-to-talk key">
            <Button variant="secondary" className="w-full justify-between" onClick={() => setCapturing(true)}>
              <span>{capturing ? 'Press any key…' : keyLabel(prefs.pttKey)}</span>
              <span className="text-xs text-shade">{capturing ? '' : 'Change'}</span>
            </Button>
          </Field>
          <RangeField label="Release delay" value={`${prefs.pttReleaseDelay} ms`} hint="Keeps your mic on a moment after you let go.">
            <input aria-label="Release delay" type="range" min={0} max={1000} step={20} value={prefs.pttReleaseDelay} style={rangeFill(prefs.pttReleaseDelay, 0, 1000)} onChange={(e) => setPrefs({ pttReleaseDelay: Number(e.target.value) })} className="w-full accent-[var(--color-moon)]" />
          </RangeField>
        </div>
      ) : null}

      <div className="divide-y divide-white/5 mt-4">
        <SwitchRow
          title="Mute and deafen shortcuts"
          description={
            (window as any).themoonDesktop?.voiceHotkeys
              ? 'Ctrl+Shift+M mutes and Ctrl+Shift+D deafens while you’re in a call, even from a game or another app.'
              : 'Ctrl+Shift+M mutes and Ctrl+Shift+D deafens while you’re in a call and this tab is focused.'
          }
          checked={prefs.voiceHotkeys}
          onChange={(v) => setPrefs({ voiceHotkeys: v })}
        />
      </div>

      <h3 className="text-base font-semibold mt-10 mb-1">Voice processing</h3>
      <div className="mt-3">
      <Field label="Noise suppression">
        <Select
          value={prefs.strongNoise ? 'strong' : prefs.noiseSuppression ? 'standard' : 'off'}
          onChange={(e) => {
            const v = e.target.value;
            toggleProcessing({ strongNoise: v === 'strong', noiseSuppression: v !== 'off' });
          }}
        >
          <option value="strong">Strong (recommended): removes fans, keyboards, music and background talk</option>
          <option value="standard">Standard: your browser’s built-in filter</option>
          <option value="off">Off: for music or a studio mic</option>
        </Select>
      </Field>
      </div>
      <div className="divide-y divide-white/5 mt-2">
        <SwitchRow title="Echo cancellation" description="Stops others from hearing themselves through your speakers." checked={prefs.echoCancellation} onChange={(v) => toggleProcessing({ echoCancellation: v })} />
        <SwitchRow title="Automatic gain control" description="Evens out your mic volume." checked={prefs.autoGainControl} onChange={(v) => toggleProcessing({ autoGainControl: v })} />
      </div>

      <h3 className="text-base font-semibold mt-10 mb-3">Camera</h3>
      <Field label="Which camera">
        <Select value={prefs.videoDeviceId} onChange={(e) => void switchDevice('videoinput', e.target.value)}>
          <option value="">Default</option>
          {cams.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || 'Camera'}
            </option>
          ))}
        </Select>
      </Field>
      <div className="mt-4">
        <CameraPreview />
      </div>

      <h3 className="text-base font-semibold mt-10 mb-3">Screen share</h3>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Size">
          <Select value={normalizeScreen(prefs).size} onChange={(e) => setPrefs({ screenSize: e.target.value as ScreenSize })}>
            {(Object.keys(SCREEN_SIZES) as ScreenSize[]).map((k) => (
              <option key={k} value={k}>
                {SCREEN_SIZES[k].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Frames per second">
          <Select value={normalizeScreen(prefs).fps} onChange={(e) => setPrefs({ screenFps: Number(e.target.value) as ScreenFps })}>
            {SCREEN_FPS.map((f) => (
              <option key={f} value={f}>
                {f} fps
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="text-xs text-shade mt-2">{screenNeeds(normalizeScreen(prefs).size, normalizeScreen(prefs).fps)}</p>
      {canSendH264() && (
        <div className="divide-y divide-white/5 mt-4">
          <SwitchRow
            title="Use my graphics card (test)"
            description="Lets your graphics card encode the stream instead of the CPU, so games stutter less. Goes up to 1080p. If the card doesn’t take it, you’ll see a note and the CPU does it as before. Starts with your next share."
            checked={!!prefs.screenGpu}
            onChange={(v) => setPrefs({ screenGpu: v })}
          />
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ notifications + appearance

function NotificationSettings() {
  const prefs = usePrefs();
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
  return (
    <>
      <SectionTitle sub="Each space has its own notify setting in its menu. Sounds are under Look, sound and updates.">Notifications</SectionTitle>
      <div className="divide-y divide-white/5">
        <SwitchRow
          title="Desktop notifications"
          description={perm === 'denied' ? 'Your browser is blocking notifications for this site. Allow them in the site settings.' : 'Pop-ups for DMs and mentions when the app isn’t focused.'}
          checked={prefs.desktopNotifications && perm === 'granted'}
          disabled={perm === 'denied'}
          onChange={async (v) => {
            if (v && perm !== 'granted') {
              const ok = await requestNotificationPermission();
              setPerm(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
              if (!ok) return;
            }
            setPrefs({ desktopNotifications: v });
          }}
        />
      </div>
    </>
  );
}

// ------------------------------------------------------------------ what you play

const PLAYING_ERRORS: Record<string, string> = {
  playerctl: 'Install playerctl (from your package manager) so TheMoon can see what’s playing, then turn this off and on again.',
  unavailable: 'Windows didn’t let TheMoon see what’s playing. Turn this off and on again, or restart the app.',
  stopped: 'Checking what’s playing stopped. Turn this off and on again.',
  unsupported: 'This works in the desktop app on Windows and Linux.',
};

function PlayingSettings() {
  const prefs = usePrefs();
  const mine = useMyActivity();
  const meId = useStore((s) => s.me?.id);
  const on = !!meId && prefs.shareActivity && prefs.shareActivityUser === meId;
  const invisible = useStore((s) => s.me?.status === 'invisible');
  return (
    <>
      <SectionTitle sub="Your friends and the people in your spaces see it on your profile and in people lists. Nothing is saved: it goes away when the music stops or you close the app.">
        What you play
      </SectionTitle>
      {activitySupport === 'ready' ? (
        <>
          <div className="divide-y divide-white/5">
            <SwitchRow
              title="Show what I’m playing"
              description="The song and artist from Spotify and other music apps, read from your computer’s now playing. Only on this computer."
              checked={on}
              onChange={setSharing}
            />
            <SwitchRow
              title="Include browsers"
              description="YouTube and anything else playing in Chrome, Edge or Firefox. Your computer can’t tell which site a video is from, so every site counts."
              checked={on && prefs.shareBrowserMedia}
              disabled={!on}
              onChange={(v) => setPrefs({ shareBrowserMedia: v })}
            />
          </div>
          {on ? (
            <div className="mt-6">
              <div className="text-[13px] font-medium text-dust mb-1.5">What people see now</div>
              {mine.error ? (
                <p className="text-sm text-rose">{PLAYING_ERRORS[mine.error] ?? PLAYING_ERRORS.stopped}</p>
              ) : invisible ? (
                <p className="text-sm text-shade">Nothing while you’re invisible.</p>
              ) : mine.now ? (
                <div className="max-w-sm -mt-3">
                  <ActivityCard a={mine.now} />
                </div>
              ) : (
                <p className="text-sm text-shade">Nothing right now. Play a song and it shows up here within a few seconds.</p>
              )}
            </div>
          ) : null}
        </>
      ) : (
        <Card>
          <p className="text-sm text-regolith">
            {activitySupport === 'old-app'
              ? 'Update the desktop app to share what you play.'
              : activitySupport === 'unsupported'
                ? PLAYING_ERRORS.unsupported
                : 'This needs the desktop app. A website can’t see your other apps, so here you’ll only see what friends share from theirs.'}
          </p>
          {activitySupport === 'web' ? (
            <a className="inline-block mt-3 text-sm text-sky hover:underline" href="/downloads/desktop/latest">
              Get the desktop app for Windows
            </a>
          ) : null}
        </Card>
      )}
    </>
  );
}

function Appearance() {
  const prefs = usePrefs();
  return (
    <>
      <SectionTitle sub="Changes right away, on this device only.">Look, sound and updates</SectionTitle>
      <SubTitle>Theme</SubTitle>
      <ThemePicker />
      <div className="mt-8">
        <SubTitle>Sky and motion</SubTitle>
        <MotionSettings />
      </div>
      <div className="mt-8">
        <SubTitle>Sound</SubTitle>
        <SoundSettings />
      </div>
      <div className="mt-8" />
      <SubTitle>Text and avatars</SubTitle>
      <RangeField label="Chat text size" value={`${prefs.chatFontSize}px`}>
          <input type="range" min={13} max={20} value={prefs.chatFontSize} style={rangeFill(prefs.chatFontSize, 13, 20)} onChange={(e) => setPrefs({ chatFontSize: Number(e.target.value) })} aria-label="Chat text size" className="w-full accent-[var(--color-moon)]" />
      </RangeField>
      <div className="divide-y divide-white/5 mt-4">
        <SwitchRow title="Always animate avatars" description="Otherwise animated avatars only move when you hover them." checked={prefs.animateAlways} onChange={(v) => setPrefs({ animateAlways: v })} />
      </div>
      <AppUpdates />
    </>
  );
}

// ------------------------------------------------------------------ admin

interface AdminUser extends PublicUser {
  isAdmin: boolean;
  disabled: boolean;
  lastSeen: string | null;
  storageUsed?: number;
  mfaEnabled?: boolean;
}

function Admin() {
  const config = useStore((s) => s.config);
  const me = useStore((s) => s.me);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const [mfaOff, setMfaOff] = useState<string | null>(null);
  const load = () => get<AdminUser[]>('/admin/users').then(setUsers).catch(toastError);
  useEffect(() => {
    void load();
  }, []);
  const resetLink = async (u: AdminUser) => {
    try {
      const r = await post<{ url: string }>(`/admin/users/${u.id}/reset-link`);
      setLink({ id: u.id, url: r.url });
    } catch (err) {
      toastError(err);
    }
  };
  return (
    <>
      <SectionTitle sub={`Sign-ups: ${config?.registration === 'open' ? 'anyone can join' : config?.registration === 'closed' ? 'closed' : 'you need an invite link'}. (Set in the server settings.)`}>
        Admin
      </SectionTitle>
      <p className="text-sm text-dust mb-4">If a friend forgets their password, make them a reset link and send it to them. It works once, for 24 hours.</p>
      <Card flush className="divide-y divide-[var(--line)]">
        {users?.map((u) => (
          <div key={u.id} className="px-4 py-3">
            <div className="flex items-center gap-3">
              <Avatar user={u} size={36} />
              <div className="flex-1 min-w-0">
                <div className="font-medium truncate">
                  {u.displayName || u.username} <span className="text-sm text-shade font-normal">@{u.username}</span>
                  {u.isAdmin ? <span className="ml-2 text-xs text-moon">Admin</span> : null}
                  {u.disabled ? <span className="ml-2 text-xs text-rose">Disabled</span> : null}
                  {u.mfaEnabled ? <span className="ml-2 text-xs text-mint">Two-step on</span> : null}
                </div>
                <div className="text-xs text-shade">
                  {u.lastSeen ? `Last seen ${formatStamp(u.lastSeen)}` : 'Never logged in'}
                  {u.storageUsed !== undefined ? ` · ${formatBytes(u.storageUsed)} of files` : ''}
                </div>
              </div>
              <div className="flex gap-1.5 flex-wrap justify-end">
                {u.mfaEnabled && u.id !== me?.id ? (
                  <Button
                    size="sm"
                    variant={mfaOff === u.id ? 'danger' : 'ghost'}
                    title="Only for someone who lost their phone and their backup codes"
                    onClick={() => {
                      if (mfaOff !== u.id) {
                        setMfaOff(u.id);
                        return;
                      }
                      setMfaOff(null);
                      patch(`/admin/users/${u.id}`, { disableMfa: true })
                        .then(() => toast('Two-step login turned off for them', 'success'))
                        .then(load)
                        .catch(toastError);
                    }}
                    onBlur={() => setMfaOff((x) => (x === u.id ? null : x))}
                  >
                    {mfaOff === u.id ? 'Sure? Click again' : 'Turn off two-step'}
                  </Button>
                ) : null}
                {u.id !== me?.id ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => patch(`/admin/users/${u.id}`, { isAdmin: !u.isAdmin }).then(load).catch(toastError)}>
                      {u.isAdmin ? 'Remove admin' : 'Make admin'}
                    </Button>
                    <Button size="sm" variant="ghost" className={u.disabled ? '' : 'text-rose hover:text-rose'} onClick={() => patch(`/admin/users/${u.id}`, { disabled: !u.disabled }).then(load).catch(toastError)}>
                      {u.disabled ? 'Enable' : 'Disable'}
                    </Button>
                  </>
                ) : null}
                <Button size="sm" variant="secondary" onClick={() => void resetLink(u)}>
                  Reset link
                </Button>
              </div>
            </div>
            {link?.id === u.id ? (
              <div className="flex gap-2 mt-3">
                <Input readOnly value={link.url} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                <Button size="sm" className="h-10" onClick={() => void copyText(link.url, 'Reset link copied')}>
                  <Copy size={15} />
                </Button>
              </div>
            ) : null}
          </div>
        ))}
      </Card>
    </>
  );
}
