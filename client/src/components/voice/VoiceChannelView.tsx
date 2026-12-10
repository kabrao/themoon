import { Headphones } from 'lucide-react';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { joinVoice, useVoice } from '../../voice/voice';
import { Button } from '../ui';
import { VoiceAvatar } from './VoiceAvatar';
import { VoiceStage } from './VoiceStage';

export function VoiceChannelView({ channel }: { channel: Channel }) {
  const status = useVoice((s) => (s.channelId === channel.id ? s.status : 'idle'));
  const people = useStore((s) => Object.values(s.voice).filter((v) => v.channelId === channel.id).map((v) => v.userId), jsonEq);
  const perms = useGuildPerms(channel.guildId);
  const enabled = useStore((s) => s.config?.voiceEnabled);

  if (status === 'connected' || status === 'reconnecting') return <VoiceStage guildId={channel.guildId} />;

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
      <span className={people.length ? 'w-14 h-14 rounded-card bg-mint/[0.14] ring-1 ring-mint/30 text-mint flex items-center justify-center shadow-[0_0_50px_-8px_rgb(61_220_151/0.45)]' : 'drift w-14 h-14 rounded-card bg-white/[0.06] ring-1 ring-white/[0.08] text-dust flex items-center justify-center'}>
        <Headphones size={26} />
      </span>
      <h2 className="font-display text-[34px] leading-tight font-semibold mt-5">{channel.name}</h2>
      {people.length ? (
        <>
          <p className="text-mint text-sm font-medium mt-1">{people.length === 1 ? '1 person is hanging out' : `${people.length} people are hanging out`}</p>
          <div className="flex flex-wrap justify-center gap-5 mt-8 max-w-xl stagger">
            {people.slice(0, 8).map((id) => (
              <div key={id} className="flex flex-col items-center gap-2 w-20">
                <VoiceAvatar userId={id} size={64} className="ring-4 ring-night-2" />
                <span className="text-[13px] text-dust truncate max-w-full">
                  <Name id={id} />
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="text-dust mt-2 max-w-sm">Nobody’s here yet. Jump in and your friends will see you here.</p>
      )}
      {!enabled ? (
        <p className="text-amber text-sm mt-8 max-w-sm">Voice isn’t set up on this server yet. The admin needs to add the LiveKit settings.</p>
      ) : !can(perms, Permissions.CONNECT) ? (
        <p className="text-rose text-sm mt-8">You don’t have permission to join this room.</p>
      ) : (
        <Button size="lg" className="mt-8 min-w-[180px]" onClick={() => void joinVoice(channel.id)} loading={status === 'connecting'}>
          {status === 'connecting' ? 'Connecting' : people.length ? 'Join them' : 'Join voice'}
        </Button>
      )}
    </div>
  );
}

function Name({ id }: { id: string }) {
  const name = useStore((s) => s.users[id]?.displayName || s.users[id]?.username || (s.me?.id === id ? s.me.displayName || s.me.username : 'Someone'));
  return <>{name}</>;
}
