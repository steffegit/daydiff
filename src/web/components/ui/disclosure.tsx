import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './utils.js';

export function Disclosure({ title, children, className, contentClassName, summaryClassName, defaultOpen = false, icon }: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  summaryClassName?: string;
  defaultOpen?: boolean;
  icon?: ReactNode;
}) {
  return (
    <details data-disclosure className={cn('group rounded-xl border border-border bg-card', className)} open={defaultOpen || undefined}>
      <summary className={cn('flex items-center gap-2 rounded-xl px-4 py-3 text-[14px] font-medium text-secondary-foreground transition-colors hover:bg-accent/60', summaryClassName)}>
        <ChevronRight className="disclosure-chevron size-4 shrink-0 text-muted-foreground" />
        {icon}
        <span className="min-w-0 flex-1">{title}</span>
      </summary>
      <div className={cn('px-4 pb-4 pt-1', contentClassName)}>{children}</div>
    </details>
  );
}
