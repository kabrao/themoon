import { create } from 'zustand';

/**
 * The chats you have open as tabs along the top, like a browser. Home ("Tonight") is always the
 * first tab and can't be closed; these are the rest, in the order you opened them. Kept per device.
 */
const KEY = 'themoon:tabs';
const MAX = 12;

function load(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export const useTabs = create<{ ids: string[] }>(() => ({ ids: load() }));

function save(ids: string[]) {
  useTabs.setState({ ids });
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* private mode */
  }
}

/** Opening a chat adds its tab (at the end), or keeps the one it has. */
export function openTab(id: string) {
  const ids = useTabs.getState().ids;
  if (ids.includes(id)) return;
  // too many: the oldest one you're not looking at makes room
  save([...ids, id].slice(-MAX));
}

/** Closes a tab. Returns the tab to show instead (its neighbour), or null for home. */
export function closeTab(id: string): string | null {
  const ids = useTabs.getState().ids;
  const i = ids.indexOf(id);
  if (i < 0) return null;
  const next = ids.filter((x) => x !== id);
  save(next);
  return next[Math.min(i, next.length - 1)] ?? null;
}

/** Drops tabs for chats that no longer exist (left a space, chat deleted). */
export function pruneTabs(exists: (id: string) => boolean) {
  const ids = useTabs.getState().ids;
  const next = ids.filter(exists);
  if (next.length !== ids.length) save(next);
}

export function moveTab(id: string, to: number) {
  const ids = useTabs.getState().ids.filter((x) => x !== id);
  ids.splice(Math.max(0, Math.min(to, ids.length)), 0, id);
  save(ids);
}
