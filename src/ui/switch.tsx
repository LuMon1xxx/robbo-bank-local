import { cn } from '../lib/utils';

/** Тумблер-выключатель в фирменных токенах. */
export function Switch({
  checked,
  onChange,
  testId,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  testId: string;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6 w-11 shrink-0 rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]',
        checked ? 'bg-[var(--color-primary-600)]' : 'bg-[var(--color-muted-fg)]/40',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left]',
          checked ? 'left-[22px]' : 'left-0.5',
        )}
      />
    </button>
  );
}
