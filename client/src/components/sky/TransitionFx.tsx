import { useSkyMove, type SkyMove } from '../../lib/skyRouter';

/**
 * The light that plays over a transition, on top of everything for half a second: Moonlight's
 * glowing edge. It's its own layer in the transition (view-transition-name: sky-fx), so it
 * animates live while the screens swap underneath (the screens' half is CSS: html[data-vt] in styles.css). It's in place from the start
 * and its light plays once the screens start to move (`on`).
 */
export function TransitionFx() {
  const move = useSkyMove((s) => s.move);
  const go = useSkyMove((s) => s.go);
  if (!move || move.style !== 'moonlight') return null;
  return <MoonRing key={move.id} move={move} on={go === move.id} />;
}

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
