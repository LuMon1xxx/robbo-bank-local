# RobboBank (v0.2.0)

Локальное десктоп-приложение учёта учебных монет (RobboCoins) для кружка робототехники «Мир Робот».

## Стек

- **Desktop & Backend (`src-tauri/`)**: Tauri 2, Rust, `sqlx` 0.8 (SQLite `robbo.db` в `AppData`, WAL + `PRAGMA foreign_keys = ON`), `tokio`, `tauri-plugin-updater`, `tauri-plugin-opener`, `tauri-plugin-process`.
- **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS 4, Radix UI (`Dialog`, `Select`, `Popover`), `sonner`, `lucide-react`, `exceljs`.
- **Тесты и качество**: Vitest + React Testing Library (`jsdom`), `oxlint`, `cargo test`.

## Структура проекта

- `src/pages/` — 5 разделов приложения: `GroupsPage`, `StudentsPage`, `ReasonsPage`, `ReportsPage`, `SettingsPage`.
- `src/components/` — общие диалоги и UI-примитивы (`ui/`, `OperationDialog`, `BulkOperationBar`, `StudentDrawer`, `CommandMenu`, `ImportStudentsDialog`, `StudentFormDialog`).
- `src/store/` — `appStore.ts` и `themeStore.ts` (`useSyncExternalStore`).
- `src/api/` — `client.ts` (IPC `invoke` в Tauri / `memoryBackend.ts` для Vitest и `vite dev`).
- `src/domain/` — чистая доменная логика (отчёты МСК, CSV, импорт Excel, валидация, `lastBulk`, `updater`).
- `src-tauri/` — нативный SQLite-слой, миграции схемы (`user_version = 3`), атомарные транзакции, автобэкап при закрытии.

## Команды разработки

```bash
npm install          # установить зависимости
npm run tauri dev    # запуск настольного окна в dev-режиме
npm test             # запуск Vitest-тестов
npm run lint         # проверка oxlint
npm run build        # проверка TypeScript (tsc -b) + сборка Vite
npm run tauri build  # сборка RobboBank.exe и установщика
```

Инструкция для учителя: [README-УЧИТЕЛЮ.md](README-УЧИТЕЛЮ.md).
Памятка по запуску и проверке: [START-HERE.md](START-HERE.md).
