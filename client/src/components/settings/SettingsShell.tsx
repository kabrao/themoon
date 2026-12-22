import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { createPortal } from 'react-dom';
import { Button, useDialogFocus } from '../ui';

export interface NavItem {
  key: string;
  label: string;
  /** A small lucide icon for the row. */
  icon?: ReactNode;
  danger?: boolean;
}

const PHONE = '(max-width: 767px)';

function usePhone() {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(PHONE).matches);
  useEffect(() => {
    const mq = window.matchMedia(PHONE);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/**
 * Settings as a popup: a centered sheet over the dimmed, blurred app. On desktop a quiet list of
 * sections runs down the left (grouped, with small labels) and the open section fills the right.
 * On phones it's a full-height sheet that starts on the list; picking a row opens that section as
 * its own page with a back button. Esc, the × or a click outside closes it.
 *
 * `startOnList`: on phones, open on the list rather than on `active` (when no section was asked for).
 */
export function SettingsShell({
  title = 'Settings',
  icon,
  groups,
  active,
  onSelect,
  onClose,
  footer,
  startOnList = true,
  children,
}: {
  title?: string;
  /** Shown before the title in the list's header (a space's picture). */
  icon?: ReactNode;
  groups: { title?: string; items: NavItem[] }[];
  active: string;
  onSelect: (key: string) => void;
  onClose: () => void;
  /** Quiet extras at the bottom of the list (the app's version and updates). */
  footer?: ReactNode;
  startOnList?: boolean;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const downOnBackdrop = useRef(false);
  const phone = usePhone();
  const [onList, setOnList] = useState(startOnList);
  const showList = phone && onList;
  const panelId = useId();
  const titleId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]:not([data-settings])')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // focus moves into the popup when it opens, and goes back where it was when it closes
  // (and Tab stays inside it while it's open). The sheet itself takes it, so nothing lights up
  // on open; the first Tab lands on the open section's row (or, on a phone's page, Back).
  useDialogFocus(sheet);

  // a new section starts at the top
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [active]);

  const sections = groups.filter((g) => g.items.length);
  const all = sections.flatMap((g) => g.items);
  // the rows are always there (only hidden on a phone's page), so focus moves at once and a quick
  // second arrow press counts from the right row
  const focusRow = (key: string) => nav.current?.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
  const move = (to: number) => {
    const next = all[(to + all.length) % all.length];
    if (!next) return;
    // on phones the arrows only move focus: opening a page is a deliberate tap or Enter
    if (!phone) onSelect(next.key);
    focusRow(next.key);
  };
  const open = (key: string) => {
    onSelect(key);
    if (phone) {
      setOnList(false);
      // the page's back button takes focus, so a screen reader lands on the new page
      requestAnimationFrame(() => sheet.current?.querySelector<HTMLElement>('[data-back]')?.focus({ preventScroll: true }));
    }
  };
  const back = () => {
    setOnList(true);
    requestAnimationFrame(() => focusRow(active));
  };
  const current = all.find((it) => it.key === active);

  const close = (
    <button onClick={onClose} className="settings-close press" aria-label="Close settings" title="Close (Esc)">
      <X size={18} />
    </button>
  );

  return createPortal(
    <div
      className="settings-backdrop fade-in"
      onPointerDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={sheet}
        className="settings-sheet pop-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-settings
        data-view={showList ? 'list' : 'page'}
        tabIndex={-1}
      >
        <nav className="settings-nav scroll-thin" aria-labelledby={titleId}>
          <div className={icon ? 'settings-nav-head has-icon' : 'settings-nav-head'}>
            {icon ? <span className="shrink-0">{icon}</span> : null}
            <h2 id={titleId} className="font-display">
              {title}
            </h2>
            <span className="settings-nav-close">{close}</span>
          </div>
          <div
            ref={nav}
            role="tablist"
            aria-orientation="vertical"
            aria-label="Settings sections"
            onKeyDown={(e) => {
              const i = all.findIndex((it) => it.key === (document.activeElement as HTMLElement | null)?.dataset.key);
              if (e.key === 'ArrowDown') move(i + 1);
              else if (e.key === 'ArrowUp') move(i - 1);
              else if (e.key === 'Home') move(0);
              else if (e.key === 'End') move(all.length - 1);
              else return;
              e.preventDefault();
            }}
          >
            {sections.map((g, gi) => (
              <div key={gi} className="settings-group" role="presentation">
                {g.title ? (
                  <div className="settings-group-label" aria-hidden>
                    {g.title}
                  </div>
                ) : null}
                <div className="settings-group-rows" role="presentation">
                  {g.items.map((it) => (
                    <button
                      key={it.key}
                      data-key={it.key}
                      role="tab"
                      id={`${panelId}-${it.key}`}
                      aria-selected={active === it.key}
                      aria-controls={panelId}
                      tabIndex={active === it.key ? 0 : -1}
                      onClick={() => open(it.key)}
                      className={cn('settings-row', it.danger && 'is-danger')}
                    >
                      {it.icon ? <span className="settings-row-icon">{it.icon}</span> : null}
                      <span className="flex-1 min-w-0 truncate">{it.label}</span>
                      <ChevronRight size={16} className="settings-row-chev" aria-hidden />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {footer ? <div className="settings-foot">{footer}</div> : null}
        </nav>
        <div className="settings-main">
          <div className="settings-bar">
            <button data-back onClick={back} className="settings-back press" aria-label={`Back to ${title}`}>
              <ChevronLeft size={20} />
              <span className="truncate">{title}</span>
            </button>
            {close}
          </div>
          <div
            ref={body}
            id={panelId}
            className="settings-body scroll-thin"
            role="tabpanel"
            aria-labelledby={current ? `${panelId}-${current.key}` : undefined}
            tabIndex={-1}
          >
            <div key={active} className="view-in settings-page">
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The one way settings save: this bar floats up at the bottom of the section only once something
 * has changed, with Reset (when given) and Save. Nothing changed, nothing to save, no bar.
 */
export function SaveBar({ show, onSave, onReset, busy, disabled }: { show: boolean; onSave: () => void; onReset?: () => void; busy?: boolean; disabled?: boolean }) {
  if (!show) return null;
  return (
    <div className="settings-savebar glass slide-up" role="region" aria-label="Unsaved changes">
      <span className="flex-1 min-w-0 text-sm">You have unsaved changes.</span>
      {onReset ? (
        <Button variant="ghost" size="sm" onClick={onReset}>
          Reset
        </Button>
      ) : null}
      <Button variant="primary" size="sm" onClick={onSave} loading={busy} disabled={disabled}>
        Save changes
      </Button>
    </div>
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

/** A smaller heading for a group inside a section (like Theme or Motion under Look and motion). */
export function SubTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-3">
      <h3 className="text-base font-semibold text-regolith">{children}</h3>
      {sub ? <p className="text-[14.5px] text-dust mt-0.5">{sub}</p> : null}
    </div>
  );
}

/** A slider with its label on the left and its value on the right. It fills the column, so the value
 *  lines up with the switches' right edge. */
export function RangeField({ label, value, hint, children }: { label: ReactNode; value: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <span className="text-[14.5px] font-medium text-dust">{label}</span>
        <span className="text-[14.5px] text-shade tabular-nums">{value}</span>
      </div>
      {children}
      {hint ? <p className="text-xs text-shade mt-1.5">{hint}</p> : null}
    </div>
  );
}

/** A raised panel. `flush` leaves out the padding, for lists whose rows run edge to edge.
 *  Cards always run the full width of the section, so every section has one right edge; the
 *  text fields inside keep a readable width (`.settings-fields`). */
export function Card({ children, className, flush, title, sub }: { children: ReactNode; className?: string; flush?: boolean; title?: ReactNode; sub?: ReactNode }) {
  return (
    <div className={cn('rounded-card bg-night-1 border border-[var(--line)]', !flush && 'p-5', className)}>
      {title ? (
        <div className="mb-4">
          <h3 className="text-base font-semibold text-regolith">{title}</h3>
          {sub ? <p className="text-[14.5px] text-dust mt-0.5 max-w-[68ch]">{sub}</p> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** One line: what it is, what it's set to, and the button that changes it. */
export function SettingRow({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1 min-w-0">
        <h3 className="text-base font-semibold text-regolith">{label}</h3>
        <p className="text-[14.5px] text-dust mt-0.5">{value}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export const SWATCHES = [0xf1dca7, 0xef6474, 0xf2b45c, 0x5ed3a2, 0x5cc6f2, 0x8fb4ff, 0xb58cff, 0xe98fd0, 0x9fd35e, 0xa7aecb, 0x7d8cff, 0xff8a5c];
