import { useState } from 'react';
import { CalendarClock, MoreHorizontal, Pencil, Plus, Printer, Trash2, Users } from 'lucide-react';
import { cn } from '../../domain/utils';
import { formatGroupSchedule, type GroupInfo } from '../../types';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export interface GroupStatsItem {
  count: number;
  debtors: number;
  sum: number;
}

export interface GroupRailProps {
  todayWeekday: string;
  todayGroups: GroupInfo[];
  otherGroups: GroupInfo[];
  selectedGroup: string;
  allGroupsKey: string;
  ungroupedKey: string;
  groupStats: Map<string, GroupStatsItem>;
  activeCount: number;
  ungroupedCount: number;
  onSelectGroup: (groupKey: string) => void;
  onCreateGroup: () => void;
  onEditGroup: (group: GroupInfo) => void;
  onPrintGroup: (groupName: string) => void;
  onDeleteGroup: (groupName: string) => void;
}

export function GroupRail({
  todayWeekday,
  todayGroups,
  otherGroups,
  selectedGroup,
  allGroupsKey,
  ungroupedKey,
  groupStats,
  activeCount,
  ungroupedCount,
  onSelectGroup,
  onCreateGroup,
  onEditGroup,
  onPrintGroup,
  onDeleteGroup,
}: GroupRailProps) {
  const [menuGroup, setMenuGroup] = useState<string | null>(null);

  function renderGroupItem(g: GroupInfo, isToday: boolean) {
    const st = groupStats.get(g.name) ?? { count: g.count, debtors: 0, sum: 0 };
    const schedule = formatGroupSchedule(g);
    const active = selectedGroup === g.name;

    return (
      <div
        key={g.name}
        data-testid={`group-card-${g.name}`}
        className={cn(
          'group/item relative flex shrink-0 items-center transition-colors',
          // Compact strip (< 940px) vs full rail (>= 940px)
          'h-8 rounded-full border @[940px]/main:h-auto @[940px]/main:w-full @[940px]/main:rounded-[var(--radius-m)]',
          active
            ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)]/70 ring-1 ring-[var(--color-primary)]/25 dark:bg-[var(--color-primary-100)]/25'
            : isToday
              ? 'border-[var(--color-primary-300)]/80 bg-[var(--color-card-bg)] hover:border-[var(--color-primary)]/60 hover:bg-[var(--color-muted)]/60'
              : 'border-[var(--color-border-color)] bg-[var(--color-card-bg)]/70 hover:border-[var(--color-primary-300)] hover:bg-[var(--color-muted)]/50',
        )}
      >
        <button
          type="button"
          onClick={() => onSelectGroup(g.name)}
          aria-pressed={active}
          data-testid={`group-show-${g.name}`}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 bg-transparent px-2.5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)] @[940px]/main:block @[940px]/main:px-2.5 @[940px]/main:py-2"
        >
          <div className="flex items-center gap-1.5">
            {isToday && (
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-[var(--color-primary)]"
              />
            )}
            <span className="truncate text-[13px] font-semibold text-[var(--color-fg)]">
              {g.name}
            </span>
            {st.debtors > 0 && (
              <span
                title={`В долге: ${st.debtors}`}
                aria-label={`В долге: ${st.debtors}`}
                className="size-2 shrink-0 rounded-full bg-[var(--color-debit,#C92A2A)]"
              />
            )}
            <span className="money-num ml-auto shrink-0 rounded-full bg-[var(--color-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-muted-fg)]">
              {st.count}
            </span>
          </div>
          <div className="mt-0.5 hidden items-center justify-between gap-1 text-[11px] text-[var(--color-muted-fg)] @[940px]/main:flex">
            <span className="truncate">{schedule || 'без расписания'}</span>
            <span className="money-num shrink-0">Σ {st.sum}</span>
          </div>
        </button>

        <div className="hidden shrink-0 pr-1 @[940px]/main:flex">
          <Popover
            open={menuGroup === g.name}
            onOpenChange={(open) => setMenuGroup(open ? g.name : null)}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Действия для группы ${g.name}`}
                title="Действия с группой"
                data-testid={`group-menu-${g.name}`}
                className="text-[var(--color-muted-fg)] opacity-60 transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover/item:opacity-100"
              >
                <MoreHorizontal className="size-3.5" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-48 p-1">
              <button
                type="button"
                role="menuitem"
                data-testid={`group-edit-${g.name}`}
                onClick={() => {
                  setMenuGroup(null);
                  onEditGroup(g);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-fg)] hover:bg-[var(--color-muted)]"
              >
                <Pencil className="size-3.5 text-[var(--color-muted-fg)]" aria-hidden="true" />
                Изменить и расписание
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid={`group-menu-print-${g.name}`}
                onClick={() => {
                  setMenuGroup(null);
                  onPrintGroup(g.name);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-fg)] hover:bg-[var(--color-muted)]"
              >
                <Printer className="size-3.5 text-[var(--color-muted-fg)]" aria-hidden="true" />
                Печать списка
              </button>
              <div className="my-1 border-t border-[var(--color-border-color)]" />
              <button
                type="button"
                role="menuitem"
                data-testid={`group-delete-${g.name}`}
                onClick={() => {
                  setMenuGroup(null);
                  onDeleteGroup(g.name);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--color-debit,#C92A2A)] hover:bg-[var(--color-debit-soft,#FDECEC)] dark:text-[#FCA5A5] dark:hover:bg-[rgba(239,68,68,0.16)]"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Удалить группу
              </button>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    );
  }

  return (
    <aside
      aria-label="Группы"
      className={cn(
        'flex shrink-0 flex-row items-center gap-1.5 overflow-x-auto border-b border-[var(--color-border-color)] bg-[var(--color-card-bg)]/80 px-2.5 py-1.5',
        '@[940px]/main:h-full @[940px]/main:min-h-0 @[940px]/main:w-[236px] @[1200px]/main:w-[252px] @[940px]/main:flex-col @[940px]/main:items-stretch @[940px]/main:gap-0 @[940px]/main:overflow-x-visible @[940px]/main:border-r @[940px]/main:border-b-0 @[940px]/main:p-0',
      )}
    >
      {/* Заголовок рейки + кнопка + Группа */}
      <div className="order-last flex shrink-0 items-center justify-between @[940px]/main:order-first @[940px]/main:h-[52px] @[940px]/main:border-b @[940px]/main:border-[var(--color-border-color)] @[940px]/main:px-3">
        <span className="hidden text-xs font-bold tracking-tight text-[var(--color-muted-fg)] @[940px]/main:inline">
          Группы ({todayGroups.length + otherGroups.length})
        </span>
        <Button
          type="button"
          variant="default"
          size="xs"
          onClick={onCreateGroup}
          data-testid="group-new-btn"
          className="h-8 @[940px]/main:h-7"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Группа
        </Button>
      </div>

      {/* Скролл-список групп: Сегодня + Другие дни (строго без дубликатов!) */}
      <div className="flex shrink-0 flex-row items-center gap-1.5 @[940px]/main:min-h-0 @[940px]/main:flex-1 @[940px]/main:flex-col @[940px]/main:items-stretch @[940px]/main:gap-3 @[940px]/main:overflow-y-auto @[940px]/main:p-2">
        <section
          data-testid="today-groups-section"
          className="flex shrink-0 flex-row items-center gap-1.5 @[940px]/main:flex-col @[940px]/main:items-stretch @[940px]/main:gap-1"
        >
          <div className="hidden items-center gap-1.5 px-1.5 pb-0.5 text-[11px] font-semibold text-[var(--color-primary)] @[940px]/main:flex dark:text-[var(--color-primary-300)]">
            <CalendarClock className="size-3.5" aria-hidden="true" />
            <span>Сегодня · {todayWeekday}</span>
          </div>
          {todayGroups.length === 0 ? (
            <p className="hidden px-2 py-1 text-xs text-[var(--color-muted-fg)] @[940px]/main:block">
              На {todayWeekday} занятий нет
            </p>
          ) : (
            todayGroups.map((g) => renderGroupItem(g, true))
          )}
        </section>

        {otherGroups.length > 0 && (
          <section className="flex shrink-0 flex-row items-center gap-1.5 @[940px]/main:flex-col @[940px]/main:items-stretch @[940px]/main:gap-1">
            <div className="hidden items-center justify-between px-1.5 pb-0.5 text-[11px] font-semibold text-[var(--color-muted-fg)] @[940px]/main:flex">
              <span>Другие дни</span>
              <span className="money-num">{otherGroups.length}</span>
            </div>
            {otherGroups.map((g) => renderGroupItem(g, false))}
          </section>
        )}
      </div>

      {/* Прикреплённый футер: Весь клуб + Без группы */}
      <div className="flex shrink-0 flex-row items-center gap-1.5 border-l border-[var(--color-border-color)] pl-1.5 @[940px]/main:flex-col @[940px]/main:items-stretch @[940px]/main:gap-1 @[940px]/main:border-t @[940px]/main:border-l-0 @[940px]/main:p-2">
        <button
          type="button"
          onClick={() => onSelectGroup(allGroupsKey)}
          aria-pressed={selectedGroup === allGroupsKey}
          data-testid="group-chip-all"
          className={cn(
            'flex h-8 shrink-0 cursor-pointer items-center justify-between gap-2 rounded-full border px-2.5 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)] @[940px]/main:h-9 @[940px]/main:w-full @[940px]/main:rounded-[var(--radius-m)]',
            selectedGroup === allGroupsKey
              ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)]/70 text-[var(--color-fg)] dark:bg-[var(--color-primary-100)]/25'
              : 'border-[var(--color-border-color)] bg-transparent text-[var(--color-fg)] hover:bg-[var(--color-muted)]/60',
          )}
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <Users className="size-3.5 shrink-0 text-[var(--color-muted-fg)]" aria-hidden="true" />
            <span className="truncate">Весь клуб</span>
          </span>
          <span className="money-num rounded-full bg-[var(--color-muted)] px-1.5 py-0.5 text-[11px] text-[var(--color-muted-fg)]">
            {activeCount}
          </span>
        </button>

        {ungroupedCount > 0 && (
          <button
            type="button"
            onClick={() => onSelectGroup(ungroupedKey)}
            aria-pressed={selectedGroup === ungroupedKey}
            data-testid="group-ungrouped"
            className={cn(
              'flex h-8 shrink-0 cursor-pointer items-center justify-between gap-2 rounded-full border border-dashed px-2.5 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)] @[940px]/main:h-9 @[940px]/main:w-full @[940px]/main:rounded-[var(--radius-m)]',
              selectedGroup === ungroupedKey
                ? 'border-[var(--color-primary)] bg-[var(--color-primary-100)]/70 text-[var(--color-fg)] dark:bg-[var(--color-primary-100)]/25'
                : 'border-[var(--color-border-color)] bg-transparent text-[var(--color-muted-fg)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-fg)]',
            )}
          >
            <span className="truncate">Без группы</span>
            <span className="money-num rounded-full bg-[var(--color-muted)] px-1.5 py-0.5 text-[11px] text-[var(--color-muted-fg)]">
              {ungroupedCount}
            </span>
          </button>
        )}
      </div>
    </aside>
  );
}
