import { get } from './api';
import { hasUnsentDrafts } from './drafts';
import { getState } from './store';
import type { AppConfig } from './types';

// Keeps open tabs (and the desktop app, which loads this website) on the newest version.
// After a release the old code's lazily loaded files are gone from the server, so a tab that
// has been open for days would break the first time it needs one. Two fixes:
// 1. if loading such a file fails, reload once to get the new version;
// 2. after reconnecting, if the server runs a newer version, reload the next time the page
//    is in the background, you're not in a voice call and nothing typed is waiting to be sent.

const LOADED_VERSION_KEY = 'themoon:reloaded-at';
let loadedVersion: string | null = null;
let newerAvailable = false;
let inCall: () => boolean = () => false;

function reloadNow() {
  // Never loop: at most one automatic reload a minute.
  const last = Number(sessionStorage.getItem(LOADED_VERSION_KEY) || 0);
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem(LOADED_VERSION_KEY, String(Date.now()));
  location.reload();
}

/** Something typed but not sent yet? (Don't throw it away.) */
function hasUnsentText(): boolean {
  for (const el of document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input[type="text"], [contenteditable="true"]')) {
    const v = 'value' in el ? el.value : (el as HTMLElement).textContent;
    if (v && v.trim()) return true;
  }
  return false;
}

/** Drafts in other rooms, attached files, or messages still sending (or failed, waiting for Retry)? */
function hasUnsentWork(): boolean {
  if (hasUnsentDrafts()) return true;
  for (const cm of Object.values(getState().messages)) {
    if (cm.items.some((m) => m.pending || m.failed)) return true;
  }
  return false;
}

function maybeReload() {
  if (newerAvailable && document.visibilityState === 'hidden' && !inCall() && !hasUnsentText() && !hasUnsentWork()) reloadNow();
}

/** Call once at startup. isInCall: whether a voice/video call is active (never reload during one). */
export function startFreshness(isInCall: () => boolean) {
  inCall = isInCall;
  window.addEventListener('vite:preloadError', (e) => {
    e.preventDefault();
    reloadNow();
  });
  document.addEventListener('visibilitychange', maybeReload);
}

/** The version this page was loaded with (from the first /api/config). */
export function setLoadedVersion(v: string | undefined) {
  if (v && !loadedVersion) loadedVersion = v;
}

/** After a reconnect: has the server been updated since this page loaded? */
export async function checkForNewVersion() {
  if (!loadedVersion || newerAvailable) return;
  try {
    const cfg = await get<AppConfig>('/config');
    if (cfg.version && cfg.version !== loadedVersion) {
      newerAvailable = true;
      maybeReload();
    }
  } catch {
    /* try again on the next reconnect */
  }
}
