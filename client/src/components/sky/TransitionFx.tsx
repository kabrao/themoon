import { useEffect, useRef, type CSSProperties } from 'react';
import { moonImage, rng } from '../../lib/sky';
import { usePrefs } from '../../lib/prefs';
import { useSkyMove, type SkyMove } from '../../lib/skyRouter';
import { STAR_COLORS } from './LiveSky';

/**
 * The light that plays over a transition, on top of everything for well under a second: Warp's
 * star trails, Landing's planet, Telescope's lens, Moonlight's glowing edge. It's its own layer in
 * the transition (view-transition-name: sky-fx), so it animates live while the screens swap
 * underneath (the screens' half is CSS: html[data-vt] in styles.css). It's in place from the start
 * and its light plays once the screens start to move (`on`).
 */
export function TransitionFx() {
  const move = useSkyMove((s) => s.move);
  const go = useSkyMove((s) => s.go);
  const style = usePrefs((p) => p.transition);
  // Landing's moon is painted ahead of time, when the browser has nothing else to do
  useEffect(() => {
    if (style !== 'landing' || landingMoon) return;
    const idle = (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 400));
    idle(() => {
      landingMoon = moonImage(448, 0.42);
    });
  }, [style]);
  if (!move || move.style === 'drift') return null;
  const on = go === move.id;
  switch (move.style) {
    case 'warp':
      return <Warp key={move.id} move={move} on={on} />;
    case 'landing':
      return <Landing key={move.id} move={move} on={on} />;
    case 'telescope':
      return <Telescope key={move.id} move={move} on={on} />;
    default:
      return <MoonRing key={move.id} move={move} on={on} />;
  }
}

// the page's animation clock, the same one the CSS half runs on
const clock = () => Number(document.timeline?.currentTime ?? performance.now());
const far = (m: SkyMove) => Math.hypot(Math.max(m.x, innerWidth - m.x), Math.max(m.y, innerHeight - m.y));

function MoonRing({ move, on }: { move: SkyMove; on: boolean }) {
  const r = far(move);
  return (
    <div className={on ? 'vt-fx is-on' : 'vt-fx'} aria-hidden>
      <span className="vt-ring" style={{ left: move.x - r, top: move.y - r, width: r * 2, height: r * 2 }} />
      <span className="vt-spark" style={{ left: move.x, top: move.y }} />
    </div>
  );
}

/**
 * Warp: a jump to light speed. Stars in 3D rush toward you from a point near where you clicked;
 * each is drawn as a trail from where it was to where it is, thicker and brighter the closer it
 * gets, with a blue edge and a soft glow. The sky darkens at the edges like a tunnel, flashes at
 * the top speed, and the trails shrink back to stars as you arrive.
 */
const WARP_MS = 640;
function Warp({ move, on }: { move: SkyMove; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!on) return;
    const cv = ref.current;
    const c = cv?.getContext('2d');
    if (!cv || !c) return;
    const W = (cv.width = innerWidth);
    const H = (cv.height = innerHeight);
    const vx = W / 2 + (move.x - W / 2) * 0.35;
    const vy = H / 2 + (move.y - H / 2) * 0.35;
    const F = Math.max(W, H) * 0.5;
    const R = rng(move.id * 131 + 7);
    const N = Math.round(Math.min(380, (W * H) / 4500));
    const stars = Array.from({ length: N }, () => {
      // spread over a disc so the middle stays open (the place you're heading for)
      const a = R() * Math.PI * 2;
      const d = 0.12 + Math.pow(R(), 0.7) * 1.6;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, z: 0.25 + R() * 1.6, c: STAR_COLORS[Math.floor(R() * STAR_COLORS.length)].replace(/ /g, ',') };
    });
    // how fast we're going: a steep rise to light speed by 40%, then a long glide down
    const speed = (t: number) => (t < 0.4 ? Math.pow(t / 0.4, 2.2) : Math.pow(1 - (t - 0.4) / 0.6, 1.6));
    const start = clock();
    let prev = start;
    let raf = 0;
    const frame = () => {
      const now = clock();
      const t = Math.min(1, (now - start) / WARP_MS);
      const dt = Math.min(48, now - prev) / 1000;
      prev = now;
      const v = speed(t);
      c.clearRect(0, 0, W, H);
      // the tunnel: the edges darken as you speed up
      const tun = c.createRadialGradient(vx, vy, Math.min(W, H) * 0.12, vx, vy, Math.hypot(W, H) * 0.62);
      tun.addColorStop(0, 'rgba(2,3,10,0)');
      tun.addColorStop(1, `rgba(2,3,10,${(0.55 * v).toFixed(3)})`);
      c.fillStyle = tun;
      c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'lighter';
      c.lineCap = 'round';
      const trail = 0.04 + 0.5 * v; // how far back each trail reaches, in depth
      for (const s of stars) {
        s.z -= dt * (0.25 + 4.2 * v);
        if (s.z < 0.06) s.z += 1.7;
        const z0 = s.z + trail;
        const hx = vx + (s.x / s.z) * F;
        const hy = vy + (s.y / s.z) * F;
        if (hx < -60 || hy < -60 || hx > W + 60 || hy > H + 60) continue;
        const tx = vx + (s.x / z0) * F;
        const ty = vy + (s.y / z0) * F;
        const near = Math.min(1, 0.35 / s.z);
        const a = Math.min(1, 0.25 + near) * (0.35 + 0.65 * Math.min(1, v * 2.2));
        const w = 0.5 + near * 2.4;
        // a wide, faint glow, then the bright core with a blue tail
        const g = c.createLinearGradient(tx, ty, hx, hy);
        g.addColorStop(0, 'rgba(110,140,255,0)');
        g.addColorStop(0.7, `rgba(150,175,255,${(a * 0.5).toFixed(3)})`);
        g.addColorStop(1, `rgba(${s.c},${a.toFixed(3)})`);
        c.strokeStyle = g;
        c.lineWidth = w * 3.2;
        c.globalAlpha = 0.22;
        c.beginPath();
        c.moveTo(tx, ty);
        c.lineTo(hx, hy);
        c.stroke();
        c.globalAlpha = 1;
        c.lineWidth = w;
        c.stroke();
      }
      // the flash at light speed: a bloom from the heading and a brief lift of the whole screen
      const fl = Math.max(0, 1 - Math.abs(t - 0.42) / 0.2);
      if (fl > 0) {
        const b = c.createRadialGradient(vx, vy, 0, vx, vy, Math.hypot(W, H) * 0.45);
        b.addColorStop(0, `rgba(235,240,255,${(0.55 * fl).toFixed(3)})`);
        b.addColorStop(0.35, `rgba(170,190,255,${(0.18 * fl).toFixed(3)})`);
        b.addColorStop(1, 'rgba(170,190,255,0)');
        c.fillStyle = b;
        c.fillRect(0, 0, W, H);
      }
      c.globalCompositeOperation = 'source-over';
      if (t < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [move, on]);
  return (
    <div className="vt-fx" aria-hidden>
      <canvas ref={ref} className="vt-canvas" />
    </div>
  );
}

let landingMoon: string | null = null;

/**
 * Landing: you dive into what you clicked. The old screen rushes toward it, and the thing itself
 * swells into the moon (the same painted moon as by the greeting, with its seas and craters) until
 * it fills the screen; you pass through its glow and the new place settles in under you.
 */
function Landing({ move, on }: { move: SkyMove; on: boolean }) {
  const box = move.rect ?? { l: move.x - 40, t: move.y - 24, w: 80, h: 48 };
  const cx = box.l + box.w / 2;
  const cy = box.t + box.h / 2;
  const d0 = Math.max(56, Math.min(box.w, 220), box.h);
  const cover = (Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy)) * 1.35) / d0;
  return (
    <div className={on ? 'vt-fx is-on' : 'vt-fx'} aria-hidden>
      <span
        className="vt-planet"
        style={{ left: cx - d0 / 2, top: cy - d0 / 2, width: d0, height: d0, '--cover': cover.toFixed(2), ...(landingMoon ? { backgroundImage: `url(${landingMoon})` } : null) } as CSSProperties}
      />
      <span className="vt-air" style={{ '--cx': `${cx}px`, '--cy': `${cy}px` } as CSSProperties} />
    </div>
  );
}

/**
 * Telescope: the view narrows to a round lens over what you clicked, magnifies it, then the new
 * place comes into focus as the lens opens back up. The lens has a fine glass edge with a hint of
 * colour fringing and a soft glint.
 */
function Telescope({ on }: { move: SkyMove; on: boolean }) {
  return (
    <div className={on ? 'vt-fx is-on' : 'vt-fx'} aria-hidden>
      <span className="vt-scope" />
      <span className="vt-lens" />
    </div>
  );
}
