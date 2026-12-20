import { Headphones } from 'lucide-react';
import { cn } from '../../lib/format';
import { GuildIcon, Avatar } from '../Avatar';
import { GroupIcon } from './bits';
import type { ConvoInfo } from './convo';

/**
 * A conversation as a little moon: a friend's picture, a group, or a topic's first letter.
 * A gold crescent on its rim means there's something new in it.
 */
export function ConvoGlyph({
  info,
  size = 40,
  active,
  inRoom,
  cutout = 'var(--color-night-1)',
  plain,
  spaceBadge,
}: {
  info: ConvoInfo;
  size?: number;
  active?: boolean;
  inRoom?: boolean;
  cutout?: string;
  /** no gold crescent (for lists that show the count next to it) */
  plain?: boolean;
  /** a topic shows its space's icon on its corner */
  spaceBadge?: boolean;
}) {
  const lit = !plain && (info.unread || info.mentions > 0);
  const isRoom = info.type === 'voice';
  const badge = Math.max(16, Math.round(size * 0.44));
  return (
    <span className={cn('chat-moon shrink-0', active && 'chat-moon-on')} data-new={lit ? '' : undefined} style={{ width: size, height: size }}>
      {info.type === 'dm' ? (
        <Avatar userId={info.other} size={size} status cutout={cutout} />
      ) : info.type === 'group_dm' ? (
        <GroupIcon size={size} />
      ) : (
        <span
          className={cn(
            'w-full h-full rounded-full flex items-center justify-center ring-1 ring-inset',
            isRoom && (info.voice.length || inRoom) ? 'bg-mint/10 text-mint ring-mint/35' : active ? 'bg-night-4 text-moon ring-moon/40' : 'bg-night-3 text-dust ring-white/[0.1]',
          )}
        >
          {isRoom ? (
            <Headphones size={Math.round(size * 0.42)} />
          ) : (
            <span className="font-display leading-none -mt-0.5" style={{ fontSize: Math.round(size * 0.58) }}>
              {(info.name.match(/\p{L}|\p{N}/u)?.[0] ?? '·').toLowerCase()}
            </span>
          )}
        </span>
      )}
      {spaceBadge && info.guild ? (
        // a block with a fixed size, so the cutout ring is a circle (an inline span took the line's height and drew an oval)
        <span className="absolute -right-1 -bottom-1 block rounded-full leading-none" style={{ width: badge, height: badge, boxShadow: `0 0 0 2px ${cutout}` }}>
          <GuildIcon guild={info.guild} size={badge} className="block" />
        </span>
      ) : null}
      {info.call ? <span className="absolute -top-0.5 -left-0.5 w-3 h-3 rounded-full bg-mint ring-2 ring-night-1 ring-pulse" aria-label="In a call" /> : null}
    </span>
  );
}
