import { MonitorUp } from 'lucide-react';
import { cn } from '../../lib/format';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { SCREEN_PRESETS, startScreenShare, type ScreenQuality } from '../../voice/voice';
import { Button, Popover } from '../ui';

export function ScreenShareMenu({ anchor, onClose, side = 'top' }: { anchor: DOMRect; onClose: () => void; side?: 'top' | 'bottom' }) {
  const quality = usePrefs((p) => p.screenQuality);
  const isDesktopApp = !!(window as any).themoonDesktop;
  return (
    <Popover anchor={anchor} onClose={onClose} side={side} align="center">
      <div className="w-[280px] rounded-xl bg-night-0 border border-white/8 p-3 shadow-2xl">
        <div className="text-sm font-semibold mb-1">Share your screen</div>
        <p className="text-xs text-shade mb-3">
          Higher quality uses more upload bandwidth. {isDesktopApp ? 'System audio is included on Windows.' : 'To share sound, tick “Share audio” in the browser’s picker.'}
        </p>
        <div className="space-y-1 mb-3" role="radiogroup" aria-label="Stream quality">
          {(Object.keys(SCREEN_PRESETS) as ScreenQuality[]).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={quality === k}
              onClick={() => setPrefs({ screenQuality: k })}
              className={cn(
                'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm text-left',
                quality === k ? 'bg-night-4 text-regolith' : 'text-dust hover:bg-night-3',
              )}
            >
              <span className={cn('w-3.5 h-3.5 rounded-full border-2', quality === k ? 'border-moon bg-moon' : 'border-shade')} />
              {SCREEN_PRESETS[k].label}
            </button>
          ))}
        </div>
        <Button
          className="w-full"
          onClick={() => {
            onClose();
            void startScreenShare(quality);
          }}
        >
          <MonitorUp size={16} /> Go live
        </Button>
      </div>
    </Popover>
  );
}
