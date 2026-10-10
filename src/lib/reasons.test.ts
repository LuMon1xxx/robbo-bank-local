import { beforeEach, describe, expect, it } from 'vitest';
import { createLocalRepo, type LocalRepo } from './localRepo';

let repo: LocalRepo;

beforeEach(() => {
  repo = createLocalRepo();
  repo.reset();
});

describe('reasons CRUD (раздел Причины)', () => {
  it('1. сиды на месте: 8 причин, id стабильны', () => {
    const reasons = repo.listReasons();
    expect(reasons).toHaveLength(8);
    expect(reasons.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(reasons.every((r) => r.is_active)).toBe(true);
  });

  it('2. create: id = max+1, активна сразу', () => {
    const r = repo.createReason({ label: 'Хакатон', kind: 'accrual', default_amount: 25 });
    expect(r.id).toBe(9);
    expect(r.is_active).toBe(true);
    expect(repo.listReasons()).toHaveLength(9);
  });

  it('3. create: валидация названия/вида/суммы/дублей', () => {
    expect(() => repo.createReason({ label: '', kind: 'accrual', default_amount: 5 })).toThrow();
    expect(() => repo.createReason({ label: 'X', kind: 'oops' as never, default_amount: 5 })).toThrow();
    expect(() => repo.createReason({ label: 'X', kind: 'accrual', default_amount: 0 })).toThrow();
    expect(() => repo.createReason({ label: 'X', kind: 'accrual', default_amount: 100001 })).toThrow();
    expect(() => repo.createReason({ label: 'Конкурс', kind: 'accrual', default_amount: 5 })).toThrow();
    expect(() => repo.createReason({ label: 'конкурс', kind: 'accrual', default_amount: 5 })).toThrow();
  });

  it('4. update: название/вид/сумма меняются, история не трогается', () => {
    const st = repo.createStudent({ full_name: 'Иванов Иван', first_name: 'Иван', last_name: 'Иванов' });
    repo.addOperation({ student_id: st.id, op_type: 'accrual', amount: 20, reason_id: 4 });
    const updated = repo.updateReason(4, { label: 'Суперконкурс', kind: 'accrual', default_amount: 50 });
    expect(updated.label).toBe('Суперконкурс');
    expect(updated.default_amount).toBe(50);
    const ops = repo.listOperations({ student_id: st.id });
    expect(ops[0].reason_id).toBe(4);
    expect(ops[0].amount).toBe(20);
  });

  it('5. setReasonActive: скрытие не удаляет', () => {
    repo.setReasonActive(4, false);
    expect(repo.listReasons().find((r) => r.id === 4)?.is_active).toBe(false);
    expect(repo.listReasons()).toHaveLength(8);
    repo.setReasonActive(4, true);
    expect(repo.listReasons().find((r) => r.id === 4)?.is_active).toBe(true);
  });

  it('6. delete: неиспользуемая удаляется, id переиспользуются через max+1', () => {
    const r = repo.createReason({ label: 'Временная', kind: 'any', default_amount: 1 });
    repo.deleteReason(r.id);
    expect(repo.listReasons().some((x) => x.id === r.id)).toBe(false);
    expect(() => repo.deleteReason(999)).toThrow();
  });

  it('7. delete: используемая в операциях — запрет', () => {
    const st = repo.createStudent({ full_name: 'Петров Пётр', first_name: 'Пётр', last_name: 'Петров' });
    repo.addOperation({ student_id: st.id, op_type: 'accrual', amount: 20, reason_id: 4 });
    expect(repo.reasonUsage(4)).toEqual({ operations: 1, presets: 0 });
    expect(() => repo.deleteReason(4)).toThrow(/in use/);
    expect(repo.listReasons().some((r) => r.id === 4)).toBe(true);
  });

  it('8. delete: используемая в пресетах — запрет', () => {
    repo.createPreset({ label: 'Мой конкурс', amount: 20, reason_id: 4 });
    expect(repo.reasonUsage(4)).toEqual({ operations: 0, presets: 1 });
    expect(() => repo.deleteReason(4)).toThrow(/in use/);
  });

  it('9. все выключены — валидное состояние (диалоги покажут «нет причин»), список не схлопывается в сиды', () => {
    for (const r of repo.listReasons()) repo.setReasonActive(r.id, false);
    const dump = repo.exportJson();
    const repo2 = createLocalRepo();
    repo2.reset();
    repo2.importJson(dump);
    expect(repo2.listReasons()).toHaveLength(8);
    expect(repo2.listReasons().every((r) => !r.is_active)).toBe(true);
  });

  it('10. round-trip сохраняет новые причины', () => {
    repo.createReason({ label: 'Хакатон', kind: 'accrual', default_amount: 25 });
    const dump = repo.exportJson();
    const repo2 = createLocalRepo();
    repo2.reset();
    repo2.importJson(dump);
    expect(repo2.listReasons()).toHaveLength(9);
    expect(repo2.listReasons().find((r) => r.id === 9)?.label).toBe('Хакатон');
  });

  it('11. update: смена kind у используемой в операциях — запрет', () => {
    const st = repo.createStudent({ full_name: 'Петров Пётр', first_name: 'Пётр', last_name: 'Петров' });
    repo.addOperation({ student_id: st.id, op_type: 'accrual', amount: 20, reason_id: 4 });
    expect(() =>
      repo.updateReason(4, { label: 'Конкурс', kind: 'write_off', default_amount: 20 }),
    ).toThrow(/kind cannot be changed while in use/);
    expect(repo.listReasons().find((r) => r.id === 4)?.kind).toBe('accrual');
  });

  it('12. update: смена kind у используемой в пресетах — запрет', () => {
    repo.createPreset({ label: 'Мой конкурс', amount: 20, reason_id: 4 });
    expect(() =>
      repo.updateReason(4, { label: 'Конкурс', kind: 'any', default_amount: 20 }),
    ).toThrow(/kind cannot be changed while in use/);
  });

  it('13. update: смена kind у неиспользуемой — ок; label/сумма у используемой — свободно', () => {
    const r = repo.createReason({ label: 'Временная', kind: 'accrual', default_amount: 5 });
    const changed = repo.updateReason(r.id, {
      label: 'Временная',
      kind: 'write_off',
      default_amount: 5,
    });
    expect(changed.kind).toBe('write_off');
    // label и default_amount у используемой меняются свободно (kind тот же).
    const st = repo.createStudent({ full_name: 'Сидоров Сидр' });
    repo.addOperation({ student_id: st.id, op_type: 'accrual', amount: 20, reason_id: 4 });
    const renamed = repo.updateReason(4, {
      label: 'Суперконкурс',
      kind: 'accrual',
      default_amount: 50,
    });
    expect(renamed.label).toBe('Суперконкурс');
    expect(renamed.default_amount).toBe(50);
  });
});
