import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Headphones,
  HeadphoneOff,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Settings,
  Smile,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { patch } from '../../lib/api';
import { usePrefs } from '../../lib/prefs';
import { cn } from '../../lib/format';
import { displayName, dmName, shallow, useStore } from '../../lib/store';
import type { StatusSetting } from '../../lib/types';
import { openModal, openSheet, toastError } from '../../lib/ui';
import { enableAudioPlayback, leaveVoice, signalPing, stopScreenShare, toggleCamera, toggleDeafen, toggleMute, useVoice } from '../../voice/voice';
import { Avatar, StatusDot } from '../Avatar';
import { Button, Input, Popover, Tooltip } from '../ui';
import { ScreenShareMenu } from '../voice/ScreenShareMenu';

const STATUSES: { key: StatusSetting; label: string; hint?: string }[] = [
  { key: 'online', label: 'Online' },
  { key: 'idle', label: 'Away' },
  { key: 'dnd', label: 'Do not disturb', hint: 'No notification sounds or pop-ups' },
  { key: 'invisible', label: 'Invisible', hint: 'Look offline, but use the app as normal' },
];

/** Shows up at the bottom of the stream while you're in a call or a room. */
export function VoiceCapsule() {
  const navigate = useNavigate();
  const v = useVoice((s) => ({ status: s.status, channelId: s.channelId, guildId: s.guildId, camera: s.camera, screen: s.screen, mute: s.selfMute, deaf: s.selfDeaf, unlock: s.needsAudioUnlock }), shallow);
  const where = useStore((s) => {
    const ch = v.channelId ? s.channels[v.channelId] : null;
    if (!ch) return '';
    return ch.guildId ? ch.name : dmName(s, ch);
  });
  const [ping, setPing] = useState<number | null>(null);
  const [share, setShare] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (v.status !== 'connected') return;
    const t = setInterval(() => setPing(signalPing()), 2000);
    return () => clearInterval(t);
  }, [v.status]);
  if (v.status === 'idle' || !v.channelId) return null;
  const live = v.status === 'connected';
  return (
    <div className="slide-up flex items-center gap-1 p-1 rounded-card bg-mint/10 border border-mint/20">
      <Tooltip label={live ? `${where}${ping ? `, ${ping} ms` : ''}. Click to open` : 'Connecting…'}>
        <button
          onClick={() => {
            openSheet(null);
            navigate(v.guildId ? `/channels/${v.guildId}/${v.channelId}` : `/channels/@me/${v.channelId}`);
          }}
          className="press h-10 px-2 rounded-xl flex items-center gap-2 hover:bg-mint/10 min-w-0 flex-1"
        >
          {live ? (
            <span className="wave flex items-end gap-[2px] h-4 shrink-0" aria-hidden>
              <span className="w-[3px] h-full bg-mint rounded-full" />
              <span className="w-[3px] h-full bg-mint rounded-full" />
              <span className="w-[3px] h-full bg-mint rounded-full" />
            </span>
          ) : (
            <Volume2 size={16} className="text-amber shrink-0" />
          )}
          <span className={cn('text-[14.5px] font-medium truncate', live ? 'text-mint' : 'text-amber')}>{live ? where : 'Connecting…'}</span>
        </button>
      </Tooltip>
      {v.unlock ? (
        <button onClick={() => void enableAudioPlayback()} className="press h-9 px-2.5 rounded-xl bg-amber text-ink text-xs font-semibold">
          Turn on sound
        </button>
      ) : null}
      <MicButton />
      <CapsuleButton label={v.deaf ? 'Undeafen' : 'Deafen'} on={v.deaf} onClick={() => void toggleDeafen()}>
        {v.deaf ? <HeadphoneOff size={17} /> : <Headphones size={17} />}
      </CapsuleButton>
      <CapsuleButton label={v.camera ? 'Turn off camera' : 'Turn on camera'} lit={v.camera} onClick={() => void toggleCamera()} className="max-sm:hidden">
        {v.camera ? <VideoOff size={17} /> : <Video size={17} />}
      </CapsuleButton>
      <CapsuleButton
        label={v.screen ? 'Stop sharing' : 'Share your screen'}
        lit={v.screen}
        onClick={(e) => (v.screen ? void stopScreenShare() : setShare(e.currentTarget.getBoundingClientRect()))}
        className="max-sm:hidden"
      >
        {v.screen ? <MonitorOff size={17} /> : <MonitorUp size={17} />}
      </CapsuleButton>
      <Tooltip label="Leave">
        <button aria-label="Leave" onClick={leaveVoice} className="press w-9 h-9 rounded-xl bg-rose text-snow flex items-center justify-center hover:bg-rose-lo">
          <PhoneOff size={17} />
        </button>
      </Tooltip>
      {share ? <ScreenShareMenu anchor={share} onClose={() => setShare(null)} /> : null}
    </div>
  );
}

/**
 * Your call, small enough for the top of a chat: where you are, who you're with, and mute, sound
 * and leave. Click the name to go back to the call.
 */
export function CallPill({ here }: { here?: boolean } = {}) {
  const navigate = useNavigate();
  const v = useVoice((s) => ({ status: s.status, channelId: s.channelId, guildId: s.guildId, deaf: s.selfDeaf }), shallow);
  const meId = useStore((s) => s.me?.id);
  const where = useStore((s) => {
    const ch = v.channelId ? s.channels[v.channelId] : null;
    if (!ch) return '';
    return ch.guildId ? ch.name : dmName(s, ch);
  });
  const others = useStore(
    (s) =>
      Object.values(s.voice)
        .filter((x) => x.channelId === v.channelId && x.userId !== meId)
        .map((x) => x.userId),
    (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
  );
  const names = useStore((s) => others.slice(0, 2).map((id) => displayName(s, id, v.guildId)).join(', '));
  if (v.status === 'idle' || !v.channelId) return null;
  const live = v.status === 'connected';
  const withWho = !live ? 'Connecting…' : others.length === 0 ? 'Just you so far' : `With ${names}${others.length > 2 ? ` and ${others.length - 2} more` : ''}`;
  return (
    <div className="slide-up flex items-center gap-1 h-10 pl-1 pr-0.5 rounded-card bg-mint/[0.08] ring-1 ring-inset ring-mint/25">
      <button
        onClick={() => {
          openSheet(null);
          navigate(v.guildId ? `/channels/${v.guildId}/${v.channelId}` : `/channels/@me/${v.channelId}`);
        }}
        aria-label={`Open ${where}`}
        className="press min-w-0 max-md:flex-1 flex items-center gap-2.5 h-9 pl-1.5 pr-2 rounded-xl hover:bg-mint/10 text-left"
      >
        {live ? (
          <span className="wave flex items-end gap-[2px] h-4 shrink-0" aria-hidden>
            <span className="w-[3px] h-full bg-mint rounded-full" />
            <span className="w-[3px] h-full bg-mint rounded-full" />
            <span className="w-[3px] h-full bg-mint rounded-full" />
          </span>
        ) : (
          <Volume2 size={16} className="text-amber shrink-0" />
        )}
        <span className="min-w-0 md:max-xl:hidden">
          <span className="block font-display text-[17px] leading-[1.25] truncate max-w-[150px]">{where}</span>
          <span className={cn('block text-[12.5px] mt-0.5 truncate max-w-[170px]', live ? 'text-mint' : 'text-amber')}>{withWho}</span>
        </span>
        {others.length ? (
          <span className="flex -space-x-1.5 shrink-0" aria-hidden>
            {others.slice(0, 4).map((id) => (
              <Avatar key={id} userId={id} size={24} className="ring-2 ring-night-1" />
            ))}
          </span>
        ) : null}
      </button>
      {/* In the room itself, its own bar at the bottom has these: one set of call buttons on screen. */}
      {here ? null : (
        <>
          <MicButton />
          <CapsuleButton label={v.deaf ? 'Undeafen' : 'Deafen'} on={v.deaf} onClick={() => void toggleDeafen()}>
            {v.deaf ? <HeadphoneOff size={17} /> : <Headphones size={17} />}
          </CapsuleButton>
          <Tooltip label="Leave">
            <button aria-label="Leave" onClick={leaveVoice} className="press w-9 h-9 rounded-xl bg-rose text-snow flex items-center justify-center hover:bg-rose-lo">
              <PhoneOff size={17} />
            </button>
          </Tooltip>
        </>
      )}
    </div>
  );
}

/** Mute button that glows while your mic picks you up, and warns when it hears nothing at all. */
function MicButton() {
  const m = useVoice((s) => ({ mute: s.selfMute, level: s.micLevel, silent: s.micSilent, ptt: s.pttDown }), shallow);
  const ptt = usePrefs((p) => p.inputMode === 'ptt');
  const label = m.mute ? 'Unmute' : m.silent ? 'Your mic is silent. Check Settings → Voice & video' : ptt && !m.ptt ? 'Mute (push to talk: hold your key to talk)' : 'Mute';
  return (
    <CapsuleButton label={label} on={m.mute} onClick={() => void toggleMute()} className="relative">
      {m.mute ? <MicOff size={17} /> : <Mic size={17} className={m.silent ? 'text-amber' : m.level > 0.35 ? 'text-mint' : undefined} />}
      {!m.mute && m.level > 0 ? (
        <span
          aria-hidden
          className="absolute inset-0 rounded-xl ring-2 ring-mint pointer-events-none transition-opacity duration-100"
          style={{ opacity: Math.min(1, Math.max(0, (m.level - 0.3) * 2.2)) }}
        />
      ) : null}
      {!m.mute && m.silent ? <span aria-hidden className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber" /> : null}
    </CapsuleButton>
  );
}

function CapsuleButton({
  label,
  on,
  lit,
  onClick,
  children,
  className,
}: {
  label: string;
  on?: boolean;
  lit?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Tooltip label={label}>
      <button
        aria-label={label}
        aria-pressed={on || lit}
        onClick={onClick}
        className={cn(
          'press w-9 h-9 rounded-control flex items-center justify-center',
          on ? 'bg-rose/20 text-rose' : lit ? 'bg-regolith text-ink' : 'text-dust hover:text-regolith hover:bg-white/[0.07]',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** Settings, one click away, right beside your picture. */
export function SettingsButton() {
  return (
    <Tooltip label="Settings" side="bottom">
      <button onClick={() => openModal({ type: 'userSettings' })} aria-label="Settings" className="max-sm:hidden press w-9 h-9 rounded-full text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center justify-center">
        <Settings size={18} />
      </button>
    </Tooltip>
  );
}

export function MeButton({ size = 34 }: { size?: number }) {
  const me = useStore((s) => s.me);
  const presence = useStore((s) => (s.me ? (s.presences[s.me.id] ?? 'online') : 'offline'));
  const speaking = useVoice((s) => s.status === 'connected' && !!(me && s.speaking[me.id]));
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  if (!me) return null;
  return (
    <>
      {/* no tooltip: it's your own face, it doesn't need a label popping up over it */}
      <button
        aria-label="You: status and settings"
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
        className={cn('press w-11 h-11 rounded-card flex items-center justify-center shrink-0 hover:bg-white/[0.06]', anchor && 'bg-white/[0.08]')}
      >
        <Avatar user={me} size={size} status={presence} cutout="var(--color-night-1)" speaking={speaking} />
      </button>
      {anchor ? <MeMenu anchor={anchor} onClose={() => setAnchor(null)} /> : null}
    </>
  );
}

/** Bottom of the sidebar: who you are, your status, and quick mic, sound and settings buttons. */
export function UserCard() {
  const me = useStore((s) => s.me);
  const presence = useStore((s) => (s.me ? (s.presences[s.me.id] ?? 'online') : 'offline'));
  const speaking = useVoice((s) => s.status === 'connected' && !!(me && s.speaking[me.id]));
  const voice = useVoice((s) => ({ mute: s.selfMute, deaf: s.selfDeaf }), shallow);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  if (!me) return null;
  const statusText = me.customStatus || (presence === 'idle' ? 'Away' : presence === 'dnd' ? 'Do not disturb' : presence === 'offline' ? 'Invisible' : 'Online');
  return (
    <div className="flex items-center gap-0.5 p-1.5 rounded-card bg-night-0/70 ring-1 ring-inset ring-white/[0.06] shadow-[0_-12px_30px_-18px_rgb(0_0_0/0.8)]">
      <button
        aria-label="You: status and settings"
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
        className={cn('press min-w-0 flex-1 flex items-center gap-2.5 p-1 pr-2 rounded-control text-left hover:bg-white/[0.06]', anchor && 'bg-white/[0.08]')}
      >
        <Avatar user={me} size={36} status={presence} cutout="var(--color-night-0)" speaking={speaking} />
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold leading-tight truncate">{me.displayName || me.username}</span>
          <span className={cn('block text-[13.5px] leading-tight truncate mt-0.5', me.customStatus ? 'text-lilac' : 'text-shade')}>{statusText}</span>
        </span>
      </button>
      <CapsuleButton label={voice.mute ? 'Unmute' : 'Mute'} on={voice.mute} onClick={() => void toggleMute()}>
        {voice.mute ? <MicOff size={17} /> : <Mic size={17} />}
      </CapsuleButton>
      <CapsuleButton label={voice.deaf ? 'Undeafen' : 'Deafen'} on={voice.deaf} onClick={() => void toggleDeafen()}>
        {voice.deaf ? <HeadphoneOff size={17} /> : <Headphones size={17} />}
      </CapsuleButton>
      <CapsuleButton label="Settings" onClick={() => openModal({ type: 'userSettings' })}>
        <Settings size={17} />
      </CapsuleButton>
      {anchor ? <MeMenu anchor={anchor} onClose={() => setAnchor(null)} /> : null}
    </div>
  );
}

function MeMenu({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const me = useStore((s) => s.me)!;
  const voice = useVoice((s) => ({ mute: s.selfMute, deaf: s.selfDeaf }), shallow);
  const [custom, setCustom] = useState(me.customStatus);
  const setStatus = async (status: StatusSetting) => {
    try {
      await patch('/users/@me', { status });
    } catch (e) {
      toastError(e);
    }
  };
  const saveCustom = async () => {
    try {
      await patch('/users/@me', { customStatus: custom.trim() });
      onClose();
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Popover anchor={anchor} onClose={onClose} side="bottom" align="start" offset={8}>
      <div className="w-[316px] rounded-sheet glass p-3">
        <div className="flex items-center gap-3 px-1 pb-3">
          <Avatar user={me} size={48} animate />
          <div className="min-w-0">
            <div className="font-semibold truncate">{me.displayName || me.username}</div>
            <div className="text-xs text-shade truncate">@{me.username}</div>
          </div>
        </div>
        <div className="px-1">
          <label className="text-xs text-shade flex items-center gap-1.5">
            <Smile size={13} /> What are you up to?
          </label>
          <div className="flex gap-2 mt-1.5">
            <Input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="Listening to… playing… studying…"
              maxLength={128}
              onKeyDown={(e) => e.key === 'Enter' && void saveCustom()}
            />
            <Button size="md" className="h-11 shrink-0" onClick={() => void saveCustom()}>
              Save
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1 mt-2">
          {STATUSES.map((s) => (
            <button
              key={s.key}
              title={s.hint}
              onClick={() => void setStatus(s.key)}
              className={cn('press flex items-center gap-2 h-9 px-2.5 rounded-control text-sm text-left', me.status === s.key ? 'bg-white/[0.09] text-regolith' : 'text-dust hover:bg-white/[0.05]')}
            >
              {/* the dot with its 3px ring is 18px, so an 18px box keeps it level with the text */}
              <span className="relative w-[18px] h-[18px] shrink-0">
                <StatusDot status={s.key === 'invisible' ? 'offline' : s.key} size={12} cutout="transparent" className="!right-0 !bottom-0" />
              </span>
              {s.label}
            </button>
          ))}
        </div>
        <div className="h-px bg-white/[0.07] my-2.5" />
        <div className="flex items-center gap-1">
          <CapsuleButton label={voice.mute ? 'Unmute' : 'Mute'} on={voice.mute} onClick={() => void toggleMute()}>
            {voice.mute ? <MicOff size={17} /> : <Mic size={17} />}
          </CapsuleButton>
          <CapsuleButton label={voice.deaf ? 'Undeafen' : 'Deafen'} on={voice.deaf} onClick={() => void toggleDeafen()}>
            {voice.deaf ? <HeadphoneOff size={17} /> : <Headphones size={17} />}
          </CapsuleButton>
          <button
            className="press ml-auto h-9 px-2.5 rounded-control text-[14.5px] whitespace-nowrap text-dust hover:text-regolith hover:bg-white/[0.07]"
            onClick={() => {
              onClose();
              openModal({ type: 'userSettings', section: 'profile' });
            }}
          >
            Edit profile
          </button>
          <button
            className="press h-9 px-2.5 rounded-control text-[14.5px] whitespace-nowrap text-dust hover:text-regolith hover:bg-white/[0.07] flex items-center gap-1.5"
            onClick={() => {
              onClose();
              openModal({ type: 'userSettings' });
            }}
          >
            <Settings size={15} /> Settings
          </button>
        </div>
      </div>
    </Popover>
  );
}
