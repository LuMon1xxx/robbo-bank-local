import type { ApiErrorCode } from '../types';
import { ApiClientError } from '../types';

const RU_MAP: Record<string, string> = {
  'insufficient balance for write_off': 'Недостаточно монет на балансе',
  'amount must be an integer': 'Сумма должна быть целым числом',
  'amount must be between 1 and 100000': 'Сумма должна быть от 1 до 100 000 целым числом',
  'full_name is required': 'Укажите ФИО ученика',
  'group_name must be at most 10 characters': 'Название группы — не более 10 символов',
  'operation was already reversed': 'Операция уже отменена',
  'cannot reverse a reversal operation': 'Это отмена — повторная отмена запрещена',
  'cannot reverse operation of an archived student': 'Ученик в архиве — отмена недоступна',
  'student is archived': 'Ученик в архиве — операции недоступны',
  'importjson: invalid json': 'Некорректный JSON для импорта',
  'importjson: missing students/operations arrays': 'В файле нет учеников/операций',
  'missing students/operations arrays': 'В файле нет учеников/операций',
  'group_name is required': 'Укажите название группы',
  'reason label is required': 'Укажите название причины',
  'reason label must be at most 40 characters': 'Название причины — не более 40 символов',
  'reason kind cannot be changed while in use: create a new reason and deactivate this one':
    'Нельзя сменить тип используемой причины — создайте новую и выключите эту',
  'reason cannot be deleted while in use: deactivate it instead':
    'Причина используется в операциях — её нельзя удалить, можно только выключить',
  'comment must be at most 5000 characters': 'Комментарий — не более 5000 символов',
  'student id is required': 'У ученика нет id',
  'student status must be active or archived': 'Некорректный статус ученика',
  'student created_at is invalid': 'Некорректная дата создания ученика',
  'student balance must be an integer': 'Баланс ученика должен быть целым числом',
  'operation id is required': 'У операции нет id',
  'idempotency_key is required': 'У операции нет ключа идемпотентности',
  'operation op_type must be accrual, write_off or reversal': 'Некорректный тип операции',
  'reversal source_op_type mismatch': 'Отмена не совпадает с исходной операцией',
  'reason id must be a positive integer': 'Некорректный id причины',
  'reason kind must be accrual, write_off or any': 'Некорректный тип причины',
  'reason is_active must be a boolean': 'Некорректный флаг активности причины',
  'group id is required': 'У группы нет id',
  'group weekday must be one of': 'Некорректный день занятий группы',
  'group time must be hh:mm': 'Время занятий — в формате ЧЧ:ММ',
};

const CODE_FALLBACK: Partial<Record<ApiErrorCode, string>> = {
  INSUFFICIENT_BALANCE: 'Недостаточно монет на балансе',
  ARCHIVED_STUDENT: 'Ученик в архиве — операции недоступны',
  ALREADY_REVERSED: 'Операция уже отменена',
  REASON_IN_USE: 'Причина используется в операциях',
  INVALID_JSON: 'Некорректный JSON для импорта',
};

function splitImportComposite(message: string): string | null {
  const m = /^(importjson|replaceall)\s*:/i.exec(message.trim());
  if (!m) return null;
  const parts = message
    .trim()
    .slice(m[0].length)
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return null;
  return parts.map((p) => mapBusinessError(p)).join('; ');
}

export function mapBusinessError(err: unknown, code?: ApiErrorCode): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  const message = err instanceof Error ? err.message : String(err ?? 'Ошибка');
  const composite = splitImportComposite(message);
  if (composite) return composite;
  if (RU_MAP[message]) return RU_MAP[message];
  const norm = message.trim().toLowerCase().replace(/[.\s]+$/, '');
  if (RU_MAP[norm]) return RU_MAP[norm];
  if (norm.startsWith('unknown student_id')) return 'Ученик не найден';
  if (norm.startsWith('unknown operation')) return 'Операция не найдена';
  if (norm.startsWith('unknown reason_id')) return 'Причина не найдена';
  if (norm.startsWith('unknown group')) return 'Группа не найдена';
  if (norm.startsWith('group already exists')) return 'Такая группа уже есть';
  if (norm.startsWith('reason already exists')) return 'Такая причина уже есть';
  if (norm.startsWith('unknown reason:')) return 'Причина не найдена';
  if (norm.includes('cannot be used for')) return 'Причина не подходит для этой операции';
  if (norm.includes('group_name must be at most')) return 'Название группы — не более 10 символов';
  if (norm.includes('amount must be between')) return 'Сумма должна быть от 1 до 100 000 целым числом';
  if (norm.includes('amount must be an integer')) return 'Сумма должна быть целым числом';
  if (norm.includes('unknown student_id')) return 'Ученик не найден';
  if (norm.includes('unknown operation')) return 'Операция не найдена';
  if (norm.includes('unknown reason_id')) return 'Причина не найдена';
  if (norm.includes('unknown reason:')) return 'Причина не найдена';
  if (norm.includes('unknown group')) return 'Группа не найдена';
  if (norm.includes('group already exists')) return 'Такая группа уже есть';
  if (norm.includes('reason already exists')) return 'Такая причина уже есть';
  if (norm.includes('duplicate student id')) return 'Дублирующийся id ученика';
  if (norm.includes('duplicate operation id')) return 'Дублирующаяся операция';
  if (norm.includes('duplicate idempotency_key')) return 'Дублирующийся ключ операции';
  if (norm.includes('duplicate reason id')) return 'Дублирующийся id причины';
  if (norm.includes('duplicate group id')) return 'Дублирующийся id группы';
  if (norm.includes('comment must be at most')) return 'Комментарий слишком длинный';
  const andMore = /^and (\d+) more$/.exec(norm);
  if (andMore) return `и ещё ${andMore[1]}`;
  const hit = Object.entries(RU_MAP).find(([k]) => norm.includes(k));
  if (hit) return hit[1];
  if (code && CODE_FALLBACK[code]) return CODE_FALLBACK[code] as string;
  return message;
}

export function validateAmountRU(amount: unknown): string | null {
  if (typeof amount !== 'number' || !Number.isInteger(amount)) {
    return 'Сумма должна быть целым числом';
  }
  if (amount < 1 || amount > 100000) {
    return 'Сумма должна быть от 1 до 100 000';
  }
  return null;
}

export interface OperationFormInput {
  amountText: string;
  reasonId: string;
  comment: string;
}

export function validateOperationForm(input: OperationFormInput): Record<string, string> {
  const errs: Record<string, string> = {};
  const raw = input.amountText.trim();
  if (raw === '') {
    errs.amount = 'Укажите сумму';
  } else {
    const n = Number(raw);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      errs.amount = 'Сумма должна быть целым числом';
    } else {
      const msg = validateAmountRU(n);
      if (msg) errs.amount = msg;
    }
  }
  if (!input.reasonId) errs.reasonId = 'Выберите причину';
  if (input.comment.length > 5000) errs.comment = 'Комментарий — не более 5000 символов';
  return errs;
}

export function parseAmountText(text: string): number | null {
  const raw = text.trim();
  if (raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (validateAmountRU(n)) return null;
  return n;
}

export interface StudentFormInput {
  lastName: string;
  firstName: string;
  patronymic: string;
  group: string;
}

export function buildFullName(input: StudentFormInput): string {
  return [input.lastName.trim(), input.firstName.trim(), input.patronymic.trim()]
    .filter(Boolean)
    .join(' ');
}

export function validateStudentForm(input: StudentFormInput): Record<string, string> {
  const errs: Record<string, string> = {};
  if (buildFullName(input).length === 0) errs.fullName = 'Укажите ФИО ученика';
  if (input.group.trim().length > 10) errs.group = 'Название группы — не более 10 символов';
  return errs;
}

export function validateBirthDate(raw: string): string | null {
  const v = raw.trim();
  if (v === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return 'Дата — в формате ДД.ММ.ГГГГ';
  const year = Number(m[1]);
  const now = new Date();
  if (year < 1900 || year > now.getFullYear()) {
    return `Год — 4 цифры (1900–${now.getFullYear()})`;
  }
  const d = new Date(`${v}T00:00:00`);
  if (Number.isNaN(d.getTime()) || d.getMonth() + 1 !== Number(m[2]) || d.getDate() !== Number(m[3])) {
    return 'Некорректная дата';
  }
  if (d.getTime() > now.getTime()) return 'Дата рождения не может быть в будущем';
  return null;
}

export function maskDateInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  const dd = d.slice(0, 2);
  const mm = d.slice(2, 4);
  const yyyy = d.slice(4, 8);
  let out = dd;
  if (d.length > 2) out += '.' + mm;
  if (d.length > 4) out += '.' + yyyy;
  return out;
}

export function parseDisplayDate(text: string): string | null {
  const v = text.trim();
  if (v === '') return null;
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const now = new Date();
  if (year < 1900 || year > now.getFullYear()) return null;
  if (month < 1 || month > 12) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  if (d.getTime() > now.getTime()) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function formatDisplayDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso.trim() === '' ? '' : iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export function validateDisplayBirthDate(raw: string): string | null {
  const v = raw.trim();
  if (v === '') return null;
  if (!/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.test(v)) return 'Допишите дату полностью: ДД.ММ.ГГГГ';
  if (parseDisplayDate(v) == null) return 'Некорректная дата';
  return null;
}

const mskDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const mskTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatMSK(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${mskDate.format(d)}, ${mskTime.format(d)}`;
}
