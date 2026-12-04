import { getPrefs } from './prefs';
import { serviceWorker } from './push';
import { getState, isUnread } from './store';

// Which channel the user is looking at right now (set by ChannelView).
let viewing: string | null = null;
export function setViewingChannel(id: string | null) {
  viewing = id;
}
export function getViewingChannel() {
  return viewing;
}

export function windowFocused(): boolean {
  return document.visibilityState === 'visible' && document.hasFocus();
}

export function isLookingAt(channelId: string): boolean {
  return viewing === channelId && windowFocused();
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

export function desktopNotify(opts: { title: string; body: string; icon?: string | null; tag?: string; url?: string; onClick?: () => void }) {
  if (!getPrefs().desktopNotifications) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(opts.title, {
      body: opts.body.slice(0, 200),
      icon: opts.icon ?? '/icon-192.png',
      tag: opts.tag,
      silent: true,
    });
    n.onclick = () => {
      window.focus();
      opts.onClick?.();
      n.close();
    };
  } catch {
    // Phones only allow notifications from the service worker (tapping it opens opts.url).
    void serviceWorker().then((reg) =>
      reg?.showNotification(opts.title, {
        body: opts.body.slice(0, 200),
        icon: opts.icon ?? '/icon-192.png',
        tag: opts.tag,
        silent: true,
        data: { url: opts.url ?? '/channels/@me' },
      }),
    ).catch(() => {});
  }
}

/** "(3) TheMoon" style title with the unread mention count */
export function updateTitle() {
  const s = getState();
  let mentions = 0;
  let unread = false;
  for (const [cid, rs] of Object.entries(s.readStates)) {
    if (s.channels[cid]) mentions += rs.mentionCount;
  }
  for (const id of Object.keys(s.channels)) {
    if (s.channels[id].type !== 'category' && s.channels[id].type !== 'voice' && isUnread(s, id)) {
      unread = true;
      break;
    }
  }
  const name = s.config?.appName ?? 'TheMoon';
  document.title = mentions > 0 ? `(${mentions}) ${name}` : unread ? `• ${name}` : name;
  (window as any).themoonDesktop?.setBadge?.(mentions);
}
