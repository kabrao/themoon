import { useLayoutEffect, useRef } from 'react';

/**
 * Smoothly moves list rows to their new place when the order changes (FLIP: first, last,
 * invert, play). Mark each row with data-flip="<key>". Pass the keys in their current order.
 */
export function useFlip(container: React.RefObject<HTMLElement | null>, order: string[]) {
  const last = useRef(new Map<string, number>());
  const sig = order.join('|');
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map<string, number>();
    el.querySelectorAll<HTMLElement>('[data-flip]').forEach((row) => {
      const key = row.dataset.flip!;
      const top = row.offsetTop;
      next.set(key, top);
      const before = last.current.get(key);
      if (before === undefined || before === top || reduce) return;
      row.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], {
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    });
    last.current = next;
  }, [container, sig]);
}
