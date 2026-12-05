import { useMemo, useState } from 'react';
import { AlertTriangle, CheckSquare } from 'lucide-react';
import { cn } from '../../domain/utils';
import { WEEKDAYS, type GroupInfo, type ReasonTemplate, type Student } from '../../types';
import { CoinBalance } from '../RobboCoin';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import type { RepeatBatchCandidate } from './LessonHeader';

const WEEKDAY_OPTIONS = [
  { value: '', label: 'Не выбран' },
  ...WEEKDAYS.map((d) => ({ value: d, label: d })),
];

function fmtRepeatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(d);
}

/* ============================================================================
   CreateGroupModal
   ============================================================================ */

export interface CreateGroupModalProps {
  open: boolean;
  name: string;
  weekday: string;
  time: string;
  busy: boolean;
  error: string | null;
  onNameChange: (v: string) => void;
  onWeekdayChange: (v: string) => void;
  onTimeChange: (v: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function CreateGroupModal({
  open,
  name,
  weekday,
  time,
  busy,
  error,
  onNameChange,
  onWeekdayChange,
  onTimeChange,
  onClose,
  onSubmit,
}: CreateGroupModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent maxWidth={420}>
        <DialogHeader>
          <DialogTitle>Новая группа</DialogTitle>
          <DialogDescription>Название — до 10 символов, расписание — по желанию</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="group-new-name" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
              Название
            </Label>
            <Input
              id="group-new-name"
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !busy) {
                  e.preventDefault();
                  onSubmit();
                }
              }}
              placeholder="Например: Олимп-1"
              maxLength={10}
              data-testid="group-new-name"
              autoFocus
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <Label className="mb-1 block text-xs text-[var(--color-muted-fg)]">День недели</Label>
              <Select
                value={weekday}
                onValueChange={onWeekdayChange}
                options={WEEKDAY_OPTIONS}
                data-testid="group-new-weekday"
              />
            </div>
            <div className="flex-1">
              <Label htmlFor="group-new-time" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
                Время
              </Label>
              <Input
                id="group-new-time"
                type="time"
                value={time}
                onChange={(e) => onTimeChange(e.target.value)}
                data-testid="group-new-time"
              />
            </div>
          </div>
          {error && (
            <p
              role="alert"
              data-testid="group-create-error"
              className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
            >
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button
            type="button"
            onClick={onSubmit}
            disabled={busy}
            data-testid="group-create-submit"
          >
            {busy ? 'Создание…' : 'Создать'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   EditGroupModal (Переименование и расписание)
   ============================================================================ */

export interface EditGroupModalProps {
  targetName: string | null;
  value: string;
  weekday: string;
  time: string;
  busy: boolean;
  error: string | null;
  onValueChange: (v: string) => void;
  onWeekdayChange: (v: string) => void;
  onTimeChange: (v: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function EditGroupModal({
  targetName,
  value,
  weekday,
  time,
  busy,
  error,
  onValueChange,
  onWeekdayChange,
  onTimeChange,
  onClose,
  onSubmit,
}: EditGroupModalProps) {
  return (
    <Dialog
      open={targetName !== null}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent maxWidth={420}>
        <DialogHeader>
          <DialogTitle>
            {targetName ? `Группа «${targetName}»` : 'Редактировать группу'}
          </DialogTitle>
          <DialogDescription>Название и расписание занятий</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="group-rename-input" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
              Название
            </Label>
            <Input
              id="group-rename-input"
              value={value}
              onChange={(e) => onValueChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !busy) {
                  e.preventDefault();
                  onSubmit();
                }
              }}
              maxLength={10}
              data-testid="group-rename-input"
              autoFocus
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <Label className="mb-1 block text-xs text-[var(--color-muted-fg)]">День недели</Label>
              <Select
                value={weekday}
                onValueChange={onWeekdayChange}
                options={WEEKDAY_OPTIONS}
                data-testid="group-rename-weekday"
              />
            </div>
            <div className="flex-1">
              <Label htmlFor="group-rename-time" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
                Время
              </Label>
              <Input
                id="group-rename-time"
                type="time"
                value={time}
                onChange={(e) => onTimeChange(e.target.value)}
                data-testid="group-rename-time"
              />
            </div>
          </div>
          {error && (
            <p
              role="alert"
              data-testid="group-rename-error"
              className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
            >
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button
            type="button"
            onClick={onSubmit}
            disabled={busy}
            data-testid="group-rename-submit"
          >
            {busy ? 'Сохранение…' : 'Сохранить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   MoveStudentModal
   ============================================================================ */

export interface MoveStudentModalProps {
  target: { id: string; fullName: string; from: string } | null;
  groups: GroupInfo[];
  value: string;
  isNew: boolean;
  busy: boolean;
  error: string | null;
  onSelectChange: (v: string) => void;
  onNewValueChange: (v: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function MoveStudentModal({
  target,
  groups,
  value,
  isNew,
  busy,
  error,
  onSelectChange,
  onNewValueChange,
  onClose,
  onSubmit,
}: MoveStudentModalProps) {
  const moveOptions = useMemo(
    () => [
      { value: '', label: 'Без группы' },
      ...groups.map((g) => ({ value: g.name, label: `${g.name} (${g.count})` })),
      { value: '__new__', label: '＋ Новая группа…' },
    ],
    [groups],
  );

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent maxWidth={420}>
        <DialogHeader>
          <DialogTitle>Перенос ученика</DialogTitle>
          <DialogDescription>
            {target ? `${target.fullName} · сейчас: ${target.from || 'без группы'}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1 block text-xs text-[var(--color-muted-fg)]">Новая группа</Label>
            <Select
              value={isNew ? '__new__' : value}
              onValueChange={onSelectChange}
              options={moveOptions}
              data-testid="move-group-select"
            />
          </div>
          {isNew && (
            <div>
              <Label htmlFor="move-group-new" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
                Название новой группы
              </Label>
              <Input
                id="move-group-new"
                value={value}
                onChange={(e) => onNewValueChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !busy) {
                    e.preventDefault();
                    onSubmit();
                  }
                }}
                maxLength={10}
                placeholder="Название, до 10 символов"
                data-testid="move-group-new"
                autoFocus
              />
            </div>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
            >
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button
            type="button"
            onClick={onSubmit}
            disabled={busy}
            data-testid="move-group-submit"
          >
            {busy ? 'Перенос…' : 'Перенести'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================================
   RepeatBatchModal (интерактивные чекбоксы + янтарный гард «уже начисляли сегодня»)
   ============================================================================ */

export interface RepeatBatchModalProps {
  batch: RepeatBatchCandidate;
  groupStudents: Student[];
  studentById: Map<string, Student>;
  reasons: ReasonTemplate[];
  alreadyAccruedToday: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (selectedStudents: Student[]) => void;
  onLoadToRoster: (studentIds: string[]) => void;
}

export function RepeatBatchModal({
  batch,
  groupStudents,
  studentById,
  reasons,
  alreadyAccruedToday,
  busy,
  onClose,
  onConfirm,
  onLoadToRoster,
}: RepeatBatchModalProps) {
  const initialActiveIds = useMemo(() => {
    const ids = new Set<string>();
    for (const id of batch.studentIds) {
      const st = studentById.get(id);
      if (st && st.status === 'active') ids.add(id);
    }
    return ids;
  }, [batch.studentIds, studentById]);

  const skippedCount = useMemo(() => {
    let n = 0;
    for (const id of batch.studentIds) {
      const st = studentById.get(id);
      if (!st || st.status !== 'active') n += 1;
    }
    return n;
  }, [batch.studentIds, studentById]);

  // Полный список кандидатов: активные ученики группы + активные участники батча (если кто-то перешёл)
  const candidates = useMemo(() => {
    const byId = new Map<string, Student>();
    for (const st of groupStudents) {
      if (st.status === 'active') byId.set(st.id, st);
    }
    for (const id of initialActiveIds) {
      const st = studentById.get(id);
      if (st && st.status === 'active') byId.set(st.id, st);
    }
    return Array.from(byId.values()).sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'));
  }, [groupStudents, initialActiveIds, studentById]);

  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set(initialActiveIds));

  const selectedStudents = useMemo(
    () => candidates.filter((st) => checkedIds.has(st.id)),
    [candidates, checkedIds],
  );

  const lackingStudents = useMemo(
    () =>
      batch.opType === 'write_off'
        ? selectedStudents.filter((st) => st.balance < batch.amount)
        : [],
    [batch.opType, batch.amount, selectedStudents],
  );

  const reasonInfo = useMemo(() => {
    if (batch.reasonId == null) return { valid: true, label: batch.reasonLabel || 'Без причины' };
    const r = reasons.find((x) => x.id === batch.reasonId);
    const compatible = !!r && r.is_active && (r.kind === batch.opType || r.kind === 'any');
    return { valid: compatible, label: compatible ? r.label : null };
  }, [batch.reasonId, batch.reasonLabel, batch.opType, reasons]);

  const sign = batch.opType === 'accrual' ? '+' : '−';
  const totalAmount = selectedStudents.length * batch.amount;

  function toggleOne(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (checkedIds.size === candidates.length) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(candidates.map((c) => c.id)));
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent maxWidth={480} data-testid="repeat-batch-modal">
        <DialogHeader>
          <DialogTitle>
            Повторить прошлое занятие{batch.groupName ? ` · ${batch.groupName}` : ''}?
          </DialogTitle>
          <DialogDescription>
            {fmtRepeatDate(batch.createdAt)} · {reasonInfo.label ?? 'причина недоступна'} ·{' '}
            <span className="money-num font-semibold text-[var(--color-fg)]">
              {sign}
              {batch.amount} RC
            </span>{' '}
            каждому
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {alreadyAccruedToday && batch.opType === 'accrual' && (
            <div
              role="alert"
              data-testid="repeat-today-warning"
              className="flex items-start gap-2 rounded-[var(--radius-m)] border border-[var(--color-warning-fill)]/50 bg-[var(--color-warning-light)] px-3 py-2 text-xs font-medium text-[var(--color-warning-text)] dark:bg-[var(--color-warning-fill)]/15 dark:text-[var(--color-warning-dark)]"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>Сегодня этой группе уже начисляли — проверьте перед повтором</span>
            </div>
          )}

          {!reasonInfo.valid && (
            <p
              role="alert"
              className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
            >
              Причина удалена или выключена — повтор невозможен.
            </p>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--color-muted-fg)]">
              <span>
                Отметьте присутствующих:{' '}
                <b className="money-num text-[var(--color-fg)]">
                  {selectedStudents.length} из {candidates.length}
                </b>
                {selectedStudents.length > 0 && (
                  <>
                    {' '}
                    · Итого:{' '}
                    <b className="money-num text-[var(--color-fg)]">
                      {sign}
                      {totalAmount} RC
                    </b>
                  </>
                )}
              </span>
              {candidates.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAll}
                  className="cursor-pointer bg-transparent p-0 text-xs font-medium text-[var(--color-primary-600)] hover:underline dark:text-[var(--color-primary-300)]"
                >
                  {checkedIds.size === candidates.length ? 'Снять всех' : 'Выбрать всех'}
                </button>
              )}
            </div>

            {candidates.length === 0 ? (
              <p className="rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-3 py-4 text-center text-xs text-[var(--color-muted-fg)]">
                Активных учеников для повтора нет
              </p>
            ) : (
              <div className="max-h-56 divide-y divide-[var(--color-border-color)]/60 overflow-y-auto rounded-[var(--radius-m)] border border-[var(--color-border-color)]">
                {candidates.map((st) => {
                  const checked = checkedIds.has(st.id);
                  const lacks = checked && batch.opType === 'write_off' && st.balance < batch.amount;
                  return (
                    <label
                      key={st.id}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs transition-colors',
                        lacks
                          ? 'bg-[var(--color-debit-soft,#FDECEC)]/65 dark:bg-[rgba(239,68,68,0.16)]'
                          : checked
                            ? 'bg-[var(--color-primary-100)]/30 dark:bg-[var(--color-primary-100)]/15'
                            : 'hover:bg-[var(--color-muted)]/40',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOne(st.id)}
                          aria-label={`Повторить для ${st.full_name}`}
                          className="size-4 shrink-0 cursor-pointer accent-[var(--color-primary)]"
                        />
                        <span className="truncate font-medium text-[var(--color-fg)]">
                          {st.full_name}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {lacks && (
                          <span className="money-num text-[11px] font-semibold text-[var(--color-debit-text,#9B1C1C)] dark:text-[#FCA5A5]">
                            мало (−{batch.amount - st.balance})
                          </span>
                        )}
                        <CoinBalance amount={st.balance} size="sm" />
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {skippedCount > 0 && (
            <p className="text-xs text-[var(--color-muted-fg)]">
              Пропущено из прошлого занятия (в архиве или удалены): {skippedCount}
            </p>
          )}

          {lackingStudents.length > 0 && (
            <p
              role="alert"
              className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
            >
              Не хватает монет у:{' '}
              {lackingStudents
                .slice(0, 4)
                .map((s) => `${s.full_name} (${s.balance})`)
                .join(', ')}
              {lackingStudents.length > 4 ? ` и ещё ${lackingStudents.length - 4}` : ''}. Снимите
              галочки, чтобы продолжить.
            </p>
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || selectedStudents.length === 0}
            data-testid="repeat-load-selection"
            onClick={() => onLoadToRoster(selectedStudents.map((s) => s.id))}
          >
            <CheckSquare className="size-3.5" aria-hidden="true" />
            Загрузить выбор в урок
          </Button>
          <Button
            type="button"
            variant={batch.opType === 'write_off' ? 'debit' : 'accrual'}
            disabled={
              busy ||
              !reasonInfo.valid ||
              selectedStudents.length === 0 ||
              lackingStudents.length > 0
            }
            onClick={() => onConfirm(selectedStudents)}
          >
            {busy
              ? 'Выполнение…'
              : batch.opType === 'accrual'
                ? 'Повторить начисление'
                : 'Повторить списание'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
