import { toast } from 'sonner';
import { appStore } from '../store/appStore';
import { mapBusinessError } from './validation';

export const UNDO_DURATION_MS = 15_000;

export function showOperationToast(message: string, opId: string, authorName = 'Учитель'): void {
  const toastId = toast.success(message, {
    duration: UNDO_DURATION_MS,
    action: {
      label: 'Отменить',
      onClick: () => {
        toast.dismiss(toastId);
        if (appStore.isOperationUndone(opId)) return;
        void appStore
          .reverseOperation(opId, authorName)
          .then((res) => {
            if (res) toast.success('Операция отменена');
          })
          .catch((err) => {
            toast.error(mapBusinessError(err));
          });
      },
    },
  });
}

export function showBulkOperationToast(
  message: string,
  opIds: string[],
  opType: 'accrual' | 'write_off',
  authorName = 'Учитель',
  bulkKey?: string,
): void {
  const key = bulkKey ?? opIds.join(',');
  const toastId = toast.success(message, {
    duration: UNDO_DURATION_MS,
    action: {
      label: 'Отменить',
      onClick: () => {
        toast.dismiss(toastId);
        if (appStore.isBulkUndone(key)) return;
        void appStore
          .bulkReverse(opIds, authorName, key)
          .then((res) => {
            if (!res) return;
            const label =
              opType === 'accrual' ? 'Массовое начисление отменено' : 'Массовое списание отменено';
            const skipNote =
              res.skipped.length > 0
                ? ` (пропущено ${res.skipped.length}: ${res.skipped
                    .slice(0, 3)
                    .map((s) => s.reason)
                    .join('; ')}${res.skipped.length > 3 ? ` и ещё ${res.skipped.length - 3}` : ''})`
                : '';
            toast.success(`${label}: ${res.reversed.length}${skipNote}`);
          })
          .catch((err) => {
            toast.error(mapBusinessError(err));
          });
      },
    },
  });
}

export function showBackupExportToast(fileName: string): void {
  toast.success(`Копия ${fileName} сохранена в «Загрузки» — перенесите на флешку`, {
    duration: 7_000,
  });
}
