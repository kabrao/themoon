import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import { channelAccess } from '../access';
import { config } from '../config';
import { one } from '../db';
import { notFound, unauthorized } from '../lib/errors';
import { isSnowflake } from '../lib/snowflake';
import { attachmentFilePath, INLINE_TYPES, previewFilePath } from '../storage';

// Uploaded files are only visible to logged-in users. Attachments are only visible
// to people who can see the channel they were posted in.

export const filesRouter = Router();

const FILE_CSP = "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox";

function secureHeaders(res: Response) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', FILE_CSP);
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
}

// Small cache: "can user X see channel Y" so a chat full of images doesn't hammer the DB.
const accessCache = new Map<string, number>();
async function canSee(userId: string, channelId: string): Promise<boolean> {
  const key = `${userId}:${channelId}`;
  const until = accessCache.get(key);
  if (until && until > Date.now()) return true;
  try {
    await channelAccess(channelId, userId);
    accessCache.set(key, Date.now() + 60_000);
    if (accessCache.size > 20_000) accessCache.clear();
    return true;
  } catch {
    return false;
  }
}

filesRouter.use('/files', (req, _res, next) => {
  if (!req.userId) return next(unauthorized());
  next();
});

filesRouter.get('/files/attachments/:channelId/:attachmentId/:filename', async (req, res) => {
  const { channelId, attachmentId } = req.params;
  if (!isSnowflake(channelId) || !isSnowflake(attachmentId)) throw notFound();
  if (!(await canSee(req.userId!, channelId))) throw notFound();
  const att = await one('select * from attachments where id = $1 and channel_id = $2', [attachmentId, channelId]);
  if (!att) throw notFound();
  const inline = INLINE_TYPES.has(att.content_type);
  secureHeaders(res);
  res.setHeader('Content-Type', att.content_type.startsWith('text/') ? `${att.content_type}; charset=utf-8` : att.content_type);
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(att.filename)}`,
  );
  res.sendFile(attachmentFilePath(channelId, attachmentId), { cacheControl: false, dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

filesRouter.get('/files/previews/:channelId/:file', async (req, res) => {
  const { channelId } = req.params;
  const m = /^(\d{1,20})\.webp$/.exec(String(req.params.file));
  if (!isSnowflake(channelId) || !m) throw notFound();
  if (!(await canSee(req.userId!, channelId))) throw notFound();
  secureHeaders(res);
  res.setHeader('Content-Type', 'image/webp');
  res.sendFile(previewFilePath(channelId, m[1]), { cacheControl: false }, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

// avatars/<user>/<key>.webp, banners/..., icons/<guild>/..., emojis/<id>.webp
const PUBLIC_DIRS = new Set(['avatars', 'banners', 'icons', 'emojis']);
const SAFE_PATH = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\.webp$/;

filesRouter.get('/files/:kind/*rest', (req, res) => {
  const kind = String(req.params.kind);
  const restParam = (req.params as any).rest;
  const rest = Array.isArray(restParam) ? restParam.join('/') : String(restParam ?? '');
  if (!PUBLIC_DIRS.has(kind) || !SAFE_PATH.test(rest)) throw notFound();
  const file = path.join(config.uploadDir, kind, rest);
  if (!file.startsWith(path.join(config.uploadDir, kind) + path.sep)) throw notFound();
  if (!fs.existsSync(file)) throw notFound();
  secureHeaders(res);
  res.setHeader('Content-Type', 'image/webp');
  res.sendFile(file, { cacheControl: false }, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});
