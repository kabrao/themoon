import { MonitorUp } from 'lucide-react';
import { cn } from '../../lib/format';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { SCREEN_FPS, SCREEN_SIZES, normalizeScreen, screenBitrate, startScreenShare, type ScreenFps, type ScreenSize } from '../../voice/voice';
import { Button, Popover } from '../ui';

/** A row of choices where one is picked (size, or frames per second). */
function Choice<T extends string | number>({ label, value, options, render, onChange }: { label: string; value: T; options: T[]; render: (v: T) => string; onChange: (v: T) => void }) {
  return (
    <div className="mb-3">
      <div className="text-xs text-shade mb-1.5">{label}</div>
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-night-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o}
            role="radio"
            aria-checked={value === o}
            onClick={() => onChange(o)}
            className={cn('h-8 rounded-md text-sm font-medium', value === o ? 'bg-night-4 text-regolith shadow' : 'text-dust hover:text-regolith')}
          >
            {render(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** How much upload a stream needs, in plain words. */
export function screenNeeds(size: ScreenSize, fps: ScreenFps): string {
  const mbps = Math.round(screenBitrate(size, fps) / 1_000_000);
  const extra = fps === 120 ? ' 120 fps also needs a strong computer and a 120 Hz screen.' : fps === 60 ? ' Smooth for games.' : ' Sharpest text.';
  return `Needs about ${mbps} Mbit/s of upload.${extra}`;
}

export function ScreenShareMenu({ anchor, onClose, side = 'top' }: { anchor: DOMRect; onClose: () => void; side?: 'top' | 'bottom' }) {
  const size = usePrefs((p) => normalizeScreen(p).size);
  const fps = usePrefs((p) => normalizeScreen(p).fps);
  const isDesktopApp = !!(window as any).themoonDesktop;
  return (
    <Popover anchor={anchor} onClose={onClose} side={side} align="center">
      <div className="w-[300px] rounded-xl bg-night-0 border border-white/8 p-3 shadow-2xl">
        <div className="text-sm font-semibold mb-1">Share your screen</div>
        <p className="text-xs text-shade mb-3">{isDesktopApp ? 'System sound is included on Windows.' : 'To share sound, tick “Share audio” in the browser’s picker.'}</p>
        <Choice label="Size" value={size} options={Object.keys(SCREEN_SIZES) as ScreenSize[]} render={(v) => SCREEN_SIZES[v].label} onChange={(v) => setPrefs({ screenSize: v })} />
        <Choice label="Frames per second" value={fps} options={SCREEN_FPS} render={(v) => `${v} fps`} onChange={(v) => setPrefs({ screenFps: v })} />
        <p className="text-xs text-dust mb-3">{screenNeeds(size, fps)}</p>
        <Button
          className="w-full"
          onClick={() => {
            onClose();
            void startScreenShare();
          }}
        >
          <MonitorUp size={16} /> Go live
        </Button>
      </div>
    </Popover>
  );
}
