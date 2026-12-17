import * as webpush from 'web-push';
import { config } from './config';
import { one, q } from './db';
import { log } from './lib/log';
import { isActive } from './realtime';

// Web push: notifications on phones and browsers while TheMoon isn't open.
// The VAPID key pair is made on first start and kept in the database, so there's nothing to configure.

let ready: Promise<string | null> | null = null;

async function loadKeys(): Promise<string | null> {
  try {
    let pub = (await one<{ value: string }>("select value from app_settings where key = 'vapid_public'"))?.value;
    let priv = (await one<{ value: string }>("select value from app_settings where key = 'vapid_private'"))?.value;
    if (!pub || !priv) {
      const keys = webpush.generateVAPIDKeys();
      await q(
        `insert into app_settings (key, value) values ('vapid_public', $1), ('vapid_private', $2)
         on conflict (key) do nothing`,
        [keys.publicKey, keys.privateKey],
      );
      // Another instance may have won the race: read back what's stored.
      pub = (await one<{ value: string }>("select value from app_settings where key = 'vapid_public'"))!.value;
      priv = (await one<{ value: string }>("select value from app_settings where key = 'vapid_private'"))!.value;
    }
    // The subject must be https: or mailto: (only local development runs on plain http).
    const subject = config.publicUrl.startsWith('https://') ? config.publicUrl : 'mailto:admin@themoon.invalid';
    webpush.setVapidDetails(subject, pub, priv);
    return pub;
  } catch (err) {
    log.warn('web push unavailable', err);
    ready = null; // try again next time
    return null;
  }
}

export function pushPublicKey(): Promise<string | null> {
  ready ??= loadKeys();
  return ready;
}

export interface PushPayload {
  title: string;
  body: string;
  /** page to open when the notification is tapped */
  url: string;
  /** notifications with the same tag replace each other (one per channel) */
  tag: string;
  /** keep it on screen until tapped (calls) */
  urgent?: boolean;
}

type SubRow = { endpoint: string; user_id: string; p256dh: string; auth: string; guild_notify: Record<string, string> };

/** People with a browser set to "all messages" for this server (caller checks they can see the channel). */
export async function allLevelSubscribers(guildId: string): Promise<string[]> {
  const rows = await q<{ user_id: string }>(
    "select distinct user_id from push_subscriptions where guild_notify->>($1::text) = 'all'",
    [guildId],
  );
  return rows.map((r) => r.user_id);
}

/**
 * Send a notification to people who aren't actively using TheMoon right now (anyone with it open and
 * in use already gets an in-app notification; a desktop app idling in the tray doesn't count). guildId applies each browser's per-server setting ("none" skips it).
 */
export async function pushToUsers(userIds: string[], payload: PushPayload, opts: { guildId?: string | null; authorId?: string; mentioned?: Set<string> } = {}) {
  const ids = [...new Set(userIds)].filter((id) => id !== opts.authorId && !isActive(id));
  if (!ids.length || !(await pushPublicKey())) return;
  const { guildId } = opts;
  const rows = await q<SubRow>(
    `select s.* from push_subscriptions s join users u on u.id = s.user_id
      where s.user_id = any($1::bigint[]) and u.status <> 'dnd' and not u.disabled`,
    [ids],
  );
  const body = JSON.stringify({ ...payload, body: payload.body.slice(0, 200) });
  await Promise.all(
    rows.map(async (s) => {
      const level = guildId ? (s.guild_notify?.[guildId] ?? 'mentions') : 'mentions';
      if (level === 'none') return;
      // Someone added only because another of their browsers is on "all messages".
      if (opts.mentioned && !opts.mentioned.has(s.user_id) && level !== 'all') return;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
          TTL: payload.urgent ? 60 : 4 * 3600,
          urgency: payload.urgent ? 'high' : 'normal',
          topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined,
          timeout: 10_000,
        });
      } catch (err: any) {
        // 404/410: the browser dropped this subscription (uninstalled, cleared data...).
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await q('delete from push_subscriptions where endpoint = $1', [s.endpoint]).catch(() => {});
        } else {
          log.warn(`push failed (${err?.statusCode ?? err?.message ?? 'error'})`);
        }
      }
    }),
  );
}
