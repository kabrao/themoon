import { useNavigate } from 'react-router';
import { Check, FolderPlus, LogOut, Pencil, Plus, Settings, Trash2, UserPlus, UserRound } from 'lucide-react';
import { del, errorMessage, post } from '../../lib/api';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { getPrefs, setPrefs } from '../../lib/prefs';
import { useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { confirmDialog, openModal, toastError } from '../../lib/ui';
import type { MenuItem } from '../ui';

/** What you can do with a space: invite, settings, new topics, notifications, leave. */
export function useSpaceMenu(guildId: string): MenuItem[] {
  const guild = useStore((s) => s.guilds[guildId]);
  const me = useStore((s) => s.me);
  const perms = useGuildPerms(guildId);
  const navigate = useNavigate();
  if (!guild) return [];
  const canManageChannels = can(perms, Permissions.MANAGE_CHANNELS);
  const canSettings =
    can(perms, Permissions.MANAGE_GUILD) ||
    can(perms, Permissions.MANAGE_ROLES) ||
    can(perms, Permissions.MANAGE_EMOJIS) ||
    can(perms, Permissions.KICK_MEMBERS) ||
    can(perms, Permissions.BAN_MEMBERS);
  const notify = getPrefs().guildNotify[guildId] ?? 'mentions';
  return [
    ...(can(perms, Permissions.CREATE_INVITE) ? [{ label: 'Invite friends', icon: <UserPlus size={16} />, onClick: () => openModal({ type: 'invite', guildId }) }] : []),
    ...(canSettings ? [{ label: 'Space settings', icon: <Settings size={16} />, onClick: () => openModal({ type: 'guildSettings', guildId }) }] : []),
    ...(canManageChannels
      ? [
          { label: 'New topic or room', icon: <Plus size={16} />, onClick: () => openModal({ type: 'createChannel', guildId }) },
          { label: 'New group', icon: <FolderPlus size={16} />, onClick: () => openModal({ type: 'createChannel', guildId, kind: 'category' }) },
        ]
      : []),
    { separator: true },
    { heading: 'Notify me' },
    { label: 'Every message', checked: notify === 'all', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'all' } })) },
    { label: 'Only when I’m mentioned', checked: notify === 'mentions', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'mentions' } })) },
    { label: 'Nothing', checked: notify === 'none', onClick: () => setPrefs((p) => ({ guildNotify: { ...p.guildNotify, [guildId]: 'none' } })) },
    { separator: true },
    { label: 'My profile in this space', icon: <UserRound size={16} />, onClick: () => openModal({ type: 'guildSettings', guildId, section: 'myprofile' }) },
    ...(guild.ownerId !== me?.id
      ? [
          { separator: true },
          {
            label: 'Leave space',
            danger: true,
            icon: <LogOut size={16} />,
            onClick: () =>
              confirmDialog({
                title: `Leave ${guild.name}?`,
                body: 'You won’t be able to come back unless someone invites you again.',
                confirmLabel: 'Leave space',
                danger: true,
                onConfirm: async () => {
                  await del(`/guilds/${guildId}/members/@me`);
                  navigate('/channels/@me');
                },
              }),
          },
        ]
      : []),
  ];
}

/** Right-click menu for a topic or room. */
export function channelMenu(channel: Channel, perms: number, unread: boolean): MenuItem[] {
  const isRoom = channel.type === 'voice';
  const canManage = can(perms, Permissions.MANAGE_CHANNELS);
  return [
    ...(!isRoom && unread
      ? [{ label: 'Mark as read', icon: <Check size={16} />, onClick: () => channel.lastMessageId && post(`/channels/${channel.id}/ack`, { messageId: channel.lastMessageId }).catch(toastError) }]
      : []),
    ...(channel.guildId && can(perms, Permissions.CREATE_INVITE) ? [{ label: 'Invite friends', icon: <UserPlus size={16} />, onClick: () => openModal({ type: 'invite', guildId: channel.guildId! }) }] : []),
    ...(canManage
      ? [
          { label: isRoom ? 'Edit room' : 'Edit topic', icon: <Pencil size={16} />, onClick: () => openModal({ type: 'channelSettings', channelId: channel.id }) },
          {
            label: isRoom ? 'Delete room' : 'Delete topic',
            icon: <Trash2 size={16} />,
            danger: true,
            onClick: () =>
              confirmDialog({
                title: `Delete ${channel.name}?`,
                body: isRoom ? 'The room and its chat will be gone for good.' : 'All messages in it will be gone for good.',
                confirmLabel: 'Delete',
                danger: true,
                onConfirm: async () => {
                  try {
                    await del(`/channels/${channel.id}`);
                  } catch (e) {
                    throw new Error(errorMessage(e));
                  }
                },
              }),
          },
        ]
      : []),
  ];
}
