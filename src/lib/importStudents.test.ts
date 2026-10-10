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
  it('Date → yyyy-mm-dd (локальная дата)', () => {
    expect(normalizeDate(new Date(2026, 0, 15))).toBe('2026-01-15');
  });

  it('дд.мм.гггг с паддингом', () => {
    expect(normalizeDate('15.01.2026')).toBe('2026-01-15');
    expect(normalizeDate('5.3.2024')).toBe('2024-03-05');
    expect(normalizeDate('  01.09.2020  ')).toBe('2020-09-01');
  });

  it('гггг-мм-дд (обрезает время)', () => {
    expect(normalizeDate('2026-01-15')).toBe('2026-01-15');
    expect(normalizeDate('2026-01-15T10:00:00.000Z')).toBe('2026-01-15');
  });

  it('Excel serial: 1 → 1899-12-31', () => {
    expect(normalizeDate(1)).toBe('1899-12-31');
  });

  it('мусор → null', () => {
    expect(normalizeDate(null)).toBeNull();
    expect(normalizeDate('')).toBeNull();
    expect(normalizeDate('hello')).toBeNull();
    expect(normalizeDate('32.13.2020')).toBeNull();
    expect(normalizeDate('30.02.2024')).toBeNull();
    expect(normalizeDate('2026-13-01')).toBeNull();
  });
});

describe('importStudents · строки', () => {
  it('rowFullName склеивает ФИО', () => {
    expect(rowFullName({ lastName: 'Иванов', firstName: 'Иван', patronymic: 'Иванович' })).toBe(
      'Иванов Иван Иванович',
    );
    expect(rowFullName({ lastName: 'Иванов', firstName: null, patronymic: null })).toBe('Иванов');
  });

  it('hasName: пустая строка без ФИО отсеивается', () => {
    expect(hasName({ lastName: null, firstName: null, patronymic: null })).toBe(false);
    expect(hasName({ lastName: null, firstName: 'Иван', patronymic: null })).toBe(true);
  });

  it('cleanCell: trim, пусто → null, richText → text', () => {
    expect(cleanCell('  А-1  ')).toBe('А-1');
    expect(cleanCell('   ')).toBeNull();
    expect(cleanCell(null)).toBeNull();
    expect(cleanCell({ text: '  hello  ' })).toBe('hello');
  });
});

describe('importStudents · rowNum', () => {
  /** Отчёт runImport: r.rowNum ?? i+2 — реальный номер строки из Excel. */
  function reportRowNumber(r: ImportRow, i: number): number {
    return r.rowNum ?? i + 2;
  }

  it('rowNum сохраняется в строке', () => {
    const row: ImportRow = {
      lastName: 'Иванов',
      firstName: 'Иван',
      patronymic: null,
      groupName: null,
      parentPhone: null,
      birthDate: null,
      rowNum: 7,
    };
    expect(row.rowNum).toBe(7);
    expect(reportRowNumber(row, 0)).toBe(7);
  });

  it('без rowNum — fallback i+2 (заголовок = строка 1)', () => {
    const row: ImportRow = {
      lastName: 'Петров',
      firstName: 'Пётр',
      patronymic: null,
      groupName: null,
      parentPhone: null,
      birthDate: null,
    };
    expect(reportRowNumber(row, 0)).toBe(2);
    expect(reportRowNumber(row, 4)).toBe(6);
  });
});

describe('importStudents · дедуп', () => {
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

  it('ключ: регистр/пробелы игнорируются, ё не нормализуется', () => {
    expect(studentNaturalKey('Иванов  Иван', '2015-01-01')).toBe(studentNaturalKey('иванов иван', '2015-01-01'));
    expect(normalizeFullName('  Сидоров   Сидор  ')).toBe('сидоров сидор');
    expect(studentNaturalKey('Ежиков', null)).not.toBe(studentNaturalKey('Ёжиков', null));
  });

  it('точное совпадение по ФИО+дате → duplicates exact', () => {
    const { unique, duplicates } = previewStudentImport([row('Иванов', 'Иван', '2015-01-01')], base);
    expect(unique).toHaveLength(0);
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]).toMatchObject({ existingId: 's1', exact: true, existingStatus: 'active' });
  });

  it('та же ФИО без даты → не exact (другой ключ)', () => {
    const { unique, duplicates } = previewStudentImport([row('Иванов', 'Иван', null)], base);
    // бездатная строка совпадает по ФИО с s1 → секция «похожие», не exact
    expect(unique).toHaveLength(0);
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]).toMatchObject({ existingId: 's1', exact: false });
  });

  it('совпадение с архивным помечается статусом', () => {
    const { duplicates } = previewStudentImport([row('Петров', 'Пётр', null)], base);
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]).toMatchObject({ existingId: 's2', existingStatus: 'archived' });
  });

  it('новый ученик → unique', () => {
    const { unique, duplicates } = previewStudentImport([row('Сидоров', 'Сидор', '2016-05-05')], base);
    expect(unique).toHaveLength(1);
    expect(duplicates).toHaveLength(0);
  });

  it('внутрифайловый дубль: второй вхожд → duplicate с existingId null', () => {
    const { unique, duplicates } = previewStudentImport(
      [row('Сидоров', 'Сидор', '2016-05-05'), row('Сидоров', 'Сидор', '2016-05-05')],
      base,
    );
    expect(unique).toHaveLength(1);
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]).toMatchObject({ existingId: null, exact: true });
  });

  it('пустая база → все unique', () => {
    const { unique, duplicates } = previewStudentImport([row('Иванов', 'Иван', '2015-01-01')], []);
    expect(unique).toHaveLength(1);
    expect(duplicates).toHaveLength(0);
  });
});
