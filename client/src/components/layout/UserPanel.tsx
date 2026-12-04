import { useState } from 'react';
import { Headphones, HeadphoneOff, Mic, MicOff, Settings } from 'lucide-react';
import { patch } from '../../lib/api';
import { cn } from '../../lib/format';
import { shallow, useStore } from '../../lib/store';
import type { StatusSetting } from '../../lib/types';
import { openModal, toastError } from '../../lib/ui';
import { toggleDeafen, toggleMute, useVoice } from '../../voice/voice';
import { Avatar, StatusDot } from '../Avatar';
import { Button, IconButton, Input, Popover } from '../ui';

const STATUSES: { key: StatusSetting; label: string; hint?: string }[] = [
  { key: 'online', label: 'Online' },
  { key: 'idle', label: 'Idle' },
  { key: 'dnd', label: 'Do not disturb', hint: 'No notification sounds or pop-ups' },
  { key: 'invisible', label: 'Invisible', hint: 'Look offline, but use the app as normal' },
];

export function UserPanel() {
  const me = useStore((s) => s.me);
  const presence = useStore((s) => (s.me ? (s.presences[s.me.id] ?? 'online') : 'offline'));
  const voice = useVoice((s) => ({ status: s.status, mute: s.selfMute, deaf: s.selfDeaf, speaking: !!(me && s.speaking[me.id]) }), shallow);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  if (!me) return null;
  const name = me.displayName || me.username;

  return (
    <div className="shrink-0 p-2 pt-1">
     <div className="h-[56px] rounded-xl bg-night-0/80 border border-white/[0.05] px-1.5 flex items-center gap-0.5">
      <button
        className="press flex-1 min-w-0 flex items-center gap-2.5 px-1.5 py-1 rounded-lg hover:bg-white/[0.05] text-left"
        onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
        aria-label="Set status"
      >
        <Avatar user={me} size={34} status={presence} cutout="var(--color-night-0)" speaking={voice.status === 'connected' && voice.speaking} />
        <span className="min-w-0">
          <span className="block text-sm font-medium truncate leading-tight">{name}</span>
          <span className="block text-xs text-shade truncate leading-tight">{me.customStatus || `@${me.username}`}</span>
        </span>
      </button>
      <IconButton label={voice.mute ? 'Unmute' : 'Mute'} onClick={() => void toggleMute()} className={cn(voice.mute && 'text-rose')}>
        {voice.mute ? <MicOff size={18} /> : <Mic size={18} />}
      </IconButton>
      <IconButton label={voice.deaf ? 'Undeafen' : 'Deafen'} onClick={() => void toggleDeafen()} className={cn(voice.deaf && 'text-rose')}>
        {voice.deaf ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
      </IconButton>
      <IconButton label="Settings" onClick={() => openModal({ type: 'userSettings' })}>
        <Settings size={18} />
      </IconButton>
      {anchor ? <StatusMenu anchor={anchor} onClose={() => setAnchor(null)} /> : null}
     </div>
    </div>
  );
}

function StatusMenu({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const me = useStore((s) => s.me)!;
  const [custom, setCustom] = useState(me.customStatus);
  const setStatus = async (status: StatusSetting) => {
    try {
      await patch('/users/@me', { status });
    } catch (e) {
      toastError(e);
    }
    onClose();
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
    <Popover anchor={anchor} onClose={onClose} side="top" align="start">
      <div className="w-[280px] rounded-2xl glass p-2 shadow-2xl">
        {STATUSES.map((s) => (
          <button
            key={s.key}
            onClick={() => void setStatus(s.key)}
            className={cn('w-full flex items-start gap-3 px-2.5 py-2 rounded-lg text-left hover:bg-white/[0.06]', me.status === s.key && 'bg-night-3')}
          >
            <span className="relative w-3 h-3 mt-1">
              <StatusDot status={s.key === 'invisible' ? 'offline' : s.key} size={12} cutout="transparent" className="!right-0 !bottom-0" />
            </span>
            <span>
              <span className="block text-sm">{s.label}</span>
              {s.hint ? <span className="block text-xs text-shade">{s.hint}</span> : null}
            </span>
          </button>
        ))}
        <div className="h-px bg-white/6 my-2" />
        <div className="px-1.5 pb-1">
          <label className="text-xs text-shade">Custom status</label>
          <div className="flex gap-2 mt-1">
            <Input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="What’s happening?"
              maxLength={128}
              className="h-9"
              onKeyDown={(e) => e.key === 'Enter' && void saveCustom()}
            />
            <Button size="sm" className="h-9" onClick={() => void saveCustom()}>
              Save
            </Button>
          </div>
        </div>
        <div className="h-px bg-white/6 my-2" />
        <button
          className="w-full text-left px-2.5 py-2 rounded-md text-sm text-dust hover:bg-night-4 hover:text-regolith"
          onClick={() => {
            onClose();
            openModal({ type: 'userSettings', section: 'profile' });
          }}
        >
          Edit profile
        </button>
      </div>
    </Popover>
  );
}
