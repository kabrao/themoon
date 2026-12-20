import { useEffect } from 'react';
import { Phone, Video } from 'lucide-react';
import { getSocket } from '../../lib/socket';
import { jsonEq, useStore } from '../../lib/store';
import type { Channel } from '../../lib/types';
import { joinVoice, ring, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { Button } from '../ui';
import { cn } from '../../lib/format';
import { VoiceStage, useAnyScreen } from './VoiceStage';
import { personProps } from '../profile/personMenu';

/** The top part of a DM when a call is going on. */
export function CallArea({ channel }: { channel: Channel }) {
  const inCall = useVoice((s) => s.channelId === channel.id && s.status !== 'idle');
  const call = useStore((s) => s.calls[channel.id] ?? null, jsonEq);
  const inVoice = useStore((s) => Object.values(s.voice).filter((v) => v.channelId === channel.id).map((v) => v.userId), jsonEq);
  const meId = useStore((s) => s.me?.id);
  const ringingOthers = !!call && call.ringing.some((id) => id !== meId);
  const declined = !!call && (call.declined ?? []).some((id) => id !== meId);
  const streaming = useAnyScreen();

  // Outgoing ring while we wait for them to pick up
  useEffect(() => {
    if (!inCall || !ringingOthers || inVoice.length > 1) return;
    return ring(true);
  }, [inCall, ringingOthers, inVoice.length]);

  if (inCall) {
    const alone = inVoice.length <= 1;
    return (
      // A stream gets most of the window; chat stays usable underneath.
      <div className={cn('relative shrink-0 flex flex-col border-b border-black/40 transition-[height] duration-300', streaming ? 'h-[72vh] min-h-[360px]' : 'h-[44vh] min-h-[260px]')}>
        <VoiceStage guildId={null} compact />
        {alone && call ? (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 px-3.5 h-8 rounded-full bg-night-1/90 border border-white/8 text-sm text-dust flex items-center gap-2">
            {ringingOthers ? (
              'Ringing…'
            ) : (
              <>
                {declined ? 'They declined.' : 'No answer yet.'}
                <button className="text-sky hover:underline" onClick={() => getSocket()?.emit('call:ring', channel.id)}>
                  Ring again
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>
    );
  }
  if (!call && !inVoice.length) return null;
  return (
    <div className="shrink-0 border-b border-black/40 bg-night-0 px-6 py-6 flex flex-col items-center">
      <div className="flex -space-x-3">
        {inVoice.map((id) => (
          <span key={id} {...personProps(id, null)} className="inline-flex">
            <Avatar userId={id} size={64} className="ring-4 ring-night-0" />
          </span>
        ))}
      </div>
      <p className="text-dust mt-3">Call in progress</p>
      <div className="flex gap-2 mt-4">
        <Button variant="success" onClick={() => void joinVoice(channel.id)}>
          <Phone size={16} /> Join call
        </Button>
        <Button
          variant="secondary"
          onClick={async () => {
            void joinVoice(channel.id, { video: true });
          }}
        >
          <Video size={16} /> Join with video
        </Button>
      </div>
    </div>
  );
}
