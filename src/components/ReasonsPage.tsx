import { useMemo, useState } from 'react';
import { Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { localRepo, type ReasonKind, type ReasonTemplate } from '../lib/localRepo';
import { mapBusinessError, parseAmountText } from '../lib/ui-validation';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { Badge } from '../ui/badge';
import { Switch } from '../ui/switch';
import { cn } from '../lib/utils';
import { ConfirmDialog } from './ConfirmDialog';

const KIND_LABEL: Record<ReasonKind, string> = {
  accrual: 'Начисление',
  write_off: 'Списание',
  any: 'Любая',
};

const KIND_ORDER: ReasonKind[] = ['accrual', 'write_off', 'any'];

/** Управление причинами операций: свои названия, вид, суммы, вкл/выкл. */
export function ReasonsPage({ onToast }: { onToast: (m: string) => void }) {
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [newLabel, setNewLabel] = useState('');
  const [newKind, setNewKind] = useState<ReasonKind>('accrual');
  const [newAmount, setNewAmount] = useState('');

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editKind, setEditKind] = useState<ReasonKind>('accrual');
  const [editAmount, setEditAmount] = useState('');

  // localRepo не реактивен — перечитываем по tick.
  const reasons = useMemo(() => {
    void tick;
    return localRepo.listReasons();
  }, [tick]);

  function reload() {
    setTick((t) => t + 1);
  }

  function fail(e: unknown): void {
    setError(mapBusinessError(e instanceof Error ? e.message : 'Не удалось выполнить'));
  }

  function handleAdd() {
    const amount = parseAmountText(newAmount.trim());
    if (amount == null) {
      setError('Сумма по умолчанию — целое число от 1 до 100 000');
      return;
    }
    setError(null);
    try {
      const r = localRepo.createReason({ label: newLabel, kind: newKind, default_amount: amount });
      setNewLabel('');
      setNewAmount('');
      reload();
      onToast(`Причина «${r.label}» добавлена`);
    } catch (e) {
      fail(e);
    }
  }

  function startEdit(r: ReasonTemplate) {
    setEditingId(r.id);
    setEditLabel(r.label);
    setEditKind(r.kind);
    setEditAmount(String(r.default_amount));
    setError(null);
  }

  function handleSaveEdit() {
    if (editingId == null) return;
    const amount = parseAmountText(editAmount.trim());
    if (amount == null) {
      setError('Сумма по умолчанию — целое число от 1 до 100 000');
      return;
    }
    setError(null);
    try {
      const r = localRepo.updateReason(editingId, { label: editLabel, kind: editKind, default_amount: amount });
      setEditingId(null);
      reload();
      onToast(`Причина «${r.label}» сохранена`);
    } catch (e) {
      fail(e);
    }
  }

  function handleToggle(r: ReasonTemplate, next: boolean) {
    setError(null);
    try {
      localRepo.setReasonActive(r.id, next);
      reload();
      onToast(next ? `«${r.label}» снова в диалогах` : `«${r.label}» скрыта из диалогов`);
    } catch (e) {
      fail(e);
    }
  }

  const [deleteTarget, setDeleteTarget] = useState<ReasonTemplate | null>(null);

  function handleDelete(r: ReasonTemplate) {
    setError(null);
    try {
      localRepo.deleteReason(r.id);
      if (editingId === r.id) setEditingId(null);
      reload();
      onToast(`Причина «${r.label}» удалена`);
    } catch (e) {
      const usage = localRepo.reasonUsage(r.id);
      if (usage.operations > 0 || usage.presets > 0) {
        const blockers = localRepo
          .listPresets()
          .filter((p) => p.reason_id === r.id)
          .map((p) => p.label);
        const head = blockers.slice(0, 5).map((l) => `«${l}»`).join(', ');
        const tail = blockers.length > 5 ? ` и ещё ${blockers.length - 5}` : '';
        const presetPart =
          blockers.length > 0
            ? ` Мешают шаблоны: ${head}${tail} — удалите или переназначьте пресет.`
            : '';
        setError(
          `«${r.label}» используется: операций ${usage.operations}, шаблонов ${usage.presets}.` +
            presetPart +
            ` Удалить нельзя (история сломается) — удалите или переназначьте пресет, либо выключите причину тумблером.`,
        );
      } else {
        fail(e);
      }
    }
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    const r = deleteTarget;
    setDeleteTarget(null);
    handleDelete(r);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-m)] bg-[var(--color-primary-100)] text-[var(--color-primary-600)] dark:text-[var(--color-primary-300)]">
          <Tag className="size-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-[var(--color-fg)]">Причины операций</h1>
          <p className="text-sm text-[var(--color-muted-fg)]">
            Названия и суммы в диалогах начисления берутся отсюда
          </p>
        </div>
      </div>

      {error && (
        <p className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)]">{error}</p>
      )}

      <section className="rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-5">
        <h2 className="mb-3 font-semibold text-[var(--color-fg)]">Новая причина</h2>
        <div className="flex flex-wrap items-end gap-2">
          <Label className="min-w-40 flex-[2] text-xs text-[var(--color-muted-fg)]">
            Название
            <Input
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Например: Хакатон"
              maxLength={40}
              className="mt-1"
              data-testid="reason-new-label"
            />
          </Label>
          <Label className="min-w-32 flex-1 text-xs text-[var(--color-muted-fg)]">
            Вид операции
            <Select value={newKind} onChange={(e) => setNewKind(e.target.value as ReasonKind)} className="mt-1" data-testid="reason-new-kind">
              {KIND_ORDER.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </Label>
          <Label className="min-w-28 flex-1 text-xs text-[var(--color-muted-fg)]">
            Сумма
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={100000}
              step={1}
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              placeholder="25"
              className="mt-1"
              data-testid="reason-new-amount"
            />
          </Label>
          <Button type="button" onClick={handleAdd} data-testid="reason-add">
            <Plus className="size-4" aria-hidden="true" />
            Добавить
          </Button>
        </div>
      </section>

      <section className="rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-5">
        <h2 className="mb-3 font-semibold text-[var(--color-fg)]">Все причины ({reasons.length})</h2>
        <ul className="space-y-2">
          {reasons.map((r) => {
            const usage = localRepo.reasonUsage(r.id);
            const editing = editingId === r.id;
            return (
              <li
                key={r.id}
                data-testid={`reason-row-${r.id}`}
                className={cn(
                  'rounded-[var(--radius-m)] border px-3 py-2',
                  r.is_active
                    ? 'border-[var(--color-border-color)]'
                    : 'border-dashed border-[var(--color-border-color)] opacity-70',
                )}
              >
                {editing ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <Label className="min-w-32 flex-[2] text-xs text-[var(--color-muted-fg)]">
                      Название
                      <Input
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        maxLength={40}
                        className="mt-1"
                        data-testid={`reason-edit-label-${r.id}`}
                      />
                    </Label>
                    <Label className="min-w-28 flex-1 text-xs text-[var(--color-muted-fg)]">
                      Вид
                      <Select value={editKind} onChange={(e) => setEditKind(e.target.value as ReasonKind)} className="mt-1">
                        {KIND_ORDER.map((k) => (
                          <option key={k} value={k}>
                            {KIND_LABEL[k]}
                          </option>
                        ))}
                      </Select>
                    </Label>
                    <Label className="w-24 text-xs text-[var(--color-muted-fg)]">
                      Сумма
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={100000}
                        step={1}
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        className="mt-1"
                      />
                    </Label>
                    <Button type="button" size="sm" onClick={handleSaveEdit} data-testid={`reason-save-${r.id}`}>
                      Сохранить
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditingId(null)}>
                      Отмена
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-semibold text-[var(--color-fg)]">{r.label}</span>{' '}
                      <Badge variant="secondary">{KIND_LABEL[r.kind]}</Badge>{' '}
                      <span className="money-num text-xs text-[var(--color-muted-fg)]">по умолчанию {r.default_amount}</span>
                      {(usage.operations > 0 || usage.presets > 0) && (
                        <span className="block text-[11px] text-[var(--color-muted-fg)]">
                          в операциях: {usage.operations} · в шаблонах: {usage.presets}
                        </span>
                      )}
                    </div>
                    <Switch
                      checked={r.is_active}
                      onChange={(next) => handleToggle(r, next)}
                      testId={`reason-toggle-${r.id}`}
                      label={`Показывать причину «${r.label}» в диалогах`}
                    />
                    <Button type="button" variant="ghost" size="icon-sm" title="Редактировать" onClick={() => startEdit(r)}>
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" title="Удалить" onClick={() => { setError(null); setDeleteTarget(r); }} data-testid={`reason-delete-${r.id}`}>
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-[var(--color-muted-fg)]">
          Выключенные причины пропадают из диалогов, но остаются в истории старых операций.
          Используемую причину удалить нельзя — только выключить.
        </p>
      </section>

      {deleteTarget && (
        <ConfirmDialog
          title={`Удалить причину «${deleteTarget.label}»?`}
          body="Причина пропадёт из списка. Если она используется в операциях или шаблонах — удаление будет запрещено."
          confirmLabel="Удалить"
          danger
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
