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
        'flex h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-1 text-[13px] text-foreground transition-[border-color,box-shadow] placeholder:text-faint focus-visible:border-ring focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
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
        'flex w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-1.5 text-[13px] leading-relaxed text-foreground transition-[border-color,box-shadow] placeholder:text-faint focus-visible:border-ring focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
});
