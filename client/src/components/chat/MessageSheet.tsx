import { useMemo, useState } from 'react';
import { SmilePlus } from 'lucide-react';
import { toggleReaction } from '../../lib/chat';
import { cn, formatTime } from '../../lib/format';
import { usePrefs } from '../../lib/prefs';
import { sigStyle } from '../../lib/signature';
import { displayName, roleColor, useStore } from '../../lib/store';
import type { Message } from '../../lib/types';
import { parseCustomEmoji } from '../../lib/urls';
import { Avatar } from '../Avatar';
import { moderationItems } from '../profile/personMenu';
import { BottomSheet, PersonLink, PersonSheetBody, SheetMenu, useSheetClose } from '../ui/ActionSheet';
import type { MenuItem } from '../ui';
import { plainPreview } from './MessageContent';
import { EmojiGlyph } from './Reactions';

/** What most friends' chats reach for, when the person hasn't picked any yet. */
const DEFAULT_QUICK = ['❤️', '😂', '👍', '🔥', '😮', '😢'];

/** Six quick reactions: the ones you used last in the emoji picker, then the defaults. Tapping one
 * here doesn't reorder the row, so it stays where your thumb expects it. */
function useQuickReactions(guildId: string | null) {
  const recent = usePrefs((p) => p.recentEmoji);
  const ownEmoji = useStore((s) => (guildId ? s.emojis[guildId] : undefined));
  return useMemo(() => {
    const out: string[] = [];
    for (const e of [...recent, ...DEFAULT_QUICK]) {
      if (out.length >= 6) break;
      if (out.includes(e)) continue;
      const c = parseCustomEmoji(e);
      // a space's own emoji only works in that space
      if (c && !ownEmoji?.[c.id]) continue;
      out.push(e);
    }
    return out;
  }, [recent, ownEmoji]);
}

function QuickReactions({ m, guildId, onMore }: { m: Message; guildId: string | null; onMore: () => void }) {
  const me = useStore((s) => s.me?.id);
  const quick = useQuickReactions(guildId);
  const close = useSheetClose();
  return (
    <div className="react-tray" role="group" aria-label="Quick reactions">
      {quick.map((e) => {
        const on = !!me && !!m.reactions.find((r) => r.emoji === e)?.userIds.includes(me);
        const c = parseCustomEmoji(e);
        return (
          <button
            key={e}
            type="button"
            className="react-quick"
            aria-pressed={on}
            aria-label={on ? `Remove ${c ? `:${c.name}:` : e}` : `React with ${c ? `:${c.name}:` : e}`}
            onClick={() => close(() => void toggleReaction(m, e))}
          >
            <EmojiGlyph emoji={e} size={26} />
          </button>
        );
      })}
      <button type="button" className="react-more" aria-label="More reactions" onClick={() => close(onMore)}>
        <SmilePlus size={20} />
      </button>
    </div>
  );
}

/** Who wrote it and the start of what they said, so you know which message the sheet is about. */
function MessageGlimpse({ m, guildId }: { m: Message; guildId: string | null }) {
  const author = useStore((s) => (m.authorId ? s.users[m.authorId] : null));
  const name = useStore((s) => displayName(s, m.authorId, guildId));
  const color = useStore((s) => roleColor(s, guildId, m.authorId));
  const text = m.content ? plainPreview(m.content, guildId) : m.attachments.length ? 'An attachment' : m.embeds.length ? 'A GIF' : '';
  return (
    <div className="flex items-start gap-3 px-1 pt-1 pb-3.5">
      <Avatar user={author} userId={m.authorId} size={28} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 leading-5">
          <span className={cn('text-[15px] font-semibold truncate', !color && 'sig-text')} style={color ? { color } : sigStyle(m.authorId)}>
            {name}
          </span>
          <span className="text-[13.5px] text-shade tabular-nums shrink-0">{formatTime(m.createdAt)}</span>
        </div>
        {text ? <p className="text-[15px] leading-5 text-dust line-clamp-2 break-words">{text}</p> : null}
      </div>
    </div>
  );
}

export function MessageSheet({
  m,
  guildId,
  mine,
  canReact,
  actions,
  danger,
  onMoreReactions,
  onClose,
}: {
  m: Message;
  guildId: string | null;
  mine: boolean;
  canReact: boolean;
  /** reply, copy, edit, pin */
  actions: MenuItem[];
  /** delete, in a group of its own at the bottom */
  danger: MenuItem[];
  onMoreReactions: () => void;
  onClose: () => void;
}) {
  const [level, setLevel] = useState<'message' | 'person' | 'back'>('message');
  const person = !mine && m.authorId ? m.authorId : null;
  const mod = useMemo(() => (person ? moderationItems(guildId, person).length > 0 : false), [guildId, person]);
  return (
    <BottomSheet label="Message actions" onClose={onClose}>
      {level === 'person' && person ? (
        <PersonSheetBody guildId={guildId} userId={person} onBack={() => setLevel('back')} />
      ) : (
        <div className={cn('px-4 pb-2', level === 'back' && 'sheet-level-back')}>
          <MessageGlimpse m={m} guildId={guildId} />
          {canReact ? <QuickReactions m={m} guildId={guildId} onMore={onMoreReactions} /> : null}
          <div className="flex flex-col gap-2 mt-3">
            {actions.length ? <SheetMenu items={actions} /> : null}
            {person ? <PersonLink guildId={guildId} userId={person} mod={mod} onOpen={() => setLevel('person')} /> : null}
            {danger.length ? <SheetMenu items={danger} /> : null}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
