import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';
import { cn } from './utils.js';

export const TooltipProvider = TooltipPrimitive.Provider;
export const TooltipRoot = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({ className, sideOffset = 6, ...props }: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cn('z-[400] rounded-md bg-popover px-2 py-1 text-[12px] text-popover-foreground shadow-pop', className)}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}

export function Tooltip({ content, children, side = 'bottom' }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <TooltipRoot delayDuration={350}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{content}</TooltipContent>
    </TooltipRoot>
  );
}

/** A tooltip line with its keyboard shortcut, e.g. "Hide sidebar ⌘B". */
export function ShortcutLabel({ label, keys }: { label: ReactNode; keys: string }) {
  return (
    <span className="flex items-center gap-2">
      {label}
      <kbd className="font-sans text-[11px] text-faint">{keys}</kbd>
    </span>
  );
}
