export interface LastBulk {
  bulkKey: string;
  createdAt: string;
  op_type: 'accrual' | 'write_off';
  reason_id: number | null;
  amount: number;
  author_name: string;
  studentIds: string[];
  opIds: string[];
}

export const LAST_BULK_KEY = 'robbo-bank-local:last-bulk:v1';
export const LAST_BULK_TTL_MS = 30 * 24 * 3600 * 1000;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function saveLastBulk(b: LastBulk): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(LAST_BULK_KEY, JSON.stringify(b));
  } catch {
    // best-effort
  }
}

export function loadLastBulk(): LastBulk | null {
  const s = storage();
  if (!s) return null;
  let raw: string | null = null;
  try {
    raw = s.getItem(LAST_BULK_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: Partial<LastBulk>;
  try {
    parsed = JSON.parse(raw) as Partial<LastBulk>;
  } catch {
    try {
      s.removeItem(LAST_BULK_KEY);
    } catch {
      // ignore
    }
    return null;
  }
  const at = Date.parse(parsed?.createdAt ?? '');
  if (Number.isNaN(at) || Date.now() - at > LAST_BULK_TTL_MS) {
    try {
      s.removeItem(LAST_BULK_KEY);
    } catch {
      // ignore
    }
    return null;
  }
  if (
    typeof parsed.bulkKey !== 'string' ||
    typeof parsed.amount !== 'number' ||
    !Array.isArray(parsed.studentIds)
  ) {
    return null;
  }
  return {
    bulkKey: parsed.bulkKey,
    createdAt: parsed.createdAt as string,
    op_type: parsed.op_type === 'write_off' ? 'write_off' : 'accrual',
    reason_id: typeof parsed.reason_id === 'number' ? parsed.reason_id : null,
    amount: parsed.amount,
    author_name: typeof parsed.author_name === 'string' ? parsed.author_name : 'Учитель',
    studentIds: parsed.studentIds,
    opIds: Array.isArray(parsed.opIds) ? parsed.opIds : [],
  };
}

export function clearLastBulk(): void {
  const s = storage();
  if (!s) return;
  try {
    s.removeItem(LAST_BULK_KEY);
  } catch {
    // ignore
  }
}
