import { chatDragProps } from '../../lib/tabs';
import { openChatBoard } from '../chat/ChatBoard';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { loadLatest } from '../../lib/chat';
import { cn } from '../../lib/format';
import { sigStyle } from '../../lib/signature';
import { displayName, isBlocked, jsonEq, useStore } from '../../lib/store';
import { plainPreview } from '../chat/MessageContent';
import { ConvoGlyph } from './ConvoGlyph';
import { CountBadge } from './bits';
import { allChats, chatKind, convoInfo, convoPath, shortAgo, useNow } from './convo';

const PREFETCH = 24;
const ROW_FACE = 48;
const asked = new Set<string>();

/**
 * Loads the newest messages of the chats at the top of the list (a few at a time), so each row
 * can show its last line. Each chat is asked for once per visit; open chats are already loaded.
 */
function usePreviews(ids: string[]) {
  const key = ids.join(',');
  useEffect(() => {
    let stop = false;
    const todo = ids.filter((id) => !asked.has(id) && !useStore.getState().messages[id]?.loaded);
    todo.forEach((id) => asked.add(id));
    void (async () => {
      for (let i = 0; i < todo.length && !stop; i += 4) await Promise.all(todo.slice(i, i + 4).map((id) => loadLatest(id).catch(() => undefined)));
    })();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** "6 unread, 18 in all" */
export function useChatCounts() {
  return useStore((s) => {
    const { waiting, earlier } = allChats(s);
    return { unread: waiting.length, all: waiting.length + earlier.length };
  }, jsonEq);
}

/**
 * Every chat in one list: the ones with something new first, then an "Already read" line and the rest,
 * newest first. Used on home ("All chats") and in the chats menu at the top of a chat.
 */
export function ChatList({ onPick, activeId, roomy, cutout = 'var(--color-night-0)', className }: { roomy?: boolean; onPick?: () => void; activeId?: string | null; cutout?: string; className?: string }) {
  const { waiting, earlier } = useStore((s) => allChats(s), jsonEq);
  // topic names that show up more than once (two "general"s): on those rows the space's name never
  // gets cut off, so they're easy to tell apart
  const twins = useStore((s) => {
    const seen = new Map<string, number>();
    for (const id of [...waiting, ...earlier]) {
      const c = s.channels[id];
      if (c?.guildId) seen.set(c.name, (seen.get(c.name) ?? 0) + 1);
    }
    return [...seen].filter(([, n]) => n > 1).map(([name]) => name);
  }, jsonEq);
  const now = useNow();
  usePreviews([...waiting, ...earlier].slice(0, PREFETCH));
  if (!waiting.length && !earlier.length) {
    return <p className="text-dust text-[15px] px-1 py-3">No chats yet.</p>;
  }
  if (roomy && waiting.length + earlier.length <= CALM) {
    return (
      <ul className={cn('flex flex-col', className)} aria-label="All chats">
        {[...waiting, ...earlier].map((id, i) => (
          <CalmRow key={id} id={id} now={now} cutout={cutout} quiet={i >= waiting.length} />
        ))}
      </ul>
    );
  }
  return (
    <ul className={cn('flex flex-col', className)} aria-label="All chats">
      {waiting.map((id) => (
        <ChatRow key={id} id={id} now={now} onPick={onPick} active={id === activeId} cutout={cutout} twins={twins} />
      ))}
      {waiting.length && earlier.length ? (
        <li className="flex items-center gap-2.5 mt-2 mb-1 text-[12.5px] font-semibold tracking-[0.04em] text-shade" role="separator">
          Already read
          <span className="flex-1 h-px bg-[var(--line)]" />
        </li>
      ) : null}
      {earlier.map((id) => (
        <ChatRow key={id} id={id} now={now} onPick={onPick} active={id === activeId} cutout={cutout} twins={twins} quiet />
      ))}
    </ul>
  );
}

const CALM = 3; // this few chats: each one gets room for its last few messages
const CALM_LINES = 3;

/** A chat in a short list: bigger, with the last few things said in it, so a quiet home still has something to read. */
function CalmRow({ id, now, quiet, cutout }: { id: string; now: number; quiet?: boolean; cutout: string }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  const lines = useStore((s) => {
    const guildId = s.channels[id]?.guildId ?? null;
    return (s.messages[id]?.items ?? [])
      .filter((m) => (m.type === 'default' || m.type === 'reply') && !m.failed && !isBlocked(m.authorId))
      .slice(-CALM_LINES)
      .map((m) => ({
        id: m.id,
        who: m.authorId === s.me?.id ? 'You' : displayName(s, m.authorId ?? '', guildId),
        text: m.content ? plainPreview(m.content, guildId) : m.attachments.length || m.localFiles?.length ? 'sent a file' : 'sent a GIF',
      }));
  }, jsonEq);
  if (!info) return null;
  const where = info.type !== 'dm' && info.type !== 'group_dm' ? chatKind(info) : '';
  const typing = info.typing[0]?.name;
  return (
    <li data-new={quiet ? undefined : ''}>
      <button
        onClick={() => navigate(convoPath(info))}
        aria-label={`${info.name}, ${chatKind(info)}${info.mentions ? `, ${info.mentions} for you` : info.unread ? ', new messages' : ''}`}
        className="chat-row is-calm press group"
        {...chatDragProps(convoPath(info))}
        onContextMenu={(e) => openChatBoard(e, id)}
      >
        <ConvoGlyph info={info} size={60} plain spaceBadge cutout={cutout} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2 min-w-0">
            <span className="calm-name truncate">{info.name}</span>
            {where ? <span className="text-[15px] text-dust truncate shrink-0 max-w-[50%]">{where}</span> : null}
            <span className="ml-auto pl-2 shrink-0 text-[14.5px] text-shade tabular-nums">{info.lastAt ? shortAgo(info.lastAt, now) : ''}</span>
            {info.mentions ? <CountBadge count={info.mentions} className="self-center" /> : info.unread ? <span className="unread-dot self-center w-2.5 h-2.5 rounded-full shrink-0" aria-hidden /> : null}
          </span>
          {lines.map((l) => (
            <span key={l.id} className={cn('calm-line truncate', !quiet && 'is-new')}>
              <b>{l.who}</b> {l.text}
            </span>
          ))}
          {typing ? <span className="calm-line text-mint">{typing} is typing…</span> : null}
        </span>
      </button>
    </li>
  );
}

function ChatRow({ id, now, quiet, onPick, active, cutout, twins }: { id: string; now: number; quiet?: boolean; onPick?: () => void; active?: boolean; cutout: string; twins: string[] }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  const typing = info.typing.length ? `${info.typing[0].name} is typing…` : '';
  const kind = chatKind(info);
  // the small line next to the name says which space a topic or room is in; a DM or group needs none
  const where = info.type !== 'dm' && info.type !== 'group_dm' ? kind : '';
  const twin = !!where && twins.includes(info.name);
  return (
    <li data-new={quiet ? undefined : ''}>
      <button
        onClick={() => {
          navigate(convoPath(info));
          onPick?.();
        }}
        aria-current={active ? 'page' : undefined}
        aria-label={`${info.name}, ${kind}${info.mentions ? `, ${info.mentions} for you` : info.unread ? ', new messages' : ''}`}
        className={cn('chat-row press group', quiet && 'is-quiet', active && 'is-active')}
        {...chatDragProps(convoPath(info))}
        onContextMenu={(e) => openChatBoard(e, id)}
      >
        <ConvoGlyph info={info} size={ROW_FACE} plain spaceBadge cutout={cutout} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5 min-w-0">
            <span className={cn('truncate text-[17px] leading-[1.35] text-regolith', quiet ? 'font-medium' : 'font-semibold')}>{info.name}</span>
            {where ? <span className={cn('text-[14.5px] text-shade truncate shrink-0', twin ? 'max-w-[70%]' : 'max-w-[50%]')}>· {where}</span> : null}
          </span>
          <span className={cn('block text-[15.5px] truncate leading-[1.45] mt-px', info.call ? 'text-mint' : quiet ? 'text-dust' : 'text-regolith/85')}>
            {typing ? (
              <span className="sig-text" style={sigStyle(info.typing[0].id)}>
                {typing}
              </span>
            ) : info.call ? (
              'In a call now'
            ) : info.text || info.who ? (
              <>
                {info.who ? <span className="font-semibold text-regolith/90">{info.who} </span> : null}
                {info.text}
              </>
            ) : (
              'Say hi'
            )}
          </span>
        </span>
        <span className="shrink-0 self-start flex flex-col items-end gap-1.5 pt-0.5">
          {info.lastAt ? <span className={cn('text-[13.5px] tabular-nums', quiet ? 'text-shade' : 'chat-time-new')}>{shortAgo(info.lastAt, now)}</span> : null}
          {info.mentions ? (
            <CountBadge count={info.mentions} />
          ) : info.unread ? (
            <span className="unread-dot w-2 h-2 mr-1 rounded-full" aria-hidden />
          ) : null}
        </span>
      </button>
    </li>
  );
}
