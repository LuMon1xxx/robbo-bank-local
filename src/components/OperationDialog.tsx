import { useMemo, useState } from 'react';
import { Zap } from 'lucide-react';
import { localRepo, type Student } from '../lib/localRepo';
import { mapBusinessError, parseAmountText, validateOperationForm } from '../lib/ui-validation';
import { Modal } from './Modal';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { cn } from '../lib/utils';

interface OperationDialogProps {
  student: Student;
  authorName: string;
  initialOpType?: 'accrual' | 'write_off';
  onClose: () => void;
  /** message + opId для Undo-тоста. */
  onDone: (message: string, opId: string | null) => void;
  onChanged: () => void;
}

function uid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `id-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
  }
}

/**
 * Единый диалог операции (слияние Быстрого и Полного):
 * табы Начисление/Списание → чипсы шаблонов → причины кнопками →
 * своя сумма → раскрывашка «Комментарий» → кнопка «Начислить N».
 * Быстрый сценарий как раньше — 2 клика (открыть → кликнуть чип).
 */
export function OperationDialog({ student, authorName, initialOpType, onClose, onDone, onChanged }: OperationDialogProps) {
  const [opType, setOpType] = useState<'accrual' | 'write_off'>(initialOpType ?? 'accrual');
  const [selectedReasonId, setSelectedReasonId] = useState<number | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [comment, setComment] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reasons = useMemo(() => {
    const kinds = opType === 'accrual' ? ['accrual', 'any'] : ['write_off', 'any'];
    return localRepo.listReasons().filter((r) => r.is_active && kinds.includes(r.kind));
  }, [opType]);

  const reasonById = useMemo(() => new Map(reasons.map((r) => [r.id, r])), [reasons]);

  // Шаблоны, чья причина жива и подходит под таб, — остальные прячем,
  // иначе клик по чипу упадёт на проверке совместимости.
  const presets = useMemo(() => {
    if (opType !== 'accrual') return [];
    return localRepo.listPresets().filter((p) => {
      if (p.reason_id == null) return true;
      const r = reasonById.get(p.reason_id);
      return !!r && r.is_active && (r.kind === 'accrual' || r.kind === 'any');
    });
  }, [opType, reasonById]);

  const canWriteOff = student.balance > 0;
  const inDebt = student.balance < 0;

  const selectedReason = (selectedReasonId != null ? reasonById.get(selectedReasonId) : undefined) ?? reasons[0] ?? null;
  const parsedCustom = customAmount.trim() === '' ? null : parseAmountText(customAmount.trim());
  const customInvalid = customAmount.trim() !== '' && parsedCustom == null;
  const effectiveAmount = parsedCustom ?? selectedReason?.default_amount ?? 10;

  function switchType(t: 'accrual' | 'write_off') {
    setOpType(t);
    setSelectedReasonId(null);
    setFieldErrors({});
    setInlineError(null);
  }

  function handleSubmit() {
    if (submitting) return;
    if (opType === 'write_off' && !canWriteOff) return;
    if (!selectedReason) {
      setInlineError('Нет доступных причин — добавьте их в разделе «Причины»');
      return;
    }
    const errs = validateOperationForm({
      amountText: String(effectiveAmount),
      reasonId: String(selectedReason.id),
      comment,
    });
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setSubmitting(true);
    setInlineError(null);
    try {
      const created = localRepo.addOperation({
        student_id: student.id,
        op_type: opType,
        amount: effectiveAmount,
        reason_id: selectedReason.id,
        comment: comment.trim(),
        author_name: authorName,
        idempotency_key: uid(),
      });
      onChanged();
      onDone(opType === 'accrual' ? `Начислено ${effectiveAmount}` : `Списано ${effectiveAmount}`, created.id);
      onClose();
    } catch (e) {
      setInlineError(mapBusinessError(e instanceof Error ? e.message : 'Ошибка операции'));
      setSubmitting(false);
    }
  }

  function handlePreset(reasonId: number | null, amount: number) {
    if (submitting) return;
    const rid = reasonId ?? selectedReason?.id;
    if (rid == null) {
      setInlineError('Нет доступных причин — добавьте их в разделе «Причины»');
      return;
    }
    setSubmitting(true);
    setInlineError(null);
    try {
      const created = localRepo.addOperation({
        student_id: student.id,
        op_type: 'accrual',
        amount,
        reason_id: rid,
        comment: comment.trim(),
        author_name: authorName,
        idempotency_key: uid(),
      });
      onChanged();
      onDone(`Начислено ${amount}`, created.id);
      onClose();
    } catch (e) {
      setInlineError(mapBusinessError(e instanceof Error ? e.message : 'Ошибка операции'));
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title={opType === 'accrual' ? 'Начислить монеты' : 'Списать монеты'}
      subtitle={`${student.full_name} · Баланс: ${student.balance}`}
      onClose={onClose}
      autoFocusField
    >
      <div className="mb-3 flex gap-1.5 rounded-[var(--radius-m)] bg-[var(--color-muted-fg)]/10 p-1">
        {(['accrual', 'write_off'] as const).map((t) => (
          <button
            key={t}
            type="button"
            disabled={t === 'write_off' && !canWriteOff}
            onClick={() => switchType(t)}
            className={cn(
              'flex-1 cursor-pointer rounded-[calc(var(--radius-s)-2px)] py-[7px] text-[13px] font-semibold',
              opType === t ? 'bg-[var(--color-primary-600)] text-white' : 'text-[var(--color-muted-fg)]',
              t === 'write_off' && !canWriteOff && 'cursor-not-allowed opacity-50',
            )}
          >
            {t === 'accrual' ? 'Начисление' : 'Списание'}
          </button>
        ))}
      </div>

      {opType === 'accrual' && presets.length > 0 && (
        <div className="mb-3 space-y-1.5">
          <Label className="px-1 text-xs font-medium text-[var(--color-muted-fg)]">Мои шаблоны</Label>
          <div className="flex flex-wrap gap-1.5" data-testid="preset-chips">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePreset(p.reason_id, p.amount)}
                disabled={submitting}
                data-testid={`preset-chip-${p.id}`}
                title={`Начислить ${p.amount}: ${p.label}`}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--color-primary-300)] bg-[var(--color-primary-100)] px-2.5 py-1 text-xs font-semibold text-[var(--color-primary-700)]',
                  'transition-colors hover:bg-[var(--color-primary-300)]/40 focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)] focus-visible:outline-none',
                  'dark:bg-[var(--color-primary-800)]/40 dark:text-[var(--color-primary-300)]',
                  'disabled:opacity-50',
                )}
              >
                <Zap className="size-3" aria-hidden="true" />
                {p.label} +{p.amount}
              </button>
            ))}
          </div>
        </div>
      )}

      <Label className="mb-2.5 block text-xs text-[var(--color-muted-fg)]">Причина</Label>
      {reasons.length === 0 ? (
        <p className="py-3 text-center text-[13px] text-[var(--color-muted-fg)]">
          Нет доступных причин — добавьте их в разделе «Причины»
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Причина операции">
          {reasons.map((r) => {
            const active = selectedReason?.id === r.id;
            return (
              <Button
                key={r.id}
                type="button"
                variant="default"
                disabled={submitting || (opType === 'write_off' && !canWriteOff)}
                onClick={() => {
                  setSelectedReasonId(r.id);
                  setInlineError(null);
                }}
                aria-pressed={active}
                title={`Сумма по умолчанию: ${r.default_amount}`}
                className={cn('justify-start', active && 'ring-2 ring-[var(--color-primary-300)]')}
              >
                {r.label} {opType === 'accrual' ? '+' : '−'}
                {r.default_amount}
              </Button>
            );
          })}
        </div>
      )}

      <Label className="mt-3 mb-2.5 block text-xs text-[var(--color-muted-fg)]">
        Своя сумма (необязательно — иначе сумма выбранной причины)
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={100000}
          step={1}
          placeholder={selectedReason ? `по причине: ${selectedReason.default_amount}` : 'сумма'}
          value={customAmount}
          disabled={submitting}
          onChange={(e) => setCustomAmount(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSubmit();
            }
          }}
          aria-label="Своя сумма операции"
          className="mt-1"
        />
      </Label>
      {fieldErrors.amount && <p className="mt-1 text-xs text-[var(--color-danger-text)]">{fieldErrors.amount}</p>}

      <details className="mt-1 text-sm">
        <summary className="cursor-pointer text-xs text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]">
          Комментарий (необязательно){comment.trim() ? ' ✓' : ''}
        </summary>
        <textarea
          rows={2}
          placeholder="Комментарий…"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          aria-label="Комментарий к операции"
          className="mt-1.5 w-full rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-transparent px-3 py-2 text-base text-[var(--color-fg)] outline-none placeholder:text-[var(--color-muted-fg)] focus-visible:border-[var(--color-primary-300)] focus-visible:ring-3 focus-visible:ring-[var(--color-primary-300)]/50"
          style={{ resize: 'vertical' }}
        />
        {fieldErrors.comment && <p className="mt-1 text-xs text-[var(--color-danger-text)]">{fieldErrors.comment}</p>}
      </details>

      <Button
        type="button"
        disabled={submitting || !selectedReason || customInvalid || (opType === 'write_off' && !canWriteOff)}
        onClick={handleSubmit}
        data-testid="quick-submit"
        className="mt-3 w-full"
      >
        {submitting ? 'Сохранение…' : `${opType === 'accrual' ? 'Начислить' : 'Списать'} ${effectiveAmount}`}
      </Button>

      {opType === 'write_off' && inDebt && (
        <p className="mt-2.5 rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)]">
          Ученик в долге — списания недоступны. Сначала отмени начисление.
        </p>
      )}
      {inlineError && (
        <p className="mt-2.5 rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)]">{inlineError}</p>
      )}
    </Modal>
  );
}
