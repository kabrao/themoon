const EPOCH = 1767225600000n;

export function snowflakeTime(id: string): number {
  try {
    return Number((BigInt(id) >> 22n) + EPOCH);
  } catch {
    return Date.now();
  }
}

/** Compare two snowflake strings numerically. */
export function snowCmp(a: string | null | undefined, b: string | null | undefined): number {
  const x = a ?? '0';
  const y = b ?? '0';
  if (x.length !== y.length) return x.length - y.length;
  return x < y ? -1 : x > y ? 1 : 0;
}

export const snowGt = (a: string | null | undefined, b: string | null | undefined) => snowCmp(a, b) > 0;

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
const shortDate = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' });
const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' });

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function formatTime(iso: string | number): string {
  return timeFmt.format(new Date(iso));
}

export function formatFull(iso: string | number): string {
  return fullFmt.format(new Date(iso));
}

export function formatDate(iso: string | number): string {
  return dateFmt.format(new Date(iso));
}

/** Just the time for today, otherwise the day the way friends say it: "Last night, 11:40 PM", "Dec 3, 2026, 7:15 PM" */
export function formatWhen(iso: string | number, now = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return timeFmt.format(d);
  return `${nightDay(iso, now)}, ${timeFmt.format(d)}`;
}

/** "Today at 3:04 PM", "Yesterday at …", or a date */
export function formatStamp(iso: string | number): string {
  const d = new Date(iso);
  const now = new Date();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return `Today at ${timeFmt.format(d)}`;
  if (sameDay(d, yest)) return `Yesterday at ${timeFmt.format(d)}`;
  return `${shortDate.format(d)} ${timeFmt.format(d)}`;
}

const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long' });

/** A day said the way friends say it at night: "Tonight", "Last night", "Thursday night", or a date. */
export function nightDay(iso: string | number, now = new Date()): string {
  const d = new Date(iso);
  const h = d.getHours();
  const evening = h >= 18 || h < 4;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return evening ? 'Tonight' : 'Today';
  if (sameDay(d, yest)) return evening ? 'Last night' : 'Yesterday';
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days > 0 && days < 6.5) return `${weekdayFmt.format(d)}${evening ? ' night' : ''}`;
  return dateFmt.format(d);
}

const dayMonth = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** When a timeout ends: "4:20 PM" today, "tomorrow at 4:20 PM", or "Thu, Dec 24 at 4:20 PM". */
export function timeoutEnds(iso: string | number): string {
  const d = new Date(iso);
  const now = new Date();
  const tom = new Date(now);
  tom.setDate(now.getDate() + 1);
  if (sameDay(d, now)) return timeFmt.format(d);
  if (sameDay(d, tom)) return `tomorrow at ${timeFmt.format(d)}`;
  return `${dayMonth.format(d)} at ${timeFmt.format(d)}`;
}

export function isSameDay(a: string | number, b: string | number) {
  return sameDay(new Date(a), new Date(b));
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s <= 1 ? 'a second' : `${s} seconds`;
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? 'a minute' : `${m} minutes`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h} hour${h === 1 ? '' : 's'}${rm ? ` ${rm} min` : ''}`;
}

export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return h ? `${h}:${mm}:${String(sec).padStart(2, '0')}` : `${mm}:${String(sec).padStart(2, '0')}`;
}

export function colorHex(n: number | null | undefined): string | undefined {
  if (n == null) return undefined;
  return '#' + n.toString(16).padStart(6, '0');
}

export function hexToInt(hex: string): number | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  return m ? parseInt(m[1], 16) : null;
}

export function plural(n: number, one: string, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Moon Base" -> "MB", "Nadia 🌙" -> "N" (letters and numbers only, never half an emoji) */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((w) => Array.from(w).filter((ch) => /[\p{L}\p{N}]/u.test(ch)))
    .filter((w) => w.length);
  if (!words.length) return Array.from(name.trim())[0] ?? '?';
  if (words.length === 1) return words[0].slice(0, 2).join('');
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('');
}

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/** Style for a slider (`<input type="range">`): how much of its track is filled, for the moon-colored part. */
export function rangeFill(value: number, min: number, max: number): React.CSSProperties {
  const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  return { ['--fill' as string]: `${pct}%` } as React.CSSProperties;
}
