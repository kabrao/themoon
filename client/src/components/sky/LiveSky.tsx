import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { paintNightSky, rng } from '../../lib/sky';
import { usePrefs } from '../../lib/prefs';
import { useSkyMove, type SkyMove } from '../../lib/skyRouter';
import { useVoice } from '../../voice/voice';

/**
 * Cinematic night's sky, behind the whole app (home and every chat), like a live wallpaper:
 * - the painted night (Milky Way, fine stars, moonlight) drifts and turns very slowly,
 * - the brighter stars twinkle, the Milky Way's core breathes, and now and then a shooting star,
 * - it leans a little toward your mouse (the stars more than the far sky, so it has depth),
 * - it tilts down when you go into a chat and up when you come home, and takes part in the
 *   transitions (lib/skyRouter.tsx).
 *
 * All of the motion is CSS transforms and opacity, which the GPU does on its own, so it costs
 * almost no CPU. It holds still (still picture, nothing animating) when "Live sky" is off in
 * settings, while you share your screen (so the encoder isn't sent a moving sky), with reduced
 * motion, and when the window is hidden.
 */
export function LiveSky() {
  const theme = usePrefs((p) => p.theme);
  if (theme !== 'night') return null;
  return <Sky />;
}

// the painted sky, kept between visits so it isn't painted twice for the same size
let painted: { key: string; canvas: HTMLCanvasElement } | null = null;
const OVER = 0.07; // the painted sky is this much bigger on each side, so drifting never shows an edge

function Sky() {
  const live = usePrefs((p) => p.liveSky);
  const sharing = useVoice((s) => s.screen);
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const hidden = useHidden();
  const still = !live || sharing || reduced || hidden;
  const place = useSkyMove((s) => s.place);
  const move = useSkyMove((s) => s.move);

  const root = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  // paint the night for this window size (a moment after it settles)
  useEffect(() => {
    const el = root.current;
    const cv = base.current;
    if (!el || !cv) return;
    let timer = 0;
    const paint = () => {
      const W = Math.round(el.clientWidth * (1 + OVER * 2));
      const H = Math.round(el.clientHeight * (1 + OVER * 2));
      if (W < 2 || H < 2) return;
      // moonlight comes from tonight's moon by the greeting (or where it sits on home)
      const ox = el.clientWidth * OVER;
      const oy = el.clientHeight * OVER;
      const moon = document.querySelector('.moon-emblem')?.getBoundingClientRect();
      const mx = Math.round(ox + (moon ? moon.left + moon.width / 2 : Math.min(150, el.clientWidth * 0.09)));
      const my = Math.round(oy + (moon ? moon.top + moon.height / 2 : 190));
      const key = `${W}x${H}:${devicePixelRatio}`;
      if (painted?.key !== key) {
        const c = document.createElement('canvas');
        paintNightSky(c, W, H, mx, my, 0);
        painted = { key, canvas: c };
      }
      cv.width = painted.canvas.width;
      cv.height = painted.canvas.height;
      cv.getContext('2d')?.drawImage(painted.canvas, 0, 0);
      cv.dataset.ready = '';
      setSize({ w: el.clientWidth, h: el.clientHeight });
    };
    const later = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => requestAnimationFrame(paint), ms);
    };
    later(painted ? 0 : 40);
    const ro = new ResizeObserver(() => later(260));
    ro.observe(el);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // lean toward the mouse (not on touch screens, and not when still)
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
          const far = el.querySelector<HTMLElement>('.ls-base');
          const near = el.querySelector<HTMLElement>('.ls-stars');
          if (far) far.style.transform = `translate3d(${(px * -6).toFixed(1)}px, ${(py * -4).toFixed(1)}px, 0)`;
          if (near) near.style.transform = `translate3d(${(px * -16).toFixed(1)}px, ${(py * -11).toFixed(1)}px, 0)`;
        });
    };
    window.addEventListener('pointermove', on, { passive: true });
    return () => {
      window.removeEventListener('pointermove', on);
      cancelAnimationFrame(raf);
    };
  }, [still]);

  // Drift turns the sky sideways a little each move (and back the other way near the edge)
  const [pan, setPan] = useState(0);
  useEffect(() => {
    if (move?.style !== 'drift' || move.kind !== 'across') return;
    setPan((p) => {
      const next = p - move.dir * 3;
      return Math.abs(next) > 3.6 ? p + move.dir * 3 : next;
    });
  }, [move]);

  const shots = useShootingStars(!still && size.w > 0, size.w, size.h);

  const style = { '--pan-x': `${pan}%`, '--pan-y': place === 'home' ? '0%' : '-2.4%' } as CSSProperties;
  return (
    <div ref={root} className="live-sky" data-still={still ? '' : undefined} data-warp={move?.style === 'warp' ? move.id % 2 : undefined} style={style} aria-hidden>
      <div className="ls-pan">
        <div className="ls-zoom">
          <div className="ls-drift">
            <canvas ref={base} className="ls-base" />
            <span className="ls-glow" />
            <span className="ls-glow ls-glow-2" />
            <Twinkles w={size.w} h={size.h} still={still} />
          </div>
        </div>
      </div>
      <div className="ls-shoot">
        {shots.map((s) => (
          <i key={s.id} className="ls-meteor" style={s.style} />
        ))}
      </div>
      <span className="ls-horizon" />
    </div>
  );
}

const STAR_COLORS = ['255 246 232', '222 232 255', '255 228 205', '236 242 255', '200 215 255', '255 236 214'];

/**
 * The brighter stars that twinkle: a fixed scatter for this size, thicker along the Milky Way.
 * One canvas, about 15 times a second, and each frame only touches the little square around each
 * star (no clearing the whole screen), so it's a fraction of a millisecond of work. (170 separate
 * CSS animations cost the page far more: the browser restyles every one of them every frame.)
 */
function Twinkles({ w, h, still }: { w: number; h: number; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const c = cv?.getContext('2d');
    if (!cv || !c || !w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const stars = scatter(w, h, dpr);
    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      for (const st of stars) {
        const k = still ? 0.6 : 0.5 + 0.5 * Math.sin(now / st.period + st.phase);
        const a = st.lo + (1 - st.lo) * k;
        const sc = 0.72 + 0.28 * k;
        const half = st.half;
        c.clearRect(st.x - half, st.y - half, half * 2, half * 2);
        c.globalAlpha = a;
        const d = st.sprite.width * sc;
        c.drawImage(st.sprite, st.x - d / 2, st.y - d / 2, d, d);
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
  }, [w, h, still]);
  return (
    <div className="ls-stars">
      <canvas ref={ref} className="ls-stars-cv" />
    </div>
  );
}

const sprites = new Map<string, HTMLCanvasElement>();
/** One star, drawn once: a soft glow, the bright point, and for the brightest the cross of a camera lens. */
function sprite(col: string, s: number, big: boolean, dpr: number) {
  const key = `${col}:${s.toFixed(1)}:${big}:${dpr}`;
  let cv = sprites.get(key);
  if (cv) return cv;
  const size = Math.ceil((big ? s * 10 : s * 6) * dpr);
  cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  const m = size / 2;
  const rgb = col.replace(/ /g, ',');
  const g = c.createRadialGradient(m, m, 0, m, m, s * 2.6 * dpr);
  g.addColorStop(0, `rgba(${rgb},0.55)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  if (big) {
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
    ]) {
      const lg = c.createLinearGradient(m - dx * m, m - dy * m, m + dx * m, m + dy * m);
      lg.addColorStop(0, `rgba(${rgb},0)`);
      lg.addColorStop(0.5, `rgba(${rgb},0.6)`);
      lg.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = lg;
      if (dx) c.fillRect(0, m - 0.5 * dpr, size, dpr);
      else c.fillRect(m - 0.5 * dpr, 0, dpr, size);
    }
  }
  c.fillStyle = `rgb(${rgb})`;
  c.beginPath();
  c.arc(m, m, (s / 2) * dpr, 0, 7);
  c.fill();
  sprites.set(key, cv);
  return cv;
}

function scatter(w: number, h: number, dpr: number) {
  const R = rng(73);
  const n = Math.round(Math.min(170, Math.max(60, (w * h) / 15000)));
  const out: { x: number; y: number; half: number; lo: number; period: number; phase: number; sprite: HTMLCanvasElement }[] = [];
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
    const big = q < 0.06;
    const s = big ? 2.2 + R() * 1.1 : q < 0.3 ? 1.5 + R() * 0.6 : 1 + R() * 0.5;
    const sp = sprite(STAR_COLORS[Math.floor(R() * STAR_COLORS.length)], s, big, dpr);
    out.push({
      x: x * w * dpr,
      y: y * h * dpr,
      half: sp.width / 2 + 1,
      lo: big ? 0.45 : 0.12 + R() * 0.3,
      // a full twinkle every 5 to 16 seconds
      period: (800 + R() * 1800) / 1,
      phase: R() * Math.PI * 2,
      sprite: sp,
    });
  }
  return out;
}

/** Now and then a shooting star crosses the upper sky. */
function useShootingStars(on: boolean, w: number, h: number) {
  const [shots, setShots] = useState<{ id: number; style: CSSProperties }[]>([]);
  useEffect(() => {
    if (!on) return;
    let timer = 0;
    let id = 0;
    const R = Math.random;
    const fire = () => {
      const len = 160 + R() * 200;
      const angle = 18 + R() * 30; // degrees below the horizon, heading right or left
      const left = R() < 0.5;
      const dur = 0.9 + R() * 0.7;
      const shot = {
        id: ++id,
        style: {
          left: `${(left ? 0.35 + R() * 0.6 : 0.05 + R() * 0.6) * w}px`,
          top: `${(0.06 + R() * 0.4) * h}px`,
          '--len': `${len.toFixed(0)}px`,
          '--a': `${left ? 180 - angle : angle}deg`,
          '--dur': `${dur.toFixed(2)}s`,
        } as CSSProperties,
      };
      setShots((s) => [...s.slice(-2), shot]);
      window.setTimeout(() => setShots((s) => s.filter((x) => x.id !== shot.id)), dur * 1000 + 200);
      timer = window.setTimeout(fire, 9000 + R() * 20000);
    };
    timer = window.setTimeout(fire, 2500 + R() * 3000);
    return () => window.clearTimeout(timer);
  }, [on, w, h]);
  return on ? shots : [];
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

/**
 * The light that plays over a transition, on top of everything for half a second: Warp's
 * streaks of starlight, Moonlight's glowing edge. It's its own layer in the transition
 * (view-transition-name: sky-fx), so it animates live while the screens swap.
 */
export function TransitionFx() {
  const move = useSkyMove((s) => s.move);
  const go = useSkyMove((s) => s.go);
  if (!move || move.style === 'drift') return null;
  // it's in place (and captured as its own layer) from the start; its light plays once the screens start to swap
  const on = go === move.id;
  return move.style === 'warp' ? <WarpStreaks key={move.id} move={move} on={on} /> : <MoonRing key={move.id} move={move} on={on} />;
}

function MoonRing({ move, on }: { move: SkyMove; on: boolean }) {
  const r = Math.hypot(Math.max(move.x, innerWidth - move.x), Math.max(move.y, innerHeight - move.y));
  return (
    <div className={on ? 'vt-fx is-on' : 'vt-fx'} aria-hidden>
      <span className="vt-ring" style={{ left: move.x - r, top: move.y - r, width: r * 2, height: r * 2 }} />
      <span className="vt-spark" style={{ left: move.x, top: move.y }} />
    </div>
  );
}

function WarpStreaks({ move, on }: { move: SkyMove; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!on) return;
    const cv = ref.current;
    const c = cv?.getContext('2d');
    if (!cv || !c) return;
    const W = (cv.width = innerWidth);
    const H = (cv.height = innerHeight);
    // the vanishing point leans toward where you clicked
    const vx = W / 2 + (move.x - W / 2) * 0.45;
    const vy = H / 2 + (move.y - H / 2) * 0.45;
    const far = Math.hypot(W, H);
    const R = rng(move.id * 97 + 11);
    const lines = Array.from({ length: 150 }, () => ({
      a: R() * Math.PI * 2,
      r: 30 + R() * far * 0.5,
      v: 0.6 + R() * 1.1,
      w: 0.6 + R() * 1.4,
      c: STAR_COLORS[Math.floor(R() * STAR_COLORS.length)].replace(/ /g, ','),
    }));
    // on the page's animation clock, so it stays in step with the CSS half of the transition
    const clock = () => Number(document.timeline?.currentTime ?? performance.now());
    const start = clock();
    const dur = 560;
    let raf = 0;
    const frame = () => {
      const t = Math.min(1, (clock() - start) / dur);
      c.clearRect(0, 0, W, H);
      // rushing in fast, then easing out; brightest a third of the way through
      const k = 1 - Math.pow(1 - t, 3);
      const glow = Math.sin(Math.min(1, t * 1.25) * Math.PI);
      c.lineCap = 'round';
      for (const l of lines) {
        const r0 = l.r * (1 + k * 1.6 * l.v);
        const r1 = r0 + (40 + 520 * glow) * l.v * (0.4 + l.r / far);
        const cos = Math.cos(l.a);
        const sin = Math.sin(l.a);
        const g = c.createLinearGradient(vx + cos * r0, vy + sin * r0, vx + cos * r1, vy + sin * r1);
        g.addColorStop(0, `rgba(${l.c},0)`);
        g.addColorStop(1, `rgba(${l.c},${(0.75 * glow).toFixed(3)})`);
        c.strokeStyle = g;
        c.lineWidth = l.w;
        c.beginPath();
        c.moveTo(vx + cos * r0, vy + sin * r0);
        c.lineTo(vx + cos * r1, vy + sin * r1);
        c.stroke();
      }
      // a soft flash at the vanishing point
      const fl = c.createRadialGradient(vx, vy, 0, vx, vy, far * 0.35);
      fl.addColorStop(0, `rgba(225,232,255,${(0.16 * glow).toFixed(3)})`);
      fl.addColorStop(1, 'rgba(225,232,255,0)');
      c.fillStyle = fl;
      c.fillRect(0, 0, W, H);
      if (t < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [move, on]);
  return (
    <div className="vt-fx" aria-hidden>
      <canvas ref={ref} className="vt-warp" />
    </div>
  );
}
