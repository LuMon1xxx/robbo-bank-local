import { describe, expect, it } from 'vitest';
import {
  formatDisplayDate,
  formatMSK,
  mapBusinessError,
  maskDateInput,
  parseDisplayDate,
  validateAmountRU,
  validateBirthDate,
  validateDisplayBirthDate,
  validateOperationForm,
  validateStudentForm,
} from './ui-validation';

describe('ui-validation RU-mapping', () => {
  it('insufficient balance -> Недостаточно монет', () => {
    expect(mapBusinessError('insufficient balance for write_off')).toBe(
      'Недостаточно монет на балансе',
    );
  });

  it('unknown student -> Ученик не найден', () => {
    expect(mapBusinessError('unknown student_id: abc')).toBe('Ученик не найден');
  });

  it('amount range -> диапазон 1..100000', () => {
    expect(mapBusinessError('amount must be between 1 and 100000')).toContain('1 до 100 000');
  });

  it('amount integer -> целое число', () => {
    expect(mapBusinessError('amount must be an integer')).toBe('Сумма должна быть целым числом');
  });

  it('full_name required -> Укажите ФИО', () => {
    expect(mapBusinessError('full_name is required')).toBe('Укажите ФИО ученика');
  });

  it('group too long -> не более 10 символов', () => {
    expect(mapBusinessError('group_name must be at most 10 characters')).toContain('10 символов');
  });

  it('already reversed -> уже отменена', () => {
    expect(mapBusinessError('operation was already reversed')).toBe('Операция уже отменена');
  });

  it('reverse of reversal -> повтор запрещён', () => {
    expect(mapBusinessError('cannot reverse a reversal operation')).toContain('повторная отмена');
  });

  it('reverse of archived -> архив', () => {
    expect(mapBusinessError('cannot reverse operation of an archived student')).toContain('архиве');
  });

  it('unknown reason -> причина не найдена', () => {
    expect(mapBusinessError('unknown reason_id: 5')).toContain('Причина');
  });

  it('reason incompatible -> не подходит', () => {
    expect(mapBusinessError('reason "Штраф" cannot be used for accrual')).toContain('не подходит');
  });

  it('unknown message passes through', () => {
    expect(mapBusinessError('какая-то другая ошибка')).toBe('какая-то другая ошибка');
  });

  it('reason CRUD errors -> по-русски', () => {
    expect(mapBusinessError('reason label is required')).toContain('название причины');
    expect(mapBusinessError('reason already exists: Хакатон')).toContain('уже есть');
    expect(mapBusinessError('unknown reason: 999')).toContain('не найдена');
  });
});

describe('ручной ввод даты (ДД.ММ.ГГГГ)', () => {
  it('maskDateInput: цифры + точки, год обрезан до 4', () => {
    expect(maskDateInput('')).toBe('');
    expect(maskDateInput('1')).toBe('1');
    expect(maskDateInput('15')).toBe('15');
    expect(maskDateInput('150')).toBe('15.0');
    expect(maskDateInput('15012')).toBe('15.01.2');
    expect(maskDateInput('15012015')).toBe('15.01.2015');
    expect(maskDateInput('15012015123')).toBe('15.01.2015');
    expect(maskDateInput('15.01.2015')).toBe('15.01.2015');
    expect(maskDateInput('1a5b0c1d2e0f1g5')).toBe('15.01.2015');
  });

  it('parseDisplayDate: корректные <-> ISO', () => {
    expect(parseDisplayDate('')).toBeNull();
    expect(parseDisplayDate('15.01.2015')).toBe('2015-01-15');
    expect(parseDisplayDate('5.3.2020')).toBe('2020-03-05');
    expect(parseDisplayDate('  01.09.2020  ')).toBe('2020-09-01');
  });

  it('parseDisplayDate: невозможные -> null', () => {
    expect(parseDisplayDate('15.01.20')).toBeNull();
    expect(parseDisplayDate('15.01.20151')).toBeNull();
    expect(parseDisplayDate('32.01.2020')).toBeNull();
    expect(parseDisplayDate('30.02.2024')).toBeNull();
    expect(parseDisplayDate('15.13.2020')).toBeNull();
    expect(parseDisplayDate('15.01.1899')).toBeNull();
    expect(parseDisplayDate('2015-01-15')).toBeNull();
    expect(parseDisplayDate('hello')).toBeNull();
  });

  it('parseDisplayDate: будущее -> null', () => {
    const nextYear = new Date().getFullYear() + 1;
    expect(parseDisplayDate(`01.01.${nextYear}`)).toBeNull();
  });

  it('formatDisplayDate: ISO -> ДД.ММ.ГГГГ', () => {
    expect(formatDisplayDate('')).toBe('');
    expect(formatDisplayDate('2015-01-15')).toBe('15.01.2015');
    expect(formatDisplayDate('мусор')).toBe('мусор');
  });

  it('validateDisplayBirthDate: пусто/null-ошибки по-русски', () => {
    expect(validateDisplayBirthDate('')).toBeNull();
    expect(validateDisplayBirthDate('15.01.2015')).toBeNull();
    expect(validateDisplayBirthDate('15.01.20')).toContain('Допишите');
    expect(validateDisplayBirthDate('30.02.2024')).toContain('Некорректная');
  });
});

describe('validateAmountRU', () => {
  it('accepts 1..100000 ints', () => {
    expect(validateAmountRU(1)).toBeNull();
    expect(validateAmountRU(50)).toBeNull();
    expect(validateAmountRU(100000)).toBeNull();
  });

  it('rejects 0, negative, >100000, non-int', () => {
    for (const bad of [0, -5, 100001, 2.5, Number.NaN]) {
      expect(validateAmountRU(bad), `amount=${String(bad)}`).not.toBeNull();
    }
  });
});

describe('validateOperationForm', () => {
  it('requires amount and reason', () => {
    const errs = validateOperationForm({ amountText: '', reasonId: '', comment: '' });
    expect(errs.amount).toBeTruthy();
    expect(errs.reasonId).toBe('Выберите причину');
  });

  it('rejects comment > 500 chars', () => {
    const errs = validateOperationForm({ amountText: '10', reasonId: '1', comment: 'x'.repeat(501) });
    expect(errs.comment).toContain('500');
  });

  it('accepts valid form', () => {
    const errs = validateOperationForm({ amountText: '10', reasonId: '1', comment: 'ок' });
    expect(errs).toEqual({});
  });
});

describe('validateStudentForm', () => {
  it('requires ФИО and limits group to 10', () => {
    const errs = validateStudentForm({ lastName: '  ', firstName: '', patronymic: '', group: '12345678901' });
    expect(errs.fullName).toBe('Укажите ФИО ученика');
    expect(errs.group).toContain('10 символов');
  });

  it('accepts valid form', () => {
    const errs = validateStudentForm({ lastName: 'Иванов', firstName: 'Иван', patronymic: '', group: 'A-1' });
    expect(errs).toEqual({});
  });
});

describe('formatMSK', () => {
  it('formats ISO date with date and time', () => {
    const s = formatMSK(new Date('2026-01-15T10:00:00.000Z').toISOString());
    expect(s).toContain('.');
    expect(s).toContain(':');
  });
});

describe('validateBirthDate', () => {
  it('пусто — можно (поле необязательное)', () => {
    expect(validateBirthDate('')).toBeNull();
  });

  it('нормальная дата проходит', () => {
    expect(validateBirthDate('2015-03-07')).toBeNull();
  });

  it('5-значный год и мусор — ошибка', () => {
    expect(validateBirthDate('12345-01-01')).not.toBeNull();
    expect(validateBirthDate('01.01.2015')).not.toBeNull();
    expect(validateBirthDate('abcd')).not.toBeNull();
  });

  it('год вне диапазона и будущее — ошибка', () => {
    expect(validateBirthDate('1899-05-05')).toContain('1900');
    expect(validateBirthDate('2015-13-40')).not.toBeNull();
    const nextYear = new Date().getFullYear() + 1;
    expect(validateBirthDate(`${nextYear}-01-01`)).not.toBeNull();
    const t = new Date(Date.now() + 24 * 60 * 60 * 1000); // завтра — всегда в будущем
    const iso = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    const err = validateBirthDate(iso);
    expect(err).not.toBeNull();
    if (t.getFullYear() === new Date().getFullYear()) expect(err).toContain('будущ');
  });
});
