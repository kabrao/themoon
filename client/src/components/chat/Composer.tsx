import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, AtSign, Plus, EyeOff, FileText, MessagesSquare, Smile, Sticker, X } from 'lucide-react';
import { sendMessage } from '../../lib/chat';
import { drafts, setAttachedCount } from '../../lib/drafts';
import { loadEmoji, searchEmoji } from '../../lib/emoji';
import { cn, formatBytes, timeoutEnds } from '../../lib/format';
import { can, Permissions } from '../../lib/perms';
import { emitTyping } from '../../lib/socket';
import { allEmojis, displayName, dmName, getState, roleColor, useStore } from '../../lib/store';
import type { Channel, GifResult } from '../../lib/types';
import { Limits, isTimedOut } from '../../lib/types';
import { setEditing, setReplying, toast, useUI } from '../../lib/ui';
import { emojiUrl } from '../../lib/urls';
import { Avatar } from '../Avatar';
import { EmojiPicker } from '../pickers/EmojiPicker';
import { GifPicker } from '../pickers/GifPicker';
import { Popover, Tooltip } from '../ui';

const fileAdders = new Map<string, (files: File[]) => void>();
export function addFilesToComposer(channelId: string, files: File[]) {
  fileAdders.get(channelId)?.(files);
}

interface PendingFile {
  id: string;
  file: File;
  url: string | null;
  spoiler: boolean;
}

interface AcItem {
  key: string;
  insert: string;
  node: ReactNode;
}
interface Ac {
  kind: '@' | ':' | '#';
  start: number;
  end: number;
  items: AcItem[];
  index: number;
}

function TypingBar({ channelId, guildId }: { channelId: string; guildId: string | null }) {
  const names = useStore((s) => {
    const t = s.typing[channelId];
    if (!t) return '';
    const now = Date.now();
    return Object.entries(t)
      .filter(([, until]) => until > now)
      .map(([id]) => displayName(s, id, guildId))
      .join('\u0000');
  });
  const list = names ? names.split('\u0000') : [];
  if (!list.length) return <div className="h-6" />;
  const text =
    list.length === 1
      ? `${list[0]} is typing…`
      : list.length === 2
        ? `${list[0]} and ${list[1]} are typing…`
        : list.length === 3
          ? `${list[0]}, ${list[1]} and ${list[2]} are typing…`
          : 'Several people are typing…';
  return (
    <div className="h-6 flex items-center gap-2 px-2 text-xs text-dust" aria-live="polite">
      <span className="flex gap-0.5" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="w-1.5 h-1.5 rounded-full bg-dust animate-bounce" style={{ animationDelay: `${i * 140}ms` }} />
        ))}
      </span>
      <span className="truncate">{text}</span>
    </div>
  );
}

export function Composer({ channel, perms }: { channel: Channel; perms: number }) {
  const config = useStore((s) => s.config);
  const placeholderName = useStore((s) => (channel.guildId ? channel.name : dmName(s, channel)));
  const [text, setText] = useState(() => drafts.get(channel.id) ?? '');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [picker, setPicker] = useState<null | 'emoji' | 'gif'>(null);
  const [ac, setAc] = useState<Ac | null>(null);
  const replying = useUI((s) => s.replying[channel.id]);
  const replyAuthor = useStore((s) => {
    if (!replying) return null;
    const m = s.messages[channel.id]?.items.find((x) => x.id === replying.messageId);
    return m ? displayName(s, m.authorId, channel.guildId) : null;
  });
  const ta = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const sendBtn = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  const myTimeout = useStore((s) => {
    const t = channel.guildId && s.me ? s.members[channel.guildId]?.[s.me.id]?.timeoutUntil : null;
    return isTimedOut(t) ? t! : null;
  });
  const canSend = can(perms, Permissions.SEND_MESSAGES);
  const canAttach = can(perms, Permissions.ATTACH_FILES);

  useEffect(() => {
    drafts.set(channel.id, text);
  }, [channel.id, text]);

  useEffect(() => {
    loadEmoji().catch(() => {});
    if (window.matchMedia('(min-width: 768px)').matches) ta.current?.focus();
  }, []);

  useEffect(() => {
    if (replying) ta.current?.focus();
  }, [replying]);

  useEffect(() => resize(), [text]);

  // Free image previews when the composer goes away (read the latest list from a ref, not the first render's).
  const filesRef = useRef(files);
  filesRef.current = files;
  useEffect(() => {
    setAttachedCount(channel.id, files.length);
  }, [channel.id, files.length]);
  useEffect(
    () => () => {
      filesRef.current.forEach((f) => f.url && URL.revokeObjectURL(f.url));
      setAttachedCount(channel.id, 0);
    },
    [channel.id],
  );

  const addFiles = (list: File[]) => {
    if (!canAttach) {
      toast("You can't upload files here.", 'error');
      return;
    }
    const max = (config?.maxUploadMb ?? 50) * 1024 * 1024;
    const ok: PendingFile[] = [];
    for (const f of list) {
      if (f.size > max) {
        toast(`${f.name} is over the ${config?.maxUploadMb ?? 50} MB limit.`, 'error');
        continue;
      }
      ok.push({ id: Math.random().toString(36).slice(2), file: f, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : null, spoiler: false });
    }
    setFiles((prev) => {
      const next = [...prev, ...ok];
      if (next.length > Limits.MAX_ATTACHMENTS) toast(`You can attach up to ${Limits.MAX_ATTACHMENTS} files at once.`);
      return next.slice(0, Limits.MAX_ATTACHMENTS);
    });
    ta.current?.focus();
  };

  useEffect(() => {
    fileAdders.set(channel.id, addFiles);
    return () => {
      fileAdders.delete(channel.id);
    };
  });

  function resize() {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4)) + 'px';
  }

  const computeAc = (value: string, caret: number): Ac | null => {
    const before = value.slice(0, caret);
    const m = /(^|\s)([@:#])([^\s@:#]{0,32})$/.exec(before);
    if (!m) return null;
    const kind = m[2] as Ac['kind'];
    const query = m[3].toLowerCase();
    const start = caret - m[3].length - 1;
    const s = getState();
    let items: AcItem[] = [];
    if (kind === '@') {
      const ids = channel.guildId ? Object.keys(s.members[channel.guildId] ?? {}) : (channel.recipientIds ?? []);
      const scored = ids
        .map((id) => {
          const u = s.users[id];
          if (!u) return null;
          const dn = displayName(s, id, channel.guildId).toLowerCase();
          const un = u.username;
          const score = un.startsWith(query) || dn.startsWith(query) ? 0 : un.includes(query) || dn.includes(query) ? 1 : -1;
          return score < 0 ? null : { id, u, score, dn };
        })
        .filter(Boolean) as { id: string; u: any; score: number; dn: string }[];
      scored.sort((a, b) => a.score - b.score || a.dn.localeCompare(b.dn));
      items = scored.slice(0, 8).map(({ id, u }) => ({
        key: id,
        insert: `@${u.username} `,
        node: (
          <>
            <Avatar userId={id} size={24} />
            <span className="font-medium" style={{ color: roleColor(s, channel.guildId, id) }}>
              {displayName(s, id, channel.guildId)}
            </span>
            <span className="text-shade text-sm">@{u.username}</span>
          </>
        ),
      }));
      if (channel.guildId) {
        const canEveryone = can(perms, Permissions.MENTION_EVERYONE);
        const roles = Object.values(s.roles[channel.guildId] ?? {}).filter(
          (r) => !r.isDefault && (r.mentionable || canEveryone) && r.name.toLowerCase().includes(query),
        );
        for (const r of roles.slice(0, 4)) {
          items.push({
            key: 'r' + r.id,
            insert: /\s/.test(r.name) ? `<@&${r.id}> ` : `@${r.name} `,
            node: (
              <>
                <AtSign size={18} style={{ color: r.color != null ? '#' + r.color.toString(16).padStart(6, '0') : undefined }} />
                <span className="font-medium">{r.name}</span>
                <span className="text-shade text-sm">Role</span>
              </>
            ),
          });
        }
        if (canEveryone) {
          for (const k of ['everyone', 'here']) {
            if (k.startsWith(query)) {
              items.push({
                key: k,
                insert: `@${k} `,
                node: (
                  <>
                    <AtSign size={18} className="text-dust" />
                    <span className="font-medium">@{k}</span>
                    <span className="text-shade text-sm">{k === 'everyone' ? 'Notify everyone in the space' : 'Notify everyone online'}</span>
                  </>
                ),
              });
            }
          }
        }
      }
    } else if (kind === ':') {
      if (query.length < 2) return null;
      const custom = allEmojis(s)
        .filter((e) => e.name.toLowerCase().includes(query))
        .sort((a, b) => (a.guildId === channel.guildId ? -1 : 0) - (b.guildId === channel.guildId ? -1 : 0))
        .slice(0, 5)
        .map((e) => ({
          key: 'c' + e.id,
          insert: `:${e.name}: `,
          node: (
            <>
              <img draggable={false} src={emojiUrl(e.id, e.animated)} alt="" className="w-6 h-6 object-contain" />
              <span>:{e.name}:</span>
            </>
          ),
        }));
      const uni = searchEmoji(query, 8).map((e) => ({
        key: e.u,
        insert: e.u,
        node: (
          <>
            <span className="text-xl w-6 text-center">{e.u}</span>
            <span>:{e.sc[0] ?? e.n.replace(/\s+/g, '_')}:</span>
          </>
        ),
      }));
      items = [...custom, ...uni].slice(0, 10);
    } else if (kind === '#' && channel.guildId) {
      items = Object.values(s.channels)
        .filter((c) => c.guildId === channel.guildId && c.type !== 'category' && c.name.toLowerCase().includes(query))
        .slice(0, 8)
        .map((c) => ({
          key: c.id,
          insert: `#${c.name} `,
          node: (
            <>
              <MessagesSquare size={18} className="text-dust" />
              <span>{c.name}</span>
            </>
          ),
        }));
    }
    if (!items.length) return null;
    return { kind, start, end: caret, items, index: 0 };
  };

  const choose = (item: AcItem) => {
    if (!ac) return;
    const next = text.slice(0, ac.start) + item.insert + text.slice(ac.end);
    setText(next);
    setAc(null);
    const pos = ac.start + item.insert.length;
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(pos, pos);
    });
  };

  const insertAtCaret = (s: string) => {
    const el = ta.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + s + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + s.length, start + s.length);
    });
  };

  const send = async () => {
    if (!text.trim() && !files.length) return;
    if (text.length > Limits.MESSAGE_MAX) {
      toast(`Messages can be at most ${Limits.MESSAGE_MAX} characters. Yours has ${text.length}.`, 'error');
      return;
    }
    const content = text;
    // the arrow flies off and a new one rises in its place (only seen with the "moments" flavor)
    const b = sendBtn.current;
    if (b) {
      b.classList.remove('is-sent');
      void b.offsetWidth;
      b.classList.add('is-sent');
    }
    const list = files.map((f) => (f.spoiler && !/^SPOILER_/i.test(f.file.name) ? new File([f.file], `SPOILER_${f.file.name}`, { type: f.file.type }) : f.file));
    const reply = replying;
    files.forEach((f) => f.url && URL.revokeObjectURL(f.url));
    setText('');
    setFiles([]);
    setAc(null);
    setReplying(channel.id, undefined);
    drafts.delete(channel.id);
    lastTyping.current = 0; // the next keystroke announces typing again right away
    await sendMessage(channel, { content, files: list, replyToId: reply?.messageId ?? null, replyPing: reply?.ping ?? true });
  };

  const sendGif = async (g: GifResult) => {
    setPicker(null);
    const reply = replying;
    setReplying(channel.id, undefined);
    await sendMessage(channel, { content: '', gif: g, replyToId: reply?.messageId ?? null, replyPing: reply?.ping ?? true });
    ta.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (ac) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setAc({ ...ac, index: (ac.index + d + ac.items.length) % ac.items.length });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        choose(ac.items[ac.index]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAc(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    } else if (e.key === 'Escape' && replying) {
      e.preventDefault();
      setReplying(channel.id, undefined);
    } else if (e.key === 'ArrowUp' && !text) {
      const s = getState();
      const items = s.messages[channel.id]?.items ?? [];
      const mine = [...items].reverse().find((m) => m.authorId === s.me?.id && !m.pending && (m.type === 'default' || m.type === 'reply'));
      if (mine) {
        e.preventDefault();
        setEditing(mine.id);
      }
    }
  };

  const onChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const v = e.target.value;
    setText(v);
    setAc(computeAc(v, e.target.selectionStart ?? v.length));
    const now = Date.now();
    if (v.trim() && now - lastTyping.current > 7000) {
      lastTyping.current = now;
      emitTyping(channel.id);
    }
  };

  const fileList = useMemo(
    () =>
      files.map((f) => (
        <div key={f.id} className="relative w-[148px] shrink-0 rounded-lg bg-night-2 border border-white/5 p-2">
          <div className="h-[100px] rounded-md bg-night-0 flex items-center justify-center overflow-hidden">
            {f.url ? <img draggable={false} src={f.url} alt="" className={cn('w-full h-full object-cover', f.spoiler && 'blur-lg')} /> : <FileText size={36} className="text-sky" />}
          </div>
          <div className="text-xs mt-1.5 truncate">{f.file.name}</div>
          <div className="text-[12.5px] text-shade">{formatBytes(f.file.size)}</div>
          <div className="absolute -top-2 -right-2 flex bg-night-1 border border-white/8 rounded-md shadow">
            <Tooltip label={f.spoiler ? 'Remove spoiler' : 'Mark as spoiler'}>
              <button
                aria-label="Toggle spoiler"
                className={cn('p-1.5 hover:text-regolith', f.spoiler ? 'text-moon' : 'text-dust')}
                onClick={() => setFiles((all) => all.map((x) => (x.id === f.id ? { ...x, spoiler: !x.spoiler } : x)))}
              >
                <EyeOff size={15} />
              </button>
            </Tooltip>
            <Tooltip label="Remove">
              <button
                aria-label={`Remove ${f.file.name}`}
                className="p-1.5 text-rose hover:text-snow hover:bg-rose rounded-r-md"
                onClick={() => {
                  if (f.url) URL.revokeObjectURL(f.url);
                  setFiles((all) => all.filter((x) => x.id !== f.id));
                }}
              >
                <X size={15} />
              </button>
            </Tooltip>
          </div>
        </div>
      )),
    [files],
  );

  if (!canSend) {
    return (
      <div className="px-3 sm:px-6 pb-6 pt-1">
        <div className="h-12 rounded-card bg-night-3/60 flex items-center px-4 text-sm text-shade">
          {myTimeout ? `You’re timed out until ${timeoutEnds(myTimeout)}. You can still read and listen.` : 'You can’t send messages here.'}
        </div>
      </div>
    );
  }

  const over = text.length > Limits.MESSAGE_MAX - 200;
  return (
    <div className="composer-wrap px-3 sm:px-6 md:px-8 shrink-0 relative" ref={box}>
      {ac ? (
        <div className="pop-in absolute bottom-full left-3 right-3 sm:left-6 sm:right-6 md:left-8 md:right-8 mb-2 rounded-[16px] glass p-1.5 z-20 max-h-80 overflow-y-auto scroll-thin" role="listbox">
          <div className="px-2 pt-1 pb-1.5 text-xs text-shade">{ac.kind === '@' ? 'People' : ac.kind === ':' ? `Emoji matching “${text.slice(ac.start + 1, ac.end)}”` : 'Topics'}</div>
          {ac.items.map((it, i) => (
            <button
              key={it.key}
              role="option"
              aria-selected={i === ac.index}
              onMouseEnter={() => setAc({ ...ac, index: i })}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(it);
              }}
              className={cn('w-full flex items-center gap-2.5 px-2 h-9 rounded-lg text-left text-[15px]', i === ac.index ? 'bg-white/[0.08]' : '')}
            >
              {it.node}
            </button>
          ))}
        </div>
      ) : null}
      <div ref={surface} className="composer-box rounded-card bg-night-3 ring-1 ring-inset ring-white/[0.07] shadow-rise transition-shadow duration-200 hover:ring-white/[0.12] focus-within:ring-moon/45">
        {replying ? (
          <div className="slide-up flex items-center gap-2 pl-[54px] pr-3 h-9 text-[14.5px] text-dust border-b border-white/[0.06]">
            <span className="flex-1 truncate">
              Replying to <span className="font-medium text-regolith">{replyAuthor ?? 'a message'}</span>
            </span>
            <button
              onClick={() => setReplying(channel.id, { ...replying, ping: !replying.ping })}
              className={cn('text-xs font-semibold flex items-center gap-1', replying.ping ? 'text-sky' : 'text-shade')}
              aria-pressed={replying.ping}
              title={replying.ping ? 'They get a notification for your reply' : 'Your reply won’t notify them'}
            >
              <AtSign size={14} /> {replying.ping ? 'Notify on' : 'Notify off'}
            </button>
            <button aria-label="Cancel reply" onClick={() => setReplying(channel.id, undefined)} className="text-shade hover:text-regolith">
              <X size={16} />
            </button>
          </div>
        ) : null}
        {files.length ? <div className="flex gap-3 p-3 pt-4 overflow-x-auto scroll-thin border-b border-white/5">{fileList}</div> : null}
        <div className="flex items-end gap-1.5 p-1.5 md:p-2">
          {canAttach ? (
            <Tooltip label="Upload a file">
              <button aria-label="Upload a file" className="press w-10 h-10 rounded-full bg-night-4 flex items-center justify-center text-dust hover:text-ink hover:bg-moon transition-colors shrink-0" onClick={() => fileInput.current?.click()}>
                <Plus size={20} strokeWidth={2.2} />
              </button>
            </Tooltip>
          ) : (
            <span className="w-3" />
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <textarea
            ref={ta}
            value={text}
            rows={1}
            onChange={onChange}
            onKeyDown={onKeyDown}
            onBlur={() => setTimeout(() => setAc(null), 150)}
            onSelect={(e) => {
              const el = e.currentTarget;
              if (ac && (el.selectionStart ?? 0) < ac.start) setAc(null);
            }}
            onPaste={(e) => {
              const pasted = Array.from(e.clipboardData.files ?? []);
              if (pasted.length) {
                e.preventDefault();
                addFiles(pasted);
              }
            }}
            placeholder={`Message ${placeholderName}`}
            aria-label={`Message ${placeholderName}`}
            dir="auto"
            className="flex-1 min-w-0 bg-transparent resize-none outline-none py-[9px] text-[15px] md:text-[16px] leading-[22px] placeholder:text-shade max-h-[40vh] scroll-thin"
          />
          <div className="flex items-center h-10 shrink-0 gap-0.5">
            {config?.gifProvider ? (
              <Tooltip label="GIFs">
                <button
                  aria-label="Send a GIF"
                  onClick={() => setPicker(picker === 'gif' ? null : 'gif')}
                  className={cn('press w-9 h-9 flex items-center justify-center rounded-full hover:text-regolith hover:bg-white/[0.07]', picker === 'gif' ? 'text-moon' : 'text-dust')}
                >
                  <Sticker size={21} />
                </button>
              </Tooltip>
            ) : null}
            <Tooltip label="Emoji">
              <button
                aria-label="Add emoji"
                onClick={() => setPicker(picker === 'emoji' ? null : 'emoji')}
                className={cn('press w-9 h-9 flex items-center justify-center rounded-full hover:text-regolith hover:bg-white/[0.07]', picker === 'emoji' ? 'text-moon' : 'text-dust')}
              >
                <Smile size={21} />
              </button>
            </Tooltip>
            <button
              ref={sendBtn}
              aria-label="Send"
              onAnimationEnd={(e) => e.currentTarget.classList.remove('is-sent')}
              onClick={() => void send()}
              disabled={!text.trim() && !files.length}
              className={cn(
                'send-btn press w-10 h-10 ml-1 rounded-full flex items-center justify-center transition-all duration-200',
                text.trim() || files.length ? 'bg-moon text-ink scale-100 shadow-[0_0_24px_-4px_var(--accent-glow)]' : 'bg-white/[0.04] text-shade scale-95 pointer-events-none',
              )}
            >
              <ArrowUp size={19} strokeWidth={2.4} />
            </button>
          </div>
        </div>
      </div>
      {over ? (
        <div className={cn('absolute right-6 bottom-8 text-xs tabular-nums', text.length > Limits.MESSAGE_MAX ? 'text-rose' : 'text-shade')}>
          {Limits.MESSAGE_MAX - text.length}
        </div>
      ) : null}
      <TypingBar channelId={channel.id} guildId={channel.guildId} />
      {picker && surface.current ? (
        <Popover anchor={surface.current.getBoundingClientRect()} onClose={() => setPicker(null)} side="top" align="end" offset={8}>
          {picker === 'emoji' ? (
            <EmojiPicker
              guildId={channel.guildId}
              onPick={(e) => {
                setPicker(null);
                const custom = /^<a?:(\w+):\d+>$/.exec(e);
                insertAtCaret(custom ? `:${custom[1]}: ` : e);
              }}
            />
          ) : (
            <GifPicker onPick={(g) => void sendGif(g)} />
          )}
        </Popover>
      ) : null}
    </div>
  );
}
