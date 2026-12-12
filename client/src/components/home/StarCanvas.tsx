import { useEffect, useRef } from 'react';

type Star = { x: number; y: number; r: number; a: number; tw: number; ph: number; layer: number; warm: number };
type Streak = { x: number; y: number; vx: number; vy: number; born: number; life: number };

// How far each layer drifts with the mouse, in px. Far stars barely move, near ones move more.
const DEPTH = [3, 9, 18];

/**
 * The night sky behind Home: three layers of stars that twinkle slowly and drift a little with
 * the mouse, and once in a while a shooting star. With reduced motion it's drawn once and stays
 * still. It stops drawing while the tab is hidden.
 */
export function StarCanvas({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let stars: Star[] = [];
    let streak: Streak | null = null;
    let nextStreak = performance.now() + 9000 + Math.random() * 14000;
    let raf = 0;
    let last = 0;
    // parallax: where the mouse is (-1..1), and where the sky has eased to
    const target = { x: 0, y: 0 };
    const at = { x: 0, y: 0 };

    // a steady sky for the same window size, so a resize doesn't reshuffle everything
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      seed = 7;
      const count = Math.min(620, Math.round((w * h) / 2600));
      stars = [];
      for (let i = 0; i < count; i++) {
        const roll = rand();
        const layer = roll < 0.68 ? 0 : roll < 0.93 ? 1 : 2;
        // fewer stars low in the sky, where the dock and the glow sit
        const y = Math.pow(rand(), 1.25) * h;
        stars.push({
          x: rand() * (w + 40) - 20,
          y,
          r: layer === 0 ? 0.45 + rand() * 0.35 : layer === 1 ? 0.75 + rand() * 0.4 : 1.15 + rand() * 0.55,
          a: layer === 0 ? 0.25 + rand() * 0.3 : layer === 1 ? 0.45 + rand() * 0.3 : 0.65 + rand() * 0.3,
          tw: 0.25 + rand() * 0.9,
          ph: rand() * Math.PI * 2,
          layer,
          warm: rand(),
        });
      }
    };

    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      at.x += (target.x - at.x) * 0.06;
      at.y += (target.y - at.y) * 0.06;
      const sec = t / 1000;
      for (const s of stars) {
        const d = DEPTH[s.layer];
        const x = s.x - at.x * d;
        const y = s.y - at.y * d;
        const twinkle = still ? 1 : 0.62 + 0.38 * Math.sin(sec * s.tw + s.ph);
        const alpha = s.a * twinkle;
        // most stars are cool white, a few are warm, a few are blue
        ctx.fillStyle = s.warm > 0.9 ? `rgba(255,226,180,${alpha})` : s.warm < 0.12 ? `rgba(180,200,255,${alpha})` : `rgba(236,236,250,${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
        // the brightest near stars get a soft cross of light
        if (s.layer === 2 && s.r > 1.5) {
          ctx.globalAlpha = alpha * 0.35;
          ctx.fillRect(x - s.r * 3.2, y - 0.35, s.r * 6.4, 0.7);
          ctx.fillRect(x - 0.35, y - s.r * 3.2, 0.7, s.r * 6.4);
          ctx.globalAlpha = 1;
        }
      }
      if (streak) {
        const age = (t - streak.born) / streak.life;
        if (age >= 1) streak = null;
        else {
          const x = streak.x + streak.vx * age;
          const y = streak.y + streak.vy * age;
          const tail = 0.22;
          const fade = Math.sin(age * Math.PI);
          const g = ctx.createLinearGradient(x, y, x - streak.vx * tail, y - streak.vy * tail);
          g.addColorStop(0, `rgba(255,250,235,${0.9 * fade})`);
          g.addColorStop(1, 'rgba(255,250,235,0)');
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - streak.vx * tail, y - streak.vy * tail);
          ctx.stroke();
        }
      }
    };

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      // 30 frames a second is plenty for slow twinkling, and half the work
      if (t - last < 32) return;
      last = t;
      if (!streak && t > nextStreak) {
        const fromLeft = Math.random() < 0.5;
        const len = Math.min(w, 900) * (0.35 + Math.random() * 0.25);
        streak = {
          x: fromLeft ? w * (0.1 + Math.random() * 0.4) : w * (0.5 + Math.random() * 0.4),
          y: h * (0.04 + Math.random() * 0.3),
          vx: fromLeft ? len : -len,
          vy: len * (0.32 + Math.random() * 0.2),
          born: t,
          life: 750 + Math.random() * 450,
        };
        nextStreak = t + 20000 + Math.random() * 22000;
      }
      draw(t);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (still) draw(0);
      else raf = requestAnimationFrame(loop);
    };

    build();
    start();

    const ro = new ResizeObserver(() => {
      build();
      if (still) draw(0);
    });
    ro.observe(canvas);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      target.x = (e.clientX / window.innerWidth) * 2 - 1;
      target.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else start();
    };
    if (!still) {
      window.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('visibilitychange', onVis);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden />;
}
