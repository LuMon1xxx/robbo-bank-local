/**
 * Общие типы RobboBank v0.2.0 (синхронизированы с Rust IPC `src-tauri/`).
 */

export type StudentStatus = 'active' | 'archived';
export type OpType = 'accrual' | 'write_off' | 'reversal';
export type ReasonKind = 'accrual' | 'write_off' | 'any';
export type ThemeMode = 'light' | 'dark' | 'system';

export const PALETTE_IDS = ['classic', 'ocean', 'forest', 'sunset', 'rose', 'graphite'] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];

export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;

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
  bulk_key: string | null;
  created_at: string;
}

export interface ReasonTemplate {
  id: number;
  label: string;
  kind: ReasonKind;
  default_amount: number;
  is_active: boolean;
  is_quick: boolean;
}

export interface Teacher {
  id: number;
  name: string;
}

export interface GroupInfo {
  id?: number;
  name: string;
  count: number;
  weekday: string;
  time: string;
}

export interface GroupScheduleInput {
  weekday?: string;
  time?: string;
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

export interface UpdateStudentInput {
  first_name?: string;
  last_name?: string;
  patronymic?: string;
  full_name?: string;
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

export interface BulkOperationItem {
  student_id: string;
  amount: number;
  reason_id?: number | null;
  comment?: string;
  author_name?: string;
  idempotency_key?: string;
}

export interface BulkOperationInput {
  op_type: 'accrual' | 'write_off';
  items: BulkOperationItem[];
  bulk_key?: string;
}

export interface ReasonInput {
  label: string;
  kind: ReasonKind;
  default_amount: number;
  is_quick?: boolean;
}

export interface BootstrapState {
  students: Student[];
  operations: Operation[];
  reasons: ReasonTemplate[];
  groups: GroupInfo[];
  repair_notes: string[];
}

export interface StudentMutationResult {
  student: Student;
  groups: GroupInfo[];
}

export interface BulkStudentsResult {
  students: Student[];
  groups: GroupInfo[];
}

export interface GroupMutationResult {
  groups: GroupInfo[];
  students: Student[];
}

export interface OperationMutationResult {
  operation: Operation;
  student: Student;
}

export interface BulkOperationResult {
  operations: Operation[];
  students: Student[];
}

export interface BulkReverseResult {
  reversed: Operation[];
  skipped: { id: string; reason: string }[];
  students: Student[];
}

export interface ImportBackupResult {
  state: BootstrapState;
  repair_notes: string[];
}

export interface BackupFileMeta {
  name: string;
  size_bytes: number;
  modified_at: string;
}

export interface BackupInfo {
  backups_dir: string;
  files: BackupFileMeta[];
  last_backup_at: string | null;
}

export interface CreateBackupResult {
  file_name: string;
  created_at: string;
}

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INSUFFICIENT_BALANCE'
  | 'ARCHIVED_STUDENT'
  | 'ALREADY_REVERSED'
  | 'REASON_IN_USE'
  | 'INVALID_JSON'
  | 'DB_ERROR'
  | 'INTERNAL_ERROR';

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  details?: unknown;
}

export interface InsufficientStudentDetail {
  student_id: string;
  full_name: string;
  balance: number;
  required: number;
}

export class ApiClientError extends Error {
  readonly code: ApiErrorCode;
  readonly rawMessage: string;
  readonly details?: unknown;

  constructor(code: ApiErrorCode, message: string, rawMessage?: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.rawMessage = rawMessage ?? message;
    this.details = details;
  }
}

export function formatGroupSchedule(g: Pick<GroupInfo, 'weekday' | 'time'>): string {
  return [g.weekday, g.time].filter(Boolean).join(' ');
}
