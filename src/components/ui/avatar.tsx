import { cn, initialsOf } from '../../domain/utils';

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-100)] text-xs font-semibold text-[var(--color-primary-accent)] ring-1 ring-[var(--color-border-color)]',
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
