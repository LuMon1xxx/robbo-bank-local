import { useMemo, useRef, useState } from 'react';
import { Coins, Zap } from 'lucide-react';
import { showOperationToast } from '../domain/toast';
import { cn, uid } from '../domain/utils';
import { mapBusinessError, parseAmountText, validateOperationForm } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { Student } from '../types';
import { CoinBalance } from './RobboCoin';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';

export interface OperationDialogProps {
  student: Student;
  authorName?: string;
  initialOpType?: 'accrual' | 'write_off';
  onClose: () => void;
}

const ACCRUAL_DENOMINATIONS = [5, 10, 15, 20, 50] as const;
const WRITEOFF_DENOMINATIONS = [10, 20, 30, 50, 100] as const;

export function OperationDialog({
  student,
  authorName = 'Учитель',
  initialOpType,
  onClose,
}: OperationDialogProps) {
  const { students, reasons: allReasons } = useAppState();
  const actions = useAppActions();
  const liveStudent = students.find((s) => s.id === student.id) ?? student;

  const canWriteOff = liveStudent.balance > 0;
  const inDebt = liveStudent.balance < 0;

  const [opType, setOpType] = useState<'accrual' | 'write_off'>(() =>
    initialOpType === 'write_off' && canWriteOff ? 'write_off' : 'accrual',
  );
  const [selectedReasonId, setSelectedReasonId] = useState<number | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [comment, setComment] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const amountInputRef = useRef<HTMLInputElement>(null);
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const reasons = useMemo(() => {
    const kinds = opType === 'accrual' ? ['accrual', 'any'] : ['write_off', 'any'];
    return allReasons
      .filter((r) => r.is_active && kinds.includes(r.kind))
      .sort((a, b) => {
        if (a.is_quick !== b.is_quick) return a.is_quick ? -1 : 1;
        return a.id - b.id;
      });
  }, [allReasons, opType]);

  const reasonById = useMemo(() => new Map(reasons.map((r) => [r.id, r])), [reasons]);

  const selectedReason =
    (selectedReasonId != null ? reasonById.get(selectedReasonId) : undefined) ?? reasons[0] ?? null;

  const trimmedCustom = customAmount.trim();
  const parsedCustom = trimmedCustom === '' ? null : parseAmountText(trimmedCustom);
  const customInvalid = trimmedCustom !== '' && parsedCustom == null;
  const effectiveAmount = customInvalid
    ? null
    : (parsedCustom ?? selectedReason?.default_amount ?? null);

  const deficit =
    opType === 'write_off' && effectiveAmount != null && effectiveAmount > liveStudent.balance
      ? effectiveAmount - liveStudent.balance
      : 0;

  const insufficientBalance =
    opType === 'write_off' && (!canWriteOff || deficit > 0);

  const previewAfter =
    effectiveAmount == null
      ? null
      : opType === 'accrual'
        ? liveStudent.balance + effectiveAmount
        : liveStudent.balance - effectiveAmount;

  const denominations = opType === 'accrual' ? ACCRUAL_DENOMINATIONS : WRITEOFF_DENOMINATIONS;

  function clearAmountError() {
    setFieldErrors((prev) => {
      if (!prev.amount) return prev;
      const copy = { ...prev };
      delete copy.amount;
      return copy;
    });
  }

  function switchType(t: 'accrual' | 'write_off') {
    if (t === opType) return;
    setOpType(t);
    setSelectedReasonId(null);
    setCustomAmount('');
    setFieldErrors({});
    setInlineError(null);
  }

  function selectReason(reasonId: number) {
    setSelectedReasonId(reasonId);
    setCustomAmount('');
    clearAmountError();
    setInlineError(null);
  }

  function handleCustomChange(next: string) {
    setCustomAmount(next);
    setInlineError(null);
    const t = next.trim();
    if (t === '') {
      clearAmountError();
    } else {
      const errs = validateOperationForm({
        amountText: t,
        reasonId: selectedReason ? String(selectedReason.id) : '1',
        comment,
      });
      setFieldErrors((prev) => {
        if (errs.amount) return { ...prev, amount: errs.amount };
        if (!prev.amount) return prev;
        const copy = { ...prev };
        delete copy.amount;
        return copy;
      });
    }
  }

  async function handleSubmit() {
    if (submitting) return;
    if (!selectedReason) {
      setInlineError('Нет доступных причин — добавьте их в разделе «Причины»');
      return;
    }
    if (customInvalid || effectiveAmount == null) {
      const errs = validateOperationForm({
        amountText: trimmedCustom,
        reasonId: String(selectedReason.id),
        comment,
      });
      setFieldErrors(errs);
      return;
    }
    const errs = validateOperationForm({
      amountText: String(effectiveAmount),
      reasonId: String(selectedReason.id),
      comment,
    });
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (opType === 'write_off' && effectiveAmount > liveStudent.balance) {
      setInlineError(
        `Не хватает ${effectiveAmount - liveStudent.balance} RC (доступно ${liveStudent.balance}, нужно ${effectiveAmount})`,
      );
      return;
    }

    setSubmitting(true);
    setInlineError(null);
    try {
      const res = await actions.addOperation({
        student_id: liveStudent.id,
        op_type: opType,
        amount: effectiveAmount,
        reason_id: selectedReason.id,
        comment: comment.trim(),
        author_name: authorName,
        idempotency_key: uid('op'),
      });
      const sign = opType === 'accrual' ? '+' : '−';
      showOperationToast(
        `${liveStudent.full_name}: ${sign}${effectiveAmount} (${selectedReason.label})`,
        res.operation.id,
        authorName,
      );
      onClose();
    } catch (e) {
      setInlineError(mapBusinessError(e));
      setSubmitting(false);
    }
  }

  function handleRadioKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (reasons.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = Math.min(reasons.length - 1, idx + 1);
    else if (e.key === 'ArrowLeft') nextIdx = Math.max(0, idx - 1);
    else if (e.key === 'ArrowDown') nextIdx = Math.min(reasons.length - 1, idx + 2);
    else if (e.key === 'ArrowUp') nextIdx = Math.max(0, idx - 2);
    if (nextIdx !== null && nextIdx !== idx) {
      e.preventDefault();
      const targetReason = reasons[nextIdx];
      if (targetReason) {
        selectReason(targetReason.id);
        radioRefs.current[nextIdx]?.focus();
      }
    }
  }

  function handleContainerKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Enter') return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SUMMARY' ||
      target.dataset.opToggle === 'true' ||
      target.dataset.opDenom === 'true'
    ) {
      return;
    }
    e.preventDefault();
    void handleSubmit();
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        maxWidth={480}
        className="overflow-hidden p-0"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          amountInputRef.current?.focus();
        }}
      >
        {/* Top 4px semantic bar */}
        <div
          aria-hidden="true"
          className={cn(
            'h-1 w-full shrink-0 transition-colors',
            opType === 'accrual'
              ? 'bg-[#0B7A53] dark:bg-[#0E8259]'
              : 'bg-[#C92A2A]',
          )}
        />

        <div className="p-5" onKeyDown={handleContainerKeyDown}>
          <DialogHeader>
            <DialogTitle>{opType === 'accrual' ? 'Начислить монеты' : 'Списать монеты'}</DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-2">
              <span className="truncate font-medium text-[var(--color-fg)]">
                {liveStudent.full_name}
              </span>
              <span>· Баланс:</span>
              <CoinBalance amount={liveStudent.balance} size="sm" showUnit />
            </DialogDescription>
          </DialogHeader>

          <div className="mb-3 flex gap-1.5 rounded-[var(--radius-m)] bg-[var(--color-muted)] p-1">
            {(['accrual', 'write_off'] as const).map((t) => {
              const disabled = t === 'write_off' && !canWriteOff;
              const isActive = opType === t;
              return (
                <button
                  key={t}
                  type="button"
                  data-op-toggle="true"
                  disabled={disabled}
                  title={
                    disabled ? 'Нельзя списать при нулевом или отрицательном балансе' : undefined
                  }
                  onClick={() => switchType(t)}
                  className={cn(
                    'flex-1 cursor-pointer rounded-[var(--radius-s)] py-1.5 text-[13px] font-semibold transition-colors',
                    isActive && t === 'accrual' && 'bg-[#0B7A53] text-white dark:bg-[#0E8259]',
                    isActive && t === 'write_off' && 'bg-[#C92A2A] text-white',
                    !isActive && 'text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]',
                    disabled && 'cursor-not-allowed opacity-50',
                  )}
                >
                  {t === 'accrual' ? 'Начисление' : 'Списание'}
                </button>
              );
            })}
          </div>

          <Label className="mb-2 block text-xs text-[var(--color-muted-fg)]">Причина</Label>
          {reasons.length === 0 ? (
            <p className="py-3 text-center text-[13px] text-[var(--color-muted-fg)]">
              Нет доступных причин — добавьте их в разделе «Причины»
            </p>
          ) : (
            <div
              className="grid grid-cols-2 gap-1.5"
              role="radiogroup"
              aria-label="Причина операции"
            >
              {reasons.map((r, idx) => {
                const active = selectedReason?.id === r.id;
                return (
                  <button
                    key={r.id}
                    ref={(el) => {
                      radioRefs.current[idx] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={submitting || (opType === 'write_off' && !canWriteOff)}
                    onClick={() => selectReason(r.id)}
                    onKeyDown={(e) => handleRadioKeyDown(e, idx)}
                    title={`Сумма по умолчанию: ${r.default_amount} RC`}
                    className={cn(
                      'flex h-8 cursor-pointer items-center justify-between gap-1.5 rounded-[var(--radius-s)] border px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)] disabled:cursor-not-allowed disabled:opacity-50',
                      active &&
                        opType === 'accrual' &&
                        'border-[#0B7A53] bg-[#E3F6EE] font-semibold text-[#07593C] dark:border-emerald-400/50 dark:bg-emerald-500/20 dark:text-emerald-200',
                      active &&
                        opType === 'write_off' &&
                        'border-[#C92A2A] bg-[#FDECEC] font-semibold text-[#9B1C1C] dark:border-red-400/50 dark:bg-red-500/20 dark:text-red-200',
                      !active &&
                        'border-[var(--color-border-color)] bg-transparent text-[var(--color-fg)] hover:bg-[var(--color-muted)]',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1">
                      {r.is_quick && (
                        <Zap className="size-3 shrink-0 text-[var(--color-gold-text)]" aria-hidden="true" />
                      )}
                      <span className="truncate">{r.label}</span>
                    </span>
                    <span className="money-num shrink-0 opacity-90">
                      {opType === 'accrual' ? '+' : '−'}
                      {r.default_amount}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-3">
            <Label htmlFor="op-custom-amount" className="block text-xs text-[var(--color-muted-fg)]">
              Своя сумма (необязательно — иначе сумма выбранной причины)
            </Label>
            <Input
              ref={amountInputRef}
              id="op-custom-amount"
              type="number"
              inputMode="numeric"
              min={1}
              max={100000}
              step={1}
              placeholder={selectedReason ? `по причине: ${selectedReason.default_amount}` : 'сумма'}
              value={customAmount}
              disabled={submitting}
              aria-invalid={customInvalid || Boolean(fieldErrors.amount)}
              onChange={(e) => handleCustomChange(e.target.value)}
              aria-label="Своя сумма операции"
              className="money-num mt-1"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {denominations.map((val) => {
                const activeDenom = trimmedCustom === String(val);
                return (
                  <button
                    key={val}
                    type="button"
                    data-op-denom="true"
                    disabled={submitting}
                    onClick={() => handleCustomChange(String(val))}
                    className={cn(
                      'money-num cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors disabled:opacity-50',
                      activeDenom && opType === 'accrual' && 'border-[#0B7A53] bg-[#0B7A53] text-white',
                      activeDenom && opType === 'write_off' && 'border-[#C92A2A] bg-[#C92A2A] text-white',
                      !activeDenom &&
                        'border-[var(--color-border-color)] bg-[var(--color-bg)] text-[var(--color-fg)] hover:bg-[var(--color-muted)]',
                    )}
                  >
                    {val}
                  </button>
                );
              })}
            </div>
            {fieldErrors.amount && (
              <p className="mt-1 text-xs text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
                {fieldErrors.amount}
              </p>
            )}
          </div>

          {/* Live balance preview */}
          <div
            data-testid="op-balance-preview"
            className={cn(
              'mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-m)] border px-3 py-2 text-xs',
              insufficientBalance
                ? 'border-[#F3AEAE] bg-[#FDECEC] text-[#9B1C1C] dark:border-red-400/40 dark:bg-red-500/20 dark:text-red-300'
                : 'border-[var(--color-gold-border)] bg-[var(--color-gold-surface)] text-[var(--color-gold-text)]',
            )}
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Coins className="size-3.5" aria-hidden="true" />
              Прогноз баланса
            </span>
            {opType === 'write_off' && deficit > 0 && effectiveAmount != null ? (
              <span className="money-num font-bold">
                Не хватает {deficit} RC (доступно {liveStudent.balance}, нужно {effectiveAmount})
              </span>
            ) : (
              <span className="money-num font-bold">
                {liveStudent.balance} → {previewAfter != null ? `${previewAfter} RC` : '—'}
              </span>
            )}
          </div>

          <details className="mt-2.5 text-sm">
            <summary className="cursor-pointer text-xs text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]">
              Комментарий (необязательно){comment.trim() ? ' ✓' : ''}
            </summary>
            <textarea
              rows={2}
              placeholder="Комментарий…"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              aria-label="Комментарий к операции"
              className="mt-1.5 w-full rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-transparent px-3 py-2 text-sm text-[var(--color-fg)] outline-none placeholder:text-[var(--color-muted-fg)] focus-visible:border-[var(--color-primary-300)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]/50"
              style={{ resize: 'vertical' }}
            />
            {fieldErrors.comment && (
              <p className="mt-1 text-xs text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
                {fieldErrors.comment}
              </p>
            )}
          </details>

          <Button
            type="button"
            variant={opType === 'accrual' ? 'accrual' : 'debit'}
            disabled={
              submitting ||
              !selectedReason ||
              customInvalid ||
              insufficientBalance ||
              (opType === 'write_off' && !canWriteOff)
            }
            onClick={() => void handleSubmit()}
            data-testid="op-submit"
            className="mt-3 w-full"
          >
            {submitting
              ? 'Сохранение…'
              : effectiveAmount != null
                ? `${opType === 'accrual' ? '+ Начислить' : '− Списать'} ${effectiveAmount} RC`
                : opType === 'accrual'
                  ? '+ Начислить'
                  : '− Списать'}
          </Button>

          {opType === 'write_off' && inDebt && (
            <p className="mt-2.5 rounded-[var(--radius-m)] bg-[#FDECEC] px-2.5 py-2 text-xs text-[#9B1C1C] dark:bg-red-500/20 dark:text-red-300">
              Ученик в долге — списания недоступны. Сначала отмените начисление.
            </p>
          )}
          {inlineError && (
            <p className="mt-2.5 rounded-[var(--radius-m)] bg-[#FDECEC] px-2.5 py-2 text-xs text-[#9B1C1C] dark:bg-red-500/20 dark:text-red-300">
              {inlineError}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
