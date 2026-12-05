import { describe, expect, it } from 'vitest';
import type { Operation, ReasonTemplate, Student } from '../types';
import {
  formatFriendlyMSK,
  getRecentBatches,
  getTodayStudentDeltas,
  groupHasAccrualToday,
  pickDefaultQuickAccrualReason,
  pickDefaultShopReason,
  resolveOperationDisplay,
} from './derived';

function makeStudent(overrides: Partial<Student> & { id: string; full_name: string }): Student {
  return {
    first_name: '',
    last_name: '',
    patronymic: '',
    group_name: 'Олимп-1',
    parent_phone: '',
    birth_date: '',
    balance: 20,
    status: 'active',
    created_at: '2026-09-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeOp(
  overrides: Partial<Operation> & { id: string; student_id: string; op_type: Operation['op_type']; amount: number },
): Operation {
  return {
    reason_id: 1,
    comment: '',
    author_name: 'Учитель',
    source_op_type: null,
    idempotency_key: `idem:${overrides.id}`,
    correction_of_id: null,
    bulk_key: null,
    created_at: '2026-12-05T10:00:00.000Z', // 13:00 MSK
    ...overrides,
  };
}

const SEED_REASONS: ReasonTemplate[] = [
  { id: 1, label: 'За занятие', kind: 'accrual', default_amount: 4, is_active: true, is_quick: true },
  { id: 2, label: 'Активность', kind: 'accrual', default_amount: 5, is_active: true, is_quick: true },
  { id: 3, label: 'Прочее', kind: 'any', default_amount: 5, is_active: true, is_quick: false },
  { id: 4, label: 'Конкурс', kind: 'accrual', default_amount: 20, is_active: true, is_quick: false },
  { id: 7, label: 'Штраф', kind: 'write_off', default_amount: 5, is_active: true, is_quick: true },
  { id: 8, label: 'Нарушение', kind: 'write_off', default_amount: 10, is_active: true, is_quick: false },
];

describe('derived.ts — MSK deltas, reversals, recent batches & smart pickers', () => {
  describe('getTodayStudentDeltas', () => {
    it('считает суммарную дельту за сегодня по МСК (UTC+3), учитывая отмены и игнорируя вчера', () => {
      // now = 2026-12-05 15:00 MSK (12:00 UTC)
      const now = new Date('2026-12-05T12:00:00.000Z');
      const ops: Operation[] = [
        // Вчера по МСК: 2026-12-04 23:59 MSK = 2026-12-04T20:59:00Z -> игнорируется
        makeOp({ id: 'o0', student_id: 's1', op_type: 'accrual', amount: 100, created_at: '2026-12-04T20:59:59.000Z' }),
        // Сегодня по МСК: 2026-12-05 00:01 MSK = 2026-12-04T21:01:00Z -> включается
        makeOp({ id: 'o1', student_id: 's1', op_type: 'accrual', amount: 4, created_at: '2026-12-04T21:01:00.000Z' }),
        makeOp({ id: 'o2', student_id: 's1', op_type: 'accrual', amount: 5, created_at: '2026-12-05T09:00:00.000Z' }),
        makeOp({ id: 'o3', student_id: 's1', op_type: 'write_off', amount: 3, created_at: '2026-12-05T10:00:00.000Z' }),
        // У s2 начисление и сразу отмена -> итого 0, не попадает в Map
        makeOp({ id: 'o4', student_id: 's2', op_type: 'accrual', amount: 4, created_at: '2026-12-05T09:00:00.000Z' }),
        makeOp({
          id: 'o5',
          student_id: 's2',
          op_type: 'reversal',
          amount: 4,
          source_op_type: 'accrual',
          correction_of_id: 'o4',
          created_at: '2026-12-05T09:05:00.000Z',
        }),
        // У s3 списание -50
        makeOp({ id: 'o6', student_id: 's3', op_type: 'write_off', amount: 50, created_at: '2026-12-05T11:00:00.000Z' }),
      ];

      const deltas = getTodayStudentDeltas(ops, now);
      expect(deltas.get('s1')).toBe(6);
      expect(deltas.has('s2')).toBe(false);
      expect(deltas.get('s3')).toBe(-50);
    });
  });

  describe('groupHasAccrualToday', () => {
    const now = new Date('2026-12-05T12:00:00.000Z');
    const students = [
      makeStudent({ id: 's1', full_name: 'Алиса', group_name: 'Олимп-1' }),
      makeStudent({ id: 's2', full_name: 'Боб', group_name: 'Питон-1' }),
    ];

    it('возвращает true при активном начислении сегодня в группе и false, если оно отменено или было вчера', () => {
      const activeToday = [
        makeOp({ id: 'a1', student_id: 's1', op_type: 'accrual', amount: 4, created_at: '2026-12-05T09:00:00.000Z' }),
      ];
      expect(groupHasAccrualToday(activeToday, students, 'Олимп-1', now)).toBe(true);
      expect(groupHasAccrualToday(activeToday, students, 'Питон-1', now)).toBe(false);

      // Если начисление отменено — не считается
      const reversedToday = [
        ...activeToday,
        makeOp({
          id: 'r1',
          student_id: 's1',
          op_type: 'reversal',
          amount: 4,
          source_op_type: 'accrual',
          correction_of_id: 'a1',
          created_at: '2026-12-05T09:10:00.000Z',
        }),
      ];
      expect(groupHasAccrualToday(reversedToday, students, 'Олимп-1', now)).toBe(false);

      // Вчерашнее начисление и сегодняшнее списание не дают true
      const yesterdayAndWriteOff = [
        makeOp({ id: 'y1', student_id: 's1', op_type: 'accrual', amount: 4, created_at: '2026-12-04T15:00:00.000Z' }),
        makeOp({ id: 'w1', student_id: 's1', op_type: 'write_off', amount: 10, created_at: '2026-12-05T10:00:00.000Z' }),
      ];
      expect(groupHasAccrualToday(yesterdayAndWriteOff, students, 'Олимп-1', now)).toBe(false);
    });
  });

  describe('resolveOperationDisplay', () => {
    const reasonById = new Map(SEED_REASONS.map((r) => [r.id, r.label]));

    it('резолвит Tauri Rust отмену (reason_id=null, "Reversal of <uuid>") в русскую причину и комментарий оригинала', () => {
      const orig = makeOp({
        id: '844280ad-1111',
        student_id: 's1',
        op_type: 'accrual',
        amount: 4,
        reason_id: 1,
        comment: 'Урок №5',
      });
      const tauriRev = makeOp({
        id: 'rev-1',
        student_id: 's1',
        op_type: 'reversal',
        amount: 4,
        reason_id: null,
        source_op_type: 'accrual',
        correction_of_id: orig.id,
        comment: 'Reversal of 844280ad-1111',
      });
      const opById = new Map([
        [orig.id, orig],
        [tauriRev.id, tauriRev],
      ]);

      expect(resolveOperationDisplay(tauriRev, opById, reasonById)).toEqual({
        label: 'Отмена: За занятие',
        comment: 'Урок №5',
        isPlus: false,
      });
    });

    it('резолвит отмену списания как isPlus=true и убирает дубль "Отмена:" из memoryBackend', () => {
      const orig = makeOp({
        id: 'w-1',
        student_id: 's1',
        op_type: 'write_off',
        amount: 5,
        reason_id: 7,
        comment: 'Шумел',
      });
      const memRev = makeOp({
        id: 'rev-2',
        student_id: 's1',
        op_type: 'reversal',
        amount: 5,
        reason_id: 7,
        source_op_type: 'write_off',
        correction_of_id: orig.id,
        comment: 'Отмена: Шумел',
      });
      const opById = new Map([
        [orig.id, orig],
        [memRev.id, memRev],
      ]);

      expect(resolveOperationDisplay(memRev, opById, reasonById)).toEqual({
        label: 'Отмена: Штраф',
        comment: 'Шумел',
        isPlus: true,
      });
    });

    it('корректно обрабатывает обычные начисления/списания без reason_id', () => {
      const op = makeOp({ id: 'x1', student_id: 's1', op_type: 'accrual', amount: 10, reason_id: null, comment: '  Бонус  ' });
      expect(resolveOperationDisplay(op, new Map([[op.id, op]]), reasonById)).toEqual({
        label: 'Начисление',
        comment: 'Бонус',
        isPlus: true,
      });
    });
  });

  describe('getRecentBatches', () => {
    it('группирует массовые операции по bulk_key, исключает reversal и undo:*, считает reversedCount и activeOpIds', () => {
      const students = [
        makeStudent({ id: 's1', full_name: 'Алиса', group_name: 'Олимп-1', status: 'active' }),
        makeStudent({ id: 's2', full_name: 'Боб', group_name: 'Олимп-1', status: 'active' }),
        makeStudent({ id: 's3', full_name: 'Вика', group_name: 'Олимп-1', status: 'archived' }),
      ];
      const ops: Operation[] = [
        makeOp({ id: 'b1', student_id: 's2', op_type: 'accrual', amount: 4, reason_id: 1, bulk_key: 'bk-1', created_at: '2026-12-05T10:00:00.000Z' }),
        makeOp({ id: 'b2', student_id: 's1', op_type: 'accrual', amount: 4, reason_id: 1, bulk_key: 'bk-1', created_at: '2026-12-05T10:00:01.000Z' }),
        makeOp({ id: 'b3', student_id: 's3', op_type: 'accrual', amount: 4, reason_id: 1, bulk_key: 'bk-1', created_at: '2026-12-05T10:00:02.000Z' }),
        // Отмена только Боба (b1)
        makeOp({
          id: 'rev-b1',
          student_id: 's2',
          op_type: 'reversal',
          amount: 4,
          source_op_type: 'accrual',
          correction_of_id: 'b1',
          bulk_key: 'undo:bk-1',
          created_at: '2026-12-05T10:05:00.000Z',
        }),
        // Более новая одиночная операция
        makeOp({ id: 'single-1', student_id: 's1', op_type: 'write_off', amount: 15, reason_id: 3, bulk_key: null, created_at: '2026-12-05T11:00:00.000Z' }),
      ];

      const batches = getRecentBatches(ops, students, SEED_REASONS, 8);
      expect(batches).toHaveLength(2);

      // Первый — новейшая одиночная
      expect(batches[0].key).toBe('single-1');
      expect(batches[0].isBulk).toBe(false);
      expect(batches[0].opType).toBe('write_off');
      expect(batches[0].reasonLabel).toBe('Прочее');
      expect(batches[0].amount).toBe(15);
      expect(batches[0].activeOpIds).toEqual(['single-1']);

      // Второй — массовый батч bk-1
      const bulk = batches[1];
      expect(bulk.key).toBe('bk-1');
      expect(bulk.isBulk).toBe(true);
      expect(bulk.groupName).toBe('Олимп-1');
      expect(bulk.reasonId).toBe(1);
      expect(bulk.reasonLabel).toBe('За занятие');
      expect(bulk.amount).toBe(4);
      expect(bulk.reversedCount).toBe(1);
      // s3 в архиве, b1 уже отменён -> activeOpIds содержит только b2 (Алиса)
      expect(bulk.activeOpIds).toEqual(['b2']);
      // Сортировка детей по алфавиту
      expect(bulk.items.map((i) => i.studentName)).toEqual(['Алиса', 'Боб', 'Вика']);
    });

    it('для разнородного батча суммирует amount и ставит groupName=null если разные группы', () => {
      const students = [
        makeStudent({ id: 's1', full_name: 'Алиса', group_name: 'Олимп-1' }),
        makeStudent({ id: 's2', full_name: 'Боб', group_name: 'Питон-1' }),
      ];
      const ops = [
        makeOp({ id: 'm1', student_id: 's1', op_type: 'write_off', amount: 30, reason_id: 3, bulk_key: 'bk-shop' }),
        makeOp({ id: 'm2', student_id: 's2', op_type: 'write_off', amount: 50, reason_id: 7, bulk_key: 'bk-shop' }),
      ];

      const [batch] = getRecentBatches(ops, students, SEED_REASONS);
      expect(batch.amount).toBe(80);
      expect(batch.groupName).toBeNull();
      expect(batch.reasonLabel).toBe('Разные причины');
    });
  });

  describe('pickDefaultQuickAccrualReason', () => {
    it('по умолчанию выбирает первую быструю accrual кроме «За занятие» (Активность +5)', () => {
      expect(pickDefaultQuickAccrualReason(SEED_REASONS)?.label).toBe('Активность');
    });

    it('уважает preferredId если причина активна и совместима, иначе падает на умный дефолт', () => {
      expect(pickDefaultQuickAccrualReason(SEED_REASONS, 4)?.label).toBe('Конкурс');
      // Штраф несовместим с accrual -> fallback на Активность
      expect(pickDefaultQuickAccrualReason(SEED_REASONS, 7)?.label).toBe('Активность');
      // Несуществующий ID -> fallback на Активность
      expect(pickDefaultQuickAccrualReason(SEED_REASONS, 999)?.label).toBe('Активность');
    });

    it('падает на «За занятие», если других быстрых accrual нет', () => {
      const onlyLesson = SEED_REASONS.filter((r) => r.id === 1 || r.id === 7);
      expect(pickDefaultQuickAccrualReason(onlyLesson)?.label).toBe('За занятие');
    });
  });

  describe('pickDefaultShopReason', () => {
    it('на стартовой базе пропускает «Штраф»/«Нарушение» и выбирает «Прочее»', () => {
      expect(pickDefaultShopReason(SEED_REASONS)?.label).toBe('Прочее');
    });

    it('при наличии пользовательских призов выбирает сначала is_quick приз, иначе обычный приз', () => {
      const withPrize: ReasonTemplate[] = [
        ...SEED_REASONS,
        { id: 9, label: 'Наклейка', kind: 'write_off', default_amount: 15, is_active: true, is_quick: false },
        { id: 10, label: 'Брелок', kind: 'write_off', default_amount: 50, is_active: true, is_quick: true },
      ];
      expect(pickDefaultShopReason(withPrize)?.label).toBe('Брелок');

      const withNonQuickPrize: ReasonTemplate[] = [
        ...SEED_REASONS,
        { id: 9, label: 'Наклейка', kind: 'write_off', default_amount: 15, is_active: true, is_quick: false },
      ];
      expect(pickDefaultShopReason(withNonQuickPrize)?.label).toBe('Наклейка');
    });
  });

  describe('formatFriendlyMSK', () => {
    // now = 2026-12-05 18:00 MSK (15:00 UTC)
    const now = new Date('2026-12-05T15:00:00.000Z');

    it('форматирует Сегодня, Вчера, дату этого года и другого года по МСК', () => {
      expect(formatFriendlyMSK('2026-12-05T13:40:00.000Z', now)).toBe('Сегодня, 16:40');
      // 2026-12-04 15:10 MSK = 12:10 UTC
      expect(formatFriendlyMSK('2026-12-04T12:10:00.000Z', now)).toBe('Вчера, 15:10');
      // Переход полуночи МСК: 2026-12-04 21:05 UTC = 2026-12-05 00:05 MSK -> Сегодня!
      expect(formatFriendlyMSK('2026-12-04T21:05:00.000Z', now)).toBe('Сегодня, 00:05');
      // 27 сен 2026, 19:33 MSK = 16:33 UTC
      expect(formatFriendlyMSK('2026-09-27T16:33:00.000Z', now)).toBe('27 сен, 19:33');
      // Другой год
      expect(formatFriendlyMSK('2025-05-09T09:05:00.000Z', now)).toBe('9 мая 2025, 12:05');
    });
  });
});
