import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowDown, ArrowUp, Ban as BanIcon, Check, Copy, Crown, History as HistoryIcon, ImagePlus, Link2, Plus, Search, Settings2, Smile, Tags, Trash2, UserRound, Users, X } from 'lucide-react';
import { del, errorMessage, get, patch, post, put, upload } from '../../lib/api';
import { cn, colorHex, formatDate, formatStamp, hexToInt, plural, timeoutEnds } from '../../lib/format';
import { useQuery } from '../../lib/phone';
import { can, canModerate, highestPosition, Permissions, useGuildPerms } from '../../lib/perms';
import { displayName, getState, jsonEq, useStore } from '../../lib/store';
import type { AuditEntry, Ban, CustomEmoji, Invite, PublicUser, Role } from '../../lib/types';
import { EMOJI_NAME_REGEX, Limits, PERMISSION_INFO, TIMEOUT_CHOICES, isTimedOut } from '../../lib/types';
import { closeModal, confirmDialog, copyText, openModal, toast, toastError } from '../../lib/ui';
import { emojiUrl, inviteUrl } from '../../lib/urls';
import { PictureFramer } from './PictureFramer';
import { Avatar, GuildIcon } from '../Avatar';
import { Button, Field, Input, MenuList, Popover, Switch, openContextMenu, type MenuItem } from '../ui';
import { Card, SaveBar, SectionTitle, SettingRow, SettingsShell, SWATCHES } from './SettingsShell';
import { moderationItems } from '../profile/personMenu';

export function GuildSettings({ guildId, section }: { guildId: string; section?: string }) {
  const guild = useStore((s) => s.guilds[guildId]);
  const perms = useGuildPerms(guildId);
  const isOwner = useStore((s) => s.guilds[guildId]?.ownerId === s.me?.id);
  // "delete" used to be its own tab; it now lives at the bottom of Overview
  const [active, setActive] = useState(section === 'delete' ? 'overview' : (section ?? 'overview'));
  if (!guild) return null;
  const i = (Icon: typeof Users) => <Icon size={17} />;
  const space = [
    ...(can(perms, Permissions.MANAGE_GUILD) ? [{ key: 'overview', label: 'Overview', icon: i(Settings2) }] : []),
    ...(can(perms, Permissions.MANAGE_ROLES) ? [{ key: 'roles', label: 'Roles', icon: i(Tags) }] : []),
    ...(can(perms, Permissions.MANAGE_EMOJIS) ? [{ key: 'emoji', label: 'Emoji', icon: i(Smile) }] : []),
    ...(can(perms, Permissions.MANAGE_GUILD) || can(perms, Permissions.CREATE_INVITE) ? [{ key: 'invites', label: 'Invites', icon: i(Link2) }] : []),
  ];
  const people = [
    { key: 'members', label: 'People', icon: i(Users) },
    ...(can(perms, Permissions.BAN_MEMBERS) ? [{ key: 'bans', label: 'Bans', icon: i(BanIcon) }] : []),
    ...(canSeeHistory(perms) ? [{ key: 'history', label: 'History', icon: i(HistoryIcon) }] : []),
  ];
  const yours = [{ key: 'myprofile', label: 'My profile here', icon: i(UserRound) }];
  const items = [...space, ...people, ...yours];
  const current = items.some((it) => it.key === active) ? active : items[0].key;
  const groups = [
    { title: 'This space', items: space },
    { title: 'People', items: people },
    { title: 'Just you', items: yours },
  ];
  return (
    <SettingsShell
      title={guild.name}
      icon={<GuildIcon guild={guild} size={32} />}
      groups={groups}
      active={current}
      onSelect={setActive}
      onClose={closeModal}
      startOnList={!section}
    >
      {current === 'overview' ? <Overview guildId={guildId} isOwner={isOwner} /> : null}
      {current === 'roles' ? <Roles guildId={guildId} /> : null}
      {current === 'emoji' ? <Emojis guildId={guildId} /> : null}
      {current === 'members' ? <Members guildId={guildId} /> : null}
      {current === 'invites' ? <Invites guildId={guildId} /> : null}
      {current === 'bans' ? <Bans guildId={guildId} /> : null}
      {current === 'history' ? <History guildId={guildId} /> : null}
      {current === 'myprofile' ? <MyServerProfile guildId={guildId} /> : null}
    </SettingsShell>
  );
}

// ------------------------------------------------------------------ overview

function Overview({ guildId, isOwner }: { guildId: string; isOwner: boolean }) {
  const guild = useStore((s) => s.guilds[guildId])!;
  const [name, setName] = useState(guild.name);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await patch(`/guilds/${guildId}`, { name: name.trim() });
      toast('Saved', 'success');
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  const [framing, setFraming] = useState(false);
  return (
    <>
      <SectionTitle>Overview</SectionTitle>
      <Card className="flex flex-col sm:flex-row gap-6 sm:items-center">
        <div className="flex flex-col items-start gap-3 shrink-0">
          <GuildIcon guild={guild} size={96} animate />
          <div className="flex gap-1.5">
            <Button size="sm" variant="secondary" title="GIFs stay moving" onClick={() => setFraming(true)}>
              <ImagePlus size={15} /> {guild.icon ? 'Change' : 'Upload'}
            </Button>
            {guild.icon ? (
              <Button size="sm" variant="secondary" onClick={() => del(`/guilds/${guildId}/icon`).catch(toastError)}>
                Remove
              </Button>
            ) : null}
          </div>
          {framing ? (
            <PictureFramer kind="icon" endpoint={`/guilds/${guildId}/icon`} gifEndpoint={`/guilds/${guildId}/icon/gif`} name={guild.name} ownerId={guild.id} onClose={() => setFraming(false)} />
          ) : null}
        </div>
        <div className="flex-1 min-w-0 max-w-md">
          <Field label="Space name" hint="Everyone in the space sees it.">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={Limits.GUILD_NAME_MAX} />
          </Field>
        </div>
      </Card>
      <SaveBar show={name !== guild.name} onSave={() => void save()} onReset={() => setName(guild.name)} busy={busy} disabled={!name.trim()} />
      {isOwner ? <DeleteGuild guildId={guildId} /> : null}
    </>
  );
}

// ------------------------------------------------------------------ roles

function ColorPicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <button onClick={() => onChange(null)} className={cn('w-9 h-9 rounded-md border-2 text-[12.5px] text-dust bg-night-3', value === null ? 'border-regolith' : 'border-night-5')} aria-label="No color">
        None
      </button>
      {SWATCHES.map((c) => (
        <button key={c} onClick={() => onChange(c)} className={cn('w-9 h-9 rounded-md border-2 flex items-center justify-center', value === c ? 'border-regolith' : 'border-transparent')} style={{ background: colorHex(c) }} aria-label={`Color ${colorHex(c)}`}>
          {value === c ? <Check size={15} className="text-ink" /> : null}
        </button>
      ))}
      <label className="w-9 h-9 rounded-md border-2 border-dashed border-night-6 relative cursor-pointer" style={value !== null && !SWATCHES.includes(value) ? { background: colorHex(value) } : undefined} title="Custom color">
        <input type="color" value={colorHex(value) ?? '#a3a3a3'} onChange={(e) => onChange(hexToInt(e.target.value))} className="absolute inset-0 opacity-0 cursor-pointer" aria-label="Custom color" />
      </label>
    </div>
  );
}

function Roles({ guildId }: { guildId: string }) {
  const roles = useStore((s) => Object.values(s.roles[guildId] ?? {}).sort((a, b) => b.position - a.position), jsonEq);
  const counts = useStore((s) => {
    const c: Record<string, number> = {};
    for (const m of Object.values(s.members[guildId] ?? {})) for (const r of m.roles) c[r] = (c[r] ?? 0) + 1;
    return c;
  }, jsonEq);
  const myHighest = useStore((s) => (s.me ? highestPosition(s, guildId, s.me.id) : 0));
  const myPerms = useGuildPerms(guildId);
  const [sel, setSel] = useState<string | null>(null);
  const editable = (r: Role) => r.isDefault || r.position < myHighest;
  // with room for both, the first role you can change is already open instead of an empty half
  const wide = useQuery('(min-width: 768px)');
  const role = roles.find((r) => r.id === sel) ?? (wide ? (roles.find(editable) ?? roles[0]) : undefined) ?? null;

  const create = async () => {
    try {
      const r = await post<Role>(`/guilds/${guildId}/roles`, { name: 'new role' });
      setSel(r.id);
    } catch (err) {
      toastError(err);
    }
  };
  const move = async (r: Role, dir: -1 | 1) => {
    const list = roles.filter((x) => !x.isDefault);
    const i = list.findIndex((x) => x.id === r.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const order = list.map((x) => x.id);
    [order[i], order[j]] = [order[j], order[i]];
    try {
      await patch(`/guilds/${guildId}/roles`, { order });
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <>
      <SectionTitle sub="Roles give people colored names and permissions. Higher roles win when colors clash, and people can only manage roles below their own.">Roles</SectionTitle>
      <div className="flex flex-col md:flex-row gap-6">
        <div className="md:w-60 shrink-0">
          <Button size="sm" className="w-full mb-3" onClick={() => void create()}>
            <Plus size={15} /> Create role
          </Button>
          <div className="space-y-0.5">
            {roles.map((r) => {
              const nonDefault = roles.filter((x) => !x.isDefault);
              const idx = nonDefault.findIndex((x) => x.id === r.id);
              return (
                <div key={r.id} className={cn('group flex items-center gap-2 h-9 px-2 rounded-md cursor-pointer', role?.id === r.id ? 'bg-night-4' : 'hover:bg-night-3')} onClick={() => setSel(r.id)}>
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: colorHex(r.color) ?? 'var(--color-dust)' }} />
                  <span className="flex-1 truncate text-sm">{r.isDefault ? 'Everyone' : r.name}</span>
                  {!r.isDefault ? <span className="text-xs text-shade tabular-nums">{counts[r.id] ?? 0}</span> : null}
                  {!r.isDefault && editable(r) ? (
                    <span className="hidden group-hover:flex">
                      <button aria-label="Move up" disabled={idx <= 0 || !editable(nonDefault[idx - 1])} onClick={(e) => (e.stopPropagation(), void move(r, -1))} className="text-shade hover:text-regolith disabled:opacity-30">
                        <ArrowUp size={14} />
                      </button>
                      <button aria-label="Move down" disabled={idx >= nonDefault.length - 1} onClick={(e) => (e.stopPropagation(), void move(r, 1))} className="text-shade hover:text-regolith disabled:opacity-30">
                        <ArrowDown size={14} />
                      </button>
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex-1 min-w-0">
          {role ? (
            <RoleEditor key={role.id} guildId={guildId} role={role} canEdit={editable(role)} myPerms={myPerms} onDeleted={() => setSel(null)} />
          ) : (
            <Card>
              <p className="text-dust text-sm">Pick a role to edit it. The Everyone role sets what everybody can do by default.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function RoleEditor({ guildId, role, canEdit, myPerms, onDeleted }: { guildId: string; role: Role; canEdit: boolean; myPerms: number; onDeleted: () => void }) {
  const [name, setName] = useState(role.name);
  const [color, setColor] = useState<number | null>(role.color);
  const [permissions, setPermissions] = useState(role.permissions);
  const [hoist, setHoist] = useState(role.hoist);
  const [mentionable, setMentionable] = useState(role.mentionable);
  const [busy, setBusy] = useState(false);
  const dirty = name !== role.name || color !== role.color || permissions !== role.permissions || hoist !== role.hoist || mentionable !== role.mentionable;
  const isOwner = getState().guilds[guildId]?.ownerId === getState().me?.id;

  const save = async () => {
    setBusy(true);
    try {
      await patch(`/guilds/${guildId}/roles/${role.id}`, { name, color, permissions, hoist, mentionable });
      toast('Role saved', 'success');
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    confirmDialog({
      back: { type: 'guildSettings', guildId, section: 'roles' },
      title: `Delete the ${role.name} role?`,
      body: 'People with it will lose its color and permissions.',
      confirmLabel: 'Delete role',
      danger: true,
      onConfirm: async () => {
        await del(`/guilds/${guildId}/roles/${role.id}`);
        onDeleted();
      },
    });

  return (
    <div className="space-y-6">
      {!canEdit ? <p className="text-sm text-amber">This role is at or above your highest role, so you can only look at it.</p> : null}
      {!role.isDefault ? (
        <>
          <Field label="Role name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={Limits.ROLE_NAME_MAX} disabled={!canEdit} />
          </Field>
          <div>
            <div className="text-[14.5px] font-medium text-dust mb-1.5">Color</div>
            <ColorPicker value={color} onChange={(v) => canEdit && setColor(v)} />
          </div>
          <div className="divide-y divide-white/5">
            <div className="flex items-center justify-between py-3">
              <div>
                <div className="text-[15px]">Show as their own group in People</div>
                <div className="text-[14.5px] text-dust">Online people with this role get their own group.</div>
              </div>
              <Switch checked={hoist} onChange={setHoist} disabled={!canEdit} label="Show separately" />
            </div>
            <div className="flex items-center justify-between py-3">
              <div>
                <div className="text-[15px]">Anyone can @mention this role</div>
                <div className="text-[14.5px] text-dust">People with “Mention everyone” can always mention it.</div>
              </div>
              <Switch checked={mentionable} onChange={setMentionable} disabled={!canEdit} label="Mentionable" />
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm text-dust">These are the permissions everybody in the space gets.</p>
      )}
      <div>
        <h3 className="text-base font-semibold mb-1">Permissions</h3>
        <div className="divide-y divide-white/5">
          {PERMISSION_INFO.map((p) => {
            const bit = Permissions[p.key];
            const on = (permissions & bit) === bit;
            // You can always take a power away; you can only give powers you have yourself.
            const allowed = canEdit && (isOwner || on || can(myPerms, bit));
            return (
              <div key={p.key} className="flex items-start gap-4 py-3">
                <div className="flex-1">
                  <div className="text-[15px]">{p.label}</div>
                  <div className="text-[14.5px] text-dust">{p.description}</div>
                </div>
                <Switch checked={on} onChange={(v) => setPermissions(v ? permissions | bit : permissions & ~bit)} disabled={!allowed} label={p.label} />
              </div>
            );
          })}
        </div>
      </div>
      <SaveBar
        show={canEdit && dirty}
        onSave={() => void save()}
        onReset={() => {
          setName(role.name);
          setColor(role.color);
          setPermissions(role.permissions);
          setHoist(role.hoist);
          setMentionable(role.mentionable);
        }}
        busy={busy}
      />
      {canEdit && !role.isDefault ? (
        <div className="pt-2">
          <Button variant="secondary" size="sm" className="text-rose hover:text-rose" onClick={remove}>
            <Trash2 size={15} /> Delete role
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ emoji

function Emojis({ guildId }: { guildId: string }) {
  const emojis = useStore((s) => Object.values(s.emojis[guildId] ?? {}).sort((a, b) => a.name.localeCompare(b.name)), jsonEq);
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  const ref = useRef<HTMLInputElement>(null);

  const pick = (f: File) => {
    setFile(f);
    if (!name) setName(f.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32));
  };
  const add = async () => {
    if (!file) return;
    if (!EMOJI_NAME_REGEX.test(name) || name.length < 2) {
      setError('Names need 2–32 letters, numbers or _');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('name', name);
      fd.append('file', file);
      await upload<CustomEmoji>('POST', `/guilds/${guildId}/emojis`, fd);
      setFile(null);
      setName('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <SectionTitle sub={`Up to ${Limits.MAX_GUILD_EMOJIS} emojis. Square images look best. Animated GIFs work too. Everyone in this space can use them.`}>Emoji</SectionTitle>
      <Card className="flex flex-col sm:flex-row gap-4 sm:items-end">
        <button onClick={() => ref.current?.click()} className="w-16 h-16 shrink-0 rounded-lg border-2 border-dashed border-night-6 flex items-center justify-center text-dust hover:text-moon hover:border-moon overflow-hidden" aria-label="Choose emoji image">
          {preview ? <img src={preview} alt="" className="w-12 h-12 object-contain" /> : <ImagePlus size={22} />}
        </button>
        <input ref={ref} type="file" accept="image/png,image/gif,image/webp,image/jpeg" hidden onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9_]/g, '_'))} maxLength={32} placeholder="e.g. moon_cat" />
        </Field>
        <Button onClick={() => void add()} loading={busy} disabled={!file || !name}>
          Upload emoji
        </Button>
      </Card>
      {error ? <p className="text-sm text-rose mt-2">{error}</p> : null}
      <div className="mt-6 grid gap-1">
        {emojis.map((e) => (
          <EmojiRow key={e.id} e={e} guildId={guildId} />
        ))}
        {!emojis.length ? <p className="text-sm text-shade">No custom emojis yet.</p> : null}
      </div>
    </>
  );
}

function EmojiRow({ e, guildId }: { e: CustomEmoji; guildId: string }) {
  const [name, setName] = useState(e.name);
  const by = useStore((s) => (e.creatorId ? displayName(s, e.creatorId, guildId) : ''));
  const save = () => name !== e.name && patch(`/guilds/${guildId}/emojis/${e.id}`, { name }).catch((err) => {
    toastError(err);
    setName(e.name);
  });
  return (
    <div className="group flex items-center gap-4 p-2 rounded-lg hover:bg-night-1">
      <img src={emojiUrl(e.id, e.animated)} alt="" className="w-8 h-8 object-contain" />
      <input value={name} onChange={(ev) => setName(ev.target.value.replace(/[^A-Za-z0-9_]/g, '_'))} onBlur={save} onKeyDown={(ev) => ev.key === 'Enter' && (ev.currentTarget as HTMLInputElement).blur()} className="flex-1 bg-transparent outline-none rounded px-2 h-8 focus:bg-night-0 text-[15px]" aria-label="Emoji name" maxLength={32} />
      <span className="text-xs text-shade hidden sm:block">{by ? `Added by ${by}` : ''}</span>
      <button aria-label={`Delete ${e.name}`} className="text-shade hover:text-rose opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => del(`/guilds/${guildId}/emojis/${e.id}`).catch(toastError)}>
        <X size={18} />
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ members

function Members({ guildId }: { guildId: string }) {
  const rows = useStore(
    (s) =>
      Object.values(s.members[guildId] ?? {})
        .map((m) => ({ ...m, name: displayName(s, m.userId, guildId), username: s.users[m.userId]?.username ?? '' }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    jsonEq,
  );
  const roles = useStore((s) => Object.values(s.roles[guildId] ?? {}).filter((r) => !r.isDefault).sort((a, b) => b.position - a.position), jsonEq);
  const ownerId = useStore((s) => s.guilds[guildId]?.ownerId);
  const meId = useStore((s) => s.me?.id);
  const perms = useGuildPerms(guildId);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState<{ userId: string; rect: DOMRect; mode: 'roles' | 'actions' } | null>(null);
  const shown = rows.filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()) || r.username.includes(q.toLowerCase()));
  const myHighest = useStore((s) => (s.me ? highestPosition(s, guildId, s.me.id) : 0));

  // the Manage button: you can act on someone else if you can moderate them, or if you own the space
  const canManage = (userId: string) => userId !== meId && (canModerate(getState(), guildId, userId) || (ownerId === meId && userId !== ownerId));
  // keep a column for it only when at least one row has one, so dates line up with the search box otherwise
  const anyManage = shown.some((m) => canManage(m.userId));

  const setRoles = (userId: string, ids: string[]) => patch(`/guilds/${guildId}/members/${userId}`, { roles: ids }).catch(toastError);
  const back = { type: 'guildSettings' as const, guildId, section: 'members' };
  const moderate = (userId: string, action: 'timeout' | 'kick' | 'ban') => openModal({ type: 'moderate', guildId, userId, action, back });

  /** What I can do to this person. Empty means no Manage button at all. */
  const memberActions = (userId: string, mod: boolean): MenuItem[] => {
    const out: MenuItem[] = [];
    if (ownerId === meId && userId !== ownerId) {
      out.push({
        label: 'Make space owner',
        onClick: () =>
          confirmDialog({
            title: 'Transfer ownership?',
            body: `${displayName(getState(), userId, guildId)} will own this space. You can’t undo this yourself.`,
            confirmLabel: 'Transfer',
            danger: true,
            onConfirm: () => post(`/guilds/${guildId}/transfer`, { userId }),
          }),
      });
    }
    if (!mod) return out;
    if (out.length) out.push({ separator: true });
    out.push(...moderationItems(guildId, userId, { back }));
    return out;
  };

  return (
    <>
      <SectionTitle sub={plural(rows.length, 'person', 'people')}>People</SectionTitle>
      <div className="relative mb-4">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-shade" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" className="pl-9" />
      </div>
      <div className="space-y-1">
        {shown.map((m) => {
          const mod = canModerate(getState(), guildId, m.userId);
          return (
            <div
              key={m.userId}
              className="flex items-center gap-3 p-2 rounded-lg hover:bg-night-1"
              onContextMenu={(e) => {
                const items = m.userId === meId ? [] : memberActions(m.userId, mod);
                if (items.length) openContextMenu(e, items);
              }}
            >
              <Avatar userId={m.userId} size={36} />
              <div className="flex-1 min-w-0">
                <div className="font-medium truncate flex items-center gap-1.5">
                  {m.name} {m.userId === ownerId ? <span title="Space owner" aria-label="Space owner" className="inline-flex shrink-0"><Crown size={13} className="text-dust" /></span> : null}
                  <span className="text-xs text-shade font-normal">@{m.username}</span>
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {m.roles.map((rid) => {
                    const r = roles.find((x) => x.id === rid);
                    return r ? (
                      <span key={rid} className="inline-flex items-center gap-1 h-5 px-1.5 rounded bg-night-3 text-[12.5px]">
                        <span className="w-2 h-2 rounded-full" style={{ background: colorHex(r.color) ?? 'var(--color-dust)' }} />
                        {r.name}
                      </span>
                    ) : null;
                  })}
                  {can(perms, Permissions.MANAGE_ROLES) && (mod || m.userId === meId) ? (
                    <button className="inline-flex items-center gap-1 rounded-chip h-6 px-2 text-[13.5px] text-dust ring-1 ring-inset ring-white/10 bg-transparent hover:bg-white/[0.06] hover:text-regolith" onClick={(e) => setMenu({ userId: m.userId, rect: e.currentTarget.getBoundingClientRect(), mode: 'roles' })}>
                      <Plus size={12} /> Edit roles
                    </button>
                  ) : null}
                </div>
              </div>
              {isTimedOut(m.timeoutUntil) ? (
                <span className="text-xs text-amber shrink-0">Timed out until {timeoutEnds(m.timeoutUntil!)}</span>
              ) : (
                <div className="text-xs text-shade hidden sm:block">Joined {formatDate(m.joinedAt)}</div>
              )}
              {anyManage ? (
                <div className="w-[76px] shrink-0 flex justify-end">
                  {canManage(m.userId) ? (
                    <Button size="sm" variant="ghost" onClick={(e) => setMenu({ userId: m.userId, rect: e.currentTarget.getBoundingClientRect(), mode: 'actions' })}>
                      Manage
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {menu?.mode === 'roles' ? (
        <Popover anchor={menu.rect} onClose={() => setMenu(null)}>
          <div className="w-60 rounded-xl bg-night-0 border border-white/8 p-1.5 shadow-2xl max-h-80 overflow-y-auto scroll-thin">
            {roles.length === 0 ? <p className="text-sm text-shade p-2">No roles yet. Create one in Roles.</p> : null}
            {roles.map((r) => {
              const member = rows.find((x) => x.userId === menu.userId);
              const has = !!member?.roles.includes(r.id);
              const allowed = ownerId === meId || (r.position < myHighest && (can(perms, Permissions.ADMINISTRATOR) || (r.permissions & ~perms) === 0));
              return (
                <button
                  key={r.id}
                  disabled={!allowed}
                  className="w-full flex items-center gap-2.5 px-2 h-9 rounded-md text-sm hover:bg-night-4 disabled:opacity-40"
                  onClick={() => member && void setRoles(menu.userId, has ? member.roles.filter((x) => x !== r.id) : [...member.roles, r.id])}
                >
                  <span className={cn('w-4 h-4 rounded border-2 flex items-center justify-center', has ? 'bg-moon border-moon text-ink' : 'border-night-6')}>{has ? <Check size={12} /> : null}</span>
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: colorHex(r.color) ?? 'var(--color-dust)' }} />
                  <span className="truncate">{r.name}</span>
                </button>
              );
            })}
          </div>
        </Popover>
      ) : null}
      {menu?.mode === 'actions' ? (
        <Popover anchor={menu.rect} onClose={() => setMenu(null)} align="end">
          <MenuList onClose={() => setMenu(null)} items={memberActions(menu.userId, canModerate(getState(), guildId, menu.userId))} />
        </Popover>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ invites / bans / profile / delete

function Invites({ guildId }: { guildId: string }) {
  const [list, setList] = useState<Invite[] | null>(null);
  const [busy, setBusy] = useState(false);
  const mayCreate = can(useGuildPerms(guildId), Permissions.CREATE_INVITE);
  const load = () => get<Invite[]>(`/guilds/${guildId}/invites`).then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const make = async () => {
    setBusy(true);
    try {
      const i = await post<Invite>(`/guilds/${guildId}/invites`, { maxAgeSeconds: 604800, maxUses: 0 });
      await load();
      await copyText(inviteUrl(i.code), 'New invite link copied');
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <SectionTitle sub="Send a link to a friend. They can make an account and join in one step.">Invites</SectionTitle>
      {mayCreate ? (
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button onClick={() => void make()} loading={busy}>
            <Plus size={16} /> New invite link
          </Button>
          <span className="text-[14.5px] text-dust">A new link works for 7 days, for as many people as you like.</span>
        </div>
      ) : null}
      {list?.length === 0 ? <p className="text-sm text-shade">No links work right now.</p> : null}
      {list?.length ? (
        <Card flush className="divide-y divide-[var(--line)]">
          {list.map((i) => (
            <InviteRow key={i.code} i={i} guildId={guildId} onRevoke={() => del(`/invites/${i.code}`).then(load).catch(toastError)} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

function InviteRow({ i, guildId, onRevoke }: { i: Invite; guildId: string; onRevoke: () => void }) {
  const by = useStore((s) => (i.inviterId ? displayName(s, i.inviterId, guildId) : 'Someone'));
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="flex-1 min-w-0">
        <div className="flex min-w-0 font-mono text-sm select-all">
          <span className="truncate text-dust">{inviteUrl(i.code).slice(0, -i.code.length).replace(/^https?:\/\//, '')}</span>
          <span className="shrink-0 text-regolith">{i.code}</span>
        </div>
        <div className="mt-0.5 text-xs text-shade">
          By {by}, {i.uses === 0 ? 'not used yet' : `used ${i.uses === 1 ? 'once' : `${i.uses} times`}`}
          {i.maxUses ? ` (${i.maxUses} at most)` : ''}, {i.expiresAt ? `expires ${formatDate(i.expiresAt)}` : 'never expires'}
        </div>
      </div>
      <Button size="sm" variant="ghost" onClick={onRevoke}>
        Revoke
      </Button>
      <Button size="sm" variant="secondary" onClick={() => void copyText(inviteUrl(i.code), 'Invite link copied')}>
        <Copy size={14} /> Copy
      </Button>
    </div>
  );
}

function Bans({ guildId }: { guildId: string }) {
  const [list, setList] = useState<Ban[] | null>(null);
  const load = () => get<Ban[]>(`/guilds/${guildId}/bans`).then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <SectionTitle sub="People you ban can’t rejoin with an invite.">Bans</SectionTitle>
      {list?.length === 0 ? <p className="text-sm text-shade">Nobody is banned.</p> : null}
      {list?.length ? (
      <Card flush className="divide-y divide-[var(--line)]">
        {list.map((b) => (
          <div key={b.user.id} className="flex items-center gap-3 px-4 py-3">
            <Avatar user={b.user} size={32} />
            <div className="flex-1 min-w-0">
              <div className="font-medium truncate">{b.user.displayName || b.user.username}</div>
              <div className="text-xs text-shade">
                Banned {formatDate(b.createdAt)}
                {b.bannedById ? ` by ${displayName(getState(), b.bannedById, guildId)}` : ''}
                {b.reason ? `: ${b.reason}` : ''}
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={() => del(`/guilds/${guildId}/bans/${b.user.id}`).then(load).catch(toastError)}>
              Unban
            </Button>
          </div>
        ))}
      </Card>
      ) : null}
    </>
  );
}

function MyServerProfile({ guildId }: { guildId: string }) {
  const member = useStore((s) => (s.me ? s.members[guildId]?.[s.me.id] : undefined), jsonEq);
  const perms = useGuildPerms(guildId);
  const [nick, setNick] = useState(member?.nickname ?? '');
  const [busy, setBusy] = useState(false);
  const allowed = can(perms, Permissions.CHANGE_NICKNAME);
  return (
    <>
      <SectionTitle sub="A nickname only shows up in this space.">My profile here</SectionTitle>
      <Card>
        <div className="max-w-md">
          <Field label="Nickname" hint={allowed ? 'Leave empty to use your display name.' : 'You don’t have permission to change your nickname here.'}>
            <Input value={nick} onChange={(e) => setNick(e.target.value)} maxLength={Limits.NICKNAME_MAX} disabled={!allowed} />
          </Field>
        </div>
      </Card>
      <SaveBar
        show={allowed && nick !== (member?.nickname ?? '')}
        onReset={() => setNick(member?.nickname ?? '')}
        busy={busy}
        onSave={async () => {
          setBusy(true);
          try {
            await patch(`/guilds/${guildId}/members/@me`, { nickname: nick.trim() || null });
            toast('Nickname saved', 'success');
          } catch (err) {
            toastError(err);
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

/** The danger zone at the bottom of Overview, only for the owner: type the space's name, then delete. */
function DeleteGuild({ guildId }: { guildId: string }) {
  const navigate = useNavigate();
  const guild = useStore((s) => s.guilds[guildId])!;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <Card className="mt-10">
        <SettingRow label="Delete this space" value="Removes it for everyone, for good.">
          <Button variant="ghost" className="text-rose hover:text-rose" onClick={() => setOpen(true)}>
            Delete…
          </Button>
        </SettingRow>
      </Card>
    );
  }
  return (
    <section className="mt-10" aria-label="Delete this space">
      <Card
        className="border-rose/25"
        title="Delete this space"
        sub={
          <>
            This deletes <strong className="text-regolith font-medium">{guild.name}</strong> for everyone: every topic, room, message, file and emoji. It can’t be undone.
          </>
        }
      >
        <div className="max-w-md">
          <Field label="Type the space name to confirm">
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="" autoFocus />
          </Field>
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="ghost" onClick={() => (setOpen(false), setTyped(''))}>
            Keep it
          </Button>
          <Button
            variant="danger"
            disabled={typed !== guild.name}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await del(`/guilds/${guildId}`);
                closeModal();
                navigate('/channels/@me');
              } catch (err) {
                toastError(err);
                setBusy(false);
              }
            }}
          >
            Delete space forever
          </Button>
        </div>
      </Card>
    </section>
  );
}

// ------------------------------------------------------------------ history

const HISTORY_PERMS =
  Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES | Permissions.MANAGE_CHANNELS | Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS;

/** Same rule as the server: anyone who can change something in the space can read its history. */
function canSeeHistory(perms: number): boolean {
  return can(perms, Permissions.ADMINISTRATOR) || (perms & HISTORY_PERMS) !== 0;
}

const HISTORY_KINDS: { key: string; label: string }[] = [
  { key: '', label: 'Everything' },
  { key: 'member', label: 'People' },
  { key: 'role', label: 'Roles' },
  { key: 'channel', label: 'Topics and rooms' },
  { key: 'invite', label: 'Invites' },
  { key: 'space', label: 'Space' },
];

function howLong(minutes: number): string {
  const known = TIMEOUT_CHOICES.find((c) => c.minutes === minutes);
  if (known) return known.label;
  if (minutes % 1440 === 0) return plural(minutes / 1440, 'day');
  if (minutes % 60 === 0) return plural(minutes / 60, 'hour');
  return plural(minutes, 'minute');
}

const placeWord = (type: unknown) => (type === 'voice' ? 'room' : type === 'category' ? 'group' : 'topic');
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const quoted = (xs: string[]) => list(xs.map((x) => `“${x}”`));

/** One plain-English sentence for a history line (without the person who did it). */
function describe(e: AuditEntry, who: (id: string | null) => string): string {
  const d = e.details as Record<string, any>;
  const t = who(e.targetUserId);
  switch (e.action) {
    case 'member.kick':
      return `removed ${t} from the space`;
    case 'member.ban': {
      const h = Number(d.deletedHours) || 0;
      return `banned ${t}${h ? ` and deleted their messages from the last ${h === 1 ? 'hour' : h === 24 ? 'day' : plural(h / 24, 'day')}` : ''}`;
    }
    case 'member.unban':
      return `unbanned ${t}`;
    case 'member.timeout':
      return `timed out ${t} for ${howLong(Number(d.minutes) || 0)}`;
    case 'member.timeout_end':
      return `ended ${t}’s timeout early`;
    case 'member.roles': {
      const added: string[] = d.added ?? [];
      const removed: string[] = d.removed ?? [];
      const parts: string[] = [];
      const roleWord = (xs: string[]) => `the ${quoted(xs)} role${xs.length > 1 ? 's' : ''}`;
      if (added.length) parts.push(`gave ${t} ${roleWord(added)}`);
      if (removed.length) parts.push(`took ${roleWord(removed)} from ${added.length ? 'them' : t}`);
      return parts.join(' and ');
    }
    case 'member.nickname':
      return d.to ? `changed ${t}’s nickname to “${d.to}”` : `cleared ${t}’s nickname`;
    case 'member.disconnect':
      return `disconnected ${t} from a room`;
    case 'role.create':
      return `made the role “${d.role}”`;
    case 'role.update': {
      const bits: string[] = [];
      if (d.from) bits.push(`renamed it from “${d.from}”`);
      const other = ((d.changes ?? []) as string[]).filter((c) => c !== 'name');
      if (other.length) bits.push(`changed its ${list(other)}`);
      if (d.added?.length) bits.push(`let it ${list((d.added as string[]).map((x) => x.toLowerCase()))}`);
      if (d.removed?.length) bits.push(`took away ${list((d.removed as string[]).map((x) => x.toLowerCase()))}`);
      return `changed the role “${d.role}”${bits.length ? `: ${bits.join('; ')}` : ''}`;
    }
    case 'role.delete':
      return `deleted the role “${d.role}”`;
    case 'space.update':
      return d.what === 'icon' ? 'changed the space picture' : `renamed the space from “${d.from}” to “${d.to}”`;
    case 'space.transfer':
      return `made ${t} the owner of the space`;
    case 'channel.create':
      return `made the ${placeWord(d.type)} “${d.name}”`;
    case 'channel.update':
      return d.from ? `renamed the ${placeWord(d.type)} “${d.from}” to “${d.name}”` : `changed the ${list(d.changes ?? [])} of the ${placeWord(d.type)} “${d.name}”`;
    case 'channel.delete':
      return `deleted the ${placeWord(d.type)} “${d.name}”`;
    case 'invite.create':
      return `made an invite link (${d.code})`;
    case 'invite.delete':
      return `removed the invite link ${d.code}`;
    case 'emoji.create':
      return `added the emoji :${d.emoji}:`;
    case 'emoji.delete':
      return `deleted the emoji :${d.emoji}:`;
    default:
      return 'did something';
  }
}

function History({ guildId }: { guildId: string }) {
  const [kind, setKind] = useState('');
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [users, setUsers] = useState<Record<string, PublicUser>>({});
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const PAGE = 50;

  const load = async (before?: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: String(PAGE) });
      if (kind) qs.set('kind', kind);
      if (before) qs.set('before', before);
      const r = await get<{ entries: AuditEntry[]; users: PublicUser[] }>(`/guilds/${guildId}/history?${qs}`);
      setUsers((u) => ({ ...u, ...Object.fromEntries(r.users.map((x) => [x.id, x])) }));
      setEntries((prev) => (before && prev ? [...prev, ...r.entries] : r.entries));
      setMore(r.entries.length === PAGE);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setEntries(null);
    void load();
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const who = (id: string | null) => {
    if (!id) return 'someone';
    const s = getState();
    if (s.members[guildId]?.[id]) return displayName(s, id, guildId);
    const u = users[id] ?? s.users[id];
    return u ? u.displayName || u.username : 'someone who left';
  };

  return (
    <>
      <SectionTitle sub="Who removed, banned or timed out people, and who changed roles, topics, rooms and settings. Kept for 6 months.">
        History
      </SectionTitle>
      <div className="flex flex-wrap gap-1.5 mb-5" role="tablist" aria-label="Show">
        {HISTORY_KINDS.map((k) => (
          <button
            key={k.key}
            role="tab"
            aria-selected={kind === k.key}
            onClick={() => setKind(k.key)}
            className={cn(
              'h-8 px-3 rounded-full text-[14.5px] border transition-colors',
              kind === k.key ? 'border-moon text-moon bg-moon/10' : 'border-night-5 text-dust hover:text-regolith',
            )}
          >
            {k.label}
          </button>
        ))}
      </div>
      {entries === null ? <p className="text-sm text-shade">Loading…</p> : null}
      {entries?.length === 0 ? <p className="text-sm text-shade">Nothing here yet. Changes made from now on will show up here.</p> : null}
      <ol className="space-y-1">
        {entries?.map((e) => {
          const reason = typeof e.details.reason === 'string' && e.details.reason ? e.details.reason : null;
          return (
            <li key={e.id} className="flex items-start gap-3 p-2.5 rounded-lg hover:bg-night-1">
              {e.actorId ? <Avatar userId={e.actorId} user={users[e.actorId]} size={28} /> : <div className="w-7 h-7 rounded-full bg-night-3" />}
              <div className="flex-1 min-w-0">
                <div className="text-[15px] leading-snug">
                  <span className="font-medium">{who(e.actorId)}</span> {describe(e, who)}
                </div>
                {reason ? <div className="text-[14.5px] text-dust mt-0.5">Reason: {reason}</div> : null}
                <div className="text-xs text-shade mt-0.5">{formatStamp(e.createdAt)}</div>
              </div>
            </li>
          );
        })}
      </ol>
      {more ? (
        <div className="mt-4">
          <Button variant="secondary" size="sm" loading={loading} onClick={() => entries?.length && void load(entries[entries.length - 1].id)}>
            Show older
          </Button>
        </div>
      ) : null}
    </>
  );
}
