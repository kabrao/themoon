import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { MonitorUp, MonitorOff, PhoneOff, Signal, Video, VideoOff, Volume2 } from 'lucide-react';
import { cn } from '../../lib/format';
import { dmName, shallow, useStore } from '../../lib/store';
import { enableAudioPlayback, leaveVoice, signalPing, stopScreenShare, toggleCamera, useVoice } from '../../voice/voice';
import { ScreenShareMenu } from '../voice/ScreenShareMenu';
import { IconButton, Tooltip } from '../ui';

export function VoicePanel() {
  const navigate = useNavigate();
  const v = useVoice((s) => ({ status: s.status, channelId: s.channelId, guildId: s.guildId, camera: s.camera, screen: s.screen, unlock: s.needsAudioUnlock }), shallow);
  const where = useStore((s) => {
    const ch = v.channelId ? s.channels[v.channelId] : null;
    if (!ch) return '';
    if (ch.guildId) return `${ch.name} / ${s.guilds[ch.guildId]?.name ?? ''}`;
    return dmName(s, ch);
  });
  const [ping, setPing] = useState<number | null>(null);
  const [shareMenu, setShareMenu] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (v.status !== 'connected') return;
    const t = setInterval(() => setPing(signalPing()), 2000);
    return () => clearInterval(t);
  }, [v.status]);

  if (v.status === 'idle' || !v.channelId) return null;
  const go = () => navigate(v.guildId ? `/channels/${v.guildId}/${v.channelId}` : `/channels/@me/${v.channelId}`);
  const label =
    v.status === 'connecting' ? 'Connecting…' : v.status === 'reconnecting' ? 'Reconnecting…' : 'Voice connected';
  return (
    <div className="shrink-0 border-t border-white/[0.04] bg-night-0/40 px-2.5 pt-2 pb-2">
      <div className="flex items-center gap-2">
        <Tooltip label={ping ? `${ping} ms to the voice server` : 'Connection'}>
          <Signal size={16} className={cn(v.status === 'connected' ? 'text-mint' : 'text-amber')} />
        </Tooltip>
        <div className="flex-1 min-w-0">
          <div className={cn('text-sm font-semibold leading-tight', v.status === 'connected' ? 'text-mint' : 'text-amber')}>{label}</div>
          <button onClick={go} className="block w-full text-left text-xs text-shade hover:text-dust hover:underline truncate">
            {where}
          </button>
        </div>
        <IconButton label="Disconnect" onClick={leaveVoice} className="text-rose hover:text-rose hover:bg-rose/15">
          <PhoneOff size={18} />
        </IconButton>
      </div>
      {v.unlock ? (
        <button onClick={() => void enableAudioPlayback()} className="mt-2 w-full h-8 rounded-md bg-amber text-ink text-sm font-medium flex items-center justify-center gap-2">
          <Volume2 size={16} /> Click to turn on sound
        </button>
      ) : null}
      <div className="flex gap-1.5 mt-2">
        <button
          onClick={() => void toggleCamera()}
          className={cn('flex-1 h-8 rounded-md flex items-center justify-center', v.camera ? 'bg-regolith text-ink' : 'bg-night-3 text-dust hover:text-regolith hover:bg-night-4')}
          aria-label={v.camera ? 'Turn off camera' : 'Turn on camera'}
        >
          {v.camera ? <VideoOff size={17} /> : <Video size={17} />}
        </button>
        <button
          onClick={(e) => (v.screen ? void stopScreenShare() : setShareMenu(e.currentTarget.getBoundingClientRect()))}
          className={cn('flex-1 h-8 rounded-md flex items-center justify-center', v.screen ? 'bg-regolith text-ink' : 'bg-night-3 text-dust hover:text-regolith hover:bg-night-4')}
          aria-label={v.screen ? 'Stop sharing' : 'Share your screen'}
        >
          {v.screen ? <MonitorOff size={17} /> : <MonitorUp size={17} />}
        </button>
      </div>
      {shareMenu ? <ScreenShareMenu anchor={shareMenu} onClose={() => setShareMenu(null)} /> : null}
    </div>
  );
}
