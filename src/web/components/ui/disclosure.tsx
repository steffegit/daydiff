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
    <details data-disclosure className={cn('group rounded-lg border border-border', className)} open={defaultOpen || undefined}>
      <summary className={cn('flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground', summaryClassName)}>
        <ChevronRight className="disclosure-chevron size-3.5 shrink-0 text-faint" />
        {icon}
        <span className="min-w-0 flex-1">{title}</span>
      </summary>
      <div className={cn('px-3 pb-3 pt-0.5', contentClassName)}>{children}</div>
    </details>
  );
}
