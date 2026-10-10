import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Printer, RotateCcw, X } from 'lucide-react';
import { WEEKDAYS, formatGroupSchedule, localRepo } from '../lib/localRepo';
import { loadLastBulk, saveLastBulk, type LastBulk } from '../lib/lastBulk';
import { mapBusinessError } from '../lib/ui-validation';
import { BulkAccrualBar } from './BulkAccrualBar';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { Card } from '../ui/card';
import { cn } from '../lib/utils';

interface GroupsPageProps {
  version: number;
  authorName: string;
  onChanged: () => void;
  onToast: (message: string, opIds?: string[] | null) => void;
}

function newBulkKey(): string {
  try {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (c?.randomUUID) return c.randomUUID();
  } catch {
    // best-effort: ниже фолбэк
  }
  return `bulk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** «12 мая» из ISO; мусор → '?'. */
function fmtRepeatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(d);
}

/** «15.01.2026» из ISO для печати; мусор → ''. */
function fmtPrintDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/**
 * Группы: CRUD названий + состав через group_name/group_members +
 * выбор чекбоксами → BulkAccrualBar + перенос сменой группы.
 */
export function GroupsPage({ version, authorName, onChanged, onToast }: GroupsPageProps) {
  const [selectedGroup, setSelectedGroup] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newWeekday, setNewWeekday] = useState('');
  const [newTime, setNewTime] = useState('');
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameWeekday, setRenameWeekday] = useState('');
  const [renameTime, setRenameTime] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  /** F1: какая группа развернула BulkAccrualBar под своей карточкой (selection-Set не трогаем). */
  const [openedGroup, setOpenedGroup] = useState<string | null>(null);
  /** F4: confirm повтора прошлого занятия. */
  const [repeatOpen, setRepeatOpen] = useState(false);
  /** F6: группа для печати (print-only div + window.print). */
  const [printGroup, setPrintGroup] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ id: string; fullName: string; from: string } | null>(null);
  const [moveValue, setMoveValue] = useState('');
  const [moveNew, setMoveNew] = useState(false);
  const [ungroupTarget, setUngroupTarget] = useState<{ id: string; fullName: string; from: string } | null>(null);

  // version в зависимостях: localRepo не реактивен, пересчёт по bump из App.
  const groups = useMemo(() => {
    void version;
    return localRepo.listGroups();
  }, [version]);
  const students = useMemo(() => {
    void version;
    return localRepo.listStudents({ status: 'active' });
  }, [version]);
  const nameOf = useMemo(() => {
    const m = new Map(students.map((s) => [s.id, s.full_name]));
    return (id: string) => m.get(id) ?? 'ученик';
  }, [students]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) =>
        selectedGroup === '__ungrouped'
          ? !s.group_name
          : selectedGroup
            ? s.group_name === selectedGroup
            : true,
      )
      .filter((s) => (q ? s.full_name.toLowerCase().includes(q) : true))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'));
  }, [students, selectedGroup, search]);

  const ungrouped = useMemo(() => students.filter((s) => !s.group_name), [students]);

  /** F4: слепок прошлого занятия (перечитываем при каждом bump версии). */
  const lastBulk: LastBulk | null = useMemo(() => {
    void version;
    try {
      return loadLastBulk();
    } catch {
      return null;
    }
  }, [version]);

  function repeatTargets(): { valid: { id: string }[]; skipped: number } {
    if (!lastBulk) return { valid: [], skipped: 0 };
    const valid: { id: string }[] = [];
    let skipped = 0;
    for (const id of lastBulk.studentIds) {
      const s = localRepo.getStudent(id);
      if (s && s.status === 'active') valid.push({ id });
      else skipped += 1;
    }
    return { valid, skipped };
  }

  function repeatReasonLabel(): string | null {
    if (lastBulk?.reason_id == null) return null;
    const r = localRepo.listReasons().find((x) => x.id === lastBulk.reason_id);
    return r && r.is_active ? r.label : null;
  }

  function handleRepeat() {
    if (!lastBulk) return;
    const reasonLabel = repeatReasonLabel();
    if (lastBulk.reason_id != null && reasonLabel === null) {
      setError('Причина прошлого занятия недоступна (удалена или выключена) — повторите вручную через «Начислить группе»');
      setRepeatOpen(false);
      return;
    }
    const { valid, skipped } = repeatTargets();
    if (valid.length === 0) {
      setError('Повторять некому — все ученики из прошлого занятия в архиве или удалены');
      setRepeatOpen(false);
      return;
    }
    setError(null);
    try {
      const bulkKey = newBulkKey();
      const ops = localRepo.bulkAccrual(
        valid.map(({ id }) => ({ student_id: id, amount: lastBulk.amount, reason_id: lastBulk.reason_id, author_name: authorName })),
        { bulkKey },
      );
      try {
        saveLastBulk({ ...lastBulk, bulkKey, createdAt: new Date().toISOString(), studentIds: valid.map(({ id }) => id), opIds: ops.map((o) => o.id) });
      } catch {
        // best-effort: цепочка повторов не критична
      }
      setRepeatOpen(false);
      onChanged();
      onToast(
        `Повторено: ${valid.length} × ${lastBulk.amount}${skipped > 0 ? ` (пропущено ${skipped})` : ''}`,
        ops.map((o) => o.id),
      );
    } catch (e) {
      setError(mapBusinessError(e instanceof Error ? e.message : 'Не удалось повторить'));
    }
  }

  /** F6: печать — после рендера print-div зовём window.print, потом прячем. */
  useEffect(() => {
    if (!printGroup) return;
    const t = setTimeout(() => {
      try {
        window.print();
      } catch {
        // Tauri WebView: деградирует молча
      }
    }, 100);
    const done = () => setPrintGroup(null);
    window.addEventListener('afterprint', done);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printGroup]);

  const printStudents = printGroup ? students.filter((s) => s.group_name === printGroup) : [];
  const printSum = printStudents.reduce((s, st) => s + st.balance, 0);

  /** Статистика по группам: ученики · должники · Σ балансов. */
  const groupStats = useMemo(() => {
    const m = new Map<string, { count: number; debtors: number; sum: number }>();
    for (const s of students) {
      if (!s.group_name) continue;
      const cur = m.get(s.group_name) ?? { count: 0, debtors: 0, sum: 0 };
      cur.count += 1;
      if (s.balance < 0) cur.debtors += 1;
      cur.sum += s.balance;
      m.set(s.group_name, cur);
    }
    return m;
  }, [students]);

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
      const ids = visible.map((s) => s.id);
      const all = ids.every((id) => next.has(id));
      if (all) for (const id of ids) next.delete(id);
      else for (const id of ids) next.add(id);
      return next;
    });
  }

  function run(fn: () => void, okMsg: string) {
    setError(null);
    try {
      fn();
      setSelectedIds(new Set());
      onChanged();
      onToast(okMsg);
    } catch (e) {
      setError(mapBusinessError(e instanceof Error ? e.message : 'Не удалось выполнить'));
    }
  }

  return (
    <div>
      <Card className="mb-3 flex flex-wrap items-end gap-2 p-3">
        <Label className="min-w-44 flex-[2] text-xs text-[var(--color-muted-fg)]">
          Поиск ученика
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Фамилия…" className="mt-1" />
        </Label>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          Группа
        </Button>
      </Card>

      {error && (
        <p className="mb-3 rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)]">{error}</p>
      )}

      <Card className="mb-3 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] font-bold text-[var(--color-fg)]">Группы ({groups.length})</div>
          {lastBulk && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title={`Повторить прошлое занятие (${fmtRepeatDate(lastBulk.createdAt)})`}
              onClick={() => setRepeatOpen(true)}
              data-testid="group-repeat-last"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Повторить: {fmtRepeatDate(lastBulk.createdAt)} · {lastBulk.studentIds.length} уч. · +{lastBulk.amount}
            </Button>
          )}
        </div>
        {groups.length === 0 && ungrouped.length === 0 ? (
          <p className="text-[13px] text-[var(--color-muted-fg)]">Групп пока нет — создайте первую кнопкой «+ Группа».</p>
        ) : (
          <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
            <button
              type="button"
              onClick={() => { setSelectedGroup(''); setSelectedIds(new Set()); }}
              aria-pressed={selectedGroup === ''}
              data-testid="group-chip-all"
              title="Показать всех учеников"
              className={cn(
                'cursor-pointer rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-2.5 py-2 text-left',
                selectedGroup === '' && 'border-[var(--color-primary-500)] bg-[var(--color-primary-100)]/50',
              )}
            >
              <div className="text-[13px] font-bold text-[var(--color-fg)]">
                Все группы <span className="money-num font-semibold text-[var(--color-muted-fg)]">{students.length}</span>
              </div>
              <div className="text-[11px] text-[var(--color-muted-fg)]">нажмите, чтобы показать всех</div>
            </button>
            {groups.map((g) => {
              const st = groupStats.get(g.name) ?? { count: 0, debtors: 0, sum: 0 };
              const schedule = formatGroupSchedule(g);
              const selected = selectedGroup === g.name;
              const memberIds = students.filter((s) => s.group_name === g.name).map((s) => s.id);
              const opened = openedGroup === g.name;
              return (
                <div
                  key={g.name}
                  data-testid={`group-card-${g.name}`}
                  className={cn(
                    'rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-2.5 py-2',
                    selected && 'border-[var(--color-primary-500)] bg-[var(--color-primary-100)]/50',
                  )}
                >
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => { setSelectedGroup(selected ? '' : g.name); setSelectedIds(new Set()); }}
                      aria-pressed={selected}
                      title={schedule ? `Занятия: ${schedule}. Нажмите, чтобы показать состав` : 'Нажмите, чтобы показать состав'}
                      data-testid={`group-show-${g.name}`}
                      className="min-w-0 flex-1 cursor-pointer bg-transparent text-left"
                    >
                      <span className="text-[13px] font-bold text-[var(--color-fg)]">
                        {g.name} <span className="money-num font-semibold text-[var(--color-muted-fg)]">{st.count}</span>
                      </span>
                      <span className="block truncate text-[11px] text-[var(--color-muted-fg)]">
                        {[schedule, `долг: ${st.debtors}`, `Σ ${st.sum}`].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                    <Button type="button" variant="ghost" size="icon-xs" title="Переименовать" onClick={() => { setRenameTarget(g.name); setRenameValue(g.name); setRenameWeekday(g.weekday); setRenameTime(g.time); }}>
                      <Pencil className="size-3" aria-hidden="true" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-xs" title="Удалить группу" onClick={() => setDeleteTarget(g.name)}>
                      <X className="size-3" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="Печать списка группы"
                      onClick={() => setPrintGroup(g.name)}
                      data-testid={`group-print-${g.name}`}
                    >
                      <Printer className="size-3" aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="mt-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={memberIds.length === 0}
                      title={memberIds.length === 0 ? 'В группе нет учеников' : `Начислить всем ученикам группы «${g.name}» (${memberIds.length})`}
                      aria-expanded={opened}
                      onClick={() => setOpenedGroup(opened ? null : g.name)}
                      data-testid={`group-accrue-${g.name}`}
                    >
                      <span className="hidden sm:inline">Начислить группе</span>
                      <span className="sm:hidden">Начислить</span>
                    </Button>
                  </div>
                  {opened && memberIds.length > 0 && (
                    <div className="mt-1.5">
                      <BulkAccrualBar
                        selectedIds={memberIds}
                        studentName={nameOf}
                        authorName={authorName}
                        onDone={(m, opIds) => { onToast(m, opIds); }}
                        onError={(m) => setError(m)}
                        onApplied={onChanged}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {ungrouped.length > 0 && (
              <button
                type="button"
                onClick={() => { setSelectedGroup(selectedGroup === '__ungrouped' ? '' : '__ungrouped'); setSelectedIds(new Set()); }}
                aria-pressed={selectedGroup === '__ungrouped'}
                data-testid="group-ungrouped"
                title="Показать учеников без группы"
                className={cn(
                  'cursor-pointer rounded-[var(--radius-m)] border border-dashed border-[var(--color-border-color)] px-2.5 py-2 text-left',
                  selectedGroup === '__ungrouped' && 'border-[var(--color-primary-500)] bg-[var(--color-primary-100)]/50',
                )}
              >
                <div className="text-[13px] font-bold text-[var(--color-fg)]">
                  Без группы <span className="money-num font-semibold text-[var(--color-muted-fg)]">{ungrouped.length}</span>
                </div>
                <div className="text-[11px] text-[var(--color-muted-fg)]">нажмите, чтобы показать</div>
              </button>
            )}
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center gap-2 border-b border-[var(--color-border-color)] px-3 py-2.5 text-[13px]">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" checked={visible.length > 0 && visible.every((s) => selectedIds.has(s.id))} onChange={toggleVisible} />
            Выбрать всех на экране ({visible.length})
          </label>
          <span className="flex-1" />
          <span className="text-[var(--color-muted-fg)]">Выбрано: {selectedIds.size}</span>
        </div>
        {visible.length === 0 ? (
          <p className="p-6 text-center text-sm text-[var(--color-muted-fg)]">Нет учеников</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <tbody>
                {visible.map((s) => (
                  <tr key={s.id} className="border-t border-[var(--color-border-color)] first:border-t-0 hover:bg-[var(--color-muted-fg)]/5">
                    <td className="w-8 px-3 py-2">
                      <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Выбрать ${s.full_name}`} />
                    </td>
                    <td className="px-3 py-2">
                      <b className="text-[var(--color-fg)]">{s.full_name}</b>
                      <span className="text-xs text-[var(--color-muted-fg)]"> · {s.group_name || 'без группы'} · <span className="money-num">{s.balance}</span></span>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        title="Перенести в другую группу"
                        onClick={() => { setMoveTarget({ id: s.id, fullName: s.full_name, from: s.group_name }); setMoveValue(s.group_name); setMoveNew(false); }}
                        className="mr-1"
                      >
                        Перенос
                      </Button>
                      {s.group_name && (
                        <Button type="button" variant="ghost" size="sm" title="Убрать из группы" onClick={() => setUngroupTarget({ id: s.id, fullName: s.full_name, from: s.group_name })}>
                          Убрать
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selectedIds.size > 0 && (
        <BulkAccrualBar
          selectedIds={[...selectedIds]}
          studentName={nameOf}
          authorName={authorName}
          onDone={(m, opIds) => { setSelectedIds(new Set()); onToast(m, opIds); }}
          onError={(m) => setError(m)}
          onApplied={onChanged}
        />
      )}

      {createOpen && (
        <Modal title="Новая группа" subtitle="Название — до 10 символов, расписание — по желанию" onClose={() => setCreateOpen(false)} maxWidth={400} autoFocusField>
          <Label className="text-xs text-[var(--color-muted-fg)]">
            Название
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Например: А-1" maxLength={10} className="mt-1" data-testid="group-new-name" />
          </Label>
          <div className="mt-2 flex gap-2">
            <Label className="flex-1 text-xs text-[var(--color-muted-fg)]">
              День недели
              <Select value={newWeekday} onChange={(e) => setNewWeekday(e.target.value)} className="mt-1" data-testid="group-new-weekday">
                <option value="">Не выбран</option>
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </Label>
            <Label className="flex-1 text-xs text-[var(--color-muted-fg)]">
              Время
              <Input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} className="mt-1" data-testid="group-new-time" />
            </Label>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Отмена</Button>
            <Button
              type="button"
              data-testid="group-create-submit"
              onClick={() => {
                run(() => localRepo.createGroup(newName, { weekday: newWeekday, time: newTime }), `Группа «${newName.trim()}» создана`);
                setCreateOpen(false);
                setNewName('');
                setNewWeekday('');
                setNewTime('');
              }}
            >
              Создать
            </Button>
          </div>
        </Modal>
      )}

      {renameTarget && (
        <Modal title={`Переименовать «${renameTarget}»`} onClose={() => setRenameTarget(null)} maxWidth={400} autoFocusField>
          <Label className="text-xs text-[var(--color-muted-fg)]">
            Название
            <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={10} className="mt-1" />
          </Label>
          <div className="mt-2 flex gap-2">
            <Label className="flex-1 text-xs text-[var(--color-muted-fg)]">
              День недели
              <Select value={renameWeekday} onChange={(e) => setRenameWeekday(e.target.value)} className="mt-1">
                <option value="">Не выбран</option>
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </Label>
            <Label className="flex-1 text-xs text-[var(--color-muted-fg)]">
              Время
              <Input type="time" value={renameTime} onChange={(e) => setRenameTime(e.target.value)} className="mt-1" />
            </Label>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>Отмена</Button>
            <Button
              type="button"
              onClick={() => {
                const from = renameTarget;
                const to = renameValue.trim();
                run(() => {
                  localRepo.renameGroup(from, renameValue);
                  localRepo.setGroupSchedule(to || from, { weekday: renameWeekday, time: renameTime });
                }, `Группа «${from}» → «${to}»`);
                setRenameTarget(null);
                if (selectedGroup === from) setSelectedGroup(to);
                if (openedGroup === from) setOpenedGroup(to || from);
              }}
            >
              Сохранить
            </Button>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title={`Удалить группу «${deleteTarget}»?`} onClose={() => setDeleteTarget(null)} maxWidth={400}>
          <p className="text-sm">Ученики останутся в базе, но станут «без группы». История операций сохранится.</p>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Отмена</Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                const name = deleteTarget;
                run(() => localRepo.deleteGroup(name), `Группа «${name}» удалена`);
                setDeleteTarget(null);
                if (selectedGroup === name) setSelectedGroup('');
                if (openedGroup === name) setOpenedGroup(null);
              }}
            >
              Удалить
            </Button>
          </div>
        </Modal>
      )}

      {ungroupTarget && (
        <Modal title="Убрать из группы?" subtitle={`${ungroupTarget.fullName} · сейчас: ${ungroupTarget.from}`} onClose={() => setUngroupTarget(null)} maxWidth={400}>
          <p className="text-sm">
            «{ungroupTarget.fullName}» станет «без группы». Баланс и история сохранятся.
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setUngroupTarget(null)}>Отмена</Button>
            <Button
              type="button"
              onClick={() => {
                const t = ungroupTarget;
                run(() => localRepo.removeGroupMember(t.id), `«${t.fullName}» убран из группы`);
                setUngroupTarget(null);
              }}
            >
              Убрать
            </Button>
          </div>
        </Modal>
      )}

      {moveTarget && (
        <Modal title="Перенос ученика" subtitle={`${moveTarget.fullName} · сейчас: ${moveTarget.from || 'без группы'}`} onClose={() => { setMoveTarget(null); setMoveNew(false); }} maxWidth={420} autoFocusField>
          <Label className="text-xs text-[var(--color-muted-fg)]">
            Новая группа
            <Select
              value={moveNew ? '__new__' : moveValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === '__new__') {
                  setMoveNew(true);
                  setMoveValue('');
                } else {
                  setMoveNew(false);
                  setMoveValue(v);
                }
              }}
              className="mt-1"
              data-testid="move-group-select"
            >
              <option value="">Без группы</option>
              {groups.map((g) => (
                <option key={g.name} value={g.name}>
                  {g.name} ({g.count})
                </option>
              ))}
              <option value="__new__">＋ Новая группа…</option>
            </Select>
            {moveNew && (
              <Input
                value={moveValue}
                onChange={(e) => setMoveValue(e.target.value)}
                maxLength={10}
                placeholder="Название, до 10 символов"
                className="mt-1.5"
                data-testid="move-group-new"
              />
            )}
          </Label>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setMoveTarget(null); setMoveNew(false); }}>Отмена</Button>
            <Button
              type="button"
              onClick={() => {
                const t = moveTarget;
                run(() => localRepo.moveStudent(t.id, moveValue), `«${t.fullName}» → ${moveValue.trim() || 'без группы'}`);
                setMoveTarget(null);
                setMoveNew(false);
              }}
            >
              Перенести
            </Button>
          </div>
        </Modal>
      )}

      {repeatOpen && lastBulk && (() => {
        const { valid, skipped } = repeatTargets();
        const names = valid.slice(0, 6).map(({ id }) => nameOf(id));
        const reasonLabel = repeatReasonLabel();
        return (
          <ConfirmDialog
            title="Повторить прошлое занятие?"
            confirmLabel="Повторить"
            onConfirm={handleRepeat}
            onCancel={() => setRepeatOpen(false)}
            body={
              <div className="space-y-1.5">
                <p className="m-0">
                  {fmtRepeatDate(lastBulk.createdAt)} · {reasonLabel ?? 'причина недоступна'} · +{lastBulk.amount} каждому
                </p>
                <ul className="m-0 max-h-36 list-none space-y-0.5 overflow-y-auto p-0 text-[13px] text-[var(--color-muted-fg)]">
                  {names.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
                {valid.length > 6 && <p className="m-0 text-xs text-[var(--color-muted-fg)]">…и ещё {valid.length - 6}</p>}
                {skipped > 0 && <p className="m-0 text-xs text-[var(--color-danger-text)]">Пропущено (архив/нет в базе): {skipped}</p>}
                {lastBulk.reason_id != null && reasonLabel === null && (
                  <p className="m-0 text-xs text-[var(--color-danger-text)]">Причина удалена или выключена — повтор будет отклонён.</p>
                )}
              </div>
            }
          />
        );
      })()}

      {printGroup && (
        <div className="print-only" aria-hidden="true">
          <h1>Группа «{printGroup}»</h1>
          <p>
            {fmtPrintDate(new Date().toISOString())} · Учеников: {printStudents.length} · Σ баланса: {printSum}
          </p>
          <table>
            <thead>
              <tr>
                <th>№</th>
                <th>ФИО</th>
                <th>Баланс</th>
              </tr>
            </thead>
            <tbody>
              {printStudents.map((s, i) => (
                <tr key={s.id}>
                  <td>{i + 1}</td>
                  <td>{s.full_name}</td>
                  <td>{s.balance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
