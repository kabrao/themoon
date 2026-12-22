import type { ReactNode } from 'react';
import { cn } from '../../lib/format';
import { MoonMark } from '../Avatar';

/**
 * The one empty-state recipe (DESIGN.md): a small real moon, one serif line, one plain sentence,
 * and an action when there is one.
 */
export function EmptyState({
  title,
  children,
  action,
  size = 44,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  size?: number;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center px-6 py-10', className)}>
      <MoonMark size={size} />
      <p className="font-display text-[20px] leading-tight mt-4 [text-wrap:balance]">{title}</p>
      {children ? <p className="text-[14.5px] text-dust mt-1.5 max-w-xs [text-wrap:balance]">{children}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
