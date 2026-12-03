import { Volume2 } from 'lucide-react';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { joinVoice, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { Button } from '../ui';
import { VoiceStage } from './VoiceStage';

export function VoiceChannelView({ channel }: { channel: Channel }) {
  const status = useVoice((s) => (s.channelId === channel.id ? s.status : 'idle'));
  const people = useStore((s) => Object.values(s.voice).filter((v) => v.channelId === channel.id).map((v) => v.userId), jsonEq);
  const perms = useGuildPerms(channel.guildId);
  const enabled = useStore((s) => s.config?.voiceEnabled);

  if (status === 'connected' || status === 'reconnecting') return <VoiceStage guildId={channel.guildId} />;

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-night-0 px-6 text-center">
      <span className="w-20 h-20 rounded-full bg-night-3 flex items-center justify-center">
        <Volume2 size={38} className="text-dust" />
      </span>
      <h2 className="text-2xl font-semibold mt-5 tracking-tight">{channel.name}</h2>
      {people.length ? (
        <>
          <div className="flex -space-x-2 mt-4">
            {people.slice(0, 8).map((id) => (
              <Avatar key={id} userId={id} size={40} className="ring-4 ring-night-0" />
            ))}
          </div>
          <p className="text-dust mt-3">{people.length === 1 ? '1 person is hanging out' : `${people.length} people are hanging out`}</p>
        </>
      ) : (
        <p className="text-dust mt-2">Nobody’s here yet. Jump in and others will see you in the channel list.</p>
      )}
      {!enabled ? (
        <p className="text-amber text-sm mt-6 max-w-sm">Voice isn’t set up on this server yet. The admin needs to add the LiveKit settings.</p>
      ) : !can(perms, Permissions.CONNECT) ? (
        <p className="text-rose text-sm mt-6">You don’t have permission to join this channel.</p>
      ) : (
        <Button size="lg" className="mt-6" onClick={() => void joinVoice(channel.id)} loading={status === 'connecting'}>
          {status === 'connecting' ? 'Connecting' : 'Join voice'}
        </Button>
      )}
    </div>
  );
}
