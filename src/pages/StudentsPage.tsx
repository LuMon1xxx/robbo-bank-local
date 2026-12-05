import { useMemo, useState } from 'react';
import { Archive, Minus, Pencil, Plus, RotateCcw, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../domain/utils';
import { mapBusinessError } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { Student } from '../types';
import { BulkOperationBar } from '../components/BulkOperationBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CoinBalance } from '../components/RobboCoin';
import { Avatar } from '../components/ui/avatar';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';

type SortKey = 'name' | 'debt' | 'group';

const SORT_LABELS: Record<SortKey, string> = {
  name: 'По имени',
  debt: 'Сначала должники',
  group: 'По группе',
};

const PAGE_SIZE = 50;

export interface StudentsPageProps {
  onOpenCard: (student: Student) => void;
  onOperate: (student: Student, opType?: 'accrual' | 'write_off') => void;
  onEdit: (student: Student) => void;
  onArchive: (student: Student, mode: 'archive' | 'restore') => void;
  onCreate: () => void;
  onImport: () => void;
  authorName?: string;
}

export function StudentsPage({
  onOpenCard,
  onOperate,
  onEdit,
  onArchive,
  onCreate,
  onImport,
  authorName = 'Учитель',
}: StudentsPageProps) {
  const { students, groups } = useAppState();
  const actions = useAppActions();

  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [status, setStatus] = useState<'active' | 'archived' | 'all'>('active');
  const [onlyDebtors, setOnlyDebtors] = useState(false);
  const [sort, setSort] = useState<SortKey>('name');
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [moveManyOpen, setMoveManyOpen] = useState(false);
  const [moveManyValue, setMoveManyValue] = useState('');
  const [moveManyNew, setMoveManyNew] = useState(false);
  const [moveManyBusy, setMoveManyBusy] = useState(false);
  const [moveManyError, setMoveManyError] = useState<string | null>(null);

  const [archiveManyOpen, setArchiveManyOpen] = useState(false);
  const [archiveManyBusy, setArchiveManyBusy] = useState(false);

  const groupFilterOptions = useMemo(() => {
    const names = new Set<string>();
    for (const g of groups) names.add(g.name);
    for (const st of students) if (st.group_name) names.add(st.group_name);
    const sorted = [...names].sort((a, b) => a.localeCompare(b, 'ru'));
    return [
      { value: '', label: 'Все группы' },
      { value: '__none__', label: 'Без группы' },
      ...sorted.map((g) => ({ value: g, label: g })),
    ];
  }, [groups, students]);

  const moveGroupOptions = useMemo(() => {
    const real = groups.map((g) => g.name);
    const legacy = students.map((s) => s.group_name).filter(Boolean);
    const sorted = [...new Set([...real, ...legacy])].sort((a, b) => a.localeCompare(b, 'ru'));
    return [
      { value: '', label: 'Без группы' },
      ...sorted.map((g) => ({ value: g, label: g })),
      { value: '__new__', label: '＋ Новая группа…' },
    ];
  }, [groups, students]);

  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const nameOf = useMemo(
    () => (id: string) => studentById.get(id)?.full_name ?? 'ученик',
    [studentById],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = students
      .filter((st) => (status === 'all' ? true : st.status === status))
      .filter((st) =>
        group === '__none__' ? !st.group_name : group ? st.group_name === group : true,
      )
      .filter((st) => (onlyDebtors ? st.balance < 0 : true))
      .filter((st) =>
        q
          ? st.full_name.toLowerCase().includes(q) || (st.group_name || '').toLowerCase().includes(q)
          : true,
      );

    if (sort === 'debt') {
      list.sort((a, b) => a.balance - b.balance || a.full_name.localeCompare(b.full_name, 'ru'));
    } else if (sort === 'group') {
      list.sort(
        (a, b) =>
          (a.group_name || '\uffff').localeCompare(b.group_name || '\uffff', 'ru') ||
          a.full_name.localeCompare(b.full_name, 'ru'),
      );
    } else {
      list.sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'));
    }
    return list;
  }, [students, search, group, status, onlyDebtors, sort]);

  const total = filtered.length;
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const safePage = Math.min(page, maxPage);
  const rows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const from = total === 0 ? 0 : safePage * PAGE_SIZE + 1;
  const to = Math.min((safePage + 1) * PAGE_SIZE, total);
  const debtors = filtered.filter((st) => st.balance < 0).length;
  const balanceSum = filtered.reduce((s, st) => s + st.balance, 0);

  // Prune IDs that are no longer active or missing from the store.
  const validSelectedIds = useMemo(
    () =>
      Array.from(selectedIds).filter((id) => {
        const st = studentById.get(id);
        return !!st && st.status === 'active';
      }),
    [selectedIds, studentById],
  );

  const selectableRows = useMemo(
    () => rows.filter((r) => r.status === 'active'),
    [rows],
  );

  function reset() {
    setSearch('');
    setGroup('');
    setStatus('active');
    setOnlyDebtors(false);
    setSort('name');
    setPage(0);
    setSelectedIds(new Set());
  }

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleVisible() {
    const ids = selectableRows.map((s) => s.id);
    const all = ids.length > 0 && ids.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (all) for (const id of ids) next.delete(id);
      else for (const id of ids) next.add(id);
      return next;
    });
  }

  function deselectIds(ids: string[]) {
    const remove = new Set(ids);
    setSelectedIds((prev) => new Set(Array.from(prev).filter((id) => !remove.has(id))));
  }

  async function handleMoveMany() {
    if (validSelectedIds.length === 0 || moveManyBusy) return;
    const target = moveManyValue.trim();
    if (target.length > 10) {
      setMoveManyError('Название группы — не более 10 символов');
      return;
    }
    setMoveManyBusy(true);
    setMoveManyError(null);
    try {
      await actions.bulkMoveStudents(validSelectedIds, target);
      setSelectedIds(new Set());
      setMoveManyOpen(false);
      setMoveManyNew(false);
      toast.success(`Перенесено ${validSelectedIds.length} → ${target || 'без группы'}`);
    } catch (e) {
      setMoveManyError(mapBusinessError(e));
    } finally {
      setMoveManyBusy(false);
    }
  }

  async function handleArchiveMany() {
    if (validSelectedIds.length === 0 || archiveManyBusy) return;
    setArchiveManyBusy(true);
    try {
      await actions.bulkArchiveStudents(validSelectedIds);
      const count = validSelectedIds.length;
      setSelectedIds(new Set());
      setArchiveManyOpen(false);
      toast.success(`В архиве: ${count}`);
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setArchiveManyBusy(false);
    }
  }

  const statusOptions = useMemo(
    () => [
      { value: 'active', label: 'Активные' },
      { value: 'archived', label: 'Архив' },
      { value: 'all', label: 'Все статусы' },
    ],
    [],
  );

  const sortOptions = useMemo(
    () =>
      (Object.keys(SORT_LABELS) as SortKey[]).map((k) => ({
        value: k,
        label: SORT_LABELS[k],
      })),
    [],
  );

  const hasFilters =
    search !== '' || group !== '' || status !== 'active' || onlyDebtors || sort !== 'name';

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[1440px] flex-col gap-3 overflow-hidden p-4">
      {/* Row 1: Stats left, Import & Create right */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--color-muted-fg)]"
          data-testid="students-stats"
        >
          <span>
            Учеников: <b className="money-num text-[var(--color-fg)]">{total}</b>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            В долге:{' '}
            <b
              className={cn(
                'money-num',
                debtors > 0
                  ? 'text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]'
                  : 'text-[var(--color-fg)]',
              )}
            >
              {debtors}
            </b>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Σ баланса: <b className="money-num text-[var(--color-fg)]">{balanceSum}</b>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onImport}
            title="Импорт из .xlsx (Фамилия | Имя | Отчество | Группа | Телефон | Дата рождения)"
            data-testid="students-import-btn"
          >
            <Upload className="size-3.5" aria-hidden="true" />
            Импорт Excel
          </Button>
          <Button type="button" size="sm" onClick={onCreate} data-testid="students-create-btn">
            <Plus className="size-4" aria-hidden="true" />
            Ученик
          </Button>
        </div>
      </div>

      {/* Row 2: Single-row filter bar */}
      <Card className="flex shrink-0 flex-wrap items-center gap-2 p-2.5">
        <div className="relative min-w-44 flex-[2]">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--color-muted-fg)]"
            aria-hidden="true"
          />
          <Input
            id="students-search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Поиск по ФИО или группе…"
            aria-label="Поиск по ФИО и группе"
            className="h-9 pl-8"
            data-testid="students-search"
          />
        </div>

        <div className="w-36 shrink-0">
          <Select
            value={group}
            onValueChange={(v) => {
              setGroup(v);
              setPage(0);
            }}
            options={groupFilterOptions}
            aria-label="Группа"
            triggerClassName="h-9"
            data-testid="students-group-filter"
          />
        </div>

        <div className="w-32 shrink-0">
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v as typeof status);
              setPage(0);
            }}
            options={statusOptions}
            aria-label="Статус"
            triggerClassName="h-9"
            data-testid="students-status-filter"
          />
        </div>

        <div className="w-40 shrink-0">
          <Select
            value={sort}
            onValueChange={(v) => {
              setSort(v as SortKey);
              setPage(0);
            }}
            options={sortOptions}
            aria-label="Сортировка"
            triggerClassName="h-9"
            data-testid="students-sort"
          />
        </div>

        <label
          className={cn(
            'flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-m)] border px-2.5 text-xs font-medium transition-colors select-none',
            onlyDebtors
              ? 'border-[var(--color-danger-fill)]/50 bg-[var(--color-danger-light)] text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]'
              : 'border-[var(--color-border-color)] text-[var(--color-fg)] hover:bg-[var(--color-muted)]',
          )}
        >
          <input
            type="checkbox"
            checked={onlyDebtors}
            onChange={(e) => {
              setOnlyDebtors(e.target.checked);
              setPage(0);
            }}
            data-testid="students-debtors-only"
            className="size-3.5 cursor-pointer accent-[var(--color-danger-fill)]"
          />
          Только должники
        </label>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={reset}
          disabled={!hasFilters && validSelectedIds.length === 0}
          className="h-9 shrink-0"
          data-testid="students-reset"
        >
          Сбросить
        </Button>
      </Card>

      {/* Scrollable Table Card */}
      {rows.length === 0 ? (
        <Card className="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center text-sm text-[var(--color-muted-fg)]">
          Ученики не найдены
          <div className="mt-2.5">
            <Button type="button" variant="outline" size="sm" onClick={reset}>
              Сбросить фильтры
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 z-10 border-b border-[var(--color-border-color)] bg-[var(--color-card-bg)]">
                <tr className="text-left text-xs text-[var(--color-muted-fg)]">
                  <th className="w-11 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={
                        selectableRows.length > 0 &&
                        selectableRows.every((s) => selectedIds.has(s.id))
                      }
                      disabled={selectableRows.length === 0}
                      onChange={toggleVisible}
                      title={`Выбрать всех на странице (${selectableRows.length})`}
                      aria-label={`Выбрать всех на странице (${selectableRows.length})`}
                      data-testid="students-select-page"
                      className="size-4 cursor-pointer accent-[var(--color-primary-600)] disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </th>
                  <th className="px-3 py-2.5 font-medium">ФИО</th>
                  <th className="px-3 py-2.5 font-medium">Группа</th>
                  <th className="px-3 py-2.5 text-right font-medium">Баланс</th>
                  <th className="px-3 py-2.5 text-right font-medium">Действия</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((st) => {
                  const isActive = st.status === 'active';
                  const canWriteOff = isActive && st.balance > 0;
                  const checked = selectedIds.has(st.id);
                  return (
                    <tr
                      key={st.id}
                      data-testid={`student-row-${st.id}`}
                      className={cn(
                        'border-b border-[var(--color-border-color)] last:border-b-0 hover:bg-[var(--color-muted-fg)]/5',
                        checked && 'bg-[var(--color-primary-100)]/45 dark:bg-[var(--color-primary-100)]/25',
                      )}
                    >
                      <td className="w-11 px-3 py-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!isActive}
                          title={isActive ? `Выбрать ${st.full_name}` : 'Архивный ученик — сначала восстановите'}
                          onChange={() => toggle(st.id)}
                          aria-label={`Выбрать ${st.full_name}`}
                          className="size-4 cursor-pointer accent-[var(--color-primary-600)] disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-2.5">
                          <Avatar name={st.full_name} />
                          <span className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenCard(st)}
                              title="Открыть карточку ученика"
                              data-testid={`student-open-${st.id}`}
                              className="cursor-pointer bg-transparent p-0 text-left text-sm font-semibold text-[var(--color-primary-600)] hover:underline dark:text-[var(--color-primary-300)]"
                            >
                              {st.full_name}
                            </button>
                            {!isActive && (
                              <Badge variant="secondary" className="ml-2 h-4 px-1.5 text-[10px]">
                                архив
                              </Badge>
                            )}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[var(--color-muted-fg)]">{st.group_name || '—'}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <CoinBalance amount={st.balance} size="sm" />
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {isActive ? (
                          <span className="inline-flex items-center gap-2">
                            <Button
                              type="button"
                              variant="accrual-soft"
                              size="icon-sm"
                              onClick={() => onOperate(st, 'accrual')}
                              title={`Начислить: ${st.full_name}`}
                              aria-label={`Начислить ${st.full_name}`}
                              data-testid={`student-accrue-${st.id}`}
                            >
                              <Plus className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="debit-soft"
                              size="icon-sm"
                              disabled={!canWriteOff}
                              onClick={() => onOperate(st, 'write_off')}
                              title={
                                canWriteOff
                                  ? `Списать: ${st.full_name}`
                                  : 'Нельзя списать при нулевом или отрицательном балансе'
                              }
                              aria-label={`Списать ${st.full_name}`}
                              data-testid={`student-writeoff-${st.id}`}
                            >
                              <Minus className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onEdit(st)}
                              title="Редактировать"
                              aria-label={`Редактировать ${st.full_name}`}
                              data-testid={`student-edit-${st.id}`}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => onArchive(st, 'archive')}
                              title="В архив"
                              aria-label={`В архив ${st.full_name}`}
                              data-testid={`student-archive-${st.id}`}
                            >
                              <Archive className="size-3.5" aria-hidden="true" />
                            </Button>
                          </span>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onArchive(st, 'restore')}
                            title="Восстановить из архива"
                            data-testid={`student-restore-${st.id}`}
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            Восстановить
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex shrink-0 items-center justify-between border-t border-[var(--color-border-color)] px-3 py-2 text-xs text-[var(--color-muted-fg)]">
            <span data-testid="students-pagination-info">
              Показано {from}–{to} из {total}
              {validSelectedIds.length > 0 && (
                <span className="ml-2 font-medium text-[var(--color-fg)]">
                  · Выбрано: <span className="money-num">{validSelectedIds.length}</span>
                </span>
              )}
            </span>
            <span className="flex gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={safePage === 0}
                onClick={() => setPage(safePage - 1)}
                data-testid="students-prev-page"
              >
                ‹ Назад
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={(safePage + 1) * PAGE_SIZE >= total}
                onClick={() => setPage(safePage + 1)}
                data-testid="students-next-page"
              >
                Вперёд ›
              </Button>
            </span>
          </div>
        </Card>
      )}

      {validSelectedIds.length > 0 && (
        <div className="shrink-0">
          <BulkOperationBar
            selectedIds={validSelectedIds}
            studentName={nameOf}
            authorName={authorName}
            onDeselectIds={deselectIds}
            onSuccess={() => setSelectedIds(new Set())}
            extraActions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setMoveManyValue('');
                    setMoveManyNew(false);
                    setMoveManyError(null);
                    setMoveManyOpen(true);
                  }}
                  data-testid="students-bulk-move"
                >
                  Перенести…
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setArchiveManyOpen(true)}
                  data-testid="students-bulk-archive"
                >
                  В архив ({validSelectedIds.length})
                </Button>
              </>
            }
          />
        </div>
      )}

      <Dialog
        open={moveManyOpen}
        onOpenChange={(next) => {
          if (!next && !moveManyBusy) {
            setMoveManyOpen(false);
            setMoveManyNew(false);
          }
        }}
      >
        <DialogContent maxWidth={420}>
          <DialogHeader>
            <DialogTitle>Перенести учеников ({validSelectedIds.length})</DialogTitle>
            <DialogDescription>Атомарный перенос всех выбранных учеников</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="mb-1 block text-xs text-[var(--color-muted-fg)]">Новая группа</Label>
              <Select
                value={moveManyNew ? '__new__' : moveManyValue}
                onValueChange={(v) => {
                  setMoveManyError(null);
                  if (v === '__new__') {
                    setMoveManyNew(true);
                    setMoveManyValue('');
                  } else {
                    setMoveManyNew(false);
                    setMoveManyValue(v);
                  }
                }}
                options={moveGroupOptions}
                data-testid="students-move-select"
              />
            </div>
            {moveManyNew && (
              <div>
                <Label htmlFor="students-move-new" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
                  Название новой группы
                </Label>
                <Input
                  id="students-move-new"
                  value={moveManyValue}
                  onChange={(e) => {
                    setMoveManyValue(e.target.value);
                    setMoveManyError(null);
                  }}
                  maxLength={10}
                  placeholder="Название, до 10 символов"
                  data-testid="students-move-new"
                  autoFocus
                />
              </div>
            )}
            {moveManyError && (
              <p
                role="alert"
                className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
              >
                {moveManyError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setMoveManyOpen(false);
                setMoveManyNew(false);
              }}
              disabled={moveManyBusy}
            >
              Отмена
            </Button>
            <Button
              type="button"
              onClick={() => void handleMoveMany()}
              disabled={moveManyBusy}
              data-testid="students-move-submit"
            >
              {moveManyBusy ? 'Перенос…' : 'Перенести'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {archiveManyOpen && (
        <ConfirmDialog
          title={`В архив (${validSelectedIds.length})?`}
          body="Выбранные ученики скроются из активного списка. Балансы и история сохранятся, вернуть можно фильтром «Архив» → «Восстановить»."
          confirmLabel="В архив"
          danger
          busy={archiveManyBusy}
          onConfirm={() => void handleArchiveMany()}
          onCancel={() => !archiveManyBusy && setArchiveManyOpen(false)}
        />
      )}
    </div>
  );
}
