import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Select } from '../../ui/select';
import { localRepo } from '../../lib/localRepo';
import { mapBusinessError } from '../../lib/ui-validation';
import { ConfirmDialog } from '../ConfirmDialog';

export function OperationPresetsCard() {
  const [tick, setTick] = useState(0);
  const presets = useMemo(() => {
    void tick;
    return localRepo.listPresets();
  }, [tick]);
  const reasons = useMemo(() => {
    void tick;
    return localRepo.listReasons().filter((r) => r.is_active && (r.kind === 'accrual' || r.kind === 'any'));
  }, [tick]);

  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [reasonId, setReasonId] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editReasonId, setEditReasonId] = useState('');

  function add() {
    const amt = parseInt(amount, 10);
    if (!label.trim() || !reasonId || !Number.isInteger(amt) || amt <= 0) return;
    try {
      localRepo.createPreset({ label: label.trim(), amount: amt, reason_id: Number(reasonId) });
      toast.success('Шаблон добавлен');
      setLabel('');
      setAmount('');
      setReasonId('');
      setTick((t) => t + 1);
    } catch (err) {
      toast.error(mapBusinessError(err instanceof Error ? err.message : 'Ошибка'));
    }
  }

  function startEdit(p: { id: string; label: string; amount: number; reason_id: number | null }) {
    setEditingId(p.id);
    setEditLabel(p.label);
    setEditAmount(String(p.amount));
    setEditReasonId(p.reason_id != null ? String(p.reason_id) : '');
  }

  function cancelEdit() {
    setEditingId(null);
    setEditLabel('');
    setEditAmount('');
    setEditReasonId('');
  }

  function saveEdit() {
    if (!editingId) return;
    const amt = parseInt(editAmount, 10);
    if (!editLabel.trim() || !editReasonId || !Number.isInteger(amt) || amt <= 0) return;
    try {
      localRepo.updatePreset(editingId, { label: editLabel.trim(), amount: amt, reason_id: Number(editReasonId) });
      toast.success('Шаблон обновлён');
      cancelEdit();
      setTick((t) => t + 1);
    } catch (err) {
      toast.error(mapBusinessError(err instanceof Error ? err.message : 'Ошибка'));
    }
  }

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; label: string } | null>(null);

  function confirmRemove() {
    if (!deleteTarget) return;
    const { id, label } = deleteTarget;
    setDeleteTarget(null);
    try {
      localRepo.deletePreset(id);
      toast.success(`Шаблон «${label}» удалён`);
      setTick((t) => t + 1);
    } catch (err) {
      toast.error(mapBusinessError(err instanceof Error ? err.message : 'Ошибка'));
    }
  }

  const canAdd =
    label.trim().length > 0 && reasonId !== '' && Number.isInteger(parseInt(amount, 10)) && parseInt(amount, 10) > 0;
  const canSaveEdit =
    editLabel.trim().length > 0 &&
    editReasonId !== '' &&
    Number.isInteger(parseInt(editAmount, 10)) &&
    parseInt(editAmount, 10) > 0;

  return (
    <section className="rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-5">
      <div className="mb-1 flex items-center gap-2">
        <Zap className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
        <h2 className="font-semibold text-[var(--color-fg)]">Шаблоны операций</h2>
      </div>
      <p className="mb-4 text-xs text-[var(--color-muted-fg)]">
        Свои пресеты в быстром начислении: один клик вместо выбора причины и суммы
      </p>

      {presets.length > 0 && (
        <ul className="mb-4 space-y-1.5" data-testid="presets-list">
          {presets.map((p) => {
            const isEditing = editingId === p.id;
            return (
              <li key={p.id} className="rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-3 py-2">
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="min-w-36 flex-1 space-y-1">
                        <Label htmlFor={`edit-label-${p.id}`} className="text-xs">Название</Label>
                        <Input id={`edit-label-${p.id}`} value={editLabel} onChange={(e) => setEditLabel(e.target.value)} maxLength={40} data-testid={`edit-label-${p.id}`} />
                      </div>
                      <div className="w-24 space-y-1">
                        <Label htmlFor={`edit-amount-${p.id}`} className="text-xs">Монет</Label>
                        <Input id={`edit-amount-${p.id}`} type="number" inputMode="numeric" min={1} value={editAmount} onChange={(e) => setEditAmount(e.target.value)} data-testid={`edit-amount-${p.id}`} />
                      </div>
                      <div className="min-w-40 flex-1 space-y-1">
                        <Label className="text-xs">Причина</Label>
                        <Select value={editReasonId} onChange={(e) => setEditReasonId(e.target.value)} data-testid={`edit-reason-${p.id}`}>
                          <option value="">Причина</option>
                          {reasons.map((r) => (
                            <option key={r.id} value={String(r.id)}>{r.label}</option>
                          ))}
                        </Select>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <Button size="sm" onClick={saveEdit} disabled={!canSaveEdit} data-testid={`edit-save-${p.id}`}>
                        Сохранить
                      </Button>
                      <Button size="sm" variant="ghost" onClick={cancelEdit} data-testid={`edit-cancel-${p.id}`}>
                        Отмена
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-[var(--color-fg)]">{p.label}</span>
                    <span className="money-num shrink-0 text-sm font-semibold text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]">
                      +{p.amount}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Редактировать шаблон ${p.label}`}
                      onClick={() => startEdit(p)}
                      disabled={editingId !== null}
                      className="shrink-0 text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
                      data-testid={`edit-preset-${p.id}`}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Удалить шаблон ${p.label}`}
                        onClick={() => setDeleteTarget({ id: p.id, label: p.label })}
                      className="shrink-0 text-[var(--color-muted-fg)] hover:text-[var(--color-danger-text)] dark:hover:text-[var(--color-danger-dark)]"
                      data-testid={`delete-preset-${p.id}`}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-36 flex-1 space-y-1">
          <Label htmlFor="preset-label">Название</Label>
          <Input id="preset-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="Конкурс" data-testid="preset-label" />
        </div>
        <div className="w-24 space-y-1">
          <Label htmlFor="preset-amount">Монет</Label>
          <Input id="preset-amount" type="number" inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="50" data-testid="preset-amount" />
        </div>
        <div className="min-w-40 flex-1 space-y-1">
          <Label>Причина</Label>
          <Select value={reasonId} onChange={(e) => setReasonId(e.target.value)} data-testid="preset-reason">
            <option value="">Причина</option>
            {reasons.map((r) => (
              <option key={r.id} value={String(r.id)}>{r.label}</option>
            ))}
          </Select>
        </div>
        <Button onClick={add} disabled={!canAdd} data-testid="preset-add">
          <Plus className="size-4" aria-hidden="true" />
          Добавить
        </Button>
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title={`Удалить шаблон «${deleteTarget.label}»?`}
          body="Шаблон пропадёт из быстрого начисления. История операций не изменится."
          confirmLabel="Удалить"
          danger
          onConfirm={confirmRemove}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </section>
  );
}
