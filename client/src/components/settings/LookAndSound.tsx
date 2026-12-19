import { Check, Volume2 } from 'lucide-react';
import { cn } from '../../lib/format';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { sounds } from '../../lib/sounds';
import { THEMES, type ThemeId } from '../../lib/theme';
import { Button, SwitchRow } from '../ui';

/**
 * A tiny drawing of each theme's home, so you can see it before you pick it. It's drawn inside
 * that theme (data-theme), so it uses the theme's own colors.
 */
function Preview({ id }: { id: ThemeId }) {
  const faces = [0, 1, 2, 3];
  return (
    <div data-theme={id} className="theme-thumb" aria-hidden>
      <span className="tt-light" />
      <span className="tt-strip">
        <span className="tt-tab" />
      </span>
      <span className="tt-hero">
        <span className="tt-moon" />
        <span className="tt-title" />
      </span>
      <span className="tt-list">
        {[78, 64, 70, 52].map((w, i) => (
          <span key={i} className="tt-row">
            <span className="tt-dot" style={{ '--i': i } as React.CSSProperties} />
            <span className="tt-bar" style={{ width: `${w}%` }} />
          </span>
        ))}
      </span>
      {id === 'night' ? (
        <span className="tt-halo">
          <span className="tt-glow" />
          <span className="tt-orbit" />
          {faces.map((i) => (
            <span key={i} className="tt-face" style={{ '--i': i } as React.CSSProperties} />
          ))}
          <span className="tt-gold" />
        </span>
      ) : (
        <span className="tt-card">
          <span className="tt-card-title" />
          <span className="tt-gold" />
          <span className="tt-faces">
            {faces.map((i) => (
              <span key={i} className="tt-face" style={{ '--i': i } as React.CSSProperties} />
            ))}
          </span>
        </span>
      )}
    </div>
  );
}

/** Pick how the whole app looks. It changes right away and is saved on this device. */
export function ThemePicker() {
  const theme = usePrefs((p) => p.theme);
  return (
    <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Theme">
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
            className={cn('theme-choice press text-left rounded-card p-2 flex flex-col', on && 'is-on')}
          >
            <Preview id={t.id} />
            <div className="flex items-center gap-2 mt-2.5 px-1.5">
              <span className="font-semibold text-[14.5px]">{t.name}</span>
              {on ? (
                <span className="ml-auto w-5 h-5 rounded-full bg-moon text-ink flex items-center justify-center" aria-hidden>
                  <Check size={13} strokeWidth={3} />
                </span>
              ) : null}
            </div>
            <p className="text-[12.5px] text-dust mt-1 px-1.5 pb-1 leading-snug">{t.description}</p>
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
      {/* Same shape as the other sliders: label left, value at the slider's right end; Play sits just after the slider */}
      <div className="py-3 grid grid-cols-[minmax(0,28rem)_auto] justify-start items-center gap-x-3 gap-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[15px] text-regolith">Volume</span>
          <span className="text-[13px] text-shade tabular-nums">{Math.round(prefs.soundVolume * 100)}%</span>
        </div>
        <span aria-hidden />
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(prefs.soundVolume * 100)}
          onChange={(e) => setPrefs({ soundVolume: Number(e.target.value) / 100 })}
          onPointerUp={() => sounds.sample()}
          onKeyUp={() => sounds.sample()}
          aria-label="Sound volume"
          className="w-full accent-[var(--color-moon)]"
          disabled={!prefs.sounds}
        />
        <Button variant="secondary" size="sm" onClick={() => sounds.sample()} disabled={!prefs.sounds}>
          <Volume2 size={15} /> Play
        </Button>
      </div>
    </div>
  );
}
