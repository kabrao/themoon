// Time-sortable 64-bit IDs (like Discord's): 42 bits of ms since 2026-01-01, 10 bits worker, 12 bits sequence.
const EPOCH = 1767225600000n;
const WORKER = BigInt(Number(process.env.WORKER_ID || 1) & 0x3ff);

let lastMs = 0n;
let seq = 0n;

export function snowflake(): string {
  let now = BigInt(Date.now());
  if (now < lastMs) now = lastMs; // clock went backwards: keep moving forward
  if (now === lastMs) {
    seq = (seq + 1n) & 0xfffn;
    if (seq === 0n) now = lastMs + 1n; // 4096 ids in one ms: borrow the next ms
  } else {
    seq = 0n;
  }
  lastMs = now;
  return (((now - EPOCH) << 22n) | (WORKER << 12n) | seq).toString();
}

export function snowflakeTime(id: string): number {
  return Number((BigInt(id) >> 22n) + EPOCH);
}

export function isSnowflake(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9]{1,20}$/.test(v);
}
