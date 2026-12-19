/**
 * Impact's meltdown: the messages themselves melt. Hop between places fast enough (bossWorld.ts
 * decides) and the chat you land in goes molten: the text sags and runs down in drips, glowing
 * orange where it's hottest, then it cools and sets back into place. Only the messages melt, never
 * the box you write in or the header.
 *
 * One SVG filter on the message list: noise that changes across the page and barely down it gives
 * columns of drips; a displacement pulls each column down by its own amount, and the same noise
 * lights the most stretched parts orange.
 */

let svg: SVGSVGElement | null = null;
let running = false;

function filter() {
  if (svg?.isConnected) return svg;
  const d = document.createElement('div');
  d.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="boss-melt" x="0" y="0" width="1" height="1.25" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.007 0.0009" numOctaves="2" seed="11" result="n"/>
<feOffset in="n" dy="0" result="nf"/>
<feComponentTransfer in="nf" result="d"><feFuncR type="table" tableValues="0.5 0.5"/><feFuncG type="table" tableValues="0.5 0.5 0.48 0.4 0.22 0.06 0"/><feFuncB type="table" tableValues="0 0"/><feFuncA type="table" tableValues="1 1"/></feComponentTransfer>
<feDisplacementMap in="SourceGraphic" in2="d" scale="0" xChannelSelector="R" yChannelSelector="G" result="m1"/>
<feDisplacementMap in="SourceGraphic" in2="d" scale="0" xChannelSelector="R" yChannelSelector="G" result="m2"/>
<feDisplacementMap in="SourceGraphic" in2="d" scale="0" xChannelSelector="R" yChannelSelector="G" result="m3"/>
<feGaussianBlur in="m2" stdDeviation="0 3" result="m2b"/>
<feGaussianBlur in="m3" stdDeviation="0 6" result="m3b"/>
<feComponentTransfer in="m3b" result="m3f"><feFuncA type="linear" slope="0.55"/></feComponentTransfer>
<feComponentTransfer in="m2b" result="m2f"><feFuncA type="linear" slope="0.8"/></feComponentTransfer>
<feMerge result="m"><feMergeNode in="m3f"/><feMergeNode in="m2f"/><feMergeNode in="m1"/></feMerge>
<feColorMatrix in="d" type="matrix" values="0 0 0 0 1  0 0 0 0 0.42  0 0 0 0 0.08  0 -2 0 0 1" result="h0"/>
<feComponentTransfer in="h0" result="hot"><feFuncA type="linear" slope="0"/></feComponentTransfer>
<feComposite in="hot" in2="m" operator="in" result="glow"/>
<feBlend in="glow" in2="m" mode="screen"/>
</filter></svg>`;
  svg = d.firstElementChild as SVGSVGElement;
  document.body.appendChild(svg);
  return svg;
}

/** Melt the message list once. Returns false if it's already melting or there's nothing to melt. */
export function meltdown() {
  if (running) return false;
  const list = document.querySelector<HTMLElement>('[role="log"][aria-label="Messages"]');
  if (!list) return false;
  const f = filter();
  const disp = [...f.querySelectorAll('feDisplacementMap')];
  const off = f.querySelector('feOffset')!;
  const glow = f.querySelector('feComponentTransfer[result="hot"] feFuncA')!;
  running = true;
  list.style.filter = 'url(#boss-melt)';
  const t0 = performance.now();
  const MELT = 2300;
  const HOLD = 500;
  const SET = 900;
  const step = () => {
    const t = performance.now() - t0;
    let s: number;
    let hot: number;
    if (t < MELT) {
      const k = t / MELT;
      s = 190 * k * k; // it sags slowly, then runs
      hot = Math.min(1, k * 2.2);
    } else if (t < MELT + HOLD) {
      s = 190;
      hot = 1 - ((t - MELT) / HOLD) * 0.3;
    } else {
      const k = Math.min(1, (t - MELT - HOLD) / SET);
      const e = 1 - Math.pow(1 - k, 3);
      s = 190 * (1 - e);
      hot = 0.7 * (1 - e);
    }
    // three copies pulled down by different amounts and smeared: the text stretches into drips
    disp.forEach((d, i) => d.setAttribute('scale', (s * [0.35, 0.7, 1][i]).toFixed(1)));
    off.setAttribute('dy', (t * 0.02).toFixed(1));
    glow.setAttribute('slope', (hot * 0.85).toFixed(3));
    if (t < MELT + HOLD + SET && list.isConnected) requestAnimationFrame(step);
    else {
      list.style.filter = '';
      running = false;
    }
  };
  requestAnimationFrame(step);
  return true;
}
