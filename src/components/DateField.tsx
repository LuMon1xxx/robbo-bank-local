import { useEffect, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import {
  formatDisplayDate,
  maskDateInput,
  parseDisplayDate,
} from '../lib/ui-validation';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { cn } from '../lib/utils';

const MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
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

interface DateFieldProps {
  /** Текст в формате ДД.ММ.ГГГГ (может быть неполным/пустым). */
  value: string;
  onChange: (displayText: string) => void;
  id?: string;
  testId?: string;
}

/**
 * Дата рождения: ручной ввод цифрами с маской ДД.ММ.ГГГГ
 * (год обрезан до 4 цифр — лишнее не вписывается) + попап-календарь.
 */
const PANEL_W = 256;
const PANEL_H = 340;

export function DateField({ value, onChange, id, testId }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [view, setView] = useState(() => {
    const iso = parseDisplayDate(value);
    if (iso) {
      const [y, m] = iso.split('-').map(Number);
      return { y, m: m - 1 };
    }
    const t = todayLocal();
    return { y: t.y, m: t.m };
  });
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // Закрытие по клику мимо и по Esc.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open ]);

  function openCalendar() {
    if (open) {
      setOpen(false);
      return;
    }
    const iso = parseDisplayDate(value);
    if (iso) {
      const [y, m] = iso.split('-').map(Number);
      setView({ y, m: m - 1 });
    } else {
      const t = todayLocal();
      setView({ y: t.y, m: t.m });
    }
    // Позиция от кнопки во вьюпорте (fixed): вниз, а если не влезает — вверх.
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const x = Math.max(8, Math.min(rect.right - PANEL_W, window.innerWidth - PANEL_W - 8));
      const below = rect.bottom + 4;
      const y = below + PANEL_H > window.innerHeight ? Math.max(8, rect.top - PANEL_H - 4) : below;
      setPos({ x, y });
    } else {
      setPos(null);
    }
    setOpen(true);
  }

  function pick(y: number, m: number, d: number) {
    onChange(formatDisplayDate(toIso(y, m, d)));
    setOpen(false);
  }

  const t = todayLocal();
  const maxYear = t.y;
  const years: number[] = [];
  for (let y = MIN_YEAR; y <= maxYear; y++) years.push(y);

  const firstOffset = (new Date(view.y, view.m, 1).getDay() + 6) % 7; // Пн=0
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
    <div ref={wrapRef} className="relative">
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
        <Button
          type="button"
          variant="outline"
          size="icon"
          ref={btnRef}
          onClick={openCalendar}
          title="Выбрать в календаре"
          aria-label="Выбрать дату в календаре"
          aria-expanded={open}
          data-testid={testId ? `${testId}-calendar` : undefined}
        >
          <CalendarDays className="size-4" aria-hidden="true" />
        </Button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Календарь выбора даты"
          style={pos ? { left: pos.x, top: pos.y } : undefined}
          className="fixed z-[100] mt-1 w-64 rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-2 shadow-[var(--shadow-hover)]"
        >
          <div className="mb-1.5 flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => shiftMonth(-1)} aria-label="Предыдущий месяц">
              ‹
            </Button>
            <select
              value={view.m}
              onChange={(e) => setView((v) => ({ ...v, m: Number(e.target.value) }))}
              aria-label="Месяц"
              className="h-7 flex-1 rounded-[var(--radius-s)] border border-[var(--color-border-color)] bg-transparent px-1 text-[13px] text-[var(--color-fg)] outline-none"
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
              className="h-7 w-[76px] rounded-[var(--radius-s)] border border-[var(--color-border-color)] bg-transparent px-1 text-[13px] text-[var(--color-fg)] outline-none"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => shiftMonth(1)} aria-label="Следующий месяц">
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
                view.y > t.y ||
                (view.y === t.y && (view.m > t.m || (view.m === t.m && day > t.d)));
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
                    'rounded-[var(--radius-s)] py-1 text-[13px]',
                    isSelected
                      ? 'bg-[var(--color-primary-600)] font-bold text-white'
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
            className="mt-1 w-full text-xs"
          >
            Сегодня
          </Button>
        </div>
      )}
    </div>
  );
}
