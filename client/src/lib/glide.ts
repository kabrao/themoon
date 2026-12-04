import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/**
 * A selection highlight that slides from the old item to the new one instead of jumping.
 * Mark items with data-glide="<key>" inside the container; pass the key of the active one.
 * Returns the style for an absolutely positioned pill (or null when nothing is active).
 */
export function useGlide(container: RefObject<HTMLElement | null>, activeKey: string | null): CSSProperties | null {
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const measure = () => {
      const el = activeKey ? root.querySelector<HTMLElement>(`[data-glide="${CSS.escape(activeKey)}"]`) : null;
      if (!el || el.offsetParent === null) {
        setBox(null);
        placed.current = false;
        return;
      }
      const r = el.getBoundingClientRect();
      const c = root.getBoundingClientRect();
      const next = { x: r.left - c.left + root.scrollLeft, y: r.top - c.top + root.scrollTop, w: r.width, h: r.height };
      setBox((b) => (b && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    for (const child of Array.from(root.children)) ro.observe(child);
    const mo = new MutationObserver(measure);
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [container, activeKey]);

  if (!box) return null;
  // The first time it shows up it appears in place; after that it glides.
  const animate = placed.current;
  placed.current = true;
  return {
    position: 'absolute',
    left: 0,
    top: 0,
    width: box.w,
    height: box.h,
    transform: `translate(${box.x}px, ${box.y}px)`,
    transition: animate ? 'transform 0.38s var(--ease-glide), width 0.38s var(--ease-glide), height 0.38s var(--ease-glide)' : 'none',
    pointerEvents: 'none',
  };
}
