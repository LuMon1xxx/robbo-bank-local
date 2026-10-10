/**
 * robbo-bank-local · Tauri bootstrap (WP1: SQLite — долговременное хранилище).
 *
 * Write-through кэш:
 * - загрузка: schema.sql постстейтментно → loadSnapshot(sqlite) +
 *   чтение localStorage (STORAGE_KEY) → pickBootState: полная валидация
 *   обеих сторон (structural vs drift) → обе битые = пустое + карантин
 *   сырых строк → валидна одна = она → обе валидны = freshness-merge →
 *   replaceAll (чинит дрейф) → saveSnapshot ВСЕГДА (heal) →
 *   setExternalFlusher(() => queueFlush(db, () => localRepo.getSnapshot())).
 *   Заметки о починке — в getBootRepairNote() для тоста в App.
 * - работа: память синхронно (localRepo) + дебаунс-флаш в SQLite (500мс).
 * - выход: flushStorageNow() (сброс очереди, окно потери закрыто).
 *
 * В браузере / dev — 'browser-storage', данные только в localStorage.
 * Соединение НЕ закрывается (синглтон getDb()).
 */
import schemaSql from './schema.sql?raw';
import {
  driftRepairNotes,
  localRepo,
  setExternalFlusher,
  STORAGE_KEY,
  validateSnapshot,
  type DbState,
} from './localRepo';
import {
  flushNow,
  loadSnapshot,
  mergeOnBoot,
  queueFlush,
  saveSnapshot,
  splitSqlStatements,
  type SqliteDb,
} from './sqliteSync';

let dbInstance: SqliteDb | null = null;

/** Синглтон открытого соединения (null до bootStorage / вне Tauri). */
export function getDb(): SqliteDb | null {
  return dbInstance;
}

/**
 * Синхронно-ожидаемый сброс очереди записи. Для автобэкапа (п.2):
 * вызвать перед чтением robbo.db, чтобы файл содержал свежие данные.
 */
export async function flushStorageNow(): Promise<void> {
  await flushNow();
}

/**
 * NOTE: НЕ детектим Tauri через window.__TAURI__ — в Tauri v2 этого глобала
 * по умолчанию нет (withGlobalTauri: false). Вместо этого пробуем открыть
 * БД: вне Tauri Database.load() кидает → ловим и уходим в browser-storage.
 */

/** Пустой снапшот-заглушка (решение mergeOnBoot смотрит только на counts). */
function emptySnapshot(): DbState {
  return {
    students: [],
    operations: [],
    reasons: [],
    teachers: [],
    groups: [],
    group_members: [],
    presets: [],
  };
}

/** Читает localStorage напрямую (сырой STORAGE_KEY, без синглтона). */
function readLocalSnapshot(): { snapshot: DbState; raw: string | null } {
  try {
    if (typeof localStorage === 'undefined') {
      return { snapshot: localRepo.getSnapshot(), raw: null };
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { snapshot: emptySnapshot(), raw };
    // Структурную годность проверяет pickBootState через validateSnapshot —
    // здесь отдаём сырой парсинг как есть.
    return { snapshot: JSON.parse(raw) as DbState, raw };
  } catch {
    // Битый JSON: помечаем сторону структурно битой (validateSnapshot даст
    // errors), сырая строка уходит в карантин при обеих битых сторонах.
    return {
      snapshot: { ...emptySnapshot(), students: null as unknown as [] },
      raw: safeGetRaw(),
    };
  }
}

/** Сырая строка localStorage без парсинга (для карантина). */
function safeGetRaw(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Чистая: выбор стартового состояния при загрузке (валидация + freshness).
 * - обе стороны структурно битые → пустое + source 'seeded' (карантин —
 *   дело вызывателя: у него сырые строки обеих сторон);
 * - валидна одна → она целиком;
 * - обе валидны → mergeOnBoot как раньше (source — кто победил).
 * Дрейф балансов выбранной стороны ошибкой НЕ считается: repaired несёт
 * заметки о починке, само лечение — через localRepo.replaceAll у вызывателя.
 */
export function pickBootState(
  sqlite: DbState,
  local: DbState,
): { state: DbState; source: 'sqlite' | 'local' | 'seeded'; repaired: string[] } {
  const sv = validateSnapshot(sqlite);
  const lv = validateSnapshot(local);
  const sqliteOk = sv.errors.length === 0;
  const localOk = lv.errors.length === 0;
  if (!sqliteOk && !localOk) {
    return { state: emptySnapshot(), source: 'seeded', repaired: [] };
  }
  if (sqliteOk && localOk) {
    const merged = mergeOnBoot(sqlite, local);
    const source = merged === local ? ('local' as const) : ('sqlite' as const);
    return {
      state: merged,
      source,
      repaired: driftRepairNotes(merged, source === 'local' ? lv.drift : sv.drift),
    };
  }
  const source = sqliteOk ? ('sqlite' as const) : ('local' as const);
  const winner = sqliteOk ? sqlite : local;
  return {
    state: winner,
    source,
    repaired: driftRepairNotes(winner, sqliteOk ? sv.drift : lv.drift),
  };
}

/** Заметки о починке балансов при последнем boot (null — чинить было нечего). */
let lastBootRepair: string[] | null = null;

/**
 * Забрать заметки о починке при загрузке (возвращает и очищает —
 * повторный вызов отдаст null). Читает App для тоста.
 */
export function getBootRepairNote(): string[] | null {
  const notes = lastBootRepair;
  lastBootRepair = null;
  return notes;
}

export async function bootStorage(): Promise<'tauri-sqlite' | 'browser-storage'> {
  if (typeof window === 'undefined') return 'browser-storage';
  try {
    const { default: Database } = await import('@tauri-apps/plugin-sql');
    const db = (await Database.load('sqlite:robbo.db')) as unknown as SqliteDb;
    dbInstance = db;

    // Схема + идемпотентные сиды — по одному стейтменту.
    for (const stmt of splitSqlStatements(schemaSql)) {
      await db.execute(stmt);
    }

    // Миграция v1 → v2: расписание групп. CREATE TABLE IF NOT EXISTS
    // не добавляет колонки в существующие базы, поэтому ALTER отдельно.
    // Повторный запуск: колонки уже есть → ловим duplicate column и молчим.
    for (const ddl of [
      "ALTER TABLE groups ADD COLUMN weekday TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE groups ADD COLUMN time TEXT NOT NULL DEFAULT ''",
    ]) {
      try {
        await db.execute(ddl);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!/duplicate column/i.test(msg)) throw e;
      }
    }

    // Миграция bulk_key (P2): ключ bulk-батча для группового undo.
    // Старые строки остаются с NULL (undo только по явным opIds).
    try {
      await db.execute('ALTER TABLE operations ADD COLUMN bulk_key TEXT');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/duplicate column/i.test(msg)) throw e;
    }

    const sqlite = await loadSnapshot(db);
    const local = readLocalSnapshot();
    // P2b: обе стороны — через полную валидацию (structural vs drift).
    const pick = pickBootState(sqlite, local.snapshot);
    if (pick.source === 'seeded') {
      // Обе стороны структурно битые: стартуем с пустого + карантин
      // обеих сырых строк (sqlite raw — сериализованный loadSnapshot).
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(
            `${STORAGE_KEY}:quarantine`,
            JSON.stringify({
              at: new Date().toISOString(),
              sqliteRaw: JSON.stringify(sqlite),
              localRaw: local.raw,
            }),
          );
        }
      } catch {
        // Карантин best-effort: старт приложения важнее.
      }
    }
    lastBootRepair = pick.repaired.length > 0 ? pick.repaired : null;
    // Heal выбранной стороны всегда: replaceAll чинит дрейф балансов и
    // пишет localStorage, вторая сторона догоняет через saveSnapshot
    // уже починенного состояния.
    localRepo.replaceAll(pick.state);
    await saveSnapshot(db, localRepo.getSnapshot());
    setExternalFlusher(() => queueFlush(db, () => localRepo.getSnapshot()));
    return 'tauri-sqlite';
  } catch (e) {
    console.warn('[tauri-bootstrap] SQLite init failed, fallback to browser storage:', e);
    dbInstance = null;
    return 'browser-storage';
  }
}

/** @deprecated используйте bootStorage (оставлен для совместимости). */
export const initTauriDb: () => Promise<'tauri-sqlite' | 'browser-storage'> = bootStorage;
