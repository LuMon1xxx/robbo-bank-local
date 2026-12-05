import type { ReactElement } from 'react';
import { cn } from '../domain/utils';

export interface RobboCoinIconProps {
  className?: string;
  size?: number;
}

export interface CoinBalanceProps {
  amount: number;
  size?: 'sm' | 'md' | 'lg';
  showUnit?: boolean;
  pulseKey?: number | string;
  pulseTone?: 'accrual' | 'debit' | null;
  className?: string;
  'data-testid'?: string;
}

/**
 * Фирменная шестерёнка-монета RobboCoin с тиснёной буквой «R».
 * Чистый inline SVG — работает 100% офлайн под строгим CSP.
 */
export function RobboCoinIcon({ className, size = 16 }: RobboCoinIconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('inline-block shrink-0', className)}
    >
      {/* 8-зубчатый обод шестерёнки */}
      <path
        d="M10.4 1.8h3.2l.55 2.15a8.3 8.3 0 0 1 2.02.84l1.92-1.13 2.26 2.26-1.13 1.92c.36.63.64 1.31.84 2.02l2.14.54v3.2l-2.14.54a8.3 8.3 0 0 1-.84 2.02l1.13 1.92-2.26 2.26-1.92-1.13a8.3 8.3 0 0 1-2.02.84l-.55 2.15h-3.2l-.55-2.15a8.3 8.3 0 0 1-2.02-.84l-1.92 1.13-2.26-2.26 1.13-1.92a8.3 8.3 0 0 1-.84-2.02L1.8 13.6v-3.2l2.14-.54c.2-.71.48-1.39.84-2.02L3.65 5.92l2.26-2.26 1.92 1.13c.63-.36 1.31-.64 2.02-.84L10.4 1.8Z"
        fill="var(--color-gold-rim)"
      />
      {/* Золотой диск монеты */}
      <circle cx="12" cy="12" r="8.1" fill="var(--color-gold-coin)" />
      {/* Внутренний кант */}
      <circle
        cx="12"
        cy="12"
        r="6.4"
        stroke="var(--color-gold-rim)"
        strokeWidth="0.9"
        strokeOpacity="0.65"
      />
      {/* Тиснёная буква R (тёмная бронза для контраста в обеих темах) */}
      <path
        d="M9.15 16.3V7.7h3.35c1.7 0 2.75.92 2.75 2.42 0 1.08-.58 1.9-1.56 2.23l1.86 3.95h-1.88l-1.64-3.68H10.8v3.68H9.15Zm1.65-5.05h1.52c.78 0 1.24-.42 1.24-1.12 0-.7-.46-1.08-1.24-1.08H10.8v2.2Z"
        fill="#5C3800"
      />
    </svg>
  );
}

const SIZE_STYLES = {
  sm: {
    pill: 'gap-1 px-2 py-0.5 text-xs font-semibold',
    unit: 'text-[10px] font-semibold opacity-80',
    debtTag: 'text-[10px] font-semibold',
    coin: 14,
  },
  md: {
    pill: 'gap-1.5 px-2.5 py-1 text-sm font-bold',
    unit: 'text-xs font-semibold opacity-80',
    debtTag: 'text-[11px] font-semibold',
    coin: 16,
  },
  lg: {
    pill: 'gap-2 px-3.5 py-1.5 text-[30px] leading-none font-bold tracking-tight',
    unit: 'text-sm font-bold opacity-85 self-end pb-0.5',
    debtTag: 'text-xs font-bold self-center',
    coin: 26,
  },
} as const;

export function CoinBalance({
  amount,
  size = 'md',
  showUnit = false,
  pulseKey,
  pulseTone = null,
  className,
  'data-testid': testId,
}: CoinBalanceProps): ReactElement {
  const isDebt = amount < 0;
  const spec = SIZE_STYLES[size];
  const shouldPulse = pulseKey !== undefined && pulseKey !== 0 && pulseKey !== '';
  const pulseClass = shouldPulse
    ? pulseTone === 'accrual'
      ? 'animate-coin-pop-accrual'
      : pulseTone === 'debit'
        ? 'animate-coin-pop-debit'
        : 'animate-coin-pop'
    : undefined;

  const formatted = isDebt ? `−${Math.abs(amount)}` : String(amount);

  return (
    <span data-testid={testId} className={cn('inline-flex shrink-0', className)}>
      <span
        key={shouldPulse ? String(pulseKey) : 'static'}
        className={cn(
          'money-num inline-flex items-center rounded-full border whitespace-nowrap select-none',
          spec.pill,
          isDebt
            ? 'border-[var(--color-debit-border)] bg-[var(--color-debit-soft)] text-[var(--color-debit-text)]'
            : 'border-[var(--color-gold-border)] bg-[var(--color-gold-surface)] text-[var(--color-gold-text)]',
          pulseClass,
        )}
      >
        <RobboCoinIcon size={spec.coin} />
        <span>{formatted}</span>
        {showUnit && <span className={spec.unit}>RC</span>}
        {isDebt && <span className={spec.debtTag}>· долг</span>}
      </span>
    </span>
  );
}
