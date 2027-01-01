import * as LabelPrimitive from '@radix-ui/react-label';
import { forwardRef, type ComponentProps } from 'react';
import { cn } from './utils.js';

export const Label = forwardRef<HTMLLabelElement, ComponentProps<typeof LabelPrimitive.Root>>(function Label(
  { className, ...props }, ref,
) {
  return (
    <LabelPrimitive.Root
      ref={ref}
      className={cn('text-[13px] font-medium leading-none text-muted-foreground', className)}
      {...props}
    />
  );
});

export function Field({ label, htmlFor, hint, children, className }: {
  label: string; htmlFor?: string; hint?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn('grid gap-2', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-[13px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}
