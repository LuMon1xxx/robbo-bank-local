import { cva } from 'class-variance-authority';

export const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-m)] border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-150 outline-none select-none focus-visible:border-[var(--color-primary-300)] focus-visible:ring-3 focus-visible:ring-[var(--color-primary-300)]/50 active:translate-y-px disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-[var(--color-debit)] aria-invalid:ring-3 aria-invalid:ring-[var(--color-debit)]/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]',
        outline:
          'border-[var(--color-border-color)] bg-transparent text-[var(--color-fg)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-muted)]',
        secondary:
          'bg-[var(--color-muted)] text-[var(--color-fg)] hover:bg-[var(--color-border-color)]',
        ghost: 'text-[var(--color-fg)] hover:bg-[var(--color-muted)]',
        accrual:
          'bg-[var(--color-accrual)] text-white hover:bg-[var(--color-accrual-hover)] focus-visible:border-[var(--color-accrual-border)] focus-visible:ring-[var(--color-accrual)]/35',
        'accrual-soft':
          'border-[var(--color-accrual-border)] bg-[var(--color-accrual-soft)] text-[var(--color-accrual-text)] hover:border-transparent hover:bg-[var(--color-accrual)] hover:text-white focus-visible:border-[var(--color-accrual-border)] focus-visible:ring-[var(--color-accrual)]/35',
        debit:
          'bg-[var(--color-debit)] text-white hover:bg-[var(--color-debit-hover)] focus-visible:border-[var(--color-debit-border)] focus-visible:ring-[var(--color-debit)]/35',
        'debit-soft':
          'border-[var(--color-debit-border)] bg-[var(--color-debit-soft)] text-[var(--color-debit-text)] hover:border-transparent hover:bg-[var(--color-debit)] hover:text-white focus-visible:border-[var(--color-debit-border)] focus-visible:ring-[var(--color-debit)]/35',
        destructive:
          'border-[var(--color-debit-border)] bg-[var(--color-debit-soft)] text-[var(--color-debit-text)] hover:border-transparent hover:bg-[var(--color-debit)] hover:text-white',
        success:
          'bg-[var(--color-accrual)] text-white hover:bg-[var(--color-accrual-hover)]',
        link: 'text-[var(--color-primary-accent)] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 gap-1.5 px-4',
        xs: "h-7 gap-1 rounded-[var(--radius-s)] px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1 rounded-[var(--radius-s)] px-3 text-sm [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 gap-1.5 px-4 [&_svg:not([class*='size-'])]:size-4",
        icon: 'size-10',
        'icon-xs': "size-7 rounded-[var(--radius-s)] [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': "size-8 rounded-[var(--radius-s)] [&_svg:not([class*='size-'])]:size-3.5",
        'icon-lg': "size-11 [&_svg:not([class*='size-'])]:size-4.5",
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);
