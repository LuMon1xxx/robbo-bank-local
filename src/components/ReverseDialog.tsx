import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { resolveOperationDisplay } from '../domain/derived';
import { cn } from '../domain/utils';
import { formatMSK, mapBusinessError } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { Operation, Student } from '../types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

export interface ReverseDialogProps {
  operation: Operation;
  student: Student;
  reasonLabel?: (id: number | null) => string;
  authorName?: string;
  onClose: () => void;
}

export function ReverseDialog({
  operation,
  student,
  reasonLabel,
  authorName = 'Учитель',
  onClose,
}: ReverseDialogProps) {
  const { operations, reasons } = useAppState();
  const actions = useAppActions();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const opById = useMemo(() => new Map(operations.map((o) => [o.id, o])), [operations]);
  const reasonById = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of reasons) m.set(r.id, r.label);
    return m;
  }, [reasons]);

  const resolved = useMemo(() => {
    const base = resolveOperationDisplay(operation, opById, reasonById);
    if (reasonLabel && base.label === '—' && operation.reason_id != null) {
      return { ...base, label: reasonLabel(operation.reason_id) };
    }
    return base;
  }, [operation, opById, reasonById, reasonLabel]);

  const delta = operation.op_type === 'accrual' ? -operation.amount : operation.amount;
  const balanceAfter = student.balance + delta;
  const goesToDebt = balanceAfter < 0;

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await actions.reverseOperation(operation.id, authorName);
      toast.success('Операция отменена');
      onClose();
    } catch (e) {
      setError(mapBusinessError(e));
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent maxWidth={420} overlayClassName="z-50" className="z-50">
        <DialogHeader>
          <DialogTitle>Отменить операцию?</DialogTitle>
          <DialogDescription>
            {formatMSK(operation.created_at)} · {operation.author_name || '—'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <p className="m-0">
            {operation.op_type === 'accrual' ? 'Начисление' : 'Списание'}{' '}
            <span className="money-num font-semibold">{operation.amount} RC</span> ·{' '}
            <span className="font-medium">{resolved.label}</span>
            {resolved.comment ? ` — ${resolved.comment}` : ''}
          </p>

          <div
            data-testid="reverse-balance-forecast"
            className={cn(
              'flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-m)] border px-3 py-2 text-xs font-semibold',
              goesToDebt
                ? 'border-[#F3AEAE] bg-[#FDECEC] text-[#9B1C1C] dark:border-red-400/40 dark:bg-red-500/20 dark:text-red-300'
                : 'border-[var(--color-gold-border)] bg-[var(--color-gold-surface)] text-[var(--color-gold-text)]',
            )}
          >
            <span>Баланс после отмены</span>
            <span className="money-num flex items-center gap-1.5">
              <span>
                {student.balance} → {balanceAfter} RC
              </span>
              <span className="opacity-75">
                ({delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`})
              </span>
              {goesToDebt && <Badge variant="destructive">долг</Badge>}
            </span>
          </div>
        </div>

        {goesToDebt && (
          <p className="mt-2 rounded-[var(--radius-m)] bg-[#FDECEC] px-2.5 py-2 text-xs text-[#9B1C1C] dark:bg-red-500/20 dark:text-red-300">
            После отмены баланс станет отрицательным (<span className="money-num">{balanceAfter}</span>) — ученик
            окажется в долге.
          </p>
        )}

        {error && (
          <p className="mt-2 rounded-[var(--radius-m)] bg-[#FDECEC] px-2.5 py-2 text-xs text-[#9B1C1C] dark:bg-red-500/20 dark:text-red-300">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Не отменять
          </Button>
          <Button
            type="button"
            variant="debit"
            onClick={() => void handleConfirm()}
            disabled={submitting}
          >
            {submitting ? 'Отмена…' : 'Отменить операцию'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
