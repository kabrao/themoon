import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { del, post } from '../../lib/api';
import { can, canModerate, guildPerms, Permissions } from '../../lib/perms';
import { displayName, getState } from '../../lib/store';
import { isTimedOut } from '../../lib/types';
import { openModal, openProfile, toastError, type ModalSpec } from '../../lib/ui';
import { openContextMenu, type MenuItem } from '../ui';
import { openDm } from './ProfilePopout';
import { lastPointerWasTouch, openPersonSheet } from '../ui/ActionSheet';

/**
 * Everything I can do to a person in a space, in one place, so the right-click menu, the profile's
 * "more" menu and Space settings → People always offer the same things.
 * back: where to return after a dialog (Space settings), instead of closing everything.
 */
export function moderationItems(guildId: string | null, userId: string, opts: { back?: ModalSpec; nameInLabel?: boolean } = {}): MenuItem[] {
  const s = getState();
  const me = s.me?.id;
  if (!guildId || !me || !s.members[guildId]?.[userId]) return [];
  const perms = guildPerms(s, guildId);
  const isMe = userId === me;
  const name = displayName(s, userId, guildId);
  const label = (verb: string) => (opts.nameInLabel ? `${verb} ${name}` : verb);
  const out: MenuItem[] = [];
  if (isMe) {
    if (can(perms, Permissions.CHANGE_NICKNAME)) out.push({ label: 'Change my nickname', onClick: () => openModal({ type: 'nickname', guildId, userId }) });
    return out;
  }
  const mod = canModerate(s, guildId, userId);
  if (!mod) return out;
  if (can(perms, Permissions.MANAGE_NICKNAMES)) out.push({ label: opts.nameInLabel ? `Change ${name}’s nickname` : 'Change nickname', onClick: () => openModal({ type: 'nickname', guildId, userId, back: opts.back }) });
  const theirVoice = s.voice[userId];
  if (theirVoice?.guildId === guildId && can(perms, Permissions.MOVE_MEMBERS)) {
    out.push({ label: 'Disconnect from room', onClick: () => void post(`/guilds/${guildId}/members/${userId}/voice-disconnect`).catch(toastError) });
  }
  const back = opts.back;
  if (can(perms, Permissions.KICK_MEMBERS)) {
    const timedOut = isTimedOut(s.members[guildId]?.[userId]?.timeoutUntil);
    out.push(
      timedOut
        ? { label: 'End timeout', onClick: () => void del(`/guilds/${guildId}/members/${userId}/timeout`).catch(toastError) }
        : { label: label('Time out'), onClick: () => openModal({ type: 'moderate', guildId, userId, action: 'timeout', back }) },
      { label: opts.nameInLabel ? `Remove ${name}` : 'Remove from space', danger: true, onClick: () => openModal({ type: 'moderate', guildId, userId, action: 'kick', back }) },
    );
  }
  if (can(perms, Permissions.BAN_MEMBERS)) {
    out.push({ label: label('Ban'), danger: true, onClick: () => openModal({ type: 'moderate', guildId, userId, action: 'ban', back }) });
  }
  return out;
}

/** The right-click menu for a person anywhere in the app. */
export function personMenuItems(guildId: string | null, userId: string, at: { x: number; y: number }, navigate: (p: string) => void): MenuItem[] {
  const s = getState();
  const isMe = s.me?.id === userId;
  const items: MenuItem[] = [
    { label: 'View profile', onClick: () => openProfile({ userId, guildId, rect: { left: at.x, top: at.y, right: at.x, bottom: at.y }, side: 'right' }) },
  ];
  if (!isMe) items.push({ label: 'Send a message', onClick: () => void openDm(userId, navigate) });
  const perms = guildId ? guildPerms(s, guildId) : 0;
  if (guildId && can(perms, Permissions.MANAGE_ROLES) && (isMe || canModerate(s, guildId, userId)) && s.members[guildId]?.[userId]) {
    // Roles are edited on the profile card (the + next to their roles).
    items.push({ label: 'Edit roles', onClick: () => openProfile({ userId, guildId, rect: { left: at.x, top: at.y, right: at.x, bottom: at.y }, side: 'right' }) });
  }
  const mod = moderationItems(guildId, userId);
  if (mod.length) items.push({ separator: true }, ...mod);
  return items;
}

/**
 * Right-click on anything marked with data-person (and data-person-space for the space it's in)
 * opens the person menu. Listens before React does, so it wins over a message's own menu.
 */
export function PersonMenuHost() {
  const navigate = useNavigate();
  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[data-person]') as HTMLElement | null;
      if (!el) return;
      const userId = el.dataset.person;
      if (!userId) return;
      e.preventDefault();
      e.stopPropagation();
      const guildId = el.dataset.personSpace || null;
      // a long press on a phone: the person's sheet from the bottom edge
      if (lastPointerWasTouch()) openPersonSheet(guildId, userId);
      else openContextMenu(e, personMenuItems(guildId, userId, { x: e.clientX, y: e.clientY }, (p) => navigate(p)));
    };
    document.addEventListener('contextmenu', onMenu, true);
    return () => document.removeEventListener('contextmenu', onMenu, true);
  }, [navigate]);
  return null;
}

/** Spread on an element to give it the person right-click menu. */
export function personProps(userId: string | null | undefined, guildId: string | null | undefined) {
  return userId ? { 'data-person': userId, ...(guildId ? { 'data-person-space': guildId } : {}) } : {};
}
