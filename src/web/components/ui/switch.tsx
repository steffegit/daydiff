import * as SwitchPrimitive from '@radix-ui/react-switch';
import { forwardRef, type ComponentProps } from 'react';
import { cn } from './utils.js';

export const Switch = forwardRef<HTMLButtonElement, ComponentProps<typeof SwitchPrimitive.Root>>(function Switch(
  { className, ...props }, ref,
) {
  return (
    <SwitchPrimitive.Root
      ref={ref}
      className={cn(
        'peer inline-flex h-[18px] w-[30px] shrink-0 items-center rounded-full border border-transparent bg-input transition-colors data-[state=checked]:bg-brand disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-[14px] translate-x-[1px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.3)] transition-transform data-[state=checked]:translate-x-[13px]" />
    </SwitchPrimitive.Root>
  );
});
