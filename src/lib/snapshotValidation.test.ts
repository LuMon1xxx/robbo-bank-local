/**
 * P2b: двухуровневая валидация снапшотов (structural reject vs drift repair).
 * Таблица битых JSON: каждый reject кроме drift-кейса, состояние не тронуто.
 * Плюс pickBootState (выбор стороны при загрузке) и getBootRepairNote.
 */
import { describe, expect, it } from 'vitest';
import {
  createLocalRepo,
  ValidationError,
  validateSnapshot,
  type DbState,
  type LocalRepo,
} from './localRepo';
import { getBootRepairNote, pickBootState } from './tauriBootstrap';

/** Валидный базовый снапшот: ученик + одно начисление 20 (баланс сходится). */
function makeRepo(): { repo: LocalRepo; snap: DbState } {
  const repo = createLocalRepo();
  repo.reset();
  const st = repo.createStudent({ full_name: 'Иванов Иван Иванович', group_name: 'A-1' });
  repo.addOperation({ student_id: st.id, op_type: 'accrual', amount: 20, reason_id: 1 });
  return { repo, snap: repo.getSnapshot() };
}

function clone(s: DbState): DbState {
  return JSON.parse(JSON.stringify(s)) as DbState;
}

describe('P2b: таблица битых JSON (importJson)', () => {
  const cases: { name: string; mutate: (s: DbState) => void; match: RegExp }[] = [
    {
      name: 'amount=0 у операции',
      mutate: (s) => {
        s.operations[0].amount = 0;
      },
      match: /amount must be between/,
    },
    {
      name: 'дубль idempotency_key',
      mutate: (s) => {
        s.operations.push({ ...s.operations[0], id: 'op-copy' });
      },
      match: /duplicate idempotency_key/,
    },
    {
      name: 'операция на несуществующего ученика',
      mutate: (s) => {
        s.operations[0].student_id = 'no-such-student';
      },
      match: /unknown student_id/,
    },
    {
      name: 'двойной reversal на одну цель',
      mutate: (s) => {
        const t = s.operations[0];
        const rev = (id: string) => ({
          id,
          student_id: t.student_id,
          op_type: 'reversal' as const,
          amount: t.amount,
          reason_id: null,
          comment: 'x',
          author_name: '',
          source_op_type: 'accrual' as const,
          idempotency_key: `k-${id}`,
          correction_of_id: t.id,
          bulk_key: null,
          created_at: t.created_at,
        });
        s.operations.push(rev('rev-1'), rev('rev-2'));
      },
      match: /operation was already reversed/,
    },
    {
      name: "reversal reversal'а",
      mutate: (s) => {
        const t = s.operations[0];
        s.operations.push({
          id: 'rev-1',
          student_id: t.student_id,
          op_type: 'reversal',
          amount: t.amount,
          reason_id: null,
          comment: 'x',
          author_name: '',
          source_op_type: 'accrual',
          idempotency_key: 'k-rev-1',
          correction_of_id: t.id,
          bulk_key: null,
          created_at: t.created_at,
        });
        s.operations.push({
          id: 'rev-2',
          student_id: t.student_id,
          op_type: 'reversal',
          amount: t.amount,
          reason_id: null,
          comment: 'y',
          author_name: '',
          source_op_type: 'reversal' as unknown as 'accrual',
          idempotency_key: 'k-rev-2',
          correction_of_id: 'rev-1',
          bulk_key: null,
          created_at: t.created_at,
        });
      },
      match: /cannot reverse a reversal operation/,
    },
    {
      name: 'preset на write_off-причину',
      mutate: (s) => {
        s.presets.push({ id: 'p1', label: 'Штрафной', amount: 5, reason_id: 7 });
      },
      match: /cannot be used for accrual/,
    },
    {
      name: 'дубль label причины (case-insensitive)',
      mutate: (s) => {
        s.reasons.push({
          id: 999,
          label: 'за занятие',
          kind: 'accrual',
          default_amount: 1,
          is_active: true,
        });
      },
      match: /reason already exists/,
    },
    {
      name: 'group_name длиннее 10',
      mutate: (s) => {
        s.students[0].group_name = '12345678901';
      },
      match: /group_name must be at most/,
    },
    {
      name: 'weekday мусор',
      mutate: (s) => {
        s.groups = [{ id: 1, name: 'A-1', weekday: 'Фнд', time: '' }];
      },
      match: /group weekday must be one of/,
    },
    {
      name: 'нет массивов students/operations',
      mutate: (s) => {
        (s as unknown as Record<string, unknown>)['students'] = null;
      },
      match: /missing students\/operations arrays/,
    },
    {
      name: 'дубль id ученика',
      mutate: (s) => {
        s.students.push({ ...s.students[0] });
      },
      match: /duplicate student id/,
    },
    {
      name: 'created_at ученика не парсится',
      mutate: (s) => {
        s.students[0].created_at = 'not-a-date';
      },
      match: /created_at is invalid/,
    },
    {
      name: 'время группы мусор',
      mutate: (s) => {
        s.groups = [{ id: 1, name: 'A-1', weekday: '', time: '99:99' }];
      },
      match: /group time must be HH:MM/,
    },
  ];

  for (const c of cases) {
    it(`reject: ${c.name} (состояние не тронуто)`, () => {
      const { repo, snap } = makeRepo();
      const broken = clone(snap);
      c.mutate(broken);
      const before = repo.getSnapshot();
      expect(() => repo.importJson(JSON.stringify(broken))).toThrow(ValidationError);
      try {
        repo.importJson(JSON.stringify(broken));
      } catch (e) {
        expect((e as Error).message).toMatch(c.match);
      }
      // Состояние не тронуто: слепок до/после совпадает.
      expect(repo.getSnapshot()).toEqual(before);
    });
  }

  it('drift balance≠Σ: НЕ reject, а repair + notes', () => {
    const { repo, snap } = makeRepo();
    const drifted = clone(snap);
    drifted.students[0].balance = 999;
    const before = repo.getSnapshot();
    expect(before.students[0].balance).toBe(20);
    let notes: string[] = [];
    expect(() => {
      notes = repo.importJson(JSON.stringify(drifted));
    }).not.toThrow();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('было 999');
    expect(notes[0]).toContain('стало 20');
    expect(notes[0]).toContain('Иванов Иван Иванович');
    expect(repo.getStudent(drifted.students[0].id)?.balance).toBe(20);
  });

  it('чистый импорт: notes пустые', () => {
    const { repo, snap } = makeRepo();
    expect(repo.importJson(JSON.stringify(snap))).toEqual([]);
  });

  it('>20 ошибок: полный список + счётчик `and N more`', () => {
    const { repo, snap } = makeRepo();
    const broken = clone(snap);
    for (let i = 0; i < 25; i++) {
      broken.students.push({
        id: `bad-${i}`,
        first_name: '',
        last_name: '',
        patronymic: '',
        full_name: '',
        group_name: '123456789012345',
        parent_phone: '',
        birth_date: '',
        balance: 1.5,
        status: 'weird' as unknown as 'active',
        created_at: 'junk',
      });
    }
    try {
      repo.importJson(JSON.stringify(broken));
      expect.unreachable('должен кинуть ValidationError');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      // Полный список на месте (первые ошибки видны)…
      expect((e as Error).message).toContain('full_name is required');
      // …и счётчик объёма.
      expect((e as Error).message).toMatch(/and \d+ more/);
    }
  });

  it('validateSnapshot: drift-запись {student_id, expected, actual}', () => {
    const { snap } = makeRepo();
    const drifted = clone(snap);
    drifted.students[0].balance = 5;
    const v = validateSnapshot(drifted);
    expect(v.errors).toEqual([]);
    expect(v.drift).toEqual([
      { student_id: drifted.students[0].id, expected: 20, actual: 5 },
    ]);
  });
});

describe('P2b: pickBootState', () => {
  /** Две валидные стороны; local свежее (created_at больше). */
  function sides(): { sqlite: DbState; local: DbState } {
    const a = makeRepo().snap;
    const b = clone(a);
    a.students[0].created_at = '2026-01-01T00:00:00.000Z';
    a.operations[0].created_at = '2026-01-01T00:00:00.000Z';
    b.students[0].created_at = '2026-06-01T00:00:00.000Z';
    b.operations[0].created_at = '2026-06-01T00:00:00.000Z';
    // Балансы обеих сторон честные (по 20), чтобы repaired был пуст.
    return { sqlite: a, local: b };
  }

  const invalid = (): DbState =>
    ({ students: 'junk', operations: [] }) as unknown as DbState;

  it('обе валидны: побеждает более свежая (local)', () => {
    const { sqlite, local } = sides();
    const pick = pickBootState(sqlite, local);
    expect(pick.source).toBe('local');
    expect(pick.state).toBe(local);
    expect(pick.repaired).toEqual([]);
  });

  it('обе валидны: побеждает более свежая (sqlite)', () => {
    const { sqlite, local } = sides();
    const pick = pickBootState(local, sqlite);
    expect(pick.source).toBe('sqlite');
    expect(pick.repaired).toEqual([]);
  });

  it('валидна одна (sqlite): она + drift-заметки пустые', () => {
    const { sqlite } = sides();
    const pick = pickBootState(sqlite, invalid());
    expect(pick.source).toBe('sqlite');
    expect(pick.state).toBe(sqlite);
    expect(pick.repaired).toEqual([]);
  });

  it('валидна одна (local): она', () => {
    const { local } = sides();
    const pick = pickBootState(invalid(), local);
    expect(pick.source).toBe('local');
    expect(pick.state).toBe(local);
  });

  it('обе битые: пустое + source seeded', () => {
    const pick = pickBootState(invalid(), invalid());
    expect(pick.source).toBe('seeded');
    expect(pick.state.students).toEqual([]);
    expect(pick.state.operations).toEqual([]);
    expect(pick.repaired).toEqual([]);
  });

  it('drift выбранной стороны: repaired с заметкой, state не чинен (лечит replaceAll)', () => {
    const { sqlite, local } = sides();
    local.students[0].balance = 100;
    const pick = pickBootState(sqlite, local);
    expect(pick.source).toBe('local');
    expect(pick.repaired).toHaveLength(1);
    expect(pick.repaired[0]).toContain('было 100');
    expect(pick.repaired[0]).toContain('стало 20');
    // pickBootState чистая: балансы не трогает, чинит replaceAll у вызывателя.
    expect(pick.state.students[0].balance).toBe(100);
  });

  it('getBootRepairNote: без boot — null, чтение очищает', () => {
    expect(getBootRepairNote()).toBeNull();
    expect(getBootRepairNote()).toBeNull();
  });
});
