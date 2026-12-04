import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  Headphones,
  HeadphoneOff,
  LayoutGrid,
  MessageCircle,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Search,
  Settings,
  Smile,
  Users,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { patch } from '../../lib/api';
import { usePrefs } from '../../lib/prefs';
import { cn } from '../../lib/format';
import { useGlide } from '../../lib/glide';
import { dmName, shallow, useStore } from '../../lib/store';
import type { StatusSetting } from '../../lib/types';
import { openModal, openSheet, openSwitcher, toastError, useUI } from '../../lib/ui';
import { enableAudioPlayback, leaveVoice, signalPing, stopScreenShare, toggleCamera, toggleDeafen, toggleMute, useVoice } from '../../voice/voice';
import { Avatar, MoonMark, StatusDot } from '../Avatar';
import { Button, Input, Popover, Tooltip } from '../ui';
import { ScreenShareMenu } from '../voice/ScreenShareMenu';
import { CountBadge, dmMentions, spaceBadge } from './bits';

const STATUSES: { key: StatusSetting; label: string; hint?: string }[] = [
  { key: 'online', label: 'Online' },
  { key: 'idle', label: 'Away' },
  { key: 'dnd', label: 'Do not disturb', hint: 'No notification sounds or pop-ups' },
  { key: 'invisible', label: 'Invisible', hint: 'Look offline, but use the app as normal' },
];

function DockButton({
  glideKey,
  label,
  active,
  onClick,
  children,
  badge = 0,
  dot,
}: {
  glideKey?: string;
  label: string;
  active?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
  badge?: number;
  dot?: boolean;
}) {
  return (
    <Tooltip label={label}>
      <button
        data-glide={glideKey}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        onClick={onClick}
        className={cn(
          'press relative w-12 h-12 rounded-2xl flex flex-col items-center justify-center gap-0.5',
          active ? 'text-ink' : 'text-dust hover:text-regolith hover:bg-white/[0.06]',
        )}
      >
        {children}
        <span className={cn('text-[9.5px] font-medium leading-none max-sm:hidden', active ? 'text-ink/80' : 'text-shade')}>{label}</span>
        <CountBadge count={badge} className="absolute -top-0.5 -right-0.5 border-2 border-night-1" />
        {dot && !badge ? <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-moon ring-2 ring-night-1" /> : null}
      </button>
    </Tooltip>
  );
}

/** The floating bar at the bottom: where you are, where you can go, and you. */
export function Dock() {
  const navigate = useNavigate();
  const location = useLocation();
  const sheet = useUI((s) => s.sheet);
  const dms = useStore(dmMentions);
  const pending = useStore((s) => Object.values(s.relationships).filter((r) => r.type === 'incoming').length);
  const spaces = useStore(
    (s) => {
      let mentions = 0;
      let unread = false;
      for (const id of s.guildOrder) {
        const b = spaceBadge(s, id);
        mentions += b.mentions;
        unread ||= b.unread;
      }
      return { mentions, unread };
    },
    shallow,
  );
  const path = location.pathname;
  const inChat = /^\/channels\/@me\/./.test(path);
  const inSpace = /^\/channels\/(?!@me)/.test(path);
  const active = sheet?.type === 'spaces' ? 'spaces' : sheet?.type === 'chats' ? 'chats' : sheet?.type === 'friends' ? 'friends' : inSpace ? 'spaces' : inChat ? 'chats' : 'home';
  const row = useRef<HTMLDivElement>(null);
  const glide = useGlide(row, active);

  return (
    <div className="shrink-0 flex justify-center px-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:pb-3 relative z-40">
      <nav
        aria-label="Main"
        className="slide-up glass rounded-[26px] shadow-[0_20px_60px_-18px_rgb(0_0_0/0.9)] p-1.5 flex items-center gap-1 max-w-full overflow-x-auto scroll-none"
      >
        <div ref={row} className="relative flex items-center gap-1">
          {glide ? <span style={glide} className="rounded-2xl bg-moon shadow-[0_6px_24px_-6px_rgb(241_220_167/0.7)]" aria-hidden /> : null}
          <DockButton
            glideKey="home"
            label="Home"
            active={active === 'home'}
            badge={pending}
            onClick={() => {
              openSheet(null);
              navigate('/channels/@me');
            }}
          >
            <span className="relative">
              <MoonMark size={20} />
            </span>
          </DockButton>
          <DockButton glideKey="chats" label="Chats" active={active === 'chats'} badge={dms} onClick={() => openSheet(sheet?.type === 'chats' ? null : { type: 'chats' })}>
            <MessageCircle size={20} />
          </DockButton>
          <DockButton
            glideKey="spaces"
            label="Spaces"
            active={active === 'spaces'}
            badge={spaces.mentions}
            dot={spaces.unread}
            onClick={() => openSheet(sheet?.type === 'spaces' ? null : { type: 'spaces' })}
          >
            <LayoutGrid size={20} />
          </DockButton>
          <DockButton glideKey="friends" label="Friends" active={active === 'friends'} onClick={() => openSheet(sheet?.type === 'friends' ? null : { type: 'friends' })}>
            <Users size={20} />
          </DockButton>
          <DockButton label="Find" onClick={() => openSwitcher()}>
            <Search size={20} />
          </DockButton>
        </div>
        <VoiceCapsule />
        <span className="w-px h-8 bg-white/10 mx-0.5 shrink-0" aria-hidden />
        <MeButton />
      </nav>
    </div>
  );
}

/** Shows up in the dock while you're in a call or a room. */
function VoiceCapsule() {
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
    <div className="pop-in flex items-center gap-1 ml-1 pl-1 pr-1 h-12 rounded-2xl bg-mint/10 border border-mint/20 shrink-0">
      <Tooltip label={live ? `${where}${ping ? `, ${ping} ms` : ''}. Click to open` : 'Connecting…'}>
        <button
          onClick={() => {
            openSheet(null);
            navigate(v.guildId ? `/channels/${v.guildId}/${v.channelId}` : `/channels/@me/${v.channelId}`);
          }}
          className="press h-10 px-2 rounded-xl flex items-center gap-2 hover:bg-mint/10 max-w-[160px]"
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
          <span className={cn('text-[13px] font-medium truncate max-md:hidden', live ? 'text-mint' : 'text-amber')}>{live ? where : 'Connecting…'}</span>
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
        <button aria-label="Leave" onClick={leaveVoice} className="press w-9 h-9 rounded-xl bg-rose text-white flex items-center justify-center hover:bg-rose-lo">
          <PhoneOff size={17} />
        </button>
      </Tooltip>
      {share ? <ScreenShareMenu anchor={share} onClose={() => setShare(null)} /> : null}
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
          'press w-9 h-9 rounded-xl flex items-center justify-center',
          on ? 'bg-rose/20 text-rose' : lit ? 'bg-regolith text-ink' : 'text-dust hover:text-regolith hover:bg-white/[0.07]',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function MeButton() {
  const me = useStore((s) => s.me);
  const presence = useStore((s) => (s.me ? (s.presences[s.me.id] ?? 'online') : 'offline'));
  const speaking = useVoice((s) => s.status === 'connected' && !!(me && s.speaking[me.id]));
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  if (!me) return null;
  return (
    <>
      <Tooltip label="You">
        <button
          aria-label="You: status and settings"
          onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
          className={cn('press w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 hover:bg-white/[0.06]', anchor && 'bg-white/[0.08]')}
        >
          <Avatar user={me} size={34} status={presence} cutout="var(--color-night-1)" speaking={speaking} />
        </button>
      </Tooltip>
      {anchor ? <MeMenu anchor={anchor} onClose={() => setAnchor(null)} /> : null}
    </>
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
    <Popover anchor={anchor} onClose={onClose} side="top" align="end" offset={12}>
      <div className="w-[300px] rounded-3xl glass p-3 shadow-2xl">
        <div className="flex items-center gap-3 px-1 pb-3">
          <Avatar user={me} size={48} animate />
          <div className="min-w-0">
            <div className="font-semibold truncate">{me.displayName || me.username}</div>
            <div className="text-xs text-shade truncate">@{me.username}</div>
          </div>
        </div>
        <div className="rounded-2xl bg-night-0/50 border border-white/[0.05] p-2.5">
          <label className="text-xs text-shade flex items-center gap-1.5">
            <Smile size={13} /> What are you up to?
          </label>
          <div className="flex gap-2 mt-1.5">
            <Input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="Listening to… playing… studying…"
              maxLength={128}
              className="h-9"
              onKeyDown={(e) => e.key === 'Enter' && void saveCustom()}
            />
            <Button size="sm" className="h-9" onClick={() => void saveCustom()}>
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
              className={cn('press flex items-center gap-2 h-9 px-2.5 rounded-xl text-sm text-left', me.status === s.key ? 'bg-white/[0.09] text-regolith' : 'text-dust hover:bg-white/[0.05]')}
            >
              <span className="relative w-3 h-3 shrink-0">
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
            className="press ml-auto h-9 px-3 rounded-xl text-sm text-dust hover:text-regolith hover:bg-white/[0.06]"
            onClick={() => {
              onClose();
              openModal({ type: 'userSettings', section: 'profile' });
            }}
          >
            Edit profile
          </button>
          <button
            className="press h-9 px-3 rounded-xl text-sm text-dust hover:text-regolith hover:bg-white/[0.06] flex items-center gap-1.5"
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
