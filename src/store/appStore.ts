import { useSyncExternalStore } from 'react';
import { apiClient } from '../api/client';
import {
  ApiClientError,
  type AddOperationInput,
  type BackupInfo,
  type BulkOperationInput,
  type BulkOperationResult,
  type BulkReverseResult,
  type BulkStudentsResult,
  type CreateBackupResult,
  type CreateStudentInput,
  type GroupInfo,
  type GroupScheduleInput,
  type ImportBackupResult,
  type Operation,
  type OperationMutationResult,
  type ReasonInput,
  type ReasonTemplate,
  type Student,
  type UpdateStudentInput,
} from '../types';

export type DbStatus = 'ok' | 'saving' | 'error';

export interface AppState {
  students: Student[];
  operations: Operation[];
  reasons: ReasonTemplate[];
  groups: GroupInfo[];
  selectedGroup: string | null;
  hydrated: boolean;
  loading: boolean;
  dbStatus: DbStatus;
  lastError: string | null;
  repairNotes: string[];
}

const INITIAL_STATE: AppState = {
  students: [],
  operations: [],
  reasons: [],
  groups: [],
  selectedGroup: null,
  hydrated: false,
  loading: false,
  dbStatus: 'ok',
  lastError: null,
  repairNotes: [],
};

let state: AppState = INITIAL_STATE;
const listeners = new Set<() => void>();
const undoneOpIds = new Set<string>();
const pendingOpUndos = new Set<string>();
const undoneBulkKeys = new Set<string>();
const pendingBulkUndos = new Set<string>();

function emit(): void {
  for (const l of listeners) l();
}

function setState(patch: Partial<AppState>): void {
  state = { ...state, ...patch };
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): AppState {
  return state;
}

function mergeStudents(existing: Student[], updated: Student[]): Student[] {
  if (updated.length === 0) return existing;
  const byId = new Map(existing.map((s) => [s.id, s]));
  for (const s of updated) byId.set(s.id, s);
  return Array.from(byId.values());
}

function mergeOperations(existing: Operation[], added: Operation[]): Operation[] {
  if (added.length === 0) return existing;
  const byId = new Map(existing.map((o) => [o.id, o]));
  for (const o of added) byId.set(o.id, o);
  return Array.from(byId.values());
}

function sortGroups(groups: GroupInfo[]): GroupInfo[] {
  return [...groups].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

async function runMutation<T>(fn: () => Promise<T>): Promise<T> {
  setState({ dbStatus: 'saving', lastError: null });
  try {
    const res = await fn();
    setState({ dbStatus: 'ok', lastError: null });
    return res;
  } catch (err) {
    const isDbError =
      err instanceof ApiClientError && (err.code === 'DB_ERROR' || err.code === 'INTERNAL_ERROR');
    setState({
      dbStatus: isDbError ? 'error' : 'ok',
      lastError: isDbError ? err.message : null,
    });
    throw err;
  }
}

export const appStore = {
  getState: getSnapshot,

  reset(): void {
    undoneOpIds.clear();
    pendingOpUndos.clear();
    undoneBulkKeys.clear();
    pendingBulkUndos.clear();
    state = INITIAL_STATE;
    emit();
  },

  setSelectedGroup(group: string | null): void {
    if (state.selectedGroup === group) return;
    setState({ selectedGroup: group });
  },

  async hydrate(): Promise<void> {
    setState({ loading: true, lastError: null });
    try {
      const boot = await apiClient.getBootstrapState();
      setState({
        students: boot.students,
        operations: boot.operations,
        reasons: boot.reasons,
        groups: sortGroups(boot.groups),
        repairNotes: boot.repair_notes,
        hydrated: true,
        loading: false,
        dbStatus: 'ok',
        lastError: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setState({
        loading: false,
        dbStatus: 'error',
        lastError: msg,
      });
      throw err;
    }
  },

  consumeRepairNotes(): string[] {
    const notes = state.repairNotes;
    if (notes.length > 0) setState({ repairNotes: [] });
    return notes;
  },

  isOperationUndone(opId: string): boolean {
    return undoneOpIds.has(opId) || pendingOpUndos.has(opId);
  },

  isBulkUndone(bulkKey: string): boolean {
    return undoneBulkKeys.has(bulkKey) || pendingBulkUndos.has(bulkKey);
  },

  async createStudent(input: CreateStudentInput): Promise<Student> {
    return runMutation(async () => {
      const res = await apiClient.createStudent(input);
      setState({
        students: mergeStudents(state.students, [res.student]),
        groups: sortGroups(res.groups),
      });
      return res.student;
    });
  },

  async updateStudent(id: string, input: UpdateStudentInput): Promise<Student> {
    return runMutation(async () => {
      const res = await apiClient.updateStudent(id, input);
      setState({
        students: mergeStudents(state.students, [res.student]),
        groups: sortGroups(res.groups),
      });
      return res.student;
    });
  },

  async archiveStudent(id: string): Promise<Student> {
    return runMutation(async () => {
      const res = await apiClient.archiveStudent(id);
      setState({
        students: mergeStudents(state.students, [res.student]),
        groups: sortGroups(res.groups),
      });
      return res.student;
    });
  },

  async restoreStudent(id: string): Promise<Student> {
    return runMutation(async () => {
      const res = await apiClient.restoreStudent(id);
      setState({
        students: mergeStudents(state.students, [res.student]),
        groups: sortGroups(res.groups),
      });
      return res.student;
    });
  },

  async bulkCreateStudents(items: CreateStudentInput[]): Promise<BulkStudentsResult> {
    return runMutation(async () => {
      const res = await apiClient.bulkCreateStudents(items);
      setState({
        students: mergeStudents(state.students, res.students),
        groups: sortGroups(res.groups),
      });
      return res;
    });
  },

  async bulkMoveStudents(studentIds: string[], groupName: string): Promise<BulkStudentsResult> {
    return runMutation(async () => {
      const res = await apiClient.bulkMoveStudents(studentIds, groupName);
      setState({
        students: mergeStudents(state.students, res.students),
        groups: sortGroups(res.groups),
      });
      return res;
    });
  },

  async bulkArchiveStudents(studentIds: string[]): Promise<BulkStudentsResult> {
    return runMutation(async () => {
      const res = await apiClient.bulkArchiveStudents(studentIds);
      setState({
        students: mergeStudents(state.students, res.students),
        groups: sortGroups(res.groups),
      });
      return res;
    });
  },

  async addOperation(input: AddOperationInput): Promise<OperationMutationResult> {
    return runMutation(async () => {
      const res = await apiClient.addOperation(input);
      setState({
        operations: mergeOperations(state.operations, [res.operation]),
        students: mergeStudents(state.students, [res.student]),
      });
      return res;
    });
  },

  async bulkOperation(input: BulkOperationInput): Promise<BulkOperationResult> {
    return runMutation(async () => {
      const res = await apiClient.bulkOperation(input);
      setState({
        operations: mergeOperations(state.operations, res.operations),
        students: mergeStudents(state.students, res.students),
      });
      return res;
    });
  },

  async reverseOperation(operationId: string, authorName = 'Учитель'): Promise<OperationMutationResult | null> {
    if (undoneOpIds.has(operationId) || pendingOpUndos.has(operationId)) return null;
    pendingOpUndos.add(operationId);
    try {
      return await runMutation(async () => {
        const res = await apiClient.reverseOperation(operationId, authorName);
        undoneOpIds.add(operationId);
        setState({
          operations: mergeOperations(state.operations, [res.operation]),
          students: mergeStudents(state.students, [res.student]),
        });
        return res;
      });
    } finally {
      pendingOpUndos.delete(operationId);
    }
  },

  async bulkReverse(
    operationIds: string[],
    authorName = 'Учитель',
    bulkKey?: string,
  ): Promise<BulkReverseResult | null> {
    if (bulkKey && (undoneBulkKeys.has(bulkKey) || pendingBulkUndos.has(bulkKey))) return null;
    if (bulkKey) pendingBulkUndos.add(bulkKey);
    try {
      return await runMutation(async () => {
        const res = await apiClient.bulkReverse(operationIds, authorName);
        if (bulkKey) undoneBulkKeys.add(bulkKey);
        for (const id of operationIds) undoneOpIds.add(id);
        setState({
          operations: mergeOperations(state.operations, res.reversed),
          students: mergeStudents(state.students, res.students),
        });
        return res;
      });
    } finally {
      if (bulkKey) pendingBulkUndos.delete(bulkKey);
    }
  },

  async createReason(input: ReasonInput): Promise<ReasonTemplate> {
    return runMutation(async () => {
      const created = await apiClient.createReason(input);
      setState({ reasons: [...state.reasons, created] });
      return created;
    });
  },

  async updateReason(id: number, input: ReasonInput): Promise<ReasonTemplate> {
    return runMutation(async () => {
      const updated = await apiClient.updateReason(id, input);
      setState({
        reasons: state.reasons.map((r) => (r.id === id ? updated : r)),
      });
      return updated;
    });
  },

  async setReasonActive(id: number, isActive: boolean): Promise<ReasonTemplate> {
    return runMutation(async () => {
      const updated = await apiClient.setReasonActive(id, isActive);
      setState({
        reasons: state.reasons.map((r) => (r.id === id ? updated : r)),
      });
      return updated;
    });
  },

  async setReasonQuick(id: number, isQuick: boolean): Promise<ReasonTemplate> {
    return runMutation(async () => {
      const updated = await apiClient.setReasonQuick(id, isQuick);
      setState({
        reasons: state.reasons.map((r) => (r.id === id ? updated : r)),
      });
      return updated;
    });
  },

  async deleteReason(id: number): Promise<void> {
    return runMutation(async () => {
      await apiClient.deleteReason(id);
      setState({
        reasons: state.reasons.filter((r) => r.id !== id),
      });
    });
  },

  async createGroup(name: string, schedule?: GroupScheduleInput): Promise<GroupInfo> {
    return runMutation(async () => {
      const created = await apiClient.createGroup(name, schedule);
      const next = state.groups.filter((g) => g.name !== created.name);
      next.push(created);
      setState({ groups: sortGroups(next) });
      return created;
    });
  },

  async setGroupSchedule(name: string, schedule: GroupScheduleInput): Promise<GroupInfo> {
    return runMutation(async () => {
      const updated = await apiClient.setGroupSchedule(name, schedule);
      const next = state.groups.filter((g) => g.name !== updated.name);
      next.push(updated);
      setState({ groups: sortGroups(next) });
      return updated;
    });
  },

  async renameGroup(oldName: string, newName: string): Promise<void> {
    return runMutation(async () => {
      const res = await apiClient.renameGroup(oldName, newName);
      setState({
        groups: sortGroups(res.groups),
        students: res.students,
        selectedGroup: state.selectedGroup === oldName ? newName : state.selectedGroup,
      });
    });
  },

  async deleteGroup(name: string): Promise<void> {
    return runMutation(async () => {
      const res = await apiClient.deleteGroup(name);
      setState({
        groups: sortGroups(res.groups),
        students: res.students,
        selectedGroup: state.selectedGroup === name ? null : state.selectedGroup,
      });
    });
  },

  async exportBackupJson(): Promise<string> {
    return apiClient.exportBackupJson();
  },

  async importBackupJson(json: string): Promise<ImportBackupResult> {
    return runMutation(async () => {
      const res = await apiClient.importBackupJson(json);
      undoneOpIds.clear();
      undoneBulkKeys.clear();
      setState({
        students: res.state.students,
        operations: res.state.operations,
        reasons: res.state.reasons,
        groups: sortGroups(res.state.groups),
        selectedGroup: null,
        repairNotes: [],
        hydrated: true,
      });
      return res;
    });
  },

  async openBackupsFolder(): Promise<void> {
    return apiClient.openBackupsFolder();
  },

  async getBackupInfo(): Promise<BackupInfo> {
    return apiClient.getBackupInfo();
  },

  async createBackupNow(): Promise<CreateBackupResult> {
    return apiClient.createBackupNow();
  },
};

export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useAppActions() {
  return appStore;
}
