import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { Phone, PhoneOff, Video } from 'lucide-react';
import { desktopNotify, windowFocused } from '../../lib/notify';
import { getSocket } from '../../lib/socket';
import { displayName, dmName, getState, jsonEq, useStore } from '../../lib/store';
import { avatarUrl } from '../../lib/urls';
import { joinVoice, ring, useVoice } from '../../voice/voice';
import { Avatar } from '../Avatar';
import { Tooltip } from '../ui';

export function IncomingCallHost() {
  const navigate = useNavigate();
  const call = useStore((s) => {
    const me = s.me?.id;
    if (!me || s.me?.status === 'dnd') return null;
    return Object.values(s.calls).find((c) => c.ringing.includes(me)) ?? null;
  }, jsonEq);
  const busyHere = useVoice((s) => !!call && s.channelId === call.channelId && s.status !== 'idle');
  const caller = useStore((s) => (call ? displayName(s, call.startedBy, null) : ''));
  const where = useStore((s) => (call && s.channels[call.channelId] ? dmName(s, s.channels[call.channelId]) : ''));
  const show = !!call && !busyHere;

  useEffect(() => {
    if (!show || !call) return;
    const stop = ring(false);
    if (!windowFocused()) {
      const s = getState();
      desktopNotify({
        title: `${caller} is calling`,
        body: 'Open the app to answer.',
        icon: avatarUrl(s.users[call.startedBy]),
        tag: `call${call.channelId}`, // same as the push
        onClick: () => navigate(`/channels/@me/${call.channelId}`),
      });
    }
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, call?.channelId]);

  if (!show || !call) return null;
  const decline = () => getSocket()?.emit('call:decline', call.channelId);
  const accept = async (video: boolean) => {
    navigate(`/channels/@me/${call.channelId}`);
    // Answering is a clear choice: switch calls without asking.
    await joinVoice(call.channelId, { video, force: true });
  };

  return (
    <div className="fixed top-4 md:top-[104px] left-1/2 -translate-x-1/2 z-[70] w-[300px] max-w-[calc(100vw-2rem)] rounded-sheet glass shadow-sheet p-5 slide-up flex flex-col items-center" role="alertdialog" aria-label={`Incoming call from ${caller}`}>
      <div className="rounded-full ring-pulse">
        <Avatar userId={call.startedBy} size={80} animate />
      </div>
      <div className="mt-4 font-display text-[26px] leading-tight text-center truncate max-w-full">{caller}</div>
      <div className="text-sm text-dust truncate max-w-full">{where !== caller ? `Calling in ${where}` : 'Incoming call'}</div>
      <div className="flex gap-4 mt-5">
        <Tooltip label="Decline">
          <button aria-label="Decline" onClick={decline} className="w-12 h-12 rounded-full bg-rose text-snow flex items-center justify-center hover:bg-rose-lo">
            <PhoneOff size={22} />
          </button>
        </Tooltip>
        <Tooltip label="Answer with video">
          <button aria-label="Answer with video" onClick={() => void accept(true)} className="w-12 h-12 rounded-full bg-night-4 text-regolith flex items-center justify-center hover:bg-night-5">
            <Video size={22} />
          </button>
        </Tooltip>
        <Tooltip label="Answer">
          <button aria-label="Answer" onClick={() => void accept(false)} className="w-12 h-12 rounded-full bg-mint text-ink flex items-center justify-center hover:brightness-110">
            <Phone size={22} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
