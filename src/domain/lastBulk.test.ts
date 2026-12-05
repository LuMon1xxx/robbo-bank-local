import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLastBulk, LAST_BULK_KEY, loadLastBulk, saveLastBulk, type LastBulk } from './lastBulk';

function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => (m.has(k) ? (m.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
    removeItem: (k: string) => {
      m.delete(k);
    },
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  } as Storage;
}

let store: Storage;

beforeEach(() => {
  store = memStorage();
  vi.stubGlobal('localStorage', store);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function bulk(over: Partial<LastBulk> = {}): LastBulk {
  return {
    bulkKey: 'lesson-1',
    createdAt: new Date().toISOString(),
    op_type: 'accrual',
    reason_id: 1,
    amount: 5,
    author_name: 'Учитель',
    studentIds: ['s1', 's2'],
    opIds: ['op1', 'op2'],
    ...over,
  };
}

describe('lastBulk', () => {
  it('roundtrip: accrual и write_off', () => {
    const a = bulk({ op_type: 'accrual' });
    saveLastBulk(a);
    expect(loadLastBulk()).toEqual(a);

    const w = bulk({ op_type: 'write_off', reason_id: 7, amount: 10 });
    saveLastBulk(w);
    expect(loadLastBulk()).toEqual(w);
  });

  it('legacy v0.1.8 без op_type → по умолчанию accrual', () => {
    const legacy = {
      bulkKey: 'old-1',
      createdAt: new Date().toISOString(),
      reason_id: 1,
      amount: 4,
      author_name: 'Учитель',
      studentIds: ['s1'],
      opIds: ['op1'],
    };
    store.setItem(LAST_BULK_KEY, JSON.stringify(legacy));
    expect(loadLastBulk()?.op_type).toBe('accrual');
  });

  it('TTL 30 суток + битый JSON + clear', () => {
    const day = 24 * 3600 * 1000;
    saveLastBulk(bulk({ createdAt: new Date(Date.now() - 29 * day).toISOString() }));
    expect(loadLastBulk()).not.toBeNull();

    saveLastBulk(bulk({ createdAt: new Date(Date.now() - 31 * day).toISOString() }));
    expect(loadLastBulk()).toBeNull();
    expect(store.getItem(LAST_BULK_KEY)).toBeNull();

    store.setItem(LAST_BULK_KEY, '{broken');
    expect(loadLastBulk()).toBeNull();
    expect(store.getItem(LAST_BULK_KEY)).toBeNull();

    saveLastBulk(bulk());
    clearLastBulk();
    expect(loadLastBulk()).toBeNull();
  });
});
