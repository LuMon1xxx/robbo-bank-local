import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckSquare, ChevronDown, EyeOff, RotateCcw, Search, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import {
  getRecentBatches,
  getTodayStudentDeltas,
  groupHasAccrualToday,
  pickDefaultQuickAccrualReason,
} from '../domain/derived';
import { loadLastBulk, saveLastBulk } from '../domain/lastBulk';
import { showBulkOperationToast, showOperationToast } from '../domain/toast';
import { cn, uid } from '../domain/utils';
import { mapBusinessError } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { GroupInfo, ReasonTemplate, Student } from '../types';
import {
  BulkOperationBar,
  type BulkDraftPreview,
  type BulkSuccessPayload,
} from '../components/BulkOperationBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  CreateGroupModal,
  EditGroupModal,
  MoveStudentModal,
  RepeatBatchModal,
} from '../components/groups/GroupModals';
import { GroupPrintSheet } from '../components/groups/GroupPrintSheet';
import { GroupRail, type GroupStatsItem } from '../components/groups/GroupRail';
import { LessonHeader, type RepeatBatchCandidate } from '../components/groups/LessonHeader';
import { LessonRoster, type PulseEntry } from '../components/groups/LessonRoster';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';

export interface GroupsPageProps {
  onOpenCard: (student: Student) => void;
  onOperate: (student: Student, opType?: 'accrual' | 'write_off') => void;
  onCreateStudent?: (defaultGroup?: string) => void;
  authorName?: string;
}

const ALL_GROUPS_KEY = '__ALL__';
const UNGROUPED_KEY = '__UNGROUPED__';
const QUICK_REWARD_STORAGE_KEY = 'robbo.quickRewardReasonId';
const WEEKDAY_BY_GET_DAY = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'] as const;

function getLocalWeekdayLabel(now: Date = new Date()): string {
  return WEEKDAY_BY_GET_DAY[now.getDay()] ?? 'Пн';
}

function sortTodayGroups(a: GroupInfo, b: GroupInfo): number {
  const ta = a.time || '99:99';
  const tb = b.time || '99:99';
  return ta.localeCompare(tb) || a.name.localeCompare(b.name, 'ru');
}

function loadStoredQuickRewardPref(): 'auto' | 'none' | number {
  try {
    const raw = localStorage.getItem(QUICK_REWARD_STORAGE_KEY);
    if (!raw) return 'auto';
    if (raw === 'none') return 'none';
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : 'auto';
  } catch {
    return 'auto';
  }
}

function saveStoredQuickRewardPref(pref: 'auto' | 'none' | number): void {
  try {
    if (pref === 'auto') localStorage.removeItem(QUICK_REWARD_STORAGE_KEY);
    else localStorage.setItem(QUICK_REWARD_STORAGE_KEY, String(pref));
  } catch {
    // ignore
  }
}

export function GroupsPage({
  onOpenCard,
  onOperate,
  onCreateStudent,
  authorName = 'Учитель',
}: GroupsPageProps) {
  const {
    students: allStudents,
    operations,
    reasons,
    groups,
    selectedGroup: storeSelectedGroup,
    hydrated,
  } = useAppState();
  const actions = useAppActions();

  const todayWeekday = getLocalWeekdayLabel();
  const todayGroups = useMemo(
    () => groups.filter((g) => g.weekday === todayWeekday).sort(sortTodayGroups),
    [groups, todayWeekday],
  );
  const todayNames = useMemo(() => new Set(todayGroups.map((g) => g.name)), [todayGroups]);
  const otherGroups = useMemo(
    () => groups.filter((g) => !todayNames.has(g.name)),
    [groups, todayNames],
  );

  // Резолв выбранной группы из appStore.selectedGroup (сохраняется между вкладками, автовыбор 1-й сегодня)
  const resolvedGroup = useMemo(() => {
    if (storeSelectedGroup !== null) {
      if (storeSelectedGroup === '' || storeSelectedGroup === ALL_GROUPS_KEY) {
        return ALL_GROUPS_KEY;
      }
      if (storeSelectedGroup === UNGROUPED_KEY || storeSelectedGroup === '__ungrouped') {
        return UNGROUPED_KEY;
      }
      if (groups.some((g) => g.name === storeSelectedGroup)) {
        return storeSelectedGroup;
      }
    }
    return todayGroups[0]?.name ?? ALL_GROUPS_KEY;
  }, [storeSelectedGroup, groups, todayGroups]);

  // Синхронизируем автовыбранную сегодняшнюю группу в appStore (для Кассы и вкладок)
  useEffect(() => {
    if (hydrated && storeSelectedGroup === null && todayGroups.length > 0) {
      actions.setSelectedGroup(todayGroups[0].name);
    }
  }, [hydrated, storeSelectedGroup, todayGroups, actions]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [lastBulkTick, setLastBulkTick] = useState(0);
  const [bulkDraft, setBulkDraft] = useState<BulkDraftPreview | null>(null);
  const [quickPref, setQuickPref] = useState<'auto' | 'none' | number>(() =>
    loadStoredQuickRewardPref(),
  );
  const [quickPickerOpen, setQuickPickerOpen] = useState(false);

  // Per-student 400ms lock for +N⚡ + CSS coin-pop pulse map
  const [lockedStudentIds, setLockedStudentIds] = useState<Set<string>>(new Set());
  const [pulseMap, setPulseMap] = useState<Record<string, PulseEntry>>({});
  const lockTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = lockTimersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  // Create group modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newWeekday, setNewWeekday] = useState('');
  const [newTime, setNewTime] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Rename + schedule modal
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameWeekday, setRenameWeekday] = useState('');
  const [renameTime, setRenameTime] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  // Delete group confirm
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Move student modal
  const [moveTarget, setMoveTarget] = useState<{
    id: string;
    fullName: string;
    from: string;
  } | null>(null);
  const [moveValue, setMoveValue] = useState('');
  const [moveNew, setMoveNew] = useState(false);
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  // Ungroup student confirm
  const [ungroupTarget, setUngroupTarget] = useState<{
    id: string;
    fullName: string;
    from: string;
  } | null>(null);
  const [ungroupBusy, setUngroupBusy] = useState(false);

  // Repeat modal & print
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [repeatBusy, setRepeatBusy] = useState(false);
  const [printGroup, setPrintGroup] = useState<string | null>(null);

  const activeStudents = useMemo(
    () => allStudents.filter((s) => s.status === 'active'),
    [allStudents],
  );
  const studentById = useMemo(
    () => new Map(allStudents.map((s) => [s.id, s])),
    [allStudents],
  );
  const nameOf = useMemo(
    () => (id: string) => studentById.get(id)?.full_name ?? 'ученик',
    [studentById],
  );
  const ungrouped = useMemo(
    () => activeStudents.filter((s) => !s.group_name),
    [activeStudents],
  );

  const selectedGroupInfo = useMemo(
    () =>
      resolvedGroup !== ALL_GROUPS_KEY && resolvedGroup !== UNGROUPED_KEY
        ? groups.find((g) => g.name === resolvedGroup) ?? null
        : null,
    [groups, resolvedGroup],
  );
  const isUngrouped = resolvedGroup === UNGROUPED_KEY;

  const groupRosterAll = useMemo(() => {
    return activeStudents
      .filter((s) =>
        isUngrouped
          ? !s.group_name
          : selectedGroupInfo
            ? s.group_name === selectedGroupInfo.name
            : true,
      )
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'));
  }, [activeStudents, isUngrouped, selectedGroupInfo]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groupRosterAll;
    return groupRosterAll.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        (s.group_name || '').toLowerCase().includes(q),
    );
  }, [groupRosterAll, search]);

  // Глобальный фолбэк поиска (S5): совпадения вне текущей группы
  const otherGroupMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || (!selectedGroupInfo && !isUngrouped)) return [];
    const inCurrent = new Set(groupRosterAll.map((s) => s.id));
    return activeStudents
      .filter(
        (s) =>
          !inCurrent.has(s.id) &&
          (s.full_name.toLowerCase().includes(q) ||
            (s.group_name || '').toLowerCase().includes(q)),
      )
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'));
  }, [activeStudents, groupRosterAll, isUngrouped, search, selectedGroupInfo]);

  const validSelectedIds = useMemo(() => {
    const visibleSet = new Set(visible.map((s) => s.id));
    return Array.from(selectedIds).filter((id) => visibleSet.has(id));
  }, [selectedIds, visible]);

  const groupStats = useMemo(() => {
    const m = new Map<string, GroupStatsItem>();
    for (const s of activeStudents) {
      if (!s.group_name) continue;
      const cur = m.get(s.group_name) ?? { count: 0, debtors: 0, sum: 0 };
      cur.count += 1;
      if (s.balance < 0) cur.debtors += 1;
      cur.sum += s.balance;
      m.set(s.group_name, cur);
    }
    return m;
  }, [activeStudents]);

  const rosterBalanceSum = useMemo(
    () => groupRosterAll.reduce((sum, st) => sum + st.balance, 0),
    [groupRosterAll],
  );
  const rosterDebtors = useMemo(
    () => groupRosterAll.filter((st) => st.balance < 0).length,
    [groupRosterAll],
  );

  // Derived selectors (Blueprint v2 Section 6.1)
  const todayDeltas = useMemo(() => getTodayStudentDeltas(operations), [operations]);

  const recentAllBatches = useMemo(
    () => getRecentBatches(operations, allStudents, reasons, 40),
    [operations, allStudents, reasons],
  );

  // Per-group Repeat batch (строго для текущей группы, или глобальный в «Весь клуб»)
  const repeatBatch: RepeatBatchCandidate | null = useMemo(() => {
    void lastBulkTick;
    const bulkBatches = recentAllBatches.filter((b) => b.isBulk);
    const matchingFromOps = selectedGroupInfo
      ? bulkBatches.find((b) => b.groupName === selectedGroupInfo.name)
      : isUngrouped
        ? bulkBatches.find((b) => b.groupName === null)
        : bulkBatches[0];

    if (matchingFromOps) {
      return {
        key: matchingFromOps.key,
        createdAt: matchingFromOps.createdAt,
        opType: matchingFromOps.opType,
        reasonId: matchingFromOps.reasonId,
        reasonLabel: matchingFromOps.reasonLabel,
        amount: matchingFromOps.items[0]?.amount ?? matchingFromOps.amount,
        studentIds: matchingFromOps.items.map((it) => it.studentId),
        groupName: matchingFromOps.groupName,
      };
    }

    // Фолбэк на localStorage lastBulk (для совместимости при старте без операций в выборке)
    const stored = loadLastBulk();
    if (!stored) return null;
    const storedGroupNames = new Set(
      stored.studentIds
        .map((id) => studentById.get(id)?.group_name ?? '')
        .filter((g) => g.length > 0),
    );
    const storedCommonGroup = storedGroupNames.size === 1 ? Array.from(storedGroupNames)[0] : null;
    if (selectedGroupInfo && storedCommonGroup !== selectedGroupInfo.name) {
      return null;
    }
    const rLabel =
      stored.reason_id != null
        ? reasons.find((r) => r.id === stored.reason_id)?.label ?? 'Без причины'
        : 'Без причины';
    return {
      key: stored.bulkKey,
      createdAt: stored.createdAt,
      opType: stored.op_type,
      reasonId: stored.reason_id,
      reasonLabel: rLabel,
      amount: stored.amount,
      studentIds: stored.studentIds,
      groupName: storedCommonGroup,
    };
  }, [recentAllBatches, selectedGroupInfo, isUngrouped, lastBulkTick, studentById, reasons]);

  // «Выбрать те же K уч.» — остаётся доступной даже после Undo последнего батча!
  const sameSelectionIds = useMemo(() => {
    if (!repeatBatch) return [];
    const visibleSet = new Set(visible.map((s) => s.id));
    return repeatBatch.studentIds.filter((id) => visibleSet.has(id));
  }, [repeatBatch, visible]);

  const alreadyAccruedToday = useMemo(() => {
    const targetGroupName = repeatBatch?.groupName ?? selectedGroupInfo?.name ?? null;
    if (!targetGroupName) return false;
    return groupHasAccrualToday(operations, allStudents, targetGroupName);
  }, [repeatBatch?.groupName, selectedGroupInfo?.name, operations, allStudents]);

  // Активная быстрая кнопка +N⚡
  const activeAccrualReasons = useMemo(() => {
    const list = reasons.filter(
      (r) => r.is_active && (r.kind === 'accrual' || r.kind === 'any'),
    );
    return list.sort((a, b) => Number(b.is_quick) - Number(a.is_quick) || a.id - b.id);
  }, [reasons]);

  const quickRewardReason: ReasonTemplate | null = useMemo(() => {
    if (quickPref === 'none') return null;
    return pickDefaultQuickAccrualReason(reasons, quickPref === 'auto' ? null : quickPref);
  }, [reasons, quickPref]);

  function selectQuickRewardPref(next: 'auto' | 'none' | number) {
    setQuickPref(next);
    saveStoredQuickRewardPref(next);
    setQuickPickerOpen(false);
  }

  function triggerPulse(studentIds: string[], tone: 'accrual' | 'debit') {
    const now = Date.now();
    setPulseMap((prev) => {
      const next = { ...prev };
      for (const id of studentIds) next[id] = { key: now, tone };
      return next;
    });
  }

  function selectGroup(nextGroup: string) {
    // Повторный клик по уже выбранной группе НЕ сбрасывает фильтр
    if (nextGroup === resolvedGroup) {
      if (storeSelectedGroup !== nextGroup) actions.setSelectedGroup(nextGroup);
      return;
    }
    actions.setSelectedGroup(nextGroup);
    setSelectedIds(new Set());
  }

  function toggleStudent(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    const ids = visible.map((s) => s.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedIds.has(id));
    setSelectedIds(allSelected ? new Set() : new Set(ids));
  }

  function deselectIds(ids: string[]) {
    const remove = new Set(ids);
    setSelectedIds((prev) => new Set(Array.from(prev).filter((id) => !remove.has(id))));
  }

  const handleDraftChange = useCallback((draft: BulkDraftPreview) => {
    setBulkDraft(draft);
  }, []);

  async function handleQuickAccrue(student: Student, reason: ReasonTemplate) {
    if (lockTimersRef.current.has(student.id)) return;

    // 400ms per-student lock (защита от двойного тапа на тачпаде)
    setLockedStudentIds((prev) => {
      const next = new Set(prev);
      next.add(student.id);
      return next;
    });
    const timer = setTimeout(() => {
      lockTimersRef.current.delete(student.id);
      setLockedStudentIds((prev) => {
        if (!prev.has(student.id)) return prev;
        const next = new Set(prev);
        next.delete(student.id);
        return next;
      });
    }, 400);
    lockTimersRef.current.set(student.id, timer);

    try {
      const res = await actions.addOperation({
        student_id: student.id,
        op_type: 'accrual',
        amount: reason.default_amount,
        reason_id: reason.id,
        author_name: authorName,
      });
      triggerPulse([student.id], 'accrual');
      showOperationToast(
        `${student.full_name}: +${reason.default_amount} RC (${reason.label})`,
        res.operation.id,
        authorName,
      );
    } catch (e) {
      toast.error(mapBusinessError(e));
    }
  }

  async function handleRepeatConfirm(selectedStudents: Student[]) {
    if (!repeatBatch || repeatBusy || selectedStudents.length === 0) return;
    setRepeatBusy(true);
    try {
      const bulkKey = uid('bulk');
      const res = await actions.bulkOperation({
        op_type: repeatBatch.opType,
        bulk_key: bulkKey,
        items: selectedStudents.map((st) => ({
          student_id: st.id,
          amount: repeatBatch.amount,
          reason_id: repeatBatch.reasonId,
          author_name: authorName,
        })),
      });
      const opIds = res.operations.map((o) => o.id);
      saveLastBulk({
        bulkKey,
        createdAt: new Date().toISOString(),
        op_type: repeatBatch.opType,
        reason_id: repeatBatch.reasonId,
        amount: repeatBatch.amount,
        author_name: authorName,
        studentIds: selectedStudents.map((st) => st.id),
        opIds,
      });
      triggerPulse(
        selectedStudents.map((st) => st.id),
        repeatBatch.opType === 'accrual' ? 'accrual' : 'debit',
      );
      setLastBulkTick((t) => t + 1);
      setRepeatOpen(false);
      const verb =
        repeatBatch.opType === 'accrual' ? 'Повторено начисление' : 'Повторено списание';
      showBulkOperationToast(
        `${verb}: ${selectedStudents.length} × ${repeatBatch.amount} RC`,
        opIds,
        repeatBatch.opType,
        authorName,
        bulkKey,
      );
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setRepeatBusy(false);
    }
  }

  // Print effect
  useEffect(() => {
    if (!printGroup) return;
    const t = setTimeout(() => {
      try {
        window.print();
      } catch {
        // WebView2 / jsdom fallback
      }
    }, 80);
    const done = () => setPrintGroup(null);
    window.addEventListener('afterprint', done);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printGroup]);

  async function handleCreateSubmit() {
    if (createBusy) return;
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await actions.createGroup(newName, {
        weekday: newWeekday,
        time: newTime,
      });
      setCreateOpen(false);
      setNewName('');
      setNewWeekday('');
      setNewTime('');
      selectGroup(created.name);
      toast.success(`Группа «${created.name}» создана`);
    } catch (e) {
      setCreateError(mapBusinessError(e));
    } finally {
      setCreateBusy(false);
    }
  }

  function openRenameModal(g: GroupInfo) {
    setRenameTarget(g.name);
    setRenameValue(g.name);
    setRenameWeekday(g.weekday);
    setRenameTime(g.time);
    setRenameError(null);
  }

  async function handleRenameSubmit() {
    if (!renameTarget || renameBusy) return;
    const from = renameTarget;
    const to = renameValue.trim();
    if (!to) {
      setRenameError('Укажите название группы');
      return;
    }
    setRenameBusy(true);
    setRenameError(null);
    try {
      if (to !== from) {
        await actions.renameGroup(from, to);
      }
      await actions.setGroupSchedule(to, { weekday: renameWeekday, time: renameTime });
      setRenameTarget(null);
      if (resolvedGroup === from) actions.setSelectedGroup(to);
      toast.success(
        to !== from ? `Группа «${from}» → «${to}»` : `Расписание «${to}» обновлено`,
      );
    } catch (e) {
      setRenameError(mapBusinessError(e));
    } finally {
      setRenameBusy(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget || deleteBusy) return;
    const name = deleteTarget;
    setDeleteBusy(true);
    try {
      await actions.deleteGroup(name);
      setDeleteTarget(null);
      if (resolvedGroup === name) selectGroup(ALL_GROUPS_KEY);
      toast.success(`Группа «${name}» удалена`);
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleMoveConfirm() {
    if (!moveTarget || moveBusy) return;
    const target = moveValue.trim();
    if (target.length > 10) {
      setMoveError('Название группы — не более 10 символов');
      return;
    }
    setMoveBusy(true);
    setMoveError(null);
    try {
      await actions.bulkMoveStudents([moveTarget.id], target);
      toast.success(`«${moveTarget.fullName}» → ${target || 'без группы'}`);
      setMoveTarget(null);
      setMoveNew(false);
    } catch (e) {
      setMoveError(mapBusinessError(e));
    } finally {
      setMoveBusy(false);
    }
  }

  async function handleUngroupConfirm() {
    if (!ungroupTarget || ungroupBusy) return;
    setUngroupBusy(true);
    try {
      await actions.bulkMoveStudents([ungroupTarget.id], '');
      toast.success(`«${ungroupTarget.fullName}» убран из группы`);
      setUngroupTarget(null);
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setUngroupBusy(false);
    }
  }

  const printGroupInfo = useMemo(
    () => (printGroup ? groups.find((g) => g.name === printGroup) ?? null : null),
    [groups, printGroup],
  );
  const printStudents = useMemo(
    () =>
      printGroup
        ? activeStudents
            .filter((s) => s.group_name === printGroup)
            .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'))
        : [],
    [activeStudents, printGroup],
  );

  const allVisibleSelected = visible.length > 0 && visible.every((s) => selectedIds.has(s.id));

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden print:h-auto print:overflow-visible">
      {/* Экранный кокпит урока — сиблинг GroupPrintSheet, чтобы .print-only печатался */}
      <div className="print-hide flex min-h-0 flex-1 flex-col overflow-hidden print:hidden @[940px]/main:flex-row">
        <GroupRail
          todayWeekday={todayWeekday}
          todayGroups={todayGroups}
          otherGroups={otherGroups}
          selectedGroup={resolvedGroup}
          allGroupsKey={ALL_GROUPS_KEY}
          ungroupedKey={UNGROUPED_KEY}
          groupStats={groupStats}
          activeCount={activeStudents.length}
          ungroupedCount={ungrouped.length}
          onSelectGroup={selectGroup}
          onCreateGroup={() => {
            setCreateError(null);
            setCreateOpen(true);
          }}
          onEditGroup={openRenameModal}
          onPrintGroup={(name) => setPrintGroup(name)}
          onDeleteGroup={(name) => setDeleteTarget(name)}
        />

        {/* Правая сцена урока (@container/stage) */}
        <section
          aria-label="Список урока"
          className="@container/stage flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--color-card-bg)]"
        >
          <LessonHeader
            selectedGroupInfo={selectedGroupInfo}
            isUngrouped={isUngrouped}
            rosterCount={groupRosterAll.length}
            rosterBalanceSum={rosterBalanceSum}
            rosterDebtors={rosterDebtors}
            repeatBatch={repeatBatch}
            authorName={authorName}
            onOpenRepeat={() => setRepeatOpen(true)}
            onCreateStudent={onCreateStudent}
            onPrintGroup={(name) => setPrintGroup(name)}
            onEditGroup={openRenameModal}
            onDeleteGroup={(name) => setDeleteTarget(name)}
          />

          {/* Панель посещаемости, селектор ⚡ Быстро и фильтр (44px) */}
          <div className="flex min-h-[44px] shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-color)] bg-[var(--color-bg)]/45 px-3 py-1.5">
            <div className="flex items-center gap-2">
              {visible.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={toggleSelectAllVisible}
                  data-testid="group-select-all"
                  className="h-8 gap-1.5 bg-[var(--color-card-bg)] px-2.5 text-xs font-medium"
                >
                  <CheckSquare className="size-3.5" aria-hidden="true" />
                  {allVisibleSelected
                    ? 'Снять всех'
                    : selectedGroupInfo
                      ? `Выбрать всю группу (${visible.length})`
                      : `Выбрать всех (${visible.length})`}
                </Button>
              )}

              {validSelectedIds.length > 0 ? (
                <span
                  data-testid="lesson-selected-count"
                  className="money-num text-xs font-semibold text-[var(--color-fg)]"
                >
                  Выбрано: {validSelectedIds.length}
                </span>
              ) : (
                sameSelectionIds.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    data-testid="group-select-same"
                    onClick={() => setSelectedIds(new Set(sameSelectionIds))}
                    title="Отметить состав последнего начисления этой группы"
                    className="h-7 gap-1 rounded-full border border-[var(--color-border-color)] bg-[var(--color-card-bg)] px-2.5 text-xs font-medium text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    Выбрать те же {sameSelectionIds.length} уч.
                  </Button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Селектор ⚡ Быстро */}
              <Popover open={quickPickerOpen} onOpenChange={setQuickPickerOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    data-testid="quick-reward-picker"
                    title="Выбрать причину для кнопки быстрого начисления в 1 клик"
                    className="hidden h-8 gap-1 bg-[var(--color-card-bg)] px-2 text-xs @[720px]/stage:inline-flex"
                  >
                    <Zap
                      className={cn(
                        'size-3.5 shrink-0',
                        quickRewardReason
                          ? 'text-[var(--color-accrual,#0B7A53)] dark:text-[#6EE7B7]'
                          : 'text-[var(--color-muted-fg)]',
                      )}
                      aria-hidden="true"
                    />
                    <span className="text-[var(--color-muted-fg)]">Быстро:</span>
                    <span className="max-w-[120px] truncate font-semibold text-[var(--color-fg)]">
                      {quickRewardReason
                        ? `${quickRewardReason.label} +${quickRewardReason.default_amount}`
                        : 'скрыто'}
                    </span>
                    <ChevronDown className="size-3 text-[var(--color-muted-fg)]" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-60 p-1.5">
                  <div className="px-2 py-1 text-[11px] font-semibold text-[var(--color-muted-fg)]">
                    Кнопка в 1 клик в строках урока
                  </div>
                  <div className="max-h-56 space-y-0.5 overflow-y-auto">
                    {activeAccrualReasons.map((r) => {
                      const active = quickRewardReason?.id === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          role="menuitem"
                          data-testid={`quick-reward-option-${r.id}`}
                          onClick={() => selectQuickRewardPref(r.id)}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-s)] px-2 py-1.5 text-left text-xs hover:bg-[var(--color-muted)]',
                            active && 'bg-[var(--color-primary-100)]/50 font-semibold',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            {active ? (
                              <Check className="size-3.5 shrink-0 text-[var(--color-accrual,#0B7A53)]" aria-hidden="true" />
                            ) : (
                              <span className="size-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate text-[var(--color-fg)]">{r.label}</span>
                          </span>
                          <span className="money-num shrink-0 font-semibold text-[var(--color-accrual-text,#07593C)] dark:text-[#6EE7B7]">
                            +{r.default_amount}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="my-1 border-t border-[var(--color-border-color)]" />
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="quick-reward-hide"
                    onClick={() => selectQuickRewardPref('none')}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2 py-1.5 text-left text-xs text-[var(--color-muted-fg)] hover:bg-[var(--color-muted)] hover:text-[var(--color-fg)]',
                      quickPref === 'none' && 'bg-[var(--color-muted)] font-semibold text-[var(--color-fg)]',
                    )}
                  >
                    <EyeOff className="size-3.5 shrink-0" aria-hidden="true" />
                    Скрыть быструю кнопку
                  </button>
                </PopoverContent>
              </Popover>

              {/* Умный поиск в группе */}
              <div className="relative w-44 sm:w-52">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--color-muted-fg)]"
                  aria-hidden="true"
                />
                <Input
                  id="groups-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={selectedGroupInfo ? 'Фильтр в группе…' : 'Поиск ученика…'}
                  aria-label="Поиск ученика на уроке"
                  data-testid="groups-search"
                  className="h-8 bg-[var(--color-card-bg)] pr-7 pl-8 text-xs"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Очистить поиск"
                    className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--color-muted-fg)] hover:bg-[var(--color-muted)] hover:text-[var(--color-fg)]"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Единственная скроллируемая область — ростер учеников */}
          <LessonRoster
            students={visible}
            otherGroupMatches={otherGroupMatches}
            showGroupSubline={!selectedGroupInfo}
            search={search}
            selectedIds={selectedIds}
            selectedCount={validSelectedIds.length}
            todayDeltas={todayDeltas}
            bulkDraft={validSelectedIds.length > 0 ? bulkDraft : null}
            quickRewardReason={quickRewardReason}
            lockedStudentIds={lockedStudentIds}
            pulseMap={pulseMap}
            onToggleStudent={toggleStudent}
            onOpenCard={onOpenCard}
            onOperate={(st, type) => onOperate(st, type)}
            onQuickAccrue={(st, reason) => void handleQuickAccrue(st, reason)}
            onMoveStudent={(st) => {
              setMoveTarget({ id: st.id, fullName: st.full_name, from: st.group_name });
              setMoveValue(st.group_name);
              setMoveNew(false);
              setMoveError(null);
            }}
            onUngroupStudent={(st) =>
              setUngroupTarget({ id: st.id, fullName: st.full_name, from: st.group_name })
            }
            onClearSearch={() => setSearch('')}
          />

          {/* Пристыкованный Docked Action Deck (shrink-0, строго под скроллом) */}
          {validSelectedIds.length > 0 && (
            <BulkOperationBar
              selectedIds={validSelectedIds}
              studentName={nameOf}
              authorName={authorName}
              onDeselectIds={deselectIds}
              onClearSelection={() => setSelectedIds(new Set())}
              onDraftChange={handleDraftChange}
              onSuccess={(res: BulkSuccessPayload) => {
                triggerPulse(res.studentIds, res.opType === 'accrual' ? 'accrual' : 'debit');
                setSelectedIds(new Set());
                setLastBulkTick((t) => t + 1);
              }}
            />
          )}
        </section>
      </div>

      {/* Модалки */}
      <CreateGroupModal
        open={createOpen}
        name={newName}
        weekday={newWeekday}
        time={newTime}
        busy={createBusy}
        error={createError}
        onNameChange={(v) => {
          setNewName(v);
          setCreateError(null);
        }}
        onWeekdayChange={(v) => {
          setNewWeekday(v);
          setCreateError(null);
        }}
        onTimeChange={(v) => {
          setNewTime(v);
          setCreateError(null);
        }}
        onClose={() => setCreateOpen(false)}
        onSubmit={() => void handleCreateSubmit()}
      />

      <EditGroupModal
        targetName={renameTarget}
        value={renameValue}
        weekday={renameWeekday}
        time={renameTime}
        busy={renameBusy}
        error={renameError}
        onValueChange={(v) => {
          setRenameValue(v);
          setRenameError(null);
        }}
        onWeekdayChange={(v) => {
          setRenameWeekday(v);
          setRenameError(null);
        }}
        onTimeChange={(v) => {
          setRenameTime(v);
          setRenameError(null);
        }}
        onClose={() => setRenameTarget(null)}
        onSubmit={() => void handleRenameSubmit()}
      />

      <MoveStudentModal
        target={moveTarget}
        groups={groups}
        value={moveValue}
        isNew={moveNew}
        busy={moveBusy}
        error={moveError}
        onSelectChange={(v) => {
          setMoveError(null);
          if (v === '__new__') {
            setMoveNew(true);
            setMoveValue('');
          } else {
            setMoveNew(false);
            setMoveValue(v);
          }
        }}
        onNewValueChange={(v) => {
          setMoveValue(v);
          setMoveError(null);
        }}
        onClose={() => {
          setMoveTarget(null);
          setMoveNew(false);
        }}
        onSubmit={() => void handleMoveConfirm()}
      />

      {repeatOpen && repeatBatch && (
        <RepeatBatchModal
          key={repeatBatch.key}
          batch={repeatBatch}
          groupStudents={groupRosterAll}
          studentById={studentById}
          reasons={reasons}
          alreadyAccruedToday={alreadyAccruedToday}
          busy={repeatBusy}
          onClose={() => setRepeatOpen(false)}
          onConfirm={(students) => void handleRepeatConfirm(students)}
          onLoadToRoster={(ids) => {
            setSelectedIds(new Set(ids));
            setRepeatOpen(false);
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Удалить группу «${deleteTarget}»?`}
          body="Ученики останутся в базе, но станут «без группы». История операций сохранится."
          confirmLabel="Удалить"
          danger
          busy={deleteBusy}
          onConfirm={() => void handleDeleteConfirm()}
          onCancel={() => !deleteBusy && setDeleteTarget(null)}
        />
      )}

      {ungroupTarget && (
        <ConfirmDialog
          title="Убрать из группы?"
          body={`«${ungroupTarget.fullName}» станет «без группы» (сейчас: ${ungroupTarget.from}). Баланс и история сохранятся.`}
          confirmLabel="Убрать"
          busy={ungroupBusy}
          onConfirm={() => void handleUngroupConfirm()}
          onCancel={() => !ungroupBusy && setUngroupTarget(null)}
        />
      )}

      {/* Печатный лист — сиблинг .print-hide, чтобы @media print отобразил .print-only */}
      {printGroup && (
        <GroupPrintSheet
          groupName={printGroup}
          schedule={
            printGroupInfo
              ? [printGroupInfo.weekday, printGroupInfo.time].filter(Boolean).join(' ')
              : undefined
          }
          students={printStudents}
        />
      )}
    </div>
  );
}
