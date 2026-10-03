/**
 * robbo-bank-local · db entrypoint.
 *
 * Синхронный источник правды — `localRepo` (память + localStorage).
 * Долговременное хранение в Tauri — SQLite-файл `robbo.db` через
 * `tauriBootstrap.bootStorage()` (схема `src/lib/schema.sql`,
 * write-through-синхронизация `src/lib/sqliteSync.ts`, дебаунс-флаш 500мс).
 * В браузере/dev — только localStorage ('browser-storage').
 */
export * from './localRepo';
export { localRepo as db } from './localRepo';
