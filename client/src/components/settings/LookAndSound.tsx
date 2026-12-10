import { Check, Volume2 } from 'lucide-react';
import { cn } from '../../lib/format';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { sounds } from '../../lib/sounds';
import { THEMES, type ThemeId } from '../../lib/theme';
import { SwitchRow } from '../ui';

/** A tiny drawing of each theme, so you can see it before you pick it. */
function Preview({ id }: { id: ThemeId }) {
  const signal = id === 'signal';
  const bg = signal ? '#0b0d13' : '#f4f5f8';
  const page = signal ? 'linear-gradient(180deg,#151026,#0f1218 75%)' : '#ffffff';
  const row = signal ? '#161a23' : '#e9ecf1';
  const accent = signal ? '#f0d9a0' : '#2f55d4';
  const hues = [20, 160, 270];
  return (
    <div className="h-[104px] rounded-xl overflow-hidden flex border border-white/[0.08]" style={{ background: bg }} aria-hidden>
      <div className="w-[42%] p-2 space-y-1.5">
        <div className="flex gap-1">
          {hues.map((h) => (
            <span
              key={h}
              className="w-4 h-4 rounded-full"
              style={{ background: signal ? `oklch(0.8 0.12 ${h})` : `oklch(0.75 0.05 ${h})`, boxShadow: signal ? `0 0 0 1.5px ${bg}, 0 0 0 3px oklch(0.8 0.12 ${h})` : undefined }}
            />
          ))}
        </div>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="relative h-3.5 rounded-md" style={{ background: i === 0 ? row : 'transparent' }}>
            {signal && i < 2 ? <span className="absolute left-0 top-0.5 bottom-0.5 w-[2px] rounded" style={{ background: `oklch(0.8 0.12 ${hues[i]})`, opacity: 1 - i * 0.5 }} /> : null}
            <span className="absolute left-2 top-1 h-1.5 rounded" style={{ width: `${70 - i * 12}%`, background: signal ? '#3c4353' : '#cdd3dc' }} />
          </div>
        ))}
      </div>
      <div className="flex-1 p-2 flex flex-col justify-end gap-1" style={{ background: page }}>
        <span className="self-start h-3 w-[60%] rounded-md" style={{ background: row }} />
        <span className="self-end h-3 w-[45%] rounded-md" style={{ background: signal ? 'rgb(240 217 160 / 0.25)' : 'rgb(47 85 212 / 0.14)' }} />
        <span className="h-4 rounded-md mt-1" style={{ background: row, boxShadow: `inset 0 0 0 1px ${accent}33` }} />
      </div>
    </div>
  );
}

export function ThemePicker() {
  const theme = usePrefs((p) => p.theme);
  return (
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Theme">
      {THEMES.map((t) => {
        const on = theme === t.id;
        return (
          <button
            key={t.id}
            role="radio"
            aria-checked={on}
            onClick={() => {
              setPrefs({ theme: t.id });
              sounds.toggle(true);
            }}
            className={cn('press text-left rounded-card p-2.5 border-2', on ? 'border-moon bg-moon/[0.06]' : 'border-transparent bg-night-3/60 hover:bg-night-3')}
          >
            <Preview id={t.id} />
            <div className="flex items-center gap-2 mt-2.5 px-1">
              <span className="font-semibold">{t.name}</span>
              {on ? (
                <span className="ml-auto w-5 h-5 rounded-full bg-moon text-ink flex items-center justify-center">
                  <Check size={13} strokeWidth={3} />
                </span>
              ) : null}
            </div>
            <p className="text-[13px] text-dust mt-1 px-1 pb-1">{t.description}</p>
          </button>
        );
      })}
    </div>
  );
}

export function SoundSettings() {
  const prefs = usePrefs();
  return (
    <div className="divide-y divide-white/5">
      <SwitchRow
        title="Notification sounds"
        description="Pings when someone messages you (each friend has their own note), calls ringing, and joining or leaving a room."
        checked={prefs.sounds}
        onChange={(v) => setPrefs({ sounds: v })}
      />
      <SwitchRow
        title="Interface sounds"
        description="Soft ticks and swishes when you move around, and a quiet note when a friend comes online or talks in the chat you have open."
        checked={prefs.uiSounds}
        disabled={!prefs.sounds}
        onChange={(v) => setPrefs({ uiSounds: v })}
      />
      <div className="py-3">
        <div className="flex items-center justify-between">
          <span className="text-[15px] text-regolith">Volume</span>
          <span className="text-sm text-shade tabular-nums">{Math.round(prefs.soundVolume * 100)}%</span>
        </div>
        <div className="flex items-center gap-3 mt-2">
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(prefs.soundVolume * 100)}
            onChange={(e) => setPrefs({ soundVolume: Number(e.target.value) / 100 })}
            onPointerUp={() => sounds.sample()}
            onKeyUp={() => sounds.sample()}
            aria-label="Sound volume"
            className="flex-1 max-w-md accent-[var(--color-moon)]"
            disabled={!prefs.sounds}
          />
          <button onClick={() => sounds.sample()} disabled={!prefs.sounds} className="press h-9 px-3 rounded-xl bg-night-3 text-sm text-dust hover:text-regolith flex items-center gap-1.5 disabled:opacity-50">
            <Volume2 size={15} /> Play
          </button>
        </div>
      </div>
    </div>
  );
}
