import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/format';
import { createPortal } from 'react-dom';

export interface NavItem {
  key: string;
  label: string;
  danger?: boolean;
  onClick?: () => void;
}

export function SettingsShell({
  groups,
  active,
  onSelect,
  onClose,
  children,
}: {
  groups: { title?: string; items: NavItem[] }[];
  active: string;
  onSelect: (key: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]:not([data-settings])')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const all = groups.flatMap((g) => g.items);
  return createPortal(
    <div className="fixed inset-0 z-50 bg-night-2 flex fade-in" role="dialog" aria-modal="true" data-settings>
      <aside className="hidden md:flex w-[32%] min-w-[220px] max-w-[320px] sky justify-end overflow-y-auto scroll-thin">
        <nav className="w-[220px] py-14 pr-3 pl-4">
          {groups.map((g, i) => (
            <div key={i} className="mb-4">
              {g.title ? <div className="px-2.5 pb-1.5 text-xs font-medium text-shade truncate">{g.title}</div> : null}
              {g.items.map((it) => (
                <button
                  key={it.key}
                  onClick={() => (it.onClick ? it.onClick() : onSelect(it.key))}
                  className={cn(
                    'press w-full text-left h-9 px-3 rounded-xl text-[15px] mb-0.5',
                    it.danger ? 'text-rose hover:bg-rose/10' : active === it.key ? 'bg-moon/10 text-moon' : 'text-dust hover:bg-white/[0.04] hover:text-regolith',
                  )}
                >
                  {it.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto scroll-thin">
        <div className="md:hidden sticky top-0 z-10 bg-night-2 px-4 pt-4 pb-3 border-b border-white/5 flex gap-2">
          <select
            value={active}
            onChange={(e) => {
              const it = all.find((x) => x.key === e.target.value);
              if (it?.onClick) it.onClick();
              else onSelect(e.target.value);
            }}
            className="flex-1 h-10 px-3 rounded-lg bg-night-0 border border-night-4"
            aria-label="Settings section"
          >
            {all.map((it) => (
              <option key={it.key} value={it.key}>
                {it.label}
              </option>
            ))}
          </select>
          <button onClick={onClose} className="w-10 h-10 rounded-lg bg-night-4 flex items-center justify-center" aria-label="Close settings">
            <X size={20} />
          </button>
        </div>
        <div key={active} className="view-in max-w-[760px] px-4 md:px-10 py-6 md:py-14">{children}</div>
      </main>
      <div className="hidden md:flex flex-col items-center gap-1 pt-14 pr-6 shrink-0">
        <button onClick={onClose} className="w-9 h-9 rounded-full border-2 border-shade text-dust hover:text-regolith hover:border-regolith flex items-center justify-center" aria-label="Close settings">
          <X size={18} />
        </button>
        <span className="text-xs text-shade">Esc</span>
      </div>
    </div>,
    document.body,
  );
}

export function SectionTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6">
      <h2 className="font-display text-[24px] leading-tight font-semibold">{children}</h2>
      {sub ? <p className="text-sm text-dust mt-1">{sub}</p> : null}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-card bg-night-1 border border-white/[0.05] p-5', className)}>{children}</div>;
}

export const SWATCHES = [0xf1dca7, 0xef6474, 0xf2b45c, 0x5ed3a2, 0x5cc6f2, 0x8fb4ff, 0xb58cff, 0xe98fd0, 0x9fd35e, 0xa7aecb, 0x7d8cff, 0xff8a5c];
