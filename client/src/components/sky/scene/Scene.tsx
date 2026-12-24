import { useEffect, useRef, useState } from 'react';
import { Engine, type Anchor, type WorldMaker } from './engine';
import { Fleet } from './craft';
import { makeHole } from './hole';

const WORLDS: Record<string, WorldMaker> = { blackhole: makeHole };

/**
 * The living picture behind home (Black hole). Loaded only when such a
 * theme is on. `still` holds the picture where it is: one frame is drawn, then nothing runs.
 */
export default function Scene({ name, still, onReady }: { name: string; still: boolean; onReady: (ok: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    let gone = false;
    let made: Engine | null = null;
    let undo = () => {};
    void Engine.start(cv, WORLDS[name])
      .then((e) => {
        if (gone) return e.stop();
        made = e;
        e.onLost = () => onReady(false);
        const fit = () => e.resize(cv.clientWidth, cv.clientHeight);
        const ro = new ResizeObserver(fit);
        ro.observe(cv);
        undo = () => ro.disconnect();
        fit();
        setEngine(e);
        onReady(true);
        if (import.meta.env.DEV) (window as unknown as { scene?: Engine }).scene = e;
      })
      .catch(() => onReady(false)); // no WebGL here: the still picture stays
    return () => {
      gone = true;
      undo();
      made?.stop();
      setEngine(null);
    };
  }, [name, onReady]);

  useEffect(() => {
    if (!engine) return;
    let look = 0;
    engine.onFrame = (world, t) => {
      if (!world.rooms) return;
      // the rooms are part of the page: see where they are a few times a second, and let them float
      if (t > look || still) {
        look = t + 0.4;
        world.rooms(anchors());
      }
      document.querySelectorAll<HTMLElement>('.home-stage .halo-room').forEach((el, i) => {
        const [x, y] = Fleet.drift(i, t);
        el.style.translate = `${x.toFixed(2)}px ${y.toFixed(2)}px`;
      });
    };
    engine.frame(0);
    engine.run(!still);
    // held still, it's drawn again only when the rooms on the page have moved or changed
    let was = '';
    const check = () => {
      const now = JSON.stringify(anchors());
      if (now === was) return;
      was = now;
      engine.frame(0);
    };
    const timer = still && engine.world.rooms ? window.setInterval(check, 700) : 0;
    return () => {
      window.clearInterval(timer);
      engine.run(false);
      document.querySelectorAll<HTMLElement>('.home-stage .halo-room').forEach((el) => el.style.removeProperty('translate'));
    };
  }, [engine, still]);

  return <canvas ref={canvas} className="scene-cv" />;
}

function anchors(): Anchor[] {
  const box = document.querySelector('.home-stage .halo-field')?.getBoundingClientRect();
  if (!box) return [];
  return [...document.querySelectorAll<HTMLElement>('.home-stage .halo-room')].map((el) => ({
    // its place without the floating
    x: box.left + el.offsetLeft,
    y: box.top + el.offsetTop,
    r: Number(el.dataset.rx ?? 0),
    main: el.classList.contains('is-key') || el.classList.contains('is-quiet'),
  }));
}
