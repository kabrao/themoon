import { useEffect, useMemo, useRef, useState } from 'react';
import { signatureHue } from '../../../lib/signature';
import { displayName, jsonEq, useStore } from '../../../lib/store';
import { useFriendsAround } from '../../home/rooms';
import { Engine, type Anchor, type Friend, type Label, type WorldMaker } from './engine';
import { Fleet } from './craft';
import { makeHole } from './hole';
import { makeHouse } from './house';
import { makeMoon } from './moon';
import { makeOrbit } from './orbit';

const WORLDS: Record<string, WorldMaker> = { landing: makeMoon, blackhole: makeHole, orbit: makeOrbit, moonhouse: makeHouse };

/**
 * The living picture behind home (Black hole, From orbit, Moon landing, Moonhouse). Loaded only when one of
 * those themes is on. `still` holds the picture where it is: one frame is drawn, then nothing runs.
 */
export default function Scene({ name, still, onReady }: { name: string; still: boolean; onReady: (ok: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const friends = useFriends();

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
    engine?.world.friends?.(friends);
  }, [engine, friends]);

  useEffect(() => {
    if (!engine) return;
    let look = 0;
    let was0 = 0;
    let hung: { el: HTMLElement; x: number; y: number }[] = [];
    engine.onFrame = (world, t) => {
      if (world.labels && tags.current) paintTags(tags.current, world.labels());
      if (world.swing) {
        if (t > look || still) {
          look = t + 0.5;
          hung = [...document.querySelectorAll<HTMLElement>('.home-stage [data-hangs]')].map((el) => {
            const r = (el.parentElement ?? el).getBoundingClientRect();
            return { el, x: r.left + r.width / 2, y: r.top + r.height / 2 };
          });
        }
        const dt = Math.min(0.1, Math.max(0, t - was0));
        was0 = t;
        hung.forEach(({ el, x, y }, i) => (el.style.rotate = `${world.swing!(i, x, y, dt).toFixed(2)}deg`));
      }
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

  return (
    <>
      <canvas ref={canvas} className="scene-cv" />
      <div ref={tags} className="scene-tags" />
    </>
  );
}

/** The friends who are online, with the colour their name has everywhere else. */
function useFriends(): Friend[] {
  const ids = useFriendsAround(6);
  const names = useStore((s) => ids.map((id) => displayName(s, id, null)), jsonEq);
  return useMemo(() => ids.map((id, i) => ({ id, name: names[i], color: signatureHex(signatureHue(id)) })), [ids, names]);
}

/** oklch(0.68 0.15 hue) as #rrggbb, for the scene's own colours */
function signatureHex(hue: number) {
  const h = (hue * Math.PI) / 180;
  const a = 0.15 * Math.cos(h);
  const b = 0.15 * Math.sin(h);
  const l = (0.68 + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (0.68 - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (0.68 - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const f = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)}${f(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)}${f(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)}`;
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

function paintTags(box: HTMLElement, list: Label[]) {
  while (box.children.length > list.length) box.lastChild!.remove();
  list.forEach((l, i) => {
    let el = box.children[i] as HTMLElement | undefined;
    if (!el) box.append((el = document.createElement('span')));
    if (el.textContent !== l.text) el.textContent = l.text;
    el.style.opacity = l.show.toFixed(2);
    el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, 0)`;
  });
}
