import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, Copy, ExternalLink, Headphones, ImagePlus, Link2, MessagesSquare, Search, X } from 'lucide-react';
import { del, errorMessage, get, patch, post, put, upload } from '../../lib/api';
import { cn, formatFull, formatWhen, plural } from '../../lib/format';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { displayName, jsonEq, roleColor, useStore } from '../../lib/store';
import { sigStyle } from '../../lib/signature';
import type { Channel, GuildBundle, Invite, Message } from '../../lib/types';
import { Limits, TIMEOUT_CHOICES } from '../../lib/types';
import { closeModal, copyText, openModal, toastError, useUI, type ModalSpec } from '../../lib/ui';
import { inviteUrl } from '../../lib/urls';
import { Avatar } from '../Avatar';
import { EmptyState } from '../chat/EmptyState';
import { useFadeEdges } from '../layout/bits';
import { MessageContent } from '../chat/MessageContent';
import { Button, Field, Input, Modal, Presence, Select, Spinner, Textarea } from '../ui';
import { GuildSettings } from '../settings/GuildSettings';
import { UserSettings } from '../settings/UserSettings';

export function ModalHost() {
  const modal = useUI((s) => s.modal);
  // Presence keeps the last modal on screen for its short exit after it's closed. Settings draw their
  // own sheet (SettingsShell), not a Modal, so they come and go as before.
  if (modal?.type === 'guildSettings' || modal?.type === 'userSettings') return renderModal(modal);
  return <Presence value={modal}>{renderModal}</Presence>;
}

function renderModal(modal: ModalSpec) {
  switch (modal.type) {
    case 'createGuild':
      return <CreateGuildModal />;
    case 'invite':
      return <InviteModal guildId={modal.guildId} />;
    case 'createChannel':
      return <CreateChannelModal guildId={modal.guildId} parentId={modal.parentId ?? null} kind={modal.kind} />;
    case 'channelSettings':
      return <ChannelSettingsModal channelId={modal.channelId} />;
    case 'guildSettings':
      return <GuildSettings guildId={modal.guildId} section={modal.section} />;
    case 'userSettings':
      return <UserSettings section={modal.section} />;
    case 'newDm':
      return <NewDmModal addTo={modal.addToChannelId} />;
    case 'image':
      return <ImageViewer spec={modal} />;
    case 'pins':
      return <PinsModal channelId={modal.channelId} />;
    case 'search':
      return <SearchModal channelId={modal.channelId} />;
    case 'confirm':
      return <ConfirmModal spec={modal} />;
    case 'moderate':
      return <ModerateModal spec={modal} />;
    case 'nickname':
      return <NicknameModal spec={modal} />;
    default:
      return null;
  }
}

function ConfirmModal({ spec }: { spec: Extract<ModalSpec, { type: 'confirm' }> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Asked from Settings: go back there afterwards instead of closing everything.
  const leave = () => (spec.back ? openModal(spec.back) : closeModal());
  return (
    <Modal onClose={leave} title={spec.title}>
      <div className="px-6 pt-2 pb-6">
        <div className="text-dust text-[15px]">{spec.body}</div>
        {error ? <p className="text-sm text-rose mt-3">{error}</p> : null}
        <div className="flex justify-end gap-2 mt-6">
          <Button variant="ghost" onClick={leave}>
            Cancel
          </Button>
          <Button
            variant={spec.danger ? 'danger' : 'primary'}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await spec.onConfirm();
                leave();
              } catch (err) {
                setError(errorMessage(err));
                setBusy(false);
              }
            }}
          >
            {spec.confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ time out / kick / ban

const DELETE_CHOICES: [number, string][] = [
  [0, 'Keep their messages'],
  [1, 'Delete the last hour'],
  [24, 'Delete the last day'],
  [168, 'Delete the last 7 days'],
];

function ModerateModal({ spec }: { spec: Extract<ModalSpec, { type: 'moderate' }> }) {
  const { guildId, userId, action } = spec;
  const name = useStore((s) => displayName(s, userId, guildId));
  const space = useStore((s) => s.guilds[guildId]?.name ?? 'the space');
  const [minutes, setMinutes] = useState(60);
  const [hours, setHours] = useState(0);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Opened from Space settings: go back there afterwards instead of closing everything.
  const leave = () => (spec.back ? openModal(spec.back) : closeModal());
  const title = action === 'timeout' ? `Time out ${name}?` : action === 'kick' ? `Remove ${name}?` : `Ban ${name}?`;
  const body =
    action === 'timeout'
      ? `They can still read and listen, but can’t send messages, react, talk or share their screen in ${space} until it ends.`
      : action === 'kick'
        ? `They’ll be removed from ${space}. They can come back with a new invite.`
        : `They’ll be removed from ${space} and can’t come back until someone unbans them.`;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const why = reason.trim();
      if (action === 'timeout') await put(`/guilds/${guildId}/members/${userId}/timeout`, { minutes, reason: why });
      else if (action === 'kick') await del(`/guilds/${guildId}/members/${userId}${why ? `?reason=${encodeURIComponent(why)}` : ''}`);
      else await put(`/guilds/${guildId}/bans/${userId}`, { reason: why, deleteMessageHours: hours });
      leave();
      spec.onDone?.();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={leave} title={title}>
      <div className="px-6 pt-2 pb-6 space-y-4">
        <p className="text-dust text-[15px]">{body}</p>
        {action === 'timeout' ? (
          <Field label="For how long">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TIMEOUT_CHOICES.map((c) => (
                <button
                  key={c.minutes}
                  type="button"
                  onClick={() => setMinutes(c.minutes)}
                  aria-pressed={minutes === c.minutes}
                  className={cn(
                    'h-10 rounded-lg text-sm border transition-colors',
                    minutes === c.minutes ? 'border-moon text-moon bg-moon/10' : 'border-night-5 text-dust hover:text-regolith',
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </Field>
        ) : null}
        {action === 'ban' ? (
          <Field label="Their recent messages">
            <Select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {DELETE_CHOICES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label="Reason (optional)" hint="Only people who manage the space see this, in its history.">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="What happened?" />
        </Field>
        {error ? <p className="text-sm text-rose">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={leave}>
            Cancel
          </Button>
          <Button variant={action === 'timeout' ? 'primary' : 'danger'} loading={busy} onClick={() => void go()}>
            {action === 'timeout' ? 'Time out' : action === 'kick' ? 'Remove' : 'Ban'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function NicknameModal({ spec }: { spec: Extract<ModalSpec, { type: 'nickname' }> }) {
  const { guildId, userId } = spec;
  const current = useStore((s) => s.members[guildId]?.[userId]?.nickname ?? '');
  const isMe = useStore((s) => s.me?.id === userId);
  const placeholder = useStore((s) => displayName(s, userId, null));
  const [nick, setNick] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => (spec.back ? openModal(spec.back) : closeModal());
  const save = async () => {
    setBusy(true);
    try {
      await patch(`/guilds/${guildId}/members/${isMe ? '@me' : userId}`, { nickname: nick.trim() || null });
      leave();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={leave} title="Change nickname">
      <div className="px-6 pb-6 pt-3 space-y-4">
        <p className="text-sm text-dust">Nicknames only show in this space. Leave it empty to use {isMe ? 'your' : 'their'} display name.</p>
        <Input value={nick} onChange={(e) => setNick(e.target.value)} maxLength={32} placeholder={placeholder} autoFocus onKeyDown={(e) => e.key === 'Enter' && void save()} />
        {error ? <p className="text-sm text-rose">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={leave}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ create / join server

/** A name you don't already have: "Kabra's space", else "Kabra's space 2", 3… (case doesn't count). */
function freeSpaceName(base: string) {
  const taken = new Set(Object.values(useStore.getState().guilds).map((g) => g.name.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

function CreateGuildModal() {
  const navigate = useNavigate();
  const me = useStore((s) => s.me);
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [name, setName] = useState(() => freeSpaceName(`${me?.displayName || me?.username}'s space`));
  const [icon, setIcon] = useState<File | null>(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iconUrl = useMemo(() => (icon ? URL.createObjectURL(icon) : null), [icon]);
  const fileRef = useRef<HTMLInputElement>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const g = await post<GuildBundle>('/guilds', { name: name.trim() });
      if (icon) {
        const fd = new FormData();
        fd.append('file', icon);
        await upload('POST', `/guilds/${g.guild.id}/icon`, fd).catch(toastError);
      }
      closeModal();
      navigate(`/channels/${g.guild.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const join = async () => {
    const code = link.trim().replace(/^.*\/invite\//, '').replace(/[/?#].*$/, '');
    if (!code) return;
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ guildId: string }>(`/invites/${encodeURIComponent(code)}`);
      closeModal();
      navigate(`/channels/${r.guildId}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal onClose={closeModal} title="New space">
      <div className="px-6 pb-6 pt-2">
        <div className="flex gap-1 p-1 rounded-control bg-night-0 mb-5">
          {(['create', 'join'] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={cn('flex-1 h-8 rounded-chip text-sm font-medium', mode === m ? 'bg-night-4 text-regolith' : 'text-dust hover:text-regolith')}
            >
              {m === 'create' ? 'Create one' : 'Join with a link'}
            </button>
          ))}
        </div>
        {mode === 'create' ? (
          <div className="space-y-5">
            <div className="flex justify-center">
              <button
                onClick={() => fileRef.current?.click()}
                className="w-20 h-20 rounded-full border-2 border-dashed border-night-6 flex flex-col items-center justify-center text-dust hover:border-moon hover:text-moon overflow-hidden"
                aria-label="Upload a picture for the space"
              >
                {iconUrl ? <img draggable={false} src={iconUrl} alt="" className="w-full h-full object-cover" /> : <ImagePlus size={26} />}
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => setIcon(e.target.files?.[0] ?? null)} />
            </div>
            <Field label="Space name">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={Limits.GUILD_NAME_MAX} autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim() && void create()} />
            </Field>
            {error ? <p className="text-sm text-rose">{error}</p> : null}
            <Button className="w-full" size="lg" onClick={() => void create()} loading={busy} disabled={!name.trim()}>
              Create space
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <Field label="Invite link" hint={`Looks like ${location.host}/invite/aB3dE5fG, or just the code.`}>
              <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste the link here" autoFocus onKeyDown={(e) => e.key === 'Enter' && void join()} />
            </Field>
            {error ? <p className="text-sm text-rose">{error}</p> : null}
            <Button className="w-full" size="lg" onClick={() => void join()} loading={busy} disabled={!link.trim()}>
              Join space
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ invites

const AGES: [number, string][] = [
  [1800, '30 minutes'],
  [3600, '1 hour'],
  [21600, '6 hours'],
  [86400, '1 day'],
  [604800, '7 days'],
  [0, 'Never'],
];
const USES: [number, string][] = [
  [0, 'Any number of times'],
  [1, 'Once'],
  [5, '5 times'],
  [10, '10 times'],
  [25, '25 times'],
  [100, '100 times'],
];

/** "expires in 7 days (Saturday, Dec 26)", "expires in 6 hours": words, not an all-number date */
function expiresLabel(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'has expired';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `expires in ${plural(Math.max(1, mins), 'minute')}`;
  const hours = Math.round(ms / 3600000);
  if (hours < 24) return `expires in ${plural(hours, 'hour')}`;
  const day = new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  return `expires in ${plural(Math.round(ms / 86400000), 'day')} (${day})`;
}

function InviteModal({ guildId }: { guildId: string }) {
  const guild = useStore((s) => s.guilds[guildId]);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [age, setAge] = useState(604800);
  const [uses, setUses] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const linkRef = useRef<HTMLDivElement>(null);
  const make = async (maxAgeSeconds: number, maxUses: number) => {
    setError(null);
    try {
      setInvite(await post<Invite>(`/guilds/${guildId}/invites`, { maxAgeSeconds, maxUses }));
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  useEffect(() => {
    // Reuse a link you made before (no use limit, still good for a day or more) instead of making a
    // new one every time this opens. That's what used to pile up dozens of invites.
    let cancelled = false;
    void (async () => {
      const myId = useStore.getState().me?.id;
      const mine = await get<Invite[]>(`/guilds/${guildId}/invites`).catch(() => [] as Invite[]);
      const reusable = mine.find(
        (i) => i.inviterId === myId && !i.maxUses && (!i.expiresAt || Date.parse(i.expiresAt) - Date.now() > 86_400_000),
      );
      if (cancelled) return;
      if (reusable) setInvite(reusable);
      else await make(604800, 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [guildId]); // eslint-disable-line react-hooks/exhaustive-deps

  const url = invite ? inviteUrl(invite.code) : '';
  return (
    <Modal onClose={closeModal} title={`Invite friends to ${guild?.name ?? 'the space'}`}>
      <div className="px-6 pb-6 pt-2 space-y-4">
        <p className="text-sm text-dust">Send this link to a friend. They can make an account and join in one step.</p>
        <div className="flex gap-2 items-stretch">
          <div
            ref={linkRef}
            className="flex-1 min-w-0 h-11 rounded-control bg-night-0/70 border border-white/[0.08] px-3.5 flex items-center font-mono text-[14.5px] select-all cursor-text"
            aria-label="Invite link"
          >
            {/* the address can shrink, the code can't: it's the part that matters */}
            {invite ? (
              <>
                <span className="sr-only">{location.protocol}//</span>
                <span className="truncate text-dust">{location.host}/invite/</span>
                <span className="shrink-0 text-regolith">{invite.code}</span>
              </>
            ) : (
              <span className="truncate text-shade">Making a link…</span>
            )}
          </div>
          <Button
            onClick={async () => {
              if (await copyText(url, 'Invite link copied')) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } else if (linkRef.current) {
                const range = document.createRange();
                range.selectNodeContents(linkRef.current);
                const sel = window.getSelection();
                sel?.removeAllRanges();
                sel?.addRange(range);
              }
            }}
            disabled={!url}
            variant={copied ? 'success' : 'primary'}
            className="h-11"
          >
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        {/* what this link does, right under it, so it's never mistaken for the choices below (those are for a new link) */}
        <p className="-mt-2 text-xs text-shade min-h-4">
          {invite ? `This link ${invite.expiresAt ? expiresLabel(invite.expiresAt) : 'never expires'}${invite.maxUses ? ` and works ${invite.maxUses === 1 ? 'once' : `${invite.maxUses} times`}` : ''}.` : ''}
        </p>
        <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[var(--line)]">
          <Field label="New link expires after">
            <Select value={age} onChange={(e) => setAge(Number(e.target.value))}>
              {AGES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="New link works">
            <Select value={uses} onChange={(e) => setUses(Number(e.target.value))}>
              {USES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {error ? <p className="text-sm text-rose">{error}</p> : null}
        <div className="flex justify-end items-center">
          <Button variant="secondary" size="sm" onClick={() => void make(age, uses)}>
            <Link2 size={15} /> Make a new link
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ channels

function CreateChannelModal({ guildId, parentId, kind }: { guildId: string; parentId: string | null; kind?: 'text' | 'voice' | 'category' }) {
  const navigate = useNavigate();
  const categories = useStore((s) => Object.values(s.channels).filter((c) => c.guildId === guildId && c.type === 'category').sort((a, b) => a.position - b.position), jsonEq);
  const [type, setType] = useState<'text' | 'voice' | 'category'>(kind ?? 'text');
  const [name, setName] = useState('');
  const [parent, setParent] = useState<string>(parentId ?? categories[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCat = type === 'category';
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const ch = await post<Channel>(`/guilds/${guildId}/channels`, { name, type, parentId: isCat ? null : parent || null });
      closeModal();
      if (ch.type === 'text') navigate(`/channels/${guildId}/${ch.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={closeModal} title={isCat ? 'New section' : 'New topic or room'}>
      <div className="px-6 pb-6 pt-2 space-y-4">
        {!isCat ? (
          <div className="space-y-2" role="radiogroup" aria-label="Kind">
            {(['text', 'voice'] as const).map((t) => (
              <button
                key={t}
                role="radio"
                aria-checked={type === t}
                onClick={() => setType(t)}
                className={cn('w-full flex items-center gap-3 p-3 rounded-control text-left border transition-colors duration-150', type === t ? 'bg-night-4 border-moon/40' : 'bg-transparent border-[var(--line)] hover:bg-night-3')}
              >
                {t === 'text' ? <MessagesSquare size={22} className="text-dust" /> : <Headphones size={22} className="text-dust" />}
                <span className="flex-1">
                  <span className="block font-medium">{t === 'text' ? 'Topic' : 'Room'}</span>
                  <span className="block text-xs text-dust">{t === 'text' ? 'A place to chat: messages, pictures, GIFs, links' : 'Hang out: talk, video, share your screen'}</span>
                </span>
                <span className={cn('w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0', type === t ? 'border-moon' : 'border-shade')}>
                  {type === t ? <span className="w-1.5 h-1.5 rounded-full bg-moon" /> : null}
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <Field label={isCat ? 'Section name' : 'Name'}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={Limits.CHANNEL_NAME_MAX}
            placeholder={isCat ? 'Games' : type === 'text' ? 'new-topic' : 'Hangout'}
            autoFocus
            onKeyDown={(e) => e.key === 'Enter' && name.trim() && void create()}
          />
        </Field>
        {!isCat && categories.length ? (
          <Field label="Section">
            <Select value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">No section</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {error ? <p className="text-sm text-rose">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button onClick={() => void create()} loading={busy} disabled={!name.trim()}>
            {isCat ? 'Create section' : type === 'text' ? 'Create topic' : 'Create room'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ChannelSettingsModal({ channelId }: { channelId: string }) {
  const navigate = useNavigate();
  const channel = useStore((s) => s.channels[channelId]);
  const categories = useStore(
    (s) => Object.values(s.channels).filter((c) => c.guildId === channel?.guildId && c.type === 'category').sort((a, b) => a.position - b.position),
    jsonEq,
  );
  const perms = useGuildPerms(channel?.guildId);
  const [name, setName] = useState(channel?.name ?? '');
  const [topic, setTopic] = useState(channel?.topic ?? '');
  const [parent, setParent] = useState(channel?.parentId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!channel) return null;
  const isCat = channel.type === 'category';
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await patch(`/channels/${channel.id}`, { name, topic, ...(isCat ? {} : { parentId: parent || null }) });
      closeModal();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  const remove = () =>
    useUI.setState({
      modal: {
        type: 'confirm',
        title: `Delete ${isCat ? 'this section' : channel.name}?`,
        body: isCat ? 'The topics and rooms inside will stay, just without a section.' : 'Every message in it will be gone for good.',
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: async () => {
          await del(`/channels/${channel.id}`);
          if (location.pathname.endsWith(channel.id)) navigate(`/channels/${channel.guildId}`);
        },
      },
    });
  return (
    <Modal onClose={closeModal} title={isCat ? 'Edit section' : channel.type === 'voice' ? 'Edit room' : 'Edit topic'}>
      <div className="px-6 pb-6 pt-2 space-y-4">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={Limits.CHANNEL_NAME_MAX} autoFocus />
        </Field>
        {channel.type === 'text' ? (
          <Field label="Description" hint="A short line about what this is for.">
            <Textarea value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={Limits.TOPIC_MAX} rows={3} />
          </Field>
        ) : null}
        {!isCat ? (
          <Field label="Section">
            <Select value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">No section</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {error ? <p className="text-sm text-rose">{error}</p> : null}
        <div className="flex justify-between gap-2 pt-2">
          {can(perms, Permissions.MANAGE_CHANNELS) ? (
            <Button variant="ghost" className="text-rose hover:text-rose" onClick={remove}>
              Delete
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={closeModal}>
              Cancel
            </Button>
            <Button onClick={() => void save()} loading={busy}>
              Save changes
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ DMs

function NewDmModal({ addTo }: { addTo?: string }) {
  const navigate = useNavigate();
  const people = useStore((s) => {
    const me = s.me?.id;
    const ids = new Set<string>();
    for (const [id, r] of Object.entries(s.relationships)) if (r.type === 'friend') ids.add(id);
    for (const m of Object.values(s.members)) for (const id of Object.keys(m)) ids.add(id);
    if (me) ids.delete(me);
    const existing = addTo ? (s.channels[addTo]?.recipientIds ?? []) : [];
    return [...ids]
      .filter((id) => !existing.includes(id) && s.users[id])
      .map((id) => ({ id, name: displayName(s, id, null), username: s.users[id].username, custom: s.users[id].customStatus ?? '', friend: s.relationships[id]?.type === 'friend' }))
      .sort((a, b) => Number(b.friend) - Number(a.friend) || a.name.localeCompare(b.name));
  }, jsonEq);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const shown = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.username.includes(q.toLowerCase()));
  const max = Limits.GROUP_DM_MAX - 1;
  // the list fades at the bottom while more people are below (it used to stop dead after the sixth)
  const list = useRef<HTMLDivElement>(null);
  useFadeEdges(list, 'y');
  const go = async () => {
    if (!picked.length) return;
    setBusy(true);
    try {
      if (addTo) {
        for (const id of picked) await put(`/channels/${addTo}/recipients/${id}`);
        closeModal();
      } else {
        const ch = await post<Channel>('/users/@me/channels', { recipientIds: picked });
        closeModal();
        navigate(`/channels/@me/${ch.id}`);
      }
    } catch (err) {
      toastError(err);
      setBusy(false);
    }
  };
  return (
    <Modal onClose={closeModal} title={addTo ? 'Add people to the group' : 'New chat'}>
      <div className="px-6 pb-6 pt-2">
        <p className="text-sm text-dust mb-3">{addTo ? 'Pick who to add.' : `Pick one person to chat with, or up to ${max} for a group.`}</p>
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-shade" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" className="pl-9" autoFocus />
        </div>
        <div ref={list} className="max-h-72 overflow-y-auto scroll-thin -mx-2">
          {shown.length === 0 ? <p className="text-sm text-shade text-center py-6">Nobody here yet. Add friends or join a space first.</p> : null}
          {shown.map((p) => {
            const on = picked.includes(p.id);
            return (
              <button
                key={p.id}
                onClick={() => setPicked((x) => (on ? x.filter((y) => y !== p.id) : x.length >= max ? x : [...x, p.id]))}
                className="w-full flex items-center gap-3 px-2 h-[52px] rounded-control hover:bg-night-3 text-left"
              >
                <Avatar userId={p.id} size={36} status />
                {/* the same second line as Friends and People: their status if they set one */}
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-[15px] font-medium">{p.name}</span>
                  {p.custom ? <span className="block text-[14.5px] leading-5 text-shade truncate">{p.custom}</span> : null}
                </span>
                <span className={cn('w-5 h-5 rounded-md border-2 flex items-center justify-center', on ? 'bg-moon border-moon text-ink' : 'border-night-6')}>
                  {on ? <Check size={14} /> : null}
                </span>
              </button>
            );
          })}
        </div>
        <Button className="w-full mt-4" size="lg" onClick={() => void go()} loading={busy} disabled={!picked.length}>
          {addTo ? `Add ${picked.length || ''}`.trim() : picked.length > 1 ? 'Start group chat' : 'Start chat'}
        </Button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ media + pins

function ImageViewer({ spec }: { spec: Extract<ModalSpec, { type: 'image' }> }) {
  return (
    <Modal onClose={closeModal} bare label={spec.name ? `Picture: ${spec.name}` : 'Picture'}>
      <div className="flex flex-col items-center gap-3" onClick={closeModal}>
        <img draggable={false} src={spec.src} alt={spec.name ?? ''} className="max-w-[92vw] max-h-[82vh] object-contain rounded-lg" onClick={(e) => e.stopPropagation()} />
        {/* padding so the round focus rings aren't cut off by the viewer's edge */}
        <div className="flex gap-2 text-sm p-1" onClick={(e) => e.stopPropagation()}>
          <a href={spec.original ?? spec.src} target="_blank" rel="noopener noreferrer" className="press h-9 px-3.5 rounded-full text-dust hover:text-regolith hover:bg-white/[0.07] inline-flex items-center gap-1.5">
            <ExternalLink size={15} /> Open original
          </a>
          <button onClick={closeModal} className="press h-9 px-3.5 rounded-full text-dust hover:text-regolith hover:bg-white/[0.07] inline-flex items-center gap-1.5">
            <X size={15} /> Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

function PinsModal({ channelId }: { channelId: string }) {
  const navigate = useNavigate();
  const channel = useStore((s) => s.channels[channelId]);
  const perms = useGuildPerms(channel?.guildId);
  const [pins, setPins] = useState<Message[] | null>(null);
  useEffect(() => {
    get<Message[]>(`/channels/${channelId}/pins`).then(setPins).catch((e) => {
      toastError(e);
      setPins([]);
    });
  }, [channelId]);
  const canUnpin = !channel?.guildId || can(perms, Permissions.MANAGE_MESSAGES);
  return (
    <Modal onClose={closeModal} title="Pinned messages" wide>
      <div className="px-6 pb-6 pt-3 max-h-[70vh] overflow-y-auto scroll-thin space-y-2">
        {!pins ? (
          <div className="flex justify-center py-8 text-shade">
            <Spinner />
          </div>
        ) : pins.length === 0 ? (
          <EmptyState title="Nothing pinned yet">
            Keep the good ones close: pin a message from its ⋯ menu and it will wait for you here.
          </EmptyState>
        ) : (
          pins.map((m) => (
            <div key={m.id} className="group rounded-card bg-night-1 px-3 py-2.5 flex items-start gap-3">
              <Avatar userId={m.authorId} size={36} />
              <div className="flex-1 min-w-0">
                <ResultHead m={m} guildId={channel?.guildId ?? null} />
                {m.content ? <MessageContent content={m.content} guildId={channel?.guildId ?? null} /> : <span className="text-sm text-shade">Attachment</span>}
              </div>
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    closeModal();
                    navigate(channel?.guildId ? `/channels/${channel.guildId}/${channelId}` : `/channels/@me/${channelId}`);
                    setTimeout(() => window.dispatchEvent(new CustomEvent('themoon:jump', { detail: { channelId, messageId: m.id } })), 300);
                  }}
                >
                  Jump
                </Button>
                {canUnpin ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      try {
                        await del(`/channels/${channelId}/pins/${m.id}`);
                        setPins((p) => (p ?? []).filter((x) => x.id !== m.id));
                      } catch (err) {
                        toastError(err);
                      }
                    }}
                  >
                    Unpin
                  </Button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}

/** Name in the person's color (like in chat) and when they said it. */
function ResultHead({ m, guildId }: { m: Message; guildId: string | null }) {
  const name = useStore((s) => displayName(s, m.authorId, guildId));
  const color = useStore((s) => roleColor(s, guildId, m.authorId));
  return (
    <div className="flex items-baseline gap-2 min-w-0">
      <span className={cn('font-medium truncate', !color && 'sig-text')} style={color ? { color } : sigStyle(m.authorId)}>
        {name}
      </span>
      <span className="text-xs text-shade shrink-0" title={formatFull(m.createdAt)}>
        {formatWhen(m.createdAt)}
      </span>
    </div>
  );
}

function SearchModal({ channelId }: { channelId: string }) {
  const navigate = useNavigate();
  const channel = useStore((s) => s.channels[channelId]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Message[] | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const text = query.trim();
  const where = channel?.type === 'text' ? channel.name : 'this conversation';

  useEffect(() => {
    const my = ++seq.current;
    if (!text) {
      setResults(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      get<Message[]>(`/channels/${channelId}/search?q=${encodeURIComponent(text)}`)
        .then((found) => {
          if (seq.current === my) setResults(found);
        })
        .catch((err) => {
          if (seq.current !== my) return;
          toastError(err);
          setResults([]);
        })
        .finally(() => {
          if (seq.current === my) setLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [text, channelId]);

  const jump = (m: Message) => {
    closeModal();
    navigate(channel?.guildId ? `/channels/${channel.guildId}/${channelId}` : `/channels/@me/${channelId}`);
    setTimeout(() => window.dispatchEvent(new CustomEvent('themoon:jump', { detail: { channelId, messageId: m.id } })), 300);
  };

  return (
    <Modal onClose={closeModal} title="Search messages" wide>
      <div className="px-6 pt-2">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-shade pointer-events-none" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${where}`}
            aria-label="Search messages"
            maxLength={100}
            className="pl-9"
          />
        </div>
      </div>
      <div className="px-6 pb-6 pt-3 max-h-[60vh] overflow-y-auto scroll-thin space-y-2" aria-live="polite">
        {!text ? (
          <p className="text-sm text-shade text-center py-8">Type a word or phrase to find messages in {where}.</p>
        ) : loading && !results ? (
          <div className="flex justify-center py-8 text-shade">
            <Spinner />
          </div>
        ) : results && results.length === 0 ? (
          <EmptyState
            title="Nothing found"
            action={
              <Button size="sm" variant="secondary" onClick={() => setQuery('')}>
                Clear search
              </Button>
            }
          >
            No messages with “{text}” here. Try another word, or fewer of them.
          </EmptyState>
        ) : (
          <>
            {results?.map((m) => (
              <div key={m.id} className="rounded-card bg-night-1 px-3 py-2.5 flex items-start gap-3">
                <Avatar userId={m.authorId} size={36} />
                <div className="flex-1 min-w-0">
                  <ResultHead m={m} guildId={channel?.guildId ?? null} />
                  <MessageContent content={m.content} guildId={channel?.guildId ?? null} />
                </div>
                <Button size="sm" variant="secondary" className="shrink-0" onClick={() => jump(m)}>
                  Jump
                </Button>
              </div>
            ))}
            {results && results.length >= 25 ? <p className="text-xs text-shade text-center pt-1">Showing the 25 newest matches. Add more words to narrow it down.</p> : null}
          </>
        )}
      </div>
    </Modal>
  );
}
