import { forwardRef, type ComponentProps } from 'react';
import { cn } from './utils.js';

export const Input = forwardRef<HTMLInputElement, ComponentProps<'input'>>(function Input(
  { className, type = 'text', ...props }, ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-[15px] text-foreground transition-colors placeholder:text-muted-foreground/70 hover:border-muted-foreground/60 focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<'textarea'>>(function Textarea(
  { className, rows = 3, ...props }, ref,
) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      className={cn(
        'flex w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2.5 text-[15px] leading-relaxed text-foreground transition-colors placeholder:text-muted-foreground/70 hover:border-muted-foreground/60 focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
});
