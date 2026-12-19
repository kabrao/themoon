import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, MessageCircle, MoreHorizontal, Pencil, Plus, UserPlus, Volume2, X } from 'lucide-react';
import { del, errorMessage, get, patch, post, put } from '../../lib/api';
import { colorHex, formatDate, rangeFill } from '../../lib/format';
import { can, canModerate, guildPerms, Permissions } from '../../lib/perms';
import { usePrefs } from '../../lib/prefs';
import { displayName, getState, jsonEq, upsertUser, useStore } from '../../lib/store';
import type { Channel, PublicUser, Role } from '../../lib/types';
import { confirmDialog, openModal, openProfile, toastError, useUI } from '../../lib/ui';
import { bannerUrl, idColor } from '../../lib/urls';
import { setUserVolume, useVoice } from '../../voice/voice';
import { Avatar, statusLabel } from '../Avatar';
import { MessageContent } from '../chat/MessageContent';
import { Button, Input, MenuList, Modal, Popover, type MenuItem } from '../ui';

export async function openDm(userId: string, navigate: (p: string) => void) {
  try {
    const ch = await post<Channel>('/users/@me/channels', { recipientIds: [userId] });
    openProfile(null);
    navigate(`/channels/@me/${ch.id}`);
  } catch (err) {
    toastError(err);
  }
}

export function ProfilePopoutHost() {
  const p = useUI((s) => s.profile);
  if (!p) return null;
  // On phones the card is nearly as wide as the screen, so it sits centred under (or over) what opened it
  const narrow = window.innerWidth < 640;
  const anchor = narrow ? { left: 0, right: window.innerWidth, top: p.rect.top, bottom: p.rect.bottom } : p.rect;
  return (
    <Popover anchor={anchor} onClose={() => openProfile(null)} side={narrow ? 'bottom' : (p.side ?? 'right')} align={narrow ? 'center' : 'start'}>
      <ProfileCard userId={p.userId} guildId={p.guildId} />
    </Popover>
  );
}

function RoleChip({ role, onRemove }: { role: Role; onRemove?: () => void }) {
  const color = colorHex(role.color) ?? 'var(--color-dust)';
  return (
    <span className="group inline-flex items-center gap-1.5 h-6 pl-1.5 pr-2 rounded-md bg-night-3 text-xs">
      <button
        className="w-3 h-3 rounded-full flex items-center justify-center"
        style={{ background: color }}
        onClick={onRemove}
        aria-label={onRemove ? `Remove ${role.name}` : undefined}
        disabled={!onRemove}
      >
        {onRemove ? <X size={9} className="text-ink opacity-0 group-hover:opacity-100" /> : null}
      </button>
      {role.name}
    </span>
  );
}

export function ProfileCard({ userId, guildId, preview }: { userId: string; guildId: string | null; preview?: PublicUser }) {
  const navigate = useNavigate();
  const stored = useStore((s) => s.users[userId]);
  const user = preview ?? stored;
  const me = useStore((s) => s.me);
  const presence = useStore((s) => s.presences[userId] ?? 'offline');
  const member = useStore((s) => (guildId ? s.members[guildId]?.[userId] : undefined), jsonEq);
  const guildName = useStore((s) => (guildId ? s.guilds[guildId]?.name : ''));
  const roles = useStore(
    (s) =>
      guildId
        ? Object.values(s.roles[guildId] ?? {})
            .filter((r) => !r.isDefault)
            .sort((a, b) => b.position - a.position)
        : [],
    jsonEq,
  );
  const rel = useStore((s) => s.relationships[userId]?.type ?? null);
  const blocked = useStore((s) => !!s.blocked[userId]);
  const perms = useStore((s) => guildPerms(s, guildId));
  const moderatable = useStore((s) => (guildId ? canModerate(s, guildId, userId) : false));
  const sameRoom = useVoice((s) => s.status !== 'idle' && !!s.channelId && getState().voice[userId]?.channelId === s.channelId);
  const theirVoice = useStore((s) => s.voice[userId]);
  const volume = usePrefs((p) => p.userVolumes[userId] ?? 1);
  const [roleMenu, setRoleMenu] = useState<DOMRect | null>(null);
  const [more, setMore] = useState<DOMRect | null>(null);
  const [nickEdit, setNickEdit] = useState(false);
  const isMe = me?.id === userId;

  useEffect(() => {
    if (!stored && !preview) {
      get<{ user: PublicUser }>(`/users/${userId}/profile`)
        .then((r) => upsertUser(r.user))
        .catch(() => {});
    }
  }, [userId, stored, preview]);

  if (!user) {
    return <div className="w-[320px] h-40 rounded-card bg-night-1 border border-white/8" />;
  }

  const accent = colorHex(user.accentColor) ?? idColor(user.id);
  const banner = bannerUrl(user, true);
  const name = guildId && member?.nickname ? member.nickname : user.displayName || user.username;
  const myRoles = roles.filter((r) => member?.roles.includes(r.id));
  const canRoles = !!guildId && can(perms, Permissions.MANAGE_ROLES) && (isMe || moderatable);
  const myHighest = getState().me ? roles.filter((r) => getState().members[guildId ?? '']?.[me!.id]?.roles.includes(r.id)).reduce((h, r) => Math.max(h, r.position), 0) : 0;
  const isOwnerViewer = !!guildId && getState().guilds[guildId]?.ownerId === me?.id;
  const assignable = roles.filter((r) => !member?.roles.includes(r.id) && (isOwnerViewer || r.position < myHighest));

  const setRoles = async (ids: string[]) => {
    try {
      await patch(`/guilds/${guildId}/members/${userId}`, { roles: ids });
    } catch (err) {
      toastError(err);
    }
  };

  const modItems: MenuItem[] = [];
  if (guildId && !isMe) {
    if (can(perms, Permissions.MANAGE_NICKNAMES) && moderatable) modItems.push({ label: 'Change nickname', onClick: () => setNickEdit(true) });
    if (theirVoice?.guildId === guildId && can(perms, Permissions.MOVE_MEMBERS) && moderatable) {
      modItems.push({ label: 'Disconnect from voice', onClick: () => post(`/guilds/${guildId}/members/${userId}/voice-disconnect`).catch(toastError) });
    }
    if (can(perms, Permissions.KICK_MEMBERS) && moderatable) {
      modItems.push({
        label: `Kick ${name}`,
        danger: true,
        onClick: () =>
          confirmDialog({
            title: `Kick ${name}?`,
            body: `They’ll be removed from ${guildName}. They can come back with a new invite.`,
            confirmLabel: 'Kick',
            danger: true,
            onConfirm: async () => {
              await del(`/guilds/${guildId}/members/${userId}`);
              openProfile(null);
            },
          }),
      });
    }
    if (can(perms, Permissions.BAN_MEMBERS) && moderatable) {
      modItems.push({
        label: `Ban ${name}`,
        danger: true,
        onClick: () =>
          confirmDialog({
            title: `Ban ${name}?`,
            body: `They’ll be removed from ${guildName} and can’t rejoin until you unban them in Space settings.`,
            confirmLabel: 'Ban',
            danger: true,
            onConfirm: async () => {
              await put(`/guilds/${guildId}/bans/${userId}`, { reason: '' });
              openProfile(null);
            },
          }),
      });
    }
  }
  if (!isMe && rel === 'friend') {
    modItems.push({ separator: true }, { label: 'Remove friend', danger: true, onClick: () => del(`/users/@me/relationships/${userId}`).catch(toastError) });
  }
  if (!isMe && !blocked) {
    modItems.push(
      { separator: true },
      {
        label: `Block ${name}`,
        danger: true,
        onClick: () =>
          confirmDialog({
            title: `Block ${name}?`,
            body: 'They won’t be able to message you, call you or send you friend requests, and their messages are hidden for you. They aren’t told.',
            confirmLabel: 'Block',
            danger: true,
            onConfirm: async () => {
              await put(`/users/@me/blocks/${userId}`);
            },
          }),
      },
    );
  }
  if (isMe && guildId && can(perms, Permissions.CHANGE_NICKNAME)) modItems.unshift({ label: 'Change my nickname', onClick: () => setNickEdit(true) });

  return (
    <div className="w-[320px] max-w-[calc(100vw-16px)] rounded-card bg-night-1 border border-white/8 shadow-[0_20px_60px_rgba(0,0,0,0.55)] overflow-hidden">
      <div
        className="h-[110px] relative"
        style={{ background: banner ? undefined : user.accentColor != null ? accent : `linear-gradient(135deg, ${accent}99, ${accent}33 60%, var(--color-night-3))` }}
      >
        {banner ? <img src={banner} alt="" className="w-full h-full object-cover" /> : null}
        {!preview && modItems.length ? (
          <button
            className="absolute top-2 right-2 w-8 h-8 rounded-full bg-night-0/60 text-regolith flex items-center justify-center hover:bg-night-0/85"
            aria-label="More"
            onClick={(e) => setMore(e.currentTarget.getBoundingClientRect())}
          >
            <MoreHorizontal size={18} />
          </button>
        ) : null}
      </div>
      <div className="px-4 pb-4">
        <div className="-mt-12 mb-2 flex items-end justify-between">
          <span className="relative rounded-full ring-[6px] ring-night-1 inline-block">
            <Avatar user={user} size={88} status={preview ? undefined : presence} cutout="var(--color-night-1)" animate />
          </span>
        </div>
        <div className="font-display text-[22px] font-semibold leading-tight break-words">{name}</div>
        <div className="text-sm text-dust">
          @{user.username}
          {user.pronouns ? <span className="text-shade"> ({user.pronouns})</span> : null}
        </div>
        {user.customStatus ? <div className="mt-2 text-sm text-regolith">{user.customStatus}</div> : null}
        {!preview ? <div className="text-xs text-shade mt-1">{statusLabel(presence)}</div> : null}

        {user.bio ? (
          <div className="mt-3 rounded-lg bg-night-0/60 p-3">
            <MessageContent content={user.bio} guildId={guildId} className="text-sm" />
          </div>
        ) : null}

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div>
            <div className="text-shade">On TheMoon since</div>
            <div className="text-dust mt-0.5">{formatDate(user.createdAt)}</div>
          </div>
          {member ? (
            <div>
              <div className="text-shade">Joined {guildName}</div>
              <div className="text-dust mt-0.5">{formatDate(member.joinedAt)}</div>
            </div>
          ) : null}
        </div>

        {guildId && (myRoles.length || (canRoles && assignable.length)) ? (
          <div className="mt-3">
            <div className="text-xs text-shade mb-1.5">Roles</div>
            <div className="flex flex-wrap gap-1">
              {myRoles.map((r) => (
                <RoleChip key={r.id} role={r} onRemove={canRoles && (isOwnerViewer || r.position < myHighest) ? () => void setRoles(member!.roles.filter((x) => x !== r.id)) : undefined} />
              ))}
              {canRoles && assignable.length ? (
                <button aria-label="Add role" className="w-6 h-6 rounded-md bg-night-3 text-dust hover:text-regolith flex items-center justify-center" onClick={(e) => setRoleMenu(e.currentTarget.getBoundingClientRect())}>
                  <Plus size={14} />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {sameRoom && !isMe ? (
          <div className="mt-3">
            <div className="text-xs text-shade mb-1 flex items-center gap-1.5">
              <Volume2 size={13} /> Their volume for you: {Math.round(volume * 100)}%
            </div>
            <input type="range" min={0} max={100} value={Math.round(volume * 100)} style={rangeFill(volume * 100, 0, 100)} onChange={(e) => setUserVolume(userId, Number(e.target.value) / 100)} className="w-full accent-[var(--color-moon)]" aria-label="User volume" />
          </div>
        ) : null}

        {!preview ? (
          <div className="mt-4 flex gap-2">
            {isMe ? (
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  openProfile(null);
                  openModal({ type: 'userSettings', section: 'profile' });
                }}
              >
                <Pencil size={15} /> Edit profile
              </Button>
            ) : (
              <>
                <Button className="flex-1" onClick={() => void openDm(userId, navigate)}>
                  <MessageCircle size={16} /> Message
                </Button>
                {blocked ? (
                  <Button variant="secondary" onClick={() => del(`/users/@me/blocks/${userId}`).catch(toastError)}>
                    Unblock
                  </Button>
                ) : rel === 'friend' ? null : rel === 'outgoing' ? (
                  <Button variant="secondary" disabled>
                    Request sent
                  </Button>
                ) : rel === 'incoming' ? (
                  <Button variant="success" onClick={() => put(`/users/@me/relationships/${userId}`).catch(toastError)}>
                    <Check size={16} /> Accept
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={() => put(`/users/@me/relationships/${userId}`).catch(toastError)} aria-label="Add friend">
                    <UserPlus size={16} />
                  </Button>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>
      {roleMenu ? (
        <Popover anchor={roleMenu} onClose={() => setRoleMenu(null)}>
          <MenuList
            onClose={() => setRoleMenu(null)}
            items={assignable.map((r) => ({
              label: r.name,
              icon: <span className="w-3 h-3 rounded-full inline-block" style={{ background: colorHex(r.color) ?? 'var(--color-dust)' }} />,
              onClick: () => void setRoles([...(member?.roles ?? []), r.id]),
            }))}
          />
        </Popover>
      ) : null}
      {more ? (
        <Popover anchor={more} onClose={() => setMore(null)} align="end">
          <MenuList items={modItems} onClose={() => setMore(null)} />
        </Popover>
      ) : null}
      {nickEdit && guildId ? <NicknameModal guildId={guildId} userId={userId} current={member?.nickname ?? ''} onClose={() => setNickEdit(false)} /> : null}
    </div>
  );
}

function NicknameModal({ guildId, userId, current, onClose }: { guildId: string; userId: string; current: string; onClose: () => void }) {
  const [nick, setNick] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMe = getState().me?.id === userId;
  const save = async () => {
    setBusy(true);
    try {
      await patch(`/guilds/${guildId}/members/${isMe ? '@me' : userId}`, { nickname: nick.trim() || null });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={onClose} title="Change nickname">
      <div className="px-6 pb-6 pt-3 space-y-4">
        <p className="text-sm text-dust">Nicknames only show in this space. Leave it empty to use {isMe ? 'your' : 'their'} display name.</p>
        <Input value={nick} onChange={(e) => setNick(e.target.value)} maxLength={32} placeholder={displayName(getState(), userId, null)} autoFocus onKeyDown={(e) => e.key === 'Enter' && void save()} />
        {error ? <p className="text-sm text-rose">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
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

