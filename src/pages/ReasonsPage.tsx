import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../domain/utils';
import { mapBusinessError, parseAmountText } from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { ReasonKind, ReasonTemplate } from '../types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Switch } from '../components/ui/switch';

type KindFilter = 'all' | ReasonKind;

const KIND_LABEL: Record<ReasonKind, string> = {
  accrual: 'Начисление',
  write_off: 'Списание',
  any: 'Любая',
};

const KIND_OPTIONS: { value: ReasonKind; label: string }[] = [
  { value: 'accrual', label: KIND_LABEL.accrual },
  { value: 'write_off', label: KIND_LABEL.write_off },
  { value: 'any', label: KIND_LABEL.any },
];

const FILTER_PILLS: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'accrual', label: 'Начисления +' },
  { value: 'write_off', label: 'Списания и призы −' },
  { value: 'any', label: 'Любая' },
];

export function ReasonsPage() {
  const { reasons, operations } = useAppState();
  const actions = useAppActions();

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');

  const [newLabel, setNewLabel] = useState('');
  const [newKind, setNewKind] = useState<ReasonKind>('accrual');
  const [newAmount, setNewAmount] = useState('');
  const [newQuick, setNewQuick] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editKind, setEditKind] = useState<ReasonKind>('accrual');
  const [editAmount, setEditAmount] = useState('');
  const [editQuick, setEditQuick] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ReasonTemplate | null>(null);

  const opsCountByReason = useMemo(() => {
    const m = new Map<number, number>();
    for (const op of operations) {
      if (op.reason_id != null) {
        m.set(op.reason_id, (m.get(op.reason_id) ?? 0) + 1);
      }
    }
    return m;
  }, [operations]);

  const quickAccrualChips = useMemo(
    () => reasons.filter((r) => r.is_active && r.is_quick && (r.kind === 'accrual' || r.kind === 'any')),
    [reasons],
  );

  const quickDebitChips = useMemo(
    () => reasons.filter((r) => r.is_active && r.is_quick && (r.kind === 'write_off' || r.kind === 'any')),
    [reasons],
  );

  const filteredReasons = useMemo(
    () => (kindFilter === 'all' ? reasons : reasons.filter((r) => r.kind === kindFilter)),
    [reasons, kindFilter],
  );

  const countByKind = useMemo(() => {
    const counts: Record<KindFilter, number> = {
      all: reasons.length,
      accrual: 0,
      write_off: 0,
      any: 0,
    };
    for (const r of reasons) counts[r.kind] += 1;
    return counts;
  }, [reasons]);

  async function handleAdd() {
    if (busy) return;
    const label = newLabel.trim();
    if (!label) {
      setError('Укажите название причины');
      return;
    }
    const amount = parseAmountText(newAmount.trim());
    if (amount == null) {
      setError('Сумма по умолчанию — целое число от 1 до 100 000');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await actions.createReason({
        label,
        kind: newKind,
        default_amount: amount,
        is_quick: newQuick,
      });
      setNewLabel('');
      setNewAmount('');
      setNewQuick(false);
      toast.success(`Причина «${created.label}» добавлена`);
    } catch (e) {
      setError(mapBusinessError(e));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(r: ReasonTemplate) {
    setEditingId(r.id);
    setEditLabel(r.label);
    setEditKind(r.kind);
    setEditAmount(String(r.default_amount));
    setEditQuick(r.is_quick);
    setError(null);
  }

  async function handleSaveEdit() {
    if (editingId == null || busy) return;
    const label = editLabel.trim();
    if (!label) {
      setError('Укажите название причины');
      return;
    }
    const amount = parseAmountText(editAmount.trim());
    if (amount == null) {
      setError('Сумма по умолчанию — целое число от 1 до 100 000');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await actions.updateReason(editingId, {
        label,
        kind: editKind,
        default_amount: amount,
        is_quick: editQuick,
      });
      setEditingId(null);
      toast.success(`Причина «${updated.label}» сохранена`);
    } catch (e) {
      setError(mapBusinessError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(r: ReasonTemplate, next: boolean) {
    setError(null);
    try {
      await actions.setReasonActive(r.id, next);
      toast.success(next ? `«${r.label}» снова в диалогах` : `«${r.label}» скрыта из диалогов`);
    } catch (e) {
      setError(mapBusinessError(e));
    }
  }

  async function handleToggleQuick(r: ReasonTemplate, next: boolean) {
    setError(null);
    try {
      await actions.setReasonQuick(r.id, next);
      toast.success(
        next ? `«${r.label}» добавлена в быстрые кнопки` : `«${r.label}» убрана из быстрых кнопок`,
      );
    } catch (e) {
      setError(mapBusinessError(e));
    }
  }

  function handleDeleteClick(r: ReasonTemplate, usedCount: number) {
    if (usedCount > 0) {
      setError(
        `«${r.label}» используется в операциях (${usedCount}). Удалить нельзя — выключите тумблером «Активна».`,
      );
      return;
    }
    setError(null);
    setDeleteTarget(r);
  }

  async function confirmDelete() {
    if (!deleteTarget || busy) return;
    const r = deleteTarget;
    setBusy(true);
    setError(null);
    try {
      await actions.deleteReason(r.id);
      if (editingId === r.id) setEditingId(null);
      setDeleteTarget(null);
      toast.success(`Причина «${r.label}» удалена`);
    } catch (e) {
      setDeleteTarget(null);
      const count = opsCountByReason.get(r.id) ?? 0;
      if (count > 0) {
        setError(
          `«${r.label}» используется в операциях (${count}). Удалить нельзя — выключите тумблером «Активна».`,
        );
      } else {
        setError(mapBusinessError(e));
      }
    } finally {
      setBusy(false);
    }
  }

  function onNewKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleAdd();
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-5xl space-y-4 pb-8">
        {error && (
          <p
            role="alert"
            data-testid="reasons-error"
            className="rounded-[var(--radius-m)] border border-[var(--color-danger-fill)]/30 bg-[var(--color-danger-light)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
          >
            {error}
          </p>
        )}

        {/* Card 1: Live preview */}
        <Card className="p-4" data-testid="reasons-live-preview">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="size-4 text-[var(--color-gold-text)]" aria-hidden="true" />
              <h2 className="font-semibold text-[var(--color-fg)]">Где работают быстрые кнопки</h2>
            </div>
            <span className="text-xs text-[var(--color-muted-fg)]">
              Обновляется в реальном времени от тумблеров «Быстрая» и «Активна»
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-bg)]/60 p-3">
              <div className="mb-2 text-xs font-medium text-[var(--color-muted-fg)]">
                На уроке / В карточке / В массовой панели
              </div>
              {quickAccrualChips.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {quickAccrualChips.map((r) => (
                    <Badge key={r.id} variant="accrual" className="h-6 px-2.5 text-xs">
                      <Zap className="size-3" aria-hidden="true" />
                      {r.label}{' '}
                      <span className="money-num font-semibold">+{r.default_amount}</span>
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--color-muted-fg)]">
                  Нет активных быстрых начислений — включите «Быстрая» у нужной причины.
                </p>
              )}
            </div>

            <div className="rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-bg)]/60 p-3">
              <div className="mb-2 text-xs font-medium text-[var(--color-muted-fg)]">
                В Кассе призов / В массовом списании
              </div>
              {quickDebitChips.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {quickDebitChips.map((r) => (
                    <Badge key={r.id} variant="debit" className="h-6 px-2.5 text-xs">
                      <Zap className="size-3" aria-hidden="true" />
                      {r.label}{' '}
                      <span className="money-num font-semibold">−{r.default_amount}</span>
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--color-muted-fg)]">
                  Нет активных быстрых списаний или призов.
                </p>
              )}
            </div>
          </div>
        </Card>

        {/* Card 2: 1-line Create form */}
        <Card className="p-4">
          <h2 className="mb-3 font-semibold text-[var(--color-fg)]">Новая причина или приз</h2>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[1fr_150px_104px_auto_auto] md:items-end">
            <div>
              <Label htmlFor="reason-new-label" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
                Название
              </Label>
              <Input
                id="reason-new-label"
                value={newLabel}
                onChange={(e) => {
                  setNewLabel(e.target.value);
                  setError(null);
                }}
                onKeyDown={onNewKeyDown}
                placeholder="Например: Брелок или Хакатон"
                maxLength={40}
                data-testid="reason-new-label"
              />
            </div>

            <div>
              <Label className="mb-1 block text-xs text-[var(--color-muted-fg)]">Вид операции</Label>
              <Select
                value={newKind}
                onValueChange={(v) => setNewKind(v as ReasonKind)}
                options={KIND_OPTIONS}
                data-testid="reason-new-kind"
              />
            </div>

            <div>
              <Label htmlFor="reason-new-amount" className="mb-1 block text-xs text-[var(--color-muted-fg)]">
                Сумма RC
              </Label>
              <Input
                id="reason-new-amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={100000}
                step={1}
                value={newAmount}
                onChange={(e) => {
                  setNewAmount(e.target.value);
                  setError(null);
                }}
                onKeyDown={onNewKeyDown}
                placeholder="25"
                className="money-num"
                data-testid="reason-new-amount"
              />
            </div>

            <div className="flex h-10 items-center gap-2 rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-2.5">
              <Switch
                checked={newQuick}
                onChange={setNewQuick}
                testId="reason-new-quick"
                label="Показывать как быструю кнопку"
              />
              <span className="text-xs font-medium whitespace-nowrap text-[var(--color-fg)]">
                Быстрая кнопка
              </span>
            </div>

            <Button
              type="button"
              onClick={() => void handleAdd()}
              disabled={busy}
              className="whitespace-nowrap"
              data-testid="reason-add"
            >
              <Plus className="size-4" aria-hidden="true" />
              Добавить
            </Button>
          </div>
        </Card>

        {/* Card 3: Catalog with filter pills */}
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-[var(--color-fg)]">
              Каталог причин ({filteredReasons.length})
            </h2>
            <div
              className="inline-flex flex-wrap rounded-[var(--radius-m)] bg-[var(--color-muted)] p-1"
              role="group"
              aria-label="Фильтр по виду причин"
            >
              {FILTER_PILLS.map((pill) => {
                const active = kindFilter === pill.value;
                return (
                  <button
                    key={pill.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setKindFilter(pill.value)}
                    data-testid={`reasons-filter-${pill.value}`}
                    className={cn(
                      'cursor-pointer rounded-[var(--radius-s)] px-2.5 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'bg-[var(--color-card-bg)] text-[var(--color-fg)] shadow-xs'
                        : 'text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]',
                    )}
                  >
                    {pill.label}{' '}
                    <span className="money-num opacity-70">({countByKind[pill.value]})</span>
                  </button>
                );
              })}
            </div>
          </div>

          <ul className="space-y-2">
            {filteredReasons.map((r) => {
              const usedCount = opsCountByReason.get(r.id) ?? 0;
              const editing = editingId === r.id;
              const kindBadgeVariant =
                r.kind === 'accrual' ? 'accrual' : r.kind === 'write_off' ? 'debit' : 'secondary';
              const signedAmount =
                r.kind === 'accrual'
                  ? `+${r.default_amount} RC`
                  : r.kind === 'write_off'
                    ? `−${r.default_amount} RC`
                    : `${r.default_amount} RC`;

              return (
                <li
                  key={r.id}
                  data-testid={`reason-row-${r.id}`}
                  className={cn(
                    'rounded-[var(--radius-m)] border px-3.5 py-2.5 transition-colors',
                    r.is_active
                      ? 'border-[var(--color-border-color)]'
                      : 'border-dashed border-[var(--color-border-color)] opacity-65',
                  )}
                >
                  {editing ? (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-36 flex-[2]">
                          <Label
                            htmlFor={`reason-edit-label-${r.id}`}
                            className="mb-1 block text-xs text-[var(--color-muted-fg)]"
                          >
                            Название
                          </Label>
                          <Input
                            id={`reason-edit-label-${r.id}`}
                            value={editLabel}
                            onChange={(e) => {
                              setEditLabel(e.target.value);
                              setError(null);
                            }}
                            maxLength={40}
                            data-testid={`reason-edit-label-${r.id}`}
                          />
                        </div>
                        <div className="min-w-32 flex-1">
                          <Label className="mb-1 block text-xs text-[var(--color-muted-fg)]">Вид</Label>
                          <Select
                            value={editKind}
                            onValueChange={(v) => setEditKind(v as ReasonKind)}
                            options={KIND_OPTIONS}
                            disabled={usedCount > 0}
                            data-testid={`reason-edit-kind-${r.id}`}
                          />
                        </div>
                        <div className="w-24">
                          <Label
                            htmlFor={`reason-edit-amount-${r.id}`}
                            className="mb-1 block text-xs text-[var(--color-muted-fg)]"
                          >
                            Сумма RC
                          </Label>
                          <Input
                            id={`reason-edit-amount-${r.id}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={100000}
                            step={1}
                            value={editAmount}
                            onChange={(e) => {
                              setEditAmount(e.target.value);
                              setError(null);
                            }}
                            className="money-num"
                            data-testid={`reason-edit-amount-${r.id}`}
                          />
                        </div>
                        <div className="flex h-10 items-center gap-2 rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-2.5">
                          <Switch
                            checked={editQuick}
                            onChange={setEditQuick}
                            testId={`reason-edit-quick-${r.id}`}
                            label="Быстрая кнопка"
                          />
                          <span className="text-xs text-[var(--color-fg)]">Быстрая</span>
                        </div>
                      </div>
                      {usedCount > 0 && (
                        <p className="text-[11px] text-[var(--color-muted-fg)]">
                          Причина используется в {usedCount} операциях — её тип менять нельзя (можно сменить
                          название, сумму и быструю кнопку).
                        </p>
                      )}
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleSaveEdit()}
                          disabled={busy}
                          data-testid={`reason-save-${r.id}`}
                        >
                          Сохранить
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setEditingId(null)}
                          disabled={busy}
                        >
                          Отмена
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--color-fg)]">{r.label}</span>
                          <Badge variant={kindBadgeVariant}>{KIND_LABEL[r.kind]}</Badge>
                          <span
                            className={cn(
                              'money-num text-xs font-semibold',
                              r.kind === 'accrual'
                                ? 'text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]'
                                : r.kind === 'write_off'
                                  ? 'text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]'
                                  : 'text-[var(--color-muted-fg)]',
                            )}
                          >
                            {signedAmount}
                          </span>
                          {r.is_quick && (
                            <Badge variant="gold" data-testid={`reason-quick-badge-${r.id}`}>
                              <Zap className="mr-0.5 size-3" aria-hidden="true" />
                              Быстрая
                            </Badge>
                          )}
                        </div>
                        {usedCount > 0 && (
                          <span className="mt-0.5 block text-[11px] text-[var(--color-muted-fg)]">
                            в операциях: <span className="money-num">{usedCount}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--color-muted-fg)]">
                          <Switch
                            checked={r.is_quick}
                            onChange={(next) => void handleToggleQuick(r, next)}
                            testId={`reason-quick-${r.id}`}
                            label={`Быстрая кнопка для «${r.label}»`}
                          />
                          <span className="hidden sm:inline">Быстрая</span>
                        </label>

                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--color-muted-fg)]">
                          <Switch
                            checked={r.is_active}
                            onChange={(next) => void handleToggleActive(r, next)}
                            testId={`reason-toggle-${r.id}`}
                            label={`Показывать причину «${r.label}» в диалогах`}
                          />
                          <span className="hidden sm:inline">Активна</span>
                        </label>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="Редактировать"
                          aria-label={`Редактировать причину ${r.label}`}
                          onClick={() => startEdit(r)}
                          data-testid={`reason-edit-${r.id}`}
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title={
                            usedCount > 0
                              ? 'Используется в операциях — выключите тумблером'
                              : 'Удалить'
                          }
                          aria-label={`Удалить причину ${r.label}`}
                          className={usedCount > 0 ? 'opacity-45' : undefined}
                          onClick={() => handleDeleteClick(r, usedCount)}
                          data-testid={`reason-delete-${r.id}`}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <p className="mt-3 text-xs text-[var(--color-muted-fg)]">
            Выключенные причины пропадают из диалогов, но остаются в истории старых операций.
            Используемую в операциях причину удалить нельзя — только выключить тумблером.
          </p>
        </Card>

        {deleteTarget && (
          <ConfirmDialog
            title={`Удалить причину «${deleteTarget.label}»?`}
            body="Причина пропадёт из списка. Если она не используется в операциях — удалится сразу."
            confirmLabel="Удалить"
            danger
            busy={busy}
            onConfirm={() => void confirmDelete()}
            onCancel={() => !busy && setDeleteTarget(null)}
          />
        )}
      </div>
    </div>
  );
}
