import { beforeEach, describe, expect, it } from 'vitest';
import { createLocalRepo, type LocalRepo } from './localRepo';

let repo: LocalRepo;
let studentId: string;

beforeEach(() => {
  repo = createLocalRepo();
  repo.reset();
  studentId = repo.createStudent({ full_name: 'Иванов Иван Иванович' }).id;
});

describe('localRepo invariants (WP0)', () => {
  it('1. accrual increases balance', () => {
    repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 20 });
    expect(repo.getStudent(studentId)?.balance).toBe(20);
  });

  it('2. write_off happy path decreases balance', () => {
    repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 20 });
    repo.addOperation({ student_id: studentId, op_type: 'write_off', amount: 7 });
    expect(repo.getStudent(studentId)?.balance).toBe(13);
  });

  it('3. write_off above balance fails', () => {
    repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 5 });
    expect(() =>
      repo.addOperation({ student_id: studentId, op_type: 'write_off', amount: 6 }),
    ).toThrow();
    expect(repo.getStudent(studentId)?.balance).toBe(5);
  });

  it('4. reversal restores balance', () => {
    const op = repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 20 });
    repo.reverseOperation(op.id);
    expect(repo.getStudent(studentId)?.balance).toBe(0);
  });

  it('5. double reversal fails', () => {
    const op = repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 20 });
    repo.reverseOperation(op.id);
    expect(() => repo.reverseOperation(op.id)).toThrow();
  });

  it('6. reversal of a reversal fails', () => {
    const op = repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 20 });
    const rev = repo.reverseOperation(op.id);
    expect(() => repo.reverseOperation(rev.id)).toThrow();
  });

  it('7. reversal of archived student fails', () => {
    const op = repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 20 });
    repo.archiveStudent(studentId);
    expect(() => repo.reverseOperation(op.id)).toThrow();
  });

  it('8. bulk accrual is atomic (all-or-nothing)', () => {
    const s2 = repo.createStudent({ full_name: 'Петров Пётр Петрович' }).id;
    expect(() =>
      repo.bulkAccrual([
        { student_id: studentId, amount: 10 },
        { student_id: s2, amount: 0 }, // invalid amount -> whole batch must fail
      ]),
    ).toThrow();
    expect(repo.getStudent(studentId)?.balance).toBe(0);
    expect(repo.getStudent(s2)?.balance).toBe(0);
    expect(repo.listOperations()).toHaveLength(0);
  });

  it('9. amount boundaries: 1 and 100000 ok; 0, 100001 and non-int fail', () => {
    repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 1 });
    repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 100000 });
    expect(repo.getStudent(studentId)?.balance).toBe(100001);
    for (const bad of [0, -5, 100001, 2.5, Number.NaN]) {
      expect(() =>
        repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: bad }),
      ).toThrow();
    }
  });

  it('10. reversing an accrual may drive balance negative (allowed)', () => {
    const acc = repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 10 });
    repo.addOperation({ student_id: studentId, op_type: 'write_off', amount: 10 });
    repo.reverseOperation(acc.id);
    expect(repo.getStudent(studentId)?.balance).toBe(-10);
  });

  it('11. full_name is required; group_name max 10 chars', () => {
    expect(() => repo.createStudent({ full_name: '   ' })).toThrow();
    expect(() =>
      repo.createStudent({ full_name: 'Сидоров Сидор', group_name: '12345678901' }),
    ).toThrow();
    const ok = repo.createStudent({ full_name: 'Сидоров Сидор', group_name: '1234567890' });
    expect(ok.group_name).toBe('1234567890');
  });

  it('12. export/import round-trip preserves data', () => {
    repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 15 });
    const dump = repo.exportJson();
    const repo2 = createLocalRepo();
    repo2.importJson(dump);
    expect(repo2.getStudent(studentId)?.balance).toBe(15);
    expect(repo2.listOperations()).toHaveLength(1);
  });

  it('13. accrual to archived student fails', () => {
    repo.archiveStudent(studentId);
    expect(() =>
      repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 10 }),
    ).toThrow(/archived/);
    expect(repo.listOperations()).toHaveLength(0);
  });

  it('14. write_off to archived student fails', () => {
    repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 10 });
    repo.archiveStudent(studentId);
    expect(() =>
      repo.addOperation({ student_id: studentId, op_type: 'write_off', amount: 5 }),
    ).toThrow(/archived/);
    expect(repo.getStudent(studentId)?.balance).toBe(10);
  });

  it('15. bulk with archived student fails atomically (nothing applied)', () => {
    const s2 = repo.createStudent({ full_name: 'Петров Пётр Петрович' }).id;
    repo.archiveStudent(s2);
    expect(() =>
      repo.bulkAccrual([
        { student_id: studentId, amount: 10 },
        { student_id: s2, amount: 10 },
      ]),
    ).toThrow(/archived/);
    expect(repo.getStudent(studentId)?.balance).toBe(0);
    expect(repo.listOperations()).toHaveLength(0);
  });
});

describe('localRepo bulkKey + bulkReverse (P2)', () => {
  it('16. повтор с тем же bulkKey → те же id, балансы не изменились', () => {
    const s2 = repo.createStudent({ full_name: 'Петров Пётр Петрович' }).id;
    const first = repo.bulkAccrual(
      [
        { student_id: studentId, amount: 10 },
        { student_id: s2, amount: 7 },
      ],
      { bulkKey: 'lesson-2026-10-10' },
    );
    expect(first).toHaveLength(2);
    expect(first[0].bulk_key).toBe('lesson-2026-10-10');
    expect(repo.getStudent(studentId)?.balance).toBe(10);
    expect(repo.getStudent(s2)?.balance).toBe(7);

    const second = repo.bulkAccrual(
      [
        { student_id: studentId, amount: 10 },
        { student_id: s2, amount: 7 },
      ],
      { bulkKey: 'lesson-2026-10-10' },
    );
    expect(second.map((o) => o.id)).toEqual(first.map((o) => o.id));
    expect(repo.getStudent(studentId)?.balance).toBe(10);
    expect(repo.getStudent(s2)?.balance).toBe(7);
    expect(repo.listOperations()).toHaveLength(2);
  });

  it('17. частичное совпадение bulkKey → throw (батч не применён)', () => {
    const s2 = repo.createStudent({ full_name: 'Петров Пётр Петрович' }).id;
    repo.bulkAccrual([{ student_id: studentId, amount: 10 }], { bulkKey: 'K1' });
    expect(() =>
      repo.bulkAccrual(
        [
          { student_id: studentId, amount: 10 },
          { student_id: s2, amount: 5 },
        ],
        { bulkKey: 'K1' },
      ),
    ).toThrow(/partially applied/);
    expect(repo.getStudent(s2)?.balance).toBe(0);
    expect(repo.listOperations()).toHaveLength(1);
  });

  it('18. без bulkKey поведение как раньше: дубль idempotency_key → throw', () => {
    repo.bulkAccrual([{ student_id: studentId, amount: 10, idempotency_key: 'dup' }]);
    expect(() =>
      repo.bulkAccrual([{ student_id: studentId, amount: 10, idempotency_key: 'dup' }]),
    ).toThrow(/already exists/);
  });

  it('19. bulkReverse валидного батча: балансы в ноль, bulk_key undo-префикс', () => {
    const s2 = repo.createStudent({ full_name: 'Петров Пётр Петрович' }).id;
    const ops = repo.bulkAccrual(
      [
        { student_id: studentId, amount: 10 },
        { student_id: s2, amount: 7 },
      ],
      { bulkKey: 'lesson-1' },
    );
    const { reversed, skipped } = repo.bulkReverse(
      ops.map((o) => o.id),
      'Учитель',
    );
    expect(skipped).toEqual([]);
    expect(reversed).toHaveLength(2);
    expect(reversed.every((r) => r.op_type === 'reversal')).toBe(true);
    expect(reversed.every((r) => r.source_op_type === 'accrual')).toBe(true);
    expect(reversed.every((r) => r.reason_id === null)).toBe(true);
    expect(reversed.every((r) => r.bulk_key === 'undo:lesson-1')).toBe(true);
    expect(repo.getStudent(studentId)?.balance).toBe(0);
    expect(repo.getStudent(s2)?.balance).toBe(0);
  });

  it('20. bulkReverse скипает архивного/уже-отменённого/неизвестного с report', () => {
    const s2 = repo.createStudent({ full_name: 'Петров Пётр Петрович' }).id;
    const [op1, op2] = repo.bulkAccrual([
      { student_id: studentId, amount: 10 },
      { student_id: s2, amount: 7 },
    ]);
    repo.archiveStudent(s2);
    const res = repo.bulkReverse([op1.id, op2.id, 'no-such-id']);
    expect(res.reversed.map((r) => r.correction_of_id)).toEqual([op1.id]);
    expect(res.skipped).toHaveLength(2);
    expect(res.skipped.map((s) => s.id).sort()).toEqual(['no-such-id', op2.id].sort());
    // Уже отменённый — второй проход скипает всё.
    const res2 = repo.bulkReverse([op1.id]);
    expect(res2.reversed).toEqual([]);
    expect(res2.skipped).toHaveLength(1);
    expect(res2.skipped[0].reason).toMatch(/already reversed/);
  });

  it('21. bulkReverse пустого входа → пустой результат', () => {
    expect(repo.bulkReverse([])).toEqual({ reversed: [], skipped: [] });
  });

  it('22. лимит комментария 5000: addOperation и bulkAccrual reject', () => {
    const long = 'к'.repeat(5001);
    expect(() =>
      repo.addOperation({ student_id: studentId, op_type: 'accrual', amount: 5, comment: long }),
    ).toThrow(/at most 5000/);
    expect(() =>
      repo.bulkAccrual([{ student_id: studentId, amount: 5, comment: long }]),
    ).toThrow(/at most 5000/);
    expect(repo.listOperations()).toHaveLength(0);
    // Ровно 5000 — ок.
    repo.addOperation({
      student_id: studentId,
      op_type: 'accrual',
      amount: 5,
      comment: 'к'.repeat(5000),
    });
    expect(repo.listOperations()).toHaveLength(1);
  });
});
