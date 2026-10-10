/**
 * robbo-bank-local · LocalRepo (WP0)
 *
 * TODO TAURI: swap the storage adapter below to `tauri-plugin-sql`
 * (`Database.load('sqlite:robbo.db')` + `execute`/`select`) and apply
 * `src/lib/schema.sql` on bootstrap. The public interface + invariants
 * in this file MUST stay unchanged so WP1 can build on top of it.
 *
 * Current fallback: persistent `localStorage` in the browser, in-memory
 * Map when `localStorage` is unavailable (vitest / node / SSR).
 */

export type StudentStatus = 'active' | 'archived';
export type OpType = 'accrual' | 'write_off' | 'reversal';
export type ReasonKind = 'accrual' | 'write_off' | 'any';

export interface Student {
  id: string;
  first_name: string;
  last_name: string;
  patronymic: string;
  full_name: string;
  group_name: string;
  parent_phone: string;
  birth_date: string;
  balance: number;
  status: StudentStatus;
  created_at: string;
}

export interface Operation {
  id: string;
  student_id: string;
  op_type: OpType;
  amount: number;
  reason_id: number | null;
  comment: string;
  author_name: string;
  source_op_type: 'accrual' | 'write_off' | null;
  idempotency_key: string;
  correction_of_id: string | null;
  /** Ключ bulk-батча (для группового undo). У старых операций — null. */
  bulk_key?: string | null;
  created_at: string;
}

export interface ReasonTemplate {
  id: number;
  label: string;
  kind: ReasonKind;
  default_amount: number;
  is_active: boolean;
}

export interface Teacher {
  id: number;
  name: string;
}

export interface OperationPreset {
  id: string;
  label: string;
  amount: number;
  reason_id: number | null;
}

export interface CreateStudentInput {
  first_name?: string;
  last_name?: string;
  patronymic?: string;
  full_name: string;
  group_name?: string;
  parent_phone?: string;
  birth_date?: string;
}

export interface AddOperationInput {
  student_id: string;
  op_type: 'accrual' | 'write_off';
  amount: number;
  reason_id?: number | null;
  comment?: string;
  author_name?: string;
  idempotency_key?: string;
  bulk_key?: string;
}

export interface BulkAccrualItem {
  student_id: string;
  amount: number;
  reason_id?: number | null;
  comment?: string;
  author_name?: string;
  idempotency_key?: string;
  bulk_key?: string;
}

export interface UpdateStudentInput {
  first_name?: string;
  last_name?: string;
  patronymic?: string;
  full_name?: string;
  group_name?: string;
  parent_phone?: string;
  birth_date?: string;
}

export interface GroupInfo {
  name: string;
  /** Число активных учеников в группе. */
  count: number;
  /** День недели занятий ('' = не задан). */
  weekday: string;
  /** Время занятий HH:MM ('' = не задано). */
  time: string;
}

/** Дни недели для расписания групп. */
export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;

/** «Пн 18:00» / «Пн» / «18:00» / '' — для чипов и списков. */
export function formatGroupSchedule(g: Pick<GroupInfo, 'weekday' | 'time'>): string {
  return [g.weekday, g.time].filter(Boolean).join(' ');
}

export interface LocalRepo {
  createStudent(input: CreateStudentInput): Student;
  /** WP1: редактирование карточки (баланс/статус/история не трогает). */
  updateStudent(id: string, input: UpdateStudentInput): Student;
  listStudents(filter?: { status?: StudentStatus; group_name?: string }): Student[];
  getStudent(id: string): Student | null;
  archiveStudent(id: string): Student;
  /** WP1: вернуть ученика из архива. */
  restoreStudent(id: string): Student;
  addOperation(input: AddOperationInput): Operation;
  reverseOperation(operationId: string, author_name?: string): Operation;
  bulkAccrual(items: BulkAccrualItem[], opts?: { bulkKey?: string }): Operation[];
  /**
   * Групповая отмена начислений (skip-invalid-with-report, НЕ all-or-nothing):
   * валидные цели (существует, op_type==='accrual', не reversal,
   * ещё не отменена, студент активен) отменяются как в reverseOperation;
   * невалидные попадают в skipped с причиной. Один persist() в конце.
   * Пустой вход → { reversed: [], skipped: [] }. Уход в минус разрешён.
   */
  bulkReverse(
    operationIds: string[],
    author_name?: string,
  ): { reversed: Operation[]; skipped: { id: string; reason: string }[] };
  listOperations(filter?: { student_id?: string; op_type?: OpType }): Operation[];
  listReasons(): ReasonTemplate[];
  /** Причины из UI: создать (id = max+1). */
  createReason(input: { label: string; kind: ReasonKind; default_amount: number }): ReasonTemplate;
  /**
   * Причины из UI: название/сумма (label/default_amount) меняются свободно.
   * Смена kind запрещена, пока причина используется (есть операции или
   * пресеты с этим reason_id) — кидает ValidationError: создайте новую
   * причину и выключите эту через setReasonActive. История старых
   * операций не трогается.
   */
  updateReason(id: number, input: { label: string; kind: ReasonKind; default_amount: number }): ReasonTemplate;
  /** Причины из UI: показать/скрыть в диалогах (is_active). */
  setReasonActive(id: number, is_active: boolean): ReasonTemplate;
  /**
   * Причины из UI: удалить только неиспользуемую.
   * Если есть операции или пресеты с этим reason_id — кидает ValidationError
   * (такую можно лишь выключить через setReasonActive).
   */
  deleteReason(id: number): void;
  /** Сколько операций и пресетов ссылаются на причину (для UI/гарда). */
  reasonUsage(id: number): { operations: number; presets: number };
  /** WP4: шаблоны операций (пресеты быстрого начисления). */
  listPresets(): OperationPreset[];
  createPreset(input: { label: string; amount: number; reason_id?: number | null }): OperationPreset;
  updatePreset(id: string, input: { label: string; amount: number; reason_id?: number | null }): OperationPreset;
  deletePreset(id: string): void;
  exportJson(): string;
  /**
   * P2b: импорт с двухуровневой валидацией. Структурные поломки —
   * throw ValidationError (состояние не тронуто). Дрейф балансов —
   * НЕ reject: балансы пересчитываются по операциям, возвращается
   * список человекочитаемых заметок о починке (пустой если всё чисто).
   */
  importJson(json: string): string[];
  /** WP1: глубокая копия всего состояния (для SQLite-снапшотов). */
  getSnapshot(): DbState;
  /** WP1: полная замена состояния с валидацией (как importJson). */
  replaceAll(state: DbState): void;
  /** Test/support helper: wipe all rows and re-seed. */
  reset(): void;
  // ---- WP2: группы (локальная single-group модель: group_name + group_members) ----
  /** Все группы (явные + встреченные в group_name), с числом активных учеников. */
  listGroups(): GroupInfo[];
  /** Создать пустую группу (название + необязательное расписание). */
  createGroup(
    name: string,
    schedule?: { weekday?: string; time?: string },
  ): { id: number; name: string; weekday: string; time: string };
  /** Расписание существующей группы (создаёт строку, если группа была виртуальной). */
  setGroupSchedule(name: string, schedule: { weekday?: string; time?: string }): void;
  /** Переименовать группу: groups + students.group_name + group_members. */
  renameGroup(oldName: string, newName: string): void;
  /** Удалить группу: ученики остаются, group_name сбрасывается в ''. */
  deleteGroup(name: string): void;
  /** Добавить ученика в группу (смена group_name + запись group_members). */
  addGroupMember(student_id: string, group_name: string): Student;
  /** Убрать ученика из группы (group_name='' + чистка group_members). */
  removeGroupMember(student_id: string): Student;
  /** Перенос ученика сменой группы ('' = без группы). */
  moveStudent(student_id: string, new_group_name: string): Student;
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

// ---------------------------------------------------------------------------
// Seed data (mirrors schema.sql seeds; used by every adapter)
// ---------------------------------------------------------------------------

/**
 * Таблица teachers — резерв/совместимость (UI её не использует: автор
 * операций — свободный текст, в App фиксирован 'Учитель').
 * Обе строки оставлены, чтобы старые базы/снапшоты не мигрировать.
 */
const SEED_TEACHERS: Teacher[] = [
  { id: 1, name: 'Учитель 1' },
  { id: 2, name: 'Учитель 2' },
];

const SEED_REASONS: ReasonTemplate[] = [
  { id: 1, label: 'За занятие', kind: 'accrual', default_amount: 4, is_active: true },
  { id: 2, label: 'Активность', kind: 'accrual', default_amount: 5, is_active: true },
  { id: 3, label: 'Прочее', kind: 'any', default_amount: 5, is_active: true },
  { id: 4, label: 'Конкурс', kind: 'accrual', default_amount: 20, is_active: true },
  { id: 5, label: 'Привёл друга', kind: 'accrual', default_amount: 15, is_active: true },
  { id: 6, label: 'Олимпиада', kind: 'accrual', default_amount: 30, is_active: true },
  { id: 7, label: 'Штраф', kind: 'write_off', default_amount: 5, is_active: true },
  { id: 8, label: 'Нарушение', kind: 'write_off', default_amount: 10, is_active: true },
];

export interface DbState {
  students: Student[];
  operations: Operation[];
  reasons: ReasonTemplate[];
  teachers: Teacher[];
  groups: { id: number; name: string; weekday: string; time: string }[];
  group_members: { student_id: string; group_name: string }[];
  presets: OperationPreset[];
}

function seededState(): DbState {
  return {
    students: [],
    operations: [],
    reasons: SEED_REASONS.map((r) => ({ ...r })),
    teachers: SEED_TEACHERS.map((t) => ({ ...t })),
    groups: [],
    group_members: [],
    presets: [],
  };
}

// ---------------------------------------------------------------------------
// Storage adapter (localStorage with in-memory fallback).
// В Tauri долговременность даёт внешний флашер: tauriBootstrap ставит
// setExternalFlusher((s) => queueFlush(db, s)) — запись уходит и в SQLite.
// ---------------------------------------------------------------------------

export const STORAGE_KEY = 'robbo-bank-local:v1';

/** Карантин сырого JSON (best-effort): старт приложения важнее. */
function quarantineRaw(raw: string | null): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        `${STORAGE_KEY}:quarantine`,
        JSON.stringify({ at: new Date().toISOString(), raw }),
      );
    }
  } catch {
    // ignore: карантин не должен ронять загрузку
  }
}

/**
 * Заметки о починке дрейфа в loadState (M1): синглтон создаётся при импорте
 * модуля — раньше, чем UI может показать тост. App забирает их при старте.
 */
let lastLoadRepair: string[] | null = null;

/** Забрать и очистить заметки loadState-починки (null — чинить было нечего). */
export function getLoadRepairNote(): string[] | null {
  const notes = lastLoadRepair;
  lastLoadRepair = null;
  return notes;
}

function loadState(): DbState {
  try {
    const raw =
      typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as DbState;
      } catch {
        // Битый JSON: в карантин, стартуем с сидов.
        quarantineRaw(raw);
        return seededState();
      }
      // P2b: структурно битое — в карантин + сиды; дрейф балансов —
      // молча чиним (console.warn), состояние не теряем.
      const checked = validateSnapshot(parsed);
      if (checked.errors.length > 0) {
        quarantineRaw(raw);
        return seededState();
      }
      const src = parsed as DbState;
      const candidate: DbState = {
        ...seededState(),
        ...src,
        reasons:
          src.reasons && src.reasons.length > 0 ? src.reasons : seededState().reasons,
        teachers:
          src.teachers && src.teachers.length > 0 ? src.teachers : seededState().teachers,
        presets: Array.isArray(src.presets) ? src.presets : [],
      };
      if (checked.drift.length > 0) {
        const sums = new Map<string, number>();
        for (const o of candidate.operations) {
          sums.set(o.student_id, (sums.get(o.student_id) ?? 0) + snapshotOperationEffect(o));
        }
        for (const st of candidate.students) {
          const expected = sums.get(st.id) ?? 0;
          if (st.balance !== expected) st.balance = expected;
        }
        // M1-фикс: починка видна в UI — заметки для тоста при старте
        // (единая политика дрейфа: repair + видимое уведомление).
        lastLoadRepair = driftRepairNotes(candidate, checked.drift);
        console.warn(
          `[localRepo] loadState: healed balance drift for ${checked.drift.length} student(s)`,
        );
        saveState(candidate);
      }
      return candidate;
    }
  } catch {
    // fall through to seeded in-memory state
  }
  return seededState();
}

function saveState(state: DbState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // non-fatal: keep in-memory state only
  }
}

/** Глубокая копия снапшота (состояние JSON-сериализуемо). */
function cloneState(state: DbState): DbState {
  return JSON.parse(JSON.stringify(state)) as DbState;
}

/**
 * Нормализация входящего снапшота (общая для importJson/replaceAll):
 * сначала полная validateSnapshot — структурные поломки кидают
 * ValidationError полным списком (`${source}: ` + join('; ') + счётчик
 * `; and N more` при >20), состояние вызывателя не тронуто (throw до
 * присвоения). Дрейф балансов — НЕ ошибка: балансы пересчитываются
 * по Σ эффектов операций в НОРМАЛИЗОВАННОЙ копии (вход не мутируется).
 * Пустые reasons/teachers откатываются на сиды, остальное — на [].
 * `source` — префикс текста ошибок ('importJson'/'replaceAll' —
 * префиксы сохраняет RU-маппинг в ui-validation).
 */
function normalizeSnapshot(parsed: DbState, source: string): DbState {
  const checked = validateSnapshot(parsed);
  if (checked.errors.length > 0) {
    const tail =
      checked.errors.length > 20 ? `; and ${checked.errors.length - 20} more` : '';
    throw new ValidationError(`${source}: ` + checked.errors.join('; ') + tail);
  }
  const norm: DbState = {
    students: parsed.students.map((s) => ({ ...s })),
    operations: parsed.operations.map((o) => ({ ...o })),
    reasons:
      parsed.reasons && parsed.reasons.length > 0
        ? parsed.reasons.map((r) => ({ ...r }))
        : seededState().reasons,
    teachers:
      parsed.teachers && parsed.teachers.length > 0
        ? parsed.teachers.map((t) => ({ ...t }))
        : seededState().teachers,
    groups: (parsed.groups ?? []).map((g) => ({
      id: Number(g.id) || 0,
      name: typeof g.name === 'string' ? g.name : '',
      weekday: typeof g.weekday === 'string' ? g.weekday : '',
      time: typeof g.time === 'string' ? g.time : '',
    })),
    group_members: (parsed.group_members ?? []).map((m) => ({ ...m })),
    presets: (parsed.presets ?? []).map((p) => ({ ...p })),
  };
  // Дрейф чиним в копии: баланс = Σ эффектов операций ученика.
  const sums = new Map<string, number>();
  for (const o of norm.operations) {
    sums.set(o.student_id, (sums.get(o.student_id) ?? 0) + snapshotOperationEffect(o));
  }
  for (const st of norm.students) {
    st.balance = sums.get(st.id) ?? 0;
  }
  return norm;
}

// ---------------------------------------------------------------------------
// Внешний флашер (WP1: write-through в SQLite-файл)
// ---------------------------------------------------------------------------

/** Дефолт — no-op: в браузере данные живут только в localStorage. */
let externalFlusher: (s: DbState) => void = () => {};

/**
 * Подключить внешний флашер. Вызывается из persist() после записи
 * в localStorage. Tauri-bootstrap ставит сюда queueFlush в SQLite.
 */
export function setExternalFlusher(fn: (s: DbState) => void): void {
  externalFlusher = fn;
}

function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

// ---------------------------------------------------------------------------
// Invariant validators (shared by single + bulk paths)
// ---------------------------------------------------------------------------

export const MIN_AMOUNT = 1;
export const MAX_AMOUNT = 100000;
export const MAX_GROUP_LEN = 10;
/** Лимит комментария в repo (UI-лимит 500 — первый рубеж, здесь — страховка). */
export const MAX_COMMENT_LEN = 5000;

export function assertAmount(amount: unknown): asserts amount is number {
  if (typeof amount !== 'number' || !Number.isInteger(amount)) {
    throw new ValidationError('amount must be an integer');
  }
  if (amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    throw new ValidationError(`amount must be between ${MIN_AMOUNT} and ${MAX_AMOUNT}`);
  }
}

function assertFullName(full_name: unknown): asserts full_name is string {
  if (typeof full_name !== 'string' || full_name.trim().length === 0) {
    throw new ValidationError('full_name is required');
  }
}

/** Комментарий длиннее MAX_COMMENT_LEN — reject (UI держит 500, repo страхует). */
function assertComment(comment: unknown): void {
  if (typeof comment === 'string' && comment.length > MAX_COMMENT_LEN) {
    throw new ValidationError(
      `comment must be at most ${MAX_COMMENT_LEN} characters`,
    );
  }
}

function assertGroupName(group_name: string): void {
  if (group_name.length > MAX_GROUP_LEN) {
    throw new ValidationError(`group_name must be at most ${MAX_GROUP_LEN} characters`);
  }
}

/** Расписание необязательно, но если задано — строго день из списка и время ЧЧ:ММ. */
function assertGroupSchedule(schedule: { weekday?: string; time?: string }): {
  weekday: string;
  time: string;
} {
  const weekday = (schedule.weekday ?? '').trim();
  const time = (schedule.time ?? '').trim();
  if (weekday !== '' && !(WEEKDAYS as readonly string[]).includes(weekday)) {
    throw new ValidationError(`group weekday must be one of ${WEEKDAYS.join(', ')}`);
  }
  if (time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new ValidationError('group time must be HH:MM');
  }
  return { weekday, time };
}

function assertReasonKind(kind: unknown): asserts kind is ReasonKind {
  if (kind !== 'accrual' && kind !== 'write_off' && kind !== 'any') {
    throw new ValidationError('reason kind must be accrual, write_off or any');
  }
}

function findReason(reasons: ReasonTemplate[], reason_id: number | null): ReasonTemplate {
  const reason = reasons.find((r) => r.id === reason_id);
  if (!reason) throw new ValidationError(`unknown reason_id: ${reason_id}`);
  return reason;
}

function assertReasonCompatible(reason: ReasonTemplate, op_type: 'accrual' | 'write_off'): void {
  if (reason.kind !== 'any' && reason.kind !== op_type) {
    throw new ValidationError(
      `reason "${reason.label}" cannot be used for ${op_type}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Валидация снапшотов P2b (чистая): structural errors vs drift балансов
// ---------------------------------------------------------------------------

/** Расхождение баланса с суммой эффектов операций (НЕ structural-ошибка). */
export interface SnapshotDrift {
  student_id: string;
  expected: number;
  actual: number;
}

export interface SnapshotValidation {
  errors: string[];
  drift: SnapshotDrift[];
}

/**
 * Зеркало reports.operationEffect (5-строчная копия осознанно: reports
 * импортирует типы из localRepo, runtime-импорт reports сюда дал бы цикл).
 */
function snapshotOperationEffect(op: {
  op_type?: unknown;
  amount?: unknown;
  source_op_type?: unknown;
}): number {
  const amount = typeof op.amount === 'number' ? op.amount : 0;
  if (op.op_type === 'accrual') return amount;
  if (op.op_type === 'write_off') return -amount;
  return op.source_op_type === 'accrual' ? -amount : amount;
}

/**
 * Чистая проверка снапшота (импорт/бэкап/boot). Формат ошибок — короткие
 * английские snake-фразы, совместимые с RU-маппингом в ui-validation
 * (префикс источника `importJson: `/`replaceAll: ` добавляет вызыватель).
 * Drift балансов возвращается отдельно и ошибкой НЕ считается.
 */
export function validateSnapshot(s: unknown): SnapshotValidation {
  const errors: string[] = [];
  const drift: SnapshotDrift[] = [];
  if (typeof s !== 'object' || s === null) {
    return { errors: ['missing students/operations arrays'], drift };
  }
  const o = s as Record<string, unknown>;
  if (!Array.isArray(o['students']) || !Array.isArray(o['operations'])) {
    return { errors: ['missing students/operations arrays'], drift };
  }
  const students = o['students'] as Record<string, unknown>[];
  const operations = o['operations'] as Record<string, unknown>[];
  const reasons = Array.isArray(o['reasons'])
    ? (o['reasons'] as Record<string, unknown>[])
    : [];
  const presets = Array.isArray(o['presets'])
    ? (o['presets'] as Record<string, unknown>[])
    : [];
  const groups = Array.isArray(o['groups'])
    ? (o['groups'] as Record<string, unknown>[])
    : [];

  // ---- students ----
  const studentIds = new Set<string>();
  const seenStudentIds = new Set<string>();
  for (const raw of students) {
    const st = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = st['id'];
    if (typeof id !== 'string' || id.trim() === '') {
      errors.push('student id is required');
      continue;
    }
    if (seenStudentIds.has(id)) {
      errors.push(`duplicate student id: ${id}`);
    } else {
      seenStudentIds.add(id);
      studentIds.add(id);
    }
    if (typeof st['full_name'] !== 'string' || (st['full_name'] as string).trim() === '') {
      errors.push(`student ${id}: full_name is required`);
    }
    if (typeof st['group_name'] !== 'string') {
      errors.push(`student ${id}: group_name is required`);
    } else if ((st['group_name'] as string).length > MAX_GROUP_LEN) {
      errors.push(`student ${id}: group_name must be at most ${MAX_GROUP_LEN} characters`);
    }
    if (st['status'] !== 'active' && st['status'] !== 'archived') {
      errors.push(`student ${id}: student status must be active or archived`);
    }
    if (
      typeof st['created_at'] !== 'string' ||
      Number.isNaN(Date.parse(st['created_at'] as string))
    ) {
      errors.push(`student ${id}: student created_at is invalid`);
    }
    if (!Number.isInteger(st['balance'])) {
      errors.push(`student ${id}: student balance must be an integer`);
    }
  }

  // ---- reasons (до операций: нужны reasonIds для FK-проверок) ----
  const reasonIds = new Set<number>();
  const seenReasonIds = new Set<number>();
  const seenReasonLabels = new Set<string>();
  const reasonById = new Map<number, Record<string, unknown>>();
  for (const raw of reasons) {
    const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const rid = r['id'];
    const ridNum = typeof rid === 'number' ? rid : Number.NaN;
    if (!Number.isInteger(ridNum) || ridNum <= 0) {
      errors.push('reason id must be a positive integer');
      continue;
    }
    if (seenReasonIds.has(ridNum)) {
      errors.push(`duplicate reason id: ${ridNum}`);
    } else {
      seenReasonIds.add(ridNum);
      reasonIds.add(ridNum);
      reasonById.set(ridNum, r);
    }
    const label = typeof r['label'] === 'string' ? (r['label'] as string).trim() : '';
    if (label === '') {
      errors.push(`reason ${ridNum}: reason label is required`);
    } else {
      if (label.length > 40) {
        errors.push(`reason ${ridNum}: reason label must be at most 40 characters`);
      }
      const low = label.toLowerCase();
      if (seenReasonLabels.has(low)) {
        errors.push(`reason already exists: ${label}`);
      } else {
        seenReasonLabels.add(low);
      }
    }
    if (r['kind'] !== 'accrual' && r['kind'] !== 'write_off' && r['kind'] !== 'any') {
      errors.push(`reason ${ridNum}: reason kind must be accrual, write_off or any`);
    }
    try {
      assertAmount(r['default_amount']);
    } catch (e) {
      errors.push(`reason ${ridNum}: ${e instanceof Error ? e.message : 'invalid default_amount'}`);
    }
    if (typeof r['is_active'] !== 'boolean') {
      errors.push(`reason ${ridNum}: reason is_active must be a boolean`);
    }
  }

  // ---- operations ----
  const opIdCounts = new Map<string, number>();
  const seenKeys = new Set<string>();
  const opById = new Map<string, Record<string, unknown>>();
  for (const raw of operations) {
    const op = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (typeof op['id'] === 'string' && op['id']) {
      opIdCounts.set(op['id'] as string, (opIdCounts.get(op['id'] as string) ?? 0) + 1);
      if (!opById.has(op['id'] as string)) opById.set(op['id'] as string, op);
    }
  }
  const reversalTargets = new Set<string>();
  for (const raw of operations) {
    const op = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const oid =
      typeof op['id'] === 'string' && op['id'] ? (op['id'] as string) : '#unknown';
    if (typeof op['id'] !== 'string' || (op['id'] as string).trim() === '') {
      errors.push('operation id is required');
    } else if ((opIdCounts.get(op['id'] as string) ?? 0) > 1) {
      errors.push(`duplicate operation id: ${op['id']}`);
    }
    const key = op['idempotency_key'];
    if (typeof key !== 'string' || key.trim() === '') {
      errors.push(`operation ${oid}: idempotency_key is required`);
    } else if (seenKeys.has(key)) {
      errors.push(`operation ${oid}: duplicate idempotency_key: ${key}`);
    } else {
      seenKeys.add(key);
    }
    try {
      assertAmount(op['amount']);
    } catch (e) {
      errors.push(`operation ${oid}: ${e instanceof Error ? e.message : 'invalid amount'}`);
    }
    if (op['op_type'] !== 'accrual' && op['op_type'] !== 'write_off' && op['op_type'] !== 'reversal') {
      errors.push(`operation ${oid}: operation op_type must be accrual, write_off or reversal`);
    }
    if (typeof op['student_id'] !== 'string' || !studentIds.has(op['student_id'] as string)) {
      errors.push(`operation ${oid}: unknown student_id: ${String(op['student_id'])}`);
    }
    if (op['reason_id'] != null && !reasonIds.has(op['reason_id'] as number)) {
      errors.push(`operation ${oid}: unknown reason_id: ${String(op['reason_id'])}`);
    }
    if (op['correction_of_id'] != null) {
      const targetId = op['correction_of_id'] as string;
      const target = opById.get(targetId);
      if (!target) {
        errors.push(`operation ${oid}: unknown operation: ${String(targetId)}`);
      } else {
        if (target['op_type'] === 'reversal') {
          errors.push(`operation ${oid}: cannot reverse a reversal operation`);
        }
        if (reversalTargets.has(targetId)) {
          errors.push(`operation ${oid}: operation was already reversed`);
        } else {
          reversalTargets.add(targetId);
        }
        if (op['source_op_type'] !== target['op_type']) {
          errors.push(`operation ${oid}: reversal source_op_type mismatch`);
        }
      }
    }
  }

  // ---- presets ----
  const seenPresetIds = new Set<string>();
  const seenPresetLabels = new Set<string>();
  for (const raw of presets) {
    const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const pid = typeof p['id'] === 'string' && p['id'] ? (p['id'] as string) : '#unknown';
    if (typeof p['id'] !== 'string' || (p['id'] as string).trim() === '') {
      errors.push('preset id is required');
    } else if (seenPresetIds.has(p['id'] as string)) {
      errors.push(`duplicate preset id: ${p['id']}`);
    } else {
      seenPresetIds.add(p['id'] as string);
    }
    const label = typeof p['label'] === 'string' ? (p['label'] as string).trim() : '';
    if (label === '') {
      errors.push(`preset ${pid}: preset label is required`);
    } else {
      if (label.length > 40) {
        errors.push(`preset ${pid}: preset label must be at most 40 characters`);
      }
      const low = label.toLowerCase();
      if (seenPresetLabels.has(low)) {
        errors.push(`preset already exists: ${label}`);
      } else {
        seenPresetLabels.add(low);
      }
    }
    try {
      assertAmount(p['amount']);
    } catch (e) {
      errors.push(`preset ${pid}: ${e instanceof Error ? e.message : 'invalid amount'}`);
    }
    if (p['reason_id'] != null) {
      const reason = reasonById.get(p['reason_id'] as number);
      if (!reason) {
        errors.push(`preset ${pid}: unknown reason_id: ${String(p['reason_id'])}`);
      } else if (reason['kind'] !== 'accrual' && reason['kind'] !== 'any') {
        errors.push(
          `preset ${pid}: reason "${String(reason['label'])}" cannot be used for accrual`,
        );
      }
    }
  }

  // ---- groups ----
  const seenGroupIds = new Set<string>();
  const seenGroupNames = new Set<string>();
  for (const raw of groups) {
    const g = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const gid = String(g['id']);
    if (seenGroupIds.has(gid)) {
      errors.push(`duplicate group id: ${gid}`);
    } else {
      seenGroupIds.add(gid);
    }
    const name = typeof g['name'] === 'string' ? (g['name'] as string).trim() : '';
    if (name === '') {
      errors.push('group_name is required');
    } else {
      if (name.length > MAX_GROUP_LEN) {
        errors.push(`group_name must be at most ${MAX_GROUP_LEN} characters`);
      }
      if (seenGroupNames.has(name)) {
        errors.push(`group already exists: ${name}`);
      } else {
        seenGroupNames.add(name);
      }
    }
    const weekday = typeof g['weekday'] === 'string' ? g['weekday'] : '';
    if (weekday !== '' && !(WEEKDAYS as readonly string[]).includes(weekday)) {
      errors.push(`group ${name || gid}: group weekday must be one of ${WEEKDAYS.join(', ')}`);
    }
    const time = typeof g['time'] === 'string' ? g['time'] : '';
    if (time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      errors.push(`group ${name || gid}: group time must be HH:MM`);
    }
  }

  // ---- drift: balance ≠ Σ эффектов (НЕ errors) ----
  const sums = new Map<string, number>();
  for (const raw of operations) {
    const op = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (typeof op['student_id'] !== 'string') continue;
    const sid = op['student_id'] as string;
    sums.set(sid, (sums.get(sid) ?? 0) + snapshotOperationEffect(op));
  }
  for (const raw of students) {
    const st = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (typeof st['id'] !== 'string' || !st['id'] || !Number.isInteger(st['balance'])) continue;
    const expected = sums.get(st['id'] as string) ?? 0;
    if (expected !== (st['balance'] as number)) {
      drift.push({
        student_id: st['id'] as string,
        expected,
        actual: st['balance'] as number,
      });
    }
  }
  return { errors, drift };
}

/**
 * Человекочитаемые заметки о починке дрейфа (для importJson/boot-тоста):
 * `Баланс «ФИО»: было X, стало Y (пересчитан по операциям)`.
 * Терпит битый вход (нет массива students → имена = id).
 */
export function driftRepairNotes(s: unknown, drift: SnapshotDrift[]): string[] {
  const names = new Map<string, string>();
  if (typeof s === 'object' && s !== null) {
    const arr = (s as Record<string, unknown>)['students'];
    if (Array.isArray(arr)) {
      for (const raw of arr) {
        const st = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
          string,
          unknown
        >;
        if (typeof st['id'] === 'string' && typeof st['full_name'] === 'string') {
          names.set(st['id'], st['full_name']);
        }
      }
    }
  }
  return drift.map(
    (d) =>
      `Баланс «${names.get(d.student_id) ?? d.student_id}»: было ${d.actual}, стало ${d.expected} (пересчитан по операциям)`,
  );
}

// ---------------------------------------------------------------------------
// Repository implementation
// ---------------------------------------------------------------------------

export function createLocalRepo(): LocalRepo {
  let state: DbState = loadState();
  const persist = () => {
    saveState(state);
    externalFlusher(cloneState(state));
  };

  const getStudentOrThrow = (id: string): Student => {
    const s = state.students.find((x) => x.id === id);
    if (!s) throw new ValidationError(`unknown student_id: ${id}`);
    return s;
  };

  const ensureGroupRow = (name: string): void => {
    if (!state.groups.some((g) => g.name === name)) {
      const nextId = state.groups.reduce((m, g) => Math.max(m, g.id), 0) + 1;
      state.groups.push({ id: nextId, name, weekday: '', time: '' });
    }
  };

  /** Зеркало single-group модели в group_members: одна запись на ученика. */
  const syncMember = (student_id: string, group_name: string): void => {
    state.group_members = state.group_members.filter((m) => m.student_id !== student_id);
    if (group_name) state.group_members.push({ student_id, group_name });
  };

  function assertGroupTitle(name: string): string {
    const title = name.trim();
    if (title.length === 0) throw new ValidationError('group_name is required');
    assertGroupName(title);
    return title;
  }

  /**
   * Общая конструкция reversal-операции (цель уже проверена вызывателем).
   * Reversal инвертирует балансный эффект; уход в минус разрешён
   * (проверки достаточности средств нет).
   */
  const buildReversal = (target: Operation, author_name?: string): Operation => ({
    id: newId(),
    student_id: target.student_id,
    op_type: 'reversal',
    amount: target.amount,
    reason_id: null,
    comment: `Reversal of ${target.id}`,
    author_name: author_name ?? '',
    // Вызыватели гарантируют: цель — не reversal (проверено до вызова).
    source_op_type: target.op_type as 'accrual' | 'write_off',
    idempotency_key: newId(),
    correction_of_id: target.id,
    bulk_key: `undo:${target.bulk_key ?? newId()}`,
    created_at: nowIso(),
  });

  return {
    createStudent(input: CreateStudentInput): Student {
      assertFullName(input.full_name);
      const group_name = (input.group_name ?? '').trim();
      assertGroupName(group_name);
      const student: Student = {
        id: newId(),
        first_name: input.first_name ?? '',
        last_name: input.last_name ?? '',
        patronymic: input.patronymic ?? '',
        full_name: input.full_name.trim(),
        group_name,
        parent_phone: input.parent_phone ?? '',
        birth_date: input.birth_date ?? '',
        balance: 0,
        status: 'active',
        created_at: nowIso(),
      };
      state.students.push(student);
      if (group_name) {
        ensureGroupRow(group_name);
        syncMember(student.id, group_name);
      }
      persist();
      return { ...student };
    },

    listStudents(filter?: { status?: StudentStatus; group_name?: string }): Student[] {
      return state.students
        .filter((s) => (filter?.status ? s.status === filter.status : true))
        .filter((s) => (filter?.group_name ? s.group_name === filter.group_name : true))
        .map((s) => ({ ...s }));
    },

    getStudent(id: string): Student | null {
      const s = state.students.find((x) => x.id === id);
      return s ? { ...s } : null;
    },

    archiveStudent(id: string): Student {
      const s = getStudentOrThrow(id);
      s.status = 'archived';
      persist();
      return { ...s };
    },

    restoreStudent(id: string): Student {
      const s = getStudentOrThrow(id);
      s.status = 'active';
      persist();
      return { ...s };
    },

    updateStudent(id: string, input: UpdateStudentInput): Student {
      const s = getStudentOrThrow(id);
      if (input.full_name !== undefined) {
        assertFullName(input.full_name);
        s.full_name = input.full_name.trim();
      }
      if (input.first_name !== undefined) s.first_name = input.first_name;
      if (input.last_name !== undefined) s.last_name = input.last_name;
      if (input.patronymic !== undefined) s.patronymic = input.patronymic;
      if (input.group_name !== undefined) {
        const group_name = input.group_name.trim();
        assertGroupName(group_name);
        s.group_name = group_name;
        if (group_name) ensureGroupRow(group_name);
        syncMember(s.id, group_name);
      }
      if (input.parent_phone !== undefined) s.parent_phone = input.parent_phone;
      if (input.birth_date !== undefined) s.birth_date = input.birth_date;
      persist();
      return { ...s };
    },

    addOperation(input: AddOperationInput): Operation {
      assertAmount(input.amount);
      assertComment(input.comment);
      const student = getStudentOrThrow(input.student_id);
      if (student.status !== 'active') {
        throw new ValidationError('student is archived');
      }
      if (input.reason_id != null) {
        assertReasonCompatible(findReason(state.reasons, input.reason_id), input.op_type);
      }
      if (input.idempotency_key) {
        const existing = state.operations.find(
          (o) => o.idempotency_key === input.idempotency_key,
        );
        if (existing) return { ...existing };
      }
      if (input.op_type === 'write_off' && student.balance < input.amount) {
        throw new ValidationError('insufficient balance for write_off');
      }
      const op: Operation = {
        id: newId(),
        student_id: student.id,
        op_type: input.op_type,
        amount: input.amount,
        reason_id: input.reason_id ?? null,
        comment: input.comment ?? '',
        author_name: input.author_name ?? '',
        source_op_type: null,
        idempotency_key: input.idempotency_key ?? newId(),
        correction_of_id: null,
        bulk_key: input.bulk_key ?? null,
        created_at: nowIso(),
      };
      student.balance += input.op_type === 'accrual' ? input.amount : -input.amount;
      state.operations.push(op);
      persist();
      return { ...op };
    },

    reverseOperation(operationId: string, author_name?: string): Operation {
      const target = state.operations.find((o) => o.id === operationId);
      if (!target) throw new ValidationError(`unknown operation: ${operationId}`);
      if (target.op_type === 'reversal') {
        throw new ValidationError('cannot reverse a reversal operation');
      }
      const already = state.operations.find((o) => o.correction_of_id === target.id);
      if (already) {
        throw new ValidationError('operation was already reversed');
      }
      const student = getStudentOrThrow(target.student_id);
      if (student.status === 'archived') {
        throw new ValidationError('cannot reverse operation of an archived student');
      }
      const reversal = buildReversal(target, author_name);
      student.balance += target.op_type === 'accrual' ? -target.amount : target.amount;
      state.operations.push(reversal);
      persist();
      return { ...reversal };
    },

    bulkReverse(
      operationIds: string[],
      author_name?: string,
    ): { reversed: Operation[]; skipped: { id: string; reason: string }[] } {
      const reversed: Operation[] = [];
      const skipped: { id: string; reason: string }[] = [];
      for (const id of operationIds) {
        const target = state.operations.find((o) => o.id === id);
        if (!target) {
          skipped.push({ id, reason: `unknown operation: ${id}` });
          continue;
        }
        // Групповое undo — только начисления (как bulkAccrual наоборот).
        if (target.op_type !== 'accrual') {
          skipped.push({ id, reason: `not an accrual operation: ${id}` });
          continue;
        }
        if (target.correction_of_id != null) {
          skipped.push({ id, reason: `cannot reverse a reversal operation: ${id}` });
          continue;
        }
        if (state.operations.some((o) => o.correction_of_id === target.id)) {
          skipped.push({ id, reason: `operation was already reversed: ${id}` });
          continue;
        }
        const student = state.students.find((s) => s.id === target.student_id);
        if (!student) {
          skipped.push({ id, reason: `unknown student_id: ${target.student_id}` });
          continue;
        }
        if (student.status !== 'active') {
          skipped.push({ id, reason: `student is archived: ${target.student_id}` });
          continue;
        }
        const reversal = buildReversal(target, author_name);
        student.balance -= target.amount;
        state.operations.push(reversal);
        reversed.push({ ...reversal });
      }
      persist();
      return { reversed, skipped };
    },

    bulkAccrual(items: BulkAccrualItem[], opts?: { bulkKey?: string }): Operation[] {
      // All-or-nothing: validate everything against a balance preview first.
      // Недостающие per-item ключи деривируются из opts.bulkKey
      // (`${bulkKey}:${student_id}:${index}`), иначе — как раньше (newId).
      const effectiveKeys = items.map((item, index) =>
        item.idempotency_key ?? (opts?.bulkKey ? `${opts.bulkKey}:${item.student_id}:${index}` : newId()),
      );
      const preview = new Map<string, number>(
        state.students.map((s) => [s.id, s.balance]),
      );
      const seenKeys = new Set<string>();
      for (const [i, item] of items.entries()) {
        assertAmount(item.amount);
        assertComment(item.comment);
        if (!preview.has(item.student_id)) {
          throw new ValidationError(`unknown student_id: ${item.student_id}`);
        }
        const target = state.students.find((s) => s.id === item.student_id);
        if (target && target.status !== 'active') {
          throw new ValidationError(`student is archived: ${item.student_id}`);
        }
        if (item.reason_id != null) {
          assertReasonCompatible(findReason(state.reasons, item.reason_id), 'accrual');
        }
        const key = effectiveKeys[i];
        if (seenKeys.has(key)) {
          throw new ValidationError(`duplicate idempotency_key in bulk: ${key}`);
        }
        seenKeys.add(key);
        preview.set(item.student_id, (preview.get(item.student_id) ?? 0) + item.amount);
      }
      // Дедуп против state: без bulkKey — throw на первом дубле (как раньше);
      // с bulkKey — полный сет совпал → идемпотентный повтор без эффекта,
      // частичное совпадение → throw.
      const matched = effectiveKeys.map((key) =>
        state.operations.find((o) => o.idempotency_key === key) ?? null,
      );
      if (opts?.bulkKey) {
        const hits = matched.filter((m) => m !== null);
        if (hits.length === effectiveKeys.length && hits.length > 0) {
          return hits.map((m) => ({ ...m }));
        }
        if (hits.length > 0) {
          throw new ValidationError(
            `bulkKey "${opts.bulkKey}" partially applied: ${hits.length} of ${effectiveKeys.length} already exist`,
          );
        }
      } else {
        for (const key of effectiveKeys) {
          if (state.operations.some((o) => o.idempotency_key === key)) {
            throw new ValidationError(`idempotency_key already exists: ${key}`);
          }
        }
      }
      // All valid — apply.
      const created: Operation[] = items.map((item, i) => {
        const student = getStudentOrThrow(item.student_id);
        const op: Operation = {
          id: newId(),
          student_id: student.id,
          op_type: 'accrual',
          amount: item.amount,
          reason_id: item.reason_id ?? null,
          comment: item.comment ?? '',
          author_name: item.author_name ?? '',
          source_op_type: null,
          idempotency_key: effectiveKeys[i],
          correction_of_id: null,
          bulk_key: item.bulk_key ?? opts?.bulkKey ?? null,
          created_at: nowIso(),
        };
        student.balance += item.amount;
        state.operations.push(op);
        return { ...op };
      });
      persist();
      return created;
    },

    listGroups(): GroupInfo[] {
      const names = new Set<string>();
      for (const g of state.groups) if (g.name) names.add(g.name);
      for (const s of state.students) if (s.group_name) names.add(s.group_name);
      const byName = new Map(state.groups.map((g) => [g.name, g]));
      const counts = new Map<string, number>();
      for (const s of state.students) {
        if (s.status !== 'active' || !s.group_name) continue;
        counts.set(s.group_name, (counts.get(s.group_name) ?? 0) + 1);
      }
      return [...names]
        .sort((a, b) => a.localeCompare(b, 'ru'))
        .map((name) => ({
          name,
          count: counts.get(name) ?? 0,
          weekday: byName.get(name)?.weekday ?? '',
          time: byName.get(name)?.time ?? '',
        }));
    },

    createGroup(
      name: string,
      schedule?: { weekday?: string; time?: string },
    ): { id: number; name: string; weekday: string; time: string } {
      const title = assertGroupTitle(name);
      const sched = assertGroupSchedule(schedule ?? {});
      if (state.groups.some((g) => g.name === title)) {
        throw new ValidationError(`group already exists: ${title}`);
      }
      // Группа может уже встречаться в students.group_name — просто материализуем строку.
      const nextId = state.groups.reduce((m, g) => Math.max(m, g.id), 0) + 1;
      const row = { id: nextId, name: title, ...sched };
      state.groups.push(row);
      persist();
      return { ...row };
    },

    setGroupSchedule(name: string, schedule: { weekday?: string; time?: string }): void {
      const title = name.trim();
      const sched = assertGroupSchedule(schedule);
      ensureGroupRow(title);
      const row = state.groups.find((g) => g.name === title);
      if (row) {
        row.weekday = sched.weekday;
        row.time = sched.time;
      }
      persist();
    },

    renameGroup(oldName: string, newName: string): void {
      const from = oldName.trim();
      const to = assertGroupTitle(newName);
      const exists =
        state.groups.some((g) => g.name === from) ||
        state.students.some((s) => s.group_name === from);
      if (!exists) throw new ValidationError(`unknown group: ${from}`);
      if (from !== to && state.groups.some((g) => g.name === to)) {
        throw new ValidationError(`group already exists: ${to}`);
      }
      if (from === to) return;
      const prev = state.groups.find((g) => g.name === from);
      ensureGroupRow(to);
      const target = state.groups.find((g) => g.name === to);
      if (target && prev) {
        target.weekday = prev.weekday ?? '';
        target.time = prev.time ?? '';
      }
      state.groups = state.groups.filter((g) => g.name !== from);
      for (const s of state.students) if (s.group_name === from) s.group_name = to;
      for (const m of state.group_members) if (m.group_name === from) m.group_name = to;
      persist();
    },

    deleteGroup(name: string): void {
      const title = name.trim();
      const exists =
        state.groups.some((g) => g.name === title) ||
        state.students.some((s) => s.group_name === title);
      if (!exists) throw new ValidationError(`unknown group: ${title}`);
      state.groups = state.groups.filter((g) => g.name !== title);
      state.group_members = state.group_members.filter((m) => m.group_name !== title);
      for (const s of state.students) if (s.group_name === title) s.group_name = '';
      persist();
    },

    addGroupMember(student_id: string, group_name: string): Student {
      const s = getStudentOrThrow(student_id);
      const title = assertGroupTitle(group_name);
      ensureGroupRow(title);
      s.group_name = title;
      syncMember(s.id, title);
      persist();
      return { ...s };
    },

    removeGroupMember(student_id: string): Student {
      const s = getStudentOrThrow(student_id);
      s.group_name = '';
      syncMember(s.id, '');
      persist();
      return { ...s };
    },

    moveStudent(student_id: string, new_group_name: string): Student {
      const s = getStudentOrThrow(student_id);
      const title = new_group_name.trim();
      assertGroupName(title);
      if (title) ensureGroupRow(title);
      s.group_name = title;
      syncMember(s.id, title);
      persist();
      return { ...s };
    },

    listPresets(): OperationPreset[] {
      return [...state.presets]
        .sort((a, b) => a.label.localeCompare(b.label, 'ru'))
        .map((p) => ({ ...p }));
    },

    createPreset(input: { label: string; amount: number; reason_id?: number | null }): OperationPreset {
      const label = (input.label ?? '').trim();
      if (label.length === 0) throw new ValidationError('preset label is required');
      if (label.length > 40) throw new ValidationError('preset label must be at most 40 characters');
      assertAmount(input.amount);
      const reason_id = input.reason_id ?? null;
      if (reason_id != null) {
        assertReasonCompatible(findReason(state.reasons, reason_id), 'accrual');
      }
      if (state.presets.some((p) => p.label.toLowerCase() === label.toLowerCase())) {
        throw new ValidationError(`preset already exists: ${label}`);
      }
      const preset: OperationPreset = { id: newId(), label, amount: input.amount, reason_id };
      state.presets.push(preset);
      persist();
      return { ...preset };
    },

    updatePreset(id: string, input: { label: string; amount: number; reason_id?: number | null }): OperationPreset {
      const p = state.presets.find((x) => x.id === id);
      if (!p) throw new ValidationError(`unknown preset: ${id}`);
      const label = (input.label ?? '').trim();
      if (label.length === 0) throw new ValidationError('preset label is required');
      if (label.length > 40) throw new ValidationError('preset label must be at most 40 characters');
      assertAmount(input.amount);
      const reason_id = input.reason_id ?? null;
      if (reason_id != null) {
        assertReasonCompatible(findReason(state.reasons, reason_id), 'accrual');
      }
      if (state.presets.some((x) => x.id !== id && x.label.toLowerCase() === label.toLowerCase())) {
        throw new ValidationError(`preset already exists: ${label}`);
      }
      p.label = label;
      p.amount = input.amount;
      p.reason_id = reason_id;
      persist();
      return { ...p };
    },

    deletePreset(id: string): void {
      const idx = state.presets.findIndex((x) => x.id === id);
      if (idx === -1) throw new ValidationError(`unknown preset: ${id}`);
      state.presets.splice(idx, 1);
      persist();
    },

    listOperations(filter?: { student_id?: string; op_type?: OpType }): Operation[] {
      return state.operations
        .filter((o) => (filter?.student_id ? o.student_id === filter.student_id : true))
        .filter((o) => (filter?.op_type ? o.op_type === filter.op_type : true))
        .map((o) => ({ ...o }));
    },

    listReasons(): ReasonTemplate[] {
      return state.reasons.map((r) => ({ ...r }));
    },

    createReason(input: { label: string; kind: ReasonKind; default_amount: number }): ReasonTemplate {
      const label = (input.label ?? '').trim();
      if (label.length === 0) throw new ValidationError('reason label is required');
      if (label.length > 40) throw new ValidationError('reason label must be at most 40 characters');
      assertReasonKind(input.kind);
      assertAmount(input.default_amount);
      if (state.reasons.some((r) => r.label.toLowerCase() === label.toLowerCase())) {
        throw new ValidationError(`reason already exists: ${label}`);
      }
      const id = state.reasons.reduce((m, r) => Math.max(m, r.id), 0) + 1;
      const reason: ReasonTemplate = { id, label, kind: input.kind, default_amount: input.default_amount, is_active: true };
      state.reasons.push(reason);
      persist();
      return { ...reason };
    },

    updateReason(id: number, input: { label: string; kind: ReasonKind; default_amount: number }): ReasonTemplate {
      const r = state.reasons.find((x) => x.id === id);
      if (!r) throw new ValidationError(`unknown reason: ${id}`);
      const label = (input.label ?? '').trim();
      if (label.length === 0) throw new ValidationError('reason label is required');
      if (label.length > 40) throw new ValidationError('reason label must be at most 40 characters');
      assertReasonKind(input.kind);
      assertAmount(input.default_amount);
      if (state.reasons.some((x) => x.id !== id && x.label.toLowerCase() === label.toLowerCase())) {
        throw new ValidationError(`reason already exists: ${label}`);
      }
      // Смена kind у используемой причины ломает совместимость старых
      // операций/пресетов (reason↔op_type), поэтому запрещена: label и
      // default_amount при этом меняются свободно.
      if (input.kind !== r.kind) {
        const ops = state.operations.filter((o) => o.reason_id === id).length;
        const prs = state.presets.filter((p) => p.reason_id === id).length;
        if (ops > 0 || prs > 0) {
          throw new ValidationError(
            'reason kind cannot be changed while in use: create a new reason and deactivate this one',
          );
        }
      }
      r.label = label;
      r.kind = input.kind;
      r.default_amount = input.default_amount;
      persist();
      return { ...r };
    },

    setReasonActive(id: number, is_active: boolean): ReasonTemplate {
      const r = state.reasons.find((x) => x.id === id);
      if (!r) throw new ValidationError(`unknown reason: ${id}`);
      r.is_active = is_active;
      persist();
      return { ...r };
    },

    deleteReason(id: number): void {
      const idx = state.reasons.findIndex((x) => x.id === id);
      if (idx === -1) throw new ValidationError(`unknown reason: ${id}`);
      const usage = this.reasonUsage(id);
      if (usage.operations > 0 || usage.presets > 0) {
        throw new ValidationError(
          `reason is in use: operations=${usage.operations}, presets=${usage.presets}`,
        );
      }
      state.reasons.splice(idx, 1);
      persist();
    },

    reasonUsage(id: number): { operations: number; presets: number } {
      return {
        operations: state.operations.filter((o) => o.reason_id === id).length,
        presets: state.presets.filter((p) => p.reason_id === id).length,
      };
    },

    exportJson(): string {
      return JSON.stringify(state, null, 2);
    },

    importJson(json: string): string[] {
      let parsed: DbState;
      try {
        parsed = JSON.parse(json) as DbState;
      } catch {
        throw new ValidationError('importJson: invalid JSON');
      }
      // Дрейф считаем ДО нормализации (было/стало); структурные ошибки
      // кидает normalizeSnapshot — состояние при этом не тронуто.
      const pre = validateSnapshot(parsed);
      const notes = driftRepairNotes(parsed, pre.drift);
      state = normalizeSnapshot(parsed, 'importJson');
      persist();
      return notes;
    },

    getSnapshot(): DbState {
      return cloneState(state);
    },

    replaceAll(next: DbState): void {
      state = normalizeSnapshot(cloneState(next), 'replaceAll');
      persist();
    },

    reset(): void {
      state = seededState();
      persist();
    },
  };
}

/** Default shared instance for the app shell (WP1 screens will use this). */
export const localRepo: LocalRepo = createLocalRepo();
