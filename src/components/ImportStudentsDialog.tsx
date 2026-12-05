import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, FileUp } from 'lucide-react';
import { toast } from 'sonner';
import {
  cleanCell,
  hasName,
  mapHeaderCell,
  normalizeDate,
  previewStudentImport,
  rowFullName,
  type DuplicateMatch,
  type ImportReportItem,
  type ImportRow,
  type ImportRowKey,
} from '../domain/importStudents';
import { mapBusinessError } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { CreateStudentInput } from '../types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

interface ImportStudentsDialogProps {
  onClose: () => void;
}

const MAX_DUPES_SHOWN = 50;

export function ImportStudentsDialog({ onClose }: ImportStudentsDialogProps) {
  const { students } = useAppState();
  const actions = useAppActions();

  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<ImportReportItem[] | null>(null);
  const [decisions, setDecisions] = useState<Map<number, boolean>>(new Map());

  const preview = useMemo(() => {
    if (!rows) return null;
    const existing = students.map((s) => ({
      id: s.id,
      full_name: s.full_name,
      birth_date: s.birth_date,
      status: s.status,
    }));
    return previewStudentImport(rows, existing);
  }, [rows, students]);

  function shouldImport(d: DuplicateMatch): boolean {
    const v = decisions.get(d.rowIndex);
    if (v !== undefined) return v;
    return !d.exact;
  }

  function setAllDupes(v: boolean) {
    if (!preview) return;
    setDecisions(new Map(preview.duplicates.map((d) => [d.rowIndex, v])));
  }

  async function onPick(file: File | null) {
    if (!file) return;
    setParsing(true);
    setParseError(null);
    setReport(null);
    setDecisions(new Map());
    try {
      const buffer = await file.arrayBuffer();
      const { Workbook } = await import('exceljs');
      const wb = new Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.worksheets[0];
      if (!ws) throw new Error('В файле нет листов');

      const header = new Map<ImportRowKey, number>();
      ws.getRow(1).eachCell((cell, col) => {
        const key = mapHeaderCell(cell.value);
        if (key && !header.has(key)) header.set(key, col);
      });
      if (!header.has('lastName') && !header.has('firstName') && !header.has('patronymic')) {
        throw new Error('Не найдены колонки ФИО. Нужны заголовки: Фамилия / Имя / Отчество');
      }

      const parsed: ImportRow[] = [];
      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return;
        const getText = (k: keyof ImportRow): string | null => {
          const col = header.get(k);
          if (!col) return null;
          return cleanCell(row.getCell(col).value);
        };
        const birthRaw = (() => {
          const col = header.get('birthDate');
          if (!col) return null;
          return row.getCell(col).value as unknown;
        })();
        const candidate: ImportRow = {
          lastName: getText('lastName'),
          firstName: getText('firstName'),
          patronymic: getText('patronymic'),
          groupName: getText('groupName'),
          parentPhone: getText('parentPhone'),
          birthDate: normalizeDate(birthRaw),
          rowNum,
        };
        if (hasName(candidate)) parsed.push(candidate);
      });
      if (parsed.length === 0) throw new Error('В файле нет строк с ФИО');
      setFileName(file.name);
      setRows(parsed);
    } catch (e) {
      setParseError(e instanceof Error ? e.message : 'Не удалось прочитать файл');
      setRows(null);
      setFileName('');
    } finally {
      setParsing(false);
    }
  }

  async function runImport() {
    if (!rows || importing) return;
    setImporting(true);

    const uniqueIdx = new Set(preview?.unique.map((u) => u.rowIndex) ?? rows.map((_, i) => i));
    const includedDup = new Set((preview?.duplicates ?? []).filter(shouldImport).map((d) => d.rowIndex));
    const skippedDupes = (preview?.duplicates.length ?? 0) - includedDup.size;

    const validInputs: CreateStudentInput[] = [];
    const validMeta: { rowNumber: number; fullName: string }[] = [];
    const items: ImportReportItem[] = [];

    rows.forEach((r, rowIndex) => {
      if (!uniqueIdx.has(rowIndex) && !includedDup.has(rowIndex)) return;
      const rowNumber = r.rowNum ?? rowIndex + 2;
      const fullName = rowFullName(r) || `Строка ${rowNumber}`;
      if (r.groupName && r.groupName.length > 10) {
        items.push({
          rowNumber,
          ok: false,
          fullName,
          error: 'Название группы — не более 10 символов',
        });
        return;
      }
      validInputs.push({
        last_name: r.lastName ?? '',
        first_name: r.firstName ?? '',
        patronymic: r.patronymic ?? '',
        full_name: fullName,
        group_name: r.groupName ?? '',
        parent_phone: r.parentPhone ?? '',
        birth_date: r.birthDate ?? '',
      });
      validMeta.push({ rowNumber, fullName });
    });

    let ok = 0;
    try {
      if (validInputs.length > 0) {
        await actions.bulkCreateStudents(validInputs);
        ok = validInputs.length;
        for (const m of validMeta) {
          items.push({ rowNumber: m.rowNumber, ok: true, fullName: m.fullName });
        }
      }
      const failed = items.filter((i) => !i.ok).length;
      items.sort((a, b) => a.rowNumber - b.rowNumber);
      setReport(items);
      toast.success(
        `Импорт: добавлено ${ok}${failed ? `, отклонено ${failed}` : ''}${skippedDupes > 0 ? `, пропущено дублей: ${skippedDupes}` : ''}`,
      );
    } catch (e) {
      const msg = mapBusinessError(e);
      for (const m of validMeta) {
        items.push({ rowNumber: m.rowNumber, ok: false, fullName: m.fullName, error: msg });
      }
      items.sort((a, b) => a.rowNumber - b.rowNumber);
      setReport(items);
      toast.error(`Импорт не выполнен: ${msg}`);
    } finally {
      setImporting(false);
    }
  }

  const okCount = report?.filter((r) => r.ok).length ?? 0;
  const failCount = report ? report.length - okCount : 0;

  const importCount = !rows
    ? 0
    : !preview
      ? rows.length
      : preview.unique.length + preview.duplicates.filter(shouldImport).length;

  const invalidGroupRows = useMemo(() => {
    if (!rows) return [];
    return rows.filter((r) => r.groupName && r.groupName.length > 10);
  }, [rows]);

  async function downloadTemplate() {
    const { Workbook } = await import('exceljs');
    const wb = new Workbook();
    const ws = wb.addWorksheet('Ученики');
    ws.addRow(['Фамилия', 'Имя', 'Отчество', 'Группа', 'Телефон', 'Дата рождения']);
    ws.addRow(['Иванов', 'Иван', 'Иванович', 'А-1', '', '2015-01-01']);
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'shablon-ucheniki.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent maxWidth={560}>
        <DialogHeader>
          <DialogTitle>Импорт учеников из Excel</DialogTitle>
          <DialogDescription>
            Заголовки: Фамилия, Имя, Отчество, Группа, Телефон, Дата рождения
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-col gap-1.5 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              className="flex-1 justify-center border-dashed"
            >
              {fileName ? (
                <FileSpreadsheet className="size-4 text-[var(--color-primary-600)] dark:text-[var(--color-primary-300)]" aria-hidden="true" />
              ) : (
                <FileUp className="size-4" aria-hidden="true" />
              )}
              <span className="truncate">
                {parsing ? 'Читаем файл…' : fileName ? fileName : 'Выбрать файл .xlsx'}
              </span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="default"
              onClick={() => void downloadTemplate()}
              className="shrink-0 text-xs text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
              data-testid="import-template"
            >
              <Download className="size-3.5" aria-hidden="true" />
              Скачать шаблон
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => void onPick(e.target.files?.[0] ?? null)}
          />

          {parseError && (
            <p
              role="alert"
              className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
            >
              {parseError}
            </p>
          )}

          {rows && (
            <Card className="p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--color-fg)]">
                  <span>Распознано строк</span>
                  <Badge variant="secondary" className="money-num">
                    {rows.length}
                  </Badge>
                </div>
                <span className="text-xs text-[var(--color-muted-fg)]">Первые 5 записей</span>
              </div>
              <ul className="m-0 space-y-1 pl-4 text-xs text-[var(--color-muted-fg)]">
                {rows.slice(0, 5).map((r, i) => (
                  <li key={i} className="truncate">
                    <span className="font-medium text-[var(--color-fg)]">{rowFullName(r)}</span>
                    {r.groupName && (
                      <Badge variant="outline" className="ml-1.5 h-4 px-1.5 text-[10px]">
                        {r.groupName}
                      </Badge>
                    )}
                    {r.birthDate ? ` · ${r.birthDate}` : ''}
                  </li>
                ))}
              </ul>
              {invalidGroupRows.length > 0 && (
                <p className="mt-2.5 flex items-start gap-1.5 rounded-[var(--radius-s)] bg-[var(--color-danger-light)] px-2.5 py-1.5 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Строк с группой длиннее 10 символов: <b className="money-num">{invalidGroupRows.length}</b> — они
                    будут отклонены, остальные импортируются атомарно.
                  </span>
                </p>
              )}
            </Card>
          )}

          {preview && preview.duplicates.length > 0 && (
            <Card className="p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--color-fg)]">
                  <span>Похожие уже есть</span>
                  <Badge variant="gold" className="money-num">
                    {preview.duplicates.length}
                  </Badge>
                </div>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="xs" onClick={() => setAllDupes(false)}>
                    Пропустить всех
                  </Button>
                  <Button type="button" variant="ghost" size="xs" onClick={() => setAllDupes(true)}>
                    Добавить всех
                  </Button>
                </div>
              </div>
              <ul className="m-0 mt-2 max-h-48 list-none space-y-1.5 overflow-y-auto p-0">
                {preview.duplicates.slice(0, MAX_DUPES_SHOWN).map((d) => {
                  const name = rowFullName(d.row) || `Строка ${d.row.rowNum ?? d.rowIndex + 2}`;
                  const add = shouldImport(d);
                  return (
                    <li
                      key={d.rowIndex}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-s)] bg-[var(--color-muted)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-[var(--color-fg)]">{name}</span>
                        <span className="text-[var(--color-muted-fg)]">
                          {' ↔ '}
                          {d.existingName}
                        </span>
                        {d.existingStatus === 'archived' && (
                          <Badge variant="outline" className="ml-1.5 h-4 px-1.5 text-[10px]">
                            в архиве — лучше восстановить
                          </Badge>
                        )}
                        {!d.exact && (
                          <Badge variant="secondary" className="ml-1.5 h-4 px-1.5 text-[10px]">
                            похоже
                          </Badge>
                        )}
                      </span>
                      <span className="flex shrink-0 gap-1">
                        <Button
                          type="button"
                          variant={!add ? 'secondary' : 'ghost'}
                          size="xs"
                          onClick={() => setDecisions(new Map(decisions).set(d.rowIndex, false))}
                        >
                          Пропустить
                        </Button>
                        <Button
                          type="button"
                          variant={add ? 'accrual-soft' : 'ghost'}
                          size="xs"
                          onClick={() => setDecisions(new Map(decisions).set(d.rowIndex, true))}
                        >
                          Добавить
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              {preview.duplicates.length > MAX_DUPES_SHOWN && (
                <p className="mt-1.5 mb-0 text-xs text-[var(--color-muted-fg)]">
                  …и ещё {preview.duplicates.length - MAX_DUPES_SHOWN}
                </p>
              )}
            </Card>
          )}

          {report && (
            <Card className="p-3">
              <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
                <CheckCircle2 className="size-4 text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]" aria-hidden="true" />
                <span>Итог импорта:</span>
                <Badge variant="accrual" className="money-num">
                  добавлено {okCount}
                </Badge>
                {failCount > 0 && (
                  <Badge variant="debit" className="money-num">
                    отклонено {failCount}
                  </Badge>
                )}
              </div>
              {failCount > 0 && (
                <ul className="mt-2 max-h-36 overflow-y-auto pl-[18px] text-xs text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
                  {report
                    .filter((r) => !r.ok)
                    .slice(0, 20)
                    .map((r) => (
                      <li key={r.rowNumber}>
                        Строка {r.rowNumber} ({r.fullName}): {r.error}
                      </li>
                    ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Закрыть
          </Button>
          <Button type="button" onClick={() => void runImport()} disabled={!rows || importing}>
            {importing ? 'Импортируем…' : `Импортировать${rows ? ` (${importCount})` : ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
