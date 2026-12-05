import { useMemo, useState } from 'react';
import { CheckCircle2, Download, RotateCcw, Search, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { formatFriendlyMSK, resolveOperationDisplay } from '../domain/derived';
import {
  filterReportOperations,
  OP_TYPE_RU,
  operationsToCsv,
  reconcileBalances,
  REPORT_CSV_COLUMNS,
  summarizeOperations,
  type BalanceMismatch,
  type ReportGroupFilter,
  type ReportPeriod,
  type ReportTypeFilter,
} from '../domain/reports';
import { cn } from '../domain/utils';
import { formatMSK } from '../domain/validation';
import { useAppState } from '../store/appStore';
import type { Operation, Student } from '../types';
import { ReverseDialog } from '../components/ReverseDialog';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';

export interface ReportsPageProps {
  onOpenCard: (student: Student) => void;
  authorName?: string;
}

const PAGE_SIZE = 50;

const PERIOD_PILLS: { value: ReportPeriod; label: string }[] = [
  { value: 'today', label: 'Сегодня' },
  { value: 'week', label: 'Неделя' },
  { value: 'month', label: 'Месяц' },
  { value: 'all', label: 'Всё время' },
];

const TYPE_OPTIONS: { value: ReportTypeFilter; label: string }[] = [
  { value: 'all', label: 'Все типы' },
  { value: 'accrual', label: 'Начисление' },
  { value: 'write_off', label: 'Списание' },
  { value: 'reversal', label: 'Отмена' },
];

export function ReportsPage({ onOpenCard, authorName = 'Учитель' }: ReportsPageProps) {
  const { students, operations, reasons, groups } = useAppState();

  const [period, setPeriod] = useState<ReportPeriod>('today');
  const [groupFilter, setGroupFilter] = useState<ReportGroupFilter>('__all__');
  const [typeFilter, setTypeFilter] = useState<ReportTypeFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [reconcile, setReconcile] = useState<BalanceMismatch[] | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [reverseTarget, setReverseTarget] = useState<Operation | null>(null);

  const ctx = useMemo(() => {
    const sById = new Map(students.map((s) => [s.id, s]));
    const rById = new Map(reasons.map((r) => [r.id, r.label]));
    const opById = new Map(operations.map((o) => [o.id, o]));
    const studentGroupById = new Map(students.map((s) => [s.id, s.group_name]));
    return {
      studentById: sById,
      reasonById: rById,
      opById,
      studentGroupById,
      studentName: (id: string) => sById.get(id)?.full_name ?? '—',
      studentGroup: (id: string) => sById.get(id)?.group_name ?? '',
      reasonLabel: (id: number | null) => (id == null ? '' : (rById.get(id) ?? '')),
    };
  }, [students, reasons, operations]);

  const reversedOpIds = useMemo(() => {
    const set = new Set<string>();
    for (const o of operations) {
      if (o.correction_of_id) set.add(o.correction_of_id);
    }
    return set;
  }, [operations]);

  const showAuthorColumn = useMemo(() => {
    const authors = new Set<string>();
    for (const o of operations) {
      const a = o.author_name.trim();
      if (a) authors.add(a);
      if (authors.size > 1) return true;
    }
    return false;
  }, [operations]);

  const groupOptions = useMemo(() => {
    const names = new Set<string>();
    for (const g of groups) names.add(g.name);
    for (const s of students) if (s.group_name) names.add(s.group_name);
    const sorted = [...names].sort((a, b) => a.localeCompare(b, 'ru'));
    return [
      { value: '__all__', label: 'Все группы' },
      { value: '__none__', label: 'Без группы' },
      ...sorted.map((g) => ({ value: g, label: g })),
    ];
  }, [groups, students]);

  const ops = useMemo(() => {
    const base = filterReportOperations(operations, {
      period,
      group: groupFilter,
      opType: typeFilter,
      studentGroupById: ctx.studentGroupById,
      now: new Date(),
    });
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((o) => {
      const studentName = ctx.studentName(o.student_id).toLowerCase();
      const display = resolveOperationDisplay(o, ctx.opById, ctx.reasonById);
      return (
        studentName.includes(q) ||
        display.label.toLowerCase().includes(q) ||
        display.comment.toLowerCase().includes(q) ||
        (o.author_name || '').toLowerCase().includes(q)
      );
    });
  }, [operations, period, groupFilter, typeFilter, search, ctx]);

  const totals = useMemo(() => summarizeOperations(ops), [ops]);

  const totalOps = ops.length;
  const maxPage = Math.max(0, Math.ceil(totalOps / PAGE_SIZE) - 1);
  const safePage = Math.min(page, maxPage);
  const pageOps = ops.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const from = totalOps === 0 ? 0 : safePage * PAGE_SIZE + 1;
  const to = Math.min((safePage + 1) * PAGE_SIZE, totalOps);

  function downloadBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleCsv() {
    setExportError(null);
    const csv = operationsToCsv(ops, {
      studentName: ctx.studentName,
      studentGroup: ctx.studentGroup,
      reasonLabel: (id) => ctx.reasonLabel(id),
      formatDate: formatMSK,
    });
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `robbo-report-${period}.csv`);
    toast.success(`CSV скачан: ${ops.length} операций`);
  }

  async function handleXlsx() {
    setExportError(null);
    try {
      const { Workbook } = await import('exceljs');
      const wb = new Workbook();
      const ws = wb.addWorksheet('Отчёт');
      ws.columns = [...REPORT_CSV_COLUMNS].map((header) => ({
        header,
        width: Math.max(14, header.length + 4),
      }));
      ws.getRow(1).font = { bold: true };
      for (const o of ops) {
        const display = resolveOperationDisplay(o, ctx.opById, ctx.reasonById);
        ws.addRow([
          formatMSK(o.created_at),
          ctx.studentName(o.student_id),
          ctx.studentGroup(o.student_id),
          OP_TYPE_RU[o.op_type],
          o.amount,
          display.label,
          o.author_name,
          display.comment,
        ]);
      }
      const totalRow = ws.addRow(['ИТОГО', '', '', '', totals.net, '', '', '']);
      totalRow.font = { bold: true };
      const buf = await wb.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `robbo-report-${period}.xlsx`,
      );
      toast.success(`XLSX скачан: ${ops.length} операций`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Не удалось создать XLSX';
      setExportError(msg);
      toast.error(msg);
    }
  }

  function handleReconcile() {
    const bad = reconcileBalances(students, operations);
    setReconcile(bad);
    if (bad.length === 0) {
      toast.success('Сверка балансов: расхождений нет ✓');
    } else {
      toast.warning(`Сверка балансов: найдено расхождений ${bad.length}`);
    }
  }

  const reverseStudent = reverseTarget ? ctx.studentById.get(reverseTarget.student_id) : undefined;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-[1440px] space-y-4 pb-8">
        {/* Filter bar */}
        <Card className="flex flex-wrap items-center gap-2 p-2.5">
          <div
            className="inline-flex h-9 shrink-0 items-center rounded-[var(--radius-m)] bg-[var(--color-muted)] p-0.5"
            role="group"
            aria-label="Период (МСК)"
          >
            {PERIOD_PILLS.map((p) => {
              const active = period === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setPeriod(p.value);
                    setPage(0);
                  }}
                  data-testid={`reports-period-${p.value}`}
                  className={cn(
                    'h-8 cursor-pointer rounded-[var(--radius-s)] px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                    active
                      ? 'bg-[var(--color-card-bg)] text-[var(--color-fg)] shadow-xs'
                      : 'text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]',
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="w-36 shrink-0">
            <Select
              value={groupFilter}
              onValueChange={(v) => {
                setGroupFilter(v);
                setPage(0);
              }}
              options={groupOptions}
              aria-label="Группа"
              triggerClassName="h-9"
              data-testid="reports-group-filter"
            />
          </div>

          <div className="w-36 shrink-0">
            <Select
              value={typeFilter}
              onValueChange={(v) => {
                setTypeFilter(v as ReportTypeFilter);
                setPage(0);
              }}
              options={TYPE_OPTIONS}
              aria-label="Тип операции"
              triggerClassName="h-9"
              data-testid="reports-type-filter"
            />
          </div>

          <div className="relative min-w-44 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--color-muted-fg)]"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Ученик или комментарий…"
              aria-label="Поиск по ученику или комментарию"
              className="h-9 pl-8"
              data-testid="reports-search"
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={handleCsv}
              data-testid="reports-csv-btn"
            >
              <Download className="size-3.5" aria-hidden="true" />
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => void handleXlsx()}
              data-testid="reports-xlsx-btn"
            >
              <Download className="size-3.5" aria-hidden="true" />
              XLSX
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              onClick={handleReconcile}
              data-testid="reports-reconcile-btn"
            >
              Сверка балансов
            </Button>
          </div>
        </Card>

        {exportError && (
          <p
            role="alert"
            className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-3 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
          >
            {exportError}
          </p>
        )}

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="reports-kpis">
          <Card className="p-4">
            <div className="text-xs text-[var(--color-muted-fg)]">Начислено</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className="money-num text-2xl font-bold text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]"
                data-testid="kpi-accrued"
              >
                +{totals.accrued}
              </span>
              <span className="text-xs font-medium text-[var(--color-muted-fg)]">RC</span>
            </div>
          </Card>

          <Card className="p-4">
            <div className="text-xs text-[var(--color-muted-fg)]">Списано</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className="money-num text-2xl font-bold text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]"
                data-testid="kpi-written-off"
              >
                −{totals.writtenOff}
              </span>
              <span className="text-xs font-medium text-[var(--color-muted-fg)]">RC</span>
            </div>
          </Card>

          <Card className="p-4">
            <div className="text-xs text-[var(--color-muted-fg)]">Отмены</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="money-num text-2xl font-bold text-[var(--color-fg)]" data-testid="kpi-reversed">
                {totals.reversed}
              </span>
              <span className="text-xs font-medium text-[var(--color-muted-fg)]">RC</span>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--color-muted-fg)]">Итог периода</span>
              <Badge variant="secondary" className="money-num">
                {totals.count} оп.
              </Badge>
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className="money-num text-2xl font-bold text-[var(--color-primary-600)] dark:text-[var(--color-primary-300)]"
                data-testid="kpi-net"
              >
                {totals.net > 0 ? `+${totals.net}` : totals.net}
              </span>
              <span className="text-xs font-medium text-[var(--color-muted-fg)]">RC</span>
            </div>
          </Card>
        </div>

        {/* Reconciliation result */}
        {reconcile && (
          <Card className="p-4" data-testid="reports-reconcile-result">
            <div className="flex items-center gap-2 text-sm font-bold">
              {reconcile.length === 0 ? (
                <>
                  <CheckCircle2
                    className="size-4 text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]"
                    aria-hidden="true"
                  />
                  <span>Сверка балансов: расхождений нет ✓</span>
                </>
              ) : (
                <>
                  <ShieldAlert
                    className="size-4 text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]"
                    aria-hidden="true"
                  />
                  <span>Сверка балансов: расхождений {reconcile.length}</span>
                </>
              )}
            </div>
            {reconcile.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                {reconcile.map((m) => (
                  <li key={m.student_id}>
                    <b>{m.full_name}</b>: в карточке <span className="money-num">{m.actual}</span>, по
                    операциям <span className="money-num">{m.expected}</span> (Δ{' '}
                    <span className="money-num">{m.diff}</span>)
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {/* Operations Ledger */}
        <Card className="overflow-hidden">
          {ops.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-[var(--color-muted-fg)]">За выбранный период операций нет</p>
              {period === 'today' && operations.length > 0 && (
                <div className="mt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setPeriod('all');
                      setPage(0);
                    }}
                    data-testid="reports-show-all-btn"
                  >
                    Показать за всё время ({operations.length})
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]" data-testid="reports-table">
                  <thead>
                    <tr className="border-b border-[var(--color-border-color)] text-left text-xs text-[var(--color-muted-fg)]">
                      <th className="px-3 py-2.5 font-medium">Дата (МСК)</th>
                      <th className="px-3 py-2.5 font-medium">Ученик</th>
                      <th className="px-3 py-2.5 font-medium">Группа</th>
                      <th className="px-3 py-2.5 font-medium">Тип</th>
                      <th className="px-3 py-2.5 text-right font-medium">Сумма</th>
                      <th className="px-3 py-2.5 font-medium">Причина</th>
                      {showAuthorColumn && <th className="px-3 py-2.5 font-medium">Автор</th>}
                      <th className="px-3 py-2.5 text-right font-medium">Действие</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageOps.map((o: Operation) => {
                      const st = ctx.studentById.get(o.student_id);
                      const display = resolveOperationDisplay(o, ctx.opById, ctx.reasonById);
                      const isReversed = reversedOpIds.has(o.id);
                      const canReverse = o.op_type !== 'reversal' && !isReversed && st?.status === 'active';

                      const amountClass =
                        o.op_type === 'accrual'
                          ? 'text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]'
                          : o.op_type === 'write_off'
                            ? 'text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]'
                            : 'text-[var(--color-muted-fg)]';

                      const amountText =
                        o.op_type === 'accrual'
                          ? `+${o.amount}`
                          : o.op_type === 'write_off'
                            ? `−${o.amount}`
                            : display.isPlus
                              ? `↩ +${o.amount}`
                              : `↩ −${o.amount}`;

                      const badgeVariant =
                        o.op_type === 'accrual'
                          ? 'accrual'
                          : o.op_type === 'write_off'
                            ? 'debit'
                            : 'reversal';

                      return (
                        <tr
                          key={o.id}
                          data-testid={`report-row-${o.id}`}
                          className="border-b border-[var(--color-border-color)] last:border-b-0 hover:bg-[var(--color-muted-fg)]/5"
                        >
                          <td
                            className="px-3 py-2 whitespace-nowrap text-[var(--color-muted-fg)]"
                            title={formatMSK(o.created_at)}
                          >
                            {formatFriendlyMSK(o.created_at)}
                          </td>
                          <td className="px-3 py-2">
                            {st ? (
                              <button
                                type="button"
                                onClick={() => onOpenCard(st)}
                                className="cursor-pointer bg-transparent p-0 text-left font-medium text-[var(--color-primary-600)] hover:underline dark:text-[var(--color-primary-300)]"
                              >
                                {st.full_name}
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2 text-[var(--color-muted-fg)]">
                            {ctx.studentGroup(o.student_id) || '—'}
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant={badgeVariant}>{OP_TYPE_RU[o.op_type]}</Badge>
                          </td>
                          <td
                            className={cn(
                              'money-num px-3 py-2 text-right font-semibold whitespace-nowrap',
                              amountClass,
                              isReversed && 'line-through opacity-55',
                            )}
                          >
                            {amountText}
                          </td>
                          <td className="px-3 py-2 text-[var(--color-muted-fg)]">
                            <span className="text-[var(--color-fg)]">{display.label || '—'}</span>
                            {display.comment && (
                              <span className="block text-[11px] opacity-80">{display.comment}</span>
                            )}
                          </td>
                          {showAuthorColumn && (
                            <td className="px-3 py-2 text-[var(--color-muted-fg)]">{o.author_name || '—'}</td>
                          )}
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {isReversed ? (
                              <Badge variant="secondary">Отменена</Badge>
                            ) : canReverse ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() => setReverseTarget(o)}
                                data-testid={`report-reverse-${o.id}`}
                              >
                                <RotateCcw className="size-3" aria-hidden="true" />
                                Отменить
                              </Button>
                            ) : (
                              <span className="text-xs text-[var(--color-muted-fg)]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--color-border-color)] px-3 py-2 text-xs text-[var(--color-muted-fg)]">
                <span data-testid="reports-pagination-info">
                  Показано {from}–{to} из {totalOps}
                </span>
                <span className="flex gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={safePage === 0}
                    onClick={() => setPage(safePage - 1)}
                    data-testid="reports-prev-page"
                  >
                    ‹ Назад
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={(safePage + 1) * PAGE_SIZE >= totalOps}
                    onClick={() => setPage(safePage + 1)}
                    data-testid="reports-next-page"
                  >
                    Вперёд ›
                  </Button>
                </span>
              </div>
            </>
          )}
        </Card>

        {reverseTarget && reverseStudent && (
          <ReverseDialog
            operation={reverseTarget}
            student={reverseStudent}
            reasonLabel={(id) => ctx.reasonLabel(id)}
            authorName={authorName}
            onClose={() => setReverseTarget(null)}
          />
        )}
      </div>
    </div>
  );
}
