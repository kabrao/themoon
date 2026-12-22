import {
  cloneElement,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { sounds } from '../../lib/sounds';

// ------------------------------------------------------------------ Exits
// Things leave the way they came in: menus, popovers, tooltips, toasts and modals get a short exit
// (EXIT_MS, one easing, see .pop-out / .fade-out / .modal-out in styles/polish-chat.css) instead of
// vanishing in one frame. While leaving they stay on screen but ignore the pointer.

export const EXIT_MS = 140;

export function reducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Keeps a thing mounted while it leaves: `close()` flips `closing` on, then calls `onDone` after the
 * exit (right away with reduced motion). Calling it again while it's leaving does nothing. */
export function useExit(onDone: () => void) {
  const [closing, setClosing] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closingRef = useRef(false);
  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (reducedMotion()) {
      done.current();
      return;
    }
    setClosing(true);
    timer.current = setTimeout(() => done.current(), EXIT_MS);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return { closing, close, closingRef };
}

/** Set by a host that keeps its child on screen while it leaves (see Presence). null: no such host. */
const LeavingCtx = createContext<boolean | null>(null);

/** Shows `children(value)` while value is set, and for EXIT_MS after it goes back to null, with
 * LeavingCtx on so the child (a Modal, say) plays its exit. */
export function Presence<T>({ value, children }: { value: T | null | undefined; children: (v: T) => ReactNode }) {
  const [kept, setKept] = useState<T | null>(value ?? null);
  if (value != null && value !== kept) setKept(value);
  const leaving = value == null && kept != null;
  useLayoutEffect(() => {
    if (!leaving) return;
    if (reducedMotion()) {
      setKept(null);
      return;
    }
    const t = setTimeout(() => setKept(null), EXIT_MS);
    return () => clearTimeout(t);
  }, [leaving]);
  if (kept == null) return null;
  return <LeavingCtx.Provider value={leaving}>{children(kept)}</LeavingCtx.Provider>;
}

// Was the last thing the person did a key press (then a menu puts focus on its first item) or a
// pointer (then the menu takes focus quietly, without lighting up a row)?
let lastInputWasKey = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => (lastInputWasKey = true), true);
  window.addEventListener('pointerdown', () => (lastInputWasKey = false), true);
}
/** True when the last thing the person did was press a key (not point or touch). */
export function lastInputWasKeyboard() {
  return lastInputWasKey;
}

// ------------------------------------------------------------------ Dialog focus
// A dialog holds the keyboard: focus moves in when it opens, Tab and Shift+Tab go round inside it,
// and when it closes focus goes back to the button that opened it.

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]';

/** What Tab stops on inside `root`, in order. */
export function tabbables(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => {
    if (el.tabIndex < 0 || el.closest('[inert]') || !el.getClientRects().length) return false;
    if (getComputedStyle(el).visibility === 'hidden') return false;
    // of a group of radio buttons, Tab stops only on the picked one
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name && !el.checked) {
      const group = root.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(el.name)}"]`);
      if (Array.from(group).some((r) => r.checked)) return false;
    }
    return true;
  });
}

/** The dialog on top: the last open one in the page (one opened from inside another comes later). */
function topDialog() {
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  return all[all.length - 1] ?? null;
}

/** Popovers remember what opened them, so a dialog opened from a menu item returns focus to the
 * menu's button (the item itself is gone by then). */
const popoverTriggers = new WeakMap<Element, HTMLElement | null>();

function returnTarget() {
  const now = document.activeElement as HTMLElement | null;
  const pop = now?.closest?.('[data-popover]');
  return (pop && popoverTriggers.get(pop)) || now;
}

/**
 * Keyboard focus for a modal dialog (`ref` is the element with role="dialog"). `initial` picks what
 * gets focus when it opens; with nothing to pick (still loading, say), the dialog itself does.
 */
export function useDialogFocus(ref: { current: HTMLElement | null }, initial?: (root: HTMLElement) => HTMLElement | null | undefined) {
  const pick = useRef(initial);
  // read while rendering, before an autoFocus inside the dialog moves focus
  const [opener] = useState(() => (typeof document !== 'undefined' ? returnTarget() : null));
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    pick.current?.(root)?.focus();
    // nothing to pick, or it couldn't take focus (disabled, hidden): the dialog itself takes it
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || topDialog() !== root) return;
      const now = document.activeElement as HTMLElement | null;
      // a menu or picker opened from inside the dialog looks after its own keys
      if (now && !root.contains(now) && now.closest('[data-popover]')) return;
      const list = tabbables(root);
      const inside = !!now && root.contains(now);
      if (!list.length) {
        e.preventDefault();
        root.focus({ preventScroll: true });
      } else if (!inside) {
        e.preventDefault();
        (e.shiftKey ? list[list.length - 1] : list[0]).focus();
      } else if (e.shiftKey && (now === list[0] || now === root)) {
        e.preventDefault();
        list[list.length - 1].focus();
      } else if (!e.shiftKey && now === list[list.length - 1]) {
        e.preventDefault();
        list[0].focus();
      }
    };
    // Focus that lands behind the dialog by the keyboard (a shortcut, a browser key) comes back in.
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (!lastInputWasKey || !t || topDialog() !== root || root.contains(t) || t.closest('[data-popover], [role="dialog"], [role="alertdialog"]')) return;
      (tabbables(root)[0] ?? root).focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
      // focus goes back to the opener, unless something else (a new dialog, a field) already took it
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body || root.contains(now))) opener.focus({ preventScroll: true });
    };
  }, [ref, opener]);
}

// ------------------------------------------------------------------ Button

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'link' | 'success';

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-moon text-ink font-semibold hover:bg-moon-hi active:bg-moon-lo shadow-[0_1px_0_0_rgb(255_255_255/0.35)_inset,0_8px_24px_-10px_var(--accent-glow)] disabled:bg-white/[0.08] disabled:text-shade disabled:shadow-none disabled:opacity-100',
    secondary: 'text-regolith hover:bg-white/[0.06] ring-1 ring-inset ring-white/[0.14]',
    danger: 'bg-rose text-snow hover:bg-rose-lo',
    success: 'bg-mint text-ink hover:brightness-110',
    ghost: 'bg-transparent text-dust hover:text-regolith hover:bg-night-4',
    link: 'bg-transparent text-sky hover:underline px-0',
  };
  // One shape for every button: a soft rectangle on the corner scale (8 small, 12 otherwise), so a
  // small button reads as the same shape as a big one instead of turning into a pill.
  const sizes = { sm: 'h-8 px-3 text-[14.5px] rounded-chip', md: 'h-10 px-4 text-sm rounded-control', lg: 'h-12 px-6 text-[15px] rounded-control' };
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cn(
        'press inline-flex items-center justify-center gap-2 font-medium disabled:opacity-50 select-none whitespace-nowrap',
        styles[variant],
        variant === 'link' ? 'rounded-chip' : sizes[size],
        className,
      )}
    >
      {loading ? <Spinner size={16} /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  active,
  danger,
  className,
  children,
  tooltipSide = 'top',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; danger?: boolean; tooltipSide?: Side }) {
  return (
    <Tooltip label={label} side={tooltipSide}>
      <button
        aria-label={label}
        aria-pressed={active}
        {...rest}
        className={cn(
          'press inline-flex items-center justify-center rounded-control w-9 h-9',
          danger ? 'text-rose hover:bg-rose/15' : active ? 'text-moon bg-moon/[0.12]' : 'text-dust hover:text-regolith hover:bg-white/[0.07]',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

export function Spinner({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cn('animate-spin', className)} aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

// ------------------------------------------------------------------ Inputs

export function Field({ label, hint, error, children }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="block">
      {label ? <span className="block text-[14.5px] font-medium text-dust mb-1.5">{label}</span> : null}
      {children}
      {error ? <span className="block text-[14.5px] text-rose mt-1.5">{error}</span> : hint ? <span className="block text-xs text-shade mt-1.5">{hint}</span> : null}
    </label>
  );
}

export function Input({ className, ...rest }: React.ComponentProps<'input'>) {
  return (
    <input
      {...rest}
      className={cn(
        'w-full h-11 px-3.5 rounded-control bg-night-0/70 border border-white/[0.08] text-regolith placeholder:text-shade outline-none hover:border-white/[0.14] focus:border-moon/70 focus:shadow-[0_0_0_4px_rgb(var(--accent-rgb)/0.12)] transition-[border-color,box-shadow] duration-150',
        className,
      )}
    />
  );
}

export function Textarea({ className, ...rest }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      {...rest}
      className={cn(
        'w-full px-3.5 py-2.5 rounded-control bg-night-0/70 border border-white/[0.08] text-regolith placeholder:text-shade outline-none hover:border-white/[0.14] focus:border-moon/70 focus:shadow-[0_0_0_4px_rgb(var(--accent-rgb)/0.12)] resize-none transition-[border-color,box-shadow] duration-150',
        className,
      )}
    />
  );
}

export function Select({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select
        {...rest}
        className={cn('w-full h-11 pl-3.5 pr-10 appearance-none rounded-control bg-night-0/70 border border-white/[0.08] text-regolith outline-none hover:border-white/[0.14] focus:border-moon/70 focus:shadow-[0_0_0_4px_rgb(var(--accent-rgb)/0.12)]', className)}
      >
        {children}
      </select>
      <ChevronDown size={16} aria-hidden className="absolute right-3.5 top-1/2 -translate-y-1/2 text-shade pointer-events-none" />
    </span>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        sounds.toggle(!checked);
        onChange(!checked);
      }}
      // On: the track fills with the accent and the knob takes the accent's ink (dark on the light
      // moon, white on Simple's indigo), so on and off never look alike. Disabled (say, blocked by
      // the browser) is faded and can't be pressed, so it doesn't pass for a normal off switch.
      className={cn(
        'relative w-10 h-6 rounded-full transition-colors duration-300 shrink-0 disabled:opacity-35 disabled:cursor-not-allowed',
        checked ? 'bg-moon' : 'bg-white/[0.14] ring-1 ring-inset ring-white/[0.06]',
      )}
    >
      <span className={cn('absolute top-1 left-1 w-4 h-4 rounded-full shadow transition-[transform,background-color] duration-300 ease-[var(--ease-spring)]', checked ? 'translate-x-4 bg-ink' : 'bg-snow')} />
    </button>
  );
}

export function SwitchRow({ title, description, checked, onChange, disabled }: { title: string; description?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-start gap-4 py-3">
      <div className="flex-1 min-w-0">
        <div className={cn('text-[15px]', disabled ? 'text-dust' : 'text-regolith')}>{title}</div>
        {description ? <div className="text-[14.5px] text-dust mt-0.5">{description}</div> : null}
      </div>
      <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} />
    </div>
  );
}

// ------------------------------------------------------------------ Modal

export function Modal({
  onClose,
  children,
  className,
  title,
  wide,
  bare,
  label,
}: {
  onClose: () => void;
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  /** the dialog's name for screen readers when it has no title */
  label?: string;
  wide?: boolean;
  bare?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Inside a Presence host (the modal host), the host plays the exit after onClose. Anywhere else the
  // modal plays its own exit first, then calls onClose.
  const hostLeaving = useContext(LeavingCtx);
  const self = useExit(onClose);
  const closing = hostLeaving ?? self.closing;
  const closingRef = useRef(closing);
  closingRef.current = closing || self.closingRef.current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const requestClose = () => {
    if (closingRef.current) return;
    if (hostLeaving !== null) onCloseRef.current();
    else self.close();
  };
  const requestRef = useRef(requestClose);
  requestRef.current = requestClose;
  // focus moves in, Tab stays inside, and focus goes back to the opener on close
  useDialogFocus(ref, (root) => root.querySelector<HTMLElement>('[autofocus], input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), button:not([data-close]):not([disabled])'));
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !closingRef.current) {
        e.stopPropagation();
        requestRef.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex justify-center bg-night-0/70 backdrop-blur-[6px] p-4',
        closing ? 'fade-out' : 'fade-in',
        // a sheet stays put while its content grows (typing, switching modes); on phones it stays centered
        bare ? 'items-center' : 'items-start pt-[min(14vh,120px)] max-sm:items-center max-sm:pt-4',
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : label}
        tabIndex={-1}
        className={cn(
          'outline-none',
          closing ? 'modal-out' : 'pop-in',
          'relative max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-min(14vh,120px)-1rem)] overflow-y-auto scroll-thin',
          !bare && 'bg-night-2 rounded-sheet shadow-sheet w-full',
          !bare && (wide ? 'max-w-2xl' : 'max-w-md'),
          className,
        )}
      >
        {!bare ? (
          <button data-close onClick={requestClose} aria-label="Close" className="press absolute right-5 top-[22px] text-shade hover:text-regolith p-1.5 rounded-chip hover:bg-white/[0.07]">
            <X size={20} />
          </button>
        ) : null}
        {title ? <h2 id={titleId} className="font-display text-[22px] leading-tight font-semibold px-6 pt-6 pb-1 pr-12">{title}</h2> : null}
        {/* a modal opened from inside this one runs its own exit */}
        <LeavingCtx.Provider value={null}>{children}</LeavingCtx.Provider>
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Tooltip

type Side = 'top' | 'right' | 'bottom' | 'left';

let lastTipHidden = 0;

export function Tooltip({ label, side = 'top', children, delay = 250 }: { label: ReactNode; side?: Side; children: ReactElement<any>; delay?: number }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  // true while the bubble fades out (it stays mounted for EXIT_MS, then goes)
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = useRef(false);
  const show = (el: HTMLElement) => {
    if (timer.current) clearTimeout(timer.current);
    // moving from one tooltip to its neighbour shows the next one right away (and so does coming
    // back to this one while it's still fading)
    const wait = shown.current || Date.now() - lastTipHidden < 400 ? 0 : delay;
    timer.current = setTimeout(() => {
      shown.current = true;
      setLeaving(false);
      setRect(el.getBoundingClientRect());
    }, wait);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    if (!shown.current) return;
    shown.current = false;
    lastTipHidden = Date.now();
    if (reducedMotion()) {
      setRect(null);
      return;
    }
    setLeaving(true);
    timer.current = setTimeout(() => {
      setRect(null);
      setLeaving(false);
    }, EXIT_MS);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (shown.current) lastTipHidden = Date.now();
    },
    [],
  );
  const props = children.props;
  const child = cloneElement(children, {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      props.onMouseEnter?.(e);
      show(e.currentTarget);
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
      props.onMouseLeave?.(e);
      hide();
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      props.onFocus?.(e);
      if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget);
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      props.onBlur?.(e);
      hide();
    },
    onMouseDown: (e: React.MouseEvent<HTMLElement>) => {
      props.onMouseDown?.(e);
      hide();
    },
  });
  return (
    <>
      {child}
      {rect && label ? <TooltipBubble rect={rect} side={side} label={label} leaving={leaving} /> : null}
    </>
  );
}

/** "New tab (Ctrl T)" reads as words and a key: the shortcut is drawn as a keycap, like everywhere else. */
function withKeys(label: ReactNode): ReactNode {
  if (typeof label !== 'string') return label;
  const m = /^(.*\S)\s+\(((?:Ctrl|Alt|Shift|Esc|Enter)[^)]*)\)$/.exec(label);
  if (!m) return label;
  return (
    <span className="inline-flex items-center gap-2">
      {m[1]}
      <kbd className="keycap">{m[2]}</kbd>
    </span>
  );
}

function TooltipBubble({ rect, side, label, leaving }: { rect: DOMRect; side: Side; label: ReactNode; leaving?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const gap = 8;
    let left = 0;
    let top = 0;
    if (side === 'top') {
      left = rect.left + rect.width / 2 - w / 2;
      top = rect.top - h - gap;
    } else if (side === 'bottom') {
      left = rect.left + rect.width / 2 - w / 2;
      top = rect.bottom + gap;
    } else if (side === 'right') {
      left = rect.right + gap + 4;
      top = rect.top + rect.height / 2 - h / 2;
    } else {
      left = rect.left - w - gap;
      top = rect.top + rect.height / 2 - h / 2;
    }
    left = Math.max(6, Math.min(left, window.innerWidth - w - 6));
    top = Math.max(6, Math.min(top, window.innerHeight - h - 6));
    setPos({ left, top });
  }, [rect, side]);
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      style={{ left: pos.left, top: pos.top }}
      className={cn(leaving ? 'fade-out' : 'fade-in', 'fixed z-[80] pointer-events-none px-2.5 py-1.5 rounded-chip bg-night-0 border border-white/10 text-[13.5px] font-medium text-regolith shadow-pop max-w-xs')}
    >
      {withKeys(label)}
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Popover (anchored floating panel)

/** A popover's own close (plays the exit first). MenuList uses it when an item is picked. */
const PopoverCloseCtx = createContext<(() => void) | null>(null);

export function Popover({
  anchor,
  onClose,
  children,
  side = 'bottom',
  align = 'start',
  className,
  offset = 8,
}: {
  anchor: { left: number; top: number; right: number; bottom: number };
  onClose: () => void;
  children: ReactNode;
  side?: Side;
  align?: 'start' | 'end' | 'center';
  className?: string;
  offset?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // whatever had focus when it opened (the button that opened it, usually) gets it back on close
  const [trigger] = useState(() => (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null));
  const restoreFocus = useRef(true);
  const finished = useRef(false);
  const { closing, close, closingRef } = useExit(() => {
    finished.current = true;
    onCloseRef.current();
  });
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left: number;
    let top: number;
    if (side === 'bottom' || side === 'top') {
      left = align === 'start' ? anchor.left : align === 'end' ? anchor.right - w : (anchor.left + anchor.right) / 2 - w / 2;
      top = side === 'bottom' ? anchor.bottom + offset : anchor.top - h - offset;
      if (side === 'bottom' && top + h > window.innerHeight - 8) top = anchor.top - h - offset;
      if (side === 'top' && top < 8) top = anchor.bottom + offset;
    } else {
      top = align === 'start' ? anchor.top : align === 'end' ? anchor.bottom - h : (anchor.top + anchor.bottom) / 2 - h / 2;
      left = side === 'right' ? anchor.right + offset : anchor.left - w - offset;
      if (side === 'right' && left + w > window.innerWidth - 8) left = anchor.left - w - offset;
      if (side === 'left' && left < 8) left = anchor.right + offset;
    }
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
    // it grows out of the thing that opened it: the point on its edge nearest the anchor's middle
    const ox = Math.max(0, Math.min(w, (anchor.left + anchor.right) / 2 - left));
    const oy = Math.max(0, Math.min(h, (anchor.top + anchor.bottom) / 2 - top));
    setPos({ left, top, origin: `${Math.round(ox)}px ${Math.round(oy)}px` });
  }, [anchor.left, anchor.top, anchor.right, anchor.bottom, side, align, offset]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (closingRef.current) return;
      if (ref.current && !ref.current.contains(e.target as Node)) {
        // a click elsewhere: focus goes where that click puts it, not back to the trigger
        restoreFocus.current = false;
        close();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !closingRef.current) {
        e.stopPropagation();
        close();
      }
    };
    const t = setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    window.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [close, closingRef]);

  // Closed from outside (its owner dropped it mid-way, or before it could play its exit): a still copy
  // finishes the exit in its place, so it never blinks out. It's inert and lets clicks through.
  useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      if (finished.current || !node || !node.isConnected || reducedMotion()) return;
      const cs = getComputedStyle(node);
      const ghost = node.cloneNode(true) as HTMLElement;
      ghost.removeAttribute('id');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.inert = true;
      ghost.style.pointerEvents = 'none';
      ghost.style.animation = 'none';
      ghost.classList.remove('pop-from', 'pop-out');
      document.body.appendChild(ghost);
      const anim = ghost.animate(
        [
          { opacity: cs.opacity, transform: cs.transform === 'none' ? 'none' : cs.transform },
          { opacity: 0, transform: 'scale(0.96)' },
        ],
        { duration: EXIT_MS, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
      );
      const drop = () => ghost.remove();
      anim.onfinish = drop;
      setTimeout(drop, EXIT_MS + 60);
    };
  }, []);

  // Focus back to the trigger once it's gone (Escape, picking an item), unless focus already moved
  // somewhere real (a modal the item opened, a field).
  useLayoutEffect(() => {
    if (ref.current) popoverTriggers.set(ref.current, trigger);
  }, [trigger]);
  useEffect(
    () => () => {
      if (!restoreFocus.current || !trigger?.isConnected) return;
      const now = document.activeElement;
      if (!now || now === document.body) trigger.focus({ preventScroll: true });
    },
    [trigger],
  );

  return createPortal(
    <div
      ref={ref}
      data-popover
      style={pos ? { left: pos.left, top: pos.top, transformOrigin: pos.origin } : { left: -9999, top: -9999 }}
      className={cn('fixed z-[60]', pos && (closing ? 'pop-out' : 'pop-from'), className)}
    >
      <PopoverCloseCtx.Provider value={close}>{children}</PopoverCloseCtx.Provider>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Menu (dropdown + right-click)

export interface MenuItem {
  label?: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  separator?: boolean;
  hint?: string;
  checked?: boolean;
  /** a small, quiet label over the items that follow it (not clickable) */
  heading?: string;
}

/**
 * A menu with the keyboard you'd expect: arrows move (and wrap), Home/End, a letter jumps to the next
 * item starting with it, Enter/Space picks, Escape closes (the popover handles that) and focus goes
 * back to what opened it. Opened by a key, the first item gets focus; opened by a pointer, the menu
 * takes focus quietly so the keys still work without a row lighting up.
 */
export function MenuList({ items, onClose, bare }: { items: MenuItem[]; onClose: () => void; /** inside a bigger card: no surface of its own */ bare?: boolean }) {
  const visible = items.filter((it, i) => !(it.separator && (i === 0 || items[i - 1]?.separator)));
  const popClose = useContext(PopoverCloseCtx);
  const ref = useRef<HTMLDivElement>(null);
  const rows = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[data-menu-row]:not(:disabled)') ?? []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // the popover places itself in a layout effect; wait a frame so focusing doesn't scroll the page
    const raf = requestAnimationFrame(() => {
      if (el.contains(document.activeElement)) return;
      if (lastInputWasKey) rows()[0]?.focus({ preventScroll: true });
      else el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = rows();
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => {
      e.preventDefault();
      list[(i + list.length) % list.length]?.focus({ preventScroll: true });
    };
    if (e.key === 'ArrowDown') go(at < 0 ? 0 : at + 1);
    else if (e.key === 'ArrowUp') go(at < 0 ? list.length - 1 : at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') {
      e.preventDefault();
      (popClose ?? onClose)();
    } else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key.toLocaleLowerCase();
      for (let n = 1; n <= list.length; n++) {
        const i = (Math.max(at, -1) + n) % list.length;
        if ((list[i].dataset.label ?? '').trimStart().toLocaleLowerCase().startsWith(k)) {
          go(i);
          return;
        }
      }
    }
  };
  return (
    <div ref={ref} role="menu" aria-orientation="vertical" tabIndex={-1} onKeyDown={onKeyDown} className={cn('outline-none', bare ? 'p-1.5' : 'min-w-[200px] max-w-[280px] rounded-[16px] glass p-1.5')}>
      {visible.map((it, i) =>
        it.separator ? (
          <div key={i} role="separator" className="h-px bg-white/6 my-1 mx-1" />
        ) : it.heading ? (
          <div key={i} className="px-2.5 pt-1.5 pb-1 text-[13.5px] font-medium text-shade select-none" role="presentation">
            {it.heading}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            data-menu-row
            data-label={it.label}
            role={it.checked !== undefined ? 'menuitemradio' : 'menuitem'}
            aria-checked={it.checked !== undefined ? it.checked : undefined}
            tabIndex={-1}
            disabled={it.disabled}
            onClick={() => {
              it.onClick?.();
              // inside a popover: play its exit, then it calls its own onClose
              if (popClose) popClose();
              else onClose();
            }}
            className={cn(
              'menu-row w-full flex items-center gap-2.5 px-2.5 py-[7px] rounded-lg text-left text-sm disabled:opacity-40 transition-colors duration-100',
              it.danger
                ? 'text-rose hover:bg-rose hover:text-snow focus-visible:bg-rose focus-visible:text-snow'
                : 'text-dust hover:bg-white/[0.07] hover:text-regolith focus-visible:bg-white/[0.07] focus-visible:text-regolith',
            )}
          >
            <span className="flex-1 truncate">{it.label}</span>
            {it.hint ? <span className="text-xs text-shade">{it.hint}</span> : null}
            {/* markers and icons share one 16px column, so they line up down the menu */}
            {it.checked !== undefined ? (
              <span className="menu-mark" aria-hidden>
                <span className={cn('w-3 h-3 rounded-full border-2', it.checked ? 'bg-moon border-moon' : 'border-shade')} />
              </span>
            ) : null}
            {it.icon ? (
              <span className="menu-mark opacity-80" aria-hidden>
                {it.icon}
              </span>
            ) : null}
          </button>
        ),
      )}
    </div>
  );
}

// global right-click menu (each open gets a new id, so a new right-click starts a fresh menu even
// while the last one is still fading out)
let ctxSeq = 0;
const useCtx = create<{ x: number; y: number; items: MenuItem[]; id: number } | null>(() => null);

export function openContextMenu(e: { clientX: number; clientY: number; preventDefault: () => void }, items: MenuItem[]) {
  e.preventDefault();
  useCtx.setState({ x: e.clientX, y: e.clientY, items, id: ++ctxSeq }, true);
}

export function ContextMenuHost() {
  const ctx = useCtx();
  if (!ctx) return null;
  const id = ctx.id;
  // only clear if it's still the same menu (a newer right-click may have replaced it meanwhile)
  const close = () => {
    if (useCtx.getState()?.id === id) useCtx.setState(null, true);
  };
  return (
    <Popover key={id} anchor={{ left: ctx.x, top: ctx.y, right: ctx.x, bottom: ctx.y }} onClose={close} offset={2}>
      <MenuList items={ctx.items} onClose={close} />
    </Popover>
  );
}
