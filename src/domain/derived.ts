import type { Operation, ReasonTemplate, Student } from '../types';
import { MSK_OFFSET_MS, mskDayStart, operationEffect } from './reports';

export interface RecentBatchItem {
  opId: string;
  studentId: string;
  studentName: string;
  amount: number;
  isReversed: boolean;
}

export interface RecentBatchEntry {
  key: string; // bulk_key or op.id
  isBulk: boolean;
  opType: 'accrual' | 'write_off';
  createdAt: string;
  groupName: string | null; // common group if all students belong to 1 group
  reasonId: number | null;
  reasonLabel: string;
  amount: number; // uniform amount or total if heterogeneous
  items: RecentBatchItem[];
  activeOpIds: string[]; // not yet reversed & student active
  reversedCount: number;
}

const DAY_MS = 86_400_000;
const MONTHS_SHORT_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function mskDayRange(now: Date): { startMs: number; endMs: number } {
  const startMs = mskDayStart(now).getTime();
  return { startMs, endMs: startMs + DAY_MS };
}

function isPenaltyLabel(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return norm === 'штраф' || norm === 'нарушение' || norm.startsWith('штраф ') || norm.startsWith('нарушение ');
}

/**
 * Суммарное изменение баланса за сегодняшний день (МСК) по каждому ученику.
 * Ученики с итоговой дельтой 0 (например, начисление сразу отменено) не включаются.
 */
export function getTodayStudentDeltas(operations: Operation[], now: Date = new Date()): Map<string, number> {
  const { startMs, endMs } = mskDayRange(now);
  const deltas = new Map<string, number>();

  for (const op of operations) {
    const ts = new Date(op.created_at).getTime();
    if (Number.isNaN(ts) || ts < startMs || ts >= endMs) continue;
    const next = (deltas.get(op.student_id) ?? 0) + operationEffect(op);
    if (next === 0) {
      deltas.delete(op.student_id);
    } else {
      deltas.set(op.student_id, next);
    }
  }

  return deltas;
}

/**
 * Проверяет, были ли сегодня (МСК) у учеников указанной группы
 * неотменённые начисления (`accrual`). Используется для янтарного гарда в «Повторить».
 */
export function groupHasAccrualToday(
  operations: Operation[],
  students: Student[],
  groupName: string,
  now: Date = new Date(),
): boolean {
  const target = groupName.trim();
  if (!target) return false;

  const memberIds = new Set<string>();
  for (const st of students) {
    if (st.group_name === target) memberIds.add(st.id);
  }
  if (memberIds.size === 0) return false;

  const reversedIds = new Set<string>();
  for (const op of operations) {
    if (op.op_type === 'reversal' && op.correction_of_id) {
      reversedIds.add(op.correction_of_id);
    }
  }

  const { startMs, endMs } = mskDayRange(now);
  for (const op of operations) {
    if (op.op_type !== 'accrual') continue;
    if (reversedIds.has(op.id)) continue;
    if (!memberIds.has(op.student_id)) continue;
    const ts = new Date(op.created_at).getTime();
    if (!Number.isNaN(ts) && ts >= startMs && ts < endMs) {
      return true;
    }
  }

  return false;
}

/**
 * Человекочитаемое отображение операции.
 * Резолвит `correction_of_id` для отмен (убирает Tauri `"Reversal of <uuid>"` и `reason_id = null`).
 */
export function resolveOperationDisplay(
  op: Operation,
  opById: Map<string, Operation>,
  reasonById: Map<number, string>,
): { label: string; comment: string; isPlus: boolean } {
  const rawComment = (op.comment ?? '').trim();

  if (op.op_type !== 'reversal') {
    const isPlus = op.op_type === 'accrual';
    const label =
      (op.reason_id != null ? reasonById.get(op.reason_id) : undefined) ??
      (isPlus ? 'Начисление' : 'Списание');
    return { label, comment: rawComment, isPlus };
  }

  const orig = op.correction_of_id ? opById.get(op.correction_of_id) : undefined;
  const sourceType = op.source_op_type ?? (orig && orig.op_type !== 'reversal' ? orig.op_type : null);
  const isPlus = sourceType === 'write_off';

  const resolvedReasonId = op.reason_id ?? orig?.reason_id ?? null;
  const resolvedReason = resolvedReasonId != null ? reasonById.get(resolvedReasonId) : undefined;

  let label: string;
  if (resolvedReason) {
    label = `Отмена: ${resolvedReason}`;
  } else if (sourceType === 'accrual') {
    label = 'Отмена начисления';
  } else if (sourceType === 'write_off') {
    label = 'Отмена списания';
  } else {
    label = 'Отмена операции';
  }

  const origComment = (orig?.comment ?? '').trim();
  let comment: string;
  if (/^Reversal of\s+/i.test(rawComment) || rawComment === '' || rawComment === 'Отмена операции') {
    comment = origComment;
  } else if (origComment && rawComment === `Отмена: ${origComment}`) {
    comment = origComment;
  } else {
    comment = rawComment;
  }

  return { label, comment, isPlus };
}

/**
 * Группирует последние операции (массовые по `bulk_key` и одиночные по `id`),
 * исключая сами отмены (`reversal` / `undo:*`), для поповера «Последние (N)».
 */
export function getRecentBatches(
  operations: Operation[],
  students: Student[],
  reasons: ReasonTemplate[],
  limit = 8,
): RecentBatchEntry[] {
  const reversedIds = new Set<string>();
  for (const op of operations) {
    if (op.op_type === 'reversal' && op.correction_of_id) {
      reversedIds.add(op.correction_of_id);
    }
  }

  const studentById = new Map(students.map((s) => [s.id, s]));
  const reasonById = new Map(reasons.map((r) => [r.id, r.label]));

  const groups = new Map<string, { isBulk: boolean; ops: Operation[] }>();

  for (const op of operations) {
    if (op.op_type === 'reversal') continue;
    const bulkKey = op.bulk_key?.trim() || null;
    if (bulkKey && bulkKey.startsWith('undo:')) continue;

    const key = bulkKey ?? op.id;
    const existing = groups.get(key);
    if (existing) {
      existing.ops.push(op);
    } else {
      groups.set(key, { isBulk: bulkKey !== null, ops: [op] });
    }
  }

  const entries: RecentBatchEntry[] = [];

  for (const [key, { isBulk, ops }] of groups) {
    const firstOp = ops[0];
    if (!firstOp || firstOp.op_type === 'reversal') continue;
    const opType: 'accrual' | 'write_off' = firstOp.op_type;

    let createdAt = firstOp.created_at;
    for (const op of ops) {
      if (op.created_at > createdAt) createdAt = op.created_at;
    }

    let commonGroup: string | null | undefined;
    let uniformReasonId: number | null | undefined;
    let uniformAmount = true;
    const firstAmount = firstOp.amount;
    let totalAmount = 0;

    const items: RecentBatchItem[] = [];
    const activeOpIds: string[] = [];
    let reversedCount = 0;

    for (const op of ops) {
      const st = studentById.get(op.student_id);
      const isReversed = reversedIds.has(op.id);
      if (isReversed) {
        reversedCount += 1;
      } else if (st?.status === 'active') {
        activeOpIds.push(op.id);
      }

      const stGroup = st?.group_name?.trim() || '';
      if (commonGroup === undefined) {
        commonGroup = stGroup || null;
      } else if (commonGroup !== (stGroup || null)) {
        commonGroup = null;
      }

      if (uniformReasonId === undefined) {
        uniformReasonId = op.reason_id;
      } else if (uniformReasonId !== op.reason_id) {
        uniformReasonId = null;
      }

      if (op.amount !== firstAmount) uniformAmount = false;
      totalAmount += op.amount;

      items.push({
        opId: op.id,
        studentId: op.student_id,
        studentName: st?.full_name ?? 'Неизвестный ученик',
        amount: op.amount,
        isReversed,
      });
    }

    items.sort((a, b) => a.studentName.localeCompare(b.studentName, 'ru'));

    const reasonId = uniformReasonId ?? null;
    let reasonLabel: string;
    if (reasonId != null && reasonById.has(reasonId)) {
      reasonLabel = reasonById.get(reasonId)!;
    } else if (ops.length > 1 && new Set(ops.map((o) => o.reason_id)).size > 1) {
      reasonLabel = 'Разные причины';
    } else {
      reasonLabel = opType === 'accrual' ? 'Начисление' : 'Списание';
    }

    entries.push({
      key,
      isBulk,
      opType,
      createdAt,
      groupName: commonGroup ?? null,
      reasonId,
      reasonLabel,
      amount: uniformAmount ? firstAmount : totalAmount,
      items,
      activeOpIds,
      reversedCount,
    });
  }

  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return limit > 0 ? entries.slice(0, limit) : entries;
}

/**
 * Умный дефолт быстрой 1-клик награды в строке урока (`+5 ⚡`):
 * 1. Если задан `preferredId` и он активен и совместим с `accrual` — выбирает его.
 * 2. Иначе 1-я активная `is_quick` accrual-причина кроме «За занятие» (напр. «Активность +5»).
 * 3. Иначе 1-я активная `is_quick` accrual / any, затем любая активная accrual / any.
 */
export function pickDefaultQuickAccrualReason(
  reasons: ReasonTemplate[],
  preferredId?: number | null,
): ReasonTemplate | null {
  const compatible = reasons.filter((r) => r.is_active && (r.kind === 'accrual' || r.kind === 'any'));
  if (compatible.length === 0) return null;

  if (preferredId != null) {
    const preferred = compatible.find((r) => r.id === preferredId);
    if (preferred) return preferred;
  }

  const isLessonReason = (r: ReasonTemplate) => r.label.trim().toLowerCase() === 'за занятие';

  return (
    compatible.find((r) => r.is_quick && r.kind === 'accrual' && !isLessonReason(r)) ??
    compatible.find((r) => r.is_quick && r.kind === 'accrual') ??
    compatible.find((r) => r.is_quick) ??
    compatible.find((r) => r.kind === 'accrual' && !isLessonReason(r)) ??
    compatible.find((r) => r.kind === 'accrual') ??
    compatible[0] ??
    null
  );
}

/**
 * Умный дефолт причины в «Кассе / Магазине призов»:
 * Никогда не подставляет «Штраф» или «Нарушение», если есть приз или «Прочее».
 */
export function pickDefaultShopReason(reasons: ReasonTemplate[]): ReasonTemplate | null {
  const compatible = reasons.filter((r) => r.is_active && (r.kind === 'write_off' || r.kind === 'any'));
  if (compatible.length === 0) return null;

  return (
    compatible.find((r) => r.kind === 'write_off' && r.is_quick && !isPenaltyLabel(r.label)) ??
    compatible.find((r) => r.kind === 'write_off' && !isPenaltyLabel(r.label)) ??
    compatible.find((r) => r.kind === 'any' && r.label.trim().toLowerCase() === 'прочее') ??
    compatible.find((r) => r.kind === 'any' && !isPenaltyLabel(r.label)) ??
    compatible[0] ??
    null
  );
}

/**
 * Дружелюбный формат даты и времени в часовом поясе МСК (UTC+3):
 * «Сегодня, 16:40», «Вчера, 15:10», «27 сен, 19:33» (или с годом, если прошлый год).
 */
export function formatFriendlyMSK(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;

  const wallMs = d.getTime() + MSK_OFFSET_MS;
  const nowWallMs = now.getTime() + MSK_OFFSET_MS;
  const wall = new Date(wallMs);
  const nowWall = new Date(nowWallMs);

  const hhmm = `${pad2(wall.getUTCHours())}:${pad2(wall.getUTCMinutes())}`;
  const dayDiff = Math.floor(nowWallMs / DAY_MS) - Math.floor(wallMs / DAY_MS);

  if (dayDiff === 0) return `Сегодня, ${hhmm}`;
  if (dayDiff === 1) return `Вчера, ${hhmm}`;

  const day = wall.getUTCDate();
  const month = MONTHS_SHORT_RU[wall.getUTCMonth()];
  const year = wall.getUTCFullYear();

  if (year === nowWall.getUTCFullYear()) {
    return `${day} ${month}, ${hhmm}`;
  }
  return `${day} ${month} ${year}, ${hhmm}`;
}
