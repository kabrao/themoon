import { create } from 'zustand';

/**
 * Tabs along the top, exactly like a browser's. Every tab is equal: each one remembers where it
 * is (home, or a chat, topic or room) and the address bar always shows the open tab's place.
 * Going somewhere (a chat in All chats, a planet, a search result, a notification) moves the open
 * tab there. "+" opens a new tab on home. Kept per device in localStorage.
 */
export const HOME = '/channels/@me';
const KEY = 'themoon:tabs:v2';
const OLD_KEY = 'themoon:tabs';
const MAX = 24;

export interface Tab {
  id: string;
  path: string;
}
interface TabsState {
  tabs: Tab[];
  active: string;
}

let n = 0;
const newId = () => `t${Date.now().toString(36)}${(n++).toString(36)}`;
const homeTab = (): Tab => ({ id: newId(), path: HOME });

/** The chat a tab shows, or null for home (or a space that hasn't picked a topic yet). */
export function tabChannel(path: string): string | null {
  const m = /^\/channels\/[^/]+\/([^/?#]+)/.exec(path);
  return m ? m[1] : null;
}

function load(): TabsState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.tabs)) {
      const tabs = (v.tabs as unknown[])
        .filter((t): t is Tab => !!t && typeof (t as Tab).id === 'string' && typeof (t as Tab).path === 'string' && (t as Tab).path.startsWith('/channels/'))
        .slice(0, MAX);
      if (tabs.length) return { tabs, active: tabs.some((t) => t.id === v.active) ? v.active : tabs[0].id };
    }
    // 1.11.8 kept a pinned home tab plus a list of chat ids. Bring them over as plain tabs.
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? '[]');
    if (Array.isArray(old) && old.length) {
      const home = homeTab();
      const tabs = [home, ...old.filter((x): x is string => typeof x === 'string').slice(0, MAX - 1).map((id) => ({ id: newId(), path: `/channels/@me/${id}` }))];
      // the paths of topics get fixed (with their space) the first time each tab is opened
      return { tabs, active: home.id };
    }
  } catch {
    /* fall through */
  }
  const home = homeTab();
  return { tabs: [home], active: home.id };
}

export const useTabs = create<TabsState>(() => load());

function save(next: TabsState) {
  useTabs.setState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
}

export const activeTab = (): Tab => {
  const { tabs, active } = useTabs.getState();
  return tabs.find((t) => t.id === active) ?? tabs[0];
};

/** The address changed (you went somewhere): the open tab is there now. */
export function setActivePath(path: string) {
  const s = useTabs.getState();
  const cur = s.tabs.find((t) => t.id === s.active);
  if (!cur || cur.path === path) return;
  save({ ...s, tabs: s.tabs.map((t) => (t.id === cur.id ? { ...t, path } : t)) });
}

/** A new tab on home, opened right after the current one. Returns its path. */
export function newTab(): string | null {
  const s = useTabs.getState();
  if (s.tabs.length >= MAX) return null;
  const tab = homeTab();
  const i = s.tabs.findIndex((t) => t.id === s.active);
  const tabs = [...s.tabs];
  tabs.splice(i + 1, 0, tab);
  save({ tabs, active: tab.id });
  return tab.path;
}

/** Makes a tab the open one. Returns where to go. */
export function activateTab(id: string): string | null {
  const s = useTabs.getState();
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab) return null;
  if (s.active !== id) save({ ...s, active: id });
  return tab.path;
}

/** The next (or previous) tab, wrapping around, for Ctrl+Tab. Returns where to go. */
export function cycleTab(step: 1 | -1): string | null {
  const s = useTabs.getState();
  if (s.tabs.length < 2) return null;
  const i = s.tabs.findIndex((t) => t.id === s.active);
  const next = s.tabs[(i + step + s.tabs.length) % s.tabs.length];
  return activateTab(next.id);
}

/**
 * Closes a tab. Closing the open one opens its neighbour (the one to the right, or the left at
 * the end), and closing the last tab leaves a fresh one on home. Returns where to go, or null
 * when the open tab didn't change.
 */
export function closeTab(id: string): string | null {
  const s = useTabs.getState();
  const i = s.tabs.findIndex((t) => t.id === id);
  if (i < 0) return null;
  let tabs = s.tabs.filter((t) => t.id !== id);
  if (!tabs.length) tabs = [homeTab()];
  if (id !== s.active) {
    save({ ...s, tabs });
    return null;
  }
  const next = tabs[Math.min(i, tabs.length - 1)];
  save({ tabs, active: next.id });
  return next.path;
}

/** Tabs on chats that are gone (you left the space, the chat was deleted) go back home. */
export function pruneTabs(exists: (channelId: string) => boolean) {
  const s = useTabs.getState();
  let changed = false;
  const tabs = s.tabs.map((t) => {
    const id = tabChannel(t.path);
    if (!id || exists(id)) return t;
    changed = true;
    return { ...t, path: HOME };
  });
  if (changed) save({ ...s, tabs });
}

export function moveTab(id: string, to: number) {
  const s = useTabs.getState();
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab) return;
  const tabs = s.tabs.filter((t) => t.id !== id);
  tabs.splice(Math.max(0, Math.min(to, tabs.length)), 0, tab);
  save({ ...s, tabs });
}

// Where you were scrolled in each chat, per tab, for this visit (from the top), unless you were at the bottom.
const scrolls = new Map<string, number>();
export function rememberScroll(channelId: string, top: number, atBottom: boolean) {
  const key = `${useTabs.getState().active}:${channelId}`;
  if (atBottom) scrolls.delete(key);
  else scrolls.set(key, top);
}
export function recallScroll(channelId: string): number | null {
  return scrolls.get(`${useTabs.getState().active}:${channelId}`) ?? null;
}
