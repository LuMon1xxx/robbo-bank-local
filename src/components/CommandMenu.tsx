import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { localRepo, type Student } from '../lib/localRepo';
import { Input } from '../ui/input';
import { cn } from '../lib/utils';

interface CommandMenuProps {
  onPick: (student: Student) => void;
  onClose: () => void;
}

const MAX_SHOWN = 8;

/**
 * F5: глобальный поиск ученика (Ctrl+K) поверх всего.
 * Не Modal (чтобы не конфликтовать со стеком модалок): fixed-оверлей z-[200].
 * Enter открывает OperationDialog через onPick, Esc закрывает, фокус возвращается.
 */
export function CommandMenu({ onPick, onClose }: CommandMenuProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocus = useRef<Element | null>(null);

  useEffect(() => {
    prevFocus.current = document.activeElement;
    inputRef.current?.focus();
    return () => {
      (prevFocus.current as HTMLElement | null)?.focus?.();
    };
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = localRepo.listStudents({ status: 'active' });
    const filtered = q
      ? list.filter(
          (s) =>
            s.full_name.toLowerCase().includes(q) || (s.group_name || '').toLowerCase().includes(q),
        )
      : list;
    return filtered.sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru')).slice(0, 40);
  }, [query]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.min(results.length, MAX_SHOWN) - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      const st = results[active];
      if (st) onPick(st);
    }
  }

  const shown = results.slice(0, MAX_SHOWN);

  return (
    <div
      className="fixed inset-0 z-[200] flex justify-center bg-black/50 p-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Найти ученика"
        onClick={(e) => e.stopPropagation()}
        className="h-fit max-h-[70vh] w-full max-w-[480px] overflow-hidden rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] shadow-[var(--shadow-hover)]"
      >
        <div className="flex items-center gap-2 border-b border-[var(--color-border-color)] px-3 py-2.5">
          <Search className="size-4 shrink-0 text-[var(--color-muted-fg)]" aria-hidden="true" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            placeholder="Найти ученика… (Enter — начислить)"
            aria-label="Найти ученика"
            className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
        </div>
        {shown.length === 0 ? (
          <p className="m-0 px-3 py-4 text-sm text-[var(--color-muted-fg)]">Никого не найдено</p>
        ) : (
          <ul className="m-0 max-h-64 list-none overflow-y-auto p-1.5">
            {shown.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => onPick(s)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-s)] px-2.5 py-2 text-left text-sm',
                    i === active
                      ? 'bg-[var(--color-primary-100)] text-[var(--color-fg)]'
                      : 'text-[var(--color-fg)] hover:bg-[var(--color-muted-fg)]/10',
                  )}
                >
                  <span className="min-w-0 truncate">
                    <b>{s.full_name}</b>
                    <span className="text-xs text-[var(--color-muted-fg)]"> · {s.group_name || 'без группы'}</span>
                  </span>
                  <span className="money-num shrink-0 text-[13px] text-[var(--color-muted-fg)]">{s.balance}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {results.length > MAX_SHOWN && (
          <p className="m-0 border-t border-[var(--color-border-color)] px-3 py-1.5 text-xs text-[var(--color-muted-fg)]">
            …и ещё {results.length - MAX_SHOWN} — уточните поиск
          </p>
        )}
      </div>
    </div>
  );
}
