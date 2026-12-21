import { useEffect } from 'react';
import { Headphones, Mic, Monitor, RotateCw } from 'lucide-react';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { joinVoice, useVoice, watchVoiceRoom } from '../../voice/voice';
import { cn } from '../../lib/format';
import { useIsPhone } from '../../lib/phone';
import { MoonMark } from '../Avatar';
import { Spinner } from '../ui';
import { VoiceAvatar } from './VoiceAvatar';
import { VoiceStage } from './VoiceStage';

export function VoiceChannelView({ channel }: { channel: Channel }) {
  const status = useVoice((s) => (s.channelId === channel.id ? s.status : 'idle'));
  const people = useStore((s) => Object.values(s.voice).filter((v) => v.channelId === channel.id).map((v) => v.userId), jsonEq);
  const sharing = useStore((s) => Object.values(s.voice).filter((v) => v.channelId === channel.id && v.selfStream).map((v) => v.userId), jsonEq);
  const perms = useGuildPerms(channel.guildId);
  const enabled = useStore((s) => s.config?.voiceEnabled);
  // The last join here failed: the Join button says so itself instead of a toast in the corner.
  const failed = useVoice((s) => (s.failedChannelId === channel.id && s.status === 'idle' ? s.error : null));
  useEffect(() => watchVoiceRoom(channel.id), [channel.id]);
  // Rows that balance: 2 + 2 for four people, never three and one left alone.
  const n = Math.min(people.length, 8);
  const rows = n === 4 ? 'max-w-[160px] sm:max-w-none' : n >= 5 && n <= 6 ? 'max-w-[244px] sm:max-w-none' : n >= 7 ? 'max-w-[330px] sm:max-w-[384px]' : 'max-w-xl';

  const big = !useIsPhone() && n <= 5;

  if (status === 'connected' || status === 'reconnecting') return <VoiceStage guildId={channel.guildId} />;

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
      {people.length ? (
        <span className="w-16 h-16 rounded-full bg-mint/[0.08] ring-1 ring-mint/30 text-mint flex items-center justify-center shadow-[0_0_50px_-8px_rgb(127_216_190/0.45)]">
          <Headphones size={26} />
        </span>
      ) : (
        <MoonMark size={112} glow />
      )}
      <h2 className="font-display text-[34px] md:text-[46px] leading-tight font-semibold mt-5">{channel.name}</h2>
      {people.length ? (
        <>
          <p className="text-mint text-sm font-medium mt-1">{people.length === 1 ? '1 person is hanging out' : `${people.length} people are hanging out`}</p>
          {sharing.length ? (
            <p className="text-dust text-sm mt-1 [text-wrap:balance]">
              <Name id={sharing[0]} /> {sharing.length === 1 ? 'is sharing their screen' : `and ${sharing.length - 1} more are sharing their screens`}
            </p>
          ) : null}
          <div className={cn('flex flex-wrap justify-center gap-x-3 gap-y-5 sm:gap-5 mt-8 stagger', rows)}>
            {people.slice(0, 8).map((id) => (
              <div key={id} className="flex flex-col items-center gap-2 w-[72px] sm:w-24">
                <span className="relative">
                  <VoiceAvatar userId={id} size={big ? 88 : 64} className="ring-4 ring-night-2" />
                  {sharing.includes(id) ? (
                    <span className="absolute -left-0.5 -bottom-0.5 w-6 h-6 rounded-full bg-night-0 text-mint flex items-center justify-center" title="Sharing their screen" aria-label="Sharing their screen">
                      <Monitor size={14} />
                    </span>
                  ) : null}
                </span>
                <span className="text-[13px] text-dust truncate max-w-full">
                  <Name id={id} />
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="text-dust mt-2 max-w-sm [text-wrap:balance]">Nobody’s here yet. Jump in and your friends will see you here.</p>
      )}
      {!enabled ? (
        <p className="text-amber text-sm mt-8 max-w-sm">Voice isn’t set up on this server yet. The admin needs to add the LiveKit settings.</p>
      ) : !can(perms, Permissions.CONNECT) ? (
        <p className="text-rose text-sm mt-8">You don’t have permission to join this room.</p>
      ) : (
        <div className="mt-8 flex flex-col items-center">
          <button
            type="button"
            className="btn-moon gold-pill gold-pill-lg press min-w-[200px] justify-center disabled:opacity-80"
            onClick={() => void joinVoice(channel.id)}
            disabled={status === 'connecting'}
            aria-describedby={failed ? 'join-error' : undefined}
          >
            {status === 'connecting' ? (
              <>
                <Spinner size={15} /> Connecting…
              </>
            ) : failed ? (
              <>
                <RotateCw size={16} /> Try again
              </>
            ) : (
              <>
                <Mic size={16} /> Join {channel.name}
              </>
            )}
          </button>
          {failed ? (
            <p id="join-error" role="alert" className="text-[13px] text-dust mt-3 max-w-xs [text-wrap:balance]">
              {failed}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Name({ id }: { id: string }) {
  const name = useStore((s) => s.users[id]?.displayName || s.users[id]?.username || (s.me?.id === id ? s.me.displayName || s.me.username : 'Someone'));
  return <>{name}</>;
}
