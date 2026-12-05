import { describe, expect, it } from 'vitest';
import {
  cleanCell,
  hasName,
  mapHeaderCell,
  normalizeDate,
  normalizeFullName,
  previewStudentImport,
  rowFullName,
  studentNaturalKey,
  type ExistingStudentRef,
  type ImportRow,
} from './importStudents';

describe('importStudents · заголовки', () => {
  it('маппит все 6 заголовков, регистр/пробелы игнорируются', () => {
    expect(mapHeaderCell('Фамилия')).toBe('lastName');
    expect(mapHeaderCell('  ИМЯ  ')).toBe('firstName');
    expect(mapHeaderCell('Отчество')).toBe('patronymic');
    expect(mapHeaderCell('Группа')).toBe('groupName');
    expect(mapHeaderCell('Телефон')).toBe('parentPhone');
    expect(mapHeaderCell('Телефон родителя')).toBe('parentPhone');
    expect(mapHeaderCell('Дата рождения')).toBe('birthDate');
    expect(mapHeaderCell('ДР')).toBe('birthDate');
  });

  it('неизвестный заголовок → null', () => {
    expect(mapHeaderCell('Город')).toBeNull();
    expect(mapHeaderCell('')).toBeNull();
    expect(mapHeaderCell(null)).toBeNull();
  });
});

describe('importStudents · normalizeDate', () => {
  it('Date → yyyy-mm-dd', () => {
    expect(normalizeDate(new Date(2026, 0, 15))).toBe('2026-01-15');
  });

  it('дд.мм.гггг и гггг-мм-дд', () => {
    expect(normalizeDate('15.01.2026')).toBe('2026-01-15');
    expect(normalizeDate('5.3.2024')).toBe('2024-03-05');
    expect(normalizeDate('2026-01-15T10:00:00.000Z')).toBe('2026-01-15');
  });

  it('Excel serial и мусор', () => {
    expect(normalizeDate(1)).toBe('1899-12-31');
    expect(normalizeDate(null)).toBeNull();
    expect(normalizeDate('30.02.2024')).toBeNull();
    expect(normalizeDate('2026-13-01')).toBeNull();
  });
});

describe('importStudents · строки и дедуп', () => {
  const row = (lastName: string, firstName: string, birthDate: string | null): ImportRow => ({
    lastName,
    firstName,
    patronymic: null,
    groupName: null,
    parentPhone: null,
    birthDate,
  });

  const base: ExistingStudentRef[] = [
    { id: 's1', full_name: 'Иванов Иван', birth_date: '2015-01-01', status: 'active' },
    { id: 's2', full_name: 'Петров Пётр', birth_date: '', status: 'archived' },
  ];

  it('rowFullName, hasName, cleanCell', () => {
    expect(rowFullName({ lastName: 'Иванов', firstName: 'Иван', patronymic: 'Иванович' })).toBe('Иванов Иван Иванович');
    expect(hasName({ lastName: null, firstName: null, patronymic: null })).toBe(false);
    expect(cleanCell({ text: '  hello  ' })).toBe('hello');
  });

  it('ключ нормализации и дедупликация exact / similar / archived / intra-file', () => {
    expect(studentNaturalKey('Иванов  Иван', '2015-01-01')).toBe(studentNaturalKey('иванов иван', '2015-01-01'));
    expect(normalizeFullName('  Сидоров   Сидор  ')).toBe('сидоров сидор');

    const exact = previewStudentImport([row('Иванов', 'Иван', '2015-01-01')], base);
    expect(exact.unique).toHaveLength(0);
    expect(exact.duplicates[0]).toMatchObject({ existingId: 's1', exact: true });

    const similar = previewStudentImport([row('Иванов', 'Иван', null)], base);
    expect(similar.duplicates[0]).toMatchObject({ existingId: 's1', exact: false });

    const arch = previewStudentImport([row('Петров', 'Пётр', null)], base);
    expect(arch.duplicates[0]).toMatchObject({ existingId: 's2', existingStatus: 'archived' });

    const intra = previewStudentImport(
      [row('Сидоров', 'Сидор', '2016-05-05'), row('Сидоров', 'Сидор', '2016-05-05')],
      base,
    );
    expect(intra.unique).toHaveLength(1);
    expect(intra.duplicates).toHaveLength(1);
    expect(intra.duplicates[0]).toMatchObject({ existingId: null, exact: true });
  });
});
