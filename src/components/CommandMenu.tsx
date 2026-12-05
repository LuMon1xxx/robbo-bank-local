import { useMemo, useRef, useState } from 'react';
import { Archive, IdCard, Layers, Minus, Plus, Search, ShoppingBag } from 'lucide-react';
import { cn } from '../domain/utils';
import { useAppState } from '../store/appStore';
import type { GroupInfo, Student } from '../types';
import { CoinBalance } from './RobboCoin';
import { Avatar } from './ui/avatar';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

export interface CommandMenuProps {
  open: boolean;
  onClose: () => void;
  onAccrual: (st: Student) => void;
  onWriteOff: (st: Student) => void;
  onOpenCard: (st: Student) => void;
  onSelectGroup?: (groupName: string) => void;
  onOpenShop?: () => void;
}

const MAX_ACTIVE_SHOWN = 8;
const MAX_GROUPS_SHOWN = 4;
const MAX_ARCHIVED_SHOWN = 4;

type NavItem =
  | { kind: 'shop' }
  | { kind: 'student'; student: Student }
  | { kind: 'group'; group: GroupInfo }
  | { kind: 'archived'; student: Student };

export function CommandMenu({
  open,
  onClose,
  onAccrual,
  onWriteOff,
  onOpenCard,
  onSelectGroup,
  onOpenShop,
}: CommandMenuProps) {
  const { students, groups } = useAppState();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = query.trim().toLowerCase();

  const activeResults = useMemo(() => {
    const list = students.filter((s) => s.status === 'active');
    const filtered = trimmed
      ? list.filter(
          (s) =>
            s.full_name.toLowerCase().includes(trimmed) ||
            (s.group_name || '').toLowerCase().includes(trimmed),
        )
      : list;
    return filtered.sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'));
  }, [students, trimmed]);

  const shownActive = useMemo(
    () => activeResults.slice(0, MAX_ACTIVE_SHOWN),
    [activeResults],
  );

  const matchingGroups = useMemo(() => {
    if (!trimmed) return [];
    return groups
      .filter((g) => g.name.toLowerCase().includes(trimmed))
      .slice(0, MAX_GROUPS_SHOWN);
  }, [groups, trimmed]);

  const archivedMatches = useMemo(() => {
    if (!trimmed) return [];
    return students
      .filter(
        (s) =>
          s.status === 'archived' &&
          (s.full_name.toLowerCase().includes(trimmed) ||
            (s.group_name || '').toLowerCase().includes(trimmed)),
      )
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'))
      .slice(0, MAX_ARCHIVED_SHOWN);
  }, [students, trimmed]);

  const navItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [];
    if (!trimmed && onOpenShop) {
      items.push({ kind: 'shop' });
    }
    for (const student of shownActive) items.push({ kind: 'student', student });
    for (const group of matchingGroups) items.push({ kind: 'group', group });
    for (const student of archivedMatches) items.push({ kind: 'archived', student });
    return items;
  }, [trimmed, onOpenShop, shownActive, matchingGroups, archivedMatches]);

  const safeActive = navItems.length === 0 ? 0 : Math.min(active, navItems.length - 1);

  function activateItem(item: NavItem, mode: 'default' | 'accrual' | 'write_off') {
    if (item.kind === 'shop') {
      onClose();
      onOpenShop?.();
      return;
    }
    if (item.kind === 'group') {
      onClose();
      onSelectGroup?.(item.group.name);
      return;
    }
    if (item.kind === 'archived') {
      onClose();
      onOpenCard(item.student);
      return;
    }
    const st = item.student;
    if (mode === 'accrual') {
      onClose();
      onAccrual(st);
    } else if (mode === 'write_off') {
      if (st.balance > 0) {
        onClose();
        onWriteOff(st);
      }
    } else {
      onClose();
      onOpenCard(st);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(0, navItems.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = navItems[safeActive];
      if (!item) return;
      if (e.ctrlKey || e.metaKey) {
        activateItem(item, 'accrual');
      } else if (e.shiftKey) {
        activateItem(item, 'write_off');
      } else {
        activateItem(item, 'default');
      }
    }
  }

  let runningIndex = 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
        else {
          setQuery('');
          setActive(0);
        }
      }}
    >
      <DialogContent
        maxWidth={560}
        showCloseButton={false}
        overlayClassName="z-[70]"
        className="top-[12vh] z-[70] translate-y-0 overflow-hidden p-0"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          setQuery('');
          setActive(0);
          inputRef.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">Быстрый поиск ученика и команд</DialogTitle>
        <DialogDescription className="sr-only">
          Поиск по ФИО и группе. Enter открывает карточку, Ctrl+Enter начисляет, Shift+Enter
          списывает.
        </DialogDescription>

        <div className="flex items-center gap-2 border-b border-[var(--color-border-color)] px-3.5 py-2.5">
          <Search className="size-4 shrink-0 text-[var(--color-muted-fg)]" aria-hidden="true" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Найти ученика или группу… (Enter — карточка)"
            aria-label="Найти ученика"
            data-testid="command-search"
            className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
          <kbd className="rounded border border-[var(--color-border-color)] px-1.5 py-0.5 text-[10px] text-[var(--color-muted-fg)]">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {!trimmed && onOpenShop && (() => {
            const idx = runningIndex++;
            const isSelected = safeActive === idx;
            return (
              <button
                type="button"
                onMouseEnter={() => setActive(idx)}
                onClick={() => {
                  onClose();
                  onOpenShop();
                }}
                data-testid="command-open-shop"
                className={cn(
                  'mb-1.5 flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-s)] border border-[#F3AEAE]/70 px-2.5 py-2 text-left text-sm transition-colors dark:border-red-400/30',
                  isSelected
                    ? 'bg-[#FDECEC] text-[#9B1C1C] dark:bg-red-500/20 dark:text-red-200'
                    : 'bg-[#FDECEC]/50 text-[var(--color-fg)] hover:bg-[#FDECEC] dark:bg-red-500/10',
                )}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <ShoppingBag className="size-4 text-[#C92A2A] dark:text-red-300" aria-hidden="true" />
                  Открыть Кассу / Призы
                </span>
                <kbd className="rounded border border-[var(--color-border-color)] bg-[var(--color-card-bg)] px-1.5 py-0.5 text-[10px] text-[var(--color-muted-fg)]">
                  Ctrl+M
                </kbd>
              </button>
            );
          })()}

          {navItems.length === 0 ? (
            <p className="m-0 px-3 py-5 text-center text-sm text-[var(--color-muted-fg)]">
              Никого не найдено
            </p>
          ) : (
            <div className="space-y-2">
              {shownActive.length > 0 && (
                <div>
                  {trimmed && (
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--color-muted-fg)]">
                      Ученики
                    </div>
                  )}
                  <ul className="m-0 list-none p-0">
                    {shownActive.map((s) => {
                      const idx = runningIndex++;
                      const canWriteOff = s.balance > 0;
                      const isSelected = safeActive === idx;
                      return (
                        <li
                          key={s.id}
                          onMouseEnter={() => setActive(idx)}
                          className={cn(
                            'flex items-center gap-2.5 rounded-[var(--radius-s)] px-2.5 py-1.5 text-sm transition-colors',
                            isSelected
                              ? 'bg-[var(--color-primary-100)] text-[var(--color-fg)]'
                              : 'text-[var(--color-fg)]',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenCard(s);
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                          >
                            <Avatar name={s.full_name} className="size-8 shrink-0 text-xs" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-semibold">{s.full_name}</span>
                              <span className="block truncate text-xs text-[var(--color-muted-fg)]">
                                {s.group_name || 'без группы'}
                              </span>
                            </span>
                          </button>

                          <CoinBalance amount={s.balance} size="sm" className="shrink-0" />

                          <div className="flex shrink-0 items-center gap-1.5">
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="accrual-soft"
                              aria-label={`Начислить ${s.full_name}`}
                              title="Начислить монеты (Ctrl+Enter)"
                              onClick={() => {
                                onClose();
                                onAccrual(s);
                              }}
                            >
                              <Plus className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="debit-soft"
                              disabled={!canWriteOff}
                              aria-label={`Списать ${s.full_name}`}
                              title={
                                !canWriteOff
                                  ? 'Нельзя списать при нулевом или отрицательном балансе'
                                  : 'Списать монеты (Shift+Enter)'
                              }
                              onClick={() => {
                                onClose();
                                onWriteOff(s);
                              }}
                            >
                              <Minus className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              title="Карточка ученика (Enter)"
                              aria-label={`Карточка ${s.full_name}`}
                              onClick={() => {
                                onClose();
                                onOpenCard(s);
                              }}
                            >
                              <IdCard className="size-3" aria-hidden="true" />
                              <span className="hidden sm:inline">Карточка</span>
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {activeResults.length > MAX_ACTIVE_SHOWN && (
                    <p className="m-0 px-2.5 pt-1 text-xs text-[var(--color-muted-fg)]">
                      …и ещё {activeResults.length - MAX_ACTIVE_SHOWN} — уточните поиск
                    </p>
                  )}
                </div>
              )}

              {matchingGroups.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--color-muted-fg)]">
                    Группы
                  </div>
                  <ul className="m-0 list-none p-0">
                    {matchingGroups.map((g) => {
                      const idx = runningIndex++;
                      const isSelected = safeActive === idx;
                      return (
                        <li key={g.name} onMouseEnter={() => setActive(idx)}>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onSelectGroup?.(g.name);
                            }}
                            className={cn(
                              'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-sm transition-colors',
                              isSelected
                                ? 'bg-[var(--color-primary-100)] text-[var(--color-fg)]'
                                : 'text-[var(--color-fg)] hover:bg-[var(--color-muted)]',
                            )}
                          >
                            <span className="flex items-center gap-2 font-medium">
                              <Layers
                                className="size-3.5 text-[var(--color-muted-fg)]"
                                aria-hidden="true"
                              />
                              <span>{g.name}</span>
                              {(g.weekday || g.time) && (
                                <span className="text-xs text-[var(--color-muted-fg)]">
                                  {[g.weekday, g.time].filter(Boolean).join(' ')}
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-[var(--color-muted-fg)]">
                              {g.count} уч.
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {archivedMatches.length > 0 && (
                <div className="border-t border-[var(--color-border-color)] pt-1.5">
                  <div className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[var(--color-muted-fg)]">
                    <Archive className="size-3" aria-hidden="true" />
                    В архиве
                  </div>
                  <ul className="m-0 list-none p-0">
                    {archivedMatches.map((s) => {
                      const idx = runningIndex++;
                      const isSelected = safeActive === idx;
                      return (
                        <li key={s.id} onMouseEnter={() => setActive(idx)}>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenCard(s);
                            }}
                            aria-label={`Карточка ${s.full_name}`}
                            className={cn(
                              'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-sm opacity-75 transition-colors',
                              isSelected
                                ? 'bg-[var(--color-primary-100)] opacity-100'
                                : 'hover:bg-[var(--color-muted)] hover:opacity-100',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Avatar name={s.full_name} className="size-7 text-[11px]" />
                              <span className="min-w-0">
                                <span className="block truncate font-medium">{s.full_name}</span>
                                <span className="block text-xs text-[var(--color-muted-fg)]">
                                  {s.group_name || 'без группы'}
                                </span>
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <CoinBalance amount={s.balance} size="sm" />
                              <Badge variant="secondary">Архив</Badge>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="hidden items-center justify-between border-t border-[var(--color-border-color)] bg-[var(--color-bg)] px-3.5 py-1.5 text-[11px] text-[var(--color-muted-fg)] sm:flex">
          <span>Enter — карточка · Ctrl+Enter — начислить · Shift+Enter — списать</span>
          <span>↑↓ выбор</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
