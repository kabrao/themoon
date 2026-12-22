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
  PinOff,
  RotateCw,
  SmilePlus,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { decodeContent, deleteMessageApi, editMessage, forgetRetry, retrySend, toggleReaction, togglePin } from '../../lib/chat';
import { cn, formatDuration, formatFull, formatStamp, formatTime } from '../../lib/format';
import { hasSalt } from '../../lib/salt';
import { can, Permissions } from '../../lib/perms';
import { sigStyle } from '../../lib/signature';
import { dropPending, displayName, roleColor, useStore, type ChatMessage } from '../../lib/store';
import type { Channel, Message } from '../../lib/types';
import { confirmDialog, copyText, openModal, openProfile, setEditing, setReplying, useUI } from '../../lib/ui';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { EmojiPickerPopover } from '../pickers/EmojiPicker';
import { IconButton, MenuList, Popover, Spinner, Tooltip, openContextMenu, type MenuItem } from '../ui';
import { Attachments, GifEmbedView, YouTubeEmbed, youtubeId } from './Attachments';
import { MessageContent, plainPreview } from './MessageContent';
import { Reactions } from './Reactions';
import { collectLinks, parseMarkdown } from '../../lib/markdown';
import { personProps } from '../profile/personMenu';
import { moderationItems } from '../profile/personMenu';
import { lastPointerWasTouch } from '../ui/ActionSheet';
import { MessageSheet } from './MessageSheet';

export interface MessageItemProps {
  m: ChatMessage;
  channel: Channel;
  grouped: boolean;
  perms: number;
  highlight: boolean;
  /** arrived while the channel was open: animate it in */
  fresh?: boolean;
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

/** Faces beside messages: bigger where there's room (--msg-face in chat-sky.css is the same number). */
const FACE = matchMedia('(min-width: 2200px)').matches ? 56 : matchMedia('(min-width: 768px)').matches ? 46 : 38;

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
      className={cn('font-medium hover:underline', !color && 'sig-text', className)}
      style={color ? { color } : sigStyle(userId)}
      onClick={(e) => userId && openProfile({ userId, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'right' })}
      {...personProps(userId, guildId)}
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
      <span className="text-xs text-shade ml-2 whitespace-nowrap">{hasSalt('words') ? formatTime(m.createdAt) : formatStamp(m.createdAt)}</span>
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
    const iDeclined = missed && !!m.call?.declined?.includes(meId!);
    // Nobody but the caller ever joined: it wasn't a call that "lasted" anything.
    const unanswered = ended && meId && m.authorId === meId && (m.call?.participants ?? []).every((id) => id === meId);
    icon = missed || unanswered ? <PhoneMissed size={16} className="text-rose" /> : <Phone size={16} className="text-mint" />;
    body = iDeclined ? (
      <>
        You declined a call from <NameButton userId={m.authorId} guildId={null} className="text-regolith" />.
      </>
    ) : missed ? (
      <>
        You missed a call from <NameButton userId={m.authorId} guildId={null} className="text-regolith" />.
      </>
    ) : unanswered ? (
      <>{m.call?.declined?.length ? 'You called. They declined.' : 'You called. No answer.'}</>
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
    <div id={`msg-${m.id}`} role="article" aria-labelledby={`msg-${m.id}-text`} className="msg-row flex items-center gap-3 px-4 sm:px-6 md:px-8 py-1.5 mt-1.5">
      <div className="w-[var(--msg-face)] shrink-0 flex justify-center">
        <span className="w-7 h-7 rounded-full ring-1 ring-white/[0.1] flex items-center justify-center">{icon}</span>
      </div>
      <div className="min-w-0 text-[14.5px] text-dust">
        <span id={`msg-${m.id}-text`} className="min-w-0">
          {body}
          {time}
        </span>
      </div>
    </div>
  );
}

function ReplyLine({ m, guildId, onJump, mine }: { m: Message; guildId: string | null; onJump: (id: string) => void; mine: boolean }) {
  const r = m.replyTo;
  const author = useStore((s) => (r?.authorId ? s.users[r.authorId] : null));
  return (
    <div
      className={cn('flex items-center gap-1.5 max-w-full min-w-0 mb-0.5 text-[13.5px] text-shade', mine && 'opacity-95')}
    >
      <CornerUpLeft size={12} className="shrink-0" />
      {r ? (
        <>
          <Avatar user={author} userId={r.authorId} size={16} />
          <NameButton userId={r.authorId} guildId={guildId} className="text-dust text-[14.5px] shrink-0" />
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
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    if (text.trim() === decodeContent(m.content, channel.guildId).trim()) {
      setEditing(null);
      return;
    }
    if (!text.trim() && !m.attachments.length && !m.embeds.length) {
      setEditing(null);
      confirmDelete(m);
      return;
    }
    // Close the editor only once the edit is saved, so a failed save keeps your text.
    setSaving(true);
    const ok = await editMessage(m, text, channel);
    setSaving(false);
    if (ok && useUI.getState().editing === m.id) setEditing(null);
  };
  return (
    <div className="mt-1">
      <textarea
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
        className="w-full px-3.5 py-2.5 rounded-card bg-night-3 ring-1 ring-inset ring-white/[0.07] border-0 outline-none focus:ring-moon/45 text-regolith text-[15px] leading-[22px] resize-none scroll-thin transition-shadow duration-150"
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

export const MessageItem = memo(function MessageItem({ m, channel, grouped, perms, highlight, fresh, onJump }: MessageItemProps) {
  const meId = useStore((s) => s.me?.id);
  const editing = useUI((s) => s.editing === m.id);
  const compact = false;
  const [reactAnchor, setReactAnchor] = useState<DOMRect | null>(null);
  const [moreAnchor, setMoreAnchor] = useState<DOMRect | null>(null);
  // phones: holding the message opens a sheet from the bottom edge instead of the menu
  const [sheet, setSheet] = useState(false);
  // the emoji picker opened from the sheet sits centred over the bottom edge, where the sheet was
  const [reactFromSheet, setReactFromSheet] = useState(false);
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
  const authorBlocked = useStore((s) => !!(m.authorId && s.blocked[m.authorId]));
  // what a screen reader says when the message gets focus: who and when, then the message itself
  const authorName = useStore((s) => displayName(s, m.authorId, guildId));
  const [reveal, setReveal] = useState(false);
  const lastRect = useRef<DOMRect | null>(null);
  // press and hold on a phone opens the message menu (iPhones never send a right-click)
  const hold = useRef<{ t: number; x: number; y: number } | null>(null);
  useEffect(() => () => window.clearTimeout(hold.current?.t), []);

  if (m.type !== 'default' && m.type !== 'reply') return <SystemMessage m={m} channel={channel} />;
  if (authorBlocked && !reveal) {
    return (
      <div id={`msg-${m.id}`} role="article" aria-label="A message from someone you blocked" className="msg-row flex items-center gap-3.5 px-4 sm:px-6 md:px-8 py-1">
        <div className="w-[var(--msg-face)] shrink-0" />
        <p className="text-[14.5px] text-shade">
          A message from someone you blocked.{' '}
          <button className="text-dust underline underline-offset-2 hover:text-regolith" onClick={() => setReveal(true)}>
            Show it
          </button>
        </p>
      </div>
    );
  }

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
        ...(canPin ? [{ label: m.pinned ? 'Unpin message' : 'Pin message', icon: m.pinned ? <PinOff size={16} /> : <Pin size={16} />, onClick: () => void togglePin(m) }] : []),
        ...(m.content ? [{ label: 'Copy text', icon: <Copy size={16} />, onClick: () => void copyText(decodeContent(m.content, guildId), 'Message copied') }] : []),
        ...(mine || canManage ? [{ separator: true }, { label: 'Delete message', icon: <Trash2 size={16} />, danger: true, onClick: () => confirmDelete(m) }] : []),
        // Mods: deal with the person who wrote it, right from the message.
        ...(() => {
          const mod = !mine && m.authorId ? moderationItems(guildId, m.authorId, { nameInLabel: true }) : [];
          return mod.length ? [{ separator: true }, ...mod] : [];
        })(),
      ];

  const openSheet = () => {
    if (!menu.length) return;
    navigator.vibrate?.(8);
    setSheet(true);
  };
  const onContext = (e: React.MouseEvent) => {
    if (!menu.length || (e.target as HTMLElement).closest('a, img, video')) return;
    // a long press on a touch screen (Android sends it as a right-click): the sheet, not the menu
    if (lastPointerWasTouch()) {
      e.preventDefault();
      if (!sheet) openSheet();
      return;
    }
    lastRect.current = new DOMRect(e.clientX, e.clientY, 0, 0);
    openContextMenu(e, menu);
    // one menu at a time: hide the hover toolbar until the menu closes (next click or key)
    const row = e.currentTarget as HTMLElement;
    row.classList.add('ctx-open');
    const done = (ev: Event) => {
      if (ev instanceof KeyboardEvent && /^Arrow|^(Home|End|Shift|Control|Alt|Meta)$|^\S$/.test(ev.key)) return;
      row.classList.remove('ctx-open');
      window.removeEventListener('pointerdown', done, true);
      window.removeEventListener('keydown', done, true);
    };
    window.addEventListener('pointerdown', done, true);
    window.addEventListener('keydown', done, true);
  };
  // One menu at a time: a profile card opened from this row (avatar or name) hides the hover toolbar until it closes
  const onRowClick = (e: React.MouseEvent) => {
    const opened = useUI.getState().profile;
    if (!opened) return;
    const row = e.currentTarget as HTMLElement;
    row.classList.add('ctx-open');
    const stop = useUI.subscribe((st) => {
      if (st.profile === opened) return;
      row.classList.remove('ctx-open');
      stop();
    });
  };
  const endHold = () => {
    window.clearTimeout(hold.current?.t);
    hold.current = null;
  };
  const onTouchStart = (e: React.TouchEvent) => {
    endHold();
    if (!menu.length || e.touches.length !== 1 || (e.target as HTMLElement).closest('a, img, video, button')) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const t = window.setTimeout(() => {
      hold.current = null;
      lastRect.current = new DOMRect(x, y, 0, 0);
      openSheet();
    }, 480);
    hold.current = { t, x, y };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const h = hold.current;
    if (h && Math.hypot(e.touches[0].clientX - h.x, e.touches[0].clientY - h.y) > 10) endHold();
  };

  const time = formatTime(m.createdAt);
  return (
    <div
      id={`msg-${m.id}`}
      data-msg={m.id}
      role="article"
      aria-label={`${authorName}, ${formatFull(m.createdAt)}`}
      aria-describedby={m.content && !editing ? `msg-${m.id}-text` : undefined}
      onContextMenu={(e) => {
        endHold();
        onContext(e);
      }}
      onClick={onRowClick}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={endHold}
      onTouchCancel={endHold}
      className={cn(
        'msg-row group/msg relative flex gap-3.5 md:gap-4 px-4 sm:px-6 md:px-8',
        grouped ? 'py-[2px]' : 'pt-2 pb-[2px] mt-2',
        mentionsMe && 'msg-mention',
        highlight && 'flash',
        fresh && 'msg-in',
        fresh && mine && 'is-mine',
      )}
    >
      <div className="w-[var(--msg-face)] shrink-0">
        {grouped ? (
          <Tooltip label={formatFull(m.createdAt)}>
            <span className="block text-right pr-0.5 pt-[3px] text-[12.5px] leading-5 text-shade tabular-nums whitespace-nowrap select-none opacity-0 group-hover/msg:opacity-100 group-focus-within/msg:opacity-100 transition-opacity">
              {time}
            </span>
          </Tooltip>
        ) : (
          <button
            className="press mt-0.5 w-[var(--msg-face)] h-[var(--msg-face)] rounded-full"
            aria-label="Open profile"
            onClick={(e) => m.authorId && openProfile({ userId: m.authorId, guildId, rect: e.currentTarget.getBoundingClientRect(), side: 'right' })}
            {...personProps(m.authorId, guildId)}
          >
            <Avatar user={author} userId={m.authorId} size={FACE} />
          </button>
        )}
      </div>
      <div className={cn('relative min-w-0 flex-1 flex flex-col items-start')}>
        {m.replyToId ? <ReplyLine m={m} guildId={guildId} onJump={onJump} mine={mine} /> : null}
        {!grouped ? (
          <div className="msg-by flex items-baseline gap-2 leading-5 mb-0.5">
            <NameButton userId={m.authorId} guildId={guildId} className="text-[15.5px] font-semibold" />
            <Tooltip label={formatFull(m.createdAt)}>
              <span className="text-[13.5px] text-shade select-none tabular-nums">{/* the day line above already says "Last night", so the words flavor shows only the time */}
                {sameDayAsToday(m.createdAt) || hasSalt('words') ? time : formatStamp(m.createdAt)}</span>
            </Tooltip>
          </div>
        ) : null}
        {editing ? (
          <div className="w-full max-w-[900px]">
            <EditBox m={m} channel={channel} />
          </div>
        ) : m.content ? (
          <div id={`msg-${m.id}-text`} className={cn('max-w-[900px] w-full text-regolith', local && 'opacity-60')}>
            <MessageContent content={m.content} guildId={guildId} edited={m.editedAt} className={cn(m.failed && 'text-rose')} />
          </div>
        ) : null}
        {m.localFiles?.length && m.pending ? (
          <div className="mt-1.5 w-[300px] max-w-full px-3.5 py-2.5 rounded-card bg-night-3 text-sm text-dust">
            <div className="flex items-center gap-2">
              <Spinner size={14} />
              <span className="truncate">Uploading {m.localFiles.length === 1 ? m.localFiles[0].name : `${m.localFiles.length} files`}</span>
              {m.progress !== undefined ? <span className="ml-auto tabular-nums">{Math.round(m.progress * 100)}%</span> : null}
            </div>
            <div className="h-1.5 rounded-full bg-night-0 mt-2 overflow-hidden">
              <div className="h-full bg-moon transition-[width] duration-300" style={{ width: `${Math.round((m.progress ?? 0) * 100)}%` }} />
            </div>
          </div>
        ) : null}
        <div className="flex flex-col items-start max-w-full">
          <Attachments items={m.attachments} />
          <Embeds m={m} compact={compact} />
        </div>
        <Reactions m={m} guildId={guildId} canReact={canReact} />
        {m.failed ? (
          <div className="text-xs text-rose mt-1 flex flex-wrap items-center gap-x-3 gap-y-1" role="alert">
            <span>Didn’t send.{m.error ? ` ${m.error}` : ''}</span>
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

      {!local && !editing ? (
        <div className="msg-toolbar absolute right-4 sm:right-6 md:right-8 -top-4 z-10 flex items-center glass rounded-control p-0.5 transition-opacity duration-100 opacity-0 pointer-events-none group-hover/msg:opacity-100 group-hover/msg:pointer-events-auto group-focus-visible/msg:opacity-100 group-focus-visible/msg:pointer-events-auto group-has-[:focus-visible]/msg:opacity-100 group-has-[:focus-visible]/msg:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto [@media(hover:none)]:hidden">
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
          side={reactFromSheet ? 'top' : 'left'}
          align={reactFromSheet ? 'center' : 'start'}
          onClose={() => {
            setReactAnchor(null);
            setReactFromSheet(false);
          }}
          onPick={(e) => {
            setReactAnchor(null);
            setReactFromSheet(false);
            if (!m.reactions.find((r) => r.emoji === e)?.userIds.includes(meId ?? '')) void toggleReaction(m, e);
          }}
        />
      ) : null}
      {sheet ? (
        <MessageSheet
          m={m}
          guildId={guildId}
          mine={mine}
          canReact={canReact}
          actions={[
            ...(can(perms, Permissions.SEND_MESSAGES) ? [{ label: 'Reply', icon: <CornerUpLeft size={18} />, onClick: () => setReplying(channel.id, { messageId: m.id, ping: !mine }) }] : []),
            ...(m.content ? [{ label: 'Copy text', icon: <Copy size={18} />, onClick: () => void copyText(decodeContent(m.content, guildId), 'Message copied') }] : []),
            ...(mine ? [{ label: 'Edit message', icon: <Pencil size={18} />, onClick: () => setEditing(m.id) }] : []),
            ...(canPin ? [{ label: m.pinned ? 'Unpin message' : 'Pin message', icon: m.pinned ? <PinOff size={18} /> : <Pin size={18} />, onClick: () => void togglePin(m) }] : []),
          ]}
          danger={mine || canManage ? [{ label: 'Delete message', icon: <Trash2 size={18} />, danger: true, onClick: () => confirmDelete(m) }] : []}
          onMoreReactions={() => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            setReactFromSheet(true);
            setReactAnchor(new DOMRect(0, h - 12, w, 0));
          }}
          onClose={() => setSheet(false)}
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


function sameDayAsToday(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString();
}
