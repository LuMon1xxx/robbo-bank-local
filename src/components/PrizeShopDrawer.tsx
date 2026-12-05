import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Plus, Search, ShoppingBag, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { pickDefaultShopReason } from '../domain/derived';
import { cn, uid } from '../domain/utils';
import { mapBusinessError, parseAmountText, validateOperationForm } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { ReasonTemplate, Student } from '../types';
import { CoinBalance } from './RobboCoin';
import { Avatar } from './ui/avatar';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Dialog,
  DialogDescription,
  DialogDrawerContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';

export interface PrizeShopDrawerProps {
  open: boolean;
  onClose: () => void;
  activeGroupName?: string;
  authorName?: string;
}

interface SessionItem {
  opId: string;
  studentId: string;
  studentName: string;
  reasonLabel: string;
  amount: number;
}

interface LastConfirmation {
  opId: string;
  amount: number;
  balanceAfter: number;
  reasonLabel: string;
}

const SHOP_DENOMINATIONS = [10, 20, 30, 50, 100] as const;

function isPenaltyLabel(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return (
    norm === 'штраф' ||
    norm === 'нарушение' ||
    norm.startsWith('штраф ') ||
    norm.startsWith('нарушение ')
  );
}

function formatShortStudentName(student: Student): string {
  const last = student.last_name.trim();
  const first = student.first_name.trim();
  if (last && first) return `${last} ${first[0]}.`;
  const parts = student.full_name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]} ${parts[1][0]}.`;
  return student.full_name;
}

function sortShopReasons(reasons: ReasonTemplate[]): ReasonTemplate[] {
  const rank = (r: ReasonTemplate): number => {
    if (r.kind === 'write_off' && !isPenaltyLabel(r.label)) {
      return r.is_quick ? 0 : 1;
    }
    if (r.kind === 'any') return 2;
    return 3;
  };
  return [...reasons].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
}

function PrizeShopBody({
  onClose,
  activeGroupName,
  authorName = 'Учитель',
}: Omit<PrizeShopDrawerProps, 'open'>) {
  const { students, operations, reasons } = useAppState();
  const actions = useAppActions();

  const [search, setSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [selectedReasonId, setSelectedReasonId] = useState<number | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [comment, setComment] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [newPrizeOpen, setNewPrizeOpen] = useState(false);
  const [newPrizeLabel, setNewPrizeLabel] = useState('');
  const [newPrizeAmount, setNewPrizeAmount] = useState('');
  const [newPrizeError, setNewPrizeError] = useState<string | null>(null);
  const [creatingPrize, setCreatingPrize] = useState(false);

  const [sessionItems, setSessionItems] = useState<SessionItem[]>([]);
  const [lastConfirmation, setLastConfirmation] = useState<LastConfirmation | null>(null);
  const [undoBusyIds, setUndoBusyIds] = useState<Set<string>>(() => new Set());
  const [pulseState, setPulseState] = useState<{ key: number; tone: 'accrual' | 'debit' | null }>({
    key: 0,
    tone: null,
  });

  const [focusRequest, setFocusRequest] = useState<{ target: 'search' | 'amount'; n: number }>({
    target: 'search',
    n: 0,
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const newPrizeLabelRef = useRef<HTMLInputElement>(null);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.status === 'active')
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru')),
    [students],
  );

  const groupChipStudents = useMemo(() => {
    if (activeGroupName === '__UNGROUPED__' || activeGroupName === '__NONE__') {
      return activeStudents.filter((s) => s.group_name === '');
    }
    if (activeGroupName && activeGroupName !== '__ALL__') {
      const matched = activeStudents.filter((s) => s.group_name === activeGroupName);
      if (matched.length > 0) return matched;
    }
    return activeStudents;
  }, [activeStudents, activeGroupName]);

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return activeStudents.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) || (s.group_name || '').toLowerCase().includes(q),
    );
  }, [activeStudents, search]);

  const selectedStudent = useMemo(
    () => (selectedStudentId ? (activeStudents.find((s) => s.id === selectedStudentId) ?? null) : null),
    [activeStudents, selectedStudentId],
  );

  const shopReasons = useMemo(() => {
    const compatible = reasons.filter(
      (r) => r.is_active && (r.kind === 'write_off' || r.kind === 'any'),
    );
    return sortShopReasons(compatible);
  }, [reasons]);

  const defaultReason = useMemo(() => pickDefaultShopReason(reasons), [reasons]);

  const selectedReason = useMemo(() => {
    if (selectedReasonId != null) {
      const found = shopReasons.find((r) => r.id === selectedReasonId);
      if (found) return found;
    }
    if (defaultReason) {
      const foundDefault = shopReasons.find((r) => r.id === defaultReason.id);
      if (foundDefault) return foundDefault;
    }
    return shopReasons[0] ?? null;
  }, [shopReasons, selectedReasonId, defaultReason]);

  const hasCustomPrizes = useMemo(
    () => shopReasons.some((r) => r.kind === 'write_off' && !isPenaltyLabel(r.label)),
    [shopReasons],
  );

  const reversedOpIds = useMemo(() => {
    const set = new Set<string>();
    for (const op of operations) {
      if (op.correction_of_id) set.add(op.correction_of_id);
    }
    return set;
  }, [operations]);

  const trimmedCustom = customAmount.trim();
  const parsedCustom = trimmedCustom === '' ? null : parseAmountText(trimmedCustom);
  const customInvalid = trimmedCustom !== '' && parsedCustom == null;
  const effectiveAmount = customInvalid
    ? null
    : (parsedCustom ?? selectedReason?.default_amount ?? null);

  const canWriteOff = selectedStudent != null && selectedStudent.balance > 0;
  const deficit =
    selectedStudent != null && effectiveAmount != null && effectiveAmount > selectedStudent.balance
      ? effectiveAmount - selectedStudent.balance
      : 0;
  const insufficientBalance =
    selectedStudent != null && (!canWriteOff || deficit > 0);

  useEffect(() => {
    if (newPrizeOpen) newPrizeLabelRef.current?.focus();
  }, [newPrizeOpen]);

  // Фокус переносится в эффекте сразу после коммита (элементы уже смонтированы/размонтированы),
  // поэтому Radix FocusScope не успевает вернуть фокус на контейнер дровера.
  useEffect(() => {
    if (focusRequest.n === 0) return;
    const el = focusRequest.target === 'amount' ? amountInputRef.current : searchInputRef.current;
    el?.focus();
    if (el && document.activeElement !== el) {
      const t = window.setTimeout(() => el.focus(), 0);
      return () => window.clearTimeout(t);
    }
  }, [focusRequest]);

  function selectStudent(st: Student) {
    setSelectedStudentId(st.id);
    setSearch('');
    setCustomAmount('');
    setAmountError(null);
    setInlineError(null);
    setLastConfirmation(null);
    setFocusRequest((p) => ({ target: 'amount', n: p.n + 1 }));
  }

  function clearStudentAndFocusSearch() {
    setSelectedStudentId(null);
    setLastConfirmation(null);
    setCustomAmount('');
    setComment('');
    setAmountError(null);
    setInlineError(null);
    setFocusRequest((p) => ({ target: 'search', n: p.n + 1 }));
  }

  function handleAmountChange(next: string) {
    setCustomAmount(next);
    setInlineError(null);
    const t = next.trim();
    if (t === '') {
      setAmountError(null);
      return;
    }
    const errs = validateOperationForm({
      amountText: t,
      reasonId: selectedReason ? String(selectedReason.id) : '1',
      comment,
    });
    setAmountError(errs.amount ?? null);
  }

  async function handleCreatePrize() {
    if (creatingPrize) return;
    const label = newPrizeLabel.trim();
    if (!label) {
      setNewPrizeError('Укажите название приза');
      return;
    }
    if (label.length > 40) {
      setNewPrizeError('Название — не более 40 символов');
      return;
    }
    const price = parseAmountText(newPrizeAmount);
    if (price == null) {
      setNewPrizeError('Цена — целое от 1 до 100 000');
      return;
    }
    setCreatingPrize(true);
    setNewPrizeError(null);
    try {
      const created = await actions.createReason({
        label,
        kind: 'write_off',
        default_amount: price,
        is_quick: true,
      });
      setSelectedReasonId(created.id);
      setCustomAmount('');
      setAmountError(null);
      setNewPrizeLabel('');
      setNewPrizeAmount('');
      setNewPrizeOpen(false);
      toast.success(`Приз «${created.label}» добавлен`);
    } catch (e) {
      setNewPrizeError(mapBusinessError(e));
    } finally {
      setCreatingPrize(false);
    }
  }

  async function handleSubmit() {
    if (submitting || !selectedStudent) return;
    if (!selectedReason) {
      setInlineError('Нет доступных призов или причин списания');
      return;
    }
    if (customInvalid || effectiveAmount == null) {
      const errs = validateOperationForm({
        amountText: trimmedCustom,
        reasonId: String(selectedReason.id),
        comment,
      });
      setAmountError(errs.amount ?? 'Укажите корректную сумму');
      return;
    }
    if (selectedStudent.balance <= 0 || effectiveAmount > selectedStudent.balance) {
      setInlineError(
        `Не хватает ${Math.max(0, effectiveAmount - selectedStudent.balance)} RC (нужно ${effectiveAmount}, есть ${selectedStudent.balance})`,
      );
      return;
    }

    setSubmitting(true);
    setInlineError(null);
    try {
      const res = await actions.addOperation({
        student_id: selectedStudent.id,
        op_type: 'write_off',
        amount: effectiveAmount,
        reason_id: selectedReason.id,
        comment: comment.trim(),
        author_name: authorName,
        idempotency_key: uid('shop'),
      });
      setSessionItems((prev) => [
        {
          opId: res.operation.id,
          studentId: selectedStudent.id,
          studentName: selectedStudent.full_name,
          reasonLabel: selectedReason.label,
          amount: effectiveAmount,
        },
        ...prev,
      ]);
      setLastConfirmation({
        opId: res.operation.id,
        amount: effectiveAmount,
        balanceAfter: res.student.balance,
        reasonLabel: selectedReason.label,
      });
      setCustomAmount('');
      setComment('');
      setAmountError(null);
      setPulseState((p) => ({ key: p.key + 1, tone: 'debit' }));
    } catch (e) {
      setInlineError(mapBusinessError(e));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUndoOp(opId: string) {
    if (undoBusyIds.has(opId) || reversedOpIds.has(opId)) return;
    setUndoBusyIds((prev) => new Set(prev).add(opId));
    try {
      const res = await actions.reverseOperation(opId, authorName);
      if (res) {
        toast.success('Выдача отменена, монеты возвращены');
        setPulseState((p) => ({ key: p.key + 1, tone: 'accrual' }));
      }
      setLastConfirmation((prev) => (prev && prev.opId === opId ? null : prev));
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setUndoBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(opId);
        return next;
      });
    }
  }

  const activeSessionItems = sessionItems.filter((item) => !reversedOpIds.has(item.opId));
  const sessionTotal = activeSessionItems.reduce((acc, item) => acc + item.amount, 0);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogDrawerContent
        maxWidth={520}
        overlayClassName="z-40"
        className="z-40 w-full max-w-[520px] overflow-hidden"
        data-testid="prize-shop-drawer"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          searchInputRef.current?.focus();
        }}
      >
        {/* Crimson-and-gold receipt top accent */}
        <div
          aria-hidden="true"
          className="h-1.5 w-full shrink-0 bg-gradient-to-r from-[#C92A2A] via-[#F5B82E] to-[#C92A2A]"
        />

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-5">
          <DialogHeader className="mb-3 shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-m)] border border-[#F3AEAE] bg-[#FDECEC] text-[#9B1C1C] dark:border-red-400/40 dark:bg-red-500/15 dark:text-red-300">
                <ShoppingBag className="size-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <DialogTitle className="leading-tight">Касса · Магазин призов</DialogTitle>
                <DialogDescription className="text-xs">
                  Быстрая выдача призов и списание монет по одному или потоком
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {/* Student picker */}
          <div className="shrink-0 space-y-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--color-muted-fg)]"
                aria-hidden="true"
              />
              <Input
                ref={searchInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Найти ученика по имени или группе…"
                aria-label="Поиск ученика в кассе"
                data-testid="shop-student-search"
                className="h-9 pl-9 pr-8 text-sm"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Очистить поиск"
                  className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-1 text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {search.trim() === '' ? (
              <div
                data-testid="shop-group-chips"
                className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1"
              >
                {groupChipStudents.length === 0 ? (
                  <span className="text-xs text-[var(--color-muted-fg)]">
                    Нет активных учеников
                  </span>
                ) : (
                  groupChipStudents.map((st) => {
                    const isSelected = st.id === selectedStudent?.id;
                    const muted = st.balance <= 0;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => selectStudent(st)}
                        data-testid={`shop-student-chip-${st.id}`}
                        className={cn(
                          'money-num inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors',
                          isSelected
                            ? 'border-[#C92A2A] bg-[#FDECEC] font-semibold text-[#9B1C1C] dark:border-red-400 dark:bg-red-500/20 dark:text-red-200'
                            : 'border-[var(--color-border-color)] bg-[var(--color-card-bg)] text-[var(--color-fg)] hover:border-[var(--color-gold-border)] hover:bg-[var(--color-gold-surface)]',
                          muted && !isSelected && 'opacity-55',
                        )}
                      >
                        <span>{formatShortStudentName(st)}</span>
                        <span className="text-[var(--color-muted-fg)]">·</span>
                        <span
                          className={cn(
                            'font-semibold',
                            muted
                              ? 'text-[#9B1C1C] dark:text-red-300'
                              : 'text-[var(--color-gold-text)]',
                          )}
                        >
                          {st.balance}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div
                data-testid="shop-search-results"
                className="max-h-36 overflow-y-auto rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-bg)] p-1"
              >
                {searchMatches.length === 0 ? (
                  <p className="px-2.5 py-2 text-xs text-[var(--color-muted-fg)]">
                    Ученики не найдены
                  </p>
                ) : (
                  searchMatches.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => selectStudent(st)}
                      data-testid={`shop-search-item-${st.id}`}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left text-sm hover:bg-[var(--color-muted)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar name={st.full_name} className="size-6 text-[10px]" />
                        <span className="truncate font-medium">{st.full_name}</span>
                        <span className="shrink-0 text-xs text-[var(--color-muted-fg)]">
                          {st.group_name || 'без группы'}
                        </span>
                      </span>
                      <CoinBalance amount={st.balance} size="sm" />
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Main cashbox area */}
          <div
            className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && selectedStudent) {
                const target = e.target as HTMLElement | null;
                if (!target || target.closest('[data-shop-new-prize-form="true"]')) return;
                if (target.tagName === 'INPUT' || target.getAttribute('role') === 'radio') {
                  e.preventDefault();
                  void handleSubmit();
                }
              }
            }}
          >
            {!selectedStudent ? (
              <div className="rounded-[var(--radius-l)] border border-dashed border-[var(--color-gold-border)] bg-[var(--color-gold-surface)]/45 p-5 text-center">
                <p className="text-sm font-semibold text-[var(--color-fg)]">
                  Выберите ученика сверху
                </p>
                <p className="mt-1 text-xs text-[var(--color-muted-fg)]">
                  Нажмите на чип группы или найдите любого ученика клуба через поиск — после выбора
                  курсор сразу перейдёт в сумму.
                </p>
              </div>
            ) : (
              <>
                {/* Giant balance hero */}
                <div
                  className={cn(
                    'rounded-[var(--radius-l)] border p-3.5 transition-colors',
                    selectedStudent.balance <= 0
                      ? 'border-[#F3AEAE] bg-[#FDECEC] dark:border-red-400/40 dark:bg-red-500/15'
                      : 'border-[var(--color-gold-border)] bg-[var(--color-gold-surface)]',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={selectedStudent.full_name} className="size-9 text-xs" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[var(--color-fg)]">
                          {selectedStudent.full_name}
                        </div>
                        <div className="text-xs text-[var(--color-muted-fg)]">
                          {selectedStudent.group_name || 'без группы'}
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={clearStudentAndFocusSearch}
                    >
                      Сменить
                    </Button>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
                    <CoinBalance
                      amount={selectedStudent.balance}
                      size="lg"
                      showUnit
                      pulseKey={pulseState.key}
                      pulseTone={pulseState.tone}
                      data-testid="shop-student-balance"
                    />
                    {selectedStudent.balance <= 0 && (
                      <span
                        data-testid="shop-zero-balance"
                        className="text-xs font-semibold text-[#9B1C1C] dark:text-red-300"
                      >
                        {selectedStudent.balance < 0
                          ? `Долг (${selectedStudent.balance} RC) — списание недоступно`
                          : '0 RC — списание недоступно'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Confirmation strip for continuous queue */}
                {lastConfirmation && (
                  <div
                    data-testid="shop-confirmation"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-m)] border border-[#86D4B6] bg-[#E3F6EE] px-3 py-2 text-xs text-[#07593C] dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-200"
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                      <span className="money-num">
                        ✓ Выдано −{lastConfirmation.amount} RC · Осталось{' '}
                        {lastConfirmation.balanceAfter} RC
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="shop-undo-last"
                        disabled={
                          undoBusyIds.has(lastConfirmation.opId) ||
                          reversedOpIds.has(lastConfirmation.opId)
                        }
                        onClick={() => void handleUndoOp(lastConfirmation.opId)}
                      >
                        Отменить
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="accrual"
                        data-testid="shop-next-student"
                        onClick={clearStudentAndFocusSearch}
                      >
                        Следующий ученик →
                      </Button>
                    </span>
                  </div>
                )}

                {/* Prizes & inline new prize */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--color-muted-fg)]">
                      Приз или причина списания
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      data-testid="shop-new-prize-toggle"
                      onClick={() => {
                        setNewPrizeOpen((v) => !v);
                        setNewPrizeError(null);
                      }}
                    >
                      <Plus className="size-3" aria-hidden="true" />
                      Новый приз
                    </Button>
                  </div>

                  {!hasCustomPrizes && (
                    <p
                      data-testid="shop-no-prizes-hint"
                      className="rounded-[var(--radius-s)] border border-dashed border-[var(--color-border-color)] bg-[var(--color-bg)] px-2.5 py-1.5 text-xs text-[var(--color-muted-fg)]"
                    >
                      Создайте призы (напр. Брелок · 50 RC) кнопкой «+ Новый приз» или используйте
                      «Прочее»
                    </p>
                  )}

                  {newPrizeOpen && (
                    <div
                      data-shop-new-prize-form="true"
                      className="space-y-1.5 rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-bg)] p-2.5"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleCreatePrize();
                        }
                      }}
                    >
                      <div className="grid grid-cols-[1fr_92px_auto] items-center gap-1.5">
                        <Input
                          ref={newPrizeLabelRef}
                          value={newPrizeLabel}
                          onChange={(e) => {
                            setNewPrizeLabel(e.target.value);
                            setNewPrizeError(null);
                          }}
                          placeholder="Название (напр. Брелок)"
                          aria-label="Название нового приза"
                          data-testid="shop-new-prize-label"
                          maxLength={40}
                          className="h-8 text-xs"
                        />
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={100000}
                          value={newPrizeAmount}
                          onChange={(e) => {
                            setNewPrizeAmount(e.target.value);
                            setNewPrizeError(null);
                          }}
                          placeholder="Цена RC"
                          aria-label="Цена нового приза в RC"
                          data-testid="shop-new-prize-amount"
                          className="money-num h-8 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="debit"
                          disabled={creatingPrize}
                          data-testid="shop-new-prize-submit"
                          onClick={() => void handleCreatePrize()}
                        >
                          Добавить
                        </Button>
                      </div>
                      {newPrizeError && (
                        <p className="text-xs text-[#9B1C1C] dark:text-red-300">{newPrizeError}</p>
                      )}
                    </div>
                  )}

                  {shopReasons.length === 0 ? (
                    <p className="text-xs text-[var(--color-muted-fg)]">
                      Нет активных причин списания — создайте приз выше.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Приз">
                      {shopReasons.map((r) => {
                        const isSelected = selectedReason?.id === r.id;
                        const lacking = Math.max(0, r.default_amount - selectedStudent.balance);
                        const notEnough = lacking > 0;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            data-testid={`shop-reason-${r.id}`}
                            onClick={() => {
                              setSelectedReasonId(r.id);
                              setCustomAmount('');
                              setAmountError(null);
                              setInlineError(null);
                            }}
                            className={cn(
                              'flex cursor-pointer flex-col items-start rounded-[var(--radius-m)] border px-2.5 py-2 text-left transition-colors',
                              isSelected
                                ? 'border-[#C92A2A] bg-[#FDECEC] text-[#9B1C1C] dark:border-red-400 dark:bg-red-500/20 dark:text-red-200'
                                : 'border-[var(--color-border-color)] bg-[var(--color-card-bg)] text-[var(--color-fg)] hover:bg-[var(--color-muted)]',
                              notEnough && !isSelected && 'border-dashed opacity-60',
                              notEnough && isSelected && 'opacity-85',
                            )}
                          >
                            <div className="flex w-full items-center justify-between gap-1.5 text-xs font-semibold">
                              <span className="truncate">{r.label}</span>
                              <span className="money-num shrink-0">−{r.default_amount} RC</span>
                            </div>
                            {notEnough && (
                              <span className="money-num mt-0.5 text-[11px] font-medium text-[#9B1C1C] dark:text-red-300">
                                не хватает {lacking} RC
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Amount + quick denominations + comment */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="shop-amount-input"
                      className="shrink-0 text-xs font-semibold text-[var(--color-muted-fg)]"
                    >
                      Сумма
                    </label>
                    <Input
                      ref={amountInputRef}
                      id="shop-amount-input"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={100000}
                      step={1}
                      value={customAmount}
                      onChange={(e) => handleAmountChange(e.target.value)}
                      placeholder={
                        selectedReason ? `${selectedReason.default_amount}` : 'Сумма RC'
                      }
                      aria-label="Сумма списания"
                      aria-invalid={customInvalid || Boolean(amountError)}
                      data-testid="shop-amount"
                      className="money-num h-9 flex-1 font-semibold"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {SHOP_DENOMINATIONS.map((val) => {
                      const activeDenom = customAmount.trim() === String(val);
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => handleAmountChange(String(val))}
                          className={cn(
                            'money-num cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
                            activeDenom
                              ? 'border-[#C92A2A] bg-[#C92A2A] text-white'
                              : 'border-[var(--color-border-color)] bg-[var(--color-bg)] text-[var(--color-fg)] hover:bg-[var(--color-muted)]',
                          )}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>

                  {amountError && (
                    <p className="text-xs text-[#9B1C1C] dark:text-red-300">{amountError}</p>
                  )}

                  <Input
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Комментарий к выдаче (необязательно)"
                    aria-label="Комментарий к выдаче приза"
                    data-testid="shop-comment"
                    className="h-8 text-xs"
                  />
                </div>

                {/* Live forecast */}
                <div
                  data-testid="shop-forecast"
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-m)] border px-3 py-2 text-xs font-semibold',
                    insufficientBalance
                      ? 'border-[#F3AEAE] bg-[#FDECEC] text-[#9B1C1C] dark:border-red-400/40 dark:bg-red-500/15 dark:text-red-300'
                      : 'border-[var(--color-gold-border)] bg-[var(--color-gold-surface)] text-[var(--color-gold-text)]',
                  )}
                >
                  {effectiveAmount == null ? (
                    <span>Укажите сумму</span>
                  ) : selectedStudent.balance <= 0 ? (
                    <span>
                      Недостаточно средств (баланс {selectedStudent.balance} RC)
                    </span>
                  ) : deficit > 0 ? (
                    <span className="money-num">
                      Не хватает {deficit} RC (нужно {effectiveAmount}, есть{' '}
                      {selectedStudent.balance})
                    </span>
                  ) : (
                    <>
                      <span>После выдачи</span>
                      <span className="money-num">
                        {selectedStudent.balance} → {selectedStudent.balance - effectiveAmount} RC ✓
                      </span>
                    </>
                  )}
                </div>

                <Button
                  type="button"
                  variant="debit"
                  className="w-full"
                  data-testid="shop-submit"
                  disabled={
                    submitting ||
                    !selectedReason ||
                    customInvalid ||
                    effectiveAmount == null ||
                    insufficientBalance
                  }
                  onClick={() => void handleSubmit()}
                >
                  {submitting
                    ? 'Списание…'
                    : effectiveAmount != null
                      ? `− Выдать и списать ${effectiveAmount} RC`
                      : '− Выдать и списать'}
                </Button>

                {inlineError && (
                  <p className="rounded-[var(--radius-m)] bg-[#FDECEC] px-3 py-2 text-xs text-[#9B1C1C] dark:bg-red-500/15 dark:text-red-300">
                    {inlineError}
                  </p>
                )}
              </>
            )}
          </div>

          {/* Bottom session tape */}
          <div
            data-testid="shop-session-tape"
            className="mt-3 shrink-0 border-t border-[var(--color-border-color)] pt-2.5"
          >
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-[var(--color-muted-fg)]">
              <span className="money-num">
                Выдано в этой сессии ({activeSessionItems.length}) · −{sessionTotal} RC
              </span>
            </div>

            {sessionItems.length === 0 ? (
              <p className="py-1 text-xs text-[var(--color-muted-fg)]">
                Пока нет выдач в этой сессии
              </p>
            ) : (
              <ul className="m-0 max-h-[130px] list-none space-y-1 overflow-y-auto p-0">
                {sessionItems.map((item) => {
                  const isUndone = reversedOpIds.has(item.opId);
                  const busy = undoBusyIds.has(item.opId);
                  return (
                    <li
                      key={item.opId}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-s)] border border-[var(--color-border-color)] bg-[var(--color-bg)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium text-[var(--color-fg)]">
                          {item.studentName}
                        </span>
                        <span className="text-[var(--color-muted-fg)]"> · {item.reasonLabel}</span>
                      </span>
                      <span
                        className={cn(
                          'money-num shrink-0 font-semibold',
                          isUndone
                            ? 'text-[var(--color-muted-fg)] line-through'
                            : 'text-[#9B1C1C] dark:text-red-300',
                        )}
                      >
                        −{item.amount} RC
                      </span>
                      {isUndone ? (
                        <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                          Отменено
                        </Badge>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={busy}
                          data-testid={`shop-session-undo-${item.opId}`}
                          onClick={() => void handleUndoOp(item.opId)}
                        >
                          <Undo2 className="size-3" aria-hidden="true" />
                          Отменить
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </DialogDrawerContent>
    </Dialog>
  );
}

export function PrizeShopDrawer({
  open,
  onClose,
  activeGroupName,
  authorName = 'Учитель',
}: PrizeShopDrawerProps) {
  if (!open) return null;
  return (
    <PrizeShopBody
      onClose={onClose}
      activeGroupName={activeGroupName}
      authorName={authorName}
    />
  );
}
