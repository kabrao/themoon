import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { dismissToast, useUI, type Toast } from '../../lib/ui';
import { EXIT_MS, reducedMotion } from '../ui';

/** How long a toast stays up: errors and ones with a button get longer, so there's time to act. */
function lifetime(t: Toast) {
  if (t.action) return 8000;
  return t.kind === 'error' ? 6000 : 3500;
}

// Desktop: bottom right, above the composer. Phone: top center, over the top bar, so it never covers
// the newest messages or the composer.
export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="toast-stack fixed z-[90] flex flex-col gap-2 pointer-events-none bottom-28 right-4 items-end max-sm:bottom-auto max-sm:right-auto max-sm:left-1/2 max-sm:-translate-x-1/2 max-sm:top-[calc(env(safe-area-inset-top)+8px)] max-sm:items-center max-sm:flex-col-reverse">
      {toasts.map((t) => (
        <ToastCard key={t.id} t={t} />
      ))}
    </div>
  );
}

function ToastCard({ t }: { t: Toast }) {
  const [leaving, setLeaving] = useState(false);
  const left = useRef(lifetime(t));
  const started = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gone = useRef(false);

  const dismiss = () => {
    if (gone.current) return;
    gone.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (reducedMotion()) {
      dismissToast(t.id);
      return;
    }
    setLeaving(true);
    timer.current = setTimeout(() => dismissToast(t.id), EXIT_MS);
  };
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  // hovering or focusing it pauses the countdown; leaving picks it up where it stopped
  const resume = () => {
    if (gone.current) return;
    if (timer.current) clearTimeout(timer.current);
    started.current = Date.now();
    timer.current = setTimeout(() => dismissRef.current(), left.current);
  };
  const pause = () => {
    if (gone.current || !timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    left.current = Math.max(1200, left.current - (Date.now() - started.current));
  };
  useEffect(() => {
    resume();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const error = t.kind === 'error';
  return (
    <div
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      aria-atomic="true"
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) resume();
      }}
      className={cn(
        'toast glass pointer-events-auto w-[min(360px,calc(100vw-2rem))] flex items-start gap-2.5 pl-4 pr-2 py-2.5 rounded-card text-sm text-regolith',
        error && 'toast-error',
        leaving ? 'toast-out' : 'toast-in',
      )}
    >
      {error ? (
        <AlertCircle size={18} className="text-rose shrink-0 mt-[3px]" aria-hidden />
      ) : t.kind === 'success' ? (
        <CheckCircle2 size={18} className="text-mint shrink-0 mt-[3px]" aria-hidden />
      ) : (
        <Info size={18} className="text-sky shrink-0 mt-[3px]" aria-hidden />
      )}
      <span className="flex-1 min-w-0 py-0.5 [text-wrap:pretty]">{t.text}</span>
      {t.action ? (
        <button
          type="button"
          onClick={() => {
            t.action?.run();
            dismiss();
          }}
          className="press shrink-0 h-7 px-2.5 rounded-[9px] text-[13px] font-medium text-regolith ring-1 ring-inset ring-white/[0.14] hover:bg-white/[0.07]"
        >
          {t.action.label}
        </button>
      ) : null}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="press shrink-0 w-7 h-7 grid place-items-center rounded-[9px] text-shade hover:text-regolith hover:bg-white/[0.07]"
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
