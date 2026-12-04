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
    <div className="sky flex-1 flex flex-col items-center justify-center px-6 text-center">
      <span className="drift relative w-24 h-24 rounded-full bg-moon/10 ring-1 ring-moon/25 shadow-[0_0_60px_-10px_rgb(241_220_167/0.35)] flex items-center justify-center">
        <Headphones size={40} className="text-moon" />
      </span>
      <h2 className="text-2xl font-semibold mt-5 tracking-tight">{channel.name}</h2>
      {people.length ? (
        <>
          <div className="flex -space-x-2 mt-4 stagger">
            {people.slice(0, 8).map((id) => (
              <VoiceAvatar key={id} userId={id} size={40} className="ring-4 ring-night-0" />
            ))}
          </div>
          <p className="text-dust mt-3">{people.length === 1 ? '1 person is hanging out' : `${people.length} people are hanging out`}</p>
        </>
      ) : (
        <p className="text-dust mt-2">Nobody’s here yet. Jump in and your friends will see you here.</p>
      )}
      {!enabled ? (
        <p className="text-amber text-sm mt-6 max-w-sm">Voice isn’t set up on this server yet. The admin needs to add the LiveKit settings.</p>
      ) : !can(perms, Permissions.CONNECT) ? (
        <p className="text-rose text-sm mt-6">You don’t have permission to join this room.</p>
      ) : (
        <Button size="lg" className="mt-6" onClick={() => void joinVoice(channel.id)} loading={status === 'connecting'}>
          {status === 'connecting' ? 'Connecting' : 'Join voice'}
        </Button>
      )}
    </div>
  );
}
