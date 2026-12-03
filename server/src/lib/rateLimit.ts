import type { NextFunction, Request, Response } from 'express';
import { tooMany } from './errors';

// Simple in-memory fixed-window limiter. Fine for a single server.
const buckets = new Map<string, { count: number; resetAt: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 60_000).unref();

/** Returns true if the action is allowed. */
export function hit(bucket: string, key: string, max: number, windowMs: number): boolean {
  const id = `${bucket}:${key}`;
  const now = Date.now();
  let b = buckets.get(id);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(id, b);
  }
  b.count++;
  return b.count <= max;
}

export function resetBucket(bucket: string, key: string) {
  buckets.delete(`${bucket}:${key}`);
}

export function limit(opts: {
  bucket: string;
  max: number;
  windowMs: number;
  key?: (req: Request) => string;
  message?: string;
}) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = opts.key ? opts.key(req) : req.userId || req.ip || 'unknown';
    if (!hit(opts.bucket, key, opts.max, opts.windowMs)) return next(tooMany(opts.message));
    next();
  };
}
