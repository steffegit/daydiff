import * as TabsPrimitive from '@radix-ui/react-tabs';
import { forwardRef, type ComponentProps, type ComponentRef } from 'react';
import { cn } from './utils.js';

export const Tabs = TabsPrimitive.Root;

export const TabsList = forwardRef<
  ComponentRef<typeof TabsPrimitive.List>,
  ComponentProps<typeof TabsPrimitive.List>
>(function TabsList({ className, ...props }, ref) {
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn('inline-flex items-center gap-0.5 rounded-md bg-accent p-0.5 text-muted-foreground', className)}
      {...props}
    />
  );
});

export const TabsTrigger = forwardRef<
  ComponentRef<typeof TabsPrimitive.Trigger>,
  ComponentProps<typeof TabsPrimitive.Trigger>
>(function TabsTrigger({ className, ...props }, ref) {
  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] px-2.5 py-1 text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-foreground data-[state=active]:bg-popover data-[state=active]:text-foreground data-[state=active]:shadow-[0_0_0_0.5px_var(--input),0_1px_2px_rgba(0,0,0,0.15)]',
        className,
      )}
      {...props}
    />
  );
});

export const TabsContent = forwardRef<
  ComponentRef<typeof TabsPrimitive.Content>,
  ComponentProps<typeof TabsPrimitive.Content>
>(function TabsContent({ className, ...props }, ref) {
  return <TabsPrimitive.Content ref={ref} className={cn('outline-none', className)} {...props} />;
});
