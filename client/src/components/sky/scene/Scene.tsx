import { useEffect, useRef, useState } from 'react';
import { Engine, type Box, type Layout, type WorldMaker } from './engine';
import { makeHole } from './hole';

const WORLDS: Record<string, WorldMaker> = { blackhole: makeHole };

/**
 * The living picture behind home (Black hole). Loaded only when such a theme is on. `still` holds it where it
 * is: nothing moves by itself, but you can still turn things by hand. `away` stops it altogether.
 */
export default function Scene({ name, still, away, onReady }: { name: string; still: boolean; away: boolean; onReady: (ok: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    let gone = false;
    let made: Engine | null = null;
    let undo = () => {};
    // no WebGL here: the still picture stays, and the page puts a picture of a craft where they'd float (themes.css)
    const flat = () => {
      document.documentElement.dataset.flat = '';
      onReady(false);
    };
    void Engine.start(cv, WORLDS[name])
      .then((e) => {
        if (gone) return e.stop();
        made = e;
        e.onLost = flat;
        const fit = () => e.resize(cv.clientWidth, cv.clientHeight);
        const ro = new ResizeObserver(fit);
        ro.observe(cv);
        undo = () => ro.disconnect();
        delete document.documentElement.dataset.flat;
        e.world.layout(readPage());
        fit();
        e.world.whole.then(
          () => gone || e.frame(0),
          () => gone || (document.documentElement.dataset.flat = ''),
        );
        setEngine(e);
        onReady(true);
        if (import.meta.env.DEV) (window as unknown as { scene?: Engine }).scene = e;
      })
      .catch(flat);
    return () => {
      gone = true;
      undo();
      made?.stop();
      delete document.documentElement.dataset.flat;
      setEngine(null);
    };
  }, [name, onReady]);

  // keep the scene and the page together: the scene follows where the rooms are, and the page's
  // faces and words float with their craft
  useEffect(() => {
    if (!engine || away) return;
    let look = 0;
    const read = () => engine.world.layout(readPage());
    engine.onFrame = (world) => {
      if (look-- <= 0) {
        look = 8;
        read();
      }
      for (const el of document.querySelectorAll<HTMLElement>('.station-spot')) {
        const [x, y] = world.drift(el.dataset.berth ?? '');
        const room = el.parentElement;
        if (room) room.style.translate = `${x.toFixed(2)}px ${y.toFixed(2)}px`;
      }
    };
    const scrolled = () => {
      look = 0;
      if (still) {
        read();
        engine.frame(0);
      }
    };
    read();
    engine.frame(0);
    engine.run(!still);
    // held still, it's drawn again only when the rooms on the page have moved or changed
    let was = '';
    const timer = still
      ? window.setInterval(() => {
          const now = JSON.stringify(readPage());
          if (now === was) return;
          was = now;
          scrolled();
        }, 300)
      : 0;
    window.addEventListener('scroll', scrolled, { capture: true, passive: true });
    const undo = hands(engine);
    return () => {
      undo();
      window.clearInterval(timer);
      window.removeEventListener('scroll', scrolled, { capture: true });
      engine.run(false);
      document.querySelectorAll<HTMLElement>('.station-spot').forEach((el) => el.parentElement?.style.removeProperty('translate'));
    };
  }, [engine, still, away]);

  return <canvas ref={canvas} className="scene-cv" />;
}

/** Grab a craft to spin it, or the sky around them to turn the black hole. */
function hands(engine: Engine) {
  const world = engine.world;
  const root = document.documentElement;
  let held: { id: string | null; pointer: number; x: number; y: number; at: number; far: number } | null = null;
  let over: string | null = null;
  let spun = false;

  const spot = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>('.station-spot') : null);
  const sky = (e: Event) => e.target instanceof Element && e.target.matches('.station-field, .home-stage, .home-scroll, .home-scrim, .home-col, .home-under');

  const down = (e: PointerEvent) => {
    spun = false;
    if (held || e.button !== 0) return;
    const el = spot(e);
    // on a touch screen a finger on the sky scrolls the page, as it should
    if (!el && !(e.pointerType !== 'touch' && sky(e))) return;
    held = { id: el ? (el.dataset.berth ?? '') : null, pointer: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, far: 0 };
    world.grab(held.id, e.clientX, e.clientY);
    if (!el) e.preventDefault(); // no text selection
    engine.wake();
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') world.lean((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    if (held) {
      if (e.pointerId !== held.pointer) return;
      const dx = e.clientX - held.x;
      const dy = e.clientY - held.y;
      held.far += Math.abs(dx) + Math.abs(dy);
      if (held.far > 5) {
        spun = true;
        root.dataset.spinning = '';
      }
      world.drag(held.id, dx, dy, Math.max(1, e.timeStamp - held.at) / 1000);
      held.x = e.clientX;
      held.y = e.clientY;
      held.at = e.timeStamp;
      return;
    }
    const id = spot(e)?.dataset.berth ?? null;
    if (id !== null || over !== null) {
      world.hover((over = id), e.clientX, e.clientY);
      engine.wake();
    }
  };
  const up = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.pointer) return;
    world.drop(held.id);
    held = null;
    delete root.dataset.spinning;
    if (spun) {
      try {
        localStorage.setItem('themoon:spun', '1');
      } catch {
        /* storage unavailable */
      }
      root.dataset.spun = '';
    }
  };
  // letting go after a spin isn't a click on the room
  const click = (e: MouseEvent) => {
    if (!spun || !spot(e)) return;
    spun = false;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('click', click, true);
  return () => {
    if (held) world.drop(held.id);
    world.hover(null, 0, 0);
    delete root.dataset.spinning;
    window.removeEventListener('pointerdown', down);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('click', click, true);
  };
}

/** Where the rooms and their words are on the page right now, without the floating. */
function readPage(): Layout {
  const field = document.querySelector<HTMLElement>('.station-field');
  if (!field) return { berths: [], field: null, words: [] };
  const shift = (room: Element | null) => {
    const [x = 0, y = 0] = room instanceof HTMLElement && room.style.translate ? room.style.translate.split(' ').map(parseFloat) : [];
    return [x, y];
  };
  const box = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    const [x, y] = shift(el.closest('.station'));
    return { x: r.x - x, y: r.y - y, w: r.width, h: r.height };
  };
  return {
    field: field.classList.contains('is-stacked') ? null : box(field),
    berths: [...field.querySelectorAll<HTMLElement>('.station-spot')].map((el) => {
      const b = box(el);
      const [y, rx, ry] = (el.dataset.ring ?? '').split(' ').map(Number);
      return { id: el.dataset.berth ?? '', x: b.x + b.w / 2, y: b.y + b.h / 2, r: Number(el.dataset.r), main: el.dataset.main !== undefined, people: Number(el.dataset.people), kind: el.dataset.kind === undefined ? undefined : Number(el.dataset.kind), ring: { y, rx, ry } };
    }),
    words: [...document.querySelectorAll(innerWidth < 768 ? '.station-words, .home-hero > div:last-child' : '.station-words')].map(box),
  };
}
