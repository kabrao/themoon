import { useEffect } from 'react';
import { Mic, RotateCw } from 'lucide-react';
import { can, Permissions, useGuildPerms } from '../../lib/perms';
import { jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { joinVoice, useVoice, watchVoiceRoom } from '../../voice/voice';
import { useIsPhone } from '../../lib/phone';
import { MoonMark } from '../Avatar';
import { HaloRoom, useSize } from '../home/HaloRooms';
import { liveRooms } from '../layout/convo';
import { Spinner } from '../ui';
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
  const phone = useIsPhone();
  const [field, size] = useSize<HTMLDivElement>();
  const live = useStore((s) => liveRooms(s).find((r) => r.id === channel.id) ?? null, jsonEq);

  if (status === 'connected' || status === 'reconnecting') return <VoiceStage guildId={channel.guildId} />;

  const note = !enabled ? (
    <p className="text-amber text-sm max-w-sm">Voice isn’t set up on this server yet. The admin needs to add the LiveKit settings.</p>
  ) : !can(perms, Permissions.CONNECT) ? (
    <p className="text-rose text-sm">You don’t have permission to join this room.</p>
  ) : null;
  const action = note ?? (
    <>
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
            <Mic size={18} /> Join {channel.name}
          </>
        )}
      </button>
      {failed ? (
        <p id="join-error" role="alert" className="text-sm text-dust mt-1 max-w-xs whitespace-normal text-center [text-wrap:balance]">
          {failed}
        </p>
      ) : null}
    </>
  );
  const sharer = sharing.length ? (
    <p className="text-dust text-[15.5px] text-center whitespace-nowrap">
      <Name id={sharing[0]} /> {sharing.length === 1 ? 'is sharing their screen' : `and ${sharing.length - 1} more are sharing their screens`}
    </p>
  ) : null;

  // the same room as on home, up close: its people on the orbit, its name inside, Join under it
  const { w, h } = size;
  const n = people.length;
  const rx = phone ? w * 0.4 : Math.min(w * 0.29, h * 0.56, 560);
  const face = Math.round(phone ? Math.min(92, w * (n <= 3 ? 0.21 : 0.17)) : rx * (n <= 3 ? 0.34 : n <= 5 ? 0.27 : 0.22));
  return (
    <div ref={field} className="room-lobby">
      {!w ? null : live ? (
        <HaloRoom
          p={{ room: live, key: true, x: w / 2, y: h * (phone ? 0.36 : 0.4), rx, face, title: phone ? 2.1 : rx / 88 }}
          mine={false}
          most={phone ? 5 : 8}
          under={
            <>
              {sharer}
              {action}
            </>
          }
        />
      ) : (
        <div className="room-empty">
          <MoonMark size={phone ? 132 : 200} glow />
          <h2>{channel.name}</h2>
          <p>Nobody’s here yet. Jump in and your friends will see you here.</p>
          {action}
        </div>
      )}
    </div>
  );
}

function Name({ id }: { id: string }) {
  const name = useStore((s) => s.users[id]?.displayName || s.users[id]?.username || (s.me?.id === id ? s.me.displayName || s.me.username : 'Someone'));
  return <>{name}</>;
}
