import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Camera, Check, Eye, ImagePlus, MoonStar, Pencil, Plus, Search, Smile, Trash2, X } from 'lucide-react';
import { del, get, patch, post } from '../../lib/api';
import { loadEmoji } from '../../lib/emoji';
import { cn, colorHex, formatDate, formatStamp, hexToInt } from '../../lib/format';
import { useStore } from '../../lib/store';
import type { PublicUser, RecentPicture, SelfUser } from '../../lib/types';
import { Limits } from '../../lib/types';
import { toastError } from '../../lib/ui';
import { avatarUrl, bannerUrl, idColor } from '../../lib/urls';
import { Avatar } from '../Avatar';
import { MessageContent } from '../chat/MessageContent';
import { EmojiPicker } from '../pickers/EmojiPicker';
import { bannerFill, ProfileCard } from '../profile/ProfilePopout';
import { Popover } from '../ui';
import { PictureFramer } from './PictureFramer';

type Kind = 'avatar' | 'banner';
type Saving = 'idle' | 'saving' | 'saved' | 'error';
type ThemeId = 'night' | 'luxe' | 'simple';
type Framing = { kind: Kind; start?: 'gif' | 'camera' | 'sky'; file?: File };

const canCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/** Colors that belong to a night outside: muted, so a card never shouts next to the sky. */
export const PROFILE_COLORS: { c: number; name: string }[] = [
  { c: 0xc9d2e6, name: 'Moonlight' },
  { c: 0xd8b56c, name: 'Lamplight' },
  { c: 0xc47a5a, name: 'Ember' },
  { c: 0xb46a7d, name: 'Dusk rose' },
  { c: 0x8a6fbf, name: 'Nebula' },
  { c: 0x6a7ecb, name: 'Twilight' },
  { c: 0x5f9fc4, name: 'Glacier' },
  { c: 0x5fae95, name: 'Aurora' },
  { c: 0x3f7c80, name: 'Deep water' },
  { c: 0x34406b, name: 'Midnight' },
  { c: 0x7c3f57, name: 'Wine' },
  { c: 0x8b8f9c, name: 'Ash' },
];
const colorName = (c: number | null) => (c === null ? 'Automatic' : (PROFILE_COLORS.find((p) => p.c === c)?.name ?? colorHex(c)!));

/** Up to 3 calm colors taken from a picture: the most common hues, skipping near-greys. */
async function colorsFrom(url: string): Promise<number[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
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
    // a little quieter than the picture itself, so it sits with the night palette
    const c = [o.r / o.n, o.g / o.n, o.b / o.n].map((v) => Math.round(v * 0.86 + 18)) as [number, number, number];
    if (out.some((x) => Math.abs(((x >> 16) & 255) - c[0]) + Math.abs(((x >> 8) & 255) - c[1]) + Math.abs((x & 255) - c[2]) < 90)) continue;
    out.push((c[0] << 16) | (c[1] << 8) | c[2]);
    if (out.length === 3) break;
  }
  return out;
}

function useRecent(kind: Kind, current: string | null) {
  const [items, setItems] = useState<RecentPicture[]>([]);
  useEffect(() => {
    let alive = true;
    get<RecentPicture[]>(`/users/@me/${kind}/recent`).then(
      (r) => alive && setItems(r),
      () => alive && setItems([]),
    );
    return () => {
      alive = false;
    };
  }, [kind, current]);
  return items;
}

/** Autosave: a moment after you stop typing, one request at a time, and anything waiting goes out on close. */
function useAutosave(me: SelfUser, body: { displayName: string | null; bio: string; accentColor: number | null; customStatus: string }) {
  const [saving, setSaving] = useState<Saving>('idle');
  const changed = body.displayName !== (me.displayName || null) || body.bio !== me.bio || body.accentColor !== me.accentColor || body.customStatus !== me.customStatus;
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
      if (pending.current) send(pending.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return saving;
}

/** Esc puts a field back the way it was when you clicked into it (and only then closes Settings). */
function useEscBack<T>(value: T, set: (v: T) => void) {
  const at = useRef<T>(value);
  return {
    onFocus: () => {
      at.current = value;
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Escape' || at.current === value) return;
      e.preventDefault();
      e.stopPropagation();
      set(at.current);
    },
  };
}

/**
 * Settings → Profile. Your card is the editor: you type your name, status and about me right on
 * it, and click the banner or picture for a small menu of ways to change them. Beside it sit the
 * color, the theme you see it in, and a switch to see it exactly as friends do.
 */
export function ProfileStudio({ me, frameOnOpen, onFramed }: { me: SelfUser; frameOnOpen?: boolean; onFramed?: () => void }) {
  const [displayName, setDisplayName] = useState(me.displayName ?? '');
  const [bio, setBio] = useState(me.bio);
  const [accent, setAccent] = useState<number | null>(me.accentColor);
  const [tryAccent, setTryAccent] = useState<number | null | undefined>(undefined);
  const [custom, setCustom] = useState(me.customStatus);
  const [framing, setFraming] = useState<Framing | null>(frameOnOpen ? { kind: 'avatar' } : null);
  const [undo, setUndo] = useState<{ kind: Kind; key: string; what: string } | null>(null);
  const [theme, setTheme] = useState<ThemeId | null>(null);
  const [asFriend, setAsFriend] = useState(false);
  const [fromPicture, setFromPicture] = useState<number[]>([]);
  const [drop, setDrop] = useState<Kind | null>(null);

  useEffect(() => {
    if (frameOnOpen) onFramed?.();
    // the emoji list loads now, so the picker answers the first click
    void loadEmoji().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const url = avatarUrl(me, false);
    if (!url) return setFromPicture([]);
    colorsFrom(url).then(setFromPicture, () => setFromPicture([]));
  }, [me.avatar]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 12_000);
    return () => clearTimeout(t);
  }, [undo]);

  // a picture pasted anywhere on this page (outside a text box) becomes your picture
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (framing) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (!f) return;
      e.preventDefault();
      setFraming({ kind: 'avatar', file: f });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [framing]);

  const body = useMemo(
    () => ({ displayName: displayName.trim() || null, bio, accentColor: accent, customStatus: custom.trim() }),
    [displayName, bio, accent, custom],
  );
  const saving = useAutosave(me, body);

  const preview: PublicUser = useMemo(
    () => ({ ...me, displayName: displayName.trim() || null, bio, accentColor: tryAccent !== undefined ? tryAccent : accent, customStatus: custom.trim() }),
    [me, displayName, bio, accent, tryAccent, custom],
  );

  const remove = async (kind: Kind) => {
    const key = kind === 'avatar' ? me.avatar : me.banner;
    try {
      await del(`/users/@me/${kind}`);
      if (key) setUndo({ kind, key, what: kind === 'avatar' ? 'Picture removed.' : 'Banner removed.' });
    } catch (err) {
      toastError(err);
    }
  };
  const restore = async (kind: Kind, key: string, isUndo = false) => {
    const before = kind === 'avatar' ? me.avatar : me.banner;
    try {
      await post(`/users/@me/${kind}/restore`, { key });
      setUndo(before && !isUndo ? { kind, key: before, what: kind === 'avatar' ? 'Picture changed.' : 'Banner changed.' } : null);
    } catch (err) {
      toastError(err);
    }
  };

  // "Upload" opens your files straight away; the framer opens once you've picked one
  const fileInput = useRef<HTMLInputElement>(null);
  const fileKind = useRef<Kind>('avatar');
  const chooseFile = (kind: Kind) => {
    fileKind.current = kind;
    fileInput.current?.click();
  };

  const dropTarget = (e: React.DragEvent): Kind => ((e.target as HTMLElement).closest?.('[data-drop="banner"]') ? 'banner' : 'avatar');

  return (
    <div className="profile-studio @container">
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setFraming({ kind: fileKind.current, file: f });
        }}
      />
      <div className="flex items-end justify-between gap-4 mb-5">
        <div>
          <h2 className="settings-h font-display">Profile</h2>
          <p className="text-sm text-dust mt-1">Type right on your card, or click the banner or picture. It all saves by itself.</p>
        </div>
        <SaveState saving={saving} />
      </div>

      <div className="flex flex-col @min-[600px]:flex-row gap-6 items-stretch @min-[600px]:items-start">
        {/* The stage: the card on the night of whichever theme you're looking at it in */}
        <div
          data-theme={theme ?? undefined}
          className="studio-stage relative flex-1 min-w-0 rounded-sheet flex items-start justify-center px-3 py-5 sm:px-5 sm:py-9"
          onDragOver={(e) => {
            if (framing || asFriend || !e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            setDrop(dropTarget(e));
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
          }}
          onDrop={(e) => {
            const f = e.dataTransfer.files?.[0];
            const kind = dropTarget(e);
            setDrop(null);
            if (!f || framing || asFriend) return;
            e.preventDefault();
            setFraming({ kind, file: f });
          }}
        >
          {asFriend ? (
            <div className="flex flex-col items-center gap-3 studio-swap">
              <ProfileCard userId={me.id} guildId={null} preview={preview} asFriend />
              <p className="text-xs text-shade">This is the card friends get when they click your name.</p>
            </div>
          ) : (
            <div className="studio-swap w-full flex justify-center">
              <EditableCard
                me={me}
                user={preview}
                drop={drop}
                displayName={displayName}
                setDisplayName={setDisplayName}
                custom={custom}
                setCustom={setCustom}
                bio={bio}
                setBio={setBio}
                onFrame={setFraming}
                onChooseFile={chooseFile}
                onRemove={(k) => void remove(k)}
                onRestore={(k, key) => void restore(k, key)}
              />
            </div>
          )}
          {undo ? (
            <div className="absolute left-1/2 -translate-x-1/2 bottom-3 flex items-center gap-4 rounded-full glass shadow-pop pl-4 pr-1.5 py-1.5 text-sm pop-in" role="status">
              <span className="text-dust">{undo.what}</span>
              <button className="h-7 px-3 rounded-full text-regolith font-medium hover:bg-white/[0.07]" onClick={() => void restore(undo.kind, undo.key, true)}>
                Undo
              </button>
            </div>
          ) : null}
        </div>

        {/* Beside the card */}
        <div className="@min-[600px]:w-[244px] shrink-0 space-y-7 @min-[600px]:pt-2">
          <Rail title="Color" note={accent === null && tryAccent === undefined ? 'Automatic, from your name' : colorName(tryAccent !== undefined ? tryAccent : accent)}>
            <div className="grid grid-cols-7 gap-[7px] w-fit" onMouseLeave={() => setTryAccent(undefined)}>
              <Swatch label="Automatic" selected={accent === null} onPick={() => setAccent(null)} onTry={() => setTryAccent(null)} onLeave={() => setTryAccent(undefined)} fill={`conic-gradient(from 200deg, ${idColor(me.id)}, var(--color-night-4), ${idColor(me.id)})`} />
              {PROFILE_COLORS.map((p) => (
                <Swatch key={p.c} label={p.name} selected={accent === p.c} onPick={() => setAccent(p.c)} onTry={() => setTryAccent(p.c)} onLeave={() => setTryAccent(undefined)} fill={colorHex(p.c)!} />
              ))}
              <label
                className={cn('studio-swatch relative cursor-pointer flex items-center justify-center', accent !== null && !PROFILE_COLORS.some((p) => p.c === accent) && !fromPicture.includes(accent) && 'is-on')}
                style={accent !== null && !PROFILE_COLORS.some((p) => p.c === accent) && !fromPicture.includes(accent) ? { background: colorHex(accent)! } : undefined}
                title="Any color"
              >
                {accent !== null && !PROFILE_COLORS.some((p) => p.c === accent) && !fromPicture.includes(accent) ? null : <Plus size={14} className="text-shade" />}
                <input type="color" value={colorHex(accent) ?? '#c9d2e6'} onChange={(e) => setAccent(hexToInt(e.target.value))} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" aria-label="Any color" />
              </label>
            </div>
            {fromPicture.length ? (
              <div className="mt-3 flex items-center gap-2" onMouseLeave={() => setTryAccent(undefined)}>
                <span className="text-xs text-shade mr-1">From your picture</span>
                {fromPicture.map((c) => (
                  <Swatch key={c} label={`From your picture, ${colorHex(c)}`} selected={accent === c} onPick={() => setAccent(c)} onTry={() => setTryAccent(c)} onLeave={() => setTryAccent(undefined)} fill={colorHex(c)!} />
                ))}
              </div>
            ) : null}
            {me.banner ? <p className="text-xs text-shade mt-2.5">Your banner covers it on the card. It still tints the edge of your card.</p> : null}
          </Rail>

          <Rail title="See it in">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="See your card in a theme">
              {([null, 'night', 'luxe', 'simple'] as const).map((t) => (
                <button
                  key={t ?? 'mine'}
                  aria-pressed={theme === t}
                  onClick={() => setTheme(t)}
                  className={cn('h-8 px-3 rounded-full text-[14.5px] ring-1 transition-colors', theme === t ? 'ring-[rgb(var(--accent-rgb)/0.7)] bg-white/[0.06] text-regolith' : 'ring-[var(--line-strong)] text-dust hover:text-regolith')}
                >
                  {t === null ? 'My theme' : t === 'night' ? 'Cinematic night' : t === 'luxe' ? 'Quiet luxury' : 'Simple'}
                </button>
              ))}
            </div>
          </Rail>

          <Rail title="View">
            <div className="flex rounded-full ring-1 ring-[var(--line-strong)] p-0.5 w-fit" role="group" aria-label="How you see your card">
              <ViewButton on={!asFriend} onClick={() => setAsFriend(false)} icon={<Pencil size={14} />}>
                Editing
              </ViewButton>
              <ViewButton on={asFriend} onClick={() => setAsFriend(true)} icon={<Eye size={14} />}>
                As friends see it
              </ViewButton>
            </div>
          </Rail>

          <p className="text-xs text-shade leading-relaxed">You can also drop a picture on your card or paste one here. Drop it on the banner to make it your banner.</p>
        </div>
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
    </div>
  );
}

function SaveState({ saving }: { saving: Saving }) {
  return (
    <span className="text-xs text-shade min-w-[72px] h-6 flex items-center justify-end gap-1.5 mb-1" aria-live="polite">
      {saving === 'saving' ? (
        <>
          <span className="studio-dot" /> Saving
        </>
      ) : saving === 'saved' ? (
        <>
          <Check size={13} className="text-mint" /> Saved
        </>
      ) : saving === 'error' ? (
        <span className="text-rose">Not saved</span>
      ) : null}
    </span>
  );
}

function Rail({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 mb-2.5">
        <h3 className="text-[14.5px] font-medium text-dust">{title}</h3>
        {note ? <span className="text-xs text-shade truncate">{note}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Swatch({ label, selected, onPick, onTry, onLeave, fill }: { label: string; selected: boolean; onPick: () => void; onTry: () => void; onLeave: () => void; fill: string }) {
  return (
    <button
      className={cn('studio-swatch', selected && 'is-on')}
      style={{ background: fill }}
      onClick={onPick}
      onMouseEnter={onTry}
      onFocus={onTry}
      onBlur={onLeave}
      aria-label={label}
      aria-pressed={selected}
      title={label}
    />
  );
}

function ViewButton({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      className={cn('h-8 px-3 rounded-full text-[14.5px] flex items-center gap-1.5 transition-colors', on ? 'bg-white/[0.08] text-regolith' : 'text-shade hover:text-regolith')}
    >
      {icon}
      {children}
    </button>
  );
}

/** Your card, with every part you can change ready to change in place. */
function EditableCard({
  me,
  user,
  drop,
  displayName,
  setDisplayName,
  custom,
  setCustom,
  bio,
  setBio,
  onFrame,
  onChooseFile,
  onRemove,
  onRestore,
}: {
  me: SelfUser;
  user: PublicUser;
  drop: Kind | null;
  displayName: string;
  setDisplayName: (v: string) => void;
  custom: string;
  setCustom: (v: string | ((c: string) => string)) => void;
  bio: string;
  setBio: (v: string) => void;
  onFrame: (f: Framing) => void;
  onChooseFile: (k: Kind) => void;
  onRemove: (k: Kind) => void;
  onRestore: (k: Kind, key: string) => void;
}) {
  const [menu, setMenu] = useState<{ kind: Kind; rect: DOMRect } | null>(null);
  const [emoji, setEmoji] = useState<DOMRect | null>(null);
  const [editingBio, setEditingBio] = useState(false);
  const status = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);
  const banner = bannerUrl(user, true);
  const accentHex = colorHex(user.accentColor) ?? idColor(user.id);
  const nameEsc = useEscBack(displayName, setDisplayName);
  const statusEsc = useEscBack(custom, setCustom);
  const bioEsc = useEscBack(bio, setBio);

  // the about-me box grows with what you write
  useEffect(() => {
    const el = bioRef.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.max(72, el.scrollHeight)}px`;
  }, [bio, editingBio]);
  useEffect(() => {
    if (editingBio) bioRef.current?.focus();
  }, [editingBio]);

  // the menu opens from the little pill (or the picture), not from the middle of the banner
  const openMenu = (kind: Kind, el: HTMLElement) => setMenu({ kind, rect: ((kind === 'banner' && el.querySelector('.edit-pill')) || el).getBoundingClientRect() });

  return (
    <div className="studio-card w-[400px] max-w-full rounded-card overflow-hidden bg-night-1" style={{ '--card-accent': accentHex } as React.CSSProperties}>
      <div className="relative h-[150px]" data-drop="banner" style={{ background: banner ? undefined : bannerFill(user) }}>
        {banner ? <img src={banner} alt="" className="w-full h-full object-cover" /> : null}
        <button className="edit-spot absolute inset-0 flex items-end justify-end p-3" onClick={(e) => openMenu('banner', e.currentTarget)} aria-label="Change your banner" aria-haspopup="menu">
          <span className="edit-pill">
            <ImagePlus size={13} /> {banner ? 'Change banner' : 'Add a banner'}
          </span>
        </button>
        {drop === 'banner' ? <DropHint>Drop to make it your banner</DropHint> : null}
      </div>
      <div className="px-5 pb-5">
        <div className="-mt-14 mb-3 flex items-end justify-between">
          <span className="relative rounded-full ring-[6px] ring-night-1 inline-block">
            <Avatar user={user} size={104} cutout="var(--color-night-1)" animate />
            <button className="edit-spot absolute inset-0 rounded-full flex items-center justify-center" onClick={(e) => openMenu('avatar', e.currentTarget)} aria-label="Change your picture" aria-haspopup="menu">
              <span className="edit-pill">
                <Camera size={13} /> Change
              </span>
            </button>
            {drop === 'avatar' ? (
              <span className="absolute inset-0 rounded-full flex items-center justify-center bg-night-0/70 ring-2 ring-dashed ring-[rgb(var(--accent-rgb)/0.7)] text-[13.5px] text-regolith text-center leading-tight px-2 pointer-events-none">
                Drop it here
              </span>
            ) : null}
          </span>
        </div>

        <label className="block">
          <span className="sr-only">Display name</span>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={Limits.DISPLAY_NAME_MAX}
            placeholder={me.username}
            className="studio-field font-display text-[26px] leading-tight w-full px-1.5"
            {...nameEsc}
          />
        </label>
        <Counter n={displayName.length} max={Limits.DISPLAY_NAME_MAX} />
        <div className="text-sm text-dust px-1.5 -mt-0.5">@{me.username}</div>

        <div className="mt-3 relative flex items-center">
          <button
            className="absolute left-1 w-8 h-8 rounded-full flex items-center justify-center text-shade hover:text-regolith hover:bg-white/[0.06] z-[1]"
            aria-label="Add an emoji to your status"
            onClick={(e) => setEmoji(e.currentTarget.getBoundingClientRect())}
          >
            <Smile size={17} />
          </button>
          <label className="flex-1 min-w-0">
            <span className="sr-only">Status</span>
            <input
              ref={status}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              maxLength={Limits.CUSTOM_STATUS_MAX}
              placeholder="What are you up to?"
              className="studio-field text-[15px] w-full pl-10 pr-9 h-10"
              {...statusEsc}
            />
          </label>
          {custom ? (
            <button className="absolute right-1.5 w-7 h-7 rounded-full flex items-center justify-center text-shade hover:text-regolith hover:bg-white/[0.06]" aria-label="Clear your status" onClick={() => setCustom('')}>
              <X size={14} />
            </button>
          ) : null}
        </div>
        <Counter n={custom.length} max={Limits.CUSTOM_STATUS_MAX} />

        <div className="mt-4">
          <div className="text-xs text-shade mb-1.5 px-1.5">About me</div>
          {editingBio || !bio ? (
            <>
              <label className="block">
                <span className="sr-only">About me</span>
                <textarea
                  ref={bioRef}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  onBlur={() => setEditingBio(false)}
                  maxLength={Limits.BIO_MAX}
                  placeholder="A line or two about you. Markdown and emoji work here."
                  className="studio-field studio-box text-sm w-full resize-none px-3 py-2.5 leading-relaxed"
                  {...bioEsc}
                />
              </label>
              <Counter n={bio.length} max={Limits.BIO_MAX} />
            </>
          ) : (
            <div
              role="button"
              tabIndex={0}
              className="studio-field studio-box block w-full text-left px-3 py-2.5 cursor-text"
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest('a')) setEditingBio(true); // links in it still open
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setEditingBio(true);
                }
              }}
              aria-label="Edit about me"
            >
              <MessageContent content={bio} guildId={null} className="text-sm" />
            </div>
          )}
        </div>

        <div className="mt-4 px-1.5 text-xs">
          <span className="text-shade">On TheMoon since </span>
          <span className="text-dust">{formatDate(user.createdAt)}</span>
        </div>
      </div>

      {menu ? (
        <Popover anchor={menu.rect} onClose={() => setMenu(null)} side="bottom" align={menu.kind === 'banner' ? 'end' : 'start'}>
          <PictureMenu
            kind={menu.kind}
            current={menu.kind === 'avatar' ? me.avatar : me.banner}
            onClose={() => setMenu(null)}
            onFrame={(start) => onFrame({ kind: menu.kind, start })}
            onChooseFile={() => onChooseFile(menu.kind)}
            onRemove={() => onRemove(menu.kind)}
            onRestore={(key) => onRestore(menu.kind, key)}
          />
        </Popover>
      ) : null}
      {emoji ? (
        <Popover anchor={emoji} onClose={() => setEmoji(null)} side="bottom" align="start">
          <EmojiPicker
            guildId={null}
            onPick={(e) => {
              setEmoji(null);
              if (/^<a?:\w+:\d+>$/.test(e)) return; // space emojis don't show outside their space
              setCustom((c) => (c.startsWith(e) ? c : `${e} ${c}`.slice(0, Limits.CUSTOM_STATUS_MAX)).trimEnd());
              requestAnimationFrame(() => status.current?.focus());
            }}
          />
        </Popover>
      ) : null}
    </div>
  );
}

function DropHint({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-night-0/70 border-2 border-dashed border-[rgb(var(--accent-rgb)/0.6)] pointer-events-none">
      <span className="text-[15px] text-regolith">{children}</span>
    </div>
  );
}

/** Counts only show once you're close to the limit. */
function Counter({ n, max }: { n: number; max: number }) {
  if (n < max * 0.8) return null;
  return <div className={cn('text-[12.5px] tabular-nums px-1.5 mt-1', n >= max ? 'text-amber' : 'text-shade')}>{max - n} left</div>;
}

/** The small menu that opens from the banner or the picture. */
function PictureMenu({ kind, current, onClose, onFrame, onChooseFile, onRemove, onRestore }: { kind: Kind; current: string | null; onClose: () => void; onFrame: (start?: 'gif' | 'camera' | 'sky') => void; onChooseFile: () => void; onRemove: () => void; onRestore: (key: string) => void }) {
  const gifs = useStore((s) => !!s.config?.gifProvider);
  const recent = useRecent(kind, current);
  const go = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const word = kind === 'avatar' ? 'picture' : 'banner';
  // focus goes into the menu, and the arrow keys move through it
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to === null || !items.length) return;
    e.preventDefault();
    items[(to + items.length) % items.length].focus();
  };
  return (
    <div ref={ref} onKeyDown={onKeyDown} className="w-[280px] rounded-sheet glass shadow-pop p-2" role="menu" aria-label={`Change your ${word}`}>
      {recent.length ? (
        <div className="px-2 pt-1.5 pb-2.5 mb-1 border-b border-[var(--line)]">
          <div className="text-xs text-shade mb-2">Used before</div>
          <div className="flex gap-2 flex-wrap">
            {recent.map((p, i) => (
              <button
                key={p.key}
                role="menuitem"
                onClick={go(() => onRestore(p.key))}
                title={`Used before (${i + 1} of ${recent.length}), from ${formatStamp(p.createdAt)}`}
                aria-label={`Use ${word} ${i + 1} of ${recent.length} again, from ${formatStamp(p.createdAt)}`}
                className={cn('press overflow-hidden ring-1 ring-[var(--line)] hover:ring-[rgb(var(--accent-rgb)/0.6)] bg-night-3 shrink-0', kind === 'avatar' ? 'w-10 h-10 rounded-full' : 'w-[76px] h-[30px] rounded-md')}
              >
                <img src={`/files/${p.key}${p.animated ? '_s' : ''}.webp`} alt="" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <MenuRow first icon={<ImagePlus size={16} />} onClick={go(onChooseFile)}>
        Upload a {word}
      </MenuRow>
      {canCamera ? (
        <MenuRow icon={<Camera size={16} />} onClick={go(() => onFrame('camera'))}>
          Take a photo
        </MenuRow>
      ) : null}
      {gifs ? (
        <MenuRow icon={<Search size={16} />} onClick={go(() => onFrame('gif'))}>
          Find a GIF
        </MenuRow>
      ) : null}
      {kind === 'banner' ? (
        <MenuRow icon={<MoonStar size={16} />} onClick={go(() => onFrame('sky'))}>
          Pick a night sky
        </MenuRow>
      ) : null}
      {current ? (
        <>
          <div className="my-1 h-px bg-[var(--line)]" />
          <MenuRow icon={<Trash2 size={16} />} danger onClick={go(onRemove)}>
            Remove {word}
          </MenuRow>
        </>
      ) : null}
    </div>
  );
}

function MenuRow({ icon, children, onClick, danger, first }: { icon: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean; first?: boolean }) {
  return (
    <button role="menuitem" data-first={first ? '' : undefined} onClick={onClick} className={cn('w-full h-10 px-2.5 rounded-control flex items-center gap-3 text-[15px] text-left hover:bg-white/[0.06] focus-visible:bg-white/[0.06] outline-none', danger ? 'text-rose' : 'text-regolith')}>
      <span className={danger ? 'text-rose' : 'text-dust'}>{icon}</span>
      {children}
    </button>
  );
}
