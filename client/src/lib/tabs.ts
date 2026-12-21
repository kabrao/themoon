import type { DragEvent } from 'react';
import { create } from 'zustand';
import { requestFindFocus } from './ui';

/**
 * The top left: a locked "Tonight" button that always takes you home, then your tabs, like a
 * browser's. By default no tab is open (active is null: you're on Tonight). Each tab remembers
 * where it is (home, or a chat, topic or room). Going somewhere moves the open tab there. Going
 * to a chat from Tonight stays on Tonight (no tab is made for it, and Tonight keeps its name):
 * only "+" or dropping a chat on the tab row makes a tab. Kept per device in localStorage.
 */
export const HOME = '/channels/@me';
const KEY = 'themoon:tabs:v4';
// Before 1.11.23 every chat opened from Tonight made a tab by itself. Those piled up, so the tabs
// start fresh once; the old lists are left alone in storage.

const MAX = 24;

export interface Tab {
  id: string;
  path: string;
}
interface TabsState {
  tabs: Tab[];
  /** The open tab, or null when you're on the Tonight button. */
  active: string | null;
}

let n = 0;
const newId = () => `t${Date.now().toString(36)}${(n++).toString(36)}`;
const homeTab = (): Tab => ({ id: newId(), path: HOME });
const validTabs = (list: unknown): Tab[] =>
  (Array.isArray(list) ? list : [])
    .filter((t): t is Tab => !!t && typeof (t as Tab).id === 'string' && typeof (t as Tab).path === 'string' && (t as Tab).path.startsWith('/channels/'))
    .slice(0, MAX);

/** The chat a tab shows, or null for home (or a space that hasn't picked a topic yet). */
export function tabChannel(path: string): string | null {
  const m = /^\/channels\/[^/]+\/([^/?#]+)/.exec(path);
  return m ? m[1] : null;
}

function load(): TabsState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.tabs)) {
      const tabs = validTabs(v.tabs);
      return { tabs, active: tabs.some((t) => t.id === v.active) ? v.active : null };
    }
  } catch {
    /* fall through */
  }
  return { tabs: [], active: null };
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

/** The open tab, or null on Tonight. */
export const activeTab = (): Tab | null => {
  const { tabs, active } = useTabs.getState();
  return tabs.find((t) => t.id === active) ?? null;
};

/**
 * The address changed (you went somewhere): the open tab is there now. On Tonight nothing changes:
 * you stay on Tonight, wherever you go, and no tab is made.
 */
export function setActivePath(path: string) {
  const s = useTabs.getState();
  const cur = s.tabs.find((t) => t.id === s.active);
  if (!cur) return;
  if (cur.path === path) return;
  save({ ...s, tabs: s.tabs.map((t) => (t.id === cur.id ? { ...t, path } : t)) });
}

/** The Tonight button: no tab open, home. Returns where to go. */
export function goTonight(): string {
  const s = useTabs.getState();
  if (s.active !== null) save({ ...s, active: null });
  return HOME;
}

/** A new tab on home, opened right after the current one. Returns its path. */
export function newTab(): string | null {
  const s = useTabs.getState();
  if (s.tabs.length >= MAX) return null;
  const tab = homeTab();
  const i = s.tabs.findIndex((t) => t.id === s.active);
  const tabs = [...s.tabs];
  tabs.splice(i < 0 ? tabs.length : i + 1, 0, tab);
  save({ tabs, active: tab.id });
  return tab.path;
}

/**
 * A chat dropped on the tab row: a new tab for it at that spot (or its own tab, if it already has
 * one), and it becomes the open tab. Returns where to go.
 */
export function dropChatTab(path: string, at?: number): string | null {
  const s = useTabs.getState();
  const id = tabChannel(path);
  const open = id ? s.tabs.find((t) => tabChannel(t.path) === id) : null;
  if (open) {
    const tabs = s.tabs.filter((t) => t.id !== open.id);
    tabs.splice(Math.max(0, Math.min(at ?? tabs.length, tabs.length)), 0, open);
    save({ tabs, active: open.id });
    return open.path;
  }
  if (s.tabs.length >= MAX) return null;
  const tab = { id: newId(), path };
  const tabs = [...s.tabs];
  tabs.splice(Math.max(0, Math.min(at ?? tabs.length, tabs.length)), 0, tab);
  save({ tabs, active: tab.id });
  return tab.path;
}

/** "+" and Ctrl+T: a new tab, with the cursor waiting in Find anything. Returns its path. */
export function openNewTab(): string | null {
  const path = newTab();
  if (path) requestFindFocus();
  return path;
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
  // Tonight sits before the first tab in the cycle
  const ring: (string | null)[] = [null, ...s.tabs.map((t) => t.id)];
  if (ring.length < 2) return null;
  const i = ring.indexOf(s.active);
  const next = ring[(i + step + ring.length) % ring.length];
  return next === null ? goTonight() : activateTab(next);
}

/**
 * Closes a tab. Closing the open one opens its neighbour (the one to the right, or the left at
 * the end), and closing the last tab goes back to Tonight. Returns where to go, or null when the
 * open tab didn't change.
 */
export function closeTab(id: string): string | null {
  const s = useTabs.getState();
  const i = s.tabs.findIndex((t) => t.id === id);
  if (i < 0) return null;
  const tabs = s.tabs.filter((t) => t.id !== id);
  if (id !== s.active) {
    save({ ...s, tabs });
    return null;
  }
  if (!tabs.length) {
    save({ tabs, active: null });
    return HOME;
  }
  const next = tabs[Math.min(i, tabs.length - 1)];
  save({ tabs, active: next.id });
  return next.path;
}

/** Closes every tab but the open one (the phone's tab list). */
export function closeOtherTabs() {
  const s = useTabs.getState();
  if (s.active === null) return;
  save({ tabs: s.tabs.filter((t) => t.id === s.active), active: s.active });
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
  const key = `${useTabs.getState().active ?? 'tonight'}:${channelId}`;
  if (atBottom) scrolls.delete(key);
  else scrolls.set(key, top);
}
export function recallScroll(channelId: string): number | null {
  return scrolls.get(`${useTabs.getState().active ?? 'tonight'}:${channelId}`) ?? null;
}

// ------------------------------------------------------------------ dragging a chat to the tab row

/** The kind of data a dragged chat carries (its address), so only the tab row takes it. */
export const CHAT_DRAG = 'application/x-themoon-chat';
export const TAB_DRAG = 'application/x-themoon-tab';
/** True while a chat is being dragged, so the tab row can show where it would go. */
export const useChatDrag = create<{ on: boolean }>(() => ({ on: false }));

/** Spread on a chat row, topic or room to let it be dragged onto the tab row. */
export function chatDragProps(path: string | null) {
  if (!path) return {};
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(CHAT_DRAG, path);
      e.dataTransfer.effectAllowed = 'copyMove';
      useChatDrag.setState({ on: true });
    },
    onDragEnd: () => useChatDrag.setState({ on: false }),
  };
}
