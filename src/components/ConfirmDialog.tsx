import { useEffect, useRef, type ReactNode } from 'react';
import { Modal } from './Modal';
import { Button } from '../ui/button';

interface ConfirmDialogProps {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Переиспользуемый confirm поверх Modal + Button.
 * Отмена — первая кнопка в DOM и получает автофокус (безопасный дефолт).
 */
export function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);
  return (
    <Modal title={title} onClose={onCancel} maxWidth={420}>
      <div className="text-sm text-[var(--color-fg)]">{body}</div>
      <div className="mt-3 flex justify-end gap-2">
        <Button ref={cancelRef} type="button" variant="outline" onClick={onCancel}>
          Отмена
        </Button>
        <Button type="button" variant={danger ? 'destructive' : 'default'} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export interface RestoreCounts {
  students: number;
  operations: number;
}

interface RestoreConfirmDialogProps {
  fileName: string;
  counts: RestoreCounts | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Общий confirm восстановления из JSON (BackupButtons + ReportsPage). */
export function RestoreConfirmDialog({ fileName, counts, onConfirm, onCancel }: RestoreConfirmDialogProps) {
  return (
    <ConfirmDialog
      title="Восстановить копию?"
      confirmLabel="Восстановить"
      danger
      onConfirm={onConfirm}
      onCancel={onCancel}
      body={
        <div className="space-y-1.5">
          <p className="break-all">
            Файл: <b>{fileName}</b>
          </p>
          <p className="text-[var(--color-muted-fg)]">
            {counts ? `Учеников: ${counts.students} · Операций: ${counts.operations}` : 'Не удалось прочитать файл'}
          </p>
          <p>Текущие данные будут заменены.</p>
        </div>
      }
    />
  );
}
