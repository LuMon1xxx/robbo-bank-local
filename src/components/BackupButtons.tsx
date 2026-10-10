import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { localRepo } from '../lib/localRepo';
import { mapBusinessError } from '../lib/ui-validation';
import { Button } from '../ui/button';
import { RestoreConfirmDialog, type RestoreCounts } from './ConfirmDialog';

interface BackupButtonsProps {
  compact?: boolean;
  onChanged: () => void;
  onToast: (message: string) => void;
  onError: (message: string) => void;
}

interface PendingRestore {
  fileName: string;
  text: string;
  counts: RestoreCounts | null;
}

function countSnapshot(text: string): RestoreCounts | null {
  try {
    const parsed = JSON.parse(text) as { students?: unknown; operations?: unknown };
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.students) || !Array.isArray(parsed.operations)) return null;
    return { students: parsed.students.length, operations: parsed.operations.length };
  } catch {
    return null;
  }
}

/** Бэкап в топбаре: сохранить копию JSON / восстановить из JSON с подтверждением. */
export function BackupButtons({ compact, onChanged, onToast, onError }: BackupButtonsProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<PendingRestore | null>(null);

  function save() {
    const blob = new Blob([localRepo.exportJson()], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `robbo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast('Копия JSON сохранена — положите её на флешку');
  }

  function resetFile() {
    if (fileRef.current) fileRef.current.value = '';
  }

  async function onFilePicked(file: File | null) {
    if (!file) return;
    const text = await file.text();
    setPending({ fileName: file.name, text, counts: countSnapshot(text) });
  }

  function cancelRestore() {
    setPending(null);
    resetFile();
  }

  function confirmRestore() {
    if (!pending) return;
    const { text } = pending;
    setPending(null);
    try {
      const notes = localRepo.importJson(text);
      onChanged();
      onToast(notes.length > 0 ? `Данные восстановлены из JSON. ${notes.join('; ')}` : 'Данные восстановлены из JSON');
    } catch (e) {
      onError(mapBusinessError(e instanceof Error ? e.message : 'Не удалось восстановить'));
    } finally {
      resetFile();
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={save}
        title="Скачать копию базы (положите файл на флешку)"
      >
        <Download className="size-3.5" aria-hidden="true" />
        {compact ? 'JSON' : 'Сохранить копию JSON'}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => fileRef.current?.click()}
        title="Восстановить данные из файла-копии"
      >
        <Upload className="size-3.5" aria-hidden="true" />
        {compact ? 'Восстановить…' : 'Восстановить из JSON'}
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void onFilePicked(e.target.files?.[0] ?? null)}
      />
      {pending && (
        <RestoreConfirmDialog
          fileName={pending.fileName}
          counts={pending.counts}
          onConfirm={confirmRestore}
          onCancel={cancelRestore}
        />
      )}
    </span>
  );
}
