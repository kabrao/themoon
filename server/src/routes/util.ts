import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request } from 'express';
import multer from 'multer';
import { Limits } from '../../../shared/types';
import { config } from '../config';
import { notFound } from '../lib/errors';
import { isSnowflake } from '../lib/snowflake';

export const tmpDir = path.join(os.tmpdir(), 'themoon-uploads');
fs.mkdirSync(tmpDir, { recursive: true });

const MB = 1024 * 1024;

/** Single image upload in field "file" (avatars, banners, icons, emojis). */
export const imageUpload = multer({
  dest: tmpDir,
  limits: { fileSize: config.maxImageUploadMb * MB, files: 1, fields: 10, fieldSize: 16 * 1024 },
}).single('file');

/** Message attachments in field "files" (+ a "payload_json" text field). */
export const messageUpload = multer({
  dest: tmpDir,
  limits: { fileSize: config.maxUploadMb * MB, files: Limits.MAX_ATTACHMENTS, fields: 10, fieldSize: 64 * 1024 },
}).array('files', Limits.MAX_ATTACHMENTS);

/** Read a snowflake route param, 404 if it isn't one. */
export function idParam(req: Request, name: string): string {
  const v = req.params[name];
  if (!isSnowflake(v)) throw notFound();
  return v as string;
}

/** For routes that accept "@me" in place of the caller's id. */
export function userParam(req: Request, name: string): string {
  const v = req.params[name];
  if (v === '@me') return req.userId!;
  if (!isSnowflake(v)) throw notFound();
  return v as string;
}
