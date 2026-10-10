import { useMemo, useState } from 'react';
import { Archive, Pencil, Plus, Upload, Zap } from 'lucide-react';
import { localRepo, type Student } from '../lib/localRepo';
import { ImportStudentsDialog } from './ImportStudentsDialog';
import { BulkAccrualBar } from './BulkAccrualBar';
import { Modal } from './Modal';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { Badge } from '../ui/badge';
import { Card } from '../ui/card';
import { Avatar } from '../ui/avatar';

type SortKey = 'name' | 'debt' | 'group';

const SORT_LABELS: Record<SortKey, string> = {
  name: 'По имени',
  debt: 'Сначала должники',
  group: 'По группе',
};

const PAGE_SIZE = 50;

interface StudentsPageProps {
  version: number;
  authorName: string;
  onOpenCard: (student: Student) => void;
  onOperate: (student: Student) => void;
  onEdit: (student: Student) => void;
  onArchive: (student: Student, mode: 'archive' | 'restore') => void;
  onCreate: () => void;
  onChanged: () => void;
  onToast: (message: string, opIds?: string[] | null) => void;
}

/** Ученики: поиск, фильтры, таблица, галочки + массовые действия, пагинация по 50, импорт Excel. */
export function StudentsPage({ version, authorName, onOpenCard, onOperate, onEdit, onArchive, onCreate, onChanged, onToast }: StudentsPageProps) {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [status, setStatus] = useState<'active' | 'archived' | 'all'>('active');
  const [sort, setSort] = useState<SortKey>('name');
  const [page, setPage] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [moveManyOpen, setMoveManyOpen] = useState(false);
  const [moveManyValue, setMoveManyValue] = useState('');
  const [archiveManyOpen, setArchiveManyOpen] = useState(false);

  const groups = useMemo(() => {
    const s = new Set<string>();
    void version;
    for (const st of localRepo.listStudents()) if (st.group_name) s.add(st.group_name);
    return [...s].sort();
  }, [version]);

  const nameOf = useMemo(() => {
    void version;
    const m = new Map(localRepo.listStudents().map((s) => [s.id, s.full_name]));
    return (id: string) => m.get(id) ?? 'ученик';
  }, [version]);

  /** Все группы для переноса: настоящие (включая пустые) + legacy-названия у учеников. */
  const moveGroupOptions = useMemo(() => {
    void version;
    const real = localRepo.listGroups().map((g) => g.name);
    const legacy = localRepo.listStudents().map((s) => s.group_name).filter(Boolean);
    return [...new Set([...real, ...legacy])].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [version]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    void version;
    const list = localRepo
      .listStudents()
      .filter((st) => (status === 'all' ? true : st.status === status))
      .filter((st) => (group ? st.group_name === group : true))
      .filter((st) =>
        q
          ? st.full_name.toLowerCase().includes(q) || (st.group_name || '').toLowerCase().includes(q)
          : true,
      );
    if (sort === 'debt') {
      list.sort(
        (a, b) => a.balance - b.balance || a.full_name.localeCompare(b.full_name, 'ru'),
      );
    } else if (sort === 'group') {
      list.sort(
        (a, b) =>
          (a.group_name || '￾').localeCompare(b.group_name || '￾', 'ru') ||
          a.full_name.localeCompare(b.full_name, 'ru'),
      );
    } else {
      list.sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'));
    }
    return list;
  }, [version, search, group, status, sort]);

  const total = filtered.length;
  const rows = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min((page + 1) * PAGE_SIZE, total);
  const debtors = filtered.filter((st) => st.balance < 0).length;
  const balanceSum = filtered.reduce((s, st) => s + st.balance, 0);

  function reset() {
    setSearch('');
    setGroup('');
    setStatus('active');
    setSort('name');
    setPage(0);
    setSelectedIds(new Set());
    setBulkError(null);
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
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const ids = rows.map((s) => s.id);
      const all = ids.length > 0 && ids.every((id) => next.has(id));
      if (all) for (const id of ids) next.delete(id);
      else for (const id of ids) next.add(id);
      return next;
    });
  }

  function handleMoveMany() {
    if (selectedIds.size === 0) return;
    setBulkError(null);
    const ids = [...selectedIds];
    // Pre-check: все id существуют + имя группы валидно — иначе не применяем ничего.
    const target = moveManyValue.trim();
    if (target.length > 10) {
      setBulkError('Название группы — не более 10 символов');
      return;
    }
    const missing = ids.filter((id) => !localRepo.getStudent(id));
    if (missing.length > 0) {
      setBulkError(`Не перенесены (${missing.length}): ${missing.slice(0, 5).map(nameOf).join(', ')}${missing.length > 5 ? ` и ещё ${missing.length - 5}` : ''}`);
      return;
    }
    const failed: string[] = [];
    for (const id of ids) {
      try {
        localRepo.moveStudent(id, moveManyValue);
      } catch {
        failed.push(nameOf(id));
      }
    }
    setSelectedIds(new Set());
    setMoveManyOpen(false);
    onChanged();
    if (failed.length > 0) {
      setBulkError(`Не перенесены (${failed.length}): ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? ` и ещё ${failed.length - 5}` : ''}`);
    } else {
      onToast(`Перенесено ${ids.length} → ${moveManyValue.trim() || 'без группы'}`);
    }
  }

  function handleArchiveMany() {
    if (selectedIds.size === 0) return;
    setBulkError(null);
    const ids = [...selectedIds];
    // Pre-check: все id существуют — иначе не применяем ничего.
    const missing = ids.filter((id) => !localRepo.getStudent(id));
    if (missing.length > 0) {
      setBulkError(`Не убраны в архив (${missing.length}): ${missing.slice(0, 5).map(nameOf).join(', ')}`);
      return;
    }
    const failed: string[] = [];
    for (const id of ids) {
      try {
        localRepo.archiveStudent(id);
      } catch {
        failed.push(nameOf(id));
      }
    }
    setSelectedIds(new Set());
    setArchiveManyOpen(false);
    onChanged();
    if (failed.length > 0) {
      setBulkError(`Не убраны в архив (${failed.length}): ${failed.slice(0, 5).join(', ')}`);
    } else {
      onToast(`В архиве: ${ids.length}`);
    }
  }

  return (
    <div>
      <Card className="mb-3 flex flex-wrap items-end gap-2 p-3">
        <Label className="flex-2 min-w-44 text-xs text-[var(--color-muted-fg)]">
          Поиск по ФИО и группе
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Иванов или А-1…"
            className="mt-1"
          />
        </Label>
        <Label className="min-w-30 flex-1 text-xs text-[var(--color-muted-fg)]">
          Группа
          <Select
            value={group}
            onChange={(e) => {
              setGroup(e.target.value);
              setPage(0);
            }}
            className="mt-1"
          >
            <option value="">Все</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
        </Label>
        <Label className="min-w-30 flex-1 text-xs text-[var(--color-muted-fg)]">
          Статус
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setPage(0);
            }}
            className="mt-1"
          >
            <option value="active">Активные</option>
            <option value="archived">Архив</option>
            <option value="all">Все</option>
          </Select>
        </Label>
        <Label className="min-w-36 flex-1 text-xs text-[var(--color-muted-fg)]">
          Сортировка
          <Select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortKey);
              setPage(0);
            }}
            className="mt-1"
            data-testid="students-sort"
          >
            {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
              <option key={k} value={k}>
                {SORT_LABELS[k]}
              </option>
            ))}
          </Select>
        </Label>
        <Button type="button" variant="outline" onClick={reset}>
          Сбросить
        </Button>
        <Button type="button" variant="outline" onClick={() => setImportOpen(true)} title="Импорт из .xlsx (Фамилия|Имя|Отчество|Группа|Телефон|Дата рождения)">
          <Upload className="size-3.5" aria-hidden="true" />
          Импорт Excel
        </Button>
        <Button type="button" onClick={onCreate}>
          <Plus className="size-4" aria-hidden="true" />
          Ученик
        </Button>
      </Card>

      {bulkError && (
        <p className="mb-3 rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)]">{bulkError}</p>
      )}

      {rows.length === 0 ? (
        <Card className="px-4 py-10 text-center text-sm text-[var(--color-muted-fg)]">
          Ученики не найдены
          <div className="mt-2.5">
            <Button type="button" variant="outline" onClick={reset}>
              Сбросить фильтры
            </Button>
          </div>
        </Card>
      ) : (
        <Card>
          <div
            className="border-b border-[var(--color-border-color)] px-3 py-2 text-[13px] text-[var(--color-muted-fg)]"
            data-testid="students-stats"
          >
            Учеников: <b className="money-num text-[var(--color-fg)]">{total}</b>
            {' · '}В долге: <b className="money-num text-[var(--color-fg)]">{debtors}</b>
            {' · '}Σ баланса: <b className="money-num text-[var(--color-fg)]">{balanceSum}</b>
          </div>
          <div className="flex items-center gap-2 border-b border-[var(--color-border-color)] px-3 py-2.5 text-[13px]">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={rows.length > 0 && rows.every((s) => selectedIds.has(s.id))}
                onChange={toggleVisible}
              />
              Выбрать всех на экране ({rows.length})
            </label>
            <span className="flex-1" />
            <span className="text-[var(--color-muted-fg)]">Выбрано: {selectedIds.size}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--color-muted-fg)]">
                  <th className="w-8 px-3 py-2.5" aria-label="Выбрать" />
                  <th className="px-3 py-2.5">ФИО</th>
                  <th className="px-3 py-2.5">Группа</th>
                  <th className="px-3 py-2.5 text-right">Баланс</th>
                  <th className="px-3 py-2.5 text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((st) => (
                  <tr key={st.id} className="border-t border-[var(--color-border-color)] hover:bg-[var(--color-muted-fg)]/5">
                    <td className="w-8 px-3 py-2">
                      <input type="checkbox" checked={selectedIds.has(st.id)} onChange={() => toggle(st.id)} aria-label={`Выбрать ${st.full_name}`} />
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-2">
                        <Avatar name={st.full_name} />
                        <span>
                          <button
                            type="button"
                            onClick={() => onOpenCard(st)}
                            title="Открыть карточку"
                            className="cursor-pointer bg-transparent p-0 text-left text-sm font-semibold text-[var(--color-primary-600)] hover:underline dark:text-[var(--color-primary-300)]"
                          >
                            {st.full_name}
                          </button>
                          {st.status === 'archived' && (
                            <span className="block text-[11px] text-[var(--color-muted-fg)]">архив</span>
                          )}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[var(--color-muted-fg)]">{st.group_name || '—'}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <b
                        className={
                          st.balance < 0
                            ? 'money-num text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]'
                            : 'money-num'
                        }
                      >
                        {st.balance}
                      </b>{' '}
                      {st.balance < 0 && <Badge variant="destructive">долг</Badge>}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {st.status === 'active' ? (
                        <span className="inline-flex items-center gap-1">
                          <Button type="button" variant="secondary" size="sm" onClick={() => onOperate(st)} title="Начислить или списать монеты">
                            <Zap className="size-3.5" aria-hidden="true" />
                            Начислить
                          </Button>
                          <Button type="button" variant="ghost" size="icon-sm" onClick={() => onEdit(st)} title="Редактировать">
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button type="button" variant="ghost" size="icon-sm" onClick={() => onArchive(st, 'archive')} title="В архив">
                            <Archive className="size-3.5" aria-hidden="true" />
                          </Button>
                        </span>
                      ) : (
                        <Button type="button" variant="outline" size="sm" onClick={() => onArchive(st, 'restore')} title="Восстановить из архива">
                          Восстановить
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-[var(--color-border-color)] px-3 py-2.5 text-[13px] text-[var(--color-muted-fg)]">
            <span>
              Показано {from}–{to} из {total}
            </span>
            <span className="flex gap-1.5">
              <Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                ‹ Назад
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={(page + 1) * PAGE_SIZE >= total}
                onClick={() => setPage(page + 1)}
              >
                Вперёд ›
              </Button>
            </span>
          </div>
        </Card>
      )}
      {selectedIds.size > 0 && (
        <BulkAccrualBar
          selectedIds={[...selectedIds]}
          studentName={nameOf}
          authorName={authorName}
          onDone={(m, opIds) => { setSelectedIds(new Set()); onToast(m, opIds); }}
          onError={(m) => setBulkError(m)}
          onApplied={onChanged}
          extraActions={
            <>
              <Button type="button" variant="outline" onClick={() => { setMoveManyValue(''); setMoveManyOpen(true); }}>
                Перенести…
              </Button>
              <Button type="button" variant="outline" onClick={() => setArchiveManyOpen(true)}>
                В архив ({selectedIds.size})
              </Button>
            </>
          }
        />
      )}

      {moveManyOpen && (
        <Modal title={`Перенести учеников (${selectedIds.size})`} onClose={() => setMoveManyOpen(false)} maxWidth={420} autoFocusField>
          <Label className="text-xs text-[var(--color-muted-fg)]">
            Новая группа
            <Select value={moveManyValue} onChange={(e) => setMoveManyValue(e.target.value)} className="mt-1" data-testid="students-move-select">
              <option value="">Без группы</option>
              {moveGroupOptions.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
          </Label>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMoveManyOpen(false)}>Отмена</Button>
            <Button type="button" onClick={handleMoveMany}>
              Перенести
            </Button>
          </div>
        </Modal>
      )}

      {archiveManyOpen && (
        <Modal title={`В архив (${selectedIds.size})?`} onClose={() => setArchiveManyOpen(false)} maxWidth={400}>
          <p className="text-sm">
            Выбранные ученики скроются из активного списка. Балансы и история сохранятся,
            вернуть можно фильтром «Архив» → «Восстановить».
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setArchiveManyOpen(false)}>Отмена</Button>
            <Button type="button" variant="destructive" onClick={handleArchiveMany}>
              В архив
            </Button>
          </div>
        </Modal>
      )}

      {importOpen && (
        <ImportStudentsDialog
          onClose={() => setImportOpen(false)}
          onChanged={onChanged}
          onDone={onToast}
        />
      )}
    </div>
  );
}

