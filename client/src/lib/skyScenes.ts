// Night-sky banners you can pick instead of uploading one (Settings → Profile → Banner). Each is
// painted once in the browser at 1200 x 480 and then uploaded like any other picture. They stay
// quiet on purpose: soft light, fine stars, no cartoon shapes.
import { makeNoise, moonImage, rng } from './sky';

export interface SkyScene {
  id: string;
  name: string;
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => Promise<void> | void;
}

function stars(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, seed: number, maxY = 1, bright = 1) {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const x = r() * w;
    const y = Math.pow(r(), 1.35) * h * maxY;
    const big = r() < 0.04;
    const a = (0.25 + r() * 0.6) * bright * (1 - (y / h) * 0.55);
    ctx.fillStyle = `rgba(235,238,250,${a.toFixed(3)})`;
    const s = big ? 1.6 + r() * 0.8 : 0.5 + r() * 0.8;
    ctx.beginPath();
    ctx.arc(x, y, s * (w / 1200), 0, Math.PI * 2);
    ctx.fill();
  }
}

function sky(ctx: CanvasRenderingContext2D, w: number, h: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** A soft ridge line made from noise, filled below. */
function ridge(ctx: CanvasRenderingContext2D, w: number, h: number, base: number, amp: number, seed: number, color: string, scale = 3) {
  const { fbm } = makeNoise(seed);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) {
    const n = fbm((x / w) * scale, seed * 0.13, 4);
    ctx.lineTo(x, h * base - n * h * amp);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });
}

export const SKY_SCENES: SkyScene[] = [
  {
    id: 'moonrise',
    name: 'Moonrise',
    async paint(ctx, w, h) {
      sky(ctx, w, h, [
        [0, '#050813'],
        [0.6, '#0d1428'],
        [1, '#1b2340'],
      ]);
      stars(ctx, w, h, 260, 11, 0.8);
      const mx = w * 0.74;
      const my = h * 0.36;
      const mr = h * 0.17;
      glow(ctx, mx, my, mr * 4, 'rgba(200,210,235,0.16)');
      const moon = await loadImage(moonImage(Math.round(mr * 2), 0.5));
      ctx.drawImage(moon, mx - mr, my - mr, mr * 2, mr * 2);
      ridge(ctx, w, h, 0.86, 0.12, 4, '#0a0e1b', 2.2);
      ridge(ctx, w, h, 0.95, 0.08, 9, '#05070e', 3.4);
    },
  },
  {
    id: 'milky-way',
    name: 'Milky Way',
    paint(ctx, w, h) {
      sky(ctx, w, h, [
        [0, '#03050c'],
        [0.7, '#070b18'],
        [1, '#0e1424'],
      ]);
      // A gently curved band rising from the lower left. Its light is lumpy (star clouds) and split
      // by a darker dust lane, like the real thing, rather than an even stripe.
      const { fbm } = makeNoise(21);
      const dust = makeNoise(57).fbm;
      const centre = (x: number) => h * 1.05 - (x / w) * h * 1.25 + Math.sin((x / w) * Math.PI) * h * 0.18;
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const off = (y - centre(x)) / h;
          const wide = 0.16 + 0.05 * fbm(x / 400, 3.3, 2);
          const band = Math.exp(-(off * off) / (wide * wide));
          if (band < 0.015) continue;
          const clouds = Math.max(0, 0.55 + 1.1 * fbm(x / 120, y / 120, 5));
          const lane = Math.exp(-Math.pow((off + 0.02 + 0.03 * dust(x / 260, 1.1, 3)) / 0.035, 2));
          const k = band * clouds * (1 - 0.75 * lane * (0.6 + dust(x / 90, y / 90, 4))) * 34;
          const warm = Math.max(0, 1 - Math.abs(x / w - 0.32) * 2.2);
          const i = (y * w + x) * 4;
          d[i] += k * (0.82 + 0.25 * warm);
          d[i + 1] += k * (0.86 + 0.12 * warm);
          d[i + 2] += k * (1.05 - 0.15 * warm);
        }
      }
      ctx.putImageData(img, 0, 0);
      stars(ctx, w, h, 380, 5, 1, 0.75);
      // a dust of tiny stars that crowds towards the middle of the band
      const r = rng(77);
      const scale = w / 1200;
      for (let i = 0; i < 2600; i++) {
        const x = r() * w;
        const g = (r() + r() + r() - 1.5) * 0.17;
        const y = centre(x) + g * h;
        if (y < 0 || y > h) continue;
        ctx.fillStyle = `rgba(228,232,250,${(0.12 + r() * 0.42).toFixed(2)})`;
        const s = (r() < 0.06 ? 1.4 : 0.8) * scale;
        ctx.fillRect(x, y, s, s);
      }
      ridge(ctx, w, h, 0.97, 0.06, 13, '#03040a', 4);
    },
  },
  {
    id: 'aurora',
    name: 'Northern lights',
    paint(ctx, w, h) {
      sky(ctx, w, h, [
        [0, '#03060d'],
        [0.75, '#06121c'],
        [1, '#0a1c22'],
      ]);
      stars(ctx, w, h, 240, 31, 0.9, 0.85);
      // Curtains: a folded line across the sky, with fine vertical rays hanging from it. Green at the
      // bottom edge, fading to a cool violet at the tops. A wide soft pass first, then crisp rays.
      const { fbm } = makeNoise(8);
      const edge = (x: number) => h * (0.6 + 0.1 * Math.sin((x / w) * Math.PI * 1.6 + 0.6) + 0.12 * fbm((x / w) * 3, 0.3, 3));
      const curtain = (blur: number, step: number, alpha: number) => {
        ctx.save();
        ctx.filter = `blur(${blur}px)`;
        ctx.globalCompositeOperation = 'lighter';
        for (let x = -30; x < w + 30; x += step) {
          const t = x / w;
          const base = edge(x);
          const strength = Math.max(0.15, 0.6 + 1.6 * fbm(t * 4, 2.2, 3));
          const ray = 0.55 + 0.45 * Math.abs(fbm(t * 60, 5.5, 2) * 2);
          const tall = h * (0.24 + 0.3 * (0.5 + fbm(t * 6, 1.7, 3)));
          const a = alpha * strength * ray;
          const g = ctx.createLinearGradient(0, base - tall, 0, base + h * 0.02);
          g.addColorStop(0, 'rgba(120,90,190,0)');
          g.addColorStop(0.45, `rgba(110,120,200,${(a * 0.35).toFixed(3)})`);
          g.addColorStop(0.85, `rgba(80,220,160,${a.toFixed(3)})`);
          g.addColorStop(1, 'rgba(140,255,200,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x, base - tall, step + 1, tall + h * 0.02);
        }
        ctx.restore();
      };
      curtain(Math.round(w / 60), 6, 0.2);
      curtain(Math.max(1, Math.round(w / 600)), 2, 0.16);
      // a little of the green reaches the horizon
      glow(ctx, w * 0.5, h * 0.95, w * 0.55, 'rgba(70,170,140,0.07)');
      ridge(ctx, w, h, 0.9, 0.1, 17, '#04080d', 2.6);
    },
  },
  {
    id: 'dusk',
    name: 'Last light',
    paint(ctx, w, h) {
      sky(ctx, w, h, [
        [0, '#0a0d1e'],
        [0.5, '#262845'],
        [0.8, '#5a4458'],
        [1, '#8a6160'],
      ]);
      stars(ctx, w, h, 90, 41, 0.45, 0.7);
      glow(ctx, w * 0.3, h * 1.05, h * 0.9, 'rgba(240,170,120,0.18)');
      ridge(ctx, w, h, 0.84, 0.1, 23, '#1d1a2c', 2);
      ridge(ctx, w, h, 0.93, 0.08, 29, '#100e1a', 3.2);
    },
  },
  {
    id: 'city',
    name: 'City lights',
    paint(ctx, w, h) {
      sky(ctx, w, h, [
        [0, '#05070f'],
        [0.6, '#121829'],
        [1, '#2b2a36'],
      ]);
      stars(ctx, w, h, 70, 51, 0.5, 0.6);
      // the warm haze a city throws up into the sky
      glow(ctx, w * 0.5, h * 1.15, w * 0.7, 'rgba(230,170,110,0.14)');
      const scale = w / 1200;
      // Two rows of buildings: a pale far row, then a darker near row with lit windows. Widths,
      // heights and setbacks vary, and windows come on in loose clusters instead of at random.
      const row = (seed: number, minH: number, maxH: number, color: string, lit: number, winA: number) => {
        const r = rng(seed);
        let x = -r() * 20 * scale;
        while (x < w) {
          const bw = w * (0.018 + r() * 0.045);
          const bh = h * (minH + Math.pow(r(), 1.8) * (maxH - minH));
          const top = h - bh;
          ctx.fillStyle = color;
          ctx.fillRect(x, top, bw + 1, bh);
          if (r() < 0.3) {
            const sw = bw * (0.4 + r() * 0.3);
            ctx.fillRect(x + (bw - sw) / 2, top - h * 0.04, sw, h * 0.04 + 1);
          }
          if (r() < 0.12) ctx.fillRect(x + bw * 0.5, top - h * 0.09, Math.max(1, scale), h * 0.09);
          const gx = 6 * scale;
          const gy = 8 * scale;
          const cluster = makeNoise(seed + Math.round(x)).fbm;
          for (let wy = top + gy; wy < h - gy; wy += gy) {
            for (let wx = x + gx * 0.6; wx < x + bw - gx * 0.6; wx += gx) {
              const on = cluster(wx / (40 * scale), wy / (40 * scale), 2) + r() * 0.35;
              if (on < 0.3 - lit) continue;
              ctx.fillStyle = `rgba(250,${200 + Math.round(r() * 30)},${130 + Math.round(r() * 40)},${(winA * (0.5 + r() * 0.5)).toFixed(2)})`;
              ctx.fillRect(wx, wy, 2.2 * scale, 3 * scale);
            }
          }
          x += bw + (r() < 0.2 ? w * 0.006 : 0);
        }
      };
      row(71, 0.18, 0.46, '#151a28', 0, 0.3);
      row(63, 0.08, 0.3, '#07090f', 0.1, 0.85);
    },
  },
];

/** Paint a scene into a canvas of the given size. */
export async function paintScene(scene: SkyScene, w: number, h: number): Promise<HTMLCanvasElement> {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  await scene.paint(ctx, w, h);
  return cv;
}

/** A scene as a file, ready to frame and upload. */
export async function sceneFile(scene: SkyScene): Promise<File> {
  const cv = await paintScene(scene, 1200, 480);
  const blob = await new Promise<Blob>((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('No picture'))), 'image/png'));
  return new File([blob], `${scene.id}.png`, { type: 'image/png' });
}
