import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { log } from './log';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, code?: string) => new HttpError(400, msg, code);
export const unauthorized = (msg = 'You need to log in.') => new HttpError(401, msg, 'unauthorized');
export const forbidden = (msg = "You don't have permission to do that.") => new HttpError(403, msg, 'forbidden');
export const notFound = (msg = 'Not found.') => new HttpError(404, msg, 'not_found');
export const conflict = (msg: string, code?: string) => new HttpError(409, msg, code);
export const tooMany = (msg = 'Slow down a little and try again in a moment.') => new HttpError(429, msg, 'rate_limited');

function formatZodError(err: z.ZodError): string {
  const issue = err.issues[0];
  if (!issue) return 'Invalid request.';
  const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
  return `${where}${issue.message}`;
}

/** Validate input with a zod schema; throws a 400 with a readable message. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest(formatZodError(r.error), 'invalid_body');
  return r.data;
}

export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  // multer errors
  if (err?.name === 'MulterError') {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'That file is too big.'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Too many files.'
          : 'Upload failed.';
    res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: msg, code: err.code });
    return;
  }
  // body-parser errors
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request too large.' });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON.' });
    return;
  }
  log.error(`${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
}
