export interface ImportRow {
  lastName: string | null;
  firstName: string | null;
  patronymic: string | null;
  groupName: string | null;
  parentPhone: string | null;
  birthDate: string | null;
  rowNum?: number;
}

export type ImportRowKey = keyof ImportRow;

export const IMPORT_HEADERS: Record<string, ImportRowKey> = {
  'фамилия': 'lastName',
  'имя': 'firstName',
  'отчество': 'patronymic',
  'группа': 'groupName',
  'телефон': 'parentPhone',
  'телефон родителя': 'parentPhone',
  'дата рождения': 'birthDate',
  'др': 'birthDate',
};

export const IMPORT_HEADER_TITLES = ['Фамилия', 'Имя', 'Отчество', 'Группа', 'Телефон', 'Дата рождения'] as const;

export function mapHeaderCell(cell: unknown): ImportRowKey | null {
  const key = String(cell ?? '').trim().toLowerCase();
  return IMPORT_HEADERS[key] ?? null;
}

export function normalizeDate(v: unknown): string | null {
  if (v == null) return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v < 1 || v > 80000) return null;
    const base = Date.UTC(1899, 11, 30);
    const ms = base + Math.floor(v) * 86400000;
    const d = new Date(ms);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  if (!s) return null;
  const dmy = /^(\d{1,2})[.](\d{1,2})[.](\d{4})$/.exec(s);
  if (dmy) {
    const dd = Number(dmy[1]);
    const mm = Number(dmy[2]);
    const yyyy = Number(dmy[3]);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    const check = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (
      check.getUTCFullYear() !== yyyy ||
      check.getUTCMonth() !== mm - 1 ||
      check.getUTCDate() !== dd
    ) {
      return null;
    }
    return `${String(yyyy)}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) {
    const yyyy = Number(iso[1]);
    const mm = Number(iso[2]);
    const dd = Number(iso[3]);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    const check = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (
      check.getUTCFullYear() !== yyyy ||
      check.getUTCMonth() !== mm - 1 ||
      check.getUTCDate() !== dd
    ) {
      return null;
    }
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  return null;
}

export function cleanCell(v: unknown): string | null {
  if (v == null) return null;
  let s: string;
  if (typeof v === 'object' && v !== null && 'text' in (v as object)) {
    s = String((v as { text: unknown }).text);
  } else {
    s = String(v);
  }
  const t = s.trim();
  return t === '' ? null : t;
}

export function rowFullName(r: Pick<ImportRow, 'lastName' | 'firstName' | 'patronymic'>): string {
  return [r.lastName, r.firstName, r.patronymic].filter(Boolean).join(' ');
}

export function hasName(r: Pick<ImportRow, 'lastName' | 'firstName' | 'patronymic'>): boolean {
  return Boolean(r.lastName || r.firstName || r.patronymic);
}

export function normalizeFullName(fullName: string): string {
  return fullName.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}

export function studentNaturalKey(fullName: string, birthDate: string | null): string {
  return `${normalizeFullName(fullName)}|${birthDate ?? ''}`;
}

export interface ExistingStudentRef {
  id: string;
  full_name: string;
  birth_date: string;
  status: 'active' | 'archived';
}

export interface DuplicateMatch {
  row: ImportRow;
  rowIndex: number;
  existingId: string | null;
  existingName: string;
  existingStatus: 'active' | 'archived' | null;
  exact: boolean;
}

export interface ImportPreview {
  unique: { row: ImportRow; rowIndex: number }[];
  duplicates: DuplicateMatch[];
}

export function previewStudentImport(rows: ImportRow[], existing: ExistingStudentRef[]): ImportPreview {
  const byKey = new Map<string, ExistingStudentRef>();
  const byFio = new Map<string, ExistingStudentRef>();
  for (const s of existing) {
    const k = studentNaturalKey(s.full_name, s.birth_date || null);
    if (!byKey.has(k)) byKey.set(k, s);
    const f = normalizeFullName(s.full_name);
    if (!byFio.has(f)) byFio.set(f, s);
  }
  const seen = new Set<string>();
  const unique: ImportPreview['unique'] = [];
  const duplicates: DuplicateMatch[] = [];
  rows.forEach((row, rowIndex) => {
    const fullName = rowFullName(row);
    const key = studentNaturalKey(fullName, row.birthDate);
    const hit = byKey.get(key);
    if (hit) {
      duplicates.push({ row, rowIndex, existingId: hit.id, existingName: hit.full_name, existingStatus: hit.status, exact: true });
      return;
    }
    if (seen.has(key)) {
      duplicates.push({ row, rowIndex, existingId: null, existingName: `${fullName} (эта же таблица)`, existingStatus: null, exact: true });
      return;
    }
    seen.add(key);
    if (!row.birthDate) {
      const maybe = byFio.get(normalizeFullName(fullName));
      if (maybe) {
        duplicates.push({ row, rowIndex, existingId: maybe.id, existingName: maybe.full_name, existingStatus: maybe.status, exact: false });
        return;
      }
    }
    unique.push({ row, rowIndex });
  });
  return { unique, duplicates };
}

export interface ImportReportItem {
  rowNumber: number;
  ok: boolean;
  fullName: string;
  error?: string;
}
