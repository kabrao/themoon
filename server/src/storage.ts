import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileTypeFromFile } from 'file-type';
import sharp, { type Metadata, type Sharp } from 'sharp';
import { config } from './config';
import { badRequest } from './lib/errors';
import { log } from './lib/log';

const run = promisify(execFile);

sharp.concurrency(2);
sharp.cache({ memory: 50, files: 0, items: 50 });

/** Image formats we're willing to decode. (No SVG: it can contain scripts and external references.) */
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']);
/** Types that are safe to show inline in the browser. Everything else is served as a download. */
export const INLINE_TYPES = new Set([
  ...IMAGE_TYPES,
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
  'audio/x-flac',
]);

// Simple job queue so a burst of uploads doesn't eat all the CPU/RAM on a small server.
let active = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

export function randomKey(): string {
  return randomBytes(12).toString('hex');
}

/** Resolve a storage key to an absolute path, refusing anything outside the upload dir. */
export function storagePath(key: string): string {
  const root = config.uploadDir;
  const p = path.resolve(root, key);
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error('bad storage key');
  return p;
}

async function ensureDir(file: string) {
  await fs.mkdir(path.dirname(file), { recursive: true });
}

export async function removeKeyFiles(key: string | null | undefined) {
  if (!key) return;
  for (const suffix of ['.webp', '_s.webp']) {
    await fs.rm(storagePath(key + suffix), { force: true }).catch(() => {});
  }
}

export async function removeDir(rel: string) {
  await fs.rm(storagePath(rel), { recursive: true, force: true }).catch(() => {});
}

export async function detectMime(file: string): Promise<string | null> {
  try {
    const t = await fileTypeFromFile(file);
    return t?.mime ?? null;
  } catch {
    return null;
  }
}

type ImageKind = 'avatar' | 'banner' | 'icon';
/**
 * Output sizes. Still pictures are big enough to stay sharp on 3x phone screens at the largest
 * place a face is shown (the 112 px voice tile). Moving ones are a bit smaller so they stay light.
 */
const SIZES: Record<ImageKind, { w: number; h: number; aw: number; ah: number; dir: string }> = {
  avatar: { w: 512, h: 512, aw: 384, ah: 384, dir: 'avatars' },
  icon: { w: 512, h: 512, aw: 384, ah: 384, dir: 'icons' },
  banner: { w: 1200, h: 480, aw: 960, ah: 384, dir: 'banners' },
};

/** The part of the picture someone framed, in the picture's own pixels (after phone rotation). It may reach past the edges ("fit the whole picture"). */
export interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** quarter turns clockwise applied before the cut (still pictures only): 0, 90, 180 or 270 */
  r?: number;
}

/** Read and check a crop sent as JSON text from the browser. Returns null when none was sent. */
export function parseCrop(raw: unknown): CropBox | null {
  if (raw == null || raw === '') return null;
  let v: any = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      throw badRequest('That crop didn\u2019t make sense. Try framing the picture again.');
    }
  }
  const nums = ['x', 'y', 'w', 'h'].map((k) => Number(v?.[k]));
  if (nums.some((n) => !Number.isFinite(n) || Math.abs(n) > 100_000)) throw badRequest('That crop didn\u2019t make sense. Try framing the picture again.');
  const [x, y, w, h] = nums.map((n) => Math.round(n)) as [number, number, number, number];
  if (w < 8 || h < 8) throw badRequest('That crop is too small. Zoom out a little.');
  const r = Number(v?.r ?? 0);
  if (![0, 90, 180, 270].includes(r)) throw badRequest('Pictures can only be turned a quarter at a time.');
  return { x, y, w, h, r };
}

const MAX_ANIMATED_PIXELS = 80_000_000; // total pixels across all frames

async function readImageMeta(file: string) {
  const mime = await detectMime(file);
  if (!mime || !IMAGE_TYPES.has(mime)) throw badRequest('Please upload a PNG, JPG, GIF, WebP or AVIF image.');
  let meta: Metadata;
  try {
    meta = await sharp(file, { limitInputPixels: 50_000_000 }).metadata();
  } catch {
    throw badRequest("That image couldn't be read. Try a different file.");
  }
  const pages = meta.pages ?? 1;
  const width = meta.width ?? 0;
  // for animated images sharp reports the height of one frame as pageHeight
  const height = (pages > 1 ? (meta.pageHeight ?? meta.height) : meta.height) ?? 0;
  if (!width || !height) throw badRequest("That image couldn't be read. Try a different file.");
  return { mime, meta, pages, width, height, animated: pages > 1 };
}

/**
 * Work out how to turn a crop box into an output picture of outW x outH with sharp's fixed order
 * (extract, then resize, then extend). The part of the box inside the picture is cut out and
 * scaled; whatever reaches past the edges becomes see-through padding, so the surface behind the
 * avatar shows through in every theme.
 */
export function planCrop(crop: CropBox, width: number, height: number, outW: number, outH: number) {
  // keep the shape the output needs; trust the box's width and centre, fix its height
  const ratio = outW / outH;
  const cy = crop.y + crop.h / 2;
  const w = crop.w;
  const h = w / ratio;
  const y = cy - h / 2;
  const x = crop.x;
  if (w > Math.max(width, height) * 6) throw badRequest('That picture is zoomed out too far.');
  const ix0 = Math.max(0, Math.round(x));
  const iy0 = Math.max(0, Math.round(y));
  const ix1 = Math.min(width, Math.round(x + w));
  const iy1 = Math.min(height, Math.round(y + h));
  if (ix1 - ix0 < 1 || iy1 - iy0 < 1) throw badRequest('That crop is outside the picture. Try framing it again.');
  const scale = outW / w;
  let left = Math.max(0, Math.round((ix0 - x) * scale));
  let top = Math.max(0, Math.round((iy0 - y) * scale));
  const rw = Math.max(1, Math.min(outW - left, Math.round((ix1 - ix0) * scale)));
  const rh = Math.max(1, Math.min(outH - top, Math.round((iy1 - iy0) * scale)));
  left = Math.min(left, outW - rw);
  top = Math.min(top, outH - rh);
  return {
    extract: { left: ix0, top: iy0, width: ix1 - ix0, height: iy1 - iy0 },
    resize: { width: rw, height: rh },
    extend: { top, left, bottom: outH - top - rh, right: outW - left - rw },
  };
}

const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

function framed(img: Sharp, crop: CropBox | null, width: number, height: number, outW: number, outH: number): Sharp {
  if (!crop) return img.resize(outW, outH, { fit: 'cover' });
  const plan = planCrop(crop, width, height, outW, outH);
  img = img.extract(plan.extract).resize(plan.resize.width, plan.resize.height, { fit: 'fill' });
  const e = plan.extend;
  if (e.top || e.left || e.bottom || e.right) img = img.extend({ ...e, background: CLEAR });
  return img;
}

/**
 * Process an avatar / banner / server icon: crop to size, convert to WebP, strip metadata.
 * With a crop box the browser sent, cut exactly what the person framed; without one, cut the
 * middle. Animated GIFs/WebPs stay animated (every frame is cut the same way), plus a still
 * first frame for hover-to-play.
 */
export async function processProfileImage(tmpFile: string, kind: ImageKind, ownerId: string, crop: CropBox | null = null) {
  return withSlot(async () => {
    const info = await readImageMeta(tmpFile);
    const { dir } = SIZES[kind];
    const key = `${dir}/${ownerId}/${randomKey()}`;
    const out = storagePath(key + '.webp');
    await ensureDir(out);
    try {
      if (info.animated) {
        if (crop?.r) throw badRequest('Moving pictures can’t be turned. Save it without turning it.');
        if (info.width * info.height * info.pages > MAX_ANIMATED_PIXELS) {
          throw badRequest('That animated image is too big. Try a smaller or shorter GIF.');
        }
        const { aw, ah } = SIZES[kind];
        await framed(sharp(tmpFile, { animated: true, limitInputPixels: false }), crop, info.width, info.height, aw, ah)
          .webp({ quality: 80, effort: 4, loop: 0 })
          .toFile(out);
        await framed(sharp(tmpFile, { pages: 1 }), crop, info.width, info.height, aw, ah)
          .webp({ quality: 86 })
          .toFile(storagePath(key + '_s.webp'));
      } else {
        const { w, h } = SIZES[kind];
        // turn phone photos upright first (in the same chain, before the cut), so the crop lands
        // where the browser showed it; autoOrient is the upright size
        let upW = info.meta.autoOrient?.width ?? info.width;
        let upH = info.meta.autoOrient?.height ?? info.height;
        let img = sharp(tmpFile, { limitInputPixels: 50_000_000 }).autoOrient();
        // a quarter turn the person chose in the editor; the crop box is measured on the turned picture
        if (crop?.r) {
          img = img.rotate(crop.r);
          if (crop.r % 180) [upW, upH] = [upH, upW];
        }
        await framed(img, crop, upW, upH, w, h)
          .webp({ quality: 88 })
          .toFile(out);
      }
    } catch (err) {
      await removeKeyFiles(key);
      throw err;
    }
    return { key, animated: info.animated };
  });
}

/** Custom emoji: fit inside 128x128, keep aspect ratio. */
export async function processEmoji(tmpFile: string, emojiId: string) {
  return withSlot(async () => {
    const info = await readImageMeta(tmpFile);
    const key = `emojis/${emojiId}`;
    const out = storagePath(key + '.webp');
    await ensureDir(out);
    if (info.animated) {
      if (info.width * info.height * info.pages > MAX_ANIMATED_PIXELS) {
        throw badRequest('That animated emoji is too big. Try a smaller or shorter GIF.');
      }
      await sharp(tmpFile, { animated: true, limitInputPixels: false })
        .resize(128, 128, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80, effort: 3, loop: 0 })
        .toFile(out);
      await sharp(tmpFile, { pages: 1 })
        .resize(128, 128, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 88 })
        .toFile(storagePath(key + '_s.webp'));
    } else {
      await sharp(tmpFile)
        .rotate()
        .resize(128, 128, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toFile(out);
    }
    return { animated: info.animated };
  });
}

const EXT_TYPES: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/plain',
  log: 'text/plain',
  json: 'application/json',
  csv: 'text/csv',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

export function sanitizeFilename(name: string): string {
  let n = String(name || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/^\.+/, '')
    .trim();
  if (n.length > 120) {
    const dot = n.lastIndexOf('.');
    const ext = dot > 0 && n.length - dot <= 10 ? n.slice(dot) : '';
    n = n.slice(0, 120 - ext.length) + ext;
  }
  return n || 'file';
}

function replaceExt(name: string, ext: string) {
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(0, dot) : name) + ext;
}

let ffmpegOk: boolean | null = null;
async function hasFfmpeg(): Promise<boolean> {
  if (ffmpegOk !== null) return ffmpegOk;
  try {
    await run('ffmpeg', ['-version'], { timeout: 5000 });
    await run('ffprobe', ['-version'], { timeout: 5000 });
    ffmpegOk = true;
  } catch {
    ffmpegOk = false;
    log.warn('ffmpeg not found: videos will be stored as-is (no metadata stripping).');
  }
  return ffmpegOk;
}

async function probeVideo(file: string): Promise<{ width: number; height: number } | null> {
  try {
    const { stdout } = await run(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json', file],
      { timeout: 20_000 },
    );
    const s = JSON.parse(stdout).streams?.[0];
    if (!s?.width || !s?.height) return null;
    const rot = Math.abs(Number(s.side_data_list?.[0]?.rotation ?? 0));
    return rot === 90 || rot === 270 ? { width: s.height, height: s.width } : { width: s.width, height: s.height };
  } catch {
    return null;
  }
}

export interface StoredAttachment {
  filename: string;
  contentType: string;
  size: number;
  width: number | null;
  height: number | null;
  hasPreview: boolean;
}

/**
 * Store an uploaded message attachment. Photos get re-encoded to strip EXIF (GPS location etc),
 * videos get remuxed without metadata (when ffmpeg is available). Everything else is stored as-is.
 */
export async function storeAttachment(
  tmpFile: string,
  originalName: string,
  channelId: string,
  attachmentId: string,
): Promise<StoredAttachment> {
  return withSlot(async () => {
    const dir = `attachments/${channelId}/${attachmentId}`;
    const dest = storagePath(`${dir}/file`);
    await ensureDir(dest);
    let filename = sanitizeFilename(originalName);
    const mime = await detectMime(tmpFile);
    const ext = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '';
    let contentType = mime ?? EXT_TYPES[ext] ?? 'application/octet-stream';
    let width: number | null = null;
    let height: number | null = null;
    let hasPreview = false;

    if (mime && IMAGE_TYPES.has(mime)) {
      let meta: Metadata | null = null;
      try {
        meta = await sharp(tmpFile, { limitInputPixels: 100_000_000 }).metadata();
      } catch {
        meta = null;
      }
      if (meta?.width && meta.height) {
        const animated = (meta.pages ?? 1) > 1;
        if (animated || mime === 'image/gif' || mime === 'image/avif') {
          // Keep GIFs / animated images untouched (re-encoding would kill quality or animation)
          await fs.copyFile(tmpFile, dest);
          width = meta.width;
          height = meta.pageHeight ?? meta.height;
        } else {
          // Re-encode to drop EXIF/GPS and apply the camera's rotation.
          const img = sharp(tmpFile, { limitInputPixels: 100_000_000 }).rotate();
          const outInfo =
            mime === 'image/png'
              ? await img.png({ compressionLevel: 7 }).toFile(dest)
              : mime === 'image/webp'
                ? await img.webp({ quality: 92 }).toFile(dest)
                : await img.jpeg({ quality: 92, mozjpeg: true }).toFile(dest);
          width = outInfo.width;
          height = outInfo.height;
          if (mime === 'image/jpeg' && !/\.jpe?g$/i.test(filename)) filename = replaceExt(filename, '.jpg');
        }
        const stat = await fs.stat(dest);
        if (!animated && (Math.max(width ?? 0, height ?? 0) > 1600 || stat.size > 1_500_000)) {
          const previewPath = previewFilePath(channelId, attachmentId);
          await ensureDir(previewPath);
          await sharp(dest, { limitInputPixels: 100_000_000 })
            .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80 })
            .toFile(previewPath);
          hasPreview = true;
        }
        return { filename, contentType: mime, size: stat.size, width, height, hasPreview };
      }
      // sharp couldn't read it: treat as a plain file below
      contentType = 'application/octet-stream';
    }

    const isVideo = mime === 'video/mp4' || mime === 'video/quicktime' || mime === 'video/webm' || mime === 'video/x-m4v';
    if (isVideo && config.processVideos && (await hasFfmpeg())) {
      const isWebm = mime === 'video/webm';
      const tmpOut = dest + (isWebm ? '.tmp.webm' : '.tmp.mp4');
      try {
        await run(
          'ffmpeg',
          [
            '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
            '-i', tmpFile,
            '-map', '0:v?', '-map', '0:a?',
            '-map_metadata', '-1', '-map_chapters', '-1',
            '-c', 'copy',
            ...(isWebm ? ['-f', 'webm'] : ['-movflags', '+faststart', '-f', 'mp4']),
            tmpOut,
          ],
          { timeout: 120_000 },
        );
        await fs.rename(tmpOut, dest);
        contentType = isWebm ? 'video/webm' : 'video/mp4';
        if (!isWebm && !/\.mp4$/i.test(filename)) filename = replaceExt(filename, '.mp4');
      } catch (err) {
        log.warn('ffmpeg remux failed, storing original video', String(err).slice(0, 300));
        await fs.rm(tmpOut, { force: true }).catch(() => {});
        await fs.copyFile(tmpFile, dest);
      }
      const dims = await probeVideo(dest);
      if (dims) ({ width, height } = dims);
    } else {
      await fs.copyFile(tmpFile, dest);
      if (isVideo && (await hasFfmpeg())) {
        const dims = await probeVideo(dest);
        if (dims) ({ width, height } = dims);
      }
    }
    const stat = await fs.stat(dest);
    return { filename, contentType, size: stat.size, width, height, hasPreview };
  });
}

export function attachmentFilePath(channelId: string, attachmentId: string) {
  return storagePath(`attachments/${channelId}/${attachmentId}/file`);
}

export function previewFilePath(channelId: string, attachmentId: string) {
  return storagePath(`previews/${channelId}/${attachmentId}.webp`);
}

export async function removeAttachmentFiles(channelId: string, attachmentId: string) {
  await removeDir(`attachments/${channelId}/${attachmentId}`);
  await fs.rm(previewFilePath(channelId, attachmentId), { force: true }).catch(() => {});
}

export async function removeChannelFiles(channelId: string) {
  await removeDir(`attachments/${channelId}`);
  await removeDir(`previews/${channelId}`);
}

export async function cleanupTmp(files: { path: string }[] | undefined) {
  if (!files) return;
  await Promise.all(files.map((f) => fs.rm(f.path, { force: true }).catch(() => {})));
}
