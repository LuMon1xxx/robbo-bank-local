import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  buildFullName,
  formatDisplayDate,
  mapBusinessError,
  parseDisplayDate,
  validateDisplayBirthDate,
  validateStudentForm,
} from '../domain/validation';
import { useAppActions, useAppState } from '../store/appStore';
import type { Student } from '../types';
import { DateField } from './DateField';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select } from './ui/select';

export interface StudentFormDialogProps {
  student: Student | null;
  defaultGroup?: string;
  onClose: () => void;
}

function splitFullName(full: string): [string, string, string] {
  const parts = full.trim().split(/\s+/);
  return [parts[0] ?? '', parts[1] ?? '', parts.slice(2).join(' ')];
}

export function StudentFormDialog({ student, defaultGroup, onClose }: StudentFormDialogProps) {
  const { groups } = useAppState();
  const actions = useAppActions();
  const isEdit = student !== null;

  const initial = student
    ? student.last_name || student.first_name || student.patronymic
      ? { lastName: student.last_name, firstName: student.first_name, patronymic: student.patronymic }
      : (() => {
          const [l, f, p] = splitFullName(student.full_name);
          return { lastName: l, firstName: f, patronymic: p };
        })()
    : { lastName: '', firstName: '', patronymic: '' };

  const [lastName, setLastName] = useState(initial.lastName);
  const [firstName, setFirstName] = useState(initial.firstName);
  const [patronymic, setPatronymic] = useState(initial.patronymic);
  const initialGroup = student?.group_name ?? defaultGroup ?? '';
  const [groupSel, setGroupSel] = useState(initialGroup);
  const [phone, setPhone] = useState(student?.parent_phone ?? '');
  const [birth, setBirth] = useState(() => formatDisplayDate(student?.birth_date ?? ''));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const lastNameRef = useRef<HTMLInputElement>(null);

  const groupOptions = useMemo(() => {
    const opts = [
      { value: '', label: 'Без группы' },
      ...groups.map((g) => ({ value: g.name, label: `${g.name} (${g.count})` })),
    ];
    if (initialGroup && !groups.some((g) => g.name === initialGroup)) {
      opts.push({ value: initialGroup, label: initialGroup });
    }
    return opts;
  }, [groups, initialGroup]);

  async function save(addMore: boolean) {
    if (submitting) return;
    const errs = validateStudentForm({ lastName, firstName, patronymic, group: groupSel });
    const birthErr = validateDisplayBirthDate(birth);
    if (birthErr) errs.birth = birthErr;
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const fullName = buildFullName({ lastName, firstName, patronymic, group: groupSel });
    setSubmitting(true);
    setInlineError(null);
    try {
      if (isEdit && student) {
        await actions.updateStudent(student.id, {
          last_name: lastName.trim(),
          first_name: firstName.trim(),
          patronymic: patronymic.trim(),
          full_name: fullName,
          group_name: groupSel.trim(),
          parent_phone: phone.trim(),
          birth_date: parseDisplayDate(birth) ?? '',
        });
        toast.success('Данные ученика обновлены');
        onClose();
      } else {
        await actions.createStudent({
          last_name: lastName.trim(),
          first_name: firstName.trim(),
          patronymic: patronymic.trim(),
          full_name: fullName,
          group_name: groupSel.trim(),
          parent_phone: phone.trim(),
          birth_date: parseDisplayDate(birth) ?? '',
        });
        toast.success(`Ученик «${fullName}» добавлен`);
        if (addMore) {
          setLastName('');
          setFirstName('');
          setPatronymic('');
          setPhone('');
          setBirth('');
          setFieldErrors({});
          lastNameRef.current?.focus();
        } else {
          onClose();
        }
      }
    } catch (e) {
      setInlineError(mapBusinessError(e));
    } finally {
      setSubmitting(false);
    }
  }

  function onFieldsKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      void save(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        maxWidth={460}
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          lastNameRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Редактировать ученика' : 'Новый ученик'}</DialogTitle>
        </DialogHeader>

        <div onKeyDown={onFieldsKeyDown} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label className="mb-1 block text-[13px] font-semibold" htmlFor="st-last">
                Фамилия
              </Label>
              <Input
                ref={lastNameRef}
                id="st-last"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1 block text-[13px] font-semibold" htmlFor="st-first">
                Имя
              </Label>
              <Input id="st-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </div>
          </div>
          <div>
            <Label className="mb-1 block text-[13px] font-semibold" htmlFor="st-patr">
              Отчество{' '}
              <span className="font-normal text-[var(--color-muted-fg)]">(необязательно)</span>
            </Label>
            <Input
              id="st-patr"
              value={patronymic}
              onChange={(e) => setPatronymic(e.target.value)}
            />
          </div>
          {fieldErrors.fullName && (
            <p className="text-xs text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
              {fieldErrors.fullName}
            </p>
          )}

          <div>
            <Label className="mb-1 block text-[13px] font-semibold" htmlFor="st-group">
              Группа
            </Label>
            <Select
              id="st-group"
              value={groupSel}
              onValueChange={setGroupSel}
              options={groupOptions}
              aria-label="Группа"
              data-testid="st-group"
            />
            {groups.length === 0 && !initialGroup && (
              <p className="mt-1 text-xs text-[var(--color-muted-fg)]">
                Групп пока нет — можно создать их в разделе «Группы».
              </p>
            )}
          </div>
          {fieldErrors.group && (
            <p className="text-xs text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
              {fieldErrors.group}
            </p>
          )}

          <div>
            <Label className="mb-1 block text-[13px] font-semibold" htmlFor="st-phone">
              Телефон родителя{' '}
              <span className="font-normal text-[var(--color-muted-fg)]">(необязательно)</span>
            </Label>
            <Input id="st-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>

          <div>
            <Label className="mb-1 block text-[13px] font-semibold" htmlFor="st-birth">
              Дата рождения{' '}
              <span className="font-normal text-[var(--color-muted-fg)]">(необязательно)</span>
            </Label>
            <DateField id="st-birth" value={birth} onChange={setBirth} testId="st-birth" />
          </div>
          {fieldErrors.birth && (
            <p className="text-xs text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
              {fieldErrors.birth}
            </p>
          )}

          {inlineError && (
            <p className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]">
              {inlineError}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Отмена
          </Button>
          {!isEdit && (
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => void save(true)}
            >
              {submitting ? 'Сохранение…' : 'Добавить ещё'}
            </Button>
          )}
          <Button type="button" disabled={submitting} onClick={() => void save(false)}>
            {submitting ? 'Сохранение…' : isEdit ? 'Сохранить' : 'Добавить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ArchiveDialogProps {
  student: Student;
  mode: 'archive' | 'restore';
  onClose: () => void;
}

export function ArchiveDialog({ student, mode, onClose }: ArchiveDialogProps) {
  const actions = useAppActions();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'archive') {
        await actions.archiveStudent(student.id);
        toast.success(`«${student.full_name}» в архиве`);
      } else {
        await actions.restoreStudent(student.id);
        toast.success(`«${student.full_name}» восстановлен`);
      }
      onClose();
    } catch (e) {
      setError(mapBusinessError(e));
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent maxWidth={400}>
        <DialogHeader>
          <DialogTitle>{mode === 'archive' ? 'В архив?' : 'Восстановить?'}</DialogTitle>
          <DialogDescription>
            {mode === 'archive' ? (
              <>
                «{student.full_name}» скроется из активного списка. Баланс ({student.balance}) и история
                сохранятся, но отмена операций станет недоступна.
              </>
            ) : (
              <>«{student.full_name}» вернётся в активный список.</>
            )}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <p className="rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Отмена
          </Button>
          <Button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting}
            variant={mode === 'archive' ? 'destructive' : 'default'}
          >
            {submitting ? '…' : mode === 'archive' ? 'В архив' : 'Восстановить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
