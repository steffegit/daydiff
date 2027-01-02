import type { ReactNode } from 'react';
import { cn } from '../components/ui/utils.js';

export function SectionHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[20px] font-semibold tracking-[-0.01em]">{title}</h2>
        {subtitle && <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function SubHeading({ children, hint, action }: { children: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-end justify-between gap-3">
      <div>
        <h3 className="text-[13px] font-semibold">{children}</h3>
        {hint && <p className="mt-0.5 text-[12px] text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/** A group of settings rows separated by hairlines. */
export function SettingsGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('settings-group divide-y divide-border rounded-lg border border-border bg-card', className)}>{children}</div>;
}

export function SettingsRow({ title, hint, children, className, htmlFor }: { title: ReactNode; hint?: ReactNode; children?: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cn('settings-row flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3', className)}>
      <div className="min-w-[200px] flex-1">
        {htmlFor ? <label htmlFor={htmlFor} className="block font-medium">{title}</label> : <div className="font-medium">{title}</div>}
        {hint && <div className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
