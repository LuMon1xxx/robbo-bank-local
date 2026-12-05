import { uid } from '../domain/utils';
import { mapBusinessError, validateAmountRU } from '../domain/validation';
import {
  ApiClientError,
  WEEKDAYS,
  type AddOperationInput,
  type ApiErrorCode,
  type BackupFileMeta,
  type BackupInfo,
  type BootstrapState,
  type BulkOperationInput,
  type BulkOperationResult,
  type BulkReverseResult,
  type BulkStudentsResult,
  type CreateBackupResult,
  type CreateStudentInput,
  type GroupInfo,
  type GroupMutationResult,
  type GroupScheduleInput,
  type ImportBackupResult,
  type InsufficientStudentDetail,
  type OpType,
  type Operation,
  type OperationMutationResult,
  type ReasonInput,
  type ReasonKind,
  type ReasonTemplate,
  type Student,
  type StudentMutationResult,
  type Teacher,
  type UpdateStudentInput,
} from '../types';

interface GroupRow {
  id: number;
  name: string;
  weekday: string;
  time: string;
}

interface InternalDb {
  students: Student[];
  operations: Operation[];
  reasons: ReasonTemplate[];
  teachers: Teacher[];
  groups: GroupRow[];
  group_members: { student_id: string; group_name: string }[];
  backups: { name: string; size_bytes: number; modified_at: string; json: string }[];
}

const SEED_TEACHERS: Teacher[] = [
  { id: 1, name: 'Учитель 1' },
  { id: 2, name: 'Учитель 2' },
];

const SEED_REASONS: ReasonTemplate[] = [
  { id: 1, label: 'За занятие', kind: 'accrual', default_amount: 4, is_active: true, is_quick: true },
  { id: 2, label: 'Активность', kind: 'accrual', default_amount: 5, is_active: true, is_quick: true },
  { id: 3, label: 'Прочее', kind: 'any', default_amount: 5, is_active: true, is_quick: false },
  { id: 4, label: 'Конкурс', kind: 'accrual', default_amount: 20, is_active: true, is_quick: false },
  { id: 5, label: 'Привёл друга', kind: 'accrual', default_amount: 15, is_active: true, is_quick: false },
  { id: 6, label: 'Олимпиада', kind: 'accrual', default_amount: 30, is_active: true, is_quick: false },
  { id: 7, label: 'Штраф', kind: 'write_off', default_amount: 5, is_active: true, is_quick: true },
  { id: 8, label: 'Нарушение', kind: 'write_off', default_amount: 10, is_active: true, is_quick: false },
];

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function fail(code: ApiErrorCode, raw: string, details?: unknown): never {
  throw new ApiClientError(code, mapBusinessError(raw, code), raw, details);
}

function nowIso(): string {
  return new Date().toISOString();
}

function opEffect(op: Pick<Operation, 'op_type' | 'amount' | 'source_op_type'>): number {
  if (op.op_type === 'accrual') return op.amount;
  if (op.op_type === 'write_off') return -op.amount;
  return op.source_op_type === 'accrual' ? -op.amount : op.amount;
}

function validateSchedule(schedule?: GroupScheduleInput): { weekday: string; time: string } {
  const weekday = (schedule?.weekday ?? '').trim();
  const time = (schedule?.time ?? '').trim();
  if (weekday !== '' && !(WEEKDAYS as readonly string[]).includes(weekday)) {
    fail('VALIDATION_ERROR', `group weekday must be one of ${WEEKDAYS.join(', ')}`);
  }
  if (time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    fail('VALIDATION_ERROR', 'group time must be HH:MM');
  }
  return { weekday, time };
}

function isReasonCompatible(kind: ReasonKind, opType: 'accrual' | 'write_off'): boolean {
  return kind === 'any' || kind === opType;
}

export class MemoryBackend {
  private db: InternalDb;
  private bootRepairNotes: string[] = [];

  constructor() {
    this.db = this.createSeededDb();
  }

  private createSeededDb(): InternalDb {
    return {
      students: [],
      operations: [],
      reasons: SEED_REASONS.map((r) => ({ ...r })),
      teachers: SEED_TEACHERS.map((t) => ({ ...t })),
      groups: [],
      group_members: [],
      backups: [],
    };
  }

  reset(): void {
    this.db = this.createSeededDb();
    this.bootRepairNotes = [];
  }

  private computeGroups(): GroupInfo[] {
    const counts = new Map<string, number>();
    for (const s of this.db.students) {
      if (s.status === 'active' && s.group_name.trim() !== '') {
        counts.set(s.group_name, (counts.get(s.group_name) ?? 0) + 1);
      }
    }
    const map = new Map<string, GroupInfo>();
    for (const g of this.db.groups) {
      map.set(g.name, {
        id: g.id,
        name: g.name,
        count: counts.get(g.name) ?? 0,
        weekday: g.weekday,
        time: g.time,
      });
    }
    for (const [name, count] of counts.entries()) {
      if (!map.has(name)) {
        map.set(name, { name, count, weekday: '', time: '' });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  private ensureGroupRow(name: string): void {
    if (!name) return;
    if (this.db.groups.some((g) => g.name === name)) return;
    const nextId = this.db.groups.reduce((m, g) => Math.max(m, g.id), 0) + 1;
    this.db.groups.push({ id: nextId, name, weekday: '', time: '' });
  }

  private syncGroupMember(studentId: string, groupName: string): void {
    this.db.group_members = this.db.group_members.filter((m) => m.student_id !== studentId);
    if (groupName) {
      this.ensureGroupRow(groupName);
      this.db.group_members.push({ student_id: studentId, group_name: groupName });
    }
  }

  async getBootstrapState(): Promise<BootstrapState> {
    const notes = [...this.bootRepairNotes];
    this.bootRepairNotes = [];
    return {
      students: clone(this.db.students),
      operations: clone(this.db.operations),
      reasons: clone(this.db.reasons),
      groups: this.computeGroups(),
      repair_notes: notes,
    };
  }

  private insertStudentInternal(input: CreateStudentInput): Student {
    const fullName = (input.full_name ?? '').trim();
    if (!fullName) fail('VALIDATION_ERROR', 'full_name is required');
    const groupName = (input.group_name ?? '').trim();
    if (groupName.length > 10) fail('VALIDATION_ERROR', 'group_name must be at most 10 characters');

    const student: Student = {
      id: uid('st'),
      first_name: (input.first_name ?? '').trim(),
      last_name: (input.last_name ?? '').trim(),
      patronymic: (input.patronymic ?? '').trim(),
      full_name: fullName,
      group_name: groupName,
      parent_phone: (input.parent_phone ?? '').trim(),
      birth_date: (input.birth_date ?? '').trim(),
      balance: 0,
      status: 'active',
      created_at: nowIso(),
    };
    this.db.students.push(student);
    if (groupName) this.syncGroupMember(student.id, groupName);
    return clone(student);
  }

  async createStudent(input: CreateStudentInput): Promise<StudentMutationResult> {
    const student = this.insertStudentInternal(input);
    return { student, groups: this.computeGroups() };
  }

  async updateStudent(id: string, input: UpdateStudentInput): Promise<StudentMutationResult> {
    const idx = this.db.students.findIndex((s) => s.id === id);
    if (idx === -1) fail('NOT_FOUND', `unknown student_id: ${id}`);
    const cur = this.db.students[idx];

    const nextFullName = input.full_name !== undefined ? input.full_name.trim() : cur.full_name;
    if (!nextFullName) fail('VALIDATION_ERROR', 'full_name is required');
    const nextGroup = input.group_name !== undefined ? input.group_name.trim() : cur.group_name;
    if (nextGroup.length > 10) fail('VALIDATION_ERROR', 'group_name must be at most 10 characters');

    const updated: Student = {
      ...cur,
      first_name: input.first_name !== undefined ? input.first_name.trim() : cur.first_name,
      last_name: input.last_name !== undefined ? input.last_name.trim() : cur.last_name,
      patronymic: input.patronymic !== undefined ? input.patronymic.trim() : cur.patronymic,
      full_name: nextFullName,
      group_name: nextGroup,
      parent_phone: input.parent_phone !== undefined ? input.parent_phone.trim() : cur.parent_phone,
      birth_date: input.birth_date !== undefined ? input.birth_date.trim() : cur.birth_date,
    };
    this.db.students[idx] = updated;
    if (input.group_name !== undefined) {
      this.syncGroupMember(updated.id, nextGroup);
    }
    return { student: clone(updated), groups: this.computeGroups() };
  }

  async archiveStudent(id: string): Promise<StudentMutationResult> {
    const st = this.db.students.find((s) => s.id === id);
    if (!st) fail('NOT_FOUND', `unknown student_id: ${id}`);
    st.status = 'archived';
    return { student: clone(st), groups: this.computeGroups() };
  }

  async restoreStudent(id: string): Promise<StudentMutationResult> {
    const st = this.db.students.find((s) => s.id === id);
    if (!st) fail('NOT_FOUND', `unknown student_id: ${id}`);
    st.status = 'active';
    return { student: clone(st), groups: this.computeGroups() };
  }

  async bulkCreateStudents(items: CreateStudentInput[]): Promise<BulkStudentsResult> {
    for (const item of items) {
      if (!(item.full_name ?? '').trim()) fail('VALIDATION_ERROR', 'full_name is required');
      if ((item.group_name ?? '').trim().length > 10) {
        fail('VALIDATION_ERROR', 'group_name must be at most 10 characters');
      }
    }
    const created: Student[] = [];
    for (const item of items) {
      created.push(this.insertStudentInternal(item));
    }
    return { students: created, groups: this.computeGroups() };
  }

  async bulkMoveStudents(studentIds: string[], groupName: string): Promise<BulkStudentsResult> {
    const nextGroup = groupName.trim();
    if (nextGroup.length > 10) fail('VALIDATION_ERROR', 'group_name must be at most 10 characters');
    const uniqueIds = Array.from(new Set(studentIds));
    for (const id of uniqueIds) {
      if (!this.db.students.some((s) => s.id === id)) {
        fail('NOT_FOUND', `unknown student_id: ${id}`);
      }
    }
    if (nextGroup) this.ensureGroupRow(nextGroup);
    const updated: Student[] = [];
    for (const id of uniqueIds) {
      const st = this.db.students.find((s) => s.id === id)!;
      st.group_name = nextGroup;
      this.syncGroupMember(st.id, nextGroup);
      updated.push(clone(st));
    }
    return { students: updated, groups: this.computeGroups() };
  }

  async bulkArchiveStudents(studentIds: string[]): Promise<BulkStudentsResult> {
    const uniqueIds = Array.from(new Set(studentIds));
    for (const id of uniqueIds) {
      if (!this.db.students.some((s) => s.id === id)) {
        fail('NOT_FOUND', `unknown student_id: ${id}`);
      }
    }
    const updated: Student[] = [];
    for (const id of uniqueIds) {
      const st = this.db.students.find((s) => s.id === id)!;
      st.status = 'archived';
      updated.push(clone(st));
    }
    return { students: updated, groups: this.computeGroups() };
  }

  private validateOperationItem(
    student: Student | undefined,
    studentId: string,
    opType: 'accrual' | 'write_off',
    amount: number,
    reasonId: number | null | undefined,
    comment: string,
  ): void {
    if (!student) fail('NOT_FOUND', `unknown student_id: ${studentId}`);
    if (student.status === 'archived') fail('ARCHIVED_STUDENT', 'student is archived');
    if (typeof amount !== 'number' || !Number.isInteger(amount)) {
      fail('VALIDATION_ERROR', 'amount must be an integer');
    }
    if (validateAmountRU(amount)) {
      fail('VALIDATION_ERROR', 'amount must be between 1 and 100000');
    }
    if (comment.length > 5000) {
      fail('VALIDATION_ERROR', 'comment must be at most 5000 characters');
    }
    if (reasonId != null) {
      const reason = this.db.reasons.find((r) => r.id === reasonId);
      if (!reason) fail('NOT_FOUND', `unknown reason_id: ${reasonId}`);
      if (!reason.is_active) fail('VALIDATION_ERROR', `reason ${reasonId} is inactive`);
      if (!isReasonCompatible(reason.kind, opType)) {
        fail('VALIDATION_ERROR', `reason ${reasonId} cannot be used for ${opType}`);
      }
    }
  }

  async addOperation(input: AddOperationInput): Promise<OperationMutationResult> {
    const idempKey = input.idempotency_key?.trim() || uid('op');
    const existing = this.db.operations.find((o) => o.idempotency_key === idempKey);
    if (existing) {
      const st = this.db.students.find((s) => s.id === existing.student_id)!;
      return { operation: clone(existing), student: clone(st) };
    }

    const st = this.db.students.find((s) => s.id === input.student_id);
    const comment = (input.comment ?? '').trim();
    this.validateOperationItem(st, input.student_id, input.op_type, input.amount, input.reason_id, comment);

    if (input.op_type === 'write_off' && st!.balance < input.amount) {
      fail('INSUFFICIENT_BALANCE', 'insufficient balance for write_off', {
        insufficient: [
          {
            student_id: st!.id,
            full_name: st!.full_name,
            balance: st!.balance,
            required: input.amount,
          },
        ],
      });
    }

    const op: Operation = {
      id: uid('op'),
      student_id: st!.id,
      op_type: input.op_type,
      amount: input.amount,
      reason_id: input.reason_id ?? null,
      comment,
      author_name: (input.author_name ?? '').trim(),
      source_op_type: null,
      idempotency_key: idempKey,
      correction_of_id: null,
      bulk_key: input.bulk_key ?? null,
      created_at: nowIso(),
    };
    st!.balance += input.op_type === 'accrual' ? input.amount : -input.amount;
    this.db.operations.push(op);
    return { operation: clone(op), student: clone(st!) };
  }

  async bulkOperation(input: BulkOperationInput): Promise<BulkOperationResult> {
    if (input.items.length === 0) return { operations: [], students: [] };
    const bulkKey = input.bulk_key?.trim() || uid('bulk');

    const keys = input.items.map((item, idx) => item.idempotency_key?.trim() || `${bulkKey}:${idx}`);
    const existingOps = keys
      .map((k) => this.db.operations.find((o) => o.idempotency_key === k))
      .filter((o): o is Operation => Boolean(o));

    if (existingOps.length === input.items.length) {
      const touched = Array.from(new Set(existingOps.map((o) => o.student_id))).map(
        (id) => this.db.students.find((s) => s.id === id)!,
      );
      return { operations: clone(existingOps), students: clone(touched) };
    }
    if (existingOps.length > 0) {
      fail('CONFLICT', 'bulk_key partial idempotency conflict');
    }

    const byBulk = this.db.operations.filter((o) => o.bulk_key === bulkKey);
    if (byBulk.length > 0) {
      fail('CONFLICT', 'bulk_key partial idempotency conflict');
    }

    const previewBalance = new Map<string, number>();
    const requiredByStudent = new Map<string, number>();
    const studentMap = new Map(this.db.students.map((s) => [s.id, s]));

    for (const item of input.items) {
      const st = studentMap.get(item.student_id);
      const comment = (item.comment ?? '').trim();
      this.validateOperationItem(st, item.student_id, input.op_type, item.amount, item.reason_id, comment);

      const cur = previewBalance.get(item.student_id) ?? st!.balance;
      const delta = input.op_type === 'accrual' ? item.amount : -item.amount;
      previewBalance.set(item.student_id, cur + delta);
      if (input.op_type === 'write_off') {
        requiredByStudent.set(item.student_id, (requiredByStudent.get(item.student_id) ?? 0) + item.amount);
      }
    }

    if (input.op_type === 'write_off') {
      const insufficient: InsufficientStudentDetail[] = [];
      for (const [studentId, after] of previewBalance.entries()) {
        if (after < 0) {
          const st = studentMap.get(studentId)!;
          insufficient.push({
            student_id: studentId,
            full_name: st.full_name,
            balance: st.balance,
            required: requiredByStudent.get(studentId) ?? 0,
          });
        }
      }
      if (insufficient.length > 0) {
        fail('INSUFFICIENT_BALANCE', 'insufficient balance for write_off', { insufficient });
      }
    }

    const createdOps: Operation[] = [];
    const touchedIds = new Set<string>();
    const ts = nowIso();

    input.items.forEach((item, idx) => {
      const st = studentMap.get(item.student_id)!;
      const op: Operation = {
        id: uid('op'),
        student_id: st.id,
        op_type: input.op_type,
        amount: item.amount,
        reason_id: item.reason_id ?? null,
        comment: (item.comment ?? '').trim(),
        author_name: (item.author_name ?? '').trim(),
        source_op_type: null,
        idempotency_key: keys[idx],
        correction_of_id: null,
        bulk_key: bulkKey,
        created_at: ts,
      };
      st.balance += input.op_type === 'accrual' ? item.amount : -item.amount;
      this.db.operations.push(op);
      createdOps.push(op);
      touchedIds.add(st.id);
    });

    const touchedStudents = Array.from(touchedIds).map((id) => studentMap.get(id)!);
    return { operations: clone(createdOps), students: clone(touchedStudents) };
  }

  private reverseOneInternal(operationId: string, authorName: string): Operation {
    const target = this.db.operations.find((o) => o.id === operationId);
    if (!target) fail('NOT_FOUND', `unknown operation: ${operationId}`);
    if (target.op_type === 'reversal') {
      fail('VALIDATION_ERROR', 'cannot reverse a reversal operation');
    }
    if (this.db.operations.some((o) => o.correction_of_id === target.id)) {
      fail('ALREADY_REVERSED', 'operation was already reversed');
    }
    const st = this.db.students.find((s) => s.id === target.student_id);
    if (!st) fail('NOT_FOUND', `unknown student_id: ${target.student_id}`);
    if (st.status === 'archived') {
      fail('ARCHIVED_STUDENT', 'cannot reverse operation of an archived student');
    }

    const sourceType: 'accrual' | 'write_off' = target.op_type === 'accrual' ? 'accrual' : 'write_off';
    const reversal: Operation = {
      id: uid('rev'),
      student_id: target.student_id,
      op_type: 'reversal',
      amount: target.amount,
      reason_id: target.reason_id,
      comment: target.comment ? `Отмена: ${target.comment}` : 'Отмена операции',
      author_name: authorName.trim(),
      source_op_type: sourceType,
      idempotency_key: `rev:${target.id}`,
      correction_of_id: target.id,
      bulk_key: target.bulk_key ? `undo:${target.bulk_key}` : null,
      created_at: nowIso(),
    };
    st.balance += sourceType === 'accrual' ? -target.amount : target.amount;
    this.db.operations.push(reversal);
    return reversal;
  }

  async reverseOperation(operationId: string, authorName = ''): Promise<OperationMutationResult> {
    const op = this.reverseOneInternal(operationId, authorName);
    const st = this.db.students.find((s) => s.id === op.student_id)!;
    return { operation: clone(op), student: clone(st) };
  }

  async bulkReverse(operationIds: string[], authorName = ''): Promise<BulkReverseResult> {
    const reversed: Operation[] = [];
    const skipped: { id: string; reason: string }[] = [];
    const touchedIds = new Set<string>();
    const seen = new Set<string>();

    for (const id of operationIds) {
      if (seen.has(id)) {
        skipped.push({ id, reason: 'Дубликат в списке отмены' });
        continue;
      }
      seen.add(id);
      try {
        const rev = this.reverseOneInternal(id, authorName);
        reversed.push(rev);
        touchedIds.add(rev.student_id);
      } catch (e) {
        skipped.push({
          id,
          reason: e instanceof Error ? e.message : 'Не удалось отменить',
        });
      }
    }

    const students = Array.from(touchedIds).map(
      (id) => this.db.students.find((s) => s.id === id)!,
    );
    return { reversed: clone(reversed), skipped, students: clone(students) };
  }

  async createReason(input: ReasonInput): Promise<ReasonTemplate> {
    const label = input.label.trim();
    if (!label) fail('VALIDATION_ERROR', 'reason label is required');
    if (label.length > 40) fail('VALIDATION_ERROR', 'reason label must be at most 40 characters');
    if (validateAmountRU(input.default_amount)) {
      fail('VALIDATION_ERROR', 'amount must be between 1 and 100000');
    }
    if (this.db.reasons.some((r) => r.label.toLowerCase() === label.toLowerCase())) {
      fail('CONFLICT', `reason already exists: ${label}`);
    }
    const nextId = this.db.reasons.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    const created: ReasonTemplate = {
      id: nextId,
      label,
      kind: input.kind,
      default_amount: input.default_amount,
      is_active: true,
      is_quick: Boolean(input.is_quick),
    };
    this.db.reasons.push(created);
    return clone(created);
  }

  async updateReason(id: number, input: ReasonInput): Promise<ReasonTemplate> {
    const reason = this.db.reasons.find((r) => r.id === id);
    if (!reason) fail('NOT_FOUND', `unknown reason: ${id}`);
    const label = input.label.trim();
    if (!label) fail('VALIDATION_ERROR', 'reason label is required');
    if (label.length > 40) fail('VALIDATION_ERROR', 'reason label must be at most 40 characters');
    if (validateAmountRU(input.default_amount)) {
      fail('VALIDATION_ERROR', 'amount must be between 1 and 100000');
    }
    if (this.db.reasons.some((r) => r.id !== id && r.label.toLowerCase() === label.toLowerCase())) {
      fail('CONFLICT', `reason already exists: ${label}`);
    }
    if (reason.kind !== input.kind && this.db.operations.some((o) => o.reason_id === id)) {
      fail(
        'REASON_IN_USE',
        'reason kind cannot be changed while in use: create a new reason and deactivate this one',
      );
    }
    reason.label = label;
    reason.kind = input.kind;
    reason.default_amount = input.default_amount;
    if (input.is_quick !== undefined) reason.is_quick = Boolean(input.is_quick);
    return clone(reason);
  }

  async setReasonActive(id: number, isActive: boolean): Promise<ReasonTemplate> {
    const reason = this.db.reasons.find((r) => r.id === id);
    if (!reason) fail('NOT_FOUND', `unknown reason: ${id}`);
    reason.is_active = isActive;
    return clone(reason);
  }

  async setReasonQuick(id: number, isQuick: boolean): Promise<ReasonTemplate> {
    const reason = this.db.reasons.find((r) => r.id === id);
    if (!reason) fail('NOT_FOUND', `unknown reason: ${id}`);
    reason.is_quick = isQuick;
    return clone(reason);
  }

  async deleteReason(id: number): Promise<void> {
    const idx = this.db.reasons.findIndex((r) => r.id === id);
    if (idx === -1) fail('NOT_FOUND', `unknown reason: ${id}`);
    if (this.db.operations.some((o) => o.reason_id === id)) {
      fail('REASON_IN_USE', 'reason cannot be deleted while in use: deactivate it instead');
    }
    this.db.reasons.splice(idx, 1);
  }

  async createGroup(name: string, schedule?: GroupScheduleInput): Promise<GroupInfo> {
    const trimmed = name.trim();
    if (!trimmed) fail('VALIDATION_ERROR', 'group_name is required');
    if (trimmed.length > 10) fail('VALIDATION_ERROR', 'group_name must be at most 10 characters');
    if (this.computeGroups().some((g) => g.name.toLowerCase() === trimmed.toLowerCase())) {
      fail('CONFLICT', `group already exists: ${trimmed}`);
    }
    const { weekday, time } = validateSchedule(schedule);
    const nextId = this.db.groups.reduce((m, g) => Math.max(m, g.id), 0) + 1;
    const row: GroupRow = { id: nextId, name: trimmed, weekday, time };
    this.db.groups.push(row);
    return { id: row.id, name: row.name, count: 0, weekday: row.weekday, time: row.time };
  }

  async setGroupSchedule(name: string, schedule: GroupScheduleInput): Promise<GroupInfo> {
    const trimmed = name.trim();
    if (!trimmed) fail('VALIDATION_ERROR', 'group_name is required');
    const all = this.computeGroups();
    if (!all.some((g) => g.name === trimmed)) fail('NOT_FOUND', `unknown group: ${trimmed}`);
    const { weekday, time } = validateSchedule(schedule);
    this.ensureGroupRow(trimmed);
    const row = this.db.groups.find((g) => g.name === trimmed)!;
    row.weekday = weekday;
    row.time = time;
    return this.computeGroups().find((g) => g.name === trimmed)!;
  }

  async renameGroup(oldName: string, newName: string): Promise<GroupMutationResult> {
    const from = oldName.trim();
    const to = newName.trim();
    if (!to) fail('VALIDATION_ERROR', 'group_name is required');
    if (to.length > 10) fail('VALIDATION_ERROR', 'group_name must be at most 10 characters');
    const all = this.computeGroups();
    if (!all.some((g) => g.name === from)) fail('NOT_FOUND', `unknown group: ${from}`);
    if (from !== to && all.some((g) => g.name.toLowerCase() === to.toLowerCase())) {
      fail('CONFLICT', `group already exists: ${to}`);
    }
    this.ensureGroupRow(from);
    for (const g of this.db.groups) {
      if (g.name === from) g.name = to;
    }
    for (const s of this.db.students) {
      if (s.group_name === from) s.group_name = to;
    }
    for (const m of this.db.group_members) {
      if (m.group_name === from) m.group_name = to;
    }
    return { groups: this.computeGroups(), students: clone(this.db.students) };
  }

  async deleteGroup(name: string): Promise<GroupMutationResult> {
    const trimmed = name.trim();
    if (!this.computeGroups().some((g) => g.name === trimmed)) {
      fail('NOT_FOUND', `unknown group: ${trimmed}`);
    }
    this.db.groups = this.db.groups.filter((g) => g.name !== trimmed);
    for (const s of this.db.students) {
      if (s.group_name === trimmed) s.group_name = '';
    }
    this.db.group_members = this.db.group_members.filter((m) => m.group_name !== trimmed);
    return { groups: this.computeGroups(), students: clone(this.db.students) };
  }

  async exportBackupJson(): Promise<string> {
    return JSON.stringify(
      {
        students: this.db.students,
        operations: this.db.operations,
        reasons: this.db.reasons,
        teachers: this.db.teachers,
        groups: this.db.groups,
        group_members: this.db.group_members,
        presets: [],
      },
      null,
      2,
    );
  }

  async importBackupJson(json: string): Promise<ImportBackupResult> {
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(json) as Record<string, unknown>;
    } catch {
      fail('INVALID_JSON', 'importJson: invalid JSON');
    }
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.students) || !Array.isArray(raw.operations)) {
      fail('VALIDATION_ERROR', 'importJson: missing students/operations arrays');
    }

    const errors: string[] = [];
    const studentIds = new Set<string>();
    const students: Student[] = [];

    for (let i = 0; i < raw.students.length; i++) {
      const item = raw.students[i] as Record<string, unknown>;
      if (!item || typeof item !== 'object') {
        errors.push(`student[${i}]: not an object`);
        continue;
      }
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!id) errors.push(`student[${i}]: student id is required`);
      else if (studentIds.has(id)) errors.push(`duplicate student id: ${id}`);
      studentIds.add(id);

      const fullName = typeof item.full_name === 'string' ? item.full_name.trim() : '';
      if (!fullName) errors.push(`student ${id || i}: full_name is required`);

      const groupName = typeof item.group_name === 'string' ? item.group_name.trim() : '';
      if (groupName.length > 10) errors.push(`student ${id || i}: group_name must be at most 10 characters`);

      const status = item.status;
      if (status !== 'active' && status !== 'archived') {
        errors.push(`student ${id || i}: student status must be active or archived`);
      }

      const balance = item.balance;
      if (typeof balance !== 'number' || !Number.isInteger(balance)) {
        errors.push(`student ${id || i}: student balance must be an integer`);
      }

      const createdAt = typeof item.created_at === 'string' ? item.created_at : '';
      if (!createdAt || Number.isNaN(Date.parse(createdAt))) {
        errors.push(`student ${id || i}: student created_at is invalid`);
      }

      students.push({
        id,
        first_name: typeof item.first_name === 'string' ? item.first_name : '',
        last_name: typeof item.last_name === 'string' ? item.last_name : '',
        patronymic: typeof item.patronymic === 'string' ? item.patronymic : '',
        full_name: fullName,
        group_name: groupName,
        parent_phone: typeof item.parent_phone === 'string' ? item.parent_phone : '',
        birth_date: typeof item.birth_date === 'string' ? item.birth_date : '',
        balance: typeof balance === 'number' ? balance : 0,
        status: status === 'archived' ? 'archived' : 'active',
        created_at: createdAt,
      });
    }

    // Reasons (fallback to seeds when absent/empty, like robbo-test-data.json)
    const reasons: ReasonTemplate[] = [];
    const reasonIds = new Set<number>();
    const rawReasons = Array.isArray(raw.reasons) && raw.reasons.length > 0 ? raw.reasons : SEED_REASONS;
    for (let i = 0; i < rawReasons.length; i++) {
      const r = rawReasons[i] as Record<string, unknown>;
      const id = r.id;
      if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
        errors.push(`reason[${i}]: reason id must be a positive integer`);
        continue;
      }
      if (reasonIds.has(id)) errors.push(`duplicate reason id: ${id}`);
      reasonIds.add(id);
      const label = typeof r.label === 'string' ? r.label.trim() : '';
      if (!label) errors.push(`reason ${id}: reason label is required`);
      if (label.length > 40) errors.push(`reason ${id}: reason label must be at most 40 characters`);
      const kind = r.kind;
      if (kind !== 'accrual' && kind !== 'write_off' && kind !== 'any') {
        errors.push(`reason ${id}: reason kind must be accrual, write_off or any`);
      }
      const isActive = typeof r.is_active === 'boolean' ? r.is_active : r.is_active === 1;
      if (typeof r.is_active !== 'boolean' && r.is_active !== 0 && r.is_active !== 1) {
        errors.push(`reason ${id}: reason is_active must be a boolean`);
      }
      const defaultAmount =
        typeof r.default_amount === 'number' && Number.isInteger(r.default_amount)
          ? Math.max(1, r.default_amount)
          : 1;
      reasons.push({
        id,
        label,
        kind: (kind as ReasonKind) ?? 'any',
        default_amount: defaultAmount,
        is_active: isActive,
        is_quick: Boolean(r.is_quick),
      });
    }

    // Legacy presets validation & migration -> reason_templates (is_quick = true)
    if (Array.isArray(raw.presets)) {
      const presetIds = new Set<string>();
      for (let i = 0; i < raw.presets.length; i++) {
        const p = raw.presets[i] as Record<string, unknown>;
        const pid = typeof p.id === 'string' ? p.id.trim() : '';
        if (!pid) errors.push(`preset[${i}]: preset id is required`);
        else if (presetIds.has(pid)) errors.push(`duplicate preset id: ${pid}`);
        presetIds.add(pid);

        const label = typeof p.label === 'string' ? p.label.trim() : '';
        if (!label) errors.push(`preset ${pid || i}: preset label is required`);
        if (label.length > 40) errors.push(`preset ${pid || i}: preset label must be at most 40 characters`);

        const amount = p.amount;
        if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > 100000) {
          errors.push(`preset ${pid || i}: amount must be between 1 and 100000`);
        }

        const rid = p.reason_id == null ? null : Number(p.reason_id);
        let refKind: ReasonKind = 'accrual';
        if (rid != null) {
          const ref = reasons.find((r) => r.id === rid);
          if (!ref) {
            errors.push(`preset ${pid || i}: unknown reason_id: ${String(p.reason_id)}`);
          } else if (ref.kind === 'write_off') {
            errors.push(`preset ${pid || i}: reason ${rid} cannot be used for accrual`);
          } else {
            refKind = ref.kind;
          }
        }

        if (label && typeof amount === 'number' && Number.isInteger(amount) && amount >= 1) {
          const existingMatch = reasons.find(
            (r) =>
              r.label.trim().toLowerCase() === label.toLowerCase() &&
              r.default_amount === amount &&
              (r.kind === 'accrual' || r.kind === 'any'),
          );
          if (existingMatch) {
            existingMatch.is_quick = true;
          } else {
            let finalLabel = label;
            if (reasons.some((r) => r.label.trim().toLowerCase() === finalLabel.toLowerCase())) {
              const suffix = ` (+${amount})`;
              finalLabel = `${label.slice(0, 40 - suffix.length)}${suffix}`;
            }
            const nextId = reasons.reduce((m, r) => Math.max(m, r.id), 0) + 1;
            reasons.push({
              id: nextId,
              label: finalLabel,
              kind: refKind,
              default_amount: amount,
              is_active: true,
              is_quick: true,
            });
            reasonIds.add(nextId);
          }
        }
      }
    }

    // Operations validation
    const opIds = new Set<string>();
    const idempKeys = new Set<string>();
    const operations: Operation[] = [];
    for (let i = 0; i < raw.operations.length; i++) {
      const o = raw.operations[i] as Record<string, unknown>;
      const id = typeof o.id === 'string' ? o.id.trim() : '';
      if (!id) errors.push(`operation[${i}]: operation id is required`);
      else if (opIds.has(id)) errors.push(`duplicate operation id: ${id}`);
      opIds.add(id);

      const studentId = typeof o.student_id === 'string' ? o.student_id.trim() : '';
      if (!studentIds.has(studentId)) errors.push(`operation ${id || i}: unknown student_id: ${studentId}`);

      const idemp = typeof o.idempotency_key === 'string' ? o.idempotency_key.trim() : '';
      if (!idemp) errors.push(`operation ${id || i}: idempotency_key is required`);
      else if (idempKeys.has(idemp)) errors.push(`duplicate idempotency_key: ${idemp}`);
      idempKeys.add(idemp);

      const opType = o.op_type as OpType;
      if (opType !== 'accrual' && opType !== 'write_off' && opType !== 'reversal') {
        errors.push(`operation ${id || i}: operation op_type must be accrual, write_off or reversal`);
      }

      const amount = o.amount;
      if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > 100000) {
        errors.push(`operation ${id || i}: amount must be between 1 and 100000`);
      }

      const reasonId = o.reason_id == null ? null : Number(o.reason_id);
      if (reasonId != null && !reasonIds.has(reasonId)) {
        errors.push(`operation ${id || i}: unknown reason_id: ${String(o.reason_id)}`);
      }

      const comment = typeof o.comment === 'string' ? o.comment : '';
      if (comment.length > 5000) errors.push(`operation ${id || i}: comment must be at most 5000 characters`);

      operations.push({
        id,
        student_id: studentId,
        op_type: opType,
        amount: typeof amount === 'number' ? amount : 1,
        reason_id: reasonId,
        comment,
        author_name: typeof o.author_name === 'string' ? o.author_name : '',
        source_op_type:
          o.source_op_type === 'accrual' || o.source_op_type === 'write_off' ? o.source_op_type : null,
        idempotency_key: idemp,
        correction_of_id: typeof o.correction_of_id === 'string' ? o.correction_of_id : null,
        bulk_key: typeof o.bulk_key === 'string' ? o.bulk_key : null,
        created_at: typeof o.created_at === 'string' ? o.created_at : nowIso(),
      });
    }

    // Reversal integrity
    const opById = new Map(operations.map((o) => [o.id, o]));
    const reversedTargets = new Set<string>();
    for (const o of operations) {
      if (o.correction_of_id) {
        if (o.correction_of_id === o.id) {
          errors.push(`operation ${o.id}: cannot reverse self`);
          continue;
        }
        const target = opById.get(o.correction_of_id);
        if (!target) {
          errors.push(`operation ${o.id}: unknown operation ${o.correction_of_id}`);
          continue;
        }
        if (target.op_type === 'reversal') {
          errors.push(`operation ${o.id}: cannot reverse a reversal operation`);
        }
        if (reversedTargets.has(target.id)) {
          errors.push(`operation ${o.id}: operation was already reversed`);
        }
        reversedTargets.add(target.id);
        if (o.source_op_type !== target.op_type) {
          errors.push(`operation ${o.id}: reversal source_op_type mismatch`);
        }
      }
    }

    // Groups
    const groups: GroupRow[] = [];
    if (Array.isArray(raw.groups)) {
      const seenNames = new Set<string>();
      raw.groups.forEach((g, idx) => {
        const item = g as Record<string, unknown>;
        const name = typeof item.name === 'string' ? item.name.trim() : '';
        if (!name) errors.push(`group[${idx}]: group_name is required`);
        else if (name.length > 10) errors.push(`group ${name}: group_name must be at most 10 characters`);
        if (seenNames.has(name.toLowerCase())) errors.push(`duplicate group: ${name}`);
        seenNames.add(name.toLowerCase());
        const weekday = typeof item.weekday === 'string' ? item.weekday.trim() : '';
        const time = typeof item.time === 'string' ? item.time.trim() : '';
        if (weekday && !(WEEKDAYS as readonly string[]).includes(weekday)) {
          errors.push(`group ${name}: group weekday must be one of ${WEEKDAYS.join(', ')}`);
        }
        if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
          errors.push(`group ${name}: group time must be HH:MM`);
        }
        groups.push({ id: idx + 1, name, weekday, time });
      });
    }

    if (errors.length > 0) {
      fail('VALIDATION_ERROR', `importJson: ${errors.slice(0, 5).join('; ')}`);
    }

    // Level 2: balance drift repair
    const expectedSum = new Map<string, number>();
    for (const o of operations) {
      expectedSum.set(o.student_id, (expectedSum.get(o.student_id) ?? 0) + opEffect(o));
    }
    const repairNotes: string[] = [];
    for (const st of students) {
      const expected = expectedSum.get(st.id) ?? 0;
      if (st.balance !== expected) {
        repairNotes.push(`${st.full_name}: ${st.balance} → ${expected}`);
        st.balance = expected;
      }
    }

    const teachers: Teacher[] =
      Array.isArray(raw.teachers) && raw.teachers.length > 0
        ? (raw.teachers as Teacher[])
        : SEED_TEACHERS.map((t) => ({ ...t }));

    const groupMembers: { student_id: string; group_name: string }[] = [];
    for (const st of students) {
      if (st.group_name) {
        if (!groups.some((g) => g.name === st.group_name)) {
          groups.push({ id: groups.length + 1, name: st.group_name, weekday: '', time: '' });
        }
        groupMembers.push({ student_id: st.id, group_name: st.group_name });
      }
    }

    this.db.students = students;
    this.db.operations = operations;
    this.db.reasons = reasons;
    this.db.teachers = teachers;
    this.db.groups = groups;
    this.db.group_members = groupMembers;

    return {
      state: await this.getBootstrapState(),
      repair_notes: repairNotes,
    };
  }

  async openBackupsFolder(): Promise<void> {
    // No-op in memory mode
  }

  async getBackupInfo(): Promise<BackupInfo> {
    const files: BackupFileMeta[] = this.db.backups.map((b) => ({
      name: b.name,
      size_bytes: b.size_bytes,
      modified_at: b.modified_at,
    }));
    return {
      backups_dir: 'memory://backups',
      files,
      last_backup_at: files[0]?.modified_at ?? null,
    };
  }

  async createBackupNow(): Promise<CreateBackupResult> {
    const json = await this.exportBackupJson();
    const createdAt = nowIso();
    const name = `robbo-autobackup-${createdAt.slice(0, 16).replace(/[:T]/g, '-')}.json`;
    this.db.backups.unshift({
      name,
      size_bytes: json.length,
      modified_at: createdAt,
      json,
    });
    if (this.db.backups.length > 10) this.db.backups.length = 10;
    return { file_name: name, created_at: createdAt };
  }
}

export const memoryBackend = new MemoryBackend();

export function createMemoryBackend(): MemoryBackend {
  return new MemoryBackend();
}
