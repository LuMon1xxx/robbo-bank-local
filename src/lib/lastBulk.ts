/**
 * robbo-bank-local · Слепок последнего bulk-начисления (P2).
 *
 * Throwaway-черновик для «Повторить»: в бэкапы НЕ входит, живёт в
 * отдельном ключе localStorage. Несвежесть видна в UI по дате
 * (повтор показывает «Повторить: 12 мая…»).
 * Чистые функции + try/catch, localStorage может отсутствовать (node/vitest).
 */

/** Слепок последнего bulk-батча для повторного начисления. */
export interface LastBulk {
  bulkKey: string;
  /** ISO-метка создания батча (по ней считается TTL). */
  createdAt: string;
  reason_id: number | null;
  amount: number;
  author_name: string;
  studentIds: string[];
  opIds: string[];
}

export const LAST_BULK_KEY = 'robbo-bank-local:last-bulk:v1';
/** Слепок старше — просрочен (null + чистка ключа). */
export const LAST_BULK_TTL_MS = 30 * 24 * 3600 * 1000;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Сохранить слепок (перезаписывает предыдущий). Ошибки — молча. */
export function saveLastBulk(b: LastBulk): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(LAST_BULK_KEY, JSON.stringify(b));
  } catch {
    // Квота/приватный режим: повтор просто не сохранится.
  }
}

/** Прочитать слепок: нет/просрочен/битый → null (+ чистка ключа). */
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
  let parsed: LastBulk;
  try {
    parsed = JSON.parse(raw) as LastBulk;
  } catch {
    // Битый JSON — чистим, чтобы не мешался.
    try {
      s.removeItem(LAST_BULK_KEY);
    } catch {
      // best-effort
    }
    return null;
  }
  const at = Date.parse(parsed?.createdAt ?? '');
  if (Number.isNaN(at) || Date.now() - at > LAST_BULK_TTL_MS) {
    try {
      s.removeItem(LAST_BULK_KEY);
    } catch {
      // best-effort
    }
    return null;
  }
  return parsed;
}

/** Удалить слепок. Ошибки — молча. */
export function clearLastBulk(): void {
  const s = storage();
  if (!s) return;
  try {
    s.removeItem(LAST_BULK_KEY);
  } catch {
    // best-effort
  }
}
