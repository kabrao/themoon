import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { rng } from '../../lib/sky';
import { Petals } from '../../lib/petals';
import { usePrefs } from '../../lib/prefs';
import { useTheme } from '../../lib/theme';
import { useSkyMove } from '../../lib/skyRouter';
import { useVoice } from '../../voice/voice';

/**
 * Cinematic night's sky, behind the whole app (home and every chat), like a live wallpaper:
 * - the night sky picture (Milky Way, fine stars, moonlight; you pick which in settings) is shown
 *   once at its own sharpness and never turned or zoomed (that would blur every tiny star),
 * - the brighter stars scintillate like real ones through the air (drawn at the screen's own
 *   resolution, so they stay pinpoint), the Milky Way's core breathes, now and then a shooting
 *   star, and every minute or two a faint satellite drifts across,
 * - it leans a little toward your mouse (the stars more than the far sky, so it has depth), always
 *   landing on whole screen pixels so it's sharp when the mouse rests,
 * - it tilts down when you go into a chat and up when you come home, and takes part in the
 *   transitions (it leans in a little as you move; lib/skyRouter.tsx).
 *
 * Nearly all of the motion is CSS transforms and opacity, which the GPU does on its own; the
 * stars are one small canvas at about 15 frames a second. It holds still (still picture,
 * nothing animating) when "Live sky" is off in settings, while you share your screen (so the
 * encoder isn't sent a moving sky), with reduced motion, and when the window is hidden.
 */
export function LiveSky() {
  const theme = useTheme();
  const leaves = usePrefs((p) => p.skyPicture === 'leaves');
  if (theme.behind === 'live-sky') return leaves ? <Leaves /> : <Sky />;
  if (theme.behind === 'scene') return <Living key={theme.id} name={theme.id} />;
  return null;
}

const Scene = lazy(() => import('./scene/Scene'));

/**
 * Black hole, From orbit and Moon landing: a living scene behind home. It fades out inside a chat,
 * which is plain. Its first moment is also saved as a picture, shown until the scene is ready and
 * instead of it where there's no WebGL. The scene follows the same rules as the live sky: it holds
 * still when "Live sky" is off, while you share your screen, with reduced motion, when hidden, and in
 * a call while you're in another window; and it stops completely when you're not on home.
 */
function Living({ name }: { name: string }) {
  const place = useSkyMove((s) => s.place);
  const away = place !== 'home';
  // in a call with another window in front (a game, say), the graphics card is left alone
  const inCall = useVoice((s) => !!s.channelId);
  const blurred = useBlurred();
  const still = useStill() || (inCall && blurred);
  const [ready, setReady] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [seen, setSeen] = useState(!away);
  useEffect(() => {
    if (!away) setSeen(true);
  }, [away]);
  // after leaving home it keeps moving just until the fade is over
  const [rest, setRest] = useState(away);
  useEffect(() => {
    const timer = window.setTimeout(() => setRest(away), away ? 500 : 0);
    return () => window.clearTimeout(timer);
  }, [away]);
  const style = { '--pan-y': '0px', '--tilt': '0px', '--edge': '0px' } as CSSProperties;
  return (
    <div className="live-sky" data-photo="" data-away={away ? '' : undefined} style={style} aria-hidden>
      <div className="ls-pan">
        <img
          className="ls-base"
          data-pic={name}
          src={`/themes/${name}-1920.avif`}
          alt=""
          decoding="async"
          draggable={false}
          data-ready={ready && !drawn ? '' : undefined}
          onLoad={() => setReady(true)}
        />
        <div className="ls-scene" data-ready={drawn ? '' : undefined}>
          {seen ? (
            <Suspense fallback={null}>
              <Scene name={name} still={still || rest} onReady={setDrawn} />
            </Suspense>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Falling leaves: plain black, and nothing on it but the leaves (lib/petals.ts). They fall on home only,
 *  hold still when the sky would, and stop inside a chat. */
function Leaves() {
  const still = useStill();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [petals, setPetals] = useState<Petals | null>(null);
  const away = useSkyMove((s) => s.place) !== 'home';
  // in a call with another window in front (a game, say), the graphics card is left alone
  const inCall = useVoice((s) => !!s.channelId);
  const blurred = useBlurred();
  // after leaving home they keep falling just until the fade is over
  const [rest, setRest] = useState(away);
  useEffect(() => {
    const timer = window.setTimeout(() => setRest(away), away ? 500 : 0);
    return () => window.clearTimeout(timer);
  }, [away]);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    let made: Petals;
    try {
      made = new Petals(cv);
    } catch {
      return; // no WebGL here: just the black
    }
    const fit = () => made.resize(cv.clientWidth, cv.clientHeight);
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    fit();
    setPetals(made);
    if (import.meta.env.DEV) (window as unknown as { petals?: Petals }).petals = made;
    return () => {
      ro.disconnect();
      made.stop();
      setPetals(null);
    };
  }, []);
  const hold = still || rest || (inCall && blurred);
  useEffect(() => petals?.run(!hold), [petals, hold]);
  return (
    <div className="live-sky ls-black" aria-hidden>
      <canvas ref={canvas} className="ls-petals" data-away={away ? '' : undefined} />
    </div>
  );
}

/** Should everything behind the page hold still right now? */
function useStill() {
  const live = usePrefs((p) => p.liveSky);
  const sharing = useVoice((s) => s.screen);
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const hidden = useHidden();
  return !live || sharing || reduced || hidden;
}

/** Room around the picture for the lean toward the mouse (CSS px on every side). */
const EDGE = 14;
/** How far the sky tilts down inside a chat, as a share of the window's height. */
const CHAT_TILT = 0.024;
const dprNow = () => Math.min(3, window.devicePixelRatio || 1);
/** Snap a CSS length to whole device pixels, so a layer moved by it isn't resampled (blurred). */
const snap = (v: number, dpr: number) => Math.round(v * dpr) / dpr;

function Sky() {
  const picture = usePrefs((p) => p.skyPicture);
  const still = useStill();
  const place = useSkyMove((s) => s.place);
  const move = useSkyMove((s) => s.move);

  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(() => ({ w: 0, h: 0, dpr: dprNow() }));
  const [ready, setReady] = useState('');

  // the twinkles and shooting stars are laid out for the window's size (a moment after it settles)
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer = 0;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight, dpr: dprNow() });
    measure();
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 260);
    });
    ro.observe(el);
    // browser zoom or moving to another screen changes the pixel ratio without always resizing
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener('change', measure);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      mq.removeEventListener('change', measure);
    };
  }, [size.dpr]);

  // lean toward the mouse (not on touch screens, and not when still). Offsets land on whole device
  // pixels: the picture is then copied pixel for pixel, never smeared between two.
  useEffect(() => {
    const el = root.current;
    if (!el || still || !matchMedia('(pointer: fine)').matches) return;
    let raf = 0;
    let px = 0;
    let py = 0;
    const on = (e: PointerEvent) => {
      px = (e.clientX / innerWidth) * 2 - 1;
      py = (e.clientY / innerHeight) * 2 - 1;
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          const d = dprNow();
          const far = el.querySelector<HTMLElement>('.ls-base');
          const near = el.querySelector<HTMLElement>('.ls-stars');
          if (far) far.style.transform = `translate3d(${snap(px * -6, d)}px, ${snap(py * -4, d)}px, 0)`;
          if (near) near.style.transform = `translate3d(${snap(px * -16, d)}px, ${snap(py * -11, d)}px, 0)`;
        });
    };
    window.addEventListener('pointermove', on, { passive: true });
    return () => {
      window.removeEventListener('pointermove', on);
      cancelAnimationFrame(raf);
    };
  }, [still]);

  const shots = useShootingStars(!still && size.w > 0, size.w, size.h);
  const sat = useSatellite(!still && size.w > 0, size.w, size.h);

  const w = size.w || window.innerWidth;
  const h = size.h || window.innerHeight;
  const dpr = size.dpr;
  const tilt = snap(h * CHAT_TILT, dpr);
  // the picture covers the window plus a little room for the lean and the tilt; tell the browser
  // how wide it will really be drawn (it's 16:9, so on most screens the height decides), so it
  // fetches the size that is never stretched up
  const drawn = Math.ceil(Math.max(w + EDGE * 2, (h + EDGE * 2 + tilt) * (16 / 9)));
  const style = { '--pan-y': place === 'home' ? '0px' : `${-tilt}px`, '--tilt': `${tilt}px`, '--edge': `${EDGE}px` } as CSSProperties;
  return (
    <div ref={root} className="live-sky" data-still={still ? '' : undefined} data-zoom={move ? `z-${move.id % 2}` : undefined} style={style} aria-hidden>
      <div className="ls-pan">
        <div className="ls-zoom">
          {/* the sky itself is a picture painted ahead of time (client/scripts/sky-bake), so it's
              sharp at any size and costs nothing to show; the browser picks the size it needs */}
          <img
            key={picture}
            className="ls-base"
            data-pic={picture}
            src={`/sky/${picture}-1920.avif`}
            srcSet={`/sky/${picture}-1920.avif 1920w, /sky/${picture}-4096.avif 4096w`}
            sizes={`${drawn}px`}
            alt=""
            decoding="async"
            draggable={false}
            data-ready={ready === picture ? '' : undefined}
            onLoad={() => setReady(picture)}
          />
          {/* soft light that may drift and turn: it has no fine detail to lose */}
          <div className="ls-drift">
            <span className="ls-glow" />
            <span className="ls-glow ls-glow-2" />
          </div>
          <Twinkles w={size.w} h={size.h} dpr={dpr} still={still} />
        </div>
      </div>
      <div className="ls-shoot">
        {shots.map((s) => (
          <i key={s.id} className="ls-meteor" style={s.style} />
        ))}
        {sat && (
          <i key={sat.id} className="ls-sat" data-dim={sat.dim ? '' : undefined} style={sat.style}>
            <b />
          </i>
        )}
      </div>
      <span className="ls-horizon" />
    </div>
  );
}

const STAR_COLORS = ['255 246 232', '222 232 255', '255 228 205', '236 242 255', '200 215 255', '255 236 214'];

type Star = {
  x: number;
  y: number;
  /** left/top corner of the sprite, whole device pixels */
  ox: number;
  oy: number;
  n: number;
  sprite: HTMLCanvasElement;
  /** the brightest flash colour now and then, like Sirius low in the sky */
  tints: HTMLCanvasElement[] | null;
  base: number;
  amp: number;
  rate: number;
  slow: number;
  noise: Float32Array;
};

/**
 * The brighter stars, scintillating: a fixed scatter for this size, thicker along the Milky Way.
 * Real stars flicker quickly and unevenly (the air bends their light), more the lower they are,
 * and the brightest flash a little colour. Each star's brightness follows its own smooth noise.
 * One canvas at the screen's real resolution, about 15 times a second, and each frame only touches
 * the little square around each star (no clearing the whole screen), so it's a fraction of a
 * millisecond of work. (170 separate CSS animations cost the page far more: the browser restyles
 * every one of them every frame.) Stars sit on whole pixels and are never scaled, so they stay
 * pinpoint.
 */
function Twinkles({ w, h, dpr, still }: { w: number; h: number; dpr: number; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const c = cv?.getContext('2d');
    if (!cv || !c || !w || !h) return;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const stars = scatter(w, h, dpr);
    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      const t = now / 1000;
      // clear every star's square first, then draw them all, so neighbours never cut each other
      for (const st of stars) c.clearRect(st.ox, st.oy, st.n, st.n);
      for (const st of stars) {
        let k = 0;
        let tint = 0;
        if (!still) {
          k = 0.7 * vnoise(st.noise, t * st.rate) + 0.3 * vnoise(st.noise, t * st.slow + 11);
          if (st.tints) tint = vnoise(st.noise, t * st.rate * 0.6 + 23);
        }
        const a = Math.min(1, Math.max(0.04, st.base * (1 + st.amp * k)));
        c.globalAlpha = a;
        c.drawImage(st.sprite, st.ox, st.oy);
        if (st.tints && Math.abs(tint) > 0.25) {
          c.globalAlpha = a * Math.min(0.55, (Math.abs(tint) - 0.25) * 1.1);
          c.drawImage(st.tints[tint > 0 ? 0 : 1], st.ox, st.oy);
        }
      }
      c.globalAlpha = 1;
    };
    // the page's animation clock, the same one the CSS parts of the sky run on
    const clock = () => Number(document.timeline?.currentTime ?? performance.now());
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (t - last < 64) return;
      last = t;
      draw(clock());
    };
    draw(clock());
    if (!still) raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [w, h, dpr, still]);
  return (
    <div className="ls-stars">
      <canvas ref={ref} className="ls-stars-cv" />
    </div>
  );
}

/** Smooth noise between -1 and 1 from a small table of random values (looped). */
function vnoise(tab: Float32Array, x: number) {
  const n = tab.length;
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = tab[((i % n) + n) % n];
  const b = tab[(((i + 1) % n) + n) % n];
  return a + (b - a) * u;
}

const sprites = new Map<string, HTMLCanvasElement>();
/**
 * One star, drawn once at the screen's resolution: a faint halo and the bright point, and for the
 * brightest a fine, faint cross like a telescope's. An odd number of pixels wide, so the point sits
 * right on one pixel.
 */
function sprite(col: string, s: number, big: boolean, dpr: number) {
  const key = `${col}:${s.toFixed(1)}:${big}:${dpr}`;
  let cv = sprites.get(key);
  if (cv) return cv;
  let size = Math.ceil((big ? s * 8 : s * 5) * dpr);
  if (size % 2 === 0) size++;
  cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  const m = size / 2;
  const rgb = col.replace(/ /g, ',');
  const g = c.createRadialGradient(m, m, 0, m, m, s * (big ? 2.8 : 2.2) * dpr);
  g.addColorStop(0, `rgba(${rgb},0.45)`);
  g.addColorStop(0.35, `rgba(${rgb},0.14)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  if (big) {
    const line = Math.max(1, Math.round(dpr * 0.8));
    const off = Math.floor(size / 2) - Math.floor((line - 1) / 2);
    for (const horiz of [true, false]) {
      const lg = horiz ? c.createLinearGradient(0, 0, size, 0) : c.createLinearGradient(0, 0, 0, size);
      lg.addColorStop(0, `rgba(${rgb},0)`);
      lg.addColorStop(0.5, `rgba(${rgb},0.3)`);
      lg.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = lg;
      if (horiz) c.fillRect(0, off, size, line);
      else c.fillRect(off, 0, line, size);
    }
  }
  c.fillStyle = `rgb(${rgb})`;
  c.beginPath();
  c.arc(m, m, Math.max(0.55, (s / 2) * dpr), 0, 7);
  c.fill();
  sprites.set(key, cv);
  return cv;
}

function scatter(w: number, h: number, dpr: number): Star[] {
  const R = rng(73);
  const n = Math.round(Math.min(190, Math.max(60, (w * h) / 13000)));
  const out: Star[] = [];
  for (let i = 0; i < n; i++) {
    let x = R();
    let y = R();
    // a third of them sit along the Milky Way's band (bottom left to top right)
    if (i % 3 === 0) {
      const t = R();
      const o = (R() + R() - 1) * 0.12;
      x = 0.34 + 0.7 * t + o * 0.8;
      y = 1.18 - 1.38 * t + o * 0.6;
      if (x < 0 || x > 1 || y < 0 || y > 1) continue;
    }
    const q = R();
    const big = q < 0.05;
    const s = big ? 2 + R() * 1 : q < 0.3 ? 1.4 + R() * 0.6 : 1 + R() * 0.5;
    const col = STAR_COLORS[Math.floor(R() * STAR_COLORS.length)];
    const sp = sprite(col, s, big, dpr);
    const bright = big || q < 0.14;
    const px = Math.round(x * w * dpr);
    const py = Math.round(y * h * dpr);
    const half = (sp.width - 1) / 2;
    const noise = new Float32Array(61);
    for (let j = 0; j < noise.length; j++) noise[j] = R() * 2 - 1;
    out.push({
      x: px,
      y: py,
      ox: px - half,
      oy: py - half,
      n: sp.width,
      sprite: sp,
      tints: big ? [sprite('205 222 255', s, true, dpr), sprite('255 214 186', s, true, dpr)] : null,
      base: big ? 0.8 : bright ? 0.6 + R() * 0.2 : 0.32 + R() * 0.3,
      // lower in the sky, more air in the way: more flicker
      amp: (bright ? 0.32 : 0.22) * (0.65 + 0.7 * y),
      // quick, uneven flicker (changes 1.5 to 4 times a second) over a slow swell (every 4 to 12 s)
      rate: 1.5 + R() * 2.5,
      slow: 0.08 + R() * 0.17,
      noise,
    });
  }
  return out;
}

/** Now and then a shooting star crosses the upper sky; most are faint and quick, a few are bright. */
function useShootingStars(on: boolean, w: number, h: number) {
  const [shots, setShots] = useState<{ id: number; style: CSSProperties }[]>([]);
  useEffect(() => {
    if (!on) return;
    let timer = 0;
    let id = 0;
    const R = Math.random;
    const fire = () => {
      const bright = R() < 0.3;
      const len = bright ? 200 + R() * 180 : 110 + R() * 140;
      const angle = 18 + R() * 30; // degrees below the horizon, heading right or left
      const left = R() < 0.5;
      const dur = bright ? 1 + R() * 0.6 : 0.6 + R() * 0.5;
      const shot = {
        id: ++id,
        style: {
          left: `${(left ? 0.35 + R() * 0.6 : 0.05 + R() * 0.6) * w}px`,
          top: `${(0.06 + R() * 0.4) * h}px`,
          '--len': `${len.toFixed(0)}px`,
          '--a': `${left ? 180 - angle : angle}deg`,
          '--dur': `${dur.toFixed(2)}s`,
          '--o': bright ? '1' : (0.45 + R() * 0.3).toFixed(2),
        } as CSSProperties,
      };
      setShots((s) => [...s.slice(-2), shot]);
      window.setTimeout(() => setShots((s) => s.filter((x) => x.id !== shot.id)), dur * 1000 + 200);
      timer = window.setTimeout(fire, 6000 + R() * 13000);
    };
    timer = window.setTimeout(fire, 2500 + R() * 3000);
    return () => window.clearTimeout(timer);
  }, [on, w, h]);
  return on ? shots : [];
}

/**
 * Every minute or two a satellite: a faint, steady point that drifts across in half a minute or so.
 * Some slip into the Earth's shadow and fade out partway, like real ones do.
 */
function useSatellite(on: boolean, w: number, h: number) {
  const [sat, setSat] = useState<{ id: number; dim: boolean; style: CSSProperties } | null>(null);
  useEffect(() => {
    if (!on) return;
    let timer = 0;
    let id = 0;
    const R = Math.random;
    const fire = () => {
      // in from the left or right edge (or the top), across the upper sky, nearly level or gently sloping
      const fromLeft = R() < 0.5;
      const ang = ((R() * 2 - 1) * 28 * Math.PI) / 180;
      const fromTop = R() < 0.25;
      const x0 = fromTop ? (0.15 + R() * 0.7) * w : fromLeft ? -10 : w + 10;
      const y0 = fromTop ? -10 : (0.05 + R() * 0.5) * h;
      let dx = Math.cos(ang) * (fromLeft ? 1 : -1);
      let dy = fromTop ? Math.abs(Math.cos(ang)) * 0.7 : Math.sin(ang);
      if (fromTop) dx = Math.sin(ang) * 1.4;
      const k = Math.hypot(dx, dy);
      const dist = Math.hypot(w, h) * 0.9;
      const speed = 32 + R() * 26; // px a second
      const dur = dist / speed;
      setSat({
        id: ++id,
        dim: R() < 0.35,
        style: {
          left: `${x0.toFixed(0)}px`,
          top: `${y0.toFixed(0)}px`,
          '--dx': `${((dx / k) * dist).toFixed(0)}px`,
          '--dy': `${((dy / k) * dist).toFixed(0)}px`,
          '--dur': `${dur.toFixed(1)}s`,
          '--o': (0.5 + R() * 0.3).toFixed(2),
        } as CSSProperties,
      });
      timer = window.setTimeout(() => {
        setSat(null);
        timer = window.setTimeout(fire, 50000 + R() * 80000);
      }, dur * 1000 + 300);
    };
    timer = window.setTimeout(fire, 20000 + R() * 25000);
    return () => {
      window.clearTimeout(timer);
      setSat(null);
    };
  }, [on, w, h]);
  return on ? sat : null;
}

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

function useHidden() {
  const [h, setH] = useState(() => document.visibilityState === 'hidden');
  useEffect(() => {
    const on = () => setH(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return h;
}

/** Is another window in front of this one? */
function useBlurred() {
  const [b, setB] = useState(() => !document.hasFocus());
  useEffect(() => {
    const on = () => setB(!document.hasFocus());
    window.addEventListener('focus', on);
    window.addEventListener('blur', on);
    return () => {
      window.removeEventListener('focus', on);
      window.removeEventListener('blur', on);
    };
  }, []);
  return b;
}
