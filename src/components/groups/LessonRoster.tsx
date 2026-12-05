import { useState } from 'react';
import {
  ArrowRightLeft,
  Minus,
  MoreHorizontal,
  Plus,
  Search,
  User,
  UserMinus,
  Zap,
} from 'lucide-react';
import { cn } from '../../domain/utils';
import type { ReasonTemplate, Student } from '../../types';
import type { BulkDraftPreview } from '../BulkOperationBar';
import { CoinBalance } from '../RobboCoin';
import { Avatar } from '../ui/avatar';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export interface PulseEntry {
  key: number;
  tone: 'accrual' | 'debit';
}

export interface LessonRosterProps {
  students: Student[];
  otherGroupMatches: Student[];
  showGroupSubline: boolean;
  search: string;
  selectedIds: Set<string>;
  selectedCount: number;
  todayDeltas: Map<string, number>;
  bulkDraft: BulkDraftPreview | null;
  quickRewardReason: ReasonTemplate | null;
  lockedStudentIds: Set<string>;
  pulseMap: Record<string, PulseEntry>;
  onToggleStudent: (id: string) => void;
  onOpenCard: (student: Student) => void;
  onOperate: (student: Student, opType: 'accrual' | 'write_off') => void;
  onQuickAccrue: (student: Student, reason: ReasonTemplate) => void;
  onMoveStudent: (student: Student) => void;
  onUngroupStudent: (student: Student) => void;
  onClearSearch?: () => void;
}

export function LessonRoster({
  students,
  otherGroupMatches,
  showGroupSubline,
  search,
  selectedIds,
  selectedCount,
  todayDeltas,
  bulkDraft,
  quickRewardReason,
  lockedStudentIds,
  pulseMap,
  onToggleStudent,
  onOpenCard,
  onOperate,
  onQuickAccrue,
  onMoveStudent,
  onUngroupStudent,
  onClearSearch,
}: LessonRosterProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const hasSearch = search.trim().length > 0;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {students.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
          <p className="text-sm text-[var(--color-muted-fg)]">
            {hasSearch ? 'В этой группе по поиску никого не найдено' : 'В этом списке пока нет учеников'}
          </p>
          {hasSearch && onClearSearch && (
            <Button type="button" variant="outline" size="sm" onClick={onClearSearch}>
              Сбросить поиск
            </Button>
          )}
        </div>
      ) : (
        <table className="w-full border-collapse text-sm">
          <tbody>
            {students.map((s) => {
              const checked = selectedIds.has(s.id);
              const canWriteOff = s.balance > 0;
              const delta = todayDeltas.get(s.id) ?? 0;
              const pulse = pulseMap[s.id];
              const isLocked = lockedStudentIds.has(s.id);

              const showForecast = checked && bulkDraft !== null && bulkDraft.amount !== null;
              const forecastAmount = bulkDraft?.amount ?? 0;
              const isLacking =
                showForecast && bulkDraft.opType === 'write_off' && s.balance < forecastAmount;
              const forecastAfter = showForecast
                ? bulkDraft.opType === 'accrual'
                  ? s.balance + forecastAmount
                  : s.balance - forecastAmount
                : s.balance;

              const subParts: string[] = [];
              if (showGroupSubline) {
                subParts.push(s.group_name || 'без группы');
              }

              return (
                <tr
                  key={s.id}
                  data-testid={`lesson-row-${s.id}`}
                  onClick={(e) => {
                    if (
                      (e.target as HTMLElement).closest('button, a, input, label, [role="menuitem"]')
                    ) {
                      return;
                    }
                    onToggleStudent(s.id);
                  }}
                  className={cn(
                    'h-[52px] cursor-pointer border-b border-[var(--color-border-color)]/70 transition-colors',
                    isLacking
                      ? 'bg-[var(--color-debit-soft,#FDECEC)]/65 dark:bg-[rgba(239,68,68,0.14)]'
                      : checked
                        ? 'bg-[var(--color-primary-100)]/45 dark:bg-[var(--color-primary-100)]/20'
                        : 'hover:bg-[var(--color-muted)]/45',
                  )}
                >
                  {/* Чекбокс: безопасная зона клика 48×52px */}
                  <td className="w-12 p-0 align-middle">
                    <label className="flex h-[52px] w-12 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleStudent(s.id)}
                        aria-label={`Выбрать ${s.full_name}`}
                        className="size-5 cursor-pointer rounded accent-[var(--color-primary)]"
                      />
                    </label>
                  </td>

                  {/* Аватар + ФИО + тихая микрострока (группа / сегодня +N) */}
                  <td className="w-full max-w-0 py-1.5 pr-2 pl-0.5 align-middle">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={s.full_name} className="size-8 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="min-w-0 leading-snug">
                          <button
                            type="button"
                            onClick={() => onOpenCard(s)}
                            title={s.full_name}
                            className="inline-block max-w-full cursor-pointer truncate bg-transparent p-0 text-left text-[13.5px] font-semibold text-[var(--color-fg)] hover:text-[var(--color-primary-600)] hover:underline dark:hover:text-[var(--color-primary-300)]"
                          >
                            {s.full_name}
                          </button>
                        </div>
                        {(subParts.length > 0 || delta !== 0) && (
                          <div className="flex items-center gap-1.5 truncate text-[11px] leading-tight text-[var(--color-muted-fg)]">
                            {subParts.length > 0 && (
                              <span className="truncate">{subParts.join(' · ')}</span>
                            )}
                            {subParts.length > 0 && delta !== 0 && (
                              <span aria-hidden="true">·</span>
                            )}
                            {delta !== 0 && (
                              <span
                                data-testid={`lesson-today-delta-${s.id}`}
                                className={cn(
                                  'money-num shrink-0 font-medium',
                                  delta > 0
                                    ? 'text-[var(--color-accrual-text,#07593C)] dark:text-[#6EE7B7]'
                                    : 'text-[var(--color-debit-text,#9B1C1C)] dark:text-[#FCA5A5]',
                                )}
                              >
                                сегодня {delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Баланс + живой прогноз при выборе */}
                  <td className="w-px px-2 py-1.5 text-right align-middle whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <CoinBalance
                        amount={s.balance}
                        size="md"
                        pulseKey={pulse?.key}
                        pulseTone={pulse?.tone ?? null}
                      />
                      {showForecast &&
                        (isLacking ? (
                          <span
                            data-testid={`lesson-forecast-lacking-${s.id}`}
                            className="money-num rounded-full bg-[var(--color-debit-soft,#FDECEC)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-debit-text,#9B1C1C)] dark:bg-[rgba(239,68,68,0.2)] dark:text-[#FCA5A5]"
                          >
                            мало (−{forecastAmount - s.balance})
                          </span>
                        ) : (
                          <span
                            data-testid={`lesson-forecast-${s.id}`}
                            className={cn(
                              'money-num text-xs font-semibold',
                              bulkDraft.opType === 'accrual'
                                ? 'text-[var(--color-accrual-text,#07593C)] dark:text-[#6EE7B7]'
                                : 'text-[var(--color-debit-text,#9B1C1C)] dark:text-[#FCA5A5]',
                            )}
                          >
                            → {forecastAfter}
                          </span>
                        ))}
                    </div>
                  </td>

                  {/* Кнопки действий: [+N⚡] + [8px] − [⋯] */}
                  <td className="w-px py-1.5 pr-3 pl-1 text-right align-middle whitespace-nowrap">
                    <div className="inline-flex items-center justify-end">
                      {selectedCount === 0 && quickRewardReason && (
                        <Button
                          type="button"
                          variant="accrual-soft"
                          size="xs"
                          disabled={isLocked}
                          onClick={() => onQuickAccrue(s, quickRewardReason)}
                          title={`В 1 клик: ${quickRewardReason.label} (+${quickRewardReason.default_amount} RC)`}
                          aria-label={`Быстро начислить ${quickRewardReason.default_amount} (${quickRewardReason.label}) ученику ${s.full_name}`}
                          data-testid={`group-student-quick-${s.id}`}
                          className="money-num mr-2 hidden h-8 gap-0.5 px-2 text-xs font-semibold @[720px]/stage:inline-flex"
                        >
                          +{quickRewardReason.default_amount}
                          <Zap className="size-3" aria-hidden="true" />
                        </Button>
                      )}

                      <span className="inline-flex items-center gap-2">
                        <Button
                          type="button"
                          variant="accrual-soft"
                          size="sm"
                          title={`Начислить: ${s.full_name}`}
                          aria-label={`Начислить ${s.full_name}`}
                          onClick={() => onOperate(s, 'accrual')}
                          data-testid={`group-student-accrue-${s.id}`}
                          className="h-8 w-9 gap-1 px-0 text-xs font-semibold @[980px]/stage:w-auto @[980px]/stage:px-2.5"
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                          <span className="hidden @[980px]/stage:inline">Начислить</span>
                        </Button>
                        <Button
                          type="button"
                          variant="debit-soft"
                          size="sm"
                          disabled={!canWriteOff}
                          title={
                            canWriteOff
                              ? `Списать: ${s.full_name}`
                              : 'Нельзя списать при нулевом или отрицательном балансе'
                          }
                          aria-label={`Списать ${s.full_name}`}
                          onClick={() => onOperate(s, 'write_off')}
                          data-testid={`group-student-writeoff-${s.id}`}
                          className="h-8 w-9 gap-1 px-0 text-xs font-semibold @[980px]/stage:w-auto @[980px]/stage:px-2.5"
                        >
                          <Minus className="size-3.5" aria-hidden="true" />
                          <span className="hidden @[980px]/stage:inline">Списать</span>
                        </Button>
                      </span>

                      <Popover
                        open={openMenuId === s.id}
                        onOpenChange={(open) => setOpenMenuId(open ? s.id : null)}
                      >
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Действия для ${s.full_name}`}
                            title="Ещё действия"
                            data-testid={`group-student-menu-${s.id}`}
                            className="ml-1.5 text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-48 p-1">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              onOpenCard(s);
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-fg)] hover:bg-[var(--color-muted)]"
                          >
                            <User className="size-3.5 text-[var(--color-muted-fg)]" aria-hidden="true" />
                            Карточка и история
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            data-testid={`group-student-move-${s.id}`}
                            onClick={() => {
                              setOpenMenuId(null);
                              onMoveStudent(s);
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-fg)] hover:bg-[var(--color-muted)]"
                          >
                            <ArrowRightLeft
                              className="size-3.5 text-[var(--color-muted-fg)]"
                              aria-hidden="true"
                            />
                            Перенести в группу…
                          </button>
                          {s.group_name && (
                            <>
                              <div className="my-1 border-t border-[var(--color-border-color)]" />
                              <button
                                type="button"
                                role="menuitem"
                                data-testid={`group-student-ungroup-${s.id}`}
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onUngroupStudent(s);
                                }}
                                className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-debit,#C92A2A)] hover:bg-[var(--color-debit-soft,#FDECEC)] dark:text-[#FCA5A5] dark:hover:bg-[rgba(239,68,68,0.16)]"
                              >
                                <UserMinus className="size-3.5" aria-hidden="true" />
                                Убрать из группы
                              </button>
                            </>
                          )}
                        </PopoverContent>
                      </Popover>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {/* Глобальный фолбэк поиска (S5): совпадения в других группах */}
      {hasSearch && otherGroupMatches.length > 0 && (
        <section
          data-testid="other-groups-search-fallback"
          className="border-t border-[var(--color-border-color)] bg-[var(--color-muted)]/35 px-3 py-2.5"
        >
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-muted-fg)]">
            <Search className="size-3.5" aria-hidden="true" />
            <span>В других группах ({otherGroupMatches.length})</span>
          </div>
          <div className="space-y-1">
            {otherGroupMatches.slice(0, 20).map((st) => {
              const canWriteOff = st.balance > 0;
              return (
                <div
                  key={st.id}
                  data-testid={`other-group-row-${st.id}`}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] px-2.5 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar name={st.full_name} className="size-7 shrink-0 text-[11px]" />
                    <button
                      type="button"
                      onClick={() => onOpenCard(st)}
                      className="inline-block max-w-full cursor-pointer truncate bg-transparent p-0 text-left text-xs font-semibold text-[var(--color-fg)] hover:text-[var(--color-primary-600)] hover:underline dark:hover:text-[var(--color-primary-300)]"
                    >
                      {st.full_name}
                    </button>
                    <Badge variant="secondary" className="shrink-0 text-[10px]">
                      {st.group_name || 'без группы'}
                    </Badge>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <CoinBalance amount={st.balance} size="sm" />
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => onOpenCard(st)}
                      className="text-xs"
                    >
                      Карточка
                    </Button>
                    <Button
                      type="button"
                      variant="accrual-soft"
                      size="icon-xs"
                      title={`Начислить: ${st.full_name}`}
                      aria-label={`Начислить ${st.full_name}`}
                      onClick={() => onOperate(st, 'accrual')}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="debit-soft"
                      size="icon-xs"
                      disabled={!canWriteOff}
                      title={
                        canWriteOff
                          ? `Списать: ${st.full_name}`
                          : 'Нельзя списать при нулевом или отрицательном балансе'
                      }
                      aria-label={`Списать ${st.full_name}`}
                      onClick={() => onOperate(st, 'write_off')}
                    >
                      <Minus className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
