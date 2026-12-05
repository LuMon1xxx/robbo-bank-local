import { describe, expect, it } from 'vitest';
import { ApiClientError } from '../types';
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
} from './validation';

describe('validation · RU-маппинг', () => {
  it('маппит бизнес-ошибки и ApiClientError', () => {
    expect(mapBusinessError('insufficient balance for write_off')).toBe('Недостаточно монет на балансе');
    expect(mapBusinessError('unknown student_id: abc')).toBe('Ученик не найден');
    expect(mapBusinessError('amount must be between 1 and 100000')).toContain('1 до 100 000');
    expect(mapBusinessError('amount must be an integer')).toBe('Сумма должна быть целым числом');
    expect(mapBusinessError('full_name is required')).toBe('Укажите ФИО ученика');
    expect(mapBusinessError('group_name must be at most 10 characters')).toContain('10 символов');
    expect(mapBusinessError('operation was already reversed')).toBe('Операция уже отменена');
    expect(mapBusinessError('cannot reverse a reversal operation')).toContain('повторная отмена');
    expect(mapBusinessError('cannot reverse operation of an archived student')).toContain('архиве');
    expect(mapBusinessError('reason cannot be deleted while in use: deactivate it instead')).toContain('нельзя удалить');
    expect(mapBusinessError(new ApiClientError('NOT_FOUND', 'Локализованное сообщение'))).toBe(
      'Локализованное сообщение',
    );
    expect(mapBusinessError('unknown error', 'INSUFFICIENT_BALANCE')).toBe('Недостаточно монет на балансе');
  });
});

describe('validation · даты и формы', () => {
  it('maskDateInput + parseDisplayDate + formatDisplayDate', () => {
    expect(maskDateInput('15012015')).toBe('15.01.2015');
    expect(maskDateInput('15012015123')).toBe('15.01.2015');
    expect(parseDisplayDate('15.01.2015')).toBe('2015-01-15');
    expect(parseDisplayDate('30.02.2024')).toBeNull();
    expect(formatDisplayDate('2015-01-15')).toBe('15.01.2015');
    expect(validateDisplayBirthDate('15.01.20')).toContain('Допишите');
    expect(validateDisplayBirthDate('30.02.2024')).toContain('Некорректная');
    expect(validateBirthDate('1899-05-05')).toContain('1900');
  });

  it('validateAmountRU, validateOperationForm, validateStudentForm', () => {
    expect(validateAmountRU(1)).toBeNull();
    expect(validateAmountRU(100000)).toBeNull();
    expect(validateAmountRU(0)).not.toBeNull();
    expect(validateAmountRU(100001)).not.toBeNull();
    expect(validateAmountRU(2.5)).not.toBeNull();

    expect(validateOperationForm({ amountText: '', reasonId: '', comment: '' })).toMatchObject({
      amount: 'Укажите сумму',
      reasonId: 'Выберите причину',
    });
    expect(validateOperationForm({ amountText: '10', reasonId: '1', comment: 'x'.repeat(5001) }).comment).toContain(
      '5000',
    );
    expect(validateStudentForm({ lastName: '  ', firstName: '', patronymic: '', group: '12345678901' })).toMatchObject({
      fullName: 'Укажите ФИО ученика',
    });
  });

  it('formatMSK форматирует ISO и сохраняет мусор как есть', () => {
    const s = formatMSK('2026-01-15T10:00:00.000Z');
    expect(s).toContain('15.01.2026');
    expect(s).toContain('13:00');
    expect(formatMSK('bad-date')).toBe('bad-date');
  });
});
