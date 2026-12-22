import type { ReactNode } from 'react';
import { create } from 'zustand';
import { sounds } from './sounds';

export type ModalSpec =
  | { type: 'createGuild' }
  | { type: 'invite'; guildId: string }
  | { type: 'createChannel'; guildId: string; parentId?: string | null; kind?: 'text' | 'voice' | 'category' }
  | { type: 'channelSettings'; channelId: string }
  | { type: 'guildSettings'; guildId: string; section?: string }
  | { type: 'userSettings'; section?: string }
  | { type: 'newDm'; addToChannelId?: string }
  | { type: 'image'; src: string; original?: string; name?: string }
  | { type: 'pins'; channelId: string }
  | { type: 'search'; channelId: string }
  | { type: 'nickname'; guildId: string; userId: string; back?: ModalSpec }
  | { type: 'moderate'; guildId: string; userId: string; action: 'timeout' | 'kick' | 'ban'; onDone?: () => void; back?: ModalSpec }
  | {
      type: 'confirm';
      /** where to go afterwards (Settings), instead of closing everything */
      back?: ModalSpec;
      title: string;
      body: ReactNode;
      confirmLabel: string;
      danger?: boolean;
      onConfirm: () => Promise<void> | void;
    };

export type SheetSpec = { type: 'friends' } | { type: 'people'; guildId: string | null; channelId?: string };

/** What the stream shows: everything, only chats, or one space (its id). */
export type Lens = 'all' | 'chats' | string;

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
  /** an optional button on the toast, e.g. "Try again" */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ProfileAnchor {
  userId: string;
  guildId: string | null;
  rect: { left: number; top: number; right: number; bottom: number };
  side?: 'left' | 'right';
}

interface UIState {
  modal: ModalSpec | null;
  toasts: Toast[];
  profile: ProfileAnchor | null;
  replying: Record<string, { messageId: string; ping: boolean } | undefined>;
  editing: string | null;
  /** the stream's filter */
  lens: Lens;
  /** the "jump to anything" box (Ctrl+K) */
  switcher: boolean;
  /** what the box starts with, when you began typing before it opened */
  switcherSeed: string;
  /** a new tab asked for the cursor in Find anything (when it asked, or 0) */
  findFocus: number;
  /** side panels: friends, people */
  sheet: SheetSpec | null;
  showMembers: boolean;
  voiceChatOpen: boolean;
  /** channel to jump to + highlight */
  jumpTo: { channelId: string; messageId: string } | null;
}

export const useUI = create<UIState>(() => ({
  modal: null,
  toasts: [],
  profile: null,
  replying: {},
  editing: null,
  lens: localStorage.getItem('themoon:lens') || 'all',
  switcher: false,
  switcherSeed: '',
  findFocus: 0,
  sheet: null,
  showMembers: true,
  voiceChatOpen: false,
  jumpTo: null,
}));

const set = useUI.setState;

export function openModal(m: ModalSpec) {
  if (!useUI.getState().modal) sounds.open();
  set({ modal: m, profile: null, sheet: null });
}

export function closeModal() {
  if (useUI.getState().modal) sounds.close();
  set({ modal: null });
}

let toastId = 0;
/** Show a toast. It hides itself after a few seconds (longer for errors and ones with a button;
 * hovering or focusing it pauses that; see layout/Toasts.tsx). Returns its id. */
export function toast(text: string, kind: Toast['kind'] = 'info', opts?: { action?: ToastAction }) {
  const id = ++toastId;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind, action: opts?.action }] }));
  return id;
}

export function dismissToast(id: number) {
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

export function toastError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  toast(msg, 'error');
}

export function openProfile(p: ProfileAnchor | null) {
  set({ profile: p });
}

export function setReplying(channelId: string, value: { messageId: string; ping: boolean } | undefined) {
  set((s) => ({ replying: { ...s.replying, [channelId]: value } }));
}

export function setEditing(id: string | null) {
  set({ editing: id });
}

export function setLens(lens: Lens) {
  if (useUI.getState().lens !== lens) sounds.nav();
  try {
    localStorage.setItem('themoon:lens', lens);
  } catch {
    /* ignore */
  }
  set({ lens });
}

export function openSheet(sheet: SheetSpec | null) {
  const had = !!useUI.getState().sheet;
  if (sheet && !had) sounds.open();
  else if (!sheet && had) sounds.close();
  set({ sheet, profile: null });
}

export function openSwitcher(open = true, seed = '') {
  if (open !== useUI.getState().switcher) (open ? sounds.open : sounds.close)();
  set({ switcher: open, switcherSeed: open ? seed : '', profile: null });
}

/** A new tab puts the cursor in Find anything, like a browser's address bar, so typing works at once. */
export function requestFindFocus() {
  set({ findFocus: Date.now() });
}

export function confirmDialog(opts: Omit<Extract<ModalSpec, { type: 'confirm' }>, 'type'>) {
  openModal({ type: 'confirm', ...opts });
}

/** Copies text. Falls back to the old copy command where the clipboard API is blocked
 * (some embedded browsers). Returns whether it worked. */
export async function copyText(text: string, label = 'Copied'): Promise<boolean> {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
  }
  if (ok) toast(label, 'success');
  else toast("This browser blocked copying. Select the link and press Ctrl+C.", 'error');
  return ok;
}
