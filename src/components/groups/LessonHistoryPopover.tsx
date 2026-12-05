import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, History, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { formatFriendlyMSK, getRecentBatches, type RecentBatchEntry } from '../../domain/derived';
import { MSK_OFFSET_MS, mskDayStart } from '../../domain/reports';
import { cn } from '../../domain/utils';
import { mapBusinessError } from '../../domain/validation';
import { useAppActions, useAppState } from '../../store/appStore';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export interface LessonHistoryPopoverProps {
  authorName?: string;
}

function formatFullMSK(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const wall = new Date(d.getTime() + MSK_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(wall.getUTCDate())}.${p(wall.getUTCMonth() + 1)}.${wall.getUTCFullYear()}, ${p(wall.getUTCHours())}:${p(wall.getUTCMinutes())} (МСК)`;
}

export function LessonHistoryPopover({ authorName = 'Учитель' }: LessonHistoryPopoverProps) {
  const { operations, students, reasons } = useAppState();
  const actions = useAppActions();

  const [open, setOpen] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const recentBatches = useMemo(
    () => getRecentBatches(operations, students, reasons, 8),
    [operations, students, reasons],
  );

  const todayCount = useMemo(() => {
    const startMs = mskDayStart(new Date()).getTime();
    let count = 0;
    const seenBulk = new Set<string>();
    for (const op of operations) {
      if (op.op_type === 'reversal') continue;
      if (op.bulk_key?.startsWith('undo:')) continue;
      if (new Date(op.created_at).getTime() < startMs) continue;
      if (op.bulk_key) {
        if (seenBulk.has(op.bulk_key)) continue;
        seenBulk.add(op.bulk_key);
      }
      count += 1;
    }
    return count;
  }, [operations]);

  async function handleUndoBatch(entry: RecentBatchEntry) {
    if (busyId || entry.activeOpIds.length === 0) return;
    setBusyId(entry.key);
    try {
      if (entry.activeOpIds.length === 1) {
        const res = await actions.reverseOperation(entry.activeOpIds[0], authorName);
        if (res) toast.success('Операция отменена');
      } else {
        const res = await actions.bulkReverse(entry.activeOpIds, authorName);
        if (res) {
          const skip = res.skipped.length > 0 ? ` (пропущено: ${res.skipped.length})` : '';
          toast.success(`Отменено операций: ${res.reversed.length}${skip}`);
        }
      }
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handleUndoSingle(opId: string, studentName: string) {
    if (busyId) return;
    setBusyId(opId);
    try {
      const res = await actions.reverseOperation(opId, authorName);
      if (res) toast.success(`Отменено для «${studentName}»`);
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="lesson-history-btn"
          title="Последние операции и отмена"
          className="h-8 gap-1 px-2 text-xs"
        >
          <History className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden @[680px]/stage:inline">Последние</span>
          {todayCount > 0 && (
            <span className="money-num text-[var(--color-muted-fg)]">({todayCount})</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[380px] max-w-[92vw] p-0" data-testid="lesson-history-popover">
        <div className="flex items-center justify-between border-b border-[var(--color-border-color)] px-3 py-2">
          <div>
            <div className="text-xs font-bold text-[var(--color-fg)]">Последние действия</div>
            <div className="text-[11px] text-[var(--color-muted-fg)]">
              Раскройте группу, чтобы отменить одного ученика
            </div>
          </div>
          {todayCount > 0 && (
            <Badge variant="secondary" className="money-num text-[11px]">
              Сегодня: {todayCount}
            </Badge>
          )}
        </div>

        <div className="max-h-[360px] divide-y divide-[var(--color-border-color)] overflow-y-auto">
          {recentBatches.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[var(--color-muted-fg)]">
              Операций пока нет
            </p>
          ) : (
            recentBatches.map((entry) => {
              const totalCount = entry.items.length;
              const activeCount = entry.activeOpIds.length;
              const isFullyReversed = activeCount === 0 && entry.reversedCount > 0;
              const isPartiallyReversed = entry.reversedCount > 0 && activeCount > 0;
              const isExpanded = expandedKey === entry.key && totalCount > 1;
              const sign = entry.opType === 'accrual' ? '+' : '−';
              const activeSet = new Set(entry.activeOpIds);
              const singleItem = totalCount === 1 ? entry.items[0] : null;
              const uniform =
                totalCount > 1 && entry.items.every((it) => it.amount === entry.items[0].amount);
              const amountLabel =
                totalCount > 1
                  ? uniform
                    ? `${sign}${entry.items[0].amount} × ${totalCount}`
                    : `${sign}${entry.amount}`
                  : `${sign}${entry.amount}`;

              return (
                <div
                  key={entry.key}
                  data-testid={`history-entry-${entry.key}`}
                  className={cn('px-3 py-2 text-xs', isFullyReversed && 'opacity-70')}
                >
                  <div className="flex items-start gap-1.5">
                    {totalCount > 1 ? (
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isExpanded ? null : entry.key)}
                        aria-expanded={isExpanded}
                        aria-label={`Показать состав (${totalCount})`}
                        data-testid={`history-expand-${entry.key}`}
                        className="mt-0.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-s)] text-[var(--color-muted-fg)] hover:bg-[var(--color-muted)] hover:text-[var(--color-fg)]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="size-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="size-3.5" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span className="size-5 shrink-0" aria-hidden="true" />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-semibold text-[var(--color-fg)]">
                            {entry.reasonLabel || 'Без причины'}
                          </span>
                          {entry.groupName && (
                            <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                              {entry.groupName}
                            </Badge>
                          )}
                        </div>
                        <span
                          className={cn(
                            'money-num shrink-0 font-bold',
                            entry.opType === 'accrual'
                              ? 'text-[var(--color-accrual-text,#07593C)] dark:text-[#6EE7B7]'
                              : 'text-[var(--color-debit-text,#9B1C1C)] dark:text-[#FCA5A5]',
                            isFullyReversed && 'line-through',
                          )}
                        >
                          {amountLabel}
                        </span>
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--color-muted-fg)]">
                        <span className="truncate" title={formatFullMSK(entry.createdAt)}>
                          {singleItem ? `${singleItem.studentName} · ` : `${totalCount} уч. · `}
                          {formatFriendlyMSK(entry.createdAt)}
                        </span>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {isFullyReversed ? (
                            <>
                              <Badge variant="reversal" className="h-4 px-1.5 text-[10px]">
                                Отменён
                              </Badge>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled
                                className="h-6 px-1.5 text-[11px]"
                              >
                                Отменить
                              </Button>
                            </>
                          ) : isPartiallyReversed ? (
                            <>
                              <Badge variant="reversal" className="h-4 px-1.5 text-[10px]">
                                Отменено {entry.reversedCount} из {totalCount}
                              </Badge>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={busyId !== null}
                                onClick={() => void handleUndoBatch(entry)}
                                data-testid={`history-undo-batch-${entry.key}`}
                                className="h-6 px-2 text-[11px]"
                              >
                                <RotateCcw className="size-3" aria-hidden="true" />
                                Отменить оставшиеся
                              </Button>
                            </>
                          ) : activeCount > 0 ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={busyId !== null}
                              onClick={() => void handleUndoBatch(entry)}
                              data-testid={`history-undo-batch-${entry.key}`}
                              className="h-6 px-2 text-[11px]"
                            >
                              <RotateCcw className="size-3" aria-hidden="true" />
                              Отменить
                            </Button>
                          ) : (
                            <span className="text-[10px] text-[var(--color-muted-fg)]">В архиве</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-2 ml-6 space-y-1 border-l-2 border-[var(--color-border-color)] pl-2.5">
                      {entry.items.map((item) => {
                        const canUndo = !item.isReversed && activeSet.has(item.opId);
                        return (
                          <div
                            key={item.opId}
                            className="flex items-center justify-between gap-2 py-0.5 text-[11px]"
                          >
                            <span
                              className={cn(
                                'truncate text-[var(--color-fg)]',
                                item.isReversed && 'text-[var(--color-muted-fg)] line-through',
                              )}
                            >
                              {item.studentName}
                            </span>
                            <div className="flex shrink-0 items-center gap-2">
                              <span
                                className={cn(
                                  'money-num font-semibold',
                                  item.isReversed
                                    ? 'text-[var(--color-muted-fg)] line-through'
                                    : entry.opType === 'accrual'
                                      ? 'text-[var(--color-accrual-text,#07593C)] dark:text-[#6EE7B7]'
                                      : 'text-[var(--color-debit-text,#9B1C1C)] dark:text-[#FCA5A5]',
                                )}
                              >
                                {sign}
                                {item.amount}
                              </span>
                              {item.isReversed ? (
                                <Badge variant="reversal" className="h-4 px-1.5 text-[10px]">
                                  Отменён
                                </Badge>
                              ) : canUndo ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  disabled={busyId !== null}
                                  onClick={() => void handleUndoSingle(item.opId, item.studentName)}
                                  data-testid={`history-undo-op-${item.opId}`}
                                  className="h-5 px-1.5 text-[11px]"
                                >
                                  Отменить
                                </Button>
                              ) : (
                                <span className="text-[10px] text-[var(--color-muted-fg)]">архив</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
