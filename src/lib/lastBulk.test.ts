/**
 * P2: тесты lastBulk (слепок последнего bulk-батча).
 * node-окружение без localStorage — подменяем in-memory стабом.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLastBulk,
  LAST_BULK_KEY,
  loadLastBulk,
  saveLastBulk,
  type LastBulk,
} from './lastBulk';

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
    reason_id: 1,
    amount: 5,
    author_name: 'Учитель',
    studentIds: ['s1', 's2'],
    opIds: ['op1', 'op2'],
    ...over,
  };
}

describe('lastBulk', () => {
  it('roundtrip: save → load возвращает то же', () => {
    const b = bulk();
    saveLastBulk(b);
    expect(loadLastBulk()).toEqual(b);
  });

  it('пусто → null', () => {
    expect(loadLastBulk()).toBeNull();
  });

  it('TTL 30 суток: свежий (29 дней) жив, просрочка (31 день) → null + чистка', () => {
    const day = 24 * 3600 * 1000;
    saveLastBulk(bulk({ createdAt: new Date(Date.now() - 29 * day).toISOString() }));
    expect(loadLastBulk()).not.toBeNull();
    saveLastBulk(bulk({ createdAt: new Date(Date.now() - 31 * day).toISOString() }));
    expect(loadLastBulk()).toBeNull();
    expect(store.getItem(LAST_BULK_KEY)).toBeNull();
  });

  it('битый JSON → null + чистка ключа', () => {
    store.setItem(LAST_BULK_KEY, '{not-json');
    expect(loadLastBulk()).toBeNull();
    expect(store.getItem(LAST_BULK_KEY)).toBeNull();
  });

  it('clear удаляет слепок', () => {
    saveLastBulk(bulk());
    clearLastBulk();
    expect(loadLastBulk()).toBeNull();
  });
});
