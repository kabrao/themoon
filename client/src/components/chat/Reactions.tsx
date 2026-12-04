import { SmilePlus } from 'lucide-react';
import { useState } from 'react';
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
  const c = parseCustomEmoji(emoji);
  const extra = userIds.length > 6 ? ` and ${userIds.length - 6} more` : '';
  return (
    <Tooltip label={`${names}${extra} reacted with ${c ? `:${c.name}:` : emoji}`}>
      <button
        onClick={() => void toggleReaction(m, emoji)}
        aria-pressed={mine}
        className={cn(
          'press pop-in h-7 px-2.5 rounded-full flex items-center gap-1.5 border text-sm',
          mine ? 'bg-moon/12 border-moon/50 text-moon-hi' : 'bg-night-3 border-transparent text-dust hover:border-night-6',
        )}
      >
        <EmojiGlyph emoji={emoji} size={17} />
        <span className="font-medium tabular-nums">{userIds.length}</span>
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
            className="press h-7 px-2 rounded-full bg-night-3 text-shade hover:text-regolith opacity-0 group-hover/msg:opacity-100 focus:opacity-100"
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
