import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Pencil, Plus, Zap } from 'lucide-react';
import { toast } from 'sonner';
import {
  formatFriendlyMSK,
  getTodayStudentDeltas,
  resolveOperationDisplay,
} from '../domain/derived';
import { filterHistoryOps, type HistoryOpTypeFilter } from '../domain/reports';
import { showOperationToast } from '../domain/toast';
import { cn, uid } from '../domain/utils';
import { formatDisplayDate, formatMSK, mapBusinessError } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { Operation, ReasonTemplate, Student } from '../types';
import { ReverseDialog } from './ReverseDialog';
import { CoinBalance } from './RobboCoin';
import { Avatar } from './ui/avatar';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Dialog,
  DialogDescription,
  DialogDrawerContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Select } from './ui/select';

const PAGE_SIZE = 10;
const QUICK_LOCK_MS = 400;

const TYPE_OPTIONS: { value: HistoryOpTypeFilter; label: string }[] = [
  { value: 'all', label: 'Все типы' },
  { value: 'accrual', label: 'Начисления' },
  { value: 'write_off', label: 'Списания' },
  { value: 'reversal', label: 'Отмены' },
];

export interface StudentDrawerProps {
  studentId: string | null;
  authorName?: string;
  onClose: () => void;
  onOperate: (student: Student, initialOpType?: 'accrual' | 'write_off') => void;
  onEdit: (student: Student) => void;
}

function StudentDrawerBody({
  studentId,
  authorName = 'Учитель',
  onClose,
  onOperate,
  onEdit,
}: Omit<StudentDrawerProps, 'studentId'> & { studentId: string }) {
  const { students, operations, reasons } = useAppState();
  const actions = useAppActions();

  const [page, setPage] = useState(0);
  const [reverseOp, setReverseOp] = useState<Operation | null>(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<HistoryOpTypeFilter>('all');
  const [quickLocked, setQuickLocked] = useState(false);
  const [pulseState, setPulseState] = useState<{ key: number; tone: 'accrual' | 'debit' | null }>({
    key: 0,
    tone: null,
  });
  const lockTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (lockTimerRef.current !== null) {
        window.clearTimeout(lockTimerRef.current);
      }
    };
  }, []);

  const student = useMemo(
    () => students.find((s) => s.id === studentId) ?? null,
    [students, studentId],
  );

  const reasonMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of reasons) m.set(r.id, r.label);
    return m;
  }, [reasons]);

  const reasonLabel = (id: number | null) => (id == null ? '—' : (reasonMap.get(id) ?? '—'));

  const opById = useMemo(() => new Map(operations.map((o) => [o.id, o])), [operations]);

  const quickAccrualReasons = useMemo(
    () =>
      reasons
        .filter((r) => r.is_active && r.is_quick && r.kind === 'accrual')
        .slice(0, 3),
    [reasons],
  );

  const todayDelta = useMemo(() => {
    const map = getTodayStudentDeltas(operations);
    return map.get(studentId) ?? 0;
  }, [operations, studentId]);

  const allOps = useMemo(
    () =>
      operations
        .filter((o) => o.student_id === studentId)
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [operations, studentId],
  );

  const reversedIds = useMemo(() => {
    const s = new Set<string>();
    for (const o of allOps) {
      if (o.correction_of_id) s.add(o.correction_of_id);
    }
    return s;
  }, [allOps]);

  const filteredOps = useMemo(() => {
    const base = filterHistoryOps(allOps, query, typeFilter, reasonMap);
    const q = query.trim().toLowerCase();
    if (!q) return base;
    const matchedIds = new Set(base.map((o) => o.id));
    return allOps.filter((o) => {
      if (typeFilter !== 'all' && o.op_type !== typeFilter) return false;
      if (matchedIds.has(o.id)) return true;
      const disp = resolveOperationDisplay(o, opById, reasonMap);
      return `${disp.label} ${disp.comment}`.toLowerCase().includes(q);
    });
  }, [allOps, query, typeFilter, reasonMap, opById]);

  if (!student) {
    return (
      <Dialog open onOpenChange={(next) => !next && onClose()}>
        <DialogDrawerContent maxWidth={520} overlayClassName="z-40" className="z-40 w-full max-w-[520px]">
          <div className="p-5">
            <DialogHeader>
              <DialogTitle>Ученик не найден</DialogTitle>
              <DialogDescription>Запись удалена или не существует.</DialogDescription>
            </DialogHeader>
          </div>
        </DialogDrawerContent>
      </Dialog>
    );
  }

  const archived = student.status === 'archived';
  const canWriteOff = !archived && student.balance > 0;
  const isFiltering = query.trim() !== '' || typeFilter !== 'all';
  const totalAll = allOps.length;
  const total = filteredOps.length;
  const ops = filteredOps.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min((page + 1) * PAGE_SIZE, total);

  function resetFilters() {
    setQuery('');
    setTypeFilter('all');
    setPage(0);
  }

  function reverseState(op: Operation): { disabled: boolean; title: string } {
    if (op.op_type === 'reversal') {
      return { disabled: true, title: 'Это отмена — повторная отмена запрещена' };
    }
    if (reversedIds.has(op.id)) {
      return { disabled: true, title: 'Операция уже отменена' };
    }
    if (archived) {
      return { disabled: true, title: 'Ученик в архиве — отмена недоступна' };
    }
    return { disabled: false, title: 'Отменить операцию' };
  }

  async function handleQuickAccrual(reason: ReasonTemplate) {
    if (!student || archived || quickLocked) return;
    setQuickLocked(true);
    if (lockTimerRef.current !== null) {
      window.clearTimeout(lockTimerRef.current);
    }
    lockTimerRef.current = window.setTimeout(() => {
      setQuickLocked(false);
      lockTimerRef.current = null;
    }, QUICK_LOCK_MS);

    try {
      const res = await actions.addOperation({
        student_id: student.id,
        op_type: 'accrual',
        amount: reason.default_amount,
        reason_id: reason.id,
        comment: '',
        author_name: authorName,
        idempotency_key: uid('drawer-quick'),
      });
      setPulseState((p) => ({ key: p.key + 1, tone: 'accrual' }));
      showOperationToast(
        `${student.full_name}: +${reason.default_amount} (${reason.label})`,
        res.operation.id,
        authorName,
      );
    } catch (e) {
      toast.error(mapBusinessError(e));
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && onClose()}>
        <DialogDrawerContent
          maxWidth={520}
          overlayClassName="z-40"
          className="z-40 w-full max-w-[520px]"
          data-testid="student-drawer"
          onEscapeKeyDown={(e) => {
            if (reverseOp) e.preventDefault();
          }}
        >
          <div className="flex h-full flex-col overflow-hidden px-4 pt-3.5 pb-4">
            {/* Compact header <= 215px */}
            <div className="shrink-0 space-y-2 border-b border-[var(--color-border-color)] pb-2.5">
              <DialogHeader className="mb-0 pr-8">
                <div className="flex items-start gap-2.5">
                  <Avatar name={student.full_name} className="size-9 shrink-0 text-xs" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <DialogTitle
                        className="line-clamp-2 text-[15px] leading-snug"
                        title={student.full_name}
                      >
                        {student.full_name}
                      </DialogTitle>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => onEdit(student)}
                        title="Редактировать"
                        aria-label="Редактировать ученика"
                        className="shrink-0"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                    <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      <span>{student.group_name || 'без группы'}</span>
                      {archived && <Badge variant="secondary">в архиве</Badge>}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              {/* Balance hero + primary buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <CoinBalance
                    amount={student.balance}
                    size="lg"
                    showUnit
                    pulseKey={pulseState.key}
                    pulseTone={pulseState.tone}
                    data-testid="drawer-balance"
                  />
                  {todayDelta !== 0 && (
                    <span
                      className={cn(
                        'money-num text-xs font-semibold',
                        todayDelta > 0
                          ? 'text-[#07593C] dark:text-emerald-300'
                          : 'text-[#9B1C1C] dark:text-red-300',
                      )}
                    >
                      Сегодня {todayDelta > 0 ? `+${todayDelta}` : `−${Math.abs(todayDelta)}`}
                    </span>
                  )}
                </div>

                {!archived && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="accrual"
                      onClick={() => onOperate(student, 'accrual')}
                      data-testid="drawer-accrual"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      Начислить
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="debit-soft"
                      disabled={!canWriteOff}
                      title={
                        !canWriteOff
                          ? 'Нельзя списать при нулевом или отрицательном балансе'
                          : 'Списать монеты'
                      }
                      onClick={() => onOperate(student, 'write_off')}
                      data-testid="drawer-write-off"
                    >
                      <Minus className="size-3.5" aria-hidden="true" />
                      Списать
                    </Button>
                  </div>
                )}
              </div>

              {/* 1-row quick accrual strip */}
              {!archived && quickAccrualReasons.length > 0 && (
                <div
                  data-testid="drawer-quick-strip"
                  className="flex items-center gap-1.5 overflow-x-auto"
                >
                  <span className="shrink-0 text-[11px] font-medium text-[var(--color-muted-fg)]">
                    В 1 клик:
                  </span>
                  {quickAccrualReasons.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={quickLocked}
                      onClick={() => void handleQuickAccrual(r)}
                      data-testid={`drawer-quick-${r.id}`}
                      className="money-num inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#86D4B6] bg-[#E3F6EE] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[#07593C] transition-colors hover:bg-[#0B7A53] hover:text-white disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-[#0E8259]"
                    >
                      <Zap className="size-2.5" aria-hidden="true" />
                      <span>{r.label}</span>
                      <span>+{r.default_amount}</span>
                    </button>
                  ))}
                </div>
              )}

              {(student.parent_phone || student.birth_date) && (
                <p className="m-0 truncate text-xs text-[var(--color-muted-fg)]">
                  {[student.parent_phone, formatDisplayDate(student.birth_date)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>

            {/* History section */}
            <div className="mt-2.5 mb-2 flex shrink-0 items-center justify-between">
              <span className="text-[13px] font-bold">История операций</span>
              {isFiltering && totalAll > 0 && (
                <span className="text-xs text-[var(--color-muted-fg)]">
                  Показано {total} из {totalAll}
                </span>
              )}
            </div>

            {totalAll > 0 && (
              <div className="mb-2 flex shrink-0 gap-1.5">
                <Input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Поиск: причина, комментарий, автор…"
                  aria-label="Поиск по истории операций"
                  className="h-8 text-[13px]"
                />
                <Select
                  value={typeFilter}
                  onValueChange={(v) => {
                    setTypeFilter(v as HistoryOpTypeFilter);
                    setPage(0);
                  }}
                  options={TYPE_OPTIONS}
                  aria-label="Тип операции"
                  className="w-36 shrink-0"
                  triggerClassName="h-8 text-[13px]"
                />
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {totalAll === 0 ? (
                <p className="py-6 text-center text-[13px] text-[var(--color-muted-fg)]">
                  Операций пока нет
                </p>
              ) : ops.length === 0 ? (
                <div className="py-6 text-center text-[13px] text-[var(--color-muted-fg)]">
                  Ничего не найдено
                  <div className="mt-2">
                    <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                      Сбросить
                    </Button>
                  </div>
                </div>
              ) : (
                <ul className="m-0 list-none overflow-hidden rounded-[var(--radius-m)] border border-[var(--color-border-color)] p-0">
                  {ops.map((op) => {
                    const isReversal = op.op_type === 'reversal';
                    const isReversed = reversedIds.has(op.id);
                    const resolved = resolveOperationDisplay(op, opById, reasonMap);
                    const st = reverseState(op);
                    const sign = resolved.isPlus ? '+' : '−';
                    const amountText = `${isReversal ? '↩ ' : ''}${sign}${op.amount}`;

                    return (
                      <li
                        key={op.id}
                        className="border-b border-[var(--color-border-color)] px-3 py-2 text-[13px] last:border-b-0"
                      >
                        {/* Line 1: label + signed colored amount */}
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              'min-w-0 truncate font-medium',
                              isReversal && 'text-[var(--color-muted-fg)]',
                            )}
                          >
                            {resolved.label}
                          </span>
                          <b
                            className={cn(
                              'money-num shrink-0 font-bold',
                              isReversal
                                ? 'text-[#434E63] dark:text-slate-300'
                                : resolved.isPlus
                                  ? 'text-[#07593C] dark:text-emerald-300'
                                  : 'text-[#9B1C1C] dark:text-red-300',
                              isReversed && 'line-through opacity-55',
                            )}
                          >
                            {amountText}
                          </b>
                        </div>

                        {/* Line 2: friendly MSK + comment + Отменить / Отменена */}
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--color-muted-fg)]">
                          <span
                            className="min-w-0 truncate"
                            title={`${formatMSK(op.created_at)}${op.author_name ? ` · ${op.author_name}` : ''}`}
                          >
                            {formatFriendlyMSK(op.created_at)}
                            {resolved.comment ? ` · ${resolved.comment}` : ''}
                          </span>
                          <span className="shrink-0">
                            {isReversed ? (
                              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                                Отменена
                              </Badge>
                            ) : !isReversal ? (
                              <button
                                type="button"
                                aria-label={`Отменить операцию: ${sign}${op.amount}`}
                                title={st.title}
                                disabled={st.disabled}
                                onClick={() => setReverseOp(op)}
                                className="cursor-pointer rounded-full border border-[var(--color-border-color)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-fg)] transition-colors hover:bg-[var(--color-muted)] disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                Отменить
                              </button>
                            ) : null}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {total > PAGE_SIZE && (
              <div className="mt-2.5 flex shrink-0 items-center justify-between border-t border-[var(--color-border-color)] pt-2 text-xs text-[var(--color-muted-fg)]">
                <span>
                  {from}–{to} из {total}
                </span>
                <span className="flex gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page === 0}
                    onClick={() => setPage(page - 1)}
                  >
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
            )}
          </div>
        </DialogDrawerContent>
      </Dialog>

      {reverseOp && (
        <ReverseDialog
          operation={reverseOp}
          student={student}
          reasonLabel={reasonLabel}
          authorName={authorName}
          onClose={() => setReverseOp(null)}
        />
      )}
    </>
  );
}

export function StudentDrawer({
  studentId,
  authorName = 'Учитель',
  onClose,
  onOperate,
  onEdit,
}: StudentDrawerProps) {
  if (!studentId) return null;
  return (
    <StudentDrawerBody
      key={studentId}
      studentId={studentId}
      authorName={authorName}
      onClose={onClose}
      onOperate={onOperate}
      onEdit={onEdit}
    />
  );
}
