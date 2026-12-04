import { get, post } from './api';
import { getPrefs, usePrefs } from './prefs';

// Web push: lets the server send notifications (DMs, mentions, calls) while TheMoon is closed,
// on phones and in browsers. Follows the "Desktop notifications" setting and each server's
// notification level. The desktop app shows its own notifications, so it doesn't use this.

const isDesktopApp = () => Boolean((window as any).themoonDesktop);

function supported(): boolean {
  return (
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    !isDesktopApp()
  );
}

let registration: Promise<ServiceWorkerRegistration | null> | null = null;

/** Register /sw.js once (web only). Also used to show notifications on phones, where `new Notification()` isn't allowed. */
export function serviceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator) || !window.isSecureContext || isDesktopApp()) return Promise.resolve(null);
  registration ??= navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
    console.warn('service worker failed', err);
    return null;
  });
  return registration;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

let running: Promise<void> | null = null;
let again = false;

/** Make the server's list match this browser's settings. Safe to call often. */
export function syncPush(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = doSync()
    .catch((err) => console.warn('push setup failed', err))
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        void syncPush();
      }
    });
  return running;
}

async function doSync() {
  if (!supported()) return;
  const reg = await serviceWorker();
  if (!reg) return;
  const want = getPrefs().desktopNotifications && Notification.permission === 'granted';
  let sub = await reg.pushManager.getSubscription();
  if (!want) {
    if (sub) {
      await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
    return;
  }
  if (!sub) {
    const { publicKey } = await get<{ publicKey: string | null }>('/push/key');
    if (!publicKey) return;
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }
  const json = sub.toJSON();
  await post('/push/subscribe', { endpoint: json.endpoint, keys: json.keys, guildNotify: getPrefs().guildNotify });
}

let started = false;

/** Call once after login. navigate: moves the app to a page when a notification is tapped. */
export function startPush(navigate: (path: string) => void) {
  if (started) return;
  started = true;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = e.data;
      if (d?.type === 'themoon:open' && typeof d.path === 'string' && d.path.startsWith('/')) navigate(d.path);
    });
  }
  usePrefs.subscribe((p, prev) => {
    if (p.desktopNotifications !== prev.desktopNotifications || p.guildNotify !== prev.guildNotify) void syncPush();
  });
}
