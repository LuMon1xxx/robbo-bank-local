import { cva } from 'class-variance-authority';

export const badgeVariants = cva(
  'inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-colors [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]',
        secondary: 'bg-[var(--color-muted)] text-[var(--color-fg)]',
        gold: 'border-[var(--color-gold-border)] bg-[var(--color-gold-surface)] text-[var(--color-gold-text)]',
        accrual:
          'border-[var(--color-accrual-border)] bg-[var(--color-accrual-soft)] text-[var(--color-accrual-text)]',
        debit:
          'border-[var(--color-debit-border)] bg-[var(--color-debit-soft)] text-[var(--color-debit-text)]',
        reversal:
          'border-[var(--color-reversal-border)] bg-[var(--color-reversal-soft)] text-[var(--color-reversal-text)]',
        destructive:
          'border-[var(--color-debit-border)] bg-[var(--color-debit-soft)] text-[var(--color-debit-text)]',
        success:
          'border-[var(--color-accrual-border)] bg-[var(--color-accrual-soft)] text-[var(--color-accrual-text)]',
        outline: 'border-[var(--color-border-color)] text-[var(--color-fg)]',
        ghost: 'text-[var(--color-muted-fg)]',
        link: 'text-[var(--color-primary-accent)] underline-offset-4 hover:underline',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);
