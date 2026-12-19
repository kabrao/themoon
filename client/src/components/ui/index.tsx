import {
  cloneElement,
  useEffect,
  useLayoutEffect,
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
  // One shape for every button: a soft rectangle. The corner grows a little with the height, so a
  // small button reads as the same shape as a big one instead of turning into a pill.
  const sizes = { sm: 'h-8 px-3 text-[13px] rounded-[9px]', md: 'h-10 px-4 text-sm rounded-control', lg: 'h-12 px-6 text-[15px] rounded-control' };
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
          'press inline-flex items-center justify-center rounded-[10px] w-9 h-9',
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
      {label ? <span className="block text-[13px] font-medium text-dust mb-1.5">{label}</span> : null}
      {children}
      {error ? <span className="block text-[13px] text-rose mt-1.5">{error}</span> : hint ? <span className="block text-xs text-shade mt-1.5">{hint}</span> : null}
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
        {description ? <div className="text-[13px] text-dust mt-0.5">{description}</div> : null}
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
}: {
  onClose: () => void;
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  wide?: boolean;
  bare?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current?.querySelector<HTMLElement>('[autofocus], input, textarea, button:not([data-close])');
    el?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);
  return createPortal(
    <div
      className={cn(
        'fade-in fixed inset-0 z-50 flex justify-center bg-night-0/70 backdrop-blur-[6px] p-4',
        // a sheet stays put while its content grows (typing, switching modes); on phones it stays centered
        bare ? 'items-center' : 'items-start pt-[min(14vh,120px)] max-sm:items-center max-sm:pt-4',
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        className={cn(
          'pop-in relative max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-min(14vh,120px)-1rem)] overflow-y-auto scroll-thin',
          !bare && 'bg-night-2 rounded-sheet shadow-sheet w-full',
          !bare && (wide ? 'max-w-2xl' : 'max-w-md'),
          className,
        )}
      >
        {!bare ? (
          <button data-close onClick={onClose} aria-label="Close" className="press absolute right-5 top-[22px] text-shade hover:text-regolith p-1.5 rounded-[10px] hover:bg-white/[0.07]">
            <X size={20} />
          </button>
        ) : null}
        {title ? <h2 className="font-display text-[22px] leading-tight font-semibold px-6 pt-6 pb-1 pr-12">{title}</h2> : null}
        {children}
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (el: HTMLElement) => {
    if (timer.current) clearTimeout(timer.current);
    // moving from one tooltip to its neighbour shows the next one right away
    const wait = Date.now() - lastTipHidden < 400 ? 0 : delay;
    timer.current = setTimeout(() => setRect(el.getBoundingClientRect()), wait);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    setRect((r) => {
      if (r) lastTipHidden = Date.now();
      return null;
    });
  };
  useEffect(() => () => hide(), []);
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
      {rect && label ? <TooltipBubble rect={rect} side={side} label={label} /> : null}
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

function TooltipBubble({ rect, side, label }: { rect: DOMRect; side: Side; label: ReactNode }) {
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
      className="fade-in fixed z-[80] pointer-events-none px-2.5 py-1.5 rounded-[10px] bg-night-0 border border-white/10 text-[12px] font-medium text-regolith shadow-pop max-w-xs"
    >
      {withKeys(label)}
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Popover (anchored floating panel)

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
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const t = setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    window.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      style={pos ? { left: pos.left, top: pos.top, transformOrigin: pos.origin } : { left: -9999, top: -9999 }}
      className={cn('fixed z-[60]', pos && 'pop-from', className)}
    >
      {children}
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

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const visible = items.filter((it, i) => !(it.separator && (i === 0 || items[i - 1]?.separator)));
  return (
    <div role="menu" className="min-w-[200px] max-w-[280px] rounded-[16px] glass p-1.5">
      {visible.map((it, i) =>
        it.separator ? (
          <div key={i} className="h-px bg-white/6 my-1 mx-1" />
        ) : it.heading ? (
          <div key={i} className="px-2.5 pt-1.5 pb-1 text-[12px] font-medium text-shade select-none" role="presentation">
            {it.heading}
          </div>
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.onClick?.();
            }}
            className={cn(
              'w-full flex items-center gap-2.5 px-2.5 py-[7px] rounded-lg text-left text-sm disabled:opacity-40 transition-colors duration-100',
              it.danger ? 'text-rose hover:bg-rose hover:text-snow' : 'text-dust hover:bg-white/[0.07] hover:text-regolith',
            )}
          >
            <span className="flex-1 truncate">{it.label}</span>
            {it.hint ? <span className="text-xs text-shade">{it.hint}</span> : null}
            {it.checked !== undefined ? <span className={cn('w-3 h-3 rounded-full border-2', it.checked ? 'bg-moon border-moon' : 'border-shade')} /> : null}
            {it.icon ? <span className="shrink-0 opacity-80">{it.icon}</span> : null}
          </button>
        ),
      )}
    </div>
  );
}

// global right-click menu
const useCtx = create<{ x: number; y: number; items: MenuItem[] } | null>(() => null);

export function openContextMenu(e: { clientX: number; clientY: number; preventDefault: () => void }, items: MenuItem[]) {
  e.preventDefault();
  useCtx.setState({ x: e.clientX, y: e.clientY, items }, true);
}

export function ContextMenuHost() {
  const ctx = useCtx();
  if (!ctx) return null;
  const close = () => useCtx.setState(null, true);
  return (
    <Popover anchor={{ left: ctx.x, top: ctx.y, right: ctx.x, bottom: ctx.y }} onClose={close} offset={2}>
      <MenuList items={ctx.items} onClose={close} />
    </Popover>
  );
}
