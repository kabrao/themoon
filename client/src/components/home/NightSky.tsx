import { useEffect, useRef } from 'react';
import { paintNightSky } from '../../lib/sky';

// the last sky painted, so coming back to home doesn't paint it again
let cache: { key: string; canvas: HTMLCanvasElement } | null = null;

/**
 * Cinematic night's sky behind home: a still, photo-like night with a faint Milky Way, fine stars
 * and moonlight spilling from tonight's moon (wherever the moon by the greeting is). It's painted
 * once for the window's size (a moment after the page shows) and again only when the size changes.
 * The film grain on top is the app's own (#root::after).
 */
export function NightSky({ className, clear = 52 }: { className?: string; clear?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    let timer = 0;
    const paint = () => {
      const r = cv.getBoundingClientRect();
      const W = Math.round(r.width);
      const H = Math.round(r.height);
      if (W < 2 || H < 2) return;
      const moon = cv.parentElement?.querySelector('.moon-emblem')?.getBoundingClientRect();
      const mx = moon ? Math.round(moon.left - r.left + moon.width / 2) : Math.round(W * 0.08);
      const my = moon ? Math.round(moon.top - r.top + moon.height / 2) : Math.round(H * 0.14);
      const key = `${W}x${H}:${mx},${my}:${clear}`;
      if (cache?.key !== key) {
        const c = document.createElement('canvas');
        paintNightSky(c, W, H, mx, my, clear);
        cache = { key, canvas: c };
      }
      cv.width = cache.canvas.width;
      cv.height = cache.canvas.height;
      cv.getContext('2d')?.drawImage(cache.canvas, 0, 0);
      cv.dataset.ready = '';
    };
    const later = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => requestAnimationFrame(paint), ms);
    };
    later(cache ? 0 : 30);
    const ro = new ResizeObserver(() => later(220));
    ro.observe(cv);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [clear]);
  return <canvas ref={ref} className={className} aria-hidden />;
}
