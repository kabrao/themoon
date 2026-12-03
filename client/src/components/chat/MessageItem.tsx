import { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  CornerUpLeft,
  MoreHorizontal,
  Pencil,
  Phone,
  PhoneMissed,
  Pin,
  RotateCw,
  SmilePlus,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { decodeContent, deleteMessageApi, editMessage, forgetRetry, retrySend, toggleReaction, togglePin } from '../../lib/chat';
import { cn, formatDuration, formatFull, formatStamp, formatTime } from '../../lib/format';
import { can, Permissions } from '../../lib/perms';
import { dropPending, displayName, roleColor, useStore, type ChatMessage } from '../../lib/store';
import type { Channel, Message } from '../../lib/types';
import { confirmDialog, copyText, openModal, openProfile, setEditing, setReplying, useUI } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { EmojiPickerPopover } from '../pickers/EmojiPicker';
import { IconButton, MenuList, Popover, Spinner, Textarea, Tooltip, openContextMenu, type MenuItem } from '../ui';
import { Attachments, GifEmbedView, YouTubeEmbed, youtubeId } from './Attachments';
import { MessageContent, plainPreview } from './MessageContent';
import { Reactions } from './Reactions';
import { collectLinks, parseMarkdown } from '../../lib/markdown';

export interface MessageItemProps {
  m: ChatMessage;
  channel: Channel;
  grouped: boolean;
  perms: number;
  highlight: boolean;
  onJump: (id: string) => void;
}

const JOIN_LINES = [
  '{name} just landed.',
  'Welcome to the moon, {name}.',
  '{name} is here. Say hi!',
  '{name} drifted into orbit.',
  'Everyone, welcome {name}!',
  '{name} joined the crew.',
];

function pickLine(id: string, lines: string[]) {
  let n = 0;
  for (let i = id.length - 4; i < id.length; i++) n = n * 10 + (id.charCodeAt(i) - 48);
  return lines[Math.abs(n) % lines.length];
}

function NameButton({ userId, guildId, className }: { userId: string | null; guildId: string | null; className?: string }) {
  const name = useStore((s) => displayName(s, userId, guildId));
  const color = useStore((s) => roleColor(s, guildId, userId));
  return (
    <button
      className={cn('font-medium hover:underline', className)}
      style={color ? { color } : undefined}
      onClick={(e) => userId && openProfile({ userId, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'right' })}
    >
      {name}
    </button>
  );
}

function SystemMessage({ m, channel }: { m: Message; channel: Channel }) {
  const guildId = channel.guildId;
  const meId = useStore((s) => s.me?.id);
  const inCall = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  const callLive = useStore((s) => s.calls[channel.id]?.messageId === m.id);
  const metaUser = typeof m.meta?.userId === 'string' ? (m.meta.userId as string) : null;
  const time = (
    <Tooltip label={formatFull(m.createdAt)}>
      <span className="text-xs text-shade ml-2">{formatStamp(m.createdAt)}</span>
    </Tooltip>
  );
  let icon = <ArrowRight size={16} className="text-mint" />;
  let body: React.ReactNode = null;

  if (m.type === 'member_join') {
    const [a, b] = pickLine(m.id, JOIN_LINES).split('{name}');
    body = (
      <>
        {a}
        <NameButton userId={m.authorId} guildId={guildId} className="text-regolith" />
        {b}
      </>
    );
  } else if (m.type === 'call') {
    const ended = m.call?.endedAt;
    const missed = ended && meId && m.authorId !== meId && !m.call?.participants.includes(meId);
    icon = missed ? <PhoneMissed size={16} className="text-rose" /> : <Phone size={16} className="text-mint" />;
    body = missed ? (
      <>
        You missed a call from <NameButton userId={m.authorId} guildId={null} className="text-regolith" />.
      </>
    ) : ended ? (
      <>
        <NameButton userId={m.authorId} guildId={null} className="text-regolith" /> started a call that lasted {formatDuration(new Date(ended).getTime() - new Date(m.createdAt).getTime())}.
      </>
    ) : (
      <>
        <NameButton userId={m.authorId} guildId={null} className="text-regolith" /> started a call.
        {callLive && !inCall ? (
          <button className="ml-2 px-2.5 h-6 rounded-md bg-mint text-ink text-xs font-semibold" onClick={() => void joinVoice(channel.id)}>
            Join call
          </button>
        ) : null}
      </>
    );
  } else if (m.type === 'pin') {
    icon = <Pin size={16} className="text-dust" />;
    body = (
      <>
        <NameButton userId={m.authorId} guildId={guildId} className="text-regolith" /> pinned a message.{' '}
        <button className="text-sky hover:underline" onClick={() => openModal({ type: 'pins', channelId: channel.id })}>
          See pinned messages
        </button>
      </>
    );
  } else if (m.type === 'group_add') {
    icon = <UserPlus size={16} className="text-mint" />;
    body = (
      <>
        <NameButton userId={m.authorId} guildId={null} className="text-regolith" /> added <NameButton userId={metaUser} guildId={null} className="text-regolith" /> to the group.
      </>
    );
  } else if (m.type === 'group_remove') {
    icon = <UserMinus size={16} className="text-rose" />;
    body =
      metaUser === m.authorId ? (
        <>
          <NameButton userId={m.authorId} guildId={null} className="text-regolith" /> left the group.
        </>
      ) : (
        <>
          <NameButton userId={m.authorId} guildId={null} className="text-regolith" /> removed <NameButton userId={metaUser} guildId={null} className="text-regolith" /> from the group.
        </>
      );
  } else if (m.type === 'group_rename') {
    icon = <Pencil size={16} className="text-dust" />;
    body = (
      <>
        <NameButton userId={m.authorId} guildId={null} className="text-regolith" /> renamed the group to <span className="text-regolith font-medium">{String(m.meta?.name ?? '')}</span>.
      </>
    );
  }
  return (
    <div className="flex items-center gap-4 pl-[22px] pr-4 py-1 mt-1 text-[15px] text-dust hover:bg-night-1/50">
      <span className="w-5 flex justify-center shrink-0">{icon}</span>
      <span className="min-w-0">
        {body}
        {time}
      </span>
    </div>
  );
}

function ReplyLine({ m, guildId, onJump }: { m: Message; guildId: string | null; onJump: (id: string) => void }) {
  const r = m.replyTo;
  const author = useStore((s) => (r?.authorId ? s.users[r.authorId] : null));
  return (
    <div className="flex items-center gap-1.5 pl-[72px] pr-4 pt-0.5 text-[13px] text-shade relative min-w-0">
      <span className="absolute left-[34px] top-[11px] w-[33px] h-[10px] border-l-2 border-t-2 border-night-6 rounded-tl-md" aria-hidden />
      {r ? (
        <>
          <Avatar user={author} userId={r.authorId} size={16} />
          <NameButton userId={r.authorId} guildId={guildId} className="text-dust text-[13px] shrink-0" />
          <button className="truncate hover:text-regolith text-left min-w-0" onClick={() => onJump(r.id)}>
            {r.content ? plainPreview(r.content, guildId) : r.hasAttachments ? 'Click to see attachment' : r.hasEmbeds ? 'GIF' : '…'}
          </button>
        </>
      ) : (
        <span className="italic">Original message was deleted</span>
      )}
    </div>
  );
}

function EditBox({ m, channel }: { m: Message; channel: Channel }) {
  const [text, setText] = useState(() => decodeContent(m.content, channel.guildId));
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 320) + 'px';
  }, []);
  const save = async () => {
    setEditing(null);
    if (text.trim() === decodeContent(m.content, channel.guildId).trim()) return;
    if (!text.trim() && !m.attachments.length && !m.embeds.length) {
      confirmDelete(m);
      return;
    }
    await editMessage(m, text, channel);
  };
  return (
    <div className="mt-1">
      <Textarea
        ref={ref}
        value={text}
        rows={1}
        onChange={(e) => {
          setText(e.target.value);
          e.target.style.height = 'auto';
          e.target.style.height = Math.min(e.target.scrollHeight, 320) + 'px';
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setEditing(null);
          } else if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void save();
          }
        }}
        className="bg-night-3 border-night-5 text-[15px]"
        aria-label="Edit message"
      />
      <div className="text-xs text-shade mt-1">
        Escape to <button className="text-sky hover:underline" onClick={() => setEditing(null)}>cancel</button>, Enter to{' '}
        <button className="text-sky hover:underline" onClick={() => void save()}>save</button>
      </div>
    </div>
  );
}

function confirmDelete(m: Message) {
  confirmDialog({
    title: 'Delete message?',
    body: 'This can’t be undone.',
    confirmLabel: 'Delete',
    danger: true,
    onConfirm: () => deleteMessageApi(m),
  });
}

function Embeds({ m, compact }: { m: Message; compact?: boolean }) {
  const yt = m.content ? collectLinks(parseMarkdown(m.content)).map(youtubeId).filter(Boolean).slice(0, 2) : [];
  return (
    <>
      {m.embeds.map((e, i) => (e.type === 'gif' ? <GifEmbedView key={i} gif={e} compact={compact} /> : null))}
      {(yt as string[]).map((id) => (
        <YouTubeEmbed key={id} id={id} compact={compact} />
      ))}
    </>
  );
}

export const MessageItem = memo(function MessageItem({ m, channel, grouped, perms, highlight, onJump }: MessageItemProps) {
  const meId = useStore((s) => s.me?.id);
  const editing = useUI((s) => s.editing === m.id);
  const compact = false;
  const [reactAnchor, setReactAnchor] = useState<DOMRect | null>(null);
  const [moreAnchor, setMoreAnchor] = useState<DOMRect | null>(null);
  const guildId = channel.guildId;
  const isDm = !guildId;
  const mine = m.authorId === meId;
  const mentionsMe = useStore((s) => {
    const me = s.me?.id;
    if (!me || m.authorId === me) return false;
    if (m.mentions.includes(me) || m.mentionEveryone) return true;
    if (guildId && m.mentionRoles.length) {
      const roles = s.members[guildId]?.[me]?.roles ?? [];
      return m.mentionRoles.some((r) => roles.includes(r));
    }
    return false;
  });
  const author = useStore((s) => (m.authorId ? s.users[m.authorId] : null));
  const lastRect = useRef<DOMRect | null>(null);

  if (m.type !== 'default' && m.type !== 'reply') return <SystemMessage m={m} channel={channel} />;

  const local = m.pending || m.failed;
  const canManage = !isDm && can(perms, Permissions.MANAGE_MESSAGES);
  const canReact = can(perms, Permissions.ADD_REACTIONS) && !local;
  const canPin = !local && (isDm || canManage);

  const menu: MenuItem[] = local
    ? []
    : [
        ...(canReact ? [{ label: 'Add reaction', icon: <SmilePlus size={16} />, onClick: () => setReactAnchor(lastRect.current) }] : []),
        ...(can(perms, Permissions.SEND_MESSAGES) ? [{ label: 'Reply', icon: <CornerUpLeft size={16} />, onClick: () => setReplying(channel.id, { messageId: m.id, ping: true }) }] : []),
        ...(mine ? [{ label: 'Edit message', icon: <Pencil size={16} />, onClick: () => setEditing(m.id) }] : []),
        ...(canPin ? [{ label: m.pinned ? 'Unpin message' : 'Pin message', icon: <Pin size={16} />, onClick: () => void togglePin(m) }] : []),
        ...(m.content ? [{ label: 'Copy text', icon: <Copy size={16} />, onClick: () => void copyText(decodeContent(m.content, guildId), 'Message copied') }] : []),
        ...(mine || canManage ? [{ separator: true }, { label: 'Delete message', icon: <Trash2 size={16} />, danger: true, onClick: () => confirmDelete(m) }] : []),
      ];

  const onContext = (e: React.MouseEvent) => {
    if (!menu.length || (e.target as HTMLElement).closest('a, img, video')) return;
    lastRect.current = new DOMRect(e.clientX, e.clientY, 0, 0);
    openContextMenu(e, menu);
  };

  return (
    <div
      id={`msg-${m.id}`}
      data-msg={m.id}
      onContextMenu={onContext}
      className={cn(
        'group/msg relative pr-4',
        grouped ? 'pt-0.5' : 'mt-[17px]',
        mentionsMe && 'bg-moon/[0.06] before:absolute before:left-0 before:inset-y-0 before:w-0.5 before:bg-moon',
        highlight && 'flash',
        !editing && 'hover:bg-night-1/60',
      )}
    >
      {m.replyToId ? <ReplyLine m={m} guildId={guildId} onJump={onJump} /> : null}
      <div className="flex">
        <div className="w-[72px] shrink-0 flex justify-center">
          {grouped ? (
            <Tooltip label={formatFull(m.createdAt)}>
              <span className="text-[11px] text-shade opacity-0 group-hover/msg:opacity-100 select-none mt-[5px] tabular-nums">{formatTime(m.createdAt)}</span>
            </Tooltip>
          ) : (
            <button
              className="mt-0.5 h-10 rounded-full"
              aria-label="Open profile"
              onClick={(e) => m.authorId && openProfile({ userId: m.authorId, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'right' })}
            >
              <Avatar user={author} userId={m.authorId} size={40} />
            </button>
          )}
        </div>
        <div className="flex-1 min-w-0 pb-0.5">
          {!grouped ? (
            <div className="flex items-baseline gap-2 leading-[22px]">
              <NameButton userId={m.authorId} guildId={guildId} className="text-regolith text-[15px]" />
              <Tooltip label={formatFull(m.createdAt)}>
                <span className="text-xs text-shade select-none">{formatStamp(m.createdAt)}</span>
              </Tooltip>
            </div>
          ) : null}
          {editing ? (
            <EditBox m={m} channel={channel} />
          ) : m.content ? (
            <MessageContent content={m.content} guildId={guildId} edited={m.editedAt} className={cn(local && 'opacity-60', m.failed && 'text-rose')} />
          ) : null}
          {m.localFiles?.length && m.pending ? (
            <div className="mt-1 max-w-[420px] p-3 rounded-lg bg-night-3 border border-white/5 text-sm text-dust">
              <div className="flex items-center gap-2">
                <Spinner size={14} />
                Uploading {m.localFiles.length === 1 ? m.localFiles[0].name : `${m.localFiles.length} files`}
                {m.progress !== undefined ? <span className="ml-auto tabular-nums">{Math.round(m.progress * 100)}%</span> : null}
              </div>
              <div className="h-1.5 rounded-full bg-night-0 mt-2 overflow-hidden">
                <div className="h-full bg-moon transition-[width]" style={{ width: `${Math.round((m.progress ?? 0) * 100)}%` }} />
              </div>
            </div>
          ) : null}
          <Attachments items={m.attachments} />
          <Embeds m={m} compact={compact} />
          <Reactions m={m} guildId={guildId} canReact={canReact} />
          {m.failed ? (
            <div className="text-xs text-rose mt-1 flex items-center gap-3">
              Didn’t send.
              <button className="text-sky hover:underline inline-flex items-center gap-1" onClick={() => retrySend(m.nonce!)}>
                <RotateCw size={12} /> Try again
              </button>
              <button
                className="text-dust hover:underline"
                onClick={() => {
                  forgetRetry(m.nonce!);
                  dropPending(channel.id, m.nonce!);
                }}
              >
                Discard
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {!local && !editing ? (
        <div className="absolute -top-4 right-4 hidden group-hover/msg:flex focus-within:flex items-center bg-night-1 border border-white/8 rounded-lg shadow-lg p-0.5 z-10">
          {canReact ? (
            <IconButton label="Add reaction" onClick={(e) => setReactAnchor(e.currentTarget.getBoundingClientRect())}>
              <SmilePlus size={17} />
            </IconButton>
          ) : null}
          {can(perms, Permissions.SEND_MESSAGES) ? (
            <IconButton label="Reply" onClick={() => setReplying(channel.id, { messageId: m.id, ping: !mine })}>
              <CornerUpLeft size={17} />
            </IconButton>
          ) : null}
          {mine ? (
            <IconButton label="Edit" onClick={() => setEditing(m.id)}>
              <Pencil size={16} />
            </IconButton>
          ) : null}
          <IconButton label="More" onClick={(e) => setMoreAnchor(e.currentTarget.getBoundingClientRect())}>
            <MoreHorizontal size={17} />
          </IconButton>
        </div>
      ) : null}
      {reactAnchor ? (
        <EmojiPickerPopover
          anchor={reactAnchor}
          guildId={guildId}
          side="left"
          align="start"
          onClose={() => setReactAnchor(null)}
          onPick={(e) => {
            setReactAnchor(null);
            if (!m.reactions.find((r) => r.emoji === e)?.userIds.includes(meId ?? '')) void toggleReaction(m, e);
          }}
        />
      ) : null}
      {moreAnchor ? (
        <Popover anchor={moreAnchor} onClose={() => setMoreAnchor(null)} side="bottom" align="end">
          <MenuList
            items={menu.map((it) => (it.label === 'Add reaction' ? { ...it, onClick: () => setReactAnchor(moreAnchor) } : it))}
            onClose={() => setMoreAnchor(null)}
          />
        </Popover>
      ) : null}
    </div>
  );
});

