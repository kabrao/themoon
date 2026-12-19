import { Headphones, Mic, Monitor } from 'lucide-react';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { joinVoice, useVoice } from '../../voice/voice';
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

  if (status === 'connected' || status === 'reconnecting') return <VoiceStage guildId={channel.guildId} />;

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
      {people.length ? (
        <span className="w-16 h-16 rounded-full bg-mint/[0.08] ring-1 ring-mint/30 text-mint flex items-center justify-center shadow-[0_0_50px_-8px_rgb(127_216_190/0.45)]">
          <Headphones size={26} />
        </span>
      ) : (
        <MoonMark size={64} />
      )}
      <h2 className="font-display text-[34px] leading-tight font-semibold mt-5">{channel.name}</h2>
      {people.length ? (
        <>
          <p className="text-mint text-sm font-medium mt-1">{people.length === 1 ? '1 person is hanging out' : `${people.length} people are hanging out`}</p>
          {sharing.length ? (
            <p className="text-dust text-sm mt-1 [text-wrap:balance]">
              <Name id={sharing[0]} /> {sharing.length === 1 ? 'is sharing their screen' : `and ${sharing.length - 1} more are sharing their screens`}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-center gap-5 mt-8 max-w-xl stagger">
            {people.slice(0, 8).map((id) => (
              <div key={id} className="flex flex-col items-center gap-2 w-20">
                <span className="relative">
                  <VoiceAvatar userId={id} size={64} className="ring-4 ring-night-2" />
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
        <button
          type="button"
          className="btn-moon gold-pill gold-pill-lg press mt-8 min-w-[200px] justify-center disabled:opacity-80"
          onClick={() => void joinVoice(channel.id)}
          disabled={status === 'connecting'}
        >
          {status === 'connecting' ? (
            <>
              <Spinner size={15} /> Joining…
            </>
          ) : (
            <>
              <Mic size={16} /> Join {channel.name}
            </>
          )}
        </button>
      )}
    </div>
  );
}

function Name({ id }: { id: string }) {
  const name = useStore((s) => s.users[id]?.displayName || s.users[id]?.username || (s.me?.id === id ? s.me.displayName || s.me.username : 'Someone'));
  return <>{name}</>;
}
