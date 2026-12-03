import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '../../lib/format';
import { useUI } from '../../lib/ui';

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 items-end pointer-events-none" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'pop-in pointer-events-auto max-w-sm flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-xl text-sm',
            t.kind === 'error' ? 'bg-[#2a1520] border-rose/30 text-regolith' : 'bg-night-0 border-white/8 text-regolith',
          )}
        >
          {t.kind === 'error' ? (
            <AlertCircle size={18} className="text-rose shrink-0 mt-px" />
          ) : t.kind === 'success' ? (
            <CheckCircle2 size={18} className="text-mint shrink-0 mt-px" />
          ) : (
            <Info size={18} className="text-sky shrink-0 mt-px" />
          )}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
