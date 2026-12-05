import { mapBusinessError } from '../domain/validation';
import {
  ApiClientError,
  type AddOperationInput,
  type ApiErrorCode,
  type ApiErrorPayload,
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
  type OperationMutationResult,
  type ReasonInput,
  type ReasonTemplate,
  type StudentMutationResult,
  type UpdateStudentInput,
} from '../types';
import { memoryBackend } from './memoryBackend';

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

function parseInvokeError(err: unknown): ApiClientError {
  if (err instanceof ApiClientError) return err;
  if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
    const payload = err as Partial<ApiErrorPayload>;
    const code = (payload.code ?? 'INTERNAL_ERROR') as ApiErrorCode;
    const raw = String(payload.message ?? 'Ошибка');
    return new ApiClientError(code, mapBusinessError(raw, code), raw, payload.details);
  }
  if (typeof err === 'string') {
    try {
      const parsed = JSON.parse(err) as Partial<ApiErrorPayload>;
      if (parsed && parsed.code && parsed.message) {
        return new ApiClientError(
          parsed.code,
          mapBusinessError(parsed.message, parsed.code),
          parsed.message,
          parsed.details,
        );
      }
    } catch {
      // plain string
    }
    return new ApiClientError('INTERNAL_ERROR', mapBusinessError(err, 'INTERNAL_ERROR'), err);
  }
  const msg = err instanceof Error ? err.message : String(err ?? 'Неизвестная ошибка');
  return new ApiClientError('INTERNAL_ERROR', mapBusinessError(msg, 'INTERNAL_ERROR'), msg);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<T>(cmd, args);
  } catch (err) {
    throw parseInvokeError(err);
  }
}

export interface ApiClient {
  getBootstrapState(): Promise<BootstrapState>;
  createStudent(input: CreateStudentInput): Promise<StudentMutationResult>;
  updateStudent(id: string, input: UpdateStudentInput): Promise<StudentMutationResult>;
  archiveStudent(id: string): Promise<StudentMutationResult>;
  restoreStudent(id: string): Promise<StudentMutationResult>;
  bulkCreateStudents(items: CreateStudentInput[]): Promise<BulkStudentsResult>;
  bulkMoveStudents(studentIds: string[], groupName: string): Promise<BulkStudentsResult>;
  bulkArchiveStudents(studentIds: string[]): Promise<BulkStudentsResult>;
  addOperation(input: AddOperationInput): Promise<OperationMutationResult>;
  bulkOperation(input: BulkOperationInput): Promise<BulkOperationResult>;
  reverseOperation(operationId: string, authorName?: string): Promise<OperationMutationResult>;
  bulkReverse(operationIds: string[], authorName?: string): Promise<BulkReverseResult>;
  createReason(input: ReasonInput): Promise<ReasonTemplate>;
  updateReason(id: number, input: ReasonInput): Promise<ReasonTemplate>;
  setReasonActive(id: number, isActive: boolean): Promise<ReasonTemplate>;
  setReasonQuick(id: number, isQuick: boolean): Promise<ReasonTemplate>;
  deleteReason(id: number): Promise<void>;
  createGroup(name: string, schedule?: GroupScheduleInput): Promise<GroupInfo>;
  setGroupSchedule(name: string, schedule: GroupScheduleInput): Promise<GroupInfo>;
  renameGroup(oldName: string, newName: string): Promise<GroupMutationResult>;
  deleteGroup(name: string): Promise<GroupMutationResult>;
  exportBackupJson(): Promise<string>;
  importBackupJson(json: string): Promise<ImportBackupResult>;
  openBackupsFolder(): Promise<void>;
  getBackupInfo(): Promise<BackupInfo>;
  createBackupNow(): Promise<CreateBackupResult>;
}

export const apiClient: ApiClient = {
  getBootstrapState: () =>
    isTauriRuntime() ? tauriInvoke('get_bootstrap_state') : memoryBackend.getBootstrapState(),

  createStudent: (input) =>
    isTauriRuntime() ? tauriInvoke('create_student', { input }) : memoryBackend.createStudent(input),

  updateStudent: (id, input) =>
    isTauriRuntime() ? tauriInvoke('update_student', { id, input }) : memoryBackend.updateStudent(id, input),

  archiveStudent: (id) =>
    isTauriRuntime() ? tauriInvoke('archive_student', { id }) : memoryBackend.archiveStudent(id),

  restoreStudent: (id) =>
    isTauriRuntime() ? tauriInvoke('restore_student', { id }) : memoryBackend.restoreStudent(id),

  bulkCreateStudents: (items) =>
    isTauriRuntime() ? tauriInvoke('bulk_create_students', { items }) : memoryBackend.bulkCreateStudents(items),

  bulkMoveStudents: (studentIds, groupName) =>
    isTauriRuntime()
      ? tauriInvoke('bulk_move_students', { studentIds, groupName })
      : memoryBackend.bulkMoveStudents(studentIds, groupName),

  bulkArchiveStudents: (studentIds) =>
    isTauriRuntime()
      ? tauriInvoke('bulk_archive_students', { studentIds })
      : memoryBackend.bulkArchiveStudents(studentIds),

  addOperation: (input) =>
    isTauriRuntime() ? tauriInvoke('add_operation', { input }) : memoryBackend.addOperation(input),

  bulkOperation: (input) =>
    isTauriRuntime() ? tauriInvoke('bulk_operation', { input }) : memoryBackend.bulkOperation(input),

  reverseOperation: (operationId, authorName) =>
    isTauriRuntime()
      ? tauriInvoke('reverse_operation', { operationId, authorName })
      : memoryBackend.reverseOperation(operationId, authorName),

  bulkReverse: (operationIds, authorName) =>
    isTauriRuntime()
      ? tauriInvoke('bulk_reverse', { operationIds, authorName })
      : memoryBackend.bulkReverse(operationIds, authorName),

  createReason: (input) =>
    isTauriRuntime() ? tauriInvoke('create_reason', { input }) : memoryBackend.createReason(input),

  updateReason: (id, input) =>
    isTauriRuntime() ? tauriInvoke('update_reason', { id, input }) : memoryBackend.updateReason(id, input),

  setReasonActive: (id, isActive) =>
    isTauriRuntime()
      ? tauriInvoke('set_reason_active', { id, isActive })
      : memoryBackend.setReasonActive(id, isActive),

  setReasonQuick: (id, isQuick) =>
    isTauriRuntime()
      ? tauriInvoke('set_reason_quick', { id, isQuick })
      : memoryBackend.setReasonQuick(id, isQuick),

  deleteReason: (id) =>
    isTauriRuntime() ? tauriInvoke('delete_reason', { id }) : memoryBackend.deleteReason(id),

  createGroup: (name, schedule) =>
    isTauriRuntime()
      ? tauriInvoke('create_group', { name, schedule })
      : memoryBackend.createGroup(name, schedule),

  setGroupSchedule: (name, schedule) =>
    isTauriRuntime()
      ? tauriInvoke('set_group_schedule', { name, schedule })
      : memoryBackend.setGroupSchedule(name, schedule),

  renameGroup: (oldName, newName) =>
    isTauriRuntime()
      ? tauriInvoke('rename_group', { oldName, newName })
      : memoryBackend.renameGroup(oldName, newName),

  deleteGroup: (name) =>
    isTauriRuntime() ? tauriInvoke('delete_group', { name }) : memoryBackend.deleteGroup(name),

  exportBackupJson: () =>
    isTauriRuntime() ? tauriInvoke('export_backup_json') : memoryBackend.exportBackupJson(),

  importBackupJson: (json) =>
    isTauriRuntime() ? tauriInvoke('import_backup_json', { json }) : memoryBackend.importBackupJson(json),

  openBackupsFolder: () =>
    isTauriRuntime() ? tauriInvoke('open_backups_folder') : memoryBackend.openBackupsFolder(),

  getBackupInfo: () =>
    isTauriRuntime() ? tauriInvoke('get_backup_info') : memoryBackend.getBackupInfo(),

  createBackupNow: () =>
    isTauriRuntime() ? tauriInvoke('create_backup_now') : memoryBackend.createBackupNow(),
};
