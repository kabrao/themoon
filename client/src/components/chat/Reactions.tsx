import { SmilePlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { toggleReaction } from '../../lib/chat';
import { cn } from '../../lib/format';
import { displayName, getState, useStore } from '../../lib/store';
import type { Message } from '../../lib/types';
import { emojiUrl, parseCustomEmoji } from '../../lib/urls';
import { EmojiPickerPopover } from '../pickers/EmojiPicker';
import { Tooltip } from '../ui';

export function EmojiGlyph({ emoji, size = 18 }: { emoji: string; size?: number }) {
  const c = parseCustomEmoji(emoji);
  if (c) return <img src={emojiUrl(c.id, c.animated)} alt={`:${c.name}:`} style={{ width: size, height: size }} className="object-contain inline-block" draggable={false} />;
  return <span style={{ fontSize: size * 0.9, lineHeight: 1 }}>{emoji}</span>;
}

function ReactionPill({ m, emoji, userIds, guildId }: { m: Message; emoji: string; userIds: string[]; guildId: string | null }) {
  const me = useStore((s) => s.me?.id);
  const names = useStore((s) => userIds.slice(0, 6).map((id) => displayName(s, id, guildId)).join(', '));
  const mine = !!me && userIds.includes(me);
  // only things that change while you watch get a moment, never what was already there when the chat opened
  const [poked, setPoked] = useState(false);
  const firstCount = useRef(userIds.length);
  const rolled = userIds.length !== firstCount.current;
  const c = parseCustomEmoji(emoji);
  const extra = userIds.length > 6 ? ` and ${userIds.length - 6} more` : '';
  return (
    <Tooltip label={`${names}${extra} reacted with ${c ? `:${c.name}:` : emoji}`}>
      <button
        onClick={() => {
          setPoked(true);
          void toggleReaction(m, emoji);
        }}
        aria-pressed={mine}
        className={cn(
          'press pop-in h-7 px-2 rounded-full flex items-center gap-1.5 border text-[14.5px]',
          mine ? 'bg-moon/[0.14] border-moon/60 text-moon-hi' : 'bg-white/[0.05] border-white/[0.06] text-dust hover:border-white/20 hover:text-regolith',
        )}
      >
        {/* keyed, so the emoji pops when it becomes yours and the count rolls when it changes ("moments") */}
        <span key={mine ? 'mine' : 'not'} className={cn('react-glyph flex', poked && mine && 'is-new')}>
          <EmojiGlyph emoji={emoji} size={17} />
        </span>
        <span key={userIds.length} className={cn('react-count font-medium tabular-nums', rolled && 'is-new')}>
          {userIds.length}
        </span>
      </button>
    </Tooltip>
  );
}

export function Reactions({ m, guildId, canReact }: { m: Message; guildId: string | null; canReact: boolean }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  if (!m.reactions.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {m.reactions.map((r) => (
        <ReactionPill key={r.emoji} m={m} emoji={r.emoji} userIds={r.userIds} guildId={guildId} />
      ))}
      {canReact ? (
        <Tooltip label="Add reaction">
          <button
            aria-label="Add reaction"
            onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
            className="press h-7 px-2 rounded-full bg-white/[0.05] text-shade hover:text-regolith opacity-0 group-hover/msg:opacity-100 focus:opacity-100"
          >
            <SmilePlus size={16} />
          </button>
        </Tooltip>
      ) : null}
      {anchor ? (
        <EmojiPickerPopover
          anchor={anchor}
          guildId={guildId}
          onClose={() => setAnchor(null)}
          onPick={(e) => {
            setAnchor(null);
            const me = getState().me?.id ?? '';
            if (!m.reactions.find((r) => r.emoji === e)?.userIds.includes(me)) void toggleReaction(m, e);
          }}
        />
      ) : null}
    </div>
  );
}
