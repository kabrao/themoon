import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '../../lib/format';
import { useUI } from '../../lib/ui';

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="fixed bottom-28 right-4 z-[90] flex flex-col gap-2 items-end pointer-events-none" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'slide-in-right pointer-events-auto w-[min(360px,calc(100vw-2rem))] flex items-start gap-2.5 px-4 py-3 rounded-card border shadow-pop text-sm',
            t.kind === 'error' ? 'bg-night-2 border border-rose/40 text-regolith' : 'glass text-regolith',
          )}
        >
          {t.kind === 'error' ? (
            <AlertCircle size={18} className="text-rose shrink-0 mt-px" />
          ) : t.kind === 'success' ? (
            <CheckCircle2 size={18} className="text-mint shrink-0 mt-px" />
          ) : (
            <Info size={18} className="text-sky shrink-0 mt-px" />
          )}
          <span className="[text-wrap:pretty]">{t.text}</span>
        </div>
      ))}
    </div>
  );
}
