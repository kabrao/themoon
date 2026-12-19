import { HeadphoneOff, MicOff } from 'lucide-react';
import { cn } from '../../lib/format';
import { useStore } from '../../lib/store';
import { useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { personProps } from '../profile/personMenu';

/** Someone in a room: their avatar, a green ring while they talk, and a red badge if they muted or deafened. */
export function VoiceAvatar({ userId, size, className }: { userId: string; size: number; className?: string }) {
  const speaking = useVoice((s) => !!s.speaking[userId]);
  const flags = useStore((s) => {
    const v = s.voice[userId];
    return v?.selfDeaf ? 'deaf' : v?.selfMute ? 'mute' : null;
  });
  const guildId = useStore((s) => s.voice[userId]?.guildId ?? null);
  const badge = Math.max(12, Math.round(size * 0.45));
  return (
    <span {...personProps(userId, guildId)} className={cn('relative inline-flex shrink-0 rounded-full', className)} title={flags === 'deaf' ? 'Deafened' : flags === 'mute' ? 'Muted' : undefined}>
      <Avatar userId={userId} size={size} speaking={speaking} />
      {flags ? (
        <span
          className="absolute -right-0.5 -bottom-0.5 rounded-full bg-night-0 text-rose flex items-center justify-center"
          style={{ width: badge, height: badge }}
          aria-label={flags === 'deaf' ? 'Deafened' : 'Muted'}
        >
          {flags === 'deaf' ? <HeadphoneOff size={badge - 4} /> : <MicOff size={badge - 4} />}
        </span>
      ) : null}
    </span>
  );
}
