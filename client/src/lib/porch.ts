import { displayName, type State } from './store';

/**
 * The porch (home-feel concept): what each friend is up to, and what time it is where they are.
 * Everything here reads data the client already has: presences, activities, custom statuses,
 * voice states and the messages loaded for the chat list's previews.
 */

const TZ_KEY = 'themoon:tz';

/** This device's own time zone. */
export const myTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
};

let tzMap: Record<string, string> | null = null;
function savedZones(): Record<string, string> {
  if (tzMap) return tzMap;
  try {
    tzMap = JSON.parse(localStorage.getItem(TZ_KEY) || '{}') as Record<string, string>;
  } catch {
    tzMap = {};
  }
  return tzMap;
}

/**
 * Someone's time zone. The server doesn't keep one yet: a user's `timezone` (once it exists, sent
 * by their own browser from Intl) wins, else a device-saved map `themoon:tz` ({ username or id: zone }).
 * Unknown = null, and the porch simply doesn't show their time.
 */
export function timeZoneOf(s: State, id: string): string | null {
  const u = s.users[id] as (State['users'][string] & { timezone?: string | null }) | undefined;
  if (u?.timezone) return u.timezone;
  const m = savedZones();
  return m[id] ?? (u ? m[u.username] : undefined) ?? null;
}

const fmt = new Map<string, Intl.DateTimeFormat>();
function clock(tz: string) {
  let f = fmt.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
    } catch {
      f = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
    }
    fmt.set(tz, f);
  }
  return f;
}

/** "4:10 AM" in that zone, or null when it's the same time as here (or unknown). */
export function theirTime(tz: string | null, now: number): string | null {
  if (!tz) return null;
  const there = clock(tz).format(now);
  const here = clock(myTimeZone()).format(now);
  return there === here ? null : there;
}

/** The hour (0-23) in that zone, for "asleep" vs "away". */
export function hourThere(tz: string | null, now: number): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz ?? myTimeZone(), hour: 'numeric', hourCycle: 'h23' });
  return Number(f.format(now)) % 24;
}

/** Plain text of a message for a one-line quote: mentions become names, custom emoji their name. */
function plain(s: State, content: string) {
  return content
    .replace(/<@!?(\d+)>/g, (_, id) => `@${displayName(s, id, null)}`)
    .replace(/<a?:(\w+):\d+>/g, ':$1:')
    .replace(/<#\d+>/g, '#topic')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/[*_~`>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The newest thing they said in any chat you share (that's loaded), within the last day. */
export function lastSaid(s: State, id: string, now: number): { text: string; where: string } | null {
  let best: { at: number; text: string; channelId: string } | null = null;
  for (const [cid, cm] of Object.entries(s.messages)) {
    const items = cm?.items;
    if (!items?.length) continue;
    for (let i = items.length - 1; i >= 0; i--) {
      const m = items[i];
      if (m.authorId !== id || (m.type !== 'default' && m.type !== 'reply') || !m.content.trim()) continue;
      const at = Date.parse(m.createdAt);
      if (!best || at > best.at) best = { at, text: m.content, channelId: cid };
      break;
    }
  }
  if (!best || now - best.at > 24 * 3600_000) return null;
  const text = plain(s, best.text);
  if (!text) return null;
  const ch = s.channels[best.channelId];
  const where = !ch ? '' : ch.guildId ? ch.name : '';
  return { text, where };
}

export type Doing =
  | { kind: 'listening'; text: string }
  | { kind: 'said'; text: string; where: string }
  | { kind: 'status'; text: string }
  | { kind: 'quiet'; text: string };

/** One short line about what they're up to: what they play, their own words, or what they said last. */
export function doing(s: State, id: string, now: number, opts: { preferSaid?: boolean } = {}): Doing | null {
  const a = s.activities[id];
  if (a) return { kind: 'listening', text: `${a.kind === 'watching' ? 'Watching' : 'Listening to'} ${a.title}${a.by ? ` by ${a.by}` : ''}` };
  const status = s.users[id]?.customStatus?.trim();
  const said = lastSaid(s, id, now);
  if (opts.preferSaid && said) return { kind: 'said', ...said };
  if (status) return { kind: 'status', text: status };
  if (said) return { kind: 'said', ...said };
  return null;
}
