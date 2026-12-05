import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MessageSquare, Minus, Plus, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { saveLastBulk } from '../domain/lastBulk';
import { showBulkOperationToast } from '../domain/toast';
import { cn, uid } from '../domain/utils';
import { mapBusinessError, parseAmountText } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import { ApiClientError, type InsufficientStudentDetail } from '../types';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select } from './ui/select';

export interface BulkDraftPreview {
  opType: 'accrual' | 'write_off';
  amount: number | null;
  reasonLabel: string | null;
}

export interface BulkSuccessPayload {
  bulkKey: string;
  opType: 'accrual' | 'write_off';
  amount: number;
  studentIds: string[];
  opIds: string[];
}

export interface BulkOperationBarProps {
  selectedIds: string[];
  studentName: (id: string) => string;
  authorName?: string;
  extraActions?: ReactNode;
  onDeselectIds?: (ids: string[]) => void;
  onClearSelection?: () => void;
  onSuccess?: (result: BulkSuccessPayload) => void;
  onDraftChange?: (draft: BulkDraftPreview) => void;
}

export function BulkOperationBar({
  selectedIds,
  studentName,
  authorName = 'Учитель',
  extraActions,
  onDeselectIds,
  onClearSelection,
  onSuccess,
  onDraftChange,
}: BulkOperationBarProps) {
  const { students, reasons: allReasons } = useAppState();
  const actions = useAppActions();

  const [opType, setOpType] = useState<'accrual' | 'write_off'>('accrual');
  const [reasonId, setReasonId] = useState<string>('');
  const [amountText, setAmountText] = useState('');
  const [comment, setComment] = useState('');
  const [commentOpen, setCommentOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [wasNonEmpty, setWasNonEmpty] = useState(selectedIds.length > 0);

  // При очистке выделения сбрасываем режим в безопасный accrual и очищаем комментарий
  if (selectedIds.length === 0 && wasNonEmpty) {
    setWasNonEmpty(false);
    setOpType('accrual');
    setAmountText('');
    setComment('');
    setCommentOpen(false);
    setErrorBanner(null);
  } else if (selectedIds.length > 0 && !wasNonEmpty) {
    setWasNonEmpty(true);
  }

  const reasons = useMemo(() => {
    const kinds = opType === 'accrual' ? ['accrual', 'any'] : ['write_off', 'any'];
    return allReasons.filter((r) => r.is_active && kinds.includes(r.kind));
  }, [allReasons, opType]);

  const quickReasons = useMemo(() => reasons.filter((r) => r.is_quick), [reasons]);

  const activeReason = reasons.find((r) => String(r.id) === reasonId) ?? reasons[0] ?? null;
  const effectiveReasonId = activeReason ? String(activeReason.id) : '';
  const trimmedAmount = amountText.trim();
  const parsedAmount = trimmedAmount === '' ? null : parseAmountText(trimmedAmount);
  const customInvalid = trimmedAmount !== '' && parsedAmount == null;
  const amount = customInvalid ? null : (parsedAmount ?? activeReason?.default_amount ?? 10);

  useEffect(() => {
    onDraftChange?.({
      opType,
      amount,
      reasonLabel: activeReason?.label ?? null,
    });
  }, [opType, amount, activeReason?.label, onDraftChange]);

  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const lackingStudents = useMemo(() => {
    if (opType !== 'write_off' || amount == null) return [];
    const out: { id: string; name: string; balance: number; deficit: number }[] = [];
    for (const id of selectedIds) {
      const st = studentById.get(id);
      if (st && st.balance < amount) {
        out.push({ id, name: st.full_name, balance: st.balance, deficit: amount - st.balance });
      }
    }
    return out;
  }, [opType, amount, selectedIds, studentById]);

  const selectOptions = useMemo(
    () =>
      reasons.map((r) => ({
        value: String(r.id),
        label: `${r.label} (${opType === 'accrual' ? '+' : '−'}${r.default_amount})`,
      })),
    [reasons, opType],
  );

  function switchOpType(next: 'accrual' | 'write_off') {
    if (next === opType) return;
    setOpType(next);
    setAmountText('');
    setErrorBanner(null);
  }

  function selectReason(nextId: string) {
    setReasonId(nextId);
    setAmountText('');
    setErrorBanner(null);
  }

  function handleClearSelection() {
    if (onClearSelection) onClearSelection();
    else onDeselectIds?.(selectedIds);
  }

  async function handleConfirm() {
    if (submitting || selectedIds.length === 0) return;
    if (!activeReason) {
      const msg = 'Выберите причину операции';
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }
    if (amount == null) {
      const msg = 'Сумма должна быть целым числом от 1 до 100 000';
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }
    if (opType === 'write_off' && lackingStudents.length > 0) {
      return;
    }

    setSubmitting(true);
    setErrorBanner(null);
    const trimmedComment = comment.trim();
    try {
      const bulkKey = uid('bulk');
      const res = await actions.bulkOperation({
        op_type: opType,
        bulk_key: bulkKey,
        items: selectedIds.map((student_id) => ({
          student_id,
          amount,
          reason_id: activeReason.id,
          comment: trimmedComment || undefined,
          author_name: authorName,
        })),
      });

      const opIds = res.operations.map((o) => o.id);
      saveLastBulk({
        bulkKey,
        createdAt: new Date().toISOString(),
        op_type: opType,
        reason_id: activeReason.id,
        amount,
        author_name: authorName,
        studentIds: [...selectedIds],
        opIds,
      });

      const verb = opType === 'accrual' ? 'Начислено' : 'Списано';
      showBulkOperationToast(
        `${verb} ${res.operations.length} × ${amount} RC (${activeReason.label})`,
        opIds,
        opType,
        authorName,
        bulkKey,
      );
      setAmountText('');
      setComment('');
      setCommentOpen(false);
      onSuccess?.({
        bulkKey,
        opType,
        amount,
        studentIds: [...selectedIds],
        opIds,
      });
    } catch (e) {
      if (
        e instanceof ApiClientError &&
        e.code === 'INSUFFICIENT_BALANCE' &&
        e.details &&
        typeof e.details === 'object' &&
        'insufficient' in e.details
      ) {
        const list =
          (e.details as { insufficient?: InsufficientStudentDetail[] }).insufficient ?? [];
        const names = list.map((x) => `${x.full_name} (${x.balance} < ${x.required})`);
        const msg = `Не списано никому (атомарно): не хватает монет у ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` и ещё ${names.length - 5}` : ''}`;
        setErrorBanner(msg);
        toast.error(msg);
      } else {
        const msg = `Операция не выполнена (всем или никому): ${mapBusinessError(e)}`;
        setErrorBanner(msg);
        toast.error(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const totalCoins = amount != null ? selectedIds.length * amount : null;
  const sign = opType === 'accrual' ? '+' : '−';
  const isAccrual = opType === 'accrual';

  return (
    <div
      data-testid="bulk-operation-bar"
      className={cn(
        'shrink-0 border-t-[3px] px-3 py-2 shadow-[0_-4px_16px_-8px_rgba(0,0,0,0.12)] transition-colors',
        isAccrual
          ? 'border-t-[var(--color-accrual,#0B7A53)] bg-[var(--color-accrual-soft,#E3F6EE)]/55 dark:bg-[rgba(16,185,129,0.12)]'
          : 'border-t-[var(--color-debit,#C92A2A)] bg-[var(--color-debit-soft,#FDECEC)]/65 dark:bg-[rgba(239,68,68,0.13)]',
      )}
    >
      {/* Строка 1: Сегмент режима + сводка + extraActions + Снять × */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="inline-flex shrink-0 rounded-[var(--radius-s)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-0.5">
            <button
              type="button"
              onClick={() => switchOpType('accrual')}
              data-testid="bulk-mode-accrual"
              aria-pressed={isAccrual}
              className={cn(
                'inline-flex h-7 cursor-pointer items-center gap-1 rounded-[calc(var(--radius-s)-2px)] px-2.5 text-xs font-semibold transition-colors',
                isAccrual
                  ? 'bg-[var(--color-accrual,#0B7A53)] text-white shadow-xs'
                  : 'text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]',
              )}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Начислить
            </button>
            <button
              type="button"
              onClick={() => switchOpType('write_off')}
              data-testid="bulk-mode-write_off"
              aria-pressed={!isAccrual}
              className={cn(
                'inline-flex h-7 cursor-pointer items-center gap-1 rounded-[calc(var(--radius-s)-2px)] px-2.5 text-xs font-semibold transition-colors',
                !isAccrual
                  ? 'bg-[var(--color-debit,#C92A2A)] text-white shadow-xs'
                  : 'text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]',
              )}
            >
              <Minus className="size-3.5" aria-hidden="true" />
              Списать
            </button>
          </div>

          <div
            className="money-num truncate text-[13px] font-bold text-[var(--color-fg)]"
            title="Атомарная операция — всем или никому"
          >
            <span>{selectedIds.length} уч.</span>
            <span className="mx-1 text-[var(--color-muted-fg)]">×</span>
            <span>{amount ?? '—'}</span>
            <span className="mx-1 text-[var(--color-muted-fg)]">=</span>
            <span
              className={cn(
                isAccrual
                  ? 'text-[var(--color-accrual-text,#07593C)] dark:text-[#6EE7B7]'
                  : 'text-[var(--color-debit-text,#9B1C1C)] dark:text-[#FCA5A5]',
              )}
            >
              {totalCoins != null ? `${sign}${totalCoins} RC` : '—'}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {extraActions && (
            <>
              <div className="flex items-center gap-1.5">{extraActions}</div>
              <span
                aria-hidden="true"
                className="mx-0.5 h-5 w-px bg-[var(--color-border-color)]"
              />
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleClearSelection}
            data-testid="bulk-clear-selection"
            className="h-7 gap-1 px-2 text-xs text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
          >
            Снять
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Строка 2: 1-строчные быстрые чипы + Ещё ▾ + Сумма + 💬 + Главная CTA */}
      <div className="mt-2 flex items-center gap-2">
        {quickReasons.length > 0 && (
          <div
            className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5"
            aria-label="Быстрые причины"
          >
            {quickReasons.map((r) => {
              const selected = activeReason?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => selectReason(String(r.id))}
                  aria-pressed={selected}
                  data-testid={`bulk-quick-reason-${r.id}`}
                  className={cn(
                    'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                    selected
                      ? isAccrual
                        ? 'border-[var(--color-accrual,#0B7A53)] bg-[var(--color-accrual,#0B7A53)] text-white'
                        : 'border-[var(--color-debit,#C92A2A)] bg-[var(--color-debit,#C92A2A)] text-white'
                      : 'border-[var(--color-border-color)] bg-[var(--color-card-bg)] text-[var(--color-fg)] hover:border-[var(--color-primary-300)]',
                  )}
                >
                  <Zap className="size-3 shrink-0 opacity-80" aria-hidden="true" />
                  <span>{r.label}</span>
                  <span className="money-num opacity-90">
                    {sign}
                    {r.default_amount}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className={cn('shrink-0', quickReasons.length === 0 ? 'flex-1' : 'w-36')}>
          <Select
            value={effectiveReasonId}
            onValueChange={selectReason}
            options={selectOptions}
            placeholder="Ещё ▾"
            aria-label="Причина массовой операции"
            data-testid="bulk-reason-select"
            triggerClassName="h-8 bg-[var(--color-card-bg)] text-xs"
          />
        </div>

        <Input
          id="bulk-amount-input"
          type="number"
          inputMode="numeric"
          min={1}
          max={100000}
          step={1}
          placeholder={String(activeReason?.default_amount ?? '')}
          value={amountText}
          onChange={(e) => {
            setAmountText(e.target.value);
            setErrorBanner(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !submitting) {
              e.preventDefault();
              void handleConfirm();
            }
          }}
          disabled={submitting}
          aria-invalid={customInvalid}
          aria-label="Сумма операции каждому ученику"
          className="money-num h-8 w-20 shrink-0 bg-[var(--color-card-bg)] px-2 text-xs sm:w-24"
        />

        <Button
          type="button"
          variant={commentOpen || comment.trim() ? 'secondary' : 'outline'}
          size="icon-sm"
          onClick={() => setCommentOpen((v) => !v)}
          aria-pressed={commentOpen}
          aria-label="Комментарий к массовой операции"
          title={comment.trim() ? `Комментарий: ${comment.trim()}` : 'Добавить комментарий'}
          data-testid="bulk-comment-toggle"
          className="shrink-0 bg-[var(--color-card-bg)]"
        >
          <MessageSquare className="size-3.5" aria-hidden="true" />
        </Button>

        {commentOpen && (
          <Input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={5000}
            placeholder="Комментарий…"
            aria-label="Текст комментария"
            data-testid="bulk-comment-input"
            className="h-8 w-36 shrink-0 bg-[var(--color-card-bg)] text-xs sm:w-44"
            autoFocus
          />
        )}

        <Button
          type="button"
          variant={isAccrual ? 'accrual' : 'debit'}
          size="sm"
          onClick={() => void handleConfirm()}
          disabled={
            submitting ||
            selectedIds.length === 0 ||
            !activeReason ||
            customInvalid ||
            lackingStudents.length > 0
          }
          data-testid="bulk-confirm"
          className="money-num h-8 shrink-0 px-3 text-xs font-semibold"
        >
          {submitting
            ? isAccrual
              ? 'Начисляем…'
              : 'Списываем…'
            : isAccrual
              ? `+ Начислить${totalCoins != null ? ` (+${totalCoins})` : ''}`
              : `− Списать${totalCoins != null ? ` (−${totalCoins})` : ''}`}
        </Button>
      </div>

      {/* Баннер овердрафта с 1-клик исключением */}
      {lackingStudents.length > 0 && amount != null && (
        <div
          data-testid="bulk-insufficient-banner"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-s)] border border-[var(--color-debit,#C92A2A)]/30 bg-[var(--color-card-bg)] px-2.5 py-1.5 text-xs text-[var(--color-debit-text,#9B1C1C)] dark:text-[#FCA5A5]"
        >
          <span className="min-w-0 truncate">
            Не хватает монет ({amount} RC):{' '}
            {lackingStudents
              .slice(0, 4)
              .map((s) => `${studentName(s.id) || s.name} (${s.balance}, −${s.deficit})`)
              .join(', ')}
            {lackingStudents.length > 4 ? ` и ещё ${lackingStudents.length - 4}` : ''}
          </span>
          {onDeselectIds && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="bulk-deselect-lacking"
              onClick={() => onDeselectIds(lackingStudents.map((s) => s.id))}
              className="h-6 shrink-0 text-xs"
            >
              Исключить {lackingStudents.length} уч.
            </Button>
          )}
        </div>
      )}

      {errorBanner && (
        <p
          role="alert"
          className="mt-1.5 rounded-[var(--radius-s)] bg-[var(--color-danger-light)] px-2.5 py-1.5 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
        >
          {errorBanner}
        </p>
      )}
    </div>
  );
}
