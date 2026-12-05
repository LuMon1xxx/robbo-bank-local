import { beforeEach, describe, expect, it } from 'vitest';
import testBackupRaw from '../../robbo-test-data.json?raw';
import { reconcileBalances } from '../domain/reports';
import { ApiClientError } from '../types';
import { createMemoryBackend, type MemoryBackend } from './memoryBackend';

let backend: MemoryBackend;

beforeEach(() => {
  backend = createMemoryBackend();
});

describe('memoryBackend · students & groups invariants', () => {
  it('create/update/archive/restore student + group counts', async () => {
    const { student: s, groups } = await backend.createStudent({
      full_name: 'Иванов Иван',
      group_name: 'А-1',
    });
    expect(groups.find((g) => g.name === 'А-1')?.count).toBe(1);

    const upd = await backend.updateStudent(s.id, {
      full_name: 'Петров Пётр',
      group_name: 'Б-2',
      parent_phone: '+79001112233',
    });
    expect(upd.student.full_name).toBe('Петров Пётр');
    expect(upd.groups.find((g) => g.name === 'А-1')?.count).toBe(0);
    expect(upd.groups.find((g) => g.name === 'Б-2')?.count).toBe(1);

    const arch = await backend.archiveStudent(s.id);
    expect(arch.student.status).toBe('archived');
    expect(arch.groups.find((g) => g.name === 'Б-2')?.count).toBe(0);

    const rest = await backend.restoreStudent(s.id);
    expect(rest.student.status).toBe('active');
    expect(rest.groups.find((g) => g.name === 'Б-2')?.count).toBe(1);
  });

  it('bulkCreateStudents / bulkMoveStudents / bulkArchiveStudents атомарны', async () => {
    await expect(
      backend.bulkCreateStudents([
        { full_name: 'Один', group_name: 'А-1' },
        { full_name: 'Два', group_name: '12345678901' },
      ]),
    ).rejects.toThrow(ApiClientError);
    expect((await backend.getBootstrapState()).students).toHaveLength(0);

    const created = await backend.bulkCreateStudents([
      { full_name: 'Один', group_name: 'А-1' },
      { full_name: 'Два', group_name: 'А-1' },
    ]);
    const ids = created.students.map((s) => s.id);

    await expect(backend.bulkMoveStudents([ids[0], 'missing-id'], 'Б-2')).rejects.toThrow(ApiClientError);
    expect((await backend.getBootstrapState()).students.every((s) => s.group_name === 'А-1')).toBe(true);

    const moved = await backend.bulkMoveStudents(ids, 'Б-2');
    expect(moved.students.every((s) => s.group_name === 'Б-2')).toBe(true);

    await expect(backend.bulkArchiveStudents([ids[0], 'missing-id'])).rejects.toThrow(ApiClientError);
    expect((await backend.getBootstrapState()).students.every((s) => s.status === 'active')).toBe(true);

    const archived = await backend.bulkArchiveStudents(ids);
    expect(archived.students.every((s) => s.status === 'archived')).toBe(true);
  });

  it('groups CRUD, расписание и rename/delete', async () => {
    await backend.createGroup('Г-1', { weekday: 'Пн', time: '18:00' });
    await expect(backend.createGroup('г-1')).rejects.toThrow(ApiClientError);
    await expect(backend.createGroup('Г-2', { weekday: 'Фнд' })).rejects.toThrow(ApiClientError);
    await expect(backend.createGroup('Г-2', { time: '25:99' })).rejects.toThrow(ApiClientError);

    const { student } = await backend.createStudent({ full_name: 'Ученик', group_name: 'Г-1' });
    const renamed = await backend.renameGroup('Г-1', 'Г-2');
    expect(renamed.students.find((s) => s.id === student.id)?.group_name).toBe('Г-2');
    expect(renamed.groups.find((g) => g.name === 'Г-2')).toMatchObject({ weekday: 'Пн', time: '18:00' });

    const deleted = await backend.deleteGroup('Г-2');
    expect(deleted.students.find((s) => s.id === student.id)?.group_name).toBe('');
    expect(deleted.groups.some((g) => g.name === 'Г-2')).toBe(false);
  });
});

describe('memoryBackend · operations, bulk & reversals', () => {
  it('addOperation: accrual/write_off/archived/limits/idempotency', async () => {
    const { student } = await backend.createStudent({ full_name: 'Иванов Иван' });

    const op1 = await backend.addOperation({
      student_id: student.id,
      op_type: 'accrual',
      amount: 20,
      reason_id: 1,
      idempotency_key: 'idem-1',
    });
    expect(op1.student.balance).toBe(20);

    // Повтор с тем же idempotency_key возвращает ту же операцию без второго списания/начисления
    const replay = await backend.addOperation({
      student_id: student.id,
      op_type: 'accrual',
      amount: 20,
      reason_id: 1,
      idempotency_key: 'idem-1',
    });
    expect(replay.operation.id).toBe(op1.operation.id);
    expect(replay.student.balance).toBe(20);

    await expect(
      backend.addOperation({ student_id: student.id, op_type: 'write_off', amount: 25 }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_BALANCE' });

    const wo = await backend.addOperation({
      student_id: student.id,
      op_type: 'write_off',
      amount: 7,
      reason_id: 7,
    });
    expect(wo.student.balance).toBe(13);

    await backend.archiveStudent(student.id);
    await expect(
      backend.addOperation({ student_id: student.id, op_type: 'accrual', amount: 5 }),
    ).rejects.toMatchObject({ code: 'ARCHIVED_STUDENT' });
  });

  it('bulkOperation: accrual и write_off атомарны + bulk_key idempotency', async () => {
    const { student: a } = await backend.createStudent({ full_name: 'Алиса' });
    const { student: b } = await backend.createStudent({ full_name: 'Боб' });

    const acc = await backend.bulkOperation({
      op_type: 'accrual',
      bulk_key: 'b1',
      items: [
        { student_id: a.id, amount: 10, reason_id: 1 },
        { student_id: b.id, amount: 5, reason_id: 1 },
      ],
    });
    expect(acc.operations).toHaveLength(2);
    expect(acc.students.find((s) => s.id === a.id)?.balance).toBe(10);
    expect(acc.students.find((s) => s.id === b.id)?.balance).toBe(5);

    // Повтор с тем же bulk_key -> replay
    const replay = await backend.bulkOperation({
      op_type: 'accrual',
      bulk_key: 'b1',
      items: [
        { student_id: a.id, amount: 10, reason_id: 1 },
        { student_id: b.id, amount: 5, reason_id: 1 },
      ],
    });
    expect(replay.operations.map((o) => o.id)).toEqual(acc.operations.map((o) => o.id));

    // Bulk write_off, где у Боба не хватает монет -> отказ ВСЕМ с details.insufficient
    try {
      await backend.bulkOperation({
        op_type: 'write_off',
        bulk_key: 'w1',
        items: [
          { student_id: a.id, amount: 8, reason_id: 7 },
          { student_id: b.id, amount: 8, reason_id: 7 },
        ],
      });
      expect.unreachable('should reject');
    } catch (e) {
      expect(e).toBeInstanceOf(ApiClientError);
      const err = e as ApiClientError;
      expect(err.code).toBe('INSUFFICIENT_BALANCE');
      expect((err.details as { insufficient: { student_id: string }[] }).insufficient.map((x) => x.student_id)).toEqual([
        b.id,
      ]);
    }
    const boot = await backend.getBootstrapState();
    expect(boot.students.find((s) => s.id === a.id)?.balance).toBe(10);
    expect(boot.students.find((s) => s.id === b.id)?.balance).toBe(5);

    // Валидный bulk write_off проходит
    const wo = await backend.bulkOperation({
      op_type: 'write_off',
      bulk_key: 'w2',
      items: [
        { student_id: a.id, amount: 4, reason_id: 7 },
        { student_id: b.id, amount: 4, reason_id: 7 },
      ],
    });
    expect(wo.students.find((s) => s.id === a.id)?.balance).toBe(6);
    expect(wo.students.find((s) => s.id === b.id)?.balance).toBe(1);
  });

  it('reverseOperation и bulkReverse (accrual & write_off, negative allowed, skip invalid)', async () => {
    const { student: a } = await backend.createStudent({ full_name: 'Алиса' });
    const { student: b } = await backend.createStudent({ full_name: 'Боб' });

    const accA = await backend.addOperation({ student_id: a.id, op_type: 'accrual', amount: 10 });
    await backend.addOperation({ student_id: a.id, op_type: 'write_off', amount: 10 });
    // Отмена accrual уводит в минус (разрешено)
    const revA = await backend.reverseOperation(accA.operation.id, 'Учитель');
    expect(revA.student.balance).toBe(-10);
    await expect(backend.reverseOperation(accA.operation.id)).rejects.toMatchObject({ code: 'ALREADY_REVERSED' });
    await expect(backend.reverseOperation(revA.operation.id)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    // bulkReverse для write_off
    await backend.addOperation({ student_id: b.id, op_type: 'accrual', amount: 20 });
    const woB = await backend.addOperation({
      student_id: b.id,
      op_type: 'write_off',
      amount: 6,
      bulk_key: 'bw-1',
    });
    const br = await backend.bulkReverse([woB.operation.id, woB.operation.id, 'no-such'], 'Учитель');
    expect(br.reversed).toHaveLength(1);
    expect(br.reversed[0].source_op_type).toBe('write_off');
    expect(br.reversed[0].bulk_key).toBe('undo:bw-1');
    expect(br.students[0].balance).toBe(20);
    expect(br.skipped).toHaveLength(2);
  });
});

describe('memoryBackend · reason_templates (is_quick & guards)', () => {
  it('сиды: 8 причин, из них 3 быстрые по умолчанию', async () => {
    const { reasons } = await backend.getBootstrapState();
    expect(reasons).toHaveLength(8);
    expect(reasons.filter((r) => r.is_quick).map((r) => r.label)).toEqual([
      'За занятие',
      'Активность',
      'Штраф',
    ]);
  });

  it('CRUD, toggle is_quick, блок смены kind и удаления при использовании', async () => {
    const created = await backend.createReason({
      label: 'Хакатон',
      kind: 'accrual',
      default_amount: 25,
      is_quick: true,
    });
    expect(created.is_quick).toBe(true);

    const toggled = await backend.setReasonQuick(created.id, false);
    expect(toggled.is_quick).toBe(false);

    const { student } = await backend.createStudent({ full_name: 'Иван' });
    await backend.addOperation({
      student_id: student.id,
      op_type: 'accrual',
      amount: 25,
      reason_id: created.id,
    });

    await expect(
      backend.updateReason(created.id, {
        label: 'Хакатон',
        kind: 'write_off',
        default_amount: 25,
      }),
    ).rejects.toMatchObject({ code: 'REASON_IN_USE' });

    await expect(backend.deleteReason(created.id)).rejects.toMatchObject({ code: 'REASON_IN_USE' });
  });
});

describe('memoryBackend · importBackupJson (v0.1.8 & robbo-test-data.json)', () => {
  it('импортирует robbo-test-data.json и чинит дрейф балансов если есть', async () => {
    const res = await backend.importBackupJson(testBackupRaw);
    expect(res.state.students.length).toBeGreaterThan(0);
    expect(res.state.reasons.length).toBeGreaterThanOrEqual(8);
    expect(reconcileBalances(res.state.students, res.state.operations)).toEqual([]);
  });

  it('мигрирует legacy presets при импорте и отвергает preset на write_off', async () => {
    const { student } = await backend.createStudent({ full_name: 'Тест' });
    await backend.addOperation({ student_id: student.id, op_type: 'accrual', amount: 15, reason_id: 1 });
    const dump = JSON.parse(await backend.exportBackupJson()) as Record<string, unknown>;
    dump.presets = [{ id: 'p1', label: 'Быстрый бонус', amount: 12, reason_id: 2 }];
    const imported = await backend.importBackupJson(JSON.stringify(dump));
    expect(imported.state.reasons.some((r) => r.label === 'Быстрый бонус' && r.is_quick)).toBe(true);

    // Невалидный preset с write_off-причиной 7 -> Level-1 reject, состояние не тронуто
    const badDump = JSON.parse(await backend.exportBackupJson()) as Record<string, unknown>;
    badDump.presets = [{ id: 'p2', label: 'Штрафной', amount: 5, reason_id: 7 }];
    const before = await backend.exportBackupJson();
    await expect(backend.importBackupJson(JSON.stringify(badDump))).rejects.toThrow(ApiClientError);
    expect(await backend.exportBackupJson()).toBe(before);
  });

  it('дрейф баланса чинится с repair_notes', async () => {
    const { student } = await backend.createStudent({ full_name: 'Иванов Иван' });
    await backend.addOperation({ student_id: student.id, op_type: 'accrual', amount: 20, reason_id: 1 });
    const dump = JSON.parse(await backend.exportBackupJson()) as { students: { balance: number }[] };
    dump.students[0].balance = 999;

    const res = await backend.importBackupJson(JSON.stringify(dump));
    expect(res.repair_notes).toHaveLength(1);
    expect(res.repair_notes[0]).toContain('999 → 20');
    expect(res.state.students[0].balance).toBe(20);
  });
});
