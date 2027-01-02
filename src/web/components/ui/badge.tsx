import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './utils.js';

const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 text-[11.5px] font-medium leading-[18px]',
  {
    variants: {
      variant: {
        neutral: 'border-transparent bg-accent text-muted-foreground',
        outline: 'border-border bg-transparent text-muted-foreground',
        brand: 'border-transparent bg-brand-soft text-brand',
        success: 'border-transparent bg-success/12 text-success',
        warning: 'border-transparent bg-warning/12 text-warning',
        danger: 'border-transparent bg-destructive/12 text-destructive',
        solid: 'border-transparent bg-primary text-primary-foreground',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
);

export interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
