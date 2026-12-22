import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '../../lib/format';
import { displayName, useStore } from '../../lib/store';
import { Avatar } from '../Avatar';
import { personMenuItems } from '../profile/personMenu';
import { lastInputWasKeyboard, reducedMotion, useDialogFocus, type MenuItem } from './index';

// ------------------------------------------------------------------ Touch or mouse?
// Phones get a sheet from the bottom edge; a mouse keeps the menu at the pointer. We go by what the
// person last pressed with, not the window size, so a narrow desktop window keeps its menus.

let lastPointer = 'mouse';
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => (lastPointer = e.pointerType || 'mouse'), true);
  window.addEventListener('touchstart', () => (lastPointer = 'touch'), { capture: true, passive: true });
}
export function lastPointerWasTouch() {
  return lastPointer === 'touch' || lastPointer === 'pen';
}

// ------------------------------------------------------------------ The sheet

const OPEN_MS = 280;
const CLOSE_MS = 200;

/** A row inside the sheet calls this to play the sheet's exit, then run its action. */
const SheetCloseCtx = createContext<(then?: () => void) => void>((then) => then?.());
export const useSheetClose = () => useContext(SheetCloseCtx);

/**
 * A panel that rises from the bottom edge on phones: a grabber, drag down or tap outside to close,
 * Escape, keyboard focus kept inside, and room for the home indicator. Quiet motion: it slides up
 * on the glide curve and drops back quicker; with reduced motion it just appears and goes.
 */
export function BottomSheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState(false);
  const [drag, setDrag] = useState(0);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const after = useRef<(() => void) | undefined>(undefined);

  // focus moves in (quietly, unless a key opened it), Tab stays inside, and goes back on close
  useDialogFocus(ref, (root) => (lastInputWasKeyboard() ? root.querySelector<HTMLElement>('button:not([disabled])') : root));

  const close = useCallback((then?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    after.current = then;
    const finish = () => {
      onCloseRef.current();
      after.current?.();
    };
    if (reducedMotion()) {
      finish();
      return;
    }
    setClosing(true);
    setTimeout(finish, CLOSE_MS);
  }, []);

  // the list scrolls with a finger only when it's taller than the sheet; otherwise a finger anywhere drags
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const check = () => setOverflows(sc.scrollHeight > sc.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(sc);
    if (sc.firstElementChild) ro.observe(sc.firstElementChild);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    // start below the edge, then rise on the next frame
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || closingRef.current) return;
      // a dialog opened on top of the sheet handles its own Escape
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== ref.current) return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);

  // Drag down to close. The grabber and header always drag; the rest drags when its list is at the top.
  const g = useRef<{ id: number; y0: number; y: number; t: number; v: number; on: boolean } | null>(null);
  const dragged = useRef(false);
  // The finger that held the message is still down when the sheet appears, and lifting it sends a
  // click to whatever is under it now. Only a press that starts after the sheet is up counts.
  const pressed = useRef(false);
  const fresh = (e: React.MouseEvent) => pressed.current || e.detail === 0;
  const onPointerDown = (e: React.PointerEvent) => {
    pressed.current = true;
    if (e.pointerType === 'mouse' && !(e.target as HTMLElement).closest('[data-sheet-grab]')) return;
    const sc = scroller.current;
    if (sc && overflows && sc.contains(e.target as Node)) return;
    g.current = { id: e.pointerId, y0: e.clientY, y: e.clientY, t: e.timeStamp, v: 0, on: false };
    dragged.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dy = e.clientY - s.y0;
    if (!s.on) {
      if (dy < 6) return;
      s.on = true;
      dragged.current = true;
      ref.current?.setPointerCapture(e.pointerId);
    }
    const dt = Math.max(1, e.timeStamp - s.t);
    s.v = (e.clientY - s.y) / dt;
    s.y = e.clientY;
    s.t = e.timeStamp;
    setDrag(Math.max(0, dy));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || !s.on) return;
    const h = ref.current?.offsetHeight ?? 400;
    const dy = e.clientY - s.y0;
    if (dy > Math.min(120, h * 0.3) || s.v > 0.6) close();
    else setDrag(0);
  };

  const height = ref.current?.offsetHeight ?? 600;
  const offset = closing || !shown ? '100%' : `${drag}px`;
  const dragging = !!g.current?.on;
  const veil = closing || !shown ? 0 : Math.max(0, 1 - drag / height);

  return createPortal(
    <div className="fixed inset-0 z-[65]" style={{ touchAction: 'none' }}>
      <div
        aria-hidden
        className="absolute inset-0 bg-night-0/60"
        style={{
          opacity: veil,
          transition: dragging ? 'none' : `opacity ${closing ? CLOSE_MS : OPEN_MS}ms var(--ease-glide)`,
        }}
        onPointerDown={() => (pressed.current = true)}
        onClick={(e) => fresh(e) && close()}
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-sheet
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        // a drag that started on a row doesn't also press it
        onClickCapture={(e) => {
          if (dragged.current || !fresh(e)) {
            e.stopPropagation();
            e.preventDefault();
            dragged.current = false;
          }
        }}
        className={cn('action-sheet absolute inset-x-0 bottom-0 mx-auto w-full max-w-[520px] outline-none flex flex-col', closing && 'pointer-events-none')}
        style={{
          transform: `translateY(${offset})`,
          transition: dragging ? 'none' : `transform ${closing ? CLOSE_MS : OPEN_MS}ms ${closing ? 'var(--ease-exit)' : 'var(--ease-glide)'}`,
        }}
      >
        <div data-sheet-grab className="shrink-0 flex justify-center pt-2 pb-1 cursor-grab" aria-hidden>
          <span className="w-9 h-1 rounded-full bg-[var(--line-strong)]" />
        </div>
        <div ref={scroller} className="action-sheet-body min-h-0 overflow-y-auto overscroll-contain scroll-thin" style={{ touchAction: overflows ? 'pan-y' : 'none' }}>
          <SheetCloseCtx.Provider value={close}>{children}</SheetCloseCtx.Provider>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Rows

/** Rows in groups: a separator starts a new group, and red rows (remove, ban) get a group of their
 * own after the rest, so different kinds of action never touch. A heading item captions the group
 * that follows it. */
export function SheetMenu({ items, className }: { items: MenuItem[]; className?: string }) {
  const groups: { caption?: string; rows: MenuItem[] }[] = [{ rows: [] }];
  const last = () => groups[groups.length - 1];
  for (const it of items) {
    if (it.separator) groups.push({ rows: [] });
    else if (it.heading) {
      if (last().rows.length) groups.push({ rows: [] });
      last().caption = it.heading;
    } else {
      const rows = last().rows;
      if (it.danger && rows.length && !rows[rows.length - 1].danger) groups.push({ rows: [it] });
      else rows.push(it);
    }
  }
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {groups
        .filter((gr) => gr.rows.length)
        .map((gr, i) => (
          <div key={i}>
            {gr.caption ? <div className="px-4 pt-2 pb-1.5 text-[14.5px] font-medium text-shade select-none">{gr.caption}</div> : null}
            <SheetGroup>
              {gr.rows.map((it, j) => (
                <SheetRow key={j} item={it} />
              ))}
            </SheetGroup>
          </div>
        ))}
    </div>
  );
}

export function SheetGroup({ children }: { children: ReactNode }) {
  return <div className="sheet-group rounded-card overflow-hidden">{children}</div>;
}

export function SheetRow({ item, trailing, lead, keepOpen }: { item: MenuItem; trailing?: ReactNode; lead?: ReactNode; keepOpen?: boolean }) {
  const close = useSheetClose();
  return (
    <button
      type="button"
      disabled={item.disabled}
      onClick={() => (keepOpen ? item.onClick?.() : close(item.onClick))}
      className={cn(
        'sheet-row w-full min-h-12 flex items-center gap-3.5 px-4 text-left text-[15px] disabled:opacity-40',
        item.danger ? 'text-rose' : 'text-regolith',
      )}
    >
      {lead ?? (item.icon ? <span className={cn('w-6 flex justify-center shrink-0', item.danger ? 'text-rose' : 'text-shade')} aria-hidden>{item.icon}</span> : null)}
      <span className="flex-1 min-w-0 truncate">{item.label}</span>
      {item.hint ? <span className="text-[14.5px] text-shade shrink-0">{item.hint}</span> : null}
      {trailing}
    </button>
  );
}

// ------------------------------------------------------------------ The person level

/** A person's name and picture over their actions: used one level down in a message's sheet, and
 * on its own when you hold a person's name or picture. */
export function PersonSheetBody({ guildId, userId, onBack }: { guildId: string | null; userId: string; onBack?: () => void }) {
  const navigate = useNavigate();
  const user = useStore((s) => s.users[userId]);
  const name = useStore((s) => displayName(s, userId, guildId));
  const handle = user?.username;
  const spaceName = useStore((s) => (guildId ? s.guilds[guildId]?.name : undefined));
  const at = { x: window.innerWidth / 2, y: window.innerHeight - 24 };
  // the person's own things first, then what you can do to them in this space under a caption
  const items = personMenuItems(guildId, userId, at, (p) => navigate(p)).map((it) => (it.separator ? { heading: spaceName ? `Manage in ${spaceName}` : 'Manage' } : it));
  return (
    <div className={cn('px-4 pb-2', onBack && 'sheet-level-in')}>
      <div className="flex items-center gap-3 min-h-14 mb-2">
        {onBack ? (
          <button type="button" onClick={onBack} aria-label="Back" className="press -ml-2 w-11 h-11 rounded-control flex items-center justify-center text-dust hover:text-regolith">
            <ChevronLeft size={20} />
          </button>
        ) : null}
        <Avatar user={user} userId={userId} size={36} />
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-semibold text-regolith truncate">{name}</div>
          {handle && handle !== name ? <div className="text-[14.5px] text-shade truncate">@{handle}</div> : null}
        </div>
      </div>
      <SheetMenu items={items} />
    </div>
  );
}

/** The row in a message's sheet that leads to the person level. */
export function PersonLink({ guildId, userId, mod, onOpen }: { guildId: string | null; userId: string; mod: boolean; onOpen: () => void }) {
  const user = useStore((s) => s.users[userId]);
  const name = useStore((s) => displayName(s, userId, guildId));
  return (
    <SheetGroup>
      <SheetRow
        keepOpen
        item={{ label: name, onClick: onOpen }}
        lead={<Avatar user={user} userId={userId} size={24} />}
        trailing={
          <span className="flex items-center gap-1 text-[14.5px] text-shade shrink-0">
            {mod ? 'Profile and manage' : 'Profile'}
            <ChevronRight size={16} aria-hidden />
          </span>
        }
      />
    </SheetGroup>
  );
}

// ------------------------------------------------------------------ A person's sheet, from anywhere

const usePersonSheet = create<{ guildId: string | null; userId: string; id: number } | null>(() => null);
let seq = 0;

export function openPersonSheet(guildId: string | null, userId: string) {
  usePersonSheet.setState({ guildId, userId, id: ++seq }, true);
}

export function PersonSheetHost() {
  const p = usePersonSheet();
  if (!p) return null;
  const id = p.id;
  return (
    <BottomSheet
      key={id}
      label="Person"
      onClose={() => {
        if (usePersonSheet.getState()?.id === id) usePersonSheet.setState(null, true);
      }}
    >
      <PersonSheetBody guildId={p.guildId} userId={p.userId} />
    </BottomSheet>
  );
}
