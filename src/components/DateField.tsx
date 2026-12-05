import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { cn } from '../domain/utils';
import { formatDisplayDate, maskDateInput, parseDisplayDate } from '../domain/validation';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

const MONTHS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MIN_YEAR = 1900;

function todayLocal(): { y: number; m: number; d: number } {
  const n = new Date();
  return { y: n.getFullYear(), m: n.getMonth(), d: n.getDate() };
}

function toIso(y: number, m: number, d: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

function defaultEmptyView(): { y: number; m: number } {
  const t = todayLocal();
  return { y: Math.max(MIN_YEAR, t.y - 10), m: t.m };
}

interface DateFieldProps {
  value: string;
  onChange: (displayText: string) => void;
  id?: string;
  testId?: string;
}

export function DateField({ value, onChange, id, testId }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const iso = parseDisplayDate(value);
    if (iso) {
      const [y, m] = iso.split('-').map(Number);
      return { y, m: m - 1 };
    }
    return defaultEmptyView();
  });

  function syncViewFromValue() {
    const iso = parseDisplayDate(value);
    if (iso) {
      const [y, m] = iso.split('-').map(Number);
      setView({ y, m: m - 1 });
    } else {
      setView(defaultEmptyView());
    }
  }

  function pick(y: number, m: number, d: number) {
    onChange(formatDisplayDate(toIso(y, m, d)));
    setOpen(false);
  }

  const t = todayLocal();
  const maxYear = t.y;
  const years: number[] = [];
  for (let y = MIN_YEAR; y <= maxYear; y++) years.push(y);

  const firstOffset = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array<null>(firstOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const selectedIso = parseDisplayDate(value);

  function shiftMonth(delta: number) {
    setView((v) => {
      const m = v.m + delta;
      const y = v.y + Math.floor(m / 12);
      const mm = ((m % 12) + 12) % 12;
      if (y < MIN_YEAR) return { y: MIN_YEAR, m: 0 };
      if (y > maxYear || (y === maxYear && mm > t.m)) return { y: t.y, m: t.m };
      return { y, m: mm };
    });
  }

  return (
    <div className="flex gap-1.5">
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(maskDateInput(e.target.value))}
        placeholder="ДД.ММ.ГГГГ"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        aria-label="Дата рождения, день месяц год цифрами"
        data-testid={testId}
        className="font-mono"
      />
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) syncViewFromValue();
          setOpen(next);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Выбрать в календаре"
            aria-label="Выбрать дату в календаре"
            data-testid={testId ? `${testId}-calendar` : undefined}
          >
            <CalendarDays className="size-4" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-2.5">
          <div role="dialog" aria-label="Календарь выбора даты">
            <div className="mb-1.5 flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => shiftMonth(-1)}
                aria-label="Предыдущий месяц"
              >
                ‹
              </Button>
              <select
                value={view.m}
                onChange={(e) => setView((v) => ({ ...v, m: Number(e.target.value) }))}
                aria-label="Месяц"
                className="h-7 flex-1 rounded-[var(--radius-s)] border border-[var(--color-border-color)] bg-[var(--color-popover)] px-1 text-[13px] text-[var(--color-fg)] outline-none"
              >
                {MONTHS.map((name, i) => (
                  <option key={name} value={i}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                value={Math.min(view.y, maxYear)}
                onChange={(e) => setView((v) => ({ ...v, y: Number(e.target.value) }))}
                aria-label="Год"
                className="h-7 w-[76px] rounded-[var(--radius-s)] border border-[var(--color-border-color)] bg-[var(--color-popover)] px-1 text-[13px] text-[var(--color-fg)] outline-none"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => shiftMonth(1)}
                aria-label="Следующий месяц"
              >
                ›
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-0.5 text-center">
              {WEEKDAYS.map((d) => (
                <span key={d} className="py-0.5 text-[11px] font-semibold text-[var(--color-muted-fg)]">
                  {d}
                </span>
              ))}
              {cells.map((day, i) => {
                if (day == null) return <span key={`x${i}`} />;
                const iso = toIso(view.y, view.m, day);
                const isFuture =
                  view.y > t.y || (view.y === t.y && (view.m > t.m || (view.m === t.m && day > t.d)));
                const isSelected = selectedIso === iso;
                const isToday = view.y === t.y && view.m === t.m && day === t.d;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={isFuture}
                    onClick={() => pick(view.y, view.m, day)}
                    aria-label={`${day} ${MONTHS[view.m]} ${view.y}`}
                    aria-pressed={isSelected}
                    className={cn(
                      'cursor-pointer rounded-[var(--radius-s)] py-1 text-[13px]',
                      isSelected
                        ? 'bg-[var(--color-primary)] font-bold text-[var(--color-primary-foreground)]'
                        : 'text-[var(--color-fg)] hover:bg-[var(--color-primary-100)]',
                      isToday && !isSelected && 'ring-1 ring-[var(--color-primary-500)]',
                      isFuture && 'cursor-not-allowed opacity-30 hover:bg-transparent',
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => pick(t.y, t.m, t.d)}
              className="mt-1.5 w-full text-xs"
            >
              Сегодня
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
