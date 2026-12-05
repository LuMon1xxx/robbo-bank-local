import { useRef, type ReactNode } from 'react';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

interface ConfirmDialogProps {
  open?: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open = true,
  title,
  body,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent
        maxWidth={420}
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="text-sm leading-relaxed text-[var(--color-fg)]">{body}</div>
        <DialogFooter>
          <Button ref={cancelRef} type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Отмена
          </Button>
          <Button
            type="button"
            variant={danger ? 'debit' : 'default'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Выполнение…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface RestoreCounts {
  students: number;
  operations: number;
}

interface RestoreConfirmDialogProps {
  fileName: string;
  counts: RestoreCounts | null;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function RestoreConfirmDialog({
  fileName,
  counts,
  busy,
  onConfirm,
  onCancel,
}: RestoreConfirmDialogProps) {
  return (
    <Dialog open onOpenChange={(next) => !next && onCancel()}>
      <DialogContent maxWidth={420}>
        <DialogHeader>
          <DialogTitle>Восстановить копию?</DialogTitle>
          <DialogDescription>
            Текущие данные будут заменены содержимым выбранного файла.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5 rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-muted)]/50 p-3 text-sm">
          <p className="break-all">
            Файл: <b>{fileName}</b>
          </p>
          <p className="money-num text-[var(--color-muted-fg)]">
            {counts
              ? `Учеников: ${counts.students} · Операций: ${counts.operations}`
              : 'Не удалось прочитать файл'}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Отмена
          </Button>
          <Button type="button" variant="debit" onClick={onConfirm} disabled={busy}>
            {busy ? 'Восстановление…' : 'Восстановить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
