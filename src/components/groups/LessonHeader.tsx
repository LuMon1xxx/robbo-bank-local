import { useState } from 'react';
import { MoreHorizontal, Pencil, Printer, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import { formatGroupSchedule, type GroupInfo } from '../../types';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { LessonHistoryPopover } from './LessonHistoryPopover';

export interface RepeatBatchCandidate {
  key: string;
  createdAt: string;
  opType: 'accrual' | 'write_off';
  reasonId: number | null;
  reasonLabel: string;
  amount: number;
  studentIds: string[];
  groupName: string | null;
}

export interface LessonHeaderProps {
  selectedGroupInfo: GroupInfo | null;
  isUngrouped: boolean;
  rosterCount: number;
  rosterBalanceSum: number;
  rosterDebtors: number;
  repeatBatch: RepeatBatchCandidate | null;
  authorName?: string;
  onOpenRepeat: () => void;
  onCreateStudent?: (defaultGroup?: string) => void;
  onPrintGroup: (groupName: string) => void;
  onEditGroup: (group: GroupInfo) => void;
  onDeleteGroup: (groupName: string) => void;
}

function fmtShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(d);
}

export function LessonHeader({
  selectedGroupInfo,
  isUngrouped,
  rosterCount,
  rosterBalanceSum,
  rosterDebtors,
  repeatBatch,
  authorName = 'Учитель',
  onOpenRepeat,
  onCreateStudent,
  onPrintGroup,
  onEditGroup,
  onDeleteGroup,
}: LessonHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const title = isUngrouped
    ? 'Без группы'
    : selectedGroupInfo
      ? selectedGroupInfo.name
      : 'Весь клуб';
  const schedule = selectedGroupInfo ? formatGroupSchedule(selectedGroupInfo) : '';

  const repeatSign = repeatBatch?.opType === 'write_off' ? '−' : '+';
  const repeatTooltip = repeatBatch
    ? `Повторить: ${fmtShortDate(repeatBatch.createdAt)}${repeatBatch.groupName ? ` · ${repeatBatch.groupName}` : ''} · ${repeatBatch.reasonLabel} (${repeatSign}${repeatBatch.amount} × ${repeatBatch.studentIds.length} уч.)`
    : '';

  return (
    <div className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border-color)] bg-[var(--color-card-bg)] px-3">
      <div className="flex min-w-0 items-center gap-2">
        <h2
          data-testid="lesson-roster-title"
          className="truncate text-[15px] font-bold tracking-tight text-[var(--color-fg)]"
        >
          {title}
        </h2>
        {schedule && (
          <Badge variant="secondary" className="shrink-0">
            {schedule}
          </Badge>
        )}
        <span className="money-num hidden shrink-0 text-xs text-[var(--color-muted-fg)] @[540px]/stage:inline">
          {rosterCount} уч. · Σ {rosterBalanceSum}
        </span>
        {rosterDebtors > 0 && (
          <Badge variant="debit" className="money-num shrink-0">
            {rosterDebtors} долг
          </Badge>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {repeatBatch && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenRepeat}
            data-testid="group-repeat-last"
            title={repeatTooltip}
            className="h-8 gap-1 px-2 text-xs"
          >
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Повтор <span className="money-num">{repeatSign}{repeatBatch.amount}</span>
            </span>
          </Button>
        )}

        <LessonHistoryPopover authorName={authorName} />

        {onCreateStudent && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onCreateStudent(selectedGroupInfo?.name ?? '')}
            data-testid="lesson-add-student"
            title={
              selectedGroupInfo
                ? `Добавить ученика в «${selectedGroupInfo.name}»`
                : 'Добавить ученика'
            }
            className="h-8 gap-1 px-2 text-xs"
          >
            <UserPlus className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden @[800px]/stage:inline">Ученик</span>
          </Button>
        )}

        {selectedGroupInfo && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onPrintGroup(selectedGroupInfo.name)}
              data-testid={`group-print-${selectedGroupInfo.name}`}
              title="Печать списка группы"
              aria-label={`Печать списка группы ${selectedGroupInfo.name}`}
              className="h-8 gap-1 px-2 text-xs"
            >
              <span data-testid="lesson-print-btn" className="inline-flex items-center gap-1">
                <Printer className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden @[920px]/stage:inline">Печать</span>
              </span>
            </Button>

            <Popover open={menuOpen} onOpenChange={setMenuOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Настройки группы ${selectedGroupInfo.name}`}
                  title="Настройки группы"
                  data-testid="lesson-group-menu"
                >
                  <MoreHorizontal className="size-4" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-48 p-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onEditGroup(selectedGroupInfo);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-fg)] hover:bg-[var(--color-muted)]"
                >
                  <Pencil className="size-3.5 text-[var(--color-muted-fg)]" aria-hidden="true" />
                  Изменить и расписание
                </button>
                <div className="my-1 border-t border-[var(--color-border-color)]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onDeleteGroup(selectedGroupInfo.name);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-debit,#C92A2A)] hover:bg-[var(--color-debit-soft,#FDECEC)] dark:text-[#FCA5A5] dark:hover:bg-[rgba(239,68,68,0.16)]"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Удалить группу
                </button>
              </PopoverContent>
            </Popover>
          </>
        )}
      </div>
    </div>
  );
}
