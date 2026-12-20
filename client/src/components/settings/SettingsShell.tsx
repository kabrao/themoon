import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/format';
import { createPortal } from 'react-dom';
import { useFadeEdges } from '../layout/bits';

export interface NavItem {
  key: string;
  label: string;
  danger?: boolean;
  onClick?: () => void;
}

/**
 * Settings as a popup: a centered sheet over the dimmed, blurred app, with its sections as tabs
 * along the top. Esc, the × or a click outside closes it; it scrolls inside. On phones it's a
 * full-height sheet. Items with onClick (like Log out) sit at the right of the header.
 */
export function SettingsShell({
  title = 'Settings',
  groups,
  active,
  onSelect,
  onClose,
  children,
}: {
  title?: string;
  groups: { title?: string; items: NavItem[] }[];
  active: string;
  onSelect: (key: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const downOnBackdrop = useRef(false);
  useFadeEdges(tabs);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]:not([data-settings])')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // focus moves into the popup when it opens, and goes back where it was when it closes
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  // a new section starts at the top, and its tab comes into view
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
    // on phones the row scrolls, so the open tab is centred; on wider screens only scroll if it's cut off
    const narrow = window.matchMedia('(max-width: 640px)').matches;
    tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: narrow ? 'center' : 'nearest' });
  }, [active]);

  const sections = groups.map((g) => g.items.filter((it) => !it.onClick)).filter((g) => g.length);
  const actions = groups.flatMap((g) => g.items.filter((it) => it.onClick));
  const all = sections.flat();
  const move = (dir: number) => {
    const i = all.findIndex((it) => it.key === active);
    const next = all[(i + dir + all.length) % all.length];
    if (next) {
      onSelect(next.key);
      requestAnimationFrame(() => tabs.current?.querySelector<HTMLElement>(`[data-key="${next.key}"]`)?.focus());
    }
  };

  return createPortal(
    <div
      className="settings-backdrop fade-in"
      onPointerDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={sheet} className="settings-sheet pop-in" role="dialog" aria-modal="true" aria-labelledby="settings-title" data-settings tabIndex={-1}>
        <header className="settings-head">
          <h2 id="settings-title" className="font-display truncate">
            {title}
          </h2>
          <div className="ml-auto flex items-center gap-1 shrink-0">
            {actions.map((it) => (
              <button key={it.key} onClick={it.onClick} className={cn('press h-9 px-3.5 rounded-full text-[13.5px] font-medium', it.danger ? 'text-rose hover:bg-rose/10' : 'text-dust hover:text-regolith hover:bg-white/[0.06]')}>
                {it.label}
              </button>
            ))}
            <button onClick={onClose} className="settings-close press" aria-label="Close settings" title="Close (Esc)">
              <X size={18} />
            </button>
          </div>
        </header>
        <div
          ref={tabs}
          className="settings-tabs scroll-none"
          role="tablist"
          aria-label="Settings sections"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') move(1);
            else if (e.key === 'ArrowLeft') move(-1);
            else return;
            e.preventDefault();
          }}
        >
          {sections.map((items, gi) => (
            <div key={gi} className="settings-tab-group">
              {items.map((it) => (
                <button
                  key={it.key}
                  data-key={it.key}
                  role="tab"
                  aria-selected={active === it.key}
                  tabIndex={active === it.key ? 0 : -1}
                  onClick={() => onSelect(it.key)}
                  data-label={it.label}
                  className={cn('settings-tab', it.danger && 'is-danger')}
                >
                  {it.label}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div ref={body} className="settings-body scroll-thin" role="tabpanel">
          <div key={active} className="view-in settings-page">
            {children}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function SectionTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6">
      <h2 className="settings-h font-display">{children}</h2>
      {sub ? <p className="text-sm text-dust mt-1 max-w-[68ch]">{sub}</p> : null}
    </div>
  );
}

/** A smaller heading for a group inside a section (like Theme or Sound under Look, sound and updates). */
export function SubTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-3">
      <h3 className="text-base font-semibold text-regolith">{children}</h3>
      {sub ? <p className="text-[13px] text-dust mt-0.5">{sub}</p> : null}
    </div>
  );
}

/** A slider with its label on the left and its value on the right. It fills the column, so the value
 *  lines up with the switches' right edge. */
export function RangeField({ label, value, hint, children }: { label: ReactNode; value: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <span className="text-[13px] font-medium text-dust">{label}</span>
        <span className="text-[13px] text-shade tabular-nums">{value}</span>
      </div>
      {children}
      {hint ? <p className="text-xs text-shade mt-1.5">{hint}</p> : null}
    </div>
  );
}

/** A raised panel. `flush` leaves out the padding, for lists whose rows run edge to edge. */
export function Card({ children, className, flush }: { children: ReactNode; className?: string; flush?: boolean }) {
  return <div className={cn('rounded-card bg-night-1 border border-[var(--line)]', !flush && 'p-5', className)}>{children}</div>;
}

export const SWATCHES = [0xf1dca7, 0xef6474, 0xf2b45c, 0x5ed3a2, 0x5cc6f2, 0x8fb4ff, 0xb58cff, 0xe98fd0, 0x9fd35e, 0xa7aecb, 0x7d8cff, 0xff8a5c];
