import { Check, Volume2 } from 'lucide-react';
import { cn, rangeFill } from '../../lib/format';
import { setPrefs, usePrefs, type SkyPicture } from '../../lib/prefs';
import { sounds } from '../../lib/sounds';
import { THEMES, type ThemeId } from '../../lib/theme';
import { SPEEDS, TRANSITIONS, normalizeTransition } from '../../lib/skyRouter';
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
              <span className="font-semibold text-[15.5px]">{t.name}</span>
              {on ? (
                <span className="ml-auto w-5 h-5 rounded-full bg-moon text-ink flex items-center justify-center" aria-hidden>
                  <Check size={13} strokeWidth={3} />
                </span>
              ) : null}
            </div>
            <p className="text-[13.5px] text-dust mt-1 px-1.5 pb-1 leading-snug">{t.description}</p>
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
      {/* Same shape as the other sliders: label (with Play beside it) on the left, the value on the right,
          and the slider under them, so the slider and its value end on the switches' edge */}
      <div className="py-3">
        <div className="flex items-center gap-3 mb-2">
          <span className="text-[15px] text-regolith">Volume</span>
          <Button variant="secondary" size="sm" onClick={() => sounds.sample()} disabled={!prefs.sounds}>
            <Volume2 size={15} /> Play
          </Button>
          <span className="ml-auto text-[14.5px] text-shade tabular-nums">{Math.round(prefs.soundVolume * 100)}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(prefs.soundVolume * 100)}
          style={rangeFill(prefs.soundVolume * 100, 0, 100)}
          onChange={(e) => setPrefs({ soundVolume: Number(e.target.value) / 100 })}
          onPointerUp={() => sounds.sample()}
          onKeyUp={() => sounds.sample()}
          aria-label="Sound volume"
          className="w-full accent-[var(--color-moon)]"
          disabled={!prefs.sounds}
        />
      </div>
    </div>
  );
}

/** The live sky and how moving between places looks. Each theme only offers what it plays:
 *  the live sky and its pictures are Cinematic night's, and Simple keeps still on purpose
 *  (lib/skyRouter.tsx switches places without an animation there), so it says so instead of
 *  offering choices that would do nothing. */
export function MotionSettings() {
  const prefs = usePrefs();
  const current = normalizeTransition(prefs.transition);
  if (prefs.theme === 'simple') {
    return (
      <p className="settings-note">
        Simple keeps still on purpose: there’s no sky, and places switch at once. To pick how moving between places looks, choose Cinematic night or Quiet luxury.
      </p>
    );
  }
  return (
    <div>
      {prefs.theme === 'night' ? (
        <>
          <div className="divide-y divide-white/5">
            <SwitchRow
              title="Live sky"
              description="Twinkling stars, a slow drift and the odd shooting star behind everything. Turn it off to save power: the sky stays, but still. It also holds still while you share your screen."
              checked={prefs.liveSky}
              onChange={(v) => setPrefs({ liveSky: v })}
            />
          </div>
          <SkyPictureChoice />
        </>
      ) : null}
      <div className={cn('text-[15px] text-regolith', prefs.theme === 'night' && 'mt-6')}>Moving between places</div>
      <div className="text-[14.5px] text-dust mt-0.5">What you see when you open a chat, a space or a room, or go back home.</div>
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 mt-3" role="radiogroup" aria-label="Moving between places">
        {TRANSITIONS.map((t) => {
          const on = current === t.id;
          return (
            <button
              key={t.id}
              role="radio"
              aria-checked={on}
              onClick={() => setPrefs({ transition: t.id })}
              className={cn('theme-choice press text-left rounded-card px-3 py-2.5', on && 'is-on')}
            >
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[15px]">{t.name}</span>
                {on ? (
                  <span className="ml-auto w-5 h-5 rounded-full bg-moon text-ink flex items-center justify-center" aria-hidden>
                    <Check size={13} strokeWidth={3} />
                  </span>
                ) : null}
              </div>
              <p className="text-[13.5px] text-dust mt-1 leading-snug">{t.description}</p>
            </button>
          );
        })}
      </div>
      {current !== 'off' ? (
        <div className="mt-4 flex items-center gap-3 flex-wrap">
          <span className="text-[15px] text-regolith">Speed</span>
          <div className="flex rounded-control bg-night-3 p-1" role="radiogroup" aria-label="Speed">
            {SPEEDS.map((sp) => (
              <button
                key={sp.id}
                role="radio"
                aria-checked={prefs.transitionSpeed === sp.id}
                onClick={() => setPrefs({ transitionSpeed: sp.id })}
                className={cn('press h-8 px-3.5 rounded-[9px] text-[14.5px]', prefs.transitionSpeed === sp.id ? 'bg-night-5 text-regolith font-medium' : 'text-dust hover:text-regolith')}
              >
                {sp.name}
              </button>
            ))}
          </div>
          <span className="text-[13.5px] text-shade">Jumps from search or the keyboard are always quick.</span>
        </div>
      ) : null}
    </div>
  );
}

const SKY_CHOICES: { id: SkyPicture; name: string; description: string; photo: { credit: string; url: string } }[] = [
  { id: 'core', name: 'Galactic core', description: 'The whole Milky Way across a dark sky. A real photo.', photo: { credit: 'ESO/S. Brunier', url: 'https://www.eso.org/public/images/eso0932a/' } },
  { id: 'today-hd', name: 'Star clouds', description: 'Close up on the center: warm clouds and dark dust. A real photo.', photo: { credit: 'ESO/S. Guisard', url: 'https://www.eso.org/public/images/eso0934a/' } },
  { id: 'deep', name: 'Deep space', description: 'The calmest: mostly dark, with two small galaxies next to ours. A real photo.', photo: { credit: 'ESO/S. Brunier', url: 'https://www.eso.org/public/images/eso0932a/' } },
  { id: 'horizon', name: 'Over the hills', description: 'The Milky Way standing over desert hills in Chile. A real photo.', photo: { credit: 'ESO/P. Horálek', url: 'https://www.eso.org/public/images/potw2115a/' } },
];

/** Which night sky sits behind everything (Cinematic night only). */
function SkyPictureChoice() {
  const picture = usePrefs((p) => p.skyPicture);
  return (
    <>
      <div className="mt-4 text-[15px] text-regolith">Night sky</div>
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 mt-3" role="radiogroup" aria-label="Night sky">
        {SKY_CHOICES.map((c) => {
          const on = picture === c.id;
          return (
            <button
              key={c.id}
              role="radio"
              aria-checked={on}
              onClick={() => setPrefs({ skyPicture: c.id })}
              className={cn('theme-choice press text-left rounded-card overflow-hidden flex flex-col justify-start', on && 'is-on')}
            >
              <img src={`/sky/${c.id}-thumb.webp`} alt="" loading="lazy" draggable={false} className="block w-full aspect-[16/9] object-cover" />
              <div className="px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[15px]">{c.name}</span>
                  {on ? (
                    <span className="ml-auto w-5 h-5 rounded-full bg-moon text-ink flex items-center justify-center" aria-hidden>
                      <Check size={13} strokeWidth={3} />
                    </span>
                  ) : null}
                </div>
                <p className="text-[13.5px] text-dust mt-1 leading-snug">{c.description}</p>
              </div>
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 text-[13.5px] text-shade">
        Photos:{' '}
        {SKY_CHOICES.map((c, i) => (
          <span key={c.id}>
            {i ? ', ' : ''}
            {c.name} by{' '}
            <a href={c.photo.url} target="_blank" rel="noreferrer" className="text-sky hover:underline">
              {c.photo.credit}
            </a>
          </span>
        ))}
        . Cropped, turned and darkened here,{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="text-sky hover:underline">
          CC BY 4.0
        </a>
        .
      </p>
    </>
  );
}
