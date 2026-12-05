import { describe, expect, it } from 'vitest';
import {
  escapeCsvCell,
  filterHistoryOps,
  filterOperationsByPeriod,
  filterReportOperations,
  mskDayStart,
  operationsToCsv,
  operationEffect,
  periodStart,
  reconcileBalances,
  summarizeOperations,
  type ReportPeriod,
} from './reports';
import type { Operation, Student } from '../types';

function op(partial: Partial<Operation> & { created_at?: string }): Operation {
  return {
    id: `op-${Math.random()}`,
    student_id: 's1',
    op_type: 'accrual',
    amount: 10,
    reason_id: null,
    comment: '',
    author_name: '',
    source_op_type: null,
    idempotency_key: `k-${Math.random()}`,
    correction_of_id: null,
    bulk_key: null,
    created_at: new Date().toISOString(),
    ...partial,
  };
}

function student(partial: Partial<Student> = {}): Student {
  return {
    id: 's1',
    first_name: '',
    last_name: '',
    patronymic: '',
    full_name: 'Иванов Иван',
    group_name: '',
    parent_phone: '',
    birth_date: '',
    balance: 0,
    status: 'active',
    created_at: new Date().toISOString(),
    ...partial,
  };
}

// 15.01.2026 13:00 МСК (10:00Z)
const NOW = new Date('2026-01-15T10:00:00.000Z');

describe('reports · периоды МСК', () => {
  it('mskDayStart = 00:00 МСК (21:00Z предыдущего дня)', () => {
    expect(mskDayStart(NOW).toISOString()).toBe('2026-01-14T21:00:00.000Z');
  });

  it('today: граница 00:00 МСК', () => {
    const ops = [
      op({ id: 'a', created_at: '2026-01-14T20:59:59.000Z' }),
      op({ id: 'b', created_at: '2026-01-14T21:00:00.000Z' }),
      op({ id: 'c', created_at: '2026-01-15T09:00:00.000Z' }),
    ];
    const ids = filterOperationsByPeriod(ops, 'today', NOW).map((o) => o.id).sort();
    expect(ids).toEqual(['b', 'c']);
  });

  it('week: последние 7 дней МСК', () => {
    const start = periodStart('week', NOW);
    expect(start?.toISOString()).toBe('2026-01-08T21:00:00.000Z');
    const ops = [
      op({ id: 'old', created_at: '2026-01-08T20:59:59.000Z' }),
      op({ id: 'edge', created_at: '2026-01-08T21:00:00.000Z' }),
    ];
    expect(filterOperationsByPeriod(ops, 'week', NOW).map((o) => o.id)).toEqual(['edge']);
  });

  it('month: с 1-го числа текущего месяца МСК', () => {
    const start = periodStart('month', NOW);
    expect(start?.toISOString()).toBe('2025-12-31T21:00:00.000Z');
    const ops = [
      op({ id: 'dec', created_at: '2025-12-31T20:59:59.000Z' }),
      op({ id: 'jan', created_at: '2025-12-31T21:00:00.000Z' }),
    ];
    const periods: ReportPeriod[] = ['month'];
    for (const p of periods) {
      expect(filterOperationsByPeriod(ops, p, NOW).map((o) => o.id)).toEqual(['jan']);
    }
  });

  it('all: без фильтра', () => {
    const ops = [op({ id: 'x', created_at: '2020-01-01T00:00:00.000Z' })];
    expect(filterOperationsByPeriod(ops, 'all', NOW)).toHaveLength(1);
  });
});

describe('reports · фильтры группы и типа', () => {
  it('filterReportOperations фильтрует по группе (__all__, __none__, имя) и типу', () => {
    const map = new Map<string, string>([
      ['s1', 'А-1'],
      ['s2', ''],
    ]);
    const ops = [
      op({ id: '1', student_id: 's1', op_type: 'accrual', created_at: '2026-01-15T09:00:00.000Z' }),
      op({ id: '2', student_id: 's1', op_type: 'write_off', created_at: '2026-01-15T09:01:00.000Z' }),
      op({ id: '3', student_id: 's2', op_type: 'accrual', created_at: '2026-01-15T09:02:00.000Z' }),
    ];
    expect(
      filterReportOperations(ops, { period: 'today', group: 'А-1', opType: 'all', studentGroupById: map, now: NOW }).map((o) => o.id),
    ).toEqual(['2', '1']);
    expect(
      filterReportOperations(ops, { period: 'today', group: '__none__', opType: 'all', studentGroupById: map, now: NOW }).map((o) => o.id),
    ).toEqual(['3']);
    expect(
      filterReportOperations(ops, { period: 'today', group: '__all__', opType: 'write_off', studentGroupById: map, now: NOW }).map((o) => o.id),
    ).toEqual(['2']);
  });
});

describe('reports · итоги, эффекты, сверка и CSV', () => {
  it('summarizeOperations и operationEffect', () => {
    const ops = [
      op({ id: '1', op_type: 'accrual', amount: 20 }),
      op({ id: '2', op_type: 'write_off', amount: 7 }),
      op({ id: '3', op_type: 'reversal', amount: 5, source_op_type: 'accrual' }),
    ];
    expect(summarizeOperations(ops)).toEqual({ accrued: 20, writtenOff: 7, reversed: 5, net: 8, count: 3 });
    expect(operationEffect({ op_type: 'reversal', amount: 7, source_op_type: 'write_off' })).toBe(7);
    expect(operationEffect({ op_type: 'reversal', amount: 7, source_op_type: 'accrual' })).toBe(-7);
  });

  it('reconcileBalances: находит расхождения и пуст при совпадении', () => {
    const ok = student({ id: 's1', balance: 13 });
    const ops = [
      op({ id: '1', student_id: 's1', op_type: 'accrual', amount: 20 }),
      op({ id: '2', student_id: 's1', op_type: 'write_off', amount: 7 }),
    ];
    expect(reconcileBalances([ok], ops)).toEqual([]);

    const bad = student({ id: 's1', full_name: 'Петров Пётр', balance: 999 });
    expect(reconcileBalances([bad], ops)).toMatchObject([
      { student_id: 's1', expected: 13, actual: 999, diff: 986 },
    ]);
  });

  it('CSV: BOM, кавычки, защита от формул', () => {
    const empty = operationsToCsv([], { studentName: () => '', studentGroup: () => '', reasonLabel: () => '', formatDate: () => '' });
    expect(empty.charCodeAt(0)).toBe(0xfeff);
    expect(escapeCsvCell('Иванов "Ваня" Иван')).toBe('"Иванов ""Ваня"" Иван"');
    expect(escapeCsvCell('a;b')).toBe('"a;b"');
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    expect(escapeCsvCell('+7')).toBe("'+7");
    expect(escapeCsvCell('-5')).toBe("'-5");
    expect(escapeCsvCell('@mention')).toBe("'@mention");
    expect(escapeCsvCell('=a;b"c')).toBe(`"'=a;b""c"`);
  });

  it('filterHistoryOps: поиск по причине, комментарию, автору и типу', () => {
    const reasons = new Map<number, string>([[1, 'За занятие'], [7, 'Штраф']]);
    const ops = [
      op({ id: 'a', op_type: 'accrual', reason_id: 1, comment: 'Молодец', author_name: 'Учитель 1' }),
      op({ id: 'b', op_type: 'write_off', reason_id: 7, comment: 'Опоздание', author_name: 'Учитель 2' }),
    ];
    expect(filterHistoryOps(ops, 'занятие', 'all', reasons).map((o) => o.id)).toEqual(['a']);
    expect(filterHistoryOps(ops, 'учитель 2', 'write_off', reasons).map((o) => o.id)).toEqual(['b']);
    expect(filterHistoryOps(ops, 'молодец', 'write_off', reasons)).toEqual([]);
  });
});
