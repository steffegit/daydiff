import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ComponentProps } from 'react';
import { cn } from './utils.js';

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
        secondary: 'border border-border bg-secondary text-secondary-foreground hover:border-input hover:bg-accent hover:text-foreground',
        outline: 'border border-border bg-card text-foreground hover:border-input hover:bg-accent',
        ghost: 'text-muted-foreground hover:bg-accent hover:text-foreground',
        brand: 'bg-brand text-white hover:brightness-110',
        destructive: 'bg-destructive text-destructive-foreground hover:brightness-110',
        dangerOutline: 'border border-destructive/40 bg-transparent text-destructive hover:bg-destructive/10',
        link: 'h-auto rounded-sm p-0 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
      },
      size: {
        sm: 'h-8 px-2.5 text-[13px] [&_svg]:size-3.5',
        default: 'h-10 px-3.5 [&_svg]:size-4',
        lg: 'h-11 px-5 text-[15px] [&_svg]:size-[18px]',
        icon: 'size-10 p-0 [&_svg]:size-[18px]',
        iconSm: 'size-8 p-0 [&_svg]:size-4',
        link: 'p-0',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'default' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, asChild = false, type, ...props }, ref,
) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...(asChild ? {} : { type: type ?? 'button' })}
      {...props}
    />
  );
});

export { buttonVariants };
