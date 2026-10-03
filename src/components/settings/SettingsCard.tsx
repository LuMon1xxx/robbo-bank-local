import { Palette } from 'lucide-react';
import { cn } from '../../lib/utils';

export function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-5">
      <div className="mb-4 flex items-center gap-2">
        <Palette className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
        <h2 className="font-semibold text-[var(--color-fg)]">{title}</h2>
      </div>
      {hint && <p className="-mt-2 mb-4 text-xs text-[var(--color-muted-fg)]">{hint}</p>}
      {children}
    </section>
  );
}

export function SegmentedRow<T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
  testId,
}: {
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (v: T) => void;
  testId: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-[var(--color-muted-fg)]">{label}</span>
      <div className="flex rounded-[var(--radius-s)] border border-[var(--color-border-color)] p-0.5" role="group" aria-label={label}>
        {options.map((opt) => {
          const active = value === opt;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onChange(opt)}
              aria-pressed={active}
              data-testid={`${testId}-${opt}`}
              className={cn(
                'rounded-[calc(var(--radius-s)-2px)] px-3 py-1 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]',
                active ? 'bg-[var(--color-primary-600)] text-white' : 'text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]',
              )}
            >
              {labels[opt]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
