import { getPrefs } from './prefs';

/**
 * Boss-fight typing, only when Moving between places is set to Impact (Cinematic night, no reduced
 * motion): every key gives the message box a tiny rumble and a little heat (a glow that grows the
 * faster you type and cools when you stop), and sending hits: the box punches, a shockwave runs out
 * from it and the chat shakes once and settles. It touches only transforms and one shadow, so it
 * costs nothing while you're not typing. Styles: .boss-hot and .boss-ring in styles.css.
 */
let heat = 0;
let lastKey = 0;
let cool: ReturnType<typeof setTimeout> | undefined;

function on() {
  const p = getPrefs();
  return p.transition === 'impact' && p.theme !== 'simple' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function rumble(box: HTMLElement) {
  const now = performance.now();
  // heat cools by half every 0.6 s without a key
  heat = Math.min(20, heat * Math.pow(0.5, (now - lastKey) / 600) + 1);
  lastKey = now;
  const a = 0.6 + heat * 0.09;
  const x = (Math.random() * 2 - 1) * a;
  const y = (Math.random() * 2 - 1) * a * 0.6;
  box.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 90, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  box.classList.add('boss-hot');
  box.style.setProperty('--heat', heat.toFixed(1));
  clearTimeout(cool);
  cool = setTimeout(() => {
    box.style.setProperty('--heat', '0');
    heat = 0;
  }, 700);
}

function hit(box: HTMLElement) {
  const r = box.getBoundingClientRect();
  const power = 1 + Math.min(heat, 20) / 20;
  box.animate(
    [{ transform: 'scale(1)' }, { transform: `scale(${1 + 0.035 * power})`, offset: 0.18 }, { transform: 'scale(0.985)', offset: 0.45 }, { transform: 'scale(1)' }],
    { duration: 380, easing: 'ease-out' },
  );
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const R = Math.max(r.width * 0.75, 260) * power;
  const ring = document.createElement('div');
  ring.className = 'boss-ring';
  ring.setAttribute('aria-hidden', 'true');
  ring.style.cssText = `left:${cx - R}px;top:${cy - R}px;width:${R * 2}px;height:${R * 2}px`;
  document.body.appendChild(ring);
  ring
    .animate([{ transform: 'scale(0.1)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 520, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)' })
    .finished.finally(() => ring.remove());
  const main = box.closest('main') ?? document.querySelector('main');
  const s = 4 * power;
  main?.animate(
    [
      { transform: 'none' },
      { transform: `translate(${-s}px, ${s * 0.5}px)`, offset: 0.12 },
      { transform: `translate(${s * 0.7}px, ${-s * 0.4}px)`, offset: 0.3 },
      { transform: `translate(${-s * 0.4}px, ${s * 0.2}px)`, offset: 0.5 },
      { transform: `translate(${s * 0.2}px, 0)`, offset: 0.72 },
      { transform: 'none' },
    ],
    { duration: 420, easing: 'linear' },
  );
  heat = 0;
  box.style.setProperty('--heat', '0');
}

if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || !on()) return;
      const t = e.target as HTMLElement | null;
      if (t?.tagName !== 'TEXTAREA') return;
      const box = t.closest<HTMLElement>('.composer-box');
      if (!box) return;
      if (e.key === 'Enter' && !e.shiftKey) {
        // not when picking from the @ list, and not on an empty box
        if (document.querySelector('[role="listbox"]') || !(t as HTMLTextAreaElement).value.trim()) return;
        hit(box);
      } else if (e.key.length === 1 || e.key === 'Backspace') {
        rumble(box);
      }
    },
    { capture: true, passive: true },
  );
}
