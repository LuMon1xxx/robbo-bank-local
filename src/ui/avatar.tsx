import { cn } from '../lib/utils';

/** Круг с инициалами — в фирменном стиле чипа учителя из сайдбара. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-100)] text-xs font-semibold text-[var(--color-primary-700)] dark:text-[var(--color-primary-300)]',
        className,
      )}
    >
      {initials}
    </span>
  );
}
