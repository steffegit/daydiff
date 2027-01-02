import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { forwardRef, type ComponentProps } from 'react';
import { cn } from './utils.js';

export const Checkbox = forwardRef<HTMLButtonElement, ComponentProps<typeof CheckboxPrimitive.Root>>(function Checkbox(
  { className, ...props }, ref,
) {
  return (
    <CheckboxPrimitive.Root
      ref={ref}
      className={cn(
        'peer size-[15px] shrink-0 rounded-[4px] border border-input bg-transparent transition-colors hover:border-muted-foreground data-[state=checked]:border-brand data-[state=checked]:bg-brand data-[state=checked]:text-background data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand data-[state=indeterminate]:text-background disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        {props.checked === 'indeterminate' ? <Minus className="size-[11px]" strokeWidth={3} /> : <Check className="size-[11px]" strokeWidth={3} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
});
