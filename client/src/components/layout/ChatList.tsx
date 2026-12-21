import { chatDragProps, tabChannel, useTabs } from '../../lib/tabs';
import { openChatBoard } from '../chat/ChatBoard';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { loadLatest } from '../../lib/chat';
import { cn } from '../../lib/format';
import { sigStyle } from '../../lib/signature';
import { jsonEq, useStore } from '../../lib/store';
import { ConvoGlyph } from './ConvoGlyph';
import { CountBadge } from './bits';
import { allChats, chatKind, convoInfo, convoPath, shortAgo, useNow } from './convo';

const PREFETCH = 24;
const asked = new Set<string>();

/**
 * Loads the newest messages of the chats at the top of the list (a few at a time), so each row
 * can show its last line. Each chat is asked for once per visit; open chats are already loaded.
 */
export function usePreviews(ids: string[]) {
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
 * Every chat in one list: the ones with something new first, then an "Earlier" line and the rest,
 * newest first. Used on home ("All chats") and in the chats menu at the top of a chat.
 */
export function ChatList({ onPick, activeId, cutout = 'var(--color-night-0)', className }: { onPick?: () => void; activeId?: string | null; cutout?: string; className?: string }) {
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
    return <p className="text-dust text-[14px] px-1 py-3">No chats yet.</p>;
  }
  return (
    <ul className={cn('flex flex-col', className)} aria-label="All chats">
      {waiting.map((id) => (
        <ChatRow key={id} id={id} now={now} onPick={onPick} active={id === activeId} cutout={cutout} twins={twins} />
      ))}
      {waiting.length && earlier.length ? (
        <li className="flex items-center gap-2.5 mt-2 mb-1 text-[11px] font-semibold tracking-[0.04em] text-shade" role="separator">
          Earlier
          <span className="flex-1 h-px bg-[var(--line)]" />
        </li>
      ) : null}
      {earlier.map((id) => (
        <ChatRow key={id} id={id} now={now} onPick={onPick} active={id === activeId} cutout={cutout} twins={twins} quiet />
      ))}
    </ul>
  );
}

/**
 * The chats you'd go to next, by face and name, in the free part of the top row: one click from any
 * chat to another. As many as fit; the ones that already have a tab are left out.
 */
export function NextChats() {
  const { pathname } = useLocation();
  const open = tabChannel(pathname);
  const tabs = useTabs((s) => s.tabs);
  const ids = useStore((s) => {
    const { waiting, earlier } = allChats(s);
    const space = open ? s.channels[open]?.guildId : null;
    const tabbed = tabs.map((t) => tabChannel(t.path));
    // the open space's topics are in the row right below
    return [...waiting, ...earlier].filter((id) => id !== open && !tabbed.includes(id) && (!space || s.channels[id]?.guildId !== space)).slice(0, 6);
  }, jsonEq);
  if (!ids.length) return null;
  return (
    <ul className="next-chats" aria-label="Other chats">
      {ids.map((id) => (
        <NextChat key={id} id={id} />
      ))}
    </ul>
  );
}

function NextChat({ id }: { id: string }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  const kind = info.guild ? `, ${info.guild.name}` : '';
  return (
    <li>
      <button
        type="button"
        onClick={() => navigate(convoPath(info))}
        onContextMenu={(e) => openChatBoard(e, id)}
        title={`${info.name}${kind}`}
        aria-label={`${info.name}${kind}${info.mentions ? `, ${info.mentions} for you` : info.unread ? ', new messages' : ''}`}
        className={cn('next-chat press', (info.unread || info.mentions > 0) && 'is-new')}
        {...chatDragProps(convoPath(info))}
      >
        <ConvoGlyph info={info} size={26} plain cutout="var(--color-night-1)" />
        <span className="truncate">{info.name}</span>
        {info.mentions ? <CountBadge count={info.mentions} /> : info.unread ? <span className="unread-dot w-2 h-2 rounded-full shrink-0" aria-hidden /> : null}
      </button>
    </li>
  );
}

export function ChatRow({ id, now, quiet, onPick, active, cutout, twins }: { id: string; now: number; quiet?: boolean; onPick?: () => void; active?: boolean; cutout: string; twins: string[] }) {
  const navigate = useNavigate();
  const info = useStore((s) => convoInfo(s, id), jsonEq);
  if (!info) return null;
  const typing = info.typing.length ? `${info.typing[0].name} is typing…` : '';
  const kind = chatKind(info);
  // the small line next to the name says which space a topic or room is in; a DM or group needs none
  const where = info.type !== 'dm' && info.type !== 'group_dm' ? kind : '';
  const twin = !!where && twins.includes(info.name);
  return (
    <li>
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
        <ConvoGlyph info={info} size={40} plain spaceBadge cutout={cutout} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5 min-w-0">
            <span className={cn('truncate text-[15px] leading-[1.35] text-regolith', quiet ? 'font-medium' : 'font-semibold')}>{info.name}</span>
            {where ? <span className={cn('text-[12px] text-shade truncate shrink-0', twin ? 'max-w-[70%]' : 'max-w-[50%]')}>· {where}</span> : null}
          </span>
          <span className={cn('block text-[13px] truncate leading-[1.45] mt-px', info.call ? 'text-mint' : quiet ? 'text-dust' : 'text-regolith/85')}>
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
          {info.lastAt ? <span className={cn('text-[12px] tabular-nums', quiet ? 'text-shade' : 'chat-time-new')}>{shortAgo(info.lastAt, now)}</span> : null}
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
