import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowUp } from 'lucide-react';
import { ack, sendMessage } from '../../lib/chat';
import { cn } from '../../lib/format';
import { can, guildPerms, Permissions } from '../../lib/perms';
import { displayName, getState, isBlocked, jsonEq, useStore } from '../../lib/store';
import { chatDragProps } from '../../lib/tabs';
import { openChatBoard } from '../chat/ChatBoard';
import { plainPreview } from '../chat/MessageContent';
import { Avatar } from '../Avatar';
import { CountBadge } from '../layout/bits';
import { ChatRow, usePreviews } from '../layout/ChatList';
import { ConvoGlyph } from '../layout/ConvoGlyph';
import { allChats, chatKind, convoInfo, convoPath, shortAgo, useNow } from '../layout/convo';
import { openDm } from '../profile/ProfilePopout';

const CARDS = 3;
const LINES = 9;
const MORE = 9;

/**
 * Home's main thing: your latest conversations, open. Each card shows what was really said last,
 * big enough to read, and you can answer right there. New ones come first. The rest are rows
 * under them. With fewer than three chats, a friend you haven't written to yet takes the free place.
 */
export function ChatCards() {
  const { ids, fresh } = useStore((s) => {
    const { waiting, earlier } = allChats(s);
    return { ids: [...waiting, ...earlier], fresh: waiting.length };
  }, jsonEq);
  const [all, setAll] = useState(false);
  const top = ids.slice(0, CARDS);
  const rest = ids.slice(CARDS);
  const shown = all ? rest : rest.slice(0, MORE);
  usePreviews(ids.slice(0, CARDS + MORE));
  const strangers = useStore((s) => {
    const known = new Set(Object.values(s.channels).filter((c) => c.type === 'dm' && c.lastMessageId).flatMap((c) => c.recipientIds ?? []));
    return Object.values(s.relationships)
      .filter((r) => r.type === 'friend' && !known.has(r.userId))
      .map((r) => r.userId)
      .slice(0, CARDS);
  }, jsonEq);
  const now = useNow();
  const hello = strangers.slice(0, CARDS - top.length);
  return (
    <>
      <div className="hp-cards" data-n={top.length + hello.length}>
        {top.map((id) => (
          <ChatCard key={id} id={id} now={now} />
        ))}
        {hello.map((id) => (
          <HelloCard key={id} id={id} />
        ))}
      </div>
      {rest.length ? (
        <section aria-labelledby="hp-rest">
          <h2 id="hp-rest" className="hp-h2">
            Other chats
          </h2>
          <ul className="hp-rest">
            {shown.map((id, i) => (
              <ChatRow key={id} id={id} now={now} cutout="var(--color-night-1)" twins={[]} quiet={i + CARDS >= fresh} />
            ))}
          </ul>
          {rest.length > shown.length ? (
            <button type="button" onClick={() => setAll(true)} className="press mt-2 h-9 text-[14px] text-dust hover:text-regolith">
              Show {rest.length - shown.length} more
            </button>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

interface Line {
  id: string;
  by: string;
  name: string;
  text: string;
  mine: boolean;
  first: boolean;
}

function ChatCard({ id, now }: { id: string; now: number }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  const lines = useStore((s): Line[] => {
    const c = s.channels[id];
    const items = (s.messages[id]?.items ?? []).filter((m) => (m.type === 'default' || m.type === 'reply') && !m.failed && !isBlocked(m.authorId)).slice(-LINES);
    return items.map((m, i) => ({
      id: m.id,
      by: m.authorId ?? '',
      name: displayName(s, m.authorId ?? '', c?.guildId ?? null),
      text: m.content ? plainPreview(m.content, c?.guildId ?? null) : m.attachments.length || m.localFiles?.length ? 'Sent a file' : 'Sent a GIF',
      mine: m.authorId === s.me?.id,
      first: items[i - 1]?.authorId !== m.authorId,
    }));
  }, jsonEq);
  const friend = useStore((s) => (s.channels[id]?.recipientIds ?? []).find((u) => u !== s.me?.id) ?? null);
  if (!info) return null;
  const open = () => navigate(convoPath(info));
  const typing = info.typing[0]?.name;
  const where = info.type === 'dm' ? '' : chatKind(info);
  return (
    <article className={cn('hp-card', info.unread && 'is-new')} onContextMenu={(e) => openChatBoard(e, id)}>
      <button type="button" onClick={open} className="hp-card-open press" aria-label={`Open ${info.name}${info.mentions ? `, ${info.mentions} for you` : info.unread ? ', new messages' : ''}`} {...chatDragProps(convoPath(info))}>
        <span className="hp-card-head">
          <ConvoGlyph info={info} size={48} plain spaceBadge cutout="var(--hp-solid)" />
          <span className="min-w-0 flex-1">
            <span className="hp-card-name">{info.name}</span>
            {where ? <span className="block text-[13px] text-shade truncate">{where}</span> : null}
          </span>
          {info.mentions ? <CountBadge count={info.mentions} /> : info.unread ? <span className="unread-dot w-2.5 h-2.5 rounded-full" aria-hidden /> : null}
          {info.lastAt ? <span className="text-[13px] text-shade tabular-nums">{shortAgo(info.lastAt, now)}</span> : null}
        </span>
        <span className="hp-lines" data-few={lines.length <= 2 ? 'very' : lines.length <= 4 ? 'yes' : undefined}>
          {/* a word or two from a friend: their face keeps it company instead of a hole */}
          {info.type === 'dm' && lines.length <= 2 && friend ? (
            <span className="hp-big-face">
              <Avatar userId={friend} size={132} />
            </span>
          ) : null}
          {lines.map((l) => (
            <span key={l.id} className={cn('hp-line', l.mine && 'is-mine', l.first && 'is-first')}>
              {!l.mine && info.type !== 'dm' ? <span className="w-7 shrink-0">{l.first ? <Avatar userId={l.by} size={28} /> : null}</span> : null}
              <span className="hp-bubble">
                {l.first && !l.mine && info.type !== 'dm' ? <b className="hp-by">{l.name}</b> : null}
                {l.text}
              </span>
            </span>
          ))}
          {typing ? <span className="text-[14px] text-dust">{typing} is typing…</span> : null}
        </span>
      </button>
      <Answer id={id} name={info.name} />
    </article>
  );
}

/** One line to answer from home. Anything more (files, GIFs, a longer text) is a click away in the chat. */
function Answer({ id, name }: { id: string; name: string }) {
  const [text, setText] = useState('');
  const allowed = useStore((s) => {
    const c = s.channels[id];
    return !!c && (!c.guildId || can(guildPerms(s, c.guildId), Permissions.SEND_MESSAGES));
  });
  if (!allowed) return null;
  const send = () => {
    const channel = getState().channels[id];
    if (!channel || !text.trim()) return;
    if (channel.lastMessageId) ack(id, channel.lastMessageId);
    void sendMessage(channel, { content: text });
    setText('');
  };
  return (
    <form
      className="hp-answer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${name}`} aria-label={`Message ${name}`} maxLength={2000} />
      {text.trim() ? (
        <button type="submit" aria-label="Send" className="press w-8 h-8 rounded-full bg-moon text-ink flex items-center justify-center shrink-0">
          <ArrowUp size={17} strokeWidth={2.4} />
        </button>
      ) : null}
    </form>
  );
}

/** A friend you haven't talked to here yet. */
function HelloCard({ id }: { id: string }) {
  const navigate = useNavigate();
  const name = useStore((s) => displayName(s, id, null));
  return (
    <article className="hp-card is-hello">
      <button type="button" className="hp-hello press" onClick={() => void openDm(id, navigate)}>
        <Avatar userId={id} size={96} />
        <span className="hp-card-name mt-4">{name}</span>
        <span className="text-[15px] text-dust mt-1">You haven’t talked here yet</span>
        <span className="cover-button mt-5">Say hi</span>
      </button>
    </article>
  );
}
