// Night-sky banners you can pick instead of uploading one. They're cut from the same real sky
// photos as Home (client/public/sky), so a banner sits next to the app's sky without looking drawn.
// Picking one cuts a wide strip from the big photo and opens it in the framer like any picture.

export interface SkyScene {
  id: string;
  name: string;
  /** the photo in client/public/sky, without size or extension */
  photo: 'today-hd' | 'core' | 'deep' | 'horizon';
  /** the strip to cut, as fractions of the photo: left, top and width (height follows from 5:2) */
  x: number;
  y: number;
  w: number;
  /** a touch of light or dark, for strips that come out very dim or very bright */
  lift?: number;
}

/** How wide each picture's big file is (the photos stop where the original does: never stretched up). */
export const SKY_BIG: Record<SkyScene['photo'], number> = { core: 2880, 'today-hd': 4096, deep: 2560, horizon: 4096 };

const PHOTO_ASPECT = 16 / 9;
const OUT_W = 1600;
const OUT_H = 640;

export const SKY_SCENES: SkyScene[] = [
  { id: 'milky-way', name: 'Milky Way', photo: 'core', x: 0.36, y: 0.08, w: 0.64 },
  { id: 'galactic-core', name: 'Galactic core', photo: 'core', x: 0.42, y: 0.28, w: 0.4 },
  { id: 'over-the-hills', name: 'Over the hills', photo: 'horizon', x: 0.2, y: 0.42, w: 0.8 },
  { id: 'deep-space', name: 'Deep space', photo: 'deep', x: 0.4, y: 0.3, w: 0.6, lift: 1.25 },
  { id: 'dust-lane', name: 'Dust lane', photo: 'today-hd', x: 0.42, y: 0.34, w: 0.5 },
  { id: 'core-glow', name: 'Star clouds', photo: 'today-hd', x: 0.5, y: 0.02, w: 0.5 },
];

const cache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(src: string): Promise<HTMLImageElement> {
  let p = cache.get(src);
  if (!p) {
    p = new Promise((ok, fail) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => ok(img);
      img.onerror = () => {
        cache.delete(src);
        fail(new Error('The sky picture didn’t load'));
      };
      img.src = src;
    });
    cache.set(src, p);
  }
  return p;
}

/** Cut a scene's strip into a canvas of the given size. Small sizes use the small photo when it's sharp enough. */
export async function paintScene(scene: SkyScene, w: number, h: number): Promise<HTMLCanvasElement> {
  const big = w > scene.w * 480;
  const img = await loadImage(`/sky/${scene.photo}-${big ? `${SKY_BIG[scene.photo]}.avif` : 'thumb.webp'}`);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight || iw / PHOTO_ASPECT;
  const sw = scene.w * iw;
  const sh = sw / (w / h);
  const sx = scene.x * iw;
  const sy = Math.max(0, Math.min(ih - sh, scene.y * ih));
  ctx.imageSmoothingQuality = 'high';
  if (scene.lift) ctx.filter = `brightness(${scene.lift})`;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return cv;
}

/** A scene as a file, ready to frame and upload. */
export async function sceneFile(scene: SkyScene): Promise<File> {
  const cv = await paintScene(scene, OUT_W, OUT_H);
  const blob = await new Promise<Blob>((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('No picture'))), 'image/jpeg', 0.9));
  return new File([blob], `${scene.id}.jpg`, { type: 'image/jpeg' });
}
